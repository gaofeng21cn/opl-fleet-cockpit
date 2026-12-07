import { effectiveHostSessions, effectiveHostTps } from "./pet-motion.mjs";

const TAU = Math.PI * 2;
const SPARK_CHARS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];

/**
 * Parses a #rgb or #rrggbb hex color into an rgba(r, g, b, alpha) string.
 * Falls back to #38d891 (56, 216, 145) if an unexpected color string is given.
 */
export function hexToRgba(hex, alpha = 1) {
  const safeAlpha = Number.isFinite(Number(alpha)) ? Math.max(0, Math.min(1, Number(alpha))) : 1;
  const raw = typeof hex === "string" ? hex.trim() : "";
  let r = 56;
  let g = 216;
  let b = 145;

  if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
    r = Number.parseInt(raw.slice(1, 3), 16);
    g = Number.parseInt(raw.slice(3, 5), 16);
    b = Number.parseInt(raw.slice(5, 7), 16);
  } else if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    r = Number.parseInt(raw[1] + raw[1], 16);
    g = Number.parseInt(raw[2] + raw[2], 16);
    b = Number.parseInt(raw[3] + raw[3], 16);
  }

  return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
}

/**
 * Normalizes any angle in radians into [0, 2π).
 */
export function normalizeAngle(angle) {
  const n = Number(angle);
  if (!Number.isFinite(n)) return 0;
  const mod = n % TAU;
  return mod < 0 ? mod + TAU : mod;
}

/**
 * Advances the orbital radar sweep continuously clockwise without resetting across telemetry ticks.
 */
export function advanceRadarSweep(prevAngle, dtSec, periodSec = 5.0) {
  const safeDt = Number.isFinite(Number(dtSec)) ? Math.max(0, Math.min(0.05, Number(dtSec))) : 0;
  const safePeriod = Number.isFinite(Number(periodSec)) && periodSec > 0.2 ? Number(periodSec) : 5.0;
  const prev = normalizeAngle(prevAngle);
  if (safeDt <= 0) return prev;
  return normalizeAngle(prev + (safeDt / safePeriod) * TAU);
}

/**
 * Detects whether a clockwise radar step from prevAngle to nextAngle crosses targetAngle.
 * Handles 2π -> 0 wrap-around cleanly so each target pings once per full 360° revolution.
 */
export function didSweepCrossAngle(prevAngle, nextAngle, targetAngle) {
  const a0 = normalizeAngle(prevAngle);
  const a1 = normalizeAngle(nextAngle);
  const target = normalizeAngle(targetAngle);
  const step = (a1 - a0 + TAU) % TAU;
  if (step <= 1e-7 || step >= TAU - 1e-7) return false;
  const rel = (target - a0 + TAU) % TAU;
  return rel > 0 && rel <= step + 1e-7;
}

/**
 * Computes aspect-aware Binary Space Partitioning (BSP) percentage rects [0..100].
 * Mirrors OPL Fleet Matrix layout semantics with 100% area conservation and zero overlap.
 */
export function computeCockpitBspRects(ids, aspect = 16 / 9) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const safeAspect = Number.isFinite(aspect) && aspect > 0.1 ? aspect : 16 / 9;
  const out = [];

  function partition(list, x, y, w, h) {
    if (!list.length) return;
    if (list.length === 1) {
      out.push({ id: list[0], x, y, w, h });
      return;
    }
    const firstCount = Math.ceil(list.length / 2);
    const ratio = list.length === 3 ? 0.52 : firstCount / list.length;
    if (w * safeAspect >= h * 1.05) {
      const w1 = w * ratio;
      partition(list.slice(0, firstCount), x, y, w1, h);
      partition(list.slice(firstCount), x + w1, y, w - w1, h);
    } else {
      const h1 = h * ratio;
      partition(list.slice(0, firstCount), x, y, w, h1);
      partition(list.slice(firstCount), x, y + h1, w, h - h1);
    }
  }

  partition(ids, 0, 0, 100, 100);
  return out;
}

export function formatTpsShort(val) {
  const n = Number(val) || 0;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  if (n >= 10) return String(Math.round(n));
  if (n > 0) return n.toFixed(1);
  return "0";
}

