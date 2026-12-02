export const VIEWS = Object.freeze(["vibe", "pulse", "machines", "pet", "chrono"]);

export const VIEW_LABELS = Object.freeze({
  vibe: "Vibe",
  pulse: "Pulse",
  machines: "Machines",
  pet: "Pet",
  chrono: "Chrono",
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
});

export function normalizeRequestedView(rawView, fallback = "vibe") {
  if (!rawView) return fallback;
  const key = String(rawView).trim().toLowerCase();
  return VIEW_ALIASES[key] || fallback;
}

export function decideDirectorView({
  currentView,
  enabled,
  hasWork,
  idleSinceMs = null,
  nowMs = Date.now(),
  lastManualNavMs = 0,
  idleThresholdMs = 180_000,
  manualCooldownMs = 90_000,
} = {}) {
  const safeCurrent = VIEWS.includes(currentView) ? currentView : "vibe";
  if (!enabled) return safeCurrent;
  if (lastManualNavMs > 0 && nowMs - lastManualNavMs < manualCooldownMs) {
    return safeCurrent;
  }
  if (hasWork && safeCurrent === "chrono") {
    return "vibe";
  }
  if (
    !hasWork
    && Number.isFinite(idleSinceMs)
    && nowMs - idleSinceMs >= idleThresholdMs
    && (safeCurrent === "vibe" || safeCurrent === "pulse")
  ) {
    return "chrono";
  }
  return safeCurrent;
}

export function recommendedKioskBrightness({ hour, hasWork, constrained } = {}) {
  const normalizedHour = Number.isFinite(Number(hour))
    ? ((Math.floor(Number(hour)) % 24) + 24) % 24
    : 12;
  if (normalizedHour >= 23 || normalizedHour < 7) {
    return hasWork || constrained ? 0.28 : 0.12;
  }
  if (normalizedHour >= 19) {
    return hasWork || constrained ? 0.52 : 0.30;
  }
  return constrained || hasWork ? 0.68 : 0.45;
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
  const hotMachine = [...machines]
    .filter((m) => m.status === "live")
    .sort((a, b) => (Number(b.oneMinute?.tps) || 0) - (Number(a.oneMinute?.tps) || 0))[0];

  const tpsDelta = Math.abs(fleetTps - prevTps);
  const changed = !previousStatus
    || tpsDelta >= 1
    || activeSessions !== prevSessions
    || Math.abs((Number(nextStatus.network?.downloadMbps) || 0) - (Number(previousStatus.network?.downloadMbps) || 0)) >= 5;
  if (!changed) return null;

  const stamp = formatTickerTime(nextStatus.generatedAt, timeZone);
  const tpsText = `${Math.round(fleetTps).toLocaleString("en-US")} t/s`;
  const lead = hotMachine
    ? `top ${compactLabel(hotMachine.machineName, 14)} ${Math.round(Number(hotMachine.oneMinute?.tps) || 0).toLocaleString("en-US")}`
    : null;
  const parts = [`${stamp} [FLEET] ${tpsText}`];
  if (lead) parts.push(lead);
  parts.push(`${cachePercent}% cache`);
  if (requests > 0) parts.push(`${requests} rpm`);
  if (activeSessions > 0) parts.push(`${activeSessions} sess`);
  if (Number.isFinite(Number(latencyMs)) && parts.length < 5) parts.push(`${Number(latencyMs).toFixed(1)}ms`);
  return {
    id: `${nextStatus.generatedAt}:${Math.round(fleetTps)}:${activeSessions}`,
    text: parts.join(" · "),
    tone: hotMachine?.cpuPercent >= 88 ? "danger" : fleetTps > 0 ? "active" : "muted",
  };
}

function formatTickerTime(iso, timeZone) {
  const parsed = iso ? new Date(iso) : new Date();
  const safe = Number.isFinite(parsed.valueOf()) ? parsed : new Date();
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZone,
    }).format(safe);
  } catch {
    return safe.toISOString().slice(11, 19);
  }
}

function compactLabel(value, maxLen) {
  const text = String(value || "");
  return text.length <= maxLen ? text : `${text.slice(0, maxLen - 1)}…`;
}
