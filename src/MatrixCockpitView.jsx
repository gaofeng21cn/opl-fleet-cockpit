import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { burnInShiftOffset } from "./desk-director.mjs";
import {
  advanceRadarSweep,
  computeCockpitBspRects,
  deriveMatrixStreams,
  didSweepCrossAngle,
  formatStreamInitLines,
  formatStreamTickLines,
  formatTpsShort,
  hexToRgba,
  normalizeAngle,
  reconcileMatrixPaneSlots,
} from "./matrix-cockpit-model.mjs";
import { harnessPresentation } from "./themes.mjs";

export { computeCockpitBspRects };

const MAX_BUFFER_LINES = 72;
const LINGER_DURATION_MS = 7_000;
const COLLAPSE_DURATION_MS = 280;
const RADAR_PERIOD_SEC = 5.0;
const RADAR_TRAIL_SPAN = 1.48; // ~85 deg phosphor trail behind beam
const TIME_FORMATTER_CACHE = new Map();

function formatClockLabel(dateInput, timeZone = "Asia/Shanghai") {
  const tz = String(timeZone || "Asia/Shanghai");
  let fmt = TIME_FORMATTER_CACHE.get(tz);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
        timeZone: tz,
      });
    } catch {
      fmt = new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
    }
    if (TIME_FORMATTER_CACHE.size > 8) TIME_FORMATTER_CACHE.clear();
    TIME_FORMATTER_CACHE.set(tz, fmt);
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
  return Number.isNaN(d.getTime()) ? "--:--:--" : fmt.format(d);
}

