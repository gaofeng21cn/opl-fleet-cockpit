const MAX_PANES = 64;
const MAX_LINES_PER_PANE = 120;
const MAX_LINE_LENGTH = 480;
const MAX_EVENTS_PER_INGEST = 128;
const STALE_RUNNING_MS = 180_000;
const FINISHED_LINGER_MS = 12_000;

const ANSI_ESCAPE_RE = /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
const ANSI_SGR_RE = /\x1b\[([0-9;]*)m/g;
const CONTROL_CHAR_RE = /[\x00-\x08\x0b-\x1f\x7f]/g;

export function redactLiveText(raw) {
  if (raw == null) return "";
  const text = String(raw);
  if (!text) return "";
  return text
    .replace(
      /(\s(?:--token|--api-key|--apikey|--password|--pass|--secret|--auth|--bearer|-t|-p)\s+)(\S+)/gi,
      "$1***",
    )
    .replace(
      /(\b[A-Za-z0-9_.-]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|APIKEY|AUTH|BEARER)[A-Za-z0-9_.-]*=)(\S+)/gi,
      "$1***",
    )
    .replace(
      /\b(?:sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{12,}|github_pat_[A-Za-z0-9_]{12,}|AKIA[0-9A-Z]{16})\b/g,
      "***",
    )
    .replace(/\b(?:[a-f0-9]{2}[:-]){5}[a-f0-9]{2}\b/gi, "[redacted-mac]");
}

function inferAnsiTone(rawLine, defaultTone = "normal") {
  let tone = defaultTone;
  ANSI_SGR_RE.lastIndex = 0;
  let match;
  while ((match = ANSI_SGR_RE.exec(rawLine)) !== null) {
    const codes = match[1].split(";").filter(Boolean);
    if (!codes.length || (codes.length === 1 && codes[0] === "0")) {
      continue;
    }
    if (codes.includes("31") || codes.includes("91") || match[1] === "38;5;203") {
      tone = "danger";
    } else if (codes.includes("33") || codes.includes("93") || match[1] === "38;5;214") {
      tone = "warn";
    } else if (codes.includes("32") || codes.includes("92") || match[1] === "38;5;48") {
      tone = "primary";
    } else if (codes.includes("36") || codes.includes("96") || codes.includes("34") || codes.includes("94")) {
      tone = "secondary";
    } else if (codes.includes("90") || codes.includes("2")) {
      tone = "dim";
    }
  }
  return tone;
}

export function parseAnsiLine(rawLine, defaultTone = "normal") {
  const safeRaw = redactLiveText(rawLine);
  const tone = inferAnsiTone(safeRaw, defaultTone);
  const clean = safeRaw
    .replace(ANSI_ESCAPE_RE, "")
    .replace(CONTROL_CHAR_RE, "")
    .slice(0, MAX_LINE_LENGTH);
  return { text: clean, tone };
}

function sanitizeShort(value, maxLen, fallback = "") {
  const clean = redactLiveText(String(value ?? "")).replace(/[\r\n\t]+/g, " ").trim();
  return clean ? clean.slice(0, maxLen) : fallback;
}

function defaultToneForStream(stream) {
  if (stream === "stderr") return "danger";
  if (stream === "meta") return "secondary";
  return "normal";
}

function normalizeStatus(rawStatus, fallback = "running") {
  const s = String(rawStatus || "").trim().toLowerCase();
  if (["running", "completed", "failed", "timed_out", "cancelled"].includes(s)) return s;
  return fallback;
}

function normalizeLifecycle(rawLifecycle, status) {
  const l = String(rawLifecycle || "").trim().toLowerCase();
  if (["spawning", "running", "lingering", "collapsing"].includes(l)) return l;
  return status === "running" ? "running" : "lingering";
}

