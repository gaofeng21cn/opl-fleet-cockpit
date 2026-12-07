export const VIEWS = Object.freeze(["vibe", "pet", "matrix", "pulse", "machines", "chrono"]);

export const VIEW_LABELS = Object.freeze({
  vibe: "Vibe",
  pulse: "Pulse",
  machines: "Machines",
  pet: "Pet",
  chrono: "Chrono",
  matrix: "Matrix",
});

const VIEW_ALIASES = Object.freeze({
  overview: "pulse",
  network: "pulse",
  load: "vibe",
  vibe: "vibe",
  pulse: "pulse",
  machines: "machines",
  pet: "pet",
  chrono: "chrono",
  matrix: "matrix",
  wall: "matrix",
});

const TICKER_TIME_FORMATTERS = new Map();

function getTickerTimeFormatter(timeZone = "Asia/Shanghai") {
  const key = String(timeZone || "Asia/Shanghai");
  let fmt = TICKER_TIME_FORMATTERS.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone: key,
    });
    if (TICKER_TIME_FORMATTERS.size > 16) TICKER_TIME_FORMATTERS.clear();
    TICKER_TIME_FORMATTERS.set(key, fmt);
  }
  return fmt;
}

export function normalizeRequestedView(rawView, fallback = "vibe") {
  if (!rawView) return fallback;
  const key = String(rawView).trim().toLowerCase();
  return VIEW_ALIASES[key] || fallback;
}

export function resolveInitialView({
  requestedView = null,
  pathname = "",
  savedView = null,
  fallback = "vibe",
} = {}) {
  if (requestedView) {
    const key = String(requestedView).trim().toLowerCase();
    if (VIEW_ALIASES[key]) return VIEW_ALIASES[key];
  }
  const route = String(pathname || "").split("/").filter(Boolean).pop() || "";
  if (route && route !== "display") {
    const routeKey = route.trim().toLowerCase();
    if (VIEW_ALIASES[routeKey]) return VIEW_ALIASES[routeKey];
  }
  if (savedView) {
    const savedKey = String(savedView).trim().toLowerCase();
    if (VIEW_ALIASES[savedKey]) return VIEW_ALIASES[savedKey];
  }
  return normalizeRequestedView(fallback, "vibe");
}

export function resolveDefaultAutoStandby(storedValue) {
  return storedValue === "1";
}

export function shouldAllowSwipeNavigation(pointerType) {
  return pointerType === "touch";
}

export function countActiveLiveCliPanes(liveMatrix, { liveCliEnabled = true } = {}) {
  if (!liveCliEnabled || liveMatrix?.enabled === false || !Array.isArray(liveMatrix?.panes)) {
    return 0;
  }
  let count = 0;
  for (const pane of liveMatrix.panes) {
    if (pane && (pane.status === "running" || pane.lifecycle === "running" || pane.lifecycle === "spawning")) {
      count += 1;
    }
  }
  return count;
}

export function findAttentionMachine(machines) {
  const list = Array.isArray(machines) ? machines : [];
  const waiting = list.find((m) => m?.status === "live" && m?.pet?.state === "waiting");
  if (waiting) return { kind: "waiting", machine: waiting };
  const failed = list.find((m) => m?.status === "error" || m?.pet?.state === "failed");
  if (failed) return { kind: "failed", machine: failed };
  return null;
}

export function decideDirectorView({
  currentView,
  pinnedView = null,
  enabled = false,
  hasWork = false,
  hasWaiting = false,
  hasLiveCli = false,
  liveCliEnabled = true,
  showcaseCycle = false,
  wanBusy = false,
  workSinceMs = null,
  idleSinceMs = null,
  nowMs = Date.now(),
  lastManualNavMs = 0,
  idleThresholdMs = 180_000,
  manualCooldownMs = 90_000,
} = {}) {
  // User-Pinned First: live CLI streams and waiting alerts surface via non-intrusive badges
  // and never hijack the user's selected screen.
  void hasWaiting;
  void liveCliEnabled;

  const safeCurrent = VIEWS.includes(currentView) ? currentView : "vibe";
  if (!enabled) return safeCurrent;

  const homeView = VIEWS.includes(pinnedView)
    ? pinnedView
    : (safeCurrent !== "chrono" ? safeCurrent : "vibe");
  const activeWork = Boolean(hasWork || hasLiveCli);

  // If the user explicitly selected Chrono as their screen, honor it without waking away.
  if (homeView === "chrono" && !showcaseCycle) {
    return "chrono";
  }

  const inManualCooldown = lastManualNavMs > 0 && nowMs - lastManualNavMs < manualCooldownMs;

  // Borrow-and-return wake: when work resumes during standby, return to the user's pinned screen.
  if (activeWork && safeCurrent === "chrono" && homeView !== "chrono") {
    return homeView;
  }

  if (inManualCooldown) {
    return safeCurrent;
  }

  // Optional showcase rotation (opt-in only): Vibe (75s) -> Pet (25s) -> Pulse (20s if WAN active)
  if (
    activeWork
    && showcaseCycle
    && Number.isFinite(workSinceMs)
    && nowMs - workSinceMs >= 120_000
    && (safeCurrent === "vibe" || safeCurrent === "pet" || safeCurrent === "pulse")
  ) {
    const cycleSpan = wanBusy ? 120_000 : 100_000;
    const slot = (nowMs - workSinceMs) % cycleSpan;
    if (slot < 75_000) return "vibe";
    if (slot < 100_000) return "pet";
    return "pulse";
  }

  // Optional burn-in standby: enter Chrono after prolonged fleet-wide silence
  if (
    !activeWork
    && Number.isFinite(idleSinceMs)
    && nowMs - idleSinceMs >= idleThresholdMs
    && safeCurrent !== "chrono"
  ) {
    return "chrono";
  }

  // If currently on an unpinned view when showcaseCycle is off, stay strictly on safeCurrent
  return safeCurrent;
}