function stableHash(str) {
  let h = 2166136261;
  const text = String(str || "");
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function resolvePaneAccent(stream, theme, palette) {
  if (stream.kind === "cli") {
    if (stream.status === "failed" || stream.status === "timed_out") return palette?.danger || "#ff5c7c";
    return palette?.primary || "#38d891";
  }
  if (stream.kind === "bus") return palette?.primary || "#38d891";
  if (stream.kind === "sys") return palette?.secondary || "#38bdf8";
  if (stream.kind === "standby") return palette?.muted || "#95a8ba";
  return harnessPresentation(stream.harnessKey || "codex", theme).color;
}

function resolvePaneBadge(stream, theme) {
  if (stream.kind === "cli") return "CLI";
  if (stream.kind === "bus") return "BUS";
  if (stream.kind === "sys") return "SYS";
  if (stream.kind === "standby") return "IDLE";
  return harnessPresentation(stream.harnessKey || "codex", theme).short;
}

function formatCliDuration(durationMs) {
  const n = Number(durationMs);
  if (!Number.isFinite(n) || n < 0) return "";
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(1)}s`;
}

const MatrixTerminalPane = memo(function MatrixTerminalPane({
  slot,
  rect,
  lines,
  theme,
  palette,
  paused,
  reduceMotion,
  nowMs,
  onTogglePin,
  onHoverChange,
  onSelectMachine,
}) {
  const bodyRef = useRef(null);
  const { stream, lifecycle, pinned, hovered } = slot;
  const isCli = stream.kind === "cli";
  const isFailed = isCli && (stream.status === "failed" || stream.status === "timed_out");
  const accent = resolvePaneAccent(stream, theme, palette);
  const badge = resolvePaneBadge(stream, theme);
  const isWaiting = Boolean(stream.waiting);
  const isLingering = lifecycle === "lingering";
  const isCollapsing = lifecycle === "collapsing";
  const isSpawning = lifecycle === "spawning";
  const isWorking = isCli
    ? stream.status === "running"
    : !isLingering && !isCollapsing && (stream.tps > 0.05 || stream.activeSessions > 0 || stream.kind === "bus" || stream.kind === "sys");

  const remainMs = isLingering
    ? Math.max(0, Number.isFinite(slot.lingerRemainingMs) ? slot.lingerRemainingMs : (slot.lingerUntilMs || nowMs) - nowMs)
    : 0;
  const lingerDurationMs = isCli ? Math.max(LINGER_DURATION_MS, 12_000) : LINGER_DURATION_MS;
  const barWidthPct = isLingering ? Math.max(4, Math.min(100, (remainMs / lingerDurationMs) * 100)) : 100;

  let stateText = "READY";
  let stateClass = "";
  if (isCli) {
    if (stream.status === "running") {
      stateText = stream.woken ? "WOL" : "RUN";
      stateClass = "work";
    } else if (stream.status === "completed") {
      stateText = "OK";
      stateClass = "ok";
    } else if (stream.status === "timed_out") {
      stateText = "TIMEOUT";
      stateClass = "err";
    } else {
      stateText = Number.isFinite(stream.exitCode) ? `ERR ${stream.exitCode}` : "FAIL";
      stateClass = "err";
    }
  } else if (isWaiting) {
    stateText = "WAIT";
    stateClass = "wait";
  } else if (isCollapsing) {
    stateText = "CLOSE";
    stateClass = "linger";
  } else if (isLingering) {
    stateText = hovered ? `HOLD ${(remainMs / 1000).toFixed(1)}s` : `${(remainMs / 1000).toFixed(1)}s`;
    stateClass = "linger";
  } else if (pinned) {
    stateText = "PIN";
    stateClass = "pin";
  } else if (isWorking) {
    stateText = "LIVE";
    stateClass = "work";
  }

  const displayLines = useMemo(() => {
    if (!isCli) return lines;
    const raw = Array.isArray(stream.lines) ? stream.lines : [];
    if (!raw.length) {
      return [{
        key: `${slot.id}:init`,
        tone: "dim",
        text: `$ ${stream.commandSummary || "running"}`,
      }];
    }
    return raw.map((ln, idx) => ({
      key: `${slot.id}:cli:${idx}:${ln.text?.length || 0}`,
      tone: ln.tone || "normal",
      text: ln.text ?? "",
    }));
  }, [isCli, lines, slot.id, stream.commandSummary, stream.lines]);

  const lastKey = displayLines.length ? displayLines[displayLines.length - 1].key : "";
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 48 || el.scrollTop === 0) {
      el.scrollTop = el.scrollHeight;
    }
  }, [displayLines.length, lastKey]);

  const cpu = Number.isFinite(Number(stream.cpuPercent)) ? `${Math.round(Number(stream.cpuPercent))}%` : "--";
  const mem = Number.isFinite(Number(stream.memoryPercent)) ? `${Math.round(Number(stream.memoryPercent))}%` : "--";
  const dl = Number(stream.network?.downloadMbps ?? stream.hostNetwork?.downloadMbps);
  const ul = Number(stream.network?.uploadMbps ?? stream.hostNetwork?.uploadMbps);
  const cliDur = isCli ? formatCliDuration(stream.durationMs) : "";

  return (
    <article
      className={[
        "mc-bsp-pane",
        isCli ? "is-cli" : "",
        isFailed ? "is-failed" : "",
        isWorking ? "is-working" : "",
        isWaiting ? "is-waiting" : "",
        isSpawning ? "is-spawning" : "",
        isLingering ? "is-lingering" : "",
        isCollapsing ? "is-collapsing" : "",
        pinned ? "is-pinned" : "",
      ].filter(Boolean).join(" ")}
      style={{
        left: `${rect.x}%`,
        top: `${rect.y}%`,
        width: `${rect.w}%`,
        height: `${rect.h}%`,
        "--pane-accent": accent,
      }}
      data-pane-id={slot.id}
      data-lifecycle={lifecycle}
      onMouseEnter={() => onHoverChange(slot.id, true)}
      onMouseLeave={() => onHoverChange(slot.id, false)}
    >
      <div className="mc-pane-card">
        <div className="mc-pane-bar">
          <i style={{ width: `${barWidthPct}%` }} />
        </div>
        <header className="mc-pane-head">
          <div className="mc-pane-title">
            <span className={`mc-badge-harness ${isCli ? "is-cli" : ""}`}>{badge}</span>
            <button
              type="button"
              className="mc-badge-node"
              onClick={() => {
                if (stream.machineId && stream.machineId !== "fleet") {
                  onSelectMachine?.(stream.machineId);
                }
              }}
              title={stream.machineName}
            >
              {stream.machineName}
            </button>
            {isCli && stream.commandSummary ? (
              <span className="mc-pane-cmd" title={stream.commandSummary}>
                {stream.commandSummary}
              </span>
            ) : null}
            <span className={`mc-badge-state ${stateClass}`}>{stateText}</span>
          </div>
          <div className="mc-pane-kpis">
            {isCli ? (
              <>
                <strong>{cliDur || `${stream.lineCount || displayLines.length}L`}</strong>
                {cliDur ? <span className="mc-kpi-sess">{stream.lineCount || displayLines.length}L</span> : null}
              </>
            ) : (
              <>
                <strong>{formatTpsShort(stream.tps)} t/s</strong>
                {stream.activeSessions > 0 ? <span className="mc-kpi-sess">×{stream.activeSessions}</span> : null}
              </>
            )}
            {stream.kind !== "bus" && !isCli ? (
              <button
                type="button"
                className={`mc-pin-btn ${pinned ? "is-pinned" : ""}`}
                aria-pressed={pinned}
                onClick={(ev) => {
                  ev.stopPropagation();
                  onTogglePin(slot.id);
                }}
                title={pinned ? "Release pinned pane" : "Pin pane on wall"}
              >
                PIN
              </button>
            ) : null}
          </div>
        </header>
        <div ref={bodyRef} className="mc-pane-body" role="log" aria-live="off">
          {displayLines.map((ln, idx) => (
            <div key={ln.key} className={`mc-term-line tone-${ln.tone}`}>
              <span className="mc-term-text">{ln.text}</span>
              {idx === displayLines.length - 1 && isWorking && !paused && !reduceMotion ? (
                <span className="mc-cursor" aria-hidden="true">▋</span>
              ) : null}
            </div>
          ))}
        </div>
        <footer className="mc-pane-foot">
          {isCli ? (
            <>
              <span>{String(stream.originCarrier || "cli").toUpperCase()} · {String(stream.routeChannel || "local").toUpperCase()}</span>
              <span>{String(stream.taskCategory || "general").toUpperCase()}</span>
              <span>
                {Number.isFinite(Number(stream.peakRssMb))
                  ? `RSS ${Math.round(Number(stream.peakRssMb))}MB`
                  : stream.exitCode !== null && stream.exitCode !== undefined
                    ? `EXIT ${stream.exitCode}`
                    : "LIVE"}
              </span>
            </>
          ) : stream.kind === "bus" ? (
            <>
              <span>DL {Number.isFinite(dl) ? `${Math.round(dl)}Mb` : "--"}</span>
              <span>UL {Number.isFinite(ul) ? `${Math.round(ul)}Mb` : "--"}</span>
              <span>CCH {Math.round(stream.cachePercent || 0)}%</span>
            </>
          ) : (
            <>
              <span>CPU {cpu}</span>
              <span>MEM {mem}</span>
              <span>CCH {Math.round(stream.cachePercent || 0)}%</span>
            </>
          )}
        </footer>
      </div>
    </article>
  );
});

export function MatrixCockpitView({
  status,
  fleet,
  network = null,
  machines,
  selected,
  displayScope,
  theme = "obsidian",
  palette,
  reduceMotion,
  paused,
  isKioskUa,
  lastArrivalAt,
  tickerEntries = [],
  liveMatrix = null,
  liveCliEnabled = true,
  onSelectMachine,
}) {
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const radarCanvasRef = useRef(null);

  const [viewMode, setViewMode] = useState("auto"); // auto | wall | radar
  const [stageLayout, setStageLayout] = useState({ aspect: 16 / 9, width: 1200 });
  const [lockedId, setLockedId] = useState(null);
  const [contentSkipped, setContentSkipped] = useState(false);
  const [paneSlots, setPaneSlots] = useState([]);
  const [renderTick, setRenderTick] = useState(0);

  const timeZone = status?.site?.timeZone || "Asia/Shanghai";
  const livePanes = liveMatrix?.enabled === false ? [] : (liveMatrix?.panes || []);

  // Persistent stream buffers & lifecycle state
  const slotsRef = useRef([]);
  const buffersRef = useRef(new Map());
  const seenTickerIdsRef = useRef(new Set());
  const lineSeqRef = useRef(0);
  const lastProcessedArrivalRef = useRef(0);

  // Synced refs so radar animation loop & interval cadence NEVER tear down or reset on SSE updates
  const telemetryRef = useRef({
    status,
    fleet,
    network: network || status?.network || null,
    machines,
    selected,
    displayScope,
    theme,
    palette,
    lockedId,
    tickerEntries,
    livePanes,
    liveCliEnabled,
    timeZone,
    viewMode,
    lastArrivalAt,
  });
  telemetryRef.current = {
    status,
    fleet,
    network: network || status?.network || null,
    machines,
    selected,
    displayScope,
    theme,
    palette,
    lockedId,
    tickerEntries,
    livePanes,
    liveCliEnabled,
    timeZone,
    viewMode,
    lastArrivalAt,
  };

  const radarStateRef = useRef(null);
  if (!radarStateRef.current) {
    radarStateRef.current = {
      sweepAngle: normalizeAngle(-Math.PI / 2),
      coreAngle: 0,
      elapsedTotal: 0,
      lastFrameMs: 0,
      lastDatasetMs: 0,
      rainCols: Array.from({ length: 14 }, (_, idx) => ({
        side: idx < 7 ? "left" : "right",
        slot: idx % 7,
        y: (idx * 79) % 460,
        speed: 14 + (idx % 4) * 7,
        seed: idx * 17,
      })),
      nodeBlips: new Map(),
    };
  }
  const drawRadarFrameRef = useRef(null);

  const appendLines = useCallback((paneId, rawLines) => {
    if (!Array.isArray(rawLines) || !rawLines.length) return;
    let buf = buffersRef.current.get(paneId);
    if (!buf) {
      buf = { lines: [], seq: 0, nextCadenceMs: Date.now() + 260 + (stableHash(paneId) % 380) };
      buffersRef.current.set(paneId, buf);
    }
    for (const ln of rawLines) {
      lineSeqRef.current += 1;
      buf.lines.push({
        key: `${paneId}:${lineSeqRef.current}`,
        tone: ln.tone || "normal",
        text: ln.text,
      });
    }
    if (buf.lines.length > MAX_BUFFER_LINES) {
      buf.lines = buf.lines.slice(-MAX_BUFFER_LINES);
    }
  }, []);

  const syncStreamsAndSlots = useCallback((nowMs, { incomingTelemetry = false } = {}) => {
    const snap = telemetryRef.current;
    const derived = deriveMatrixStreams({
      machines: snap.machines,
      fleet: snap.fleet,
      network: snap.network,
      daily: snap.status?.daily,
      livePanes: snap.livePanes,
      liveCliEnabled: snap.liveCliEnabled,
      displayScope: snap.displayScope,
      selected: snap.selected,
      forceWall: snap.viewMode === "wall",
      maxPanes: null,
    });

    const { slots, events } = reconcileMatrixPaneSlots(slotsRef.current, derived, {
      nowMs,
      lingerMs: LINGER_DURATION_MS,
      collapseMs: COLLAPSE_DURATION_MS,
      maxPanes: null,
    });

    const stamp = formatClockLabel(nowMs, snap.timeZone);
    const activeEventIds = new Set();

    for (const ev of events) {
      if (ev.type === "removed") {
        buffersRef.current.delete(ev.id);
      } else if (ev.type === "spawn") {
        activeEventIds.add(ev.id);
        const slot = slots.find((s) => s.id === ev.id);
        if (slot) {
          if (slot.stream.kind === "cli") {
            buffersRef.current.set(ev.id, { lines: [], seq: 1, nextCadenceMs: nowMs + 60_000 });
          } else {
            const initLines = formatStreamInitLines(slot.stream, { stamp });
            buffersRef.current.set(ev.id, {
              lines: [],
              seq: 1,
              nextCadenceMs: nowMs + 240 + (stableHash(ev.id) % 420),
            });
            appendLines(ev.id, initLines);
          }
        }
      } else if (ev.type === "linger") {
        const slot = slots.find((s) => s.id === ev.id);
        if (slot?.stream.kind !== "cli") {
          appendLines(ev.id, [{ tone: "dim", text: `[${stamp}] [IDLE  ] STREAM QUIET · RECLAIM IN ${(LINGER_DURATION_MS / 1000).toFixed(0)}s (HOVER HOLD)` }]);
        }
      } else if (ev.type === "wake") {
        const slot = slots.find((s) => s.id === ev.id);
        if (slot?.stream.kind !== "cli") {
          appendLines(ev.id, [{ tone: "primary", text: `[${stamp}] [WAKE  ] SIGNAL RE-ACQUIRED · STREAM RESUMED` }]);
        }
      }
    }

    if (incomingTelemetry) {
      for (const slot of slots) {
        if (slot.stream.kind === "cli") continue;
        if (activeEventIds.has(slot.id)) continue;
        if (slot.lifecycle !== "running" && slot.lifecycle !== "spawning") continue;
        const buf = buffersRef.current.get(slot.id);
        const seq = buf ? buf.seq : 0;
        const lines = formatStreamTickLines(slot.stream, slot.prevStream, {
          stamp,
          seq,
          tickerEntries: snap.tickerEntries,
          seenTickerIds: seenTickerIdsRef.current,
        });
        appendLines(slot.id, lines);
        const updatedBuf = buffersRef.current.get(slot.id);
        if (updatedBuf) {
          updatedBuf.seq = seq + 1;
          if (seenTickerIdsRef.current.size > 48) seenTickerIdsRef.current.clear();
        }
      }
    }

    slotsRef.current = slots;
    setPaneSlots(slots);
    setRenderTick((t) => (t + 1) % 1_000_000);
  }, [appendLines]);

  // Reconcile immediately whenever telemetry props or viewMode update
  useEffect(() => {
    const arrivedNow = lastArrivalAt && lastArrivalAt !== lastProcessedArrivalRef.current;
    if (arrivedNow) lastProcessedArrivalRef.current = lastArrivalAt;
    syncStreamsAndSlots(Date.now(), { incomingTelemetry: Boolean(arrivedNow || slotsRef.current.length === 0) });
  }, [displayScope, fleet, lastArrivalAt, liveCliEnabled, livePanes, machines, network, selected, status?.daily, syncStreamsAndSlots, tickerEntries, viewMode]);

  const showRadar = viewMode === "radar" || (viewMode === "auto" && paneSlots.length === 0);

  // Measure stage dimensions for responsive BSP split & pane cap
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.height > 10 && rect.width > 10) {
        setStageLayout((prev) => {
          const nextAspect = rect.width / rect.height;
          if (Math.abs(prev.aspect - nextAspect) < 0.02 && Math.abs(prev.width - rect.width) < 12) {
            return prev;
          }
          return { aspect: nextAspect, width: rect.width };
        });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [showRadar]);

  // Pause background drawing when offscreen via content-visibility
  useEffect(() => {
    const node = rootRef.current;
    if (!node) return undefined;
    const onSkip = (ev) => setContentSkipped(Boolean(ev.skipped));
    node.addEventListener("contentvisibilityautostatechange", onSkip);
    return () => node.removeEventListener("contentvisibilityautostatechange", onSkip);
  }, []);

  // Staggered live terminal cadence & linger/collapse ticker while BSP wall is visible
  useEffect(() => {
    if (showRadar || paused || contentSkipped) return undefined;
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const now = Date.now();
      const snap = telemetryRef.current;
      const stamp = formatClockLabel(now, snap.timeZone);
      let mutated = false;

      if (!reduceMotion) {
        for (const slot of slotsRef.current) {
          if (slot.stream.kind === "cli") continue;
          if (slot.lifecycle !== "running" && slot.lifecycle !== "spawning") continue;
          const activeStream = slot.stream.tps > 0.05 || slot.stream.kind === "bus" || slot.stream.kind === "sys";
          if (!activeStream) continue;
          const buf = buffersRef.current.get(slot.id);
          if (!buf) continue;
          if (now >= buf.nextCadenceMs) {
            const lines = formatStreamTickLines(slot.stream, slot.prevStream, {
              stamp,
              seq: buf.seq,
              tickerEntries: snap.tickerEntries,
              seenTickerIds: seenTickerIdsRef.current,
            });
            appendLines(slot.id, lines);
            buf.seq += 1;
            const speedBoost = slot.stream.tps > 600 ? 0.8 : 1;
            const stepMs = Math.round((780 + ((buf.seq * 193 + stableHash(slot.id)) % 620)) * speedBoost);
            buf.nextCadenceMs = now + stepMs;
            mutated = true;
          }
        }
      }

      const hasTimedTransition = slotsRef.current.some(
        (s) => s.lifecycle === "lingering" || s.lifecycle === "collapsing" || s.lifecycle === "spawning",
      );
      if (hasTimedTransition) {
        syncStreamsAndSlots(now, { incomingTelemetry: false });
      } else if (mutated) {
        setRenderTick((t) => (t + 1) % 1_000_000);
      }
    }, 360);
    return () => clearInterval(timer);
  }, [appendLines, contentSkipped, paused, reduceMotion, showRadar, syncStreamsAndSlots]);

  const handleTogglePin = useCallback((paneId) => {
    const updated = slotsRef.current.map((s) => (
      s.id === paneId ? { ...s, pinned: !s.pinned, lifecycle: "running", lingerUntilMs: 0, lingerRemainingMs: 0 } : s
    ));
    slotsRef.current = updated;
    setPaneSlots(updated);
    const stamp = formatClockLabel(Date.now(), telemetryRef.current.timeZone);
    const target = updated.find((s) => s.id === paneId);
    if (target) {
      appendLines(paneId, [{
        tone: "secondary",
        text: `[${stamp}] [${target.pinned ? "PIN   " : "UNPIN "}] PANE ${target.pinned ? "LOCKED ON WALL" : "RELEASED TO AUTO RECLAIM"}`,
      }]);
    }
    setRenderTick((t) => (t + 1) % 1_000_000);
  }, [appendLines]);

  const handleHoverChange = useCallback((paneId, isHovered) => {
    const idx = slotsRef.current.findIndex((s) => s.id === paneId);
    if (idx < 0) return;
    if (slotsRef.current[idx].hovered === isHovered) return;
    const updated = slotsRef.current.slice();
    updated[idx] = { ...updated[idx], hovered: isHovered, lastTickAtMs: Date.now() };
    slotsRef.current = updated;
    if (updated[idx].lifecycle === "lingering") {
      setPaneSlots(updated);
    }
  }, []);

  // Continuous 360-degree Orbital Cyberdeck Radar animation loop
  // IMPORTANT: Dependencies omit SSE telemetry arrays (machines, fleet, palette, lockedId)
  // so SSE ticks NEVER cancel rAF or snap the radar beam back to 0!
  useEffect(() => {
    if (!showRadar) return undefined;
    const canvas = radarCanvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    const rs = radarStateRef.current;
    rs.lastFrameMs = 0;

    const drawFrame = (nowMs, forceStatic = false) => {
      const snap = telemetryRef.current;
      const currentPalette = snap.palette || {};
      const primary = currentPalette.primary || "#38d891";
      const secondary = currentPalette.secondary || "#38bdf8";
      const warn = currentPalette.warn || "#ffb21a";
      const muted = currentPalette.muted || "#95a8ba";
      const text = currentPalette.text || "#eef3f8";
      const grid = currentPalette.grid || "rgba(42, 64, 82, 0.34)";

      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.max(1, Math.floor(rect.width * dpr));
      const ch = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const w = rect.width;
      const h = rect.height;
      if (w < 20 || h < 20) return;

      const dt = !forceStatic && rs.lastFrameMs
        ? Math.min(0.05, Math.max(0, (nowMs - rs.lastFrameMs) / 1000))
        : 0.016;
      rs.lastFrameMs = nowMs;

      const animate = !forceStatic && !reduceMotion && !paused && !contentSkipped;
      const prevSweep = rs.sweepAngle;
      if (animate) {
        rs.sweepAngle = advanceRadarSweep(prevSweep, dt, RADAR_PERIOD_SEC);
        rs.coreAngle = normalizeAngle(rs.coreAngle - dt * 0.58);
        rs.elapsedTotal += dt;
      }

      if (nowMs - rs.lastDatasetMs >= 50 || forceStatic) {
        rs.lastDatasetMs = nowMs;
        canvas.dataset.sweepDeg = String(Math.round((rs.sweepAngle * 180) / Math.PI) % 360);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.5;
      const cy = h * 0.5;
      const baseR = Math.max(66, Math.min(w, h) * 0.37);

      // Perspective grid
      ctx.save();
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      const step = 38;
      for (let gx = cx % step; gx < w; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = cy % step; gy < h; gy += step) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
      ctx.restore();

      // Persistent edge matrix hex depth
      if (animate) {
        const edgeChars = "0123456789ABCDEF#/+:";
        ctx.save();
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillStyle = primary;
        for (const col of rs.rainCols) {
          col.y = (col.y + col.speed * dt * 1.45) % (h + 90);
          const x = col.side === "left" ? 8 + col.slot * 10 : w - 16 - col.slot * 10;
          for (let k = 0; k < 6; k++) {
            const yy = ((col.y - k * 13 + h + 90) % (h + 90)) - 30;
            if (yy < 0 || yy > h) continue;
            ctx.globalAlpha = k === 0 ? 0.16 : Math.max(0.02, 0.08 - k * 0.012);
            ctx.fillText(
              edgeChars[(col.seed + k + Math.floor(rs.elapsedTotal * 3)) % edgeChars.length],
              x,
              yy,
            );
          }
        }
        ctx.restore();
      }

      ctx.save();
      // Subtle crosshairs
      ctx.strokeStyle = hexToRgba(primary, 0.12);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - baseR, cy);
      ctx.lineTo(cx + baseR, cy);
      ctx.moveTo(cx, cy - baseR);
      ctx.lineTo(cx, cy + baseR);
      ctx.stroke();

      // 4 concentric orbital range rings
      ctx.strokeStyle = primary;
      [0.25, 0.54, 0.78, 0.98].forEach((ratio, idx) => {
        ctx.globalAlpha = idx === 0 ? 0.45 : idx === 3 ? 0.28 : 0.18;
        ctx.setLineDash(idx === 2 ? [4, 6] : []);
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * ratio, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.setLineDash([]);

      // Perimeter degree ticks & cardinal headings
      for (let deg = 0; deg < 360; deg += 5) {
        const major = deg % 30 === 0;
        const a = (deg * Math.PI) / 180 - Math.PI / 2;
        const rIn = baseR * (major ? 0.93 : 0.958);
        const rOut = baseR * 0.98;
        ctx.globalAlpha = major ? 0.52 : 0.2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
        ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
        ctx.stroke();
      }
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = muted;
      ctx.globalAlpha = 0.62;
      ctx.textAlign = "center";
      ctx.fillText("000", cx, cy - baseR * 1.03);
      ctx.fillText("180", cx, cy + baseR * 1.08);
      ctx.textAlign = "left";
      ctx.fillText("090", cx + baseR * 1.03, cy + 3);
      ctx.textAlign = "right";
      ctx.fillText("270", cx - baseR * 1.03, cy + 3);

      // Continuous 360° phosphor trailing sweep sector (never resets on SSE!)
      if (!reduceMotion) {
        const outerR = baseR * 0.98;
        const trailStart = rs.sweepAngle - RADAR_TRAIL_SPAN;
        if (typeof ctx.createConicGradient === "function") {
          const spanRatio = RADAR_TRAIL_SPAN / (Math.PI * 2);
          const grad = ctx.createConicGradient(trailStart, cx, cy);
          grad.addColorStop(0, hexToRgba(primary, 0));
          grad.addColorStop(spanRatio * 0.35, hexToRgba(primary, 0.08));
          grad.addColorStop(spanRatio * 0.72, hexToRgba(primary, 0.24));
          grad.addColorStop(spanRatio * 0.94, hexToRgba(primary, 0.46));
          grad.addColorStop(spanRatio, hexToRgba(primary, 0.62));
          grad.addColorStop(Math.min(0.999, spanRatio + 0.004), hexToRgba(primary, 0));
          grad.addColorStop(1, hexToRgba(primary, 0));
          ctx.globalAlpha = 1;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, outerR, trailStart, rs.sweepAngle, false);
          ctx.closePath();
          ctx.fill();
        } else {
          const steps = 10;
          for (let s = 0; s < steps; s++) {
            const a0 = trailStart + (s / steps) * RADAR_TRAIL_SPAN;
            const a1 = trailStart + ((s + 1) / steps) * RADAR_TRAIL_SPAN;
            ctx.globalAlpha = ((s + 1) / steps) * 0.38;
            ctx.fillStyle = primary;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, outerR, a0, a1, false);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Sharp glowing leading beam + perimeter tip bead
        const tipX = cx + Math.cos(rs.sweepAngle) * outerR;
        const tipY = cy + Math.sin(rs.sweepAngle) * outerR;
        ctx.globalAlpha = 0.94;
        ctx.strokeStyle = primary;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();

        ctx.fillStyle = text;
        ctx.beginPath();
        ctx.arc(tipX, tipY, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Counter-rotating core segmented reticle
      ctx.globalAlpha = 0.82;
      ctx.strokeStyle = primary;
      ctx.lineWidth = 1.6;
      for (let s = 0; s < 3; s++) {
        const a0 = rs.coreAngle + (s * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * 0.19, a0, a0 + 1.05);
        ctx.stroke();
      }
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
      const bearingDeg = String(Math.round((rs.sweepAngle * 180) / Math.PI + 90) % 360).padStart(3, "0");
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText("GATEWAY CORE", cx, cy + 19);
      ctx.fillStyle = secondary;
      ctx.globalAlpha = 0.78;
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillText(`BRG ${bearingDeg}°`, cx, cy + 31);

      // Orbital fleet machine nodes with beam-cross sonar ping flare
      const machineList = Array.isArray(snap.machines) ? snap.machines : [];
      machineList.forEach((m, idx) => {
        const isLive = m.status === "live";
        const isWait = isLive && m.pet?.state === "waiting";
        const ring = isLive ? 0.54 : 0.86;
        const nodeAngle = normalizeAngle(-0.65 + (idx / Math.max(1, machineList.length)) * Math.PI * 2);
        if (animate && didSweepCrossAngle(prevSweep, rs.sweepAngle, nodeAngle)) {
          rs.nodeBlips.set(m.machineId, nowMs);
        }
        const lastBlipMs = rs.nodeBlips.get(m.machineId) || 0;
        const blipAgeMs = lastBlipMs > 0 ? nowMs - lastBlipMs : 9_999;
        const blipIntensity = blipAgeMs < 1_500 ? 1 - blipAgeMs / 1_500 : 0;

        const nx = cx + Math.cos(nodeAngle) * baseR * ring;
        const ny = cy + Math.sin(nodeAngle) * baseR * ring;
        const nodeColor = isWait ? warn : isLive ? primary : muted;
        const focused = snap.lockedId === m.machineId;

        ctx.strokeStyle = nodeColor;
        ctx.lineWidth = focused ? 1.8 : 1;
        ctx.globalAlpha = focused ? 0.92 : Math.min(0.85, (isLive ? 0.42 : 0.2) + blipIntensity * 0.35);
        if (!isLive) ctx.setLineDash([4, 5]);
        const ctrlX = (cx + nx) * 0.5 + (ny - cy) * 0.12;
        const ctrlY = (cy + ny) * 0.5 - (nx - cx) * 0.12;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(ctrlX, ctrlY, nx, ny);
        ctx.stroke();
        ctx.setLineDash([]);

        if (isLive && !reduceMotion && !paused) {
          const t = (rs.elapsedTotal * 0.45 + nodeAngle) % 1;
          const px = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * ctrlX + t * t * nx;
          const py = (1 - t) * (1 - t) * cy + 2 * (1 - t) * t * ctrlY + t * t * ny;
          ctx.globalAlpha = 0.92;
          ctx.fillStyle = nodeColor;
          ctx.beginPath();
          ctx.arc(px, py, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        // Expanding sonar ring + phosphor flare when radar beam strikes this node
        if (blipIntensity > 0) {
          ctx.save();
          ctx.strokeStyle = nodeColor;
          ctx.lineWidth = 1.4;
          ctx.globalAlpha = blipIntensity * 0.8;
          ctx.beginPath();
          ctx.arc(nx, ny, 5 + (1 - blipIntensity) * 20, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.globalAlpha = 1;
        ctx.fillStyle = nodeColor;
        ctx.beginPath();
        ctx.arc(nx, ny, focused ? 5.5 : 4 + blipIntensity * 1.5, 0, Math.PI * 2);
        ctx.fill();

        if (focused) {
          ctx.strokeStyle = nodeColor;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(nx, ny, 10, 0, Math.PI * 2);
          ctx.stroke();
        }

        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = nx >= cx ? "left" : "right";
        const lx = nx >= cx ? nx + 10 : nx - 10;
        ctx.fillStyle = text;
        ctx.globalAlpha = 0.72 + blipIntensity * 0.28;
        const mTps = Number(m.oneMinute?.tps) || 0;
        const label = mTps > 0.05 ? `${m.machineName || m.machineId} · ${formatTpsShort(mTps)}` : (m.machineName || m.machineId);
        ctx.fillText(label, lx, ny + 3);
      });

      ctx.restore();
    };

    drawRadarFrameRef.current = drawFrame;
    drawFrame(performance.now(), reduceMotion || paused || contentSkipped);
    if (reduceMotion || paused || contentSkipped) return undefined;

    const onVisibility = () => {
      rs.lastFrameMs = 0;
    };
    document.addEventListener("visibilitychange", onVisibility);

    let rafId = 0;
    const tick = (now) => {
      drawFrame(now, false);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [contentSkipped, paused, reduceMotion, showRadar]);

  // Keep paused/reduced-motion radar frame crisp when telemetry or lock selection changes
  useEffect(() => {
    if (showRadar && (reduceMotion || paused || contentSkipped)) {
      drawRadarFrameRef.current?.(performance.now(), true);
    }
  }, [contentSkipped, lockedId, machines, palette, paused, reduceMotion, showRadar]);

  const bspRects = useMemo(
    () => computeCockpitBspRects(paneSlots.map((s) => s.id), stageLayout.aspect),
    [paneSlots, stageLayout.aspect],
  );
  const rectById = useMemo(() => {
    const map = new Map();
    for (const r of bspRects) map.set(r.id, r);
    return map;
  }, [bspRects]);

  const hasLiveCli = paneSlots.some((s) => s.stream?.kind === "cli");
  const paneDensity = paneSlots.length >= 6 ? "ultra" : paneSlots.length >= 3 ? "dense" : "normal";
  const shift = isKioskUa && !paused ? burnInShiftOffset(Date.now()) : { x: 0, y: 0 };
  const stampLabel = useMemo(() => formatClockLabel(status?.generatedAt || Date.now(), timeZone), [lastArrivalAt, status?.generatedAt, timeZone]);
  const nowMs = Date.now();
  void renderTick;

  return (
    <section
      ref={rootRef}
      className={`matrix-cockpit-view theme-${theme} ${showRadar ? "is-standby" : "is-active"}`}
      style={{ transform: `translate3d(${shift.x}px, ${shift.y}px, 0)` }}
    >
      <div className="matrix-cockpit-hudbar">
        <div className="mc-brand">
          <i className={`mc-dot ${showRadar ? "standby" : "live"}`} />
          <span>{showRadar ? "MATRIX // ORBITAL RADAR" : hasLiveCli ? "MATRIX // LIVE CLI" : "MATRIX // TELEMETRY WALL"}</span>
        </div>

        <div className="mc-hud-right">
          <div className="mc-mode-switch" role="group" aria-label="Matrix display mode">
            {["auto", "wall", "radar"].map((mode) => (
              <button
                key={mode}
                type="button"
                className={`mc-mode-btn ${viewMode === mode ? "is-active" : ""}`}
                aria-pressed={viewMode === mode}
                onClick={() => setViewMode(mode)}
              >
                {mode.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="mc-stats">
            <span>PANES <b>{showRadar ? 0 : paneSlots.length}</b></span>
            <span>FLEET <b>{fleet.liveMachineCount || 0}/{fleet.machineCount || 0}</b></span>
            <span>TPS <b>{formatTpsShort(fleet.oneMinuteTps)}</b></span>
            <span className="mc-stat-cache">CACHE <b>{Math.round(fleet.cachePercent || 0)}%</b></span>
          </div>
        </div>
      </div>

      <div className="matrix-cockpit-stage" ref={stageRef}>
        {showRadar ? (
          <div className="matrix-standby-shell">
            <canvas ref={radarCanvasRef} className="matrix-standby-canvas" aria-hidden="true" />
            <div className="matrix-standby-grid">
              <div className="mc-panel mc-roster">
                <div className="mc-panel-head">
                  <span>FLEET NODES</span>
                  <strong>{machines.filter((m) => m.status === "live").length}/{machines.length} LIVE</strong>
                </div>
                <div className="mc-roster-list">
                  {machines.map((m) => {
                    const isLocked = lockedId === m.machineId;
                    const isWait = m.status === "live" && m.pet?.state === "waiting";
                    return (
                      <button
                        type="button"
                        key={m.machineId}
                        className={`mc-node-row ${isLocked ? "locked" : ""} status-${m.status}`}
                        onClick={() => {
                          setLockedId(isLocked ? null : m.machineId);
                          onSelectMachine?.(m.machineId);
                        }}
                      >
                        <span className={`mc-node-dot ${isWait ? "wait" : m.status}`} />
                        <span className="mc-node-name">{m.machineName}</span>
                        <span className="mc-node-meta">
                          {isWait ? "WAIT" : m.oneMinute?.tps > 0.05 ? `${formatTpsShort(m.oneMinute.tps)}/s` : m.status.toUpperCase()}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mc-center-callout">
                <div className="mc-center-badge">
                  <span>SECTOR // {lockedId ? lockedId.toUpperCase() : "GATEWAY ORBIT"}</span>
                  <strong>
                    {fleet.liveMachineCount || 0} ONLINE · {formatTpsShort(fleet.oneMinuteTps)} T/S
                  </strong>
                </div>
              </div>

              <div className="mc-panel mc-bus">
                <div className="mc-panel-head">
                  <span>FLEET BUS</span>
                  <strong>SSE TELEMETRY</strong>
                </div>
                <div className="mc-bus-list">
                  {(tickerEntries.length ? tickerEntries.slice(0, 12) : [
                    { id: "boot-1", text: `[${stampLabel}] [GATEWAY] TELEMETRY STREAM LOCKED · ${machines.length} NODES`, tone: "normal" },
                    { id: "boot-2", text: `[${stampLabel}] [PRIVACY] ALLOWLISTED AGGREGATES ONLY`, tone: "normal" },
                  ]).map((entry) => (
                    <div key={entry.id} className={`mc-bus-row tone-${entry.tone || "normal"}`}>
                      {entry.text}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div
            className="matrix-bsp-layer"
            data-pane-density={paneDensity}
            data-pane-count={paneSlots.length}
          >
            {paneSlots.map((slot) => {
              const rect = rectById.get(slot.id) || { x: 0, y: 0, w: 100, h: 100 };
              const buf = buffersRef.current.get(slot.id);
              const lines = buf ? buf.lines : [];
              return (
                <MatrixTerminalPane
                  key={slot.id}
                  slot={slot}
                  rect={rect}
                  lines={lines}
                  theme={theme}
                  palette={palette}
                  paused={paused}
                  reduceMotion={reduceMotion}
                  nowMs={nowMs}
                  onTogglePin={handleTogglePin}
                  onHoverChange={handleHoverChange}
                  onSelectMachine={onSelectMachine}
                />
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
