import { useEffect, useMemo, useRef, useState } from "react";
import { burnInShiftOffset } from "./desk-director.mjs";
import { effectiveHostSessions, effectiveHostTps } from "./pet-motion.mjs";
import { harnessPresentation } from "./themes.mjs";

/**
 * Computes aspect-aware Binary Space Partitioning (BSP) percentage rects [0..100].
 * Mirrors OPL Fleet Matrix layout semantics for seamless dual-surface parity.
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

function formatTpsShort(val) {
  const n = Number(val) || 0;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  if (n >= 10) return String(Math.round(n));
  if (n > 0) return n.toFixed(1);
  return "0";
}

function buildSanitizedMachineStream(machine, theme, stampLabel) {
  const hostTps = effectiveHostTps(machine);
  const sess = effectiveHostSessions(machine);
  const rpm = Number(machine.oneMinute?.requests) || 0;
  const cachePct = Number(machine.oneMinute?.cachePercent ?? 0);
  const cpu = Number.isFinite(Number(machine.cpuPercent)) ? `${Math.round(Number(machine.cpuPercent))}%` : "--";
  const mem = Number.isFinite(Number(machine.memoryPercent)) ? `${Math.round(Number(machine.memoryPercent))}%` : "--";
  const stateTag = String(machine.pet?.state || (machine.status === "live" ? "idle" : machine.status || "offline")).toUpperCase();

  const lines = [
    { tone: "dim", text: `[${stampLabel}] LINK :: ${String(machine.platform || "node").toUpperCase()} · STATUS=${String(machine.status || "unknown").toUpperCase()}` },
    { tone: hostTps > 0 ? "primary" : "normal", text: `[RATE] 1M=${formatTpsShort(hostTps)} t/s · RPM=${rpm} · SESS=×${sess} · CACHE=${Math.round(cachePct)}%` },
    { tone: "normal", text: `[HOST] CPU=${cpu} · MEM=${mem} · ACT=${stateTag}` },
  ];

  if (machine.harnesses && typeof machine.harnesses === "object") {
    const entries = Object.entries(machine.harnesses)
      .slice(0, 4)
      .map(([k, v]) => {
        const meta = harnessPresentation(k, theme);
        const hTps = formatTpsShort(v?.oneMinute?.tps ?? v?.tps ?? 0);
        const hSess = Number(v?.activeSessions) || 0;
        return `${meta.short}:${hTps}t/s${hSess > 0 ? `×${hSess}` : ""}`;
      });
    if (entries.length) {
      lines.push({ tone: "secondary", text: `[HARNESS] ${entries.join(" | ")}` });
    }
  }

  const history = Array.isArray(machine.tpsHistory) ? machine.tpsHistory.slice(-6) : [];
  if (history.length) {
    const sparks = history.map((pt) => {
      const v = Number(pt?.tps) || 0;
      if (v <= 0.1) return "▁";
      if (v < 25) return "▂";
      if (v < 120) return "▄";
      if (v < 450) return "▆";
      return "█";
    }).join("");
    lines.push({ tone: "primary", text: `[PULSE] ${sparks}  PEAK=${formatTpsShort(Math.max(...history.map((p) => Number(p?.tps) || 0)))} t/s` });
  }

  if (stateTag === "WAITING") {
    lines.push({ tone: "warn", text: `[ATTN] OPERATOR INPUT REQUIRED ON ${String(machine.machineName || machine.machineId).toUpperCase()}` });
  } else if (machine.status !== "live") {
    lines.push({ tone: "danger", text: `[WARN] TELEMETRY ${String(machine.status || "OFFLINE").toUpperCase()} · RETAINING LAST-KNOWN` });
  }

  return lines;
}

export function MatrixCockpitView({
  status,
  fleet,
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
  onSelectMachine,
}) {
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const radarCanvasRef = useRef(null);
  const [stageAspect, setStageAspect] = useState(16 / 9);
  const [lockedId, setLockedId] = useState(null);
  const [contentSkipped, setContentSkipped] = useState(false);

  const workingMachines = useMemo(
    () => (Array.isArray(machines) ? machines : []).filter(
      (m) => m.status === "live" && (effectiveHostTps(m) > 0.05 || effectiveHostSessions(m) > 0 || m.pet?.state === "waiting"),
    ),
    [machines],
  );

  const activePaneMachines = useMemo(() => {
    const list = Array.isArray(machines) ? machines : [];
    if (displayScope === "host" && selected) {
      return effectiveHostTps(selected) > 0.05 || effectiveHostSessions(selected) > 0 || selected.pet?.state === "waiting"
        ? [selected]
        : [];
    }
    if (!workingMachines.length) return [];
    const ordered = [...workingMachines].sort((a, b) => effectiveHostTps(b) - effectiveHostTps(a));
    if (ordered.length >= 2) return ordered.slice(0, 8);
    // Single active machine plus top live peers up to 4 panes for rich split-wall parity
    const extras = list.filter((m) => m.machineId !== ordered[0].machineId && m.status === "live").slice(0, 3);
    return [...ordered, ...extras];
  }, [displayScope, machines, selected, workingMachines]);

  const isStandby = activePaneMachines.length === 0;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const updateAspect = () => {
      const rect = el.getBoundingClientRect();
      if (rect.height > 10) setStageAspect(rect.width / rect.height);
    };
    updateAspect();
    const ro = new ResizeObserver(updateAspect);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isStandby]);

  useEffect(() => {
    const node = rootRef.current;
    if (!node) return undefined;
    const onSkip = (ev) => setContentSkipped(Boolean(ev.skipped));
    node.addEventListener("contentvisibilityautostatechange", onSkip);
    return () => node.removeEventListener("contentvisibilityautostatechange", onSkip);
  }, []);

  const bspRects = useMemo(
    () => computeCockpitBspRects(activePaneMachines.map((m) => m.machineId), stageAspect),
    [activePaneMachines, stageAspect],
  );
  const rectById = useMemo(() => {
    const map = new Map();
    for (const r of bspRects) map.set(r.id, r);
    return map;
  }, [bspRects]);

  // Orbital Cyberdeck Radar for Standby State
  useEffect(() => {
    if (!isStandby) return undefined;
    const canvas = radarCanvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let rafId = 0;
    const startMs = performance.now();
    const edgeChars = "0123456789ABCDEF#/+:";
    const rainCols = Array.from({ length: 12 }, (_, idx) => ({
      side: idx < 6 ? "left" : "right",
      slot: idx % 6,
      y: (idx * 73) % 420,
      speed: 14 + (idx % 4) * 7,
      seed: idx * 17,
    }));

    const drawFrame = (nowMs) => {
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

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const elapsed = (nowMs - startMs) / 1000;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const baseR = Math.max(64, Math.min(w, h) * 0.36);

      // Perspective grid
      ctx.save();
      ctx.strokeStyle = palette.grid;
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

      // Faint edge matrix depth
      if (!reduceMotion && !paused) {
        ctx.save();
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.fillStyle = palette.primary;
        for (const col of rainCols) {
          col.y = (col.y + col.speed * 0.016) % (h + 90);
          const x = col.side === "left" ? 8 + col.slot * 10 : w - 16 - col.slot * 10;
          for (let k = 0; k < 6; k++) {
            const yy = (col.y - k * 13 + h + 90) % (h + 90) - 30;
            if (yy < 0 || yy > h) continue;
            ctx.globalAlpha = k === 0 ? 0.14 : Math.max(0.02, 0.08 - k * 0.012);
            ctx.fillText(edgeChars[(col.seed + k + Math.floor(elapsed * 2)) % edgeChars.length], x, yy);
          }
        }
        ctx.restore();
      }

      // 3 orbital rings
      ctx.save();
      ctx.strokeStyle = palette.primary;
      [0.28, 0.60, 0.96].forEach((ratio, idx) => {
        ctx.globalAlpha = idx === 0 ? 0.45 : 0.2;
        ctx.setLineDash(idx === 2 ? [4, 6] : []);
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * ratio, 0, Math.PI * 2);
        ctx.stroke();
      });
      ctx.setLineDash([]);

      if (!reduceMotion && !paused && typeof ctx.createConicGradient === "function") {
        const angle = (elapsed * 0.8) % (Math.PI * 2);
        const grad = ctx.createConicGradient(angle - 0.5, cx, cy);
        grad.addColorStop(0, "transparent");
        grad.addColorStop(0.14, `${palette.primary}22`);
        grad.addColorStop(0.16, `${palette.primary}72`);
        grad.addColorStop(0.17, "transparent");
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * 0.96, 0, Math.PI * 2);
        ctx.fill();
      }

      // Core segmented reticle
      const coreAngle = reduceMotion || paused ? 0 : elapsed * 0.45;
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = palette.primary;
      ctx.lineWidth = 1.6;
      for (let s = 0; s < 3; s++) {
        const a0 = coreAngle + (s * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * 0.21, a0, a0 + 1.05);
        ctx.stroke();
      }
      ctx.fillStyle = palette.primary;
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText("GATEWAY CORE", cx, cy + 18);

      // Orbital machine nodes
      const list = Array.isArray(machines) ? machines : [];
      list.forEach((m, idx) => {
        const isLive = m.status === "live";
        const isWait = isLive && m.pet?.state === "waiting";
        const ring = isLive ? 0.60 : 0.96;
        const angle = -0.5 + (idx / Math.max(1, list.length)) * Math.PI * 2;
        const nx = cx + Math.cos(angle) * baseR * ring;
        const ny = cy + Math.sin(angle) * baseR * ring;
        const nodeColor = isWait ? palette.warn : isLive ? palette.primary : palette.muted;
        const focused = lockedId === m.machineId;

        ctx.strokeStyle = nodeColor;
        ctx.lineWidth = focused ? 1.8 : 1;
        ctx.globalAlpha = focused ? 0.9 : isLive ? 0.45 : 0.22;
        if (!isLive) ctx.setLineDash([4, 5]);
        const ctrlX = (cx + nx) * 0.5 + (ny - cy) * 0.12;
        const ctrlY = (cy + ny) * 0.5 - (nx - cx) * 0.12;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.quadraticCurveTo(ctrlX, ctrlY, nx, ny);
        ctx.stroke();
        ctx.setLineDash([]);

        if (isLive && !reduceMotion && !paused) {
          const t = (elapsed * 0.45 + angle) % 1;
          const px = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * ctrlX + t * t * nx;
          const py = (1 - t) * (1 - t) * cy + 2 * (1 - t) * t * ctrlY + t * t * ny;
          ctx.globalAlpha = 0.92;
          ctx.fillStyle = nodeColor;
          ctx.beginPath();
          ctx.arc(px, py, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalAlpha = 1;
        ctx.fillStyle = nodeColor;
        ctx.beginPath();
        ctx.arc(nx, ny, focused ? 5.5 : 4, 0, Math.PI * 2);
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
        const lx = nx >= cx ? nx + 9 : nx - 9;
        ctx.fillStyle = palette.text;
        ctx.fillText(m.machineName || m.machineId, lx, ny + 3);
      });
      ctx.restore();
    };

    const canAnimate = !reduceMotion && !paused && !contentSkipped;
    drawFrame(performance.now());
    if (!canAnimate) return undefined;

    const tick = (now) => {
      drawFrame(now);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [contentSkipped, isStandby, lockedId, machines, palette, paused, reduceMotion]);

  const shift = isKioskUa && !paused ? burnInShiftOffset(Date.now()) : { x: 0, y: 0 };
  const stampLabel = useMemo(() => {
    const d = status?.generatedAt ? new Date(status.generatedAt) : new Date();
    return Number.isNaN(d.getTime())
      ? "--:--:--"
      : d.toTimeString().slice(0, 8);
  }, [lastArrivalAt, status?.generatedAt]);

  return (
    <section
      ref={rootRef}
      className={`matrix-cockpit-view theme-${theme} ${isStandby ? "is-standby" : "is-active"}`}
      style={{ transform: `translate3d(${shift.x}px, ${shift.y}px, 0)` }}
    >
      <div className="matrix-cockpit-hudbar">
        <div className="mc-brand">
          <i className={`mc-dot ${isStandby ? "standby" : "live"}`} />
          <span>MATRIX // TELEMETRY WALL</span>
        </div>
        <div className="mc-stats">
          <span>PANES <b>{activePaneMachines.length}</b></span>
          <span>FLEET <b>{fleet.liveMachineCount || 0}/{fleet.machineCount || 0}</b></span>
          <span>TPS <b>{formatTpsShort(fleet.oneMinuteTps)}</b></span>
          <span>CACHE <b>{Math.round(fleet.cachePercent || 0)}%</b></span>
        </div>
      </div>

      <div className="matrix-cockpit-stage" ref={stageRef}>
        {isStandby ? (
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
                        <span className="mc-node-meta">{isWait ? "WAIT" : m.status.toUpperCase()}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mc-center-callout">
                <div className="mc-center-badge">
                  <span>SECTOR // {lockedId ? lockedId.toUpperCase() : "GATEWAY STANDBY"}</span>
                  <strong>{fleet.liveMachineCount || 0} ONLINE · 0 ACTIVE STREAMS</strong>
                </div>
              </div>

              <div className="mc-panel mc-bus">
                <div className="mc-panel-head">
                  <span>FLEET BUS</span>
                  <strong>SSE TELEMETRY</strong>
                </div>
                <div className="mc-bus-list">
                  {(tickerEntries.length ? tickerEntries.slice(-14) : [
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
          <div className="matrix-bsp-layer">
            {activePaneMachines.map((machine) => {
              const rect = rectById.get(machine.machineId) || { x: 0, y: 0, w: 100, h: 100 };
              const hostTps = effectiveHostTps(machine);
              const sess = effectiveHostSessions(machine);
              const isWait = machine.status === "live" && machine.pet?.state === "waiting";
              const working = hostTps > 0.05 || sess > 0;
              const lines = buildSanitizedMachineStream(machine, theme, stampLabel);
              const cpu = Number.isFinite(Number(machine.cpuPercent)) ? Math.round(Number(machine.cpuPercent)) : null;
              const mem = Number.isFinite(Number(machine.memoryPercent)) ? Math.round(Number(machine.memoryPercent)) : null;

              return (
                <article
                  key={machine.machineId}
                  className={`mc-bsp-pane ${working ? "is-working" : ""} ${isWait ? "is-waiting" : ""}`}
                  style={{
                    left: `${rect.x}%`,
                    top: `${rect.y}%`,
                    width: `${rect.w}%`,
                    height: `${rect.h}%`,
                  }}
                >
                  <div className="mc-pane-card">
                    <div className="mc-pane-bar"><i /></div>
                    <header className="mc-pane-head">
                      <div className="mc-pane-title">
                        <span className="mc-badge-node">{machine.machineName}</span>
                        <span className={`mc-badge-state ${isWait ? "wait" : working ? "work" : ""}`}>
                          {isWait ? "WAIT" : working ? "ACTIVE" : "READY"}
                        </span>
                      </div>
                      <div className="mc-pane-kpis">
                        <strong>{formatTpsShort(hostTps)} t/s</strong>
                        {sess > 0 ? <span>×{sess}</span> : null}
                      </div>
                    </header>
                    <div className="mc-pane-body">
                      {lines.map((ln, idx) => (
                        <div key={idx} className={`mc-term-line tone-${ln.tone}`}>{ln.text}</div>
                      ))}
                    </div>
                    <footer className="mc-pane-foot">
                      <span>CPU {cpu === null ? "--" : `${cpu}%`}</span>
                      <span>MEM {mem === null ? "--" : `${mem}%`}</span>
                      <span>CACHE {Math.round(machine.oneMinute?.cachePercent ?? 0)}%</span>
                    </footer>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
