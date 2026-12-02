export const THEME_ORDER = Object.freeze(["obsidian", "phosphor", "amber", "nothing"]);

export const THEMES = Object.freeze({
  obsidian: Object.freeze({
    id: "obsidian",
    label: "OBSIDIAN",
    description: "Deep space neon telemetry",
    canvas: Object.freeze({
      bg: "#05090e",
      grid: "rgba(42, 64, 82, 0.34)",
      primary: "#38d891",
      secondary: "#38bdf8",
      accent: "#b264eb",
      warn: "#ffb21a",
      danger: "#ff5d6c",
      text: "#eef3f8",
      muted: "#7d8b98",
      glow: "#38bdf8",
    }),
  }),
  phosphor: Object.freeze({
    id: "phosphor",
    label: "CRT GREEN",
    description: "Phosphor terminal scanline",
    canvas: Object.freeze({
      bg: "#030a05",
      grid: "rgba(38, 108, 62, 0.32)",
      primary: "#4ade80",
      secondary: "#2dd4bf",
      accent: "#a3e635",
      warn: "#facc15",
      danger: "#fb7185",
      text: "#dcfce7",
      muted: "#659b78",
      glow: "#4ade80",
    }),
  }),
  amber: Object.freeze({
    id: "amber",
    label: "AVIONICS",
    description: "Cockpit amber high-contrast",
    canvas: Object.freeze({
      bg: "#0a0704",
      grid: "rgba(116, 78, 32, 0.3)",
      primary: "#ffb020",
      secondary: "#67e8f9",
      accent: "#ffd166",
      warn: "#fb923c",
      danger: "#ff4d5a",
      text: "#fff3db",
      muted: "#a88d68",
      glow: "#ffb020",
    }),
  }),
  nothing: Object.freeze({
    id: "nothing",
    label: "DOT MONO",
    description: "Matte dot-matrix industrial",
    canvas: Object.freeze({
      bg: "#060608",
      grid: "rgba(112, 118, 128, 0.25)",
      primary: "#f5f5f7",
      secondary: "#9ca3af",
      accent: "#ff2d42",
      warn: "#fbbf24",
      danger: "#ff2d42",
      text: "#ffffff",
      muted: "#848b95",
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

export function normalizeThemeId(value) {
  return Object.prototype.hasOwnProperty.call(THEMES, value) ? value : "obsidian";
}

export function nextThemeId(current) {
  const index = THEME_ORDER.indexOf(normalizeThemeId(current));
  return THEME_ORDER[(index + 1) % THEME_ORDER.length];
}

export function themeCanvasPalette(themeId) {
  return THEMES[normalizeThemeId(themeId)].canvas;
}

export function harnessPresentation(key) {
  return HARNESS_META[key] || Object.freeze({
    id: String(key || "other"),
    label: String(key || "OTHER").toUpperCase(),
    short: String(key || "OTH").slice(0, 3).toUpperCase(),
    color: "#94a3b8",
  });
}
