export const THEME_ORDER = Object.freeze(["obsidian", "phosphor", "amber", "nothing"]);

export const THEME_DEFAULT_VIBE_SKIN = Object.freeze({
  obsidian: "hive",
  phosphor: "piglets",
  amber: "fleet",
  nothing: "reactor",
});

export const THEMES = Object.freeze({
  obsidian: Object.freeze({
    id: "obsidian",
    label: "OBSIDIAN",
    description: "Deep space neon telemetry",
    defaultSkin: "hive",
    canvas: Object.freeze({
      bg: "#05090e",
      grid: "rgba(42, 64, 82, 0.34)",
      primary: "#38d891",
      secondary: "#38bdf8",
      accent: "#b264eb",
      warn: "#ffb21a",
      danger: "#ff5d6c",
      text: "#eef3f8",
      muted: "#95a8ba",
      glow: "#38bdf8",
    }),
  }),
  phosphor: Object.freeze({
    id: "phosphor",
    label: "CRT GREEN",
    description: "Phosphor terminal scanline",
    defaultSkin: "piglets",
    canvas: Object.freeze({
      bg: "#030a05",
      grid: "rgba(38, 108, 62, 0.32)",
      primary: "#4ade80",
      secondary: "#2dd4bf",
      accent: "#a3e635",
      warn: "#facc15",
      danger: "#fb7185",
      text: "#dcfce7",
      muted: "#7fb599",
      glow: "#4ade80",
    }),
  }),
  amber: Object.freeze({
    id: "amber",
    label: "AVIONICS",
    description: "Cockpit amber high-contrast",
    defaultSkin: "fleet",
    canvas: Object.freeze({
      bg: "#0a0704",
      grid: "rgba(116, 78, 32, 0.3)",
      primary: "#ffb020",
      secondary: "#f5cb78",
      accent: "#ffd166",
      warn: "#fb923c",
      danger: "#ff4d5a",
      text: "#fff3db",
      muted: "#b99a6c",
      glow: "#ffb020",
    }),
  }),
  nothing: Object.freeze({
    id: "nothing",
    label: "DOT MONO",
    description: "Matte dot-matrix industrial",
    defaultSkin: "reactor",
    canvas: Object.freeze({
      bg: "#060608",
      grid: "rgba(112, 118, 128, 0.25)",
      primary: "#f5f5f7",
      secondary: "#9ca3af",
      accent: "#ff2d42",
      warn: "#fbbf24",
      danger: "#ff2d42",
      text: "#ffffff",
      muted: "#9ca6b2",
      glow: "#ffffff",
    }),
  }),
});

export const HARNESS_META = Object.freeze({
  codex: Object.freeze({ id: "codex", label: "CODEX", short: "CDX", color: "#38d891" }),
  antigravity: Object.freeze({ id: "antigravity", label: "AGY", short: "AGY", color: "#38bdf8" }),
  claude: Object.freeze({ id: "claude", label: "CLAUDE", short: "CLD", color: "#f59e0b" }),
  gemini: Object.freeze({ id: "gemini", label: "GEMINI", short: "GEM", color: "#818cf8" }),
  cromma_bees: Object.freeze({ id: "cromma_bees", label: "BEES", short: "BEE", color: "#ffd166" }),
  opencode: Object.freeze({ id: "opencode", label: "OPENCODE", short: "OPC", color: "#c084fc" }),
  cursor: Object.freeze({ id: "cursor", label: "CURSOR", short: "CSR", color: "#2dd4bf" }),
  other: Object.freeze({ id: "other", label: "OTHER", short: "OTH", color: "#94a3b8" }),
});

const THEME_HARNESS_COLORS = Object.freeze({
  phosphor: Object.freeze({
    codex: "#4ade80",
    antigravity: "#2dd4bf",
    claude: "#a3e635",
    gemini: "#86efac",
    cromma_bees: "#bef264",
    opencode: "#34d399",
    cursor: "#5eead4",
    other: "#7fb599",
  }),
  amber: Object.freeze({
    codex: "#ffb020",
    antigravity: "#ffd166",
    claude: "#fb923c",
    gemini: "#f5cb78",
    cromma_bees: "#fde68a",
    opencode: "#f59e0b",
    cursor: "#fdba74",
    other: "#b99a6c",
  }),
  nothing: Object.freeze({
    codex: "#ffffff",
    antigravity: "#d4d4d8",
    claude: "#ff2d42",
    gemini: "#e4e4e7",
    cromma_bees: "#f4f4f5",
    opencode: "#a1a8b3",
    cursor: "#d1d5db",
    other: "#9ca6b2",
  }),
});

export function normalizeThemeId(value) {
  return Object.prototype.hasOwnProperty.call(THEMES, value) ? value : "obsidian";
}

export function nextThemeId(current) {
  const index = THEME_ORDER.indexOf(normalizeThemeId(current));
  return THEME_ORDER[(index + 1) % THEME_ORDER.length];
}

export function defaultVibeSkinForTheme(themeId) {
  return THEME_DEFAULT_VIBE_SKIN[normalizeThemeId(themeId)] || "hive";
}

export function themeCanvasPalette(themeId) {
  return THEMES[normalizeThemeId(themeId)].canvas;
}

export function harnessPresentation(key, themeId = "obsidian") {
  const normalizedKey = String(key || "other");
  const base = HARNESS_META[normalizedKey] || {
    id: normalizedKey,
    label: normalizedKey.toUpperCase(),
    short: normalizedKey.slice(0, 3).toUpperCase(),
    color: "#94a3b8",
  };
  const safeTheme = normalizeThemeId(themeId);
  if (safeTheme === "obsidian") return base;
  const themeMap = THEME_HARNESS_COLORS[safeTheme];
  const color = themeMap?.[normalizedKey] || themeMap?.other || base.color;
  return { ...base, color };
}
