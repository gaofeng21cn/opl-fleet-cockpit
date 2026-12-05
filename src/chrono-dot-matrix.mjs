export const DOT_FONT_5X7 = Object.freeze({
  "0": [
    "01110",
    "10001",
    "10011",
    "10101",
    "11001",
    "10001",
    "01110",
  ],
  "1": [
    "00100",
    "01100",
    "00100",
    "00100",
    "00100",
    "00100",
    "01110",
  ],
  "2": [
    "01110",
    "10001",
    "00001",
    "00110",
    "01000",
    "10000",
    "11111",
  ],
  "3": [
    "11110",
    "00001",
    "00001",
    "01110",
    "00001",
    "00001",
    "11110",
  ],
  "4": [
    "00010",
    "00110",
    "01010",
    "10010",
    "11111",
    "00010",
    "00010",
  ],
  "5": [
    "11111",
    "10000",
    "11110",
    "00001",
    "00001",
    "10001",
    "01110",
  ],
  "6": [
    "00110",
    "01000",
    "10000",
    "11110",
    "10001",
    "10001",
    "01110",
  ],
  "7": [
    "11111",
    "00001",
    "00010",
    "00100",
    "01000",
    "01000",
    "01000",
  ],
  "8": [
    "01110",
    "10001",
    "10001",
    "01110",
    "10001",
    "10001",
    "01110",
  ],
  "9": [
    "01110",
    "10001",
    "10001",
    "01111",
    "00001",
    "00010",
    "01100",
  ],
  ":": [
    "0",
    "1",
    "1",
    "0",
    "1",
    "1",
    "0",
  ],
  "Z": [
    "11111",
    "00001",
    "00010",
    "00100",
    "01000",
    "10000",
    "11111",
  ],
  "!": [
    "00100",
    "00100",
    "00100",
    "00100",
    "00100",
    "00000",
    "00100",
  ],
});

const PEAK_CLOCK_FORMATTERS = new Map();

function getPeakClockFormatter(timeZone = "Asia/Shanghai") {
  const key = String(timeZone || "Asia/Shanghai");
  let fmt = PEAK_CLOCK_FORMATTERS.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: key,
    });
    if (PEAK_CLOCK_FORMATTERS.size > 16) PEAK_CLOCK_FORMATTERS.clear();
    PEAK_CLOCK_FORMATTERS.set(key, fmt);
  }
  return fmt;
}

/**
 * Normalizes 24 hourly token buckets into normalized bars for ChronoView.
 */
export function buildHourlyStripBuckets(hourlyTokens, currentHour = -1) {
  const counts = Array.from({ length: 24 }, (_, hour) => (
    Array.isArray(hourlyTokens) ? Math.max(0, Number(hourlyTokens[hour]) || 0) : 0
  ));
  const peakTokens = Math.max(0, ...counts);
  const safeCurrentHour = Number.isInteger(currentHour) && currentHour >= 0 && currentHour < 24
    ? currentHour
    : -1;

  return counts.map((tokens, hour) => ({
    hour,
    tokens,
    level: peakTokens > 0 && tokens > 0 ? Math.max(0.14, tokens / peakTokens) : 0,
    isPeak: peakTokens > 0 && tokens === peakTokens,
    isCurrent: hour === safeCurrentHour,
  }));
}

/**
 * Formats an ISO timestamp into `HH:MM` in the configured timezone for Peak TPS badges.
 */
export function formatPeakClock(iso, timeZone = "Asia/Shanghai") {
  if (!iso || typeof iso !== "string") return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.valueOf())) return "";
  try {
    return getPeakClockFormatter(timeZone).format(parsed);
  } catch {
    return parsed.toISOString().slice(11, 16);
  }
}

/**
 * Selects a compact hardware/work semantic bubble for HostPetView (no emoji glyphs).
 */
export function resolvePetStatusBubble({
  petState = "idle",
  effectiveAct = null,
  tps = 0,
  cpu = null,
  cachePercent = 0,
  reasonPercent = 0,
  localHour = 12,
} = {}) {
  const safeTps = Math.max(0, Number(tps) || 0);
  const safeCpu = cpu === null || cpu === undefined || !Number.isFinite(Number(cpu)) ? null : Number(cpu);
  const safeCache = Math.max(0, Number(cachePercent) || 0);
  const safeReason = Math.max(0, Number(reasonPercent) || 0);
  const safeHour = Number.isFinite(Number(localHour)) ? Number(localHour) : 12;

  if (petState === "failed" || effectiveAct === "failed") {
    return { icon: "alert", label: "FAULT", tone: "danger" };
  }
  if (safeCpu !== null && safeCpu >= 88) {
    return { icon: "flame", label: `HOT ${Math.round(safeCpu)}%`, tone: "danger" };
  }
  if (petState === "waiting" || effectiveAct === "waiting") {
    return { icon: "clock", label: "AWAITING INPUT", tone: "warn" };
  }
  if (petState === "review" || effectiveAct === "review") {
    return { icon: "eye", label: "REVIEWING", tone: "accent" };
  }
  if (effectiveAct === "done") {
    return { icon: "sparkles", label: "TASK CLEAR", tone: "primary" };
  }
  if (effectiveAct === "turbo" || safeTps >= 2000) {
    return { icon: "zap", label: "OVERDRIVE", tone: "primary" };
  }
  if (safeReason >= 22 && safeTps > 10) {
    return { icon: "sparkles", label: `THINK ${Math.round(safeReason)}%`, tone: "accent" };
  }
  if (safeCache >= 75 && safeTps > 10) {
    return { icon: "shield", label: `CACHE ${Math.round(safeCache)}%`, tone: "primary" };
  }
  if (effectiveAct === "work" || safeTps > 1) {
    return { icon: "activity", label: "CRUNCHING", tone: "primary" };
  }
  if (effectiveAct === "sleep") {
    return {
      icon: "moon",
      label: safeHour >= 22 || safeHour < 6 ? "NIGHT WATCH" : "DEEP SLEEP",
      tone: "secondary",
    };
  }
  if (safeHour >= 22 || safeHour < 6) {
    return { icon: "moon", label: "NIGHT WATCH", tone: "secondary" };
  }
  return { icon: "sun", label: "ON STANDBY", tone: "secondary" };
}