export function formatCompactInt(val) {
  const n = Math.max(0, Number(val) || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

export function renderAsciiBar(ratio, width = 8) {
  const w = Math.max(2, Math.min(20, Math.round(width)));
  const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
  const filled = Math.round(clamped * w);
  return `${"█".repeat(filled)}${"░".repeat(w - filled)}`;
}

export function renderSparkline(history, maxPoints = 8) {
  const slice = Array.isArray(history) ? history.slice(-maxPoints) : [];
  if (!slice.length) return "▁▁▁▁▁▁";
  return slice
    .map((pt) => {
      const v = Number(pt?.tps ?? pt) || 0;
      if (v <= 0.1) return SPARK_CHARS[0];
      if (v < 20) return SPARK_CHARS[1];
      if (v < 60) return SPARK_CHARS[2];
      if (v < 150) return SPARK_CHARS[3];
      if (v < 350) return SPARK_CHARS[4];
      if (v < 700) return SPARK_CHARS[5];
      if (v < 1200) return SPARK_CHARS[6];
      return SPARK_CHARS[7];
    })
    .join("");
}

function isMachineWorking(machine) {
  if (!machine || machine.status !== "live") return false;
  return (
    effectiveHostTps(machine) > 0.05
    || effectiveHostSessions(machine) > 0
    || machine.pet?.state === "waiting"
  );
}

function matchesHostScope(pane, selected) {
  if (!pane || !selected) return true;
  const targetId = String(selected.machineId || "").toLowerCase();
  const targetName = String(selected.machineName || "").toLowerCase();
  const paneMachine = String(pane.machineId || "").toLowerCase();
  const paneExec = String(pane.executedOn || "").toLowerCase();
  const paneSourceName = String(pane.machineName || "").toLowerCase();
  return (
    (targetId && (paneMachine === targetId || paneExec === targetId))
    || (targetName && (paneSourceName === targetName || paneExec === targetName))
  );
}

function resolvePaneCap(maxPanes) {
  if (maxPanes === null || maxPanes === undefined || maxPanes === Infinity) return Infinity;
  const n = Number(maxPanes);
  if (!Number.isFinite(n) || n <= 0) return Infinity;
  return Math.max(1, Math.round(n));
}

/**
 * Projects live secret-redacted CLI panes relayed by the Cockpit Gateway into
 * Matrix stream descriptors. Running panes sort first; uncapped by default.
 */
export function deriveLiveCliStreams({
  livePanes = [],
  displayScope = "fleet",
  selected = null,
  maxPanes = null,
} = {}) {
  const cap = resolvePaneCap(maxPanes);
  const list = Array.isArray(livePanes) ? livePanes : [];
  const filtered = displayScope === "host" && selected
    ? list.filter((pane) => matchesHostScope(pane, selected))
    : list;

  const mapped = filtered
    .filter((pane) => pane && typeof pane === "object" && (pane.paneId || pane.key))
    .map((pane) => {
      const status = String(pane.status || "running");
      const lifecycle = String(pane.lifecycle || (status === "running" ? "running" : "lingering"));
      const paneKey = pane.key || `${pane.machineId || "node"}::${pane.paneId}`;
      const lingerRemainingMs = pane.lingerRemainingMs !== undefined && pane.lingerRemainingMs !== null
        && Number.isFinite(Number(pane.lingerRemainingMs))
        ? Math.max(0, Number(pane.lingerRemainingMs))
        : null;
      const lines = Array.isArray(pane.lines)
        ? pane.lines.map((ln) => (
            ln && typeof ln === "object" && typeof ln.text === "string"
              ? { text: ln.text, tone: ln.tone || "normal" }
              : { text: String(ln ?? ""), tone: "normal" }
          ))
        : [];
      return {
        id: `cli::${paneKey}`,
        kind: "cli",
        machineId: pane.machineId || pane.executedOn || "node",
        machineName: pane.executedOn || pane.machineName || pane.machineId || "NODE",
        sourceMachineName: pane.machineName || pane.machineId || "",
        platform: pane.routeChannel || "cli",
        routeChannel: pane.routeChannel || "local",
        originCarrier: pane.originCarrier || "cli",
        originContext: pane.originContext || null,
        taskCategory: pane.taskCategory || "general",
        commandSummary: pane.commandSummary || "task",
        status,
        lifecycle,
        startedAt: pane.startedAt || "",
        finishedAt: pane.finishedAt || null,
        exitCode: pane.exitCode ?? null,
        durationMs: pane.durationMs ?? null,
        peakRssMb: pane.peakRssMb ?? null,
        woken: Boolean(pane.woken),
        lingerRemainingMs,
        lineCount: Number(pane.lineCount) || lines.length,
        lines,
        harnessKey: "cli",
        tps: 0,
        activeSessions: status === "running" ? 1 : 0,
        requests: 0,
        waiting: false,
        cachePercent: 0,
      };
    });

  mapped.sort((a, b) => {
    const aRun = a.status === "running" ? 0 : 1;
    const bRun = b.status === "running" ? 0 : 1;
    if (aRun !== bRun) return aRun - bRun;
    return String(a.startedAt || "").localeCompare(String(b.startedAt || "")) || a.id.localeCompare(b.id);
  });

  return Number.isFinite(cap) ? mapped.slice(0, cap) : mapped;
}

/**
 * Derives concurrent BSP terminal streams without artificial pane caps.
 * When real secret-redacted CLI panes are active and liveCliEnabled=true,
 * every active CLI stream tiles dynamically and shrinks automatically as jobs finish.
 * Otherwise falls back seamlessly to Cockpit's allowlisted telemetry stream wall.
 */
export function deriveMatrixStreams({
  machines = [],
  fleet = {},
  network = null,
  daily = null,
  livePanes = [],
  liveCliEnabled = true,
  compactViewport = false,
  displayScope = "fleet",
  selected = null,
  forceWall = false,
  maxPanes = null,
} = {}) {
  void compactViewport;
  const cap = resolvePaneCap(maxPanes);
  if (liveCliEnabled && Array.isArray(livePanes) && livePanes.length > 0) {
    const cliStreams = deriveLiveCliStreams({
      livePanes,
      displayScope,
      selected,
      maxPanes: cap,
    });
    if (cliStreams.length > 0) {
      return cliStreams;
    }
  }
  const machineList = Array.isArray(machines) ? machines : [];

  const scopedMachines = displayScope === "host" && selected
    ? [selected]
    : machineList.filter((m) => m && (m.status === "live" || m.pet?.state === "waiting"));

  const workingMachines = scopedMachines.filter(isMachineWorking);
  const primary = [];

  for (const m of workingMachines) {
    const waiting = m.pet?.state === "waiting";
    const cachePercent = Number(m.oneMinute?.cachePercent ?? 0);
    const harnesses = m.harnesses && typeof m.harnesses === "object" ? Object.entries(m.harnesses) : [];
    const activeHarnesses = harnesses.filter(([, entry]) => {
      const t = Number(entry?.oneMinute?.tps ?? entry?.tps ?? 0);
      const s = Number(entry?.activeSessions) || 0;
      const r = Number(entry?.requests) || 0;
      return t > 0.05 || s > 0 || r > 0;
    });

    if (activeHarnesses.length > 0) {
      for (const [harnessKey, entry] of activeHarnesses) {
        const hTps = Number(entry?.oneMinute?.tps ?? entry?.tps ?? 0);
        const hSess = Number(entry?.activeSessions) || 0;
        const hReq = Number(entry?.requests) || 0;
        primary.push({
          id: `${m.machineId}::${harnessKey}`,
          kind: "harness",
          machineId: m.machineId,
          machineName: m.machineName || m.machineId,
          platform: m.platform || "node",
          status: m.status,
          harnessKey,
          tps: hTps,
          activeSessions: hSess,
          requests: hReq,
          waiting,
          cpuPercent: m.cpuPercent ?? null,
          memoryPercent: m.memoryPercent ?? null,
          cachePercent,
          oneMinute: m.oneMinute || null,
          fiveMinutes: m.fiveMinutes || null,
          hostNetwork: m.network || null,
          tpsHistory: Array.isArray(m.tpsHistory) ? m.tpsHistory : [],
        });
      }
    } else {
      primary.push({
        id: `${m.machineId}::agent`,
        kind: "host",
        machineId: m.machineId,
        machineName: m.machineName || m.machineId,
        platform: m.platform || "node",
        status: m.status,
        harnessKey: "codex",
        tps: effectiveHostTps(m),
        activeSessions: effectiveHostSessions(m),
        requests: Number(m.oneMinute?.requests) || 0,
        waiting,
        cpuPercent: m.cpuPercent ?? null,
        memoryPercent: m.memoryPercent ?? null,
        cachePercent,
        oneMinute: m.oneMinute || null,
        fiveMinutes: m.fiveMinutes || null,
        hostNetwork: m.network || null,
        tpsHistory: Array.isArray(m.tpsHistory) ? m.tpsHistory : [],
      });
    }
  }

  primary.sort((a, b) => {
    if (a.waiting !== b.waiting) return a.waiting ? -1 : 1;
    const tpsDiff = (Number(b.tps) || 0) - (Number(a.tps) || 0);
    if (Math.abs(tpsDiff) > 0.05) return tpsDiff;
    return a.id.localeCompare(b.id);
  });

  if (primary.length > 0) {
    const out = Number.isFinite(cap) ? primary.slice(0, cap) : primary.slice();

    // If workload fits inside 1-2 harness streams, split out a live SYS probe pane for multi-window cadence
    if (out.length < 3 && out.length < cap) {
      const hotMachine = [...workingMachines].sort((a, b) => effectiveHostTps(b) - effectiveHostTps(a))[0];
      if (hotMachine) {
        out.push({
          id: `${hotMachine.machineId}::sys`,
          kind: "sys",
          machineId: hotMachine.machineId,
          machineName: hotMachine.machineName || hotMachine.machineId,
          platform: hotMachine.platform || "node",
          status: hotMachine.status,
          harnessKey: "sys",
          tps: effectiveHostTps(hotMachine),
          activeSessions: effectiveHostSessions(hotMachine),
          requests: Number(hotMachine.oneMinute?.requests) || 0,
          waiting: hotMachine.pet?.state === "waiting",
          cpuPercent: hotMachine.cpuPercent ?? null,
          memoryPercent: hotMachine.memoryPercent ?? null,
          cachePercent: Number(hotMachine.oneMinute?.cachePercent ?? 0),
          oneMinute: hotMachine.oneMinute || null,
          fiveMinutes: hotMachine.fiveMinutes || null,
          hostNetwork: hotMachine.network || null,
          tpsHistory: Array.isArray(hotMachine.tpsHistory) ? hotMachine.tpsHistory : [],
        });
      }
    }

    // Add companion Fleet Telemetry Bus pane whenever spare BSP capacity remains
    if (out.length < cap) {
      out.push(buildBusStream({ fleet, network, daily, scopedMachines }));
    }

    return Number.isFinite(cap) ? out.slice(0, cap) : out;
  }

  if (!forceWall) return [];

  // Manual WALL mode during standby: tile live/scoped host monitors + Fleet Bus
  const standbySources = scopedMachines.length ? scopedMachines : machineList;
  const standbyCap = Number.isFinite(cap) ? Math.max(1, Math.min(4, cap - 1)) : standbySources.length;
  const standbyStreams = standbySources.slice(0, standbyCap).map((m) => ({
    id: `${m.machineId}::standby`,
    kind: "standby",
    machineId: m.machineId,
    machineName: m.machineName || m.machineId,
    platform: m.platform || "node",
    status: m.status || "offline",
    harnessKey: "other",
    tps: effectiveHostTps(m),
    activeSessions: effectiveHostSessions(m),
    requests: Number(m.oneMinute?.requests) || 0,
    waiting: m.status === "live" && m.pet?.state === "waiting",
    cpuPercent: m.cpuPercent ?? null,
    memoryPercent: m.memoryPercent ?? null,
    cachePercent: Number(m.oneMinute?.cachePercent ?? 0),
    oneMinute: m.oneMinute || null,
    fiveMinutes: m.fiveMinutes || null,
    hostNetwork: m.network || null,
    tpsHistory: Array.isArray(m.tpsHistory) ? m.tpsHistory : [],
  }));

  if (standbyStreams.length < cap) {
    standbyStreams.push(buildBusStream({ fleet, network, daily, scopedMachines }));
  }

  return Number.isFinite(cap) ? standbyStreams.slice(0, cap) : standbyStreams;
}

function buildBusStream({ fleet = {}, network = null, daily = null, scopedMachines = [] }) {
  return {
    id: "fleet::bus",
    kind: "bus",
    machineId: "fleet",
    machineName: "FLEET GATEWAY",
    platform: "SSE",
    status: fleet?.status || "live",
    harnessKey: "bus",
    tps: Number(fleet?.oneMinuteTps) || 0,
    activeSessions: Number(fleet?.activeSessions) || 0,
    requests: Number(fleet?.oneMinuteRequests) || 0,
    waiting: scopedMachines.some((m) => m.status === "live" && m.pet?.state === "waiting"),
    cpuPercent: fleet?.cpuPercent ?? null,
    memoryPercent: fleet?.memoryPercent ?? null,
    cachePercent: Number(fleet?.cachePercent ?? 0),
    fleet,
    network,
    daily,
    liveCount: Number(fleet?.liveMachineCount) || scopedMachines.filter((m) => m.status === "live").length,
    totalCount: Number(fleet?.machineCount) || scopedMachines.length,
    tpsHistory: Array.isArray(fleet?.tpsHistory) ? fleet.tpsHistory : [],
  };
}

/**
 * Reconciles mounted BSP pane slots against incoming telemetry streams.
 * Preserves existing pane array positions so windows never jump on TPS variance,
 * while driving spawn -> running -> lingering (hover-freezable) -> collapsing lifecycles.
 */
export function reconcileMatrixPaneSlots(
  prevSlots = [],
  nextStreams = [],
  { nowMs = Date.now(), lingerMs = 7_000, collapseMs = 280, maxPanes = null } = {},
) {
  const cap = resolvePaneCap(maxPanes);
  const incomingById = new Map();
  for (const s of Array.isArray(nextStreams) ? nextStreams : []) {
    if (s?.id && !incomingById.has(s.id)) incomingById.set(s.id, s);
  }

  const slots = [];
  const events = [];
  const keptIds = new Set();

  for (const slot of Array.isArray(prevSlots) ? prevSlots : []) {
    if (!slot?.id) continue;
    const matched = incomingById.get(slot.id);
    if (matched) {
      keptIds.add(slot.id);
      if (matched.kind === "cli") {
        const nextLifecycle = matched.lifecycle === "collapsing"
          ? "collapsing"
          : matched.status !== "running" || matched.lifecycle === "lingering"
            ? "lingering"
            : slot.lifecycle === "spawning" && nowMs - (slot.spawnedAtMs || 0) < 320
              ? "spawning"
              : "running";
        const remain = nextLifecycle === "lingering"
          ? (Number.isFinite(Number(matched.lingerRemainingMs)) ? Math.max(0, Number(matched.lingerRemainingMs)) : lingerMs)
          : 0;
        slots.push({
          ...slot,
          prevStream: slot.stream,
          stream: matched,
          lifecycle: nextLifecycle,
          lingerUntilMs: nextLifecycle === "lingering" ? nowMs + remain : 0,
          lingerRemainingMs: remain,
          collapseUntilMs: nextLifecycle === "collapsing" ? (slot.collapseUntilMs || nowMs + collapseMs) : 0,
          lastTickAtMs: nowMs,
        });
        continue;
      }
      const wasWaking = slot.lifecycle === "lingering" || slot.lifecycle === "collapsing";
      const nextLifecycle = wasWaking
        ? "running"
        : slot.lifecycle === "spawning" && nowMs - (slot.spawnedAtMs || 0) < 320
          ? "spawning"
          : "running";
      if (wasWaking) {
        events.push({ id: slot.id, type: "wake" });
      }
      slots.push({
        ...slot,
        prevStream: slot.stream,
        stream: matched,
        lifecycle: nextLifecycle,
        lingerUntilMs: 0,
        lingerRemainingMs: 0,
        collapseUntilMs: 0,
        lastTickAtMs: nowMs,
      });
      continue;
    }

    // Stream went idle/inactive
    if (slot.pinned) {
      keptIds.add(slot.id);
      slots.push({
        ...slot,
        prevStream: slot.stream,
        stream: { ...slot.stream, tps: 0, activeSessions: 0, requests: 0 },
        lifecycle: "running",
        lingerUntilMs: 0,
        lingerRemainingMs: 0,
        collapseUntilMs: 0,
      });
      continue;
    }

    if (slot.stream?.kind === "cli") {
      if (slot.lifecycle === "collapsing") {
        if (nowMs < (slot.collapseUntilMs || 0)) {
          keptIds.add(slot.id);
          slots.push({ ...slot, lastTickAtMs: nowMs });
        } else {
          events.push({ id: slot.id, type: "removed" });
        }
      } else {
        keptIds.add(slot.id);
        events.push({ id: slot.id, type: "collapse" });
        slots.push({
          ...slot,
          lifecycle: "collapsing",
          lingerRemainingMs: 0,
          collapseUntilMs: nowMs + collapseMs,
          lastTickAtMs: nowMs,
        });
      }
      continue;
    }

    if (slot.lifecycle === "spawning" || slot.lifecycle === "running") {
      keptIds.add(slot.id);
      events.push({ id: slot.id, type: "linger" });
      slots.push({
        ...slot,
        prevStream: slot.stream,
        stream: { ...slot.stream, tps: 0, activeSessions: 0, requests: 0 },
        lifecycle: "lingering",
        lingerUntilMs: nowMs + lingerMs,
        lingerRemainingMs: lingerMs,
        collapseUntilMs: 0,
        lastTickAtMs: nowMs,
      });
      continue;
    }

    if (slot.lifecycle === "lingering") {
      const prevRemaining = Number.isFinite(slot.lingerRemainingMs)
        ? slot.lingerRemainingMs
        : Math.max(0, (slot.lingerUntilMs || nowMs) - nowMs);
      if (slot.hovered) {
        keptIds.add(slot.id);
        slots.push({
          ...slot,
          lingerUntilMs: nowMs + prevRemaining,
          lingerRemainingMs: prevRemaining,
          lastTickAtMs: nowMs,
        });
      } else {
        const dt = Math.max(0, nowMs - (slot.lastTickAtMs || nowMs));
        const remaining = Math.max(0, prevRemaining - dt);
        if (remaining > 0 && nowMs < (slot.lingerUntilMs || nowMs + remaining)) {
          keptIds.add(slot.id);
          slots.push({
            ...slot,
            lingerUntilMs: nowMs + remaining,
            lingerRemainingMs: remaining,
            lastTickAtMs: nowMs,
          });
        } else {
          keptIds.add(slot.id);
          events.push({ id: slot.id, type: "collapse" });
          slots.push({
            ...slot,
            lifecycle: "collapsing",
            lingerRemainingMs: 0,
            collapseUntilMs: nowMs + collapseMs,
            lastTickAtMs: nowMs,
          });
        }
      }
      continue;
    }

    if (slot.lifecycle === "collapsing") {
      if (nowMs < (slot.collapseUntilMs || 0)) {
        keptIds.add(slot.id);
        slots.push({ ...slot, lastTickAtMs: nowMs });
      } else {
        events.push({ id: slot.id, type: "removed" });
      }
    }
  }

  for (const stream of incomingById.values()) {
    if (slots.length >= cap) break;
    if (keptIds.has(stream.id)) continue;
    keptIds.add(stream.id);
    events.push({ id: stream.id, type: "spawn" });
    const isCliLingering = stream.kind === "cli" && (stream.status !== "running" || stream.lifecycle === "lingering");
    const initRemain = isCliLingering
      ? (Number.isFinite(Number(stream.lingerRemainingMs)) ? Math.max(0, Number(stream.lingerRemainingMs)) : lingerMs)
      : 0;
    slots.push({
      id: stream.id,
      stream,
      prevStream: null,
      lifecycle: isCliLingering ? "lingering" : "spawning",
      spawnedAtMs: nowMs,
      lingerUntilMs: isCliLingering ? nowMs + initRemain : 0,
      lingerRemainingMs: initRemain,
      collapseUntilMs: 0,
      pinned: false,
      hovered: false,
      lastTickAtMs: nowMs,
    });
  }

  return { slots: Number.isFinite(cap) ? slots.slice(0, cap) : slots, events };
}

function formatDeltaTps(curr, prev) {
  if (prev === null || prev === undefined) return "+0.0";
  const d = (Number(curr) || 0) - (Number(prev) || 0);
  if (Math.abs(d) < 0.05) return "±0.0";
  return `${d > 0 ? "+" : ""}${Math.abs(d) >= 100 ? Math.round(d) : d.toFixed(1)}`;
}

/**
 * Generates initial attach/handshake lines for a newly split Matrix pane.
 * Uses only allowlisted aggregate telemetry fields.
 */
export function formatStreamInitLines(stream, { stamp = "--:--:--" } = {}) {
  const hostTag = String(stream.machineName || stream.machineId || "NODE").toUpperCase();
  const platTag = String(stream.platform || "NODE").toUpperCase();
  const cpuPct = Number.isFinite(Number(stream.cpuPercent)) ? Math.round(Number(stream.cpuPercent)) : null;
  const memPct = Number.isFinite(Number(stream.memoryPercent)) ? Math.round(Number(stream.memoryPercent)) : null;

  if (stream.kind === "bus") {
    const dl = Number(stream.network?.downloadMbps);
    const ul = Number(stream.network?.uploadMbps);
    const rtt = Number(stream.network?.latencyMs);
    const netText = Number.isFinite(dl) || Number.isFinite(ul)
      ? `DL=${Number.isFinite(dl) ? dl.toFixed(0) : "--"}Mb · UL=${Number.isFinite(ul) ? ul.toFixed(0) : "--"}Mb${Number.isFinite(rtt) ? ` · RTT=${rtt.toFixed(0)}ms` : ""}`
      : "WAN=STANDBY";
    return [
      { tone: "dim", text: `[${stamp}] [BUS   ] SSE TELEMETRY GATEWAY · ${stream.liveCount}/${stream.totalCount} NODES LIVE` },
      { tone: "primary", text: `[${stamp}] [FLEET ] AGG=${formatTpsShort(stream.tps)} t/s · SESS=×${stream.activeSessions} · RPM=${stream.requests} · CCH=${Math.round(stream.cachePercent)}%` },
      { tone: "secondary", text: `[${stamp}] [WAN   ] ${netText}` },
      { tone: "dim", text: `[${stamp}] [POLICY] ALLOWLISTED AGGREGATES ONLY · ZERO RAW PAYLOADS` },
    ];
  }

  if (stream.kind === "sys") {
    const inTok = formatCompactInt(stream.oneMinute?.inputTokens);
    const outTok = formatCompactInt(stream.oneMinute?.outputTokens);
    const rsnTok = formatCompactInt(stream.oneMinute?.reasoningOutputTokens);
    return [
      { tone: "dim", text: `[${stamp}] [PROBE ] ${hostTag} (${platTag}) · HOST KERNEL TELEMETRY` },
      { tone: "secondary", text: `[${stamp}] [CPU   ] ${cpuPct === null ? "--" : `${cpuPct}%`} [${renderAsciiBar((cpuPct ?? 0) / 100)}] · MEM ${memPct === null ? "--" : `${memPct}%`} [${renderAsciiBar((memPct ?? 0) / 100)}]` },
      { tone: "normal", text: `[${stamp}] [TOKENS] IN=${inTok} · OUT=${outTok} · RSN=${rsnTok} · CCH=${Math.round(stream.cachePercent)}%` },
      { tone: "primary", text: `[${stamp}] [WAVE  ] ${renderSparkline(stream.tpsHistory)} · 1M=${formatTpsShort(stream.tps)} t/s` },
    ];
  }

  const chanLabel = String(stream.harnessKey || "AGENT").toUpperCase();
  const inTok = formatCompactInt(stream.oneMinute?.inputTokens);
  const outTok = formatCompactInt(stream.oneMinute?.outputTokens);
  const cchTok = formatCompactInt(stream.oneMinute?.cachedInputTokens);
  const dl = Number(stream.hostNetwork?.downloadMbps);
  const ul = Number(stream.hostNetwork?.uploadMbps);
  const netStr = Number.isFinite(dl) ? `${Math.round(dl)}/${Number.isFinite(ul) ? Math.round(ul) : 0}Mb` : "LINK=OK";

  const lines = [
    { tone: "dim", text: `[${stamp}] [ATTACH] ${hostTag} :: ${chanLabel} (${platTag}) · STATUS=${String(stream.status || "live").toUpperCase()}` },
    { tone: stream.tps > 0 ? "primary" : "normal", text: `[${stamp}] [FLOW  ] 1M=${formatTpsShort(stream.tps)} t/s · SESS=×${stream.activeSessions} · RPM=${stream.requests} · CCH=${Math.round(stream.cachePercent)}%` },
    { tone: "secondary", text: `[${stamp}] [TOKENS] IN=${inTok} · OUT=${outTok} · CACHE=${cchTok}` },
    { tone: "normal", text: `[${stamp}] [HOST  ] CPU=${cpuPct === null ? "--" : `${cpuPct}%`} [${renderAsciiBar((cpuPct ?? 0) / 100, 6)}] · MEM=${memPct === null ? "--" : `${memPct}%`} · NET=${netStr}` },
  ];

  if (stream.waiting) {
    lines.push({ tone: "warn", text: `[${stamp}] [ATTN  ] OPERATOR INPUT REQUIRED ON ${hostTag}` });
  }
  return lines;
}

/**
 * Generates 1-2 scrolling terminal log lines for an incoming telemetry tick or staggered cadence beat.
 */
export function formatStreamTickLines(
  stream,
  prevStream = null,
  { stamp = "--:--:--", seq = 0, tickerEntries = [], seenTickerIds = null } = {},
) {
  const facet = Math.abs(Math.trunc(seq)) % 4;
  const out = [];
  const deltaStr = formatDeltaTps(stream.tps, prevStream?.tps);
  const cpuPct = Number.isFinite(Number(stream.cpuPercent)) ? Math.round(Number(stream.cpuPercent)) : null;
  const memPct = Number.isFinite(Number(stream.memoryPercent)) ? Math.round(Number(stream.memoryPercent)) : null;

  if (stream.kind === "bus") {
    if (Array.isArray(tickerEntries) && tickerEntries.length) {
      const latest = tickerEntries[0];
      if (latest?.id && (!seenTickerIds || !seenTickerIds.has(latest.id))) {
        seenTickerIds?.add(latest.id);
        const tone = latest.tone === "warn" ? "warn" : latest.tone === "danger" ? "danger" : "primary";
        out.push({ tone, text: `[${stamp}] [EVENT ] ${latest.text}` });
      }
    }
    if (facet === 0) {
      out.push({
        tone: "primary",
        text: `[${stamp}] [FLEET ] 1M=${formatTpsShort(stream.tps)} t/s (${deltaStr}) · 5M=${formatTpsShort(stream.fleet?.fiveMinuteTps)} · SESS=×${stream.activeSessions}`,
      });
    } else if (facet === 1) {
      const dl = Number(stream.network?.downloadMbps);
      const ul = Number(stream.network?.uploadMbps);
      const clients = stream.network?.clients;
      out.push({
        tone: "secondary",
        text: `[${stamp}] [WAN   ] DL=${Number.isFinite(dl) ? dl.toFixed(1) : "--"}Mb · UL=${Number.isFinite(ul) ? ul.toFixed(1) : "--"}Mb · CLIENTS=${clients ?? "--"}`,
      });
    } else if (facet === 2) {
      const dailyTok = formatCompactInt(stream.daily?.totalTokens);
      const peakTps = formatTpsShort(stream.daily?.peakOneMinuteTps);
      out.push({
        tone: "normal",
        text: `[${stamp}] [DAILY ] TOTAL=${dailyTok} tok · PEAK=${peakTps} t/s · CCH=${Math.round(stream.cachePercent)}%`,
      });
    } else {
      out.push({
        tone: "dim",
        text: `[${stamp}] [PULSE ] ${renderSparkline(stream.tpsHistory, 10)} · NODES=${stream.liveCount}/${stream.totalCount} ONLINE`,
      });
    }
    return out;
  }

  if (stream.kind === "sys") {
    if (facet === 0) {
      out.push({
        tone: "secondary",
        text: `[${stamp}] [CPU   ] LOAD=${cpuPct === null ? "--" : `${cpuPct}%`} [${renderAsciiBar((cpuPct ?? 0) / 100)}] · 1M=${formatTpsShort(stream.tps)} t/s`,
      });
    } else if (facet === 1) {
      out.push({
        tone: "normal",
        text: `[${stamp}] [MEM   ] USED=${memPct === null ? "--" : `${memPct}%`} [${renderAsciiBar((memPct ?? 0) / 100)}] · CCH=${Math.round(stream.cachePercent)}%`,
      });
    } else if (facet === 2) {
      const dl = Number(stream.hostNetwork?.downloadMbps);
      const ul = Number(stream.hostNetwork?.uploadMbps);
      out.push({
        tone: "primary",
        text: `[${stamp}] [IO    ] RX=${Number.isFinite(dl) ? dl.toFixed(1) : "--"}Mb · TX=${Number.isFinite(ul) ? ul.toFixed(1) : "--"}Mb · RPM=${stream.requests}`,
      });
    } else {
      out.push({
        tone: "normal",
        text: `[${stamp}] [TOKS  ] IN=${formatCompactInt(stream.oneMinute?.inputTokens)} · OUT=${formatCompactInt(stream.oneMinute?.outputTokens)} · RSN=${formatCompactInt(stream.oneMinute?.reasoningOutputTokens)}`,
      });
    }
    return out;
  }

  // harness / host / standby panes
  if (stream.waiting) {
    out.push({
      tone: "warn",
      text: `[${stamp}] [ATTN  ] AWAITING HUMAN APPROVAL · SESS=×${stream.activeSessions} · HELD`,
    });
  }

  const ratio = Math.min(1, (Number(stream.tps) || 0) / 1200);
  if (facet === 0) {
    out.push({
      tone: stream.tps > 0 ? "primary" : "dim",
      text: `[${stamp}] [FLOW  ] ${formatTpsShort(stream.tps)} t/s (${deltaStr}) [${renderAsciiBar(ratio, 8)}] · ×${stream.activeSessions} · ${stream.requests} rpm`,
    });
  } else if (facet === 1) {
    out.push({
      tone: "secondary",
      text: `[${stamp}] [TOKS  ] IN=${formatCompactInt(stream.oneMinute?.inputTokens)} · OUT=${formatCompactInt(stream.oneMinute?.outputTokens)} · CCH=${Math.round(stream.cachePercent)}%`,
    });
  } else if (facet === 2) {
    const dl = Number(stream.hostNetwork?.downloadMbps);
    const ul = Number(stream.hostNetwork?.uploadMbps);
    const io = Number.isFinite(dl) ? `IO=${Math.round(dl)}/${Number.isFinite(ul) ? Math.round(ul) : 0}Mb` : "IO=--";
    out.push({
      tone: "normal",
      text: `[${stamp}] [SYS   ] CPU=${cpuPct === null ? "--" : `${cpuPct}%`} · MEM=${memPct === null ? "--" : `${memPct}%`} · ${io}`,
    });
  } else {
    const fiveM = formatTpsShort(stream.fiveMinutes?.tps);
    out.push({
      tone: "dim",
      text: `[${stamp}] [WAVE  ] ${renderSparkline(stream.tpsHistory, 8)} · 5M=${fiveM} t/s · ${String(stream.harnessKey || "NODE").toUpperCase()}`,
    });
  }

  return out;
}