function toFiniteOrNull(val) {
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export class MatrixLiveStore {
  constructor() {
    this.panes = new Map();
  }

  get size() {
    return this.panes.size;
  }

  ingestPayload(machineId, machineName, payload, nowMs = Date.now()) {
    const safeMachineId = sanitizeShort(machineId, 80, "node");
    const safeMachineName = sanitizeShort(machineName, 80, safeMachineId);
    const rawEvents = Array.isArray(payload?.events)
      ? payload.events.slice(0, MAX_EVENTS_PER_INGEST)
      : payload && typeof payload === "object" && payload.type
        ? [payload]
        : [];

    let accepted = 0;
    let changed = false;

    for (const ev of rawEvents) {
      if (!ev || typeof ev !== "object") continue;
      const type = String(ev.type || "");
      if (type === "snapshot") {
        if (this.applySnapshotEvent(safeMachineId, safeMachineName, ev, nowMs)) {
          changed = true;
        }
        accepted += 1;
      } else if (type === "pane_upsert") {
        if (this.applyPaneUpsert(safeMachineId, safeMachineName, ev.pane, nowMs)) {
          changed = true;
        }
        accepted += 1;
      } else if (type === "pane_chunk") {
        if (this.applyPaneChunk(safeMachineId, safeMachineName, ev, nowMs)) {
          changed = true;
        }
        accepted += 1;
      } else if (type === "pane_remove") {
        if (this.applyPaneRemove(safeMachineId, ev.paneId)) {
          changed = true;
        }
        accepted += 1;
      }
      // Forward-compatible: ignore bridge_nodes and unknown event types
    }

    if (this.prune(nowMs)) {
      changed = true;
    }

    return {
      accepted,
      activePanes: this.panes.size,
      changed,
    };
  }

  applySnapshotEvent(machineId, machineName, ev, nowMs) {
    const incoming = Array.isArray(ev.panes) ? ev.panes.slice(0, MAX_PANES) : [];
    const seenKeys = new Set();
    let changed = false;

    for (const pane of incoming) {
      if (!pane || typeof pane !== "object") continue;
      const paneId = sanitizeShort(pane.paneId, 120);
      if (!paneId) continue;
      seenKeys.add(`${machineId}::${paneId}`);
      if (this.applyPaneUpsert(machineId, machineName, pane, nowMs)) {
        changed = true;
      }
    }

    for (const [key, existing] of this.panes.entries()) {
      if (existing.machineId === machineId && !seenKeys.has(key)) {
        this.panes.delete(key);
        changed = true;
      }
    }

    return changed;
  }

  applyPaneUpsert(machineId, machineName, rawPane, nowMs) {
    if (!rawPane || typeof rawPane !== "object") return false;
    const paneId = sanitizeShort(rawPane.paneId, 120);
    if (!paneId) return false;
    const key = `${machineId}::${paneId}`;
    const existing = this.panes.get(key);
    const status = normalizeStatus(rawPane.status, existing?.status || "running");
    const lifecycle = normalizeLifecycle(rawPane.lifecycle, status);
    const rawLines = Array.isArray(rawPane.lines) ? rawPane.lines.slice(-MAX_LINES_PER_PANE) : null;
    const parsedLines = rawLines
      ? rawLines.map((line) => (
          line && typeof line === "object" && typeof line.text === "string"
            ? { text: redactLiveText(line.text).slice(0, MAX_LINE_LENGTH), tone: line.tone || "normal" }
            : parseAnsiLine(String(line ?? ""), "normal")
        ))
      : existing?.lines || [];

    const isFinished = status !== "running" || lifecycle === "lingering" || lifecycle === "collapsing";
    const lingerRemain = toFiniteOrNull(rawPane.lingerRemainingMs);
    const expiresAtMs = isFinished
      ? (existing?.expiresAtMs ?? (nowMs + (lingerRemain !== null ? Math.max(1500, Math.min(FINISHED_LINGER_MS, lingerRemain)) : FINISHED_LINGER_MS)))
      : null;

    const entry = {
      key,
      machineId,
      machineName,
      paneId,
      executedOn: sanitizeShort(rawPane.executedOn, 80, existing?.executedOn || machineName),
      routeChannel: sanitizeShort(rawPane.routeChannel, 40, existing?.routeChannel || "local"),
      originCarrier: sanitizeShort(rawPane.originCarrier, 40, existing?.originCarrier || "cli"),
      originContext: rawPane.originContext ? sanitizeShort(rawPane.originContext, 120) : (existing?.originContext ?? null),
      taskCategory: sanitizeShort(rawPane.taskCategory, 40, existing?.taskCategory || "general"),
      commandSummary: sanitizeShort(rawPane.commandSummary, 160, existing?.commandSummary || "task"),
      lifecycle,
      status,
      startedAt: sanitizeShort(rawPane.startedAt, 64, existing?.startedAt || new Date(nowMs).toISOString()),
      finishedAt: rawPane.finishedAt ? sanitizeShort(rawPane.finishedAt, 64) : (existing?.finishedAt ?? null),
      exitCode: rawPane.exitCode !== undefined && rawPane.exitCode !== null ? toFiniteOrNull(rawPane.exitCode) : (existing?.exitCode ?? null),
      durationMs: rawPane.durationMs !== undefined && rawPane.durationMs !== null ? toFiniteOrNull(rawPane.durationMs) : (existing?.durationMs ?? null),
      peakRssMb: rawPane.peakRssMb !== undefined && rawPane.peakRssMb !== null ? toFiniteOrNull(rawPane.peakRssMb) : (existing?.peakRssMb ?? null),
      woken: Boolean(rawPane.woken ?? existing?.woken),
      lineCount: Math.max(parsedLines.length, Number(rawPane.lineCount) || 0),
      lines: parsedLines,
      partialLine: isFinished ? "" : (existing?.partialLine || ""),
      partialTone: isFinished ? "normal" : (existing?.partialTone || "normal"),
      updatedAtMs: nowMs,
      expiresAtMs,
    };

    if (isFinished && !rawLines && existing?.partialLine) {
      entry.lines = [...entry.lines, parseAnsiLine(existing.partialLine, existing.partialTone || "normal")].slice(-MAX_LINES_PER_PANE);
      entry.lineCount += 1;
    }

    this.panes.set(key, entry);
    this.evictOverflowIfNeeded();
    return true;
  }

  applyPaneChunk(machineId, machineName, ev, nowMs) {
    const paneId = sanitizeShort(ev.paneId, 120);
    if (!paneId) return false;
    const rawChunk = typeof ev.chunk === "string" ? ev.chunk : "";
    if (!rawChunk) return false;

    const key = `${machineId}::${paneId}`;
    let pane = this.panes.get(key);
    if (!pane) {
      pane = {
        key,
        machineId,
        machineName,
        paneId,
        executedOn: machineName,
        routeChannel: "local",
        originCarrier: "cli",
        originContext: null,
        taskCategory: "general",
        commandSummary: "live task",
        lifecycle: "running",
        status: "running",
        startedAt: new Date(nowMs).toISOString(),
        finishedAt: null,
        exitCode: null,
        durationMs: null,
        peakRssMb: null,
        woken: false,
        lineCount: 0,
        lines: [],
        partialLine: "",
        partialTone: "normal",
        updatedAtMs: nowMs,
        expiresAtMs: null,
      };
      this.panes.set(key, pane);
      this.evictOverflowIfNeeded();
    }

    if (pane.lifecycle === "spawning") {
      pane.lifecycle = "running";
    }
    pane.updatedAtMs = nowMs;

    const defaultTone = defaultToneForStream(ev.stream);
    const normalized = rawChunk.replace(/\r\n/g, "\n");
    let carry = pane.partialLine;

    for (let i = 0; i < normalized.length; i += 1) {
      const ch = normalized[i];
      if (ch === "\n") {
        pane.lines.push(parseAnsiLine(carry, defaultTone));
        pane.lineCount += 1;
        carry = "";
      } else if (ch === "\r") {
        // Rewind only the current open partial line without mutating \n-committed lines
        carry = "";
      } else {
        carry += ch;
      }
    }

    pane.partialLine = carry.slice(-MAX_LINE_LENGTH);
    pane.partialTone = defaultTone;
    if (Number.isFinite(Number(ev.lineCount))) {
      pane.lineCount = Math.max(pane.lineCount, Number(ev.lineCount));
    }
    if (pane.lines.length > MAX_LINES_PER_PANE) {
      pane.lines.splice(0, pane.lines.length - MAX_LINES_PER_PANE);
    }

    return true;
  }

  applyPaneRemove(machineId, rawPaneId) {
    const paneId = sanitizeShort(rawPaneId, 120);
    if (!paneId) return false;
    return this.panes.delete(`${machineId}::${paneId}`);
  }

  evictOverflowIfNeeded() {
    while (this.panes.size > MAX_PANES) {
      let victimKey = null;
      for (const [k, pane] of this.panes.entries()) {
        if (pane.status !== "running") {
          victimKey = k;
          break;
        }
        if (!victimKey) victimKey = k;
      }
      if (!victimKey) break;
      this.panes.delete(victimKey);
    }
  }

  prune(nowMs = Date.now()) {
    let removed = false;
    for (const [key, pane] of this.panes.entries()) {
      const expired = pane.expiresAtMs !== null && nowMs >= pane.expiresAtMs;
      const staleRunning = pane.status === "running" && nowMs - pane.updatedAtMs > STALE_RUNNING_MS;
      if (expired || staleRunning) {
        this.panes.delete(key);
        removed = true;
      }
    }
    return removed;
  }

  snapshot(nowMs = Date.now(), { enabled = true } = {}) {
    this.prune(nowMs);
    if (!enabled) {
      return {
        enabled: false,
        updatedAt: new Date(nowMs).toISOString(),
        panes: [],
      };
    }

    const panes = [...this.panes.values()]
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.key.localeCompare(b.key))
      .map((pane) => {
        const displayLines = pane.partialLine
          ? [...pane.lines, parseAnsiLine(pane.partialLine, pane.partialTone || "normal")].slice(-MAX_LINES_PER_PANE)
          : pane.lines;
        return {
          key: pane.key,
          machineId: pane.machineId,
          machineName: pane.machineName,
          paneId: pane.paneId,
          executedOn: pane.executedOn,
          routeChannel: pane.routeChannel,
          originCarrier: pane.originCarrier,
          originContext: pane.originContext,
          taskCategory: pane.taskCategory,
          commandSummary: pane.commandSummary,
          lifecycle: pane.lifecycle,
          status: pane.status,
          startedAt: pane.startedAt,
          finishedAt: pane.finishedAt,
          exitCode: pane.exitCode,
          durationMs: pane.durationMs,
          peakRssMb: pane.peakRssMb,
          woken: pane.woken,
          lingerRemainingMs: pane.expiresAtMs !== null ? Math.max(0, pane.expiresAtMs - nowMs) : null,
          lineCount: pane.lineCount,
          lines: displayLines,
        };
      });

    return {
      enabled: true,
      updatedAt: new Date(nowMs).toISOString(),
      panes,
    };
  }
}