export function recommendedKioskBrightness({ hour, hasWork, hasWaiting = false, constrained } = {}) {
  const normalizedHour = Number.isFinite(Number(hour))
    ? ((Math.floor(Number(hour)) % 24) + 24) % 24
    : 12;
  const alert = Boolean(hasWork || hasWaiting || constrained);
  if (normalizedHour >= 23 || normalizedHour < 7) {
    return hasWaiting ? 0.42 : alert ? 0.28 : 0.12;
  }
  if (normalizedHour >= 19) {
    return hasWaiting ? 0.62 : alert ? 0.52 : 0.30;
  }
  return hasWaiting ? 0.78 : alert ? 0.68 : 0.45;
}

export function burnInShiftOffset(nowMs = Date.now()) {
  const cycleMs = 600_000;
  const phase = ((Number(nowMs) || 0) % cycleMs) / cycleMs * Math.PI * 2;
  return {
    x: Math.round(Math.sin(phase) * 3),
    y: Math.round(Math.cos(phase * 2) * 2),
  };
}

export function buildTickerEntry(previousStatus, nextStatus, { timeZone = "Asia/Shanghai" } = {}) {
  if (!nextStatus) return null;
  const machines = Array.isArray(nextStatus.machines) ? nextStatus.machines : [];
  const fleetTps = Number(nextStatus.fleet?.oneMinuteTps ?? nextStatus.codex?.oneMinuteTps) || 0;
  const prevTps = Number(previousStatus?.fleet?.oneMinuteTps ?? previousStatus?.codex?.oneMinuteTps) || 0;
  const activeSessions = Number(nextStatus.fleet?.activeSessions ?? nextStatus.codex?.activeSessions) || 0;
  const prevSessions = Number(previousStatus?.fleet?.activeSessions ?? previousStatus?.codex?.activeSessions) || 0;
  const requests = Number(nextStatus.fleet?.oneMinuteRequests) || 0;
  const cachePercent = Number(nextStatus.fleet?.cachePercent ?? nextStatus.codex?.cachePercent) || 0;
  const latencyMs = nextStatus.network?.latencyMs;
  const waitingHost = machines.find((m) => m.status === "live" && m.pet?.state === "waiting");
  const prevWaitingId = (previousStatus?.machines || []).find((m) => m.status === "live" && m.pet?.state === "waiting")?.machineId || null;
  const hotMachine = [...machines]
    .filter((m) => m.status === "live")
    .sort((a, b) => (Number(b.oneMinute?.tps) || 0) - (Number(a.oneMinute?.tps) || 0))[0];

  const tpsDelta = Math.abs(fleetTps - prevTps);
  const changed = !previousStatus
    || tpsDelta >= 1
    || activeSessions !== prevSessions
    || (waitingHost?.machineId || null) !== prevWaitingId
    || Math.abs((Number(nextStatus.network?.downloadMbps) || 0) - (Number(previousStatus?.network?.downloadMbps) || 0)) >= 5;
  if (!changed) return null;

  const stamp = formatTickerTime(nextStatus.generatedAt, timeZone);
  const tpsText = `${Math.round(fleetTps).toLocaleString("en-US")} t/s`;
  const parts = [`${stamp} [FLEET] ${tpsText}`];
  if (waitingHost) {
    parts.push(`WAIT ${compactLabel(waitingHost.machineName, 12)}`);
  } else if (hotMachine) {
    parts.push(`top ${compactLabel(hotMachine.machineName, 14)} ${Math.round(Number(hotMachine.oneMinute?.tps) || 0).toLocaleString("en-US")}`);
  }
  parts.push(`${cachePercent}% cch`);
  if (activeSessions > 0) parts.push(`×${activeSessions}`);
  else if (requests > 0) parts.push(`${requests} rpm`);
  else if (Number.isFinite(Number(latencyMs))) parts.push(`${Number(latencyMs).toFixed(1)}ms`);
  return {
    id: `${nextStatus.generatedAt}:${Math.round(fleetTps)}:${activeSessions}:${waitingHost?.machineId || ""}`,
    text: parts.join(" · "),
    tone: hotMachine?.cpuPercent >= 88
      ? "danger"
      : waitingHost
        ? "warn"
        : fleetTps > 0
          ? "active"
          : "muted",
  };
}

function formatTickerTime(iso, timeZone) {
  const parsed = iso ? new Date(iso) : new Date();
  const safe = Number.isFinite(parsed.valueOf()) ? parsed : new Date();
  try {
    return getTickerTimeFormatter(timeZone).format(safe);
  } catch {
    return safe.toISOString().slice(11, 19);
  }
}

function compactLabel(value, maxLen) {
  const text = String(value || "");
  return text.length <= maxLen ? text : `${text.slice(0, maxLen - 1)}…`;
}
