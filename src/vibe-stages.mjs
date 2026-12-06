import { DOT_FONT_5X7 } from "./chrono-dot-matrix.mjs";
import { loadParticlePhase } from "./load-model.mjs";
import {
  defaultVibeSkinForTheme,
  harnessPresentation,
  normalizeThemeId,
} from "./themes.mjs";

export const VIBE_SKINS = Object.freeze([
  "hive",
  "piglets",
  "fleet",
  "reactor",
]);

export const VIBE_SKIN_LABELS = Object.freeze({
  hive: "HIVE",
  piglets: "PIGLETS",
  fleet: "FLEET",
  reactor: "REACTOR",
});

const LEGACY_SKIN_MIGRATION = Object.freeze({
  synth: "reactor",
  workbench: "hive",
});

const HEX_RGB_CACHE = new Map();
const GOLDEN_ANGLE = 2.399963229728653;
// Plastic-constant 2D low-discrepancy sequence (eliminates x+y=const diagonal artifacts)
const R2_ALPHA_X = 0.7548776662466927;
const R2_ALPHA_Y = 0.5698402909980532;
// Forward tactical armada heading (-12.6 deg starboard-upward cruise vector)
const FLEET_HEADING_RAD = -0.22;

export function normalizeVibeSkin(rawSkin, themeId = "obsidian") {
  const key = String(rawSkin || "").trim().toLowerCase();
  if (VIBE_SKINS.includes(key)) return key;
  if (Object.prototype.hasOwnProperty.call(LEGACY_SKIN_MIGRATION, key)) {
    return LEGACY_SKIN_MIGRATION[key];
  }
  return defaultVibeSkinForTheme(themeId);
}

export function nextVibeSkin(current, step = 1) {
  const safeCurrent = VIBE_SKINS.includes(current) ? current : VIBE_SKINS[0];
  const index = VIBE_SKINS.indexOf(safeCurrent);
  const offset = Number.isFinite(Number(step)) ? Math.trunc(Number(step)) : 1;
  return VIBE_SKINS[((index + offset) % VIBE_SKINS.length + VIBE_SKINS.length) % VIBE_SKINS.length];
}

function resolveStageTheme(visual, palette) {
  if (visual?.theme) return normalizeThemeId(visual.theme);
  const bg = String(palette?.bg || "").toLowerCase();
  if (bg === "#030a05") return "phosphor";
  if (bg === "#0a0704") return "amber";
  if (bg === "#060608") return "nothing";
  return "obsidian";
}

export function paintVibeStage(context, width, height, elapsed, visual, assets, palette, hitTargets = null) {
  if (Array.isArray(hitTargets)) hitTargets.length = 0;
  if (width <= 1 || height <= 1) return;
  context.save();
  context.clearRect(0, 0, width, height);
  context.fillStyle = palette.bg;
  context.fillRect(0, 0, width, height);

  const themeId = resolveStageTheme(visual, palette);
  const skin = normalizeVibeSkin(visual?.skin, themeId);
  const enrichedVisual = visual?.theme === themeId ? visual : { ...visual, theme: themeId };

  if (skin === "piglets") {
    paintPigletsSkin(context, width, height, elapsed, enrichedVisual, palette, hitTargets);
  } else if (skin === "fleet") {
    paintFleetSkin(context, width, height, elapsed, enrichedVisual, palette, hitTargets);
  } else if (skin === "reactor") {
    paintReactorSkin(context, width, height, elapsed, enrichedVisual, palette, hitTargets);
  } else {
    paintHiveSkin(context, width, height, elapsed, enrichedVisual, palette, hitTargets);
  }

  const switchAge = Number(visual?.skinTransitionAgeMs);
  if (Number.isFinite(switchAge) && switchAge >= 0 && switchAge < 240) {
    const p = switchAge / 240;
    context.save();
    context.fillStyle = palette.bg;
    context.globalAlpha = (1 - p) * 0.36;
    context.fillRect(0, 0, width, height);
    context.fillStyle = stateToneColor(visual?.stateId, palette);
    context.globalAlpha = (1 - p) * 0.45;
    context.fillRect(0, Math.round(height * p), width, 2);
    context.restore();
  }
  context.restore();
}

/* ==================== PIXEL-ART CYBER WORKBENCH (PET STAGE) ==================== */

/**
 * Procedural theme-assimilated Pixel-Art Compute Workbench beneath the companion Pet:
 * - Left Pixel Server Rack: 8-segment `CPU` & `MEM` hardware load LEDs (with >=88% thermal blink)
 * - Right Pixel Terminal & Cartridge Dock: live code lines scrolling at `TPS` speed + `×N` session cartridges
 * - Base Pixel Conveyor Deck: `INPUT -> CACHE -> PET -> OUTPUT/REASON` quantized token packet pipeline
 * - Circadian night lamp + stars + `Zzz` (`sleep`), `!` amber beacons (`waiting`), sparks (`turbo`/`done`)
 */
export function paintPetPedestal(context, width, height, elapsed, visual, palette) {
  if (width <= 1 || height <= 1) return;
  context.save();
  context.clearRect(0, 0, width, height);
  context.fillStyle = palette.bg;
  context.fillRect(0, 0, width, height);

  const themeId = resolveStageTheme(visual, palette);
  const act = String(visual?.effectiveAct || "chill");
  const activity = clamp01(visual?.activity);
  const tps = Math.max(0, Number(visual?.tps) || (activity > 0.08 && act !== "sleep" && act !== "chill" ? activity * 900 : 0));
  const hasTps = tps > 0.05 && act !== "sleep" && act !== "failed";
  const sessions = Math.max(0, Math.round(Number(visual?.sessions) || (hasTps ? 1 : 0)));
  const cpuVal = visual?.cpu === null || visual?.cpu === undefined || !Number.isFinite(Number(visual.cpu))
    ? null
    : clamp01(Number(visual.cpu) / 100);
  const memVal = visual?.memory === null || visual?.memory === undefined || !Number.isFinite(Number(visual.memory))
    ? null
    : clamp01(Number(visual.memory) / 100);
  const cacheRatio = clamp01((Number(visual?.cachePercent) || 0) / 100);
  const reasonRatio = (Number(visual?.outputTps) || 0) > 0
    ? clamp01((Number(visual?.reasonTps) || 0) / Math.max(0.01, Number(visual?.outputTps) || 0))
    : 0;

  const hotAccent = themeId === "nothing" ? palette.accent : palette.warn;
  const stateColor = act === "waiting"
    ? palette.warn
    : act === "failed"
      ? palette.danger
      : act === "review"
        ? palette.accent
        : act === "turbo"
          ? hotAccent
          : stateToneColor(visual?.stateId, palette, themeId);

  const localHour = Number.isFinite(Number(visual?.localHour)) ? Number(visual.localHour) : 12;
  const isNight = localHour >= 21 || localHour < 7;
  const isTwilight = !isNight && (localHour >= 18 || localHour < 9);
  const cx = width * 0.5;
  const cy = height * 0.5;
  // Desk sits at 75.5% height so Pet feet rest squarely on the mat while bottom 24% clears .pet-identity & .pet-stage-harnesses
  const baseY = Math.round(height * 0.755);
  const spanX = Math.min(width * 0.43, height * 0.6);
  const px = Math.max(2, Math.round(Math.min(width, height) / 124));

  drawThemeBackdrop(context, width, height, elapsed, themeId, stateColor, act === "sleep" ? 0.04 : activity * 0.75, palette, {
    gridStep: px * 10,
    compactHud: true,
  });

  if (isNight || act === "sleep") {
    if (themeId !== "nothing") {
      const lamp = context.createRadialGradient(cx, height * 0.1, 6, cx, cy * 0.92, Math.max(width, height) * 0.64);
      lamp.addColorStop(0, hexAlpha(palette.warn, act === "sleep" ? 0.09 : 0.14));
      lamp.addColorStop(0.45, hexAlpha(stateColor, 0.08 + activity * 0.1));
      lamp.addColorStop(1, "rgba(0,0,0,0)");
      context.fillStyle = lamp;
      context.fillRect(0, 0, width, height);
    }
    for (let i = 0; i < 14; i += 1) {
      const sx = Math.round(((((i + 1) * R2_ALPHA_X + 0.13) % 1) * 0.88 + 0.06) * width);
      const sy = Math.round(((((i + 1) * R2_ALPHA_Y + 0.17) % 1) * 0.34 + 0.07) * height);
      const twinkle = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(elapsed / (1050 + (i % 5) * 320) + i * 1.9));
      context.fillStyle = i % 4 === 0 ? palette.warn : palette.text;
      context.globalAlpha = twinkle * (act === "sleep" ? 0.58 : 0.42);
      context.fillRect(sx, sy, px, px);
    }
    context.globalAlpha = 1;
  } else if (isTwilight && themeId !== "nothing") {
    const dusk = context.createLinearGradient(0, 0, 0, height * 0.76);
    dusk.addColorStop(0, hexAlpha(palette.accent, 0.07));
    dusk.addColorStop(0.65, hexAlpha(palette.warn, 0.08));
    dusk.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = dusk;
    context.fillRect(0, 0, width, height * 0.76);
  }

  // 1. Left Pixel Server Rack Tower (CPU & MEM real-time 8-segment LED columns)
  const rackW = px * 13;
  const rackH = px * 26;
  const rackX = Math.max(px * 4, Math.round(cx - spanX * 0.96 - rackW * 0.35));
  const rackY = Math.round(baseY - rackH - px * 2);
  drawPixelServerRack(context, rackX, rackY, rackW, rackH, px, {
    cpuRatio: cpuVal,
    memRatio: memVal,
    hasTps,
    act,
    elapsed,
    stateColor,
    palette,
  });

  // 2. Right Pixel Operator Terminal & Session Cartridge Dock (`TPS` code scroll + `×N` sessions)
  const termW = px * 16;
  const termH = px * 22;
  const termX = Math.min(width - termW - px * 4, Math.round(cx + spanX * 0.96 - termW * 0.65));
  const termY = Math.round(baseY - termH - px * 5.5);
  drawPixelWorkbenchTerminal(context, termX, termY, termW, termH, px, {
    tps,
    hasTps,
    sessions,
    cacheRatio,
    reasonRatio,
    act,
    elapsed,
    stateColor,
    palette,
  });

  // 3. Pixel Workbench Desk Deck + Token Pipeline Conveyor (`IN -> CACHE -> PET -> OUT`)
  const deckLeft = Math.max(px * 3, rackX - px * 2);
  const deckRight = Math.min(width - px * 3, termX + termW + px * 2);
  const deckW = Math.max(px * 20, deckRight - deckLeft);
  const deckH = px * 6;

  context.save();
  // Desk top bevel + chassis body
  context.fillStyle = palette.bg;
  context.globalAlpha = 0.94;
  context.fillRect(deckLeft, baseY, deckW, deckH);
  context.fillStyle = stateColor;
  context.globalAlpha = act === "sleep" ? 0.28 : 0.72;
  context.fillRect(deckLeft, baseY, deckW, Math.max(1, Math.round(px * 0.8)));
  context.fillStyle = palette.secondary;
  context.globalAlpha = 0.22;
  context.fillRect(deckLeft + px * 2, baseY + deckH, deckW - px * 4, Math.max(1, Math.round(px * 0.7)));

  // Segmented pixel slot track along the workbench deck
  const slotStep = px * 4;
  context.fillStyle = palette.grid;
  context.globalAlpha = 0.55;
  for (let x = deckLeft + px * 3; x < deckRight - px * 3; x += slotStep) {
    context.fillRect(x, baseY + px * 2.4, px * 2, Math.max(1, Math.round(px * 0.8)));
  }

  // Center pixel workstation mat directly under the companion Pet
  const padW = Math.round(spanX * 0.92);
  const padX = Math.round(cx - padW * 0.5);
  context.fillStyle = stateColor;
  context.globalAlpha = act === "sleep" ? 0.14 : 0.24 + activity * 0.22;
  context.fillRect(padX, baseY - px, padW, px * 2);
  // Corner pixel rivets on pet mat
  context.globalAlpha = 0.82;
  context.fillRect(padX, baseY - px, px * 1.5, px * 1.5);
  context.fillRect(padX + padW - px * 1.5, baseY - px, px * 1.5, px * 1.5);

  // Live quantized token packets flowing Left Rack -> Pet -> Right Outbox when TPS > 0
  if (hasTps) {
    const packetCount = act === "turbo" ? 10 : Math.max(4, Math.min(8, 3 + Math.round(activity * 5)));
    const cycleMs = Math.max(1100, 2600 - activity * 1200);
    const startX = rackX + rackW + px;
    const endX = termX - px * 2;
    const span = Math.max(px * 8, endX - startX);

    for (let i = 0; i < packetCount; i += 1) {
      const phase = loadParticlePhase(elapsed, cycleMs * (0.9 + (i % 3) * 0.11), i / packetCount);
      const pktX = Math.round((startX + span * phase) / px) * px;
      const isOutputHalf = phase >= 0.5;
      const isReasonPkt = isOutputHalf && reasonRatio > 0.15 && i % 2 === 0;
      const isCachedPkt = !isOutputHalf && cacheRatio > 0.25 && i % 2 === 1;
      const pktColor = isReasonPkt
        ? hotAccent
        : isOutputHalf
          ? palette.accent
          : isCachedPkt
            ? palette.primary
            : palette.secondary;
      const hopY = Math.round(Math.sin(phase * Math.PI * 4) * px * 0.6);
      context.fillStyle = pktColor;
      context.globalAlpha = Math.sin(phase * Math.PI) * 0.92;
      context.fillRect(pktX, baseY - px * 2.2 + hopY, px * 1.8, px * 1.8);
    }
  }
  context.restore();

  // 4. Tactical dot-matrix stage props & state VFX
  if (act === "sleep") {
    drawSleepDotZzz(context, cx + spanX * 0.34, cy * 0.54, elapsed, palette.secondary);
  } else if (act === "waiting") {
    drawWaitingBeacon(context, cx, cy * 0.46, spanX * 0.68, elapsed, palette.warn);
  } else if (act === "done") {
    drawDoneCelebrationSparks(context, cx, cy * 0.58, spanX * 0.75, elapsed, palette);
  } else if (act === "work" || act === "turbo") {
    drawWorkMatrixSparks(context, cx, baseY - px * 2, spanX * 0.58, height, elapsed, act === "turbo", palette);
  }

  context.restore();
}

function drawPixelServerRack(context, x, y, w, h, px, { cpuRatio, memRatio, hasTps, act, elapsed, stateColor, palette }) {
  context.save();
  const fontPx = Math.max(7, Math.round(px * 2.5));
  context.font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textBaseline = "bottom";
  context.textAlign = "left";
  context.fillStyle = palette.primary;
  context.globalAlpha = act === "sleep" ? 0.45 : 0.86;
  context.fillText("CPU", x, y - 2);
  context.textAlign = "right";
  context.fillStyle = palette.secondary;
  context.fillText("MEM", x + w, y - 2);

  // Outer pixel cabinet + dark interior
  context.fillStyle = palette.bg;
  context.globalAlpha = 0.94;
  context.fillRect(x, y, w, h);
  context.strokeStyle = act === "waiting" ? palette.warn : hasTps ? stateColor : palette.muted;
  context.globalAlpha = act === "sleep" ? 0.38 : 0.78;
  context.lineWidth = Math.max(1, px * 0.65);
  context.strokeRect(x, y, w, h);

  // Top rack status beacon
  const blink = Math.floor(elapsed / (hasTps ? 260 : 900)) % 2 === 0;
  context.fillStyle = (cpuRatio !== null && cpuRatio >= 0.88)
    ? palette.danger
    : act === "waiting"
      ? palette.warn
      : hasTps
        ? palette.primary
        : palette.secondary;
  context.globalAlpha = blink ? 0.92 : 0.35;
  context.fillRect(x + px * 2, y + px * 1.6, px * 2, px * 1.4);
  context.fillStyle = palette.muted;
  context.globalAlpha = 0.45;
  context.fillRect(x + px * 5.5, y + px * 1.8, w - px * 7.5, px);

  // 2 vertical 8-segment LED columns: Left = CPU, Right = MEM
  const segs = 8;
  const colW = px * 3.6;
  const segH = px * 1.6;
  const segGap = px * 0.85;
  const startY = y + h - px * 2.5 - segH;
  const columns = [
    { ratio: cpuRatio, colX: x + px * 2.1, activeColor: palette.primary },
    { ratio: memRatio, colX: x + w - px * 2.1 - colW, activeColor: palette.secondary },
  ];

  for (const col of columns) {
    const lit = col.ratio === null ? 0 : Math.round(col.ratio * segs);
    const hot = col.ratio !== null && col.ratio >= 0.88;
    const warm = col.ratio !== null && col.ratio >= 0.75;
    for (let s = 0; s < segs; s += 1) {
      const sy = Math.round(startY - s * (segH + segGap));
      const isLit = s < lit;
      if (!isLit) {
        context.fillStyle = palette.grid;
        context.globalAlpha = col.ratio === null ? 0.22 : 0.42;
        context.fillRect(Math.round(col.colX), sy, Math.round(colW), Math.round(segH));
        continue;
      }
      context.fillStyle = s >= 7 && hot
        ? palette.danger
        : s >= 6 && (hot || warm)
          ? palette.warn
          : col.activeColor;
      context.globalAlpha = act === "sleep" ? 0.45 : 0.9;
      context.fillRect(Math.round(col.colX), sy, Math.round(colW), Math.round(segH));
    }
  }
  context.restore();
}

function drawPixelWorkbenchTerminal(
  context,
  x,
  y,
  w,
  h,
  px,
  { tps, hasTps, sessions, cacheRatio, reasonRatio, act, elapsed, stateColor, palette },
) {
  context.save();
  const fontPx = Math.max(7, Math.round(px * 2.5));
  context.font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textBaseline = "bottom";
  context.textAlign = "center";
  context.fillStyle = act === "waiting" ? palette.warn : hasTps ? stateColor : palette.muted;
  context.globalAlpha = act === "sleep" ? 0.45 : 0.88;
  context.fillText(hasTps ? `${compactNum(tps)} TPS` : "STANDBY", x + w * 0.5, y - 2);

  const monH = Math.round(h * 0.62);
  // Pixel CRT Monitor bezel
  context.fillStyle = palette.bg;
  context.globalAlpha = 0.94;
  context.fillRect(x, y, w, monH);
  context.strokeStyle = act === "waiting" ? palette.warn : hasTps ? palette.secondary : palette.muted;
  context.globalAlpha = act === "sleep" ? 0.38 : 0.78;
  context.lineWidth = Math.max(1, px * 0.65);
  context.strokeRect(x, y, w, monH);

  // Monitor stand neck
  context.fillStyle = palette.muted;
  context.globalAlpha = 0.5;
  context.fillRect(Math.round(x + w * 0.38), y + monH, Math.round(w * 0.24), px * 2);

  // Scrolling pixel code lines inside monitor (scroll cadence scales directly with TPS!)
  const innerX = x + px * 2;
  const innerY = y + px * 2;
  const innerW = w - px * 4;
  const lineCount = 4;
  const scrollStep = hasTps ? Math.floor(elapsed / Math.max(75, 340 - Math.min(240, Math.sqrt(tps) * 4.5))) : 0;

  if (act === "waiting") {
    const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed / 190));
    drawDotGlyph(context, "!", x + w * 0.5 - px * 1.5, innerY + px * 0.5, px * 0.95, palette.warn, pulse);
  } else {
    for (let r = 0; r < lineCount; r += 1) {
      const seed = (r + scrollStep) % 7;
      const frac = hasTps ? (0.34 + ((seed * 37) % 10) * 0.062) : (r === 0 ? 0.28 : 0);
      if (frac <= 0) continue;
      const ly = Math.round(innerY + r * px * 2.3);
      context.fillStyle = r % 3 === 0
        ? palette.primary
        : (reasonRatio > 0.2 && r % 2 === 1)
          ? palette.accent
          : cacheRatio > 0.4
            ? palette.secondary
            : palette.primary;
      context.globalAlpha = act === "sleep" ? 0.25 : (hasTps ? 0.86 : (Math.floor(elapsed / 520) % 2 === 0 ? 0.7 : 0.2));
      context.fillRect(innerX, ly, Math.max(px * 2, Math.round(innerW * frac)), Math.max(1, Math.round(px * 1.1)));
    }
  }

  // Session Cartridge Dock (`1..6` lit pixel cartridges representing active `×N` sessions!)
  const dockY = y + monH + px * 2;
  const dockH = h - monH - px * 2;
  context.fillStyle = palette.bg;
  context.globalAlpha = 0.94;
  context.fillRect(x, dockY, w, dockH);
  context.strokeStyle = palette.muted;
  context.globalAlpha = 0.5;
  context.strokeRect(x, dockY, w, dockH);

  const maxSlots = 6;
  const litSlots = Math.min(maxSlots, sessions);
  const slotAreaW = w - px * 3;
  const slotW = Math.max(px, Math.floor(slotAreaW / maxSlots) - px * 0.6);
  for (let s = 0; s < maxSlots; s += 1) {
    const sx = Math.round(x + px * 1.6 + s * (slotAreaW / maxSlots));
    const sy = Math.round(dockY + px * 1.4);
    const sh = Math.max(px * 2, dockH - px * 2.8);
    const activeSlot = s < litSlots;
    context.fillStyle = activeSlot ? (hasTps ? stateColor : palette.secondary) : palette.grid;
    context.globalAlpha = activeSlot ? (hasTps ? 0.92 : 0.72) : 0.32;
    context.fillRect(sx, sy, slotW, sh);
  }

  context.textBaseline = "top";
  context.textAlign = "center";
  context.fillStyle = sessions > 0 ? palette.text : palette.muted;
  context.globalAlpha = act === "sleep" ? 0.42 : 0.82;
  context.fillText(sessions > 0 ? `×${sessions}` : "×0", x + w * 0.5, dockY + dockH + 2);
  context.restore();
}

function drawDotGlyph(context, glyphKey, x, y, dotSize, color, alpha) {
  const bitmap = DOT_FONT_5X7[glyphKey];
  if (!bitmap) return;
  context.save();
  context.fillStyle = color;
  context.globalAlpha = alpha;
  for (let r = 0; r < bitmap.length; r += 1) {
    const row = bitmap[r];
    for (let c = 0; c < row.length; c += 1) {
      if (row[c] === "1") {
        context.fillRect(
          Math.round(x + c * dotSize),
          Math.round(y + r * dotSize),
          Math.max(1, dotSize - 0.5),
          Math.max(1, dotSize - 0.5),
        );
      }
    }
  }
  context.restore();
}

function drawSleepDotZzz(context, baseX, baseY, elapsed, color) {
  for (let i = 0; i < 3; i += 1) {
    const phase = loadParticlePhase(elapsed, 3800, i / 3);
    const driftX = baseX + phase * 22 + Math.sin(phase * Math.PI * 2 + i) * 4;
    const driftY = baseY - phase * 46;
    const dotSize = 1.6 + phase * 1.4;
    const alpha = Math.sin(phase * Math.PI) * 0.72;
    drawDotGlyph(context, "Z", driftX, driftY, dotSize, color, alpha);
  }
}

function drawWaitingBeacon(context, cx, cy, radiusX, elapsed, warnColor) {
  const pulse = 0.5 + 0.5 * Math.sin(elapsed / 210);
  const offset = radiusX * 0.76;
  context.save();
  context.strokeStyle = warnColor;
  context.lineWidth = 2;
  context.globalAlpha = 0.45 + pulse * 0.5;

  const bh = 24;
  const bw = 7;
  for (const dir of [-1, 1]) {
    const bx = cx + dir * offset;
    context.beginPath();
    context.moveTo(bx - dir * bw, cy - bh);
    context.lineTo(bx, cy - bh);
    context.lineTo(bx, cy + bh);
    context.lineTo(bx - dir * bw, cy + bh);
    context.stroke();
  }
  context.restore();

  drawDotGlyph(context, "!", cx - offset - 14, cy - 8, 2.2, warnColor, 0.55 + pulse * 0.42);
  drawDotGlyph(context, "!", cx + offset + 5, cy - 8, 2.2, warnColor, 0.55 + pulse * 0.42);
}

function drawWorkMatrixSparks(context, cx, baseY, radiusX, height, elapsed, isTurbo, palette) {
  const count = isTurbo ? 16 : 7;
  const cycle = isTurbo ? 1250 : 2300;
  const colors = [palette.primary, palette.secondary, palette.warn, palette.accent];
  context.save();
  for (let i = 0; i < count; i += 1) {
    const phase = loadParticlePhase(elapsed, cycle * (0.85 + (i % 4) * 0.1), (i * R2_ALPHA_X) % 1);
    const side = i % 2 === 0 ? -1 : 1;
    const lane = 0.36 + ((i * 37) % 10) / 20;
    const x = cx + side * radiusX * lane + Math.sin(phase * Math.PI * 2 + i) * 3;
    const y = baseY - phase * (height * (isTurbo ? 0.62 : 0.44));
    const h = isTurbo ? (i % 3 === 0 ? 6 : 4) : 3;
    context.fillStyle = colors[i % colors.length];
    context.globalAlpha = Math.sin(phase * Math.PI) * (isTurbo ? 0.85 : 0.54);
    context.fillRect(Math.round(x), Math.round(y), 2, h);
  }
  context.restore();
}

function drawDoneCelebrationSparks(context, cx, cy, radiusX, elapsed, palette) {
  const colors = [palette.primary, palette.warn, palette.secondary, palette.accent];
  context.save();
  for (let i = 0; i < 12; i += 1) {
    const phase = loadParticlePhase(elapsed, 1100, i / 12);
    const angle = -Math.PI * 0.88 + (i / 11) * Math.PI * 0.76;
    const dist = radiusX * (0.28 + phase * 0.82);
    const x = cx + Math.cos(angle) * dist;
    const y = cy + Math.sin(angle) * dist + phase * phase * 18;
    context.fillStyle = colors[i % colors.length];
    context.globalAlpha = (1 - phase) * 0.92;
    context.fillRect(Math.round(x - 2), Math.round(y - 2), 4, 4);
  }
  context.restore();
}

/* ==================== SHARED THEME BACKDROP & TELEMETRY TARGETS ==================== */

/**
 * Renders a theme-authentic physical substrate so every animation shares the chosen theme's
 * material grammar:
 * - `obsidian`: deep-space micro-grid + luminous radial bloom
 * - `phosphor`: P1 CRT phosphor scanline raster + corner beam calibration ticks
 * - `amber`: MIL-STD avionics azimuth bearing tape + HUD corner reticles
 * - `nothing`: Industrial quantized 2x2 LED dot-matrix substrate + registration crosses (minimal blur)
 */
function drawThemeBackdrop(
  context,
  width,
  height,
  elapsed,
  themeId,
  glowColor,
  glowStrength,
  palette,
  { gridStep = 22, compactHud = false } = {},
) {
  if (themeId === "nothing") {
    // Quantized industrial dot-matrix substrate matching Nothing OS DotMatrixClock
    const pitch = Math.max(14, Math.round(gridStep * 0.75));
    context.save();
    context.fillStyle = palette.grid;
    context.globalAlpha = 0.58;
    for (let x = pitch; x < width; x += pitch) {
      for (let y = pitch; y < height; y += pitch) {
        context.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    // Stark industrial corner registration crosses (+)
    if (!compactHud) {
      context.fillStyle = palette.muted;
      context.globalAlpha = 0.42;
      const mx = 18;
      const myTop = 38;
      const myBot = height - 34;
      for (const [rx, ry] of [[mx, myTop], [width - mx, myTop], [mx, myBot], [width - mx, myBot]]) {
        context.fillRect(rx - 3, ry, 7, 1);
        context.fillRect(rx, ry - 3, 1, 7);
      }
    }
    context.restore();
    drawRadialGlow(context, width * 0.5, height * 0.5, Math.min(width, height) * 0.52, glowColor, glowStrength * 0.35);
    return;
  }

  drawSubtleGrid(context, width, height, gridStep, palette.grid, themeId === "phosphor" ? 0.28 : 0.32);
  drawRadialGlow(
    context,
    width * 0.5,
    height * 0.49,
    Math.min(width, height) * 0.72,
    glowColor,
    themeId === "amber" ? glowStrength * 0.85 : glowStrength,
  );

  if (themeId === "phosphor") {
    // Subtle CRT horizontal scanline bars + slow vertical refresh beam shimmer
    context.save();
    context.fillStyle = palette.primary;
    context.globalAlpha = 0.028;
    for (let y = 2; y < height; y += 4) {
      context.fillRect(0, y, width, 1);
    }
    const scanY = Math.round(((elapsed * 0.035) % (height + 40)) - 20);
    if (scanY >= 0 && scanY < height) {
      context.globalAlpha = 0.055;
      context.fillRect(0, scanY, width, 2);
    }
    context.restore();
  } else if (themeId === "amber" && !compactHud) {
    // Avionics HUD azimuth bearing ticks along top & bottom safe margins
    context.save();
    context.strokeStyle = palette.muted;
    context.globalAlpha = 0.32;
    context.lineWidth = 1;
    const tapeYTop = Math.max(33, Math.round(height * 0.102));
    const tapeYBot = height - Math.max(27, Math.round(height * 0.088));
    const tickSpacing = 24;
    const startX = Math.round(width * 0.22);
    const endX = Math.round(width * 0.78);
    for (let x = startX; x <= endX; x += tickSpacing) {
      const major = ((x - startX) / tickSpacing) % 3 === 0;
      const len = major ? 4 : 2;
      context.beginPath();
      context.moveTo(x, tapeYTop);
      context.lineTo(x, tapeYTop + len);
      context.moveTo(x, tapeYBot);
      context.lineTo(x, tapeYBot - len);
      context.stroke();
    }
    context.restore();
  }
}

export function resolveHiveTargets(visual, palette) {
  const themeId = resolveStageTheme(visual, palette);
  if (visual?.scope === "fleet" && Array.isArray(visual.nodes) && visual.nodes.length > 0) {
    return visual.nodes.map((node, index) => {
      const tps = Math.max(0, Number(node.tps) || 0);
      const sessions = Math.max(0, Math.round(Number(node.sessions) || 0));
      const petState = String(node.petState || "idle");
      const working = node.status === "live" && (tps > 0 || sessions > 0);
      const foraging = node.status === "live" && tps > 0;
      const hovering = node.status === "live" && tps <= 0 && sessions > 0;
      const tone = node.status === "error" || petState === "failed"
        ? palette.danger
        : petState === "waiting" || node.status === "stale"
          ? palette.warn
          : foraging
            ? (index % 2 === 0 ? palette.primary : palette.secondary)
            : hovering
              ? palette.secondary
              : palette.muted;
      const harnesses = node.harnesses && typeof node.harnesses === "object"
        ? Object.entries(node.harnesses)
          .filter(([, m]) => (Number(m?.tps) || 0) > 0 || (Number(m?.activeSessions) || 0) > 0)
          .sort((a, b) => (Number(b[1]?.tps) || 0) - (Number(a[1]?.tps) || 0))
          .slice(0, 4)
          .map(([key, metrics]) => ({
            ...harnessPresentation(key, themeId),
            tps: Number(metrics?.tps) || 0,
            sessions: Number(metrics?.activeSessions) || 0,
          }))
        : [];
      return {
        machineId: node.machineId || (String(node.id || "").startsWith("group-") ? null : node.id) || null,
        label: String(node.name || "Node"),
        sub: petState === "waiting" && node.status === "live"
          ? "WAIT"
          : tps > 0
            ? compactNum(tps)
            : (sessions > 0 ? `×${sessions}` : (node.status?.toUpperCase() || "IDLE")),
        color: tone,
        active: working,
        foraging,
        hovering,
        petState,
        tps,
        intensity: foraging ? clamp01(node.intensity) : 0,
        sessions,
        satellites: harnesses,
      };
    });
  }

  const harnesses = visual?.harnesses && typeof visual.harnesses === "object"
    ? Object.entries(visual.harnesses).filter(([, m]) => (Number(m?.tps) || 0) > 0 || (Number(m?.activeSessions) || 0) > 0)
    : [];
  if (harnesses.length > 0) {
    const totalTps = harnesses.reduce((sum, [, m]) => sum + (Number(m?.tps) || 0), 0) || 1;
    return harnesses.slice(0, 6).map(([key, metrics]) => {
      const meta = harnessPresentation(key, themeId);
      const tps = Math.max(0, Number(metrics?.tps) || 0);
      const sessions = Math.max(0, Math.round(Number(metrics?.activeSessions) || 0));
      return {
        machineId: null,
        label: meta.label,
        sub: tps > 0 ? compactNum(tps) : `×${sessions}`,
        color: meta.color,
        active: tps > 0 || sessions > 0,
        foraging: tps > 0,
        hovering: tps <= 0 && sessions > 0,
        petState: "idle",
        tps,
        intensity: tps > 0 ? clamp01(Math.max(0.22, tps / totalTps)) : 0,
        sessions,
        satellites: [{ ...meta, tps, sessions }],
      };
    });
  }

  const channels = [
    { key: "INPUT", val: Number(visual?.inputTps) || 0, color: palette.secondary },
    { key: "CACHE", val: Number(visual?.cachePercent) || 0, unit: "%", color: palette.primary },
    { key: "OUTPUT", val: Number(visual?.outputTps) || 0, color: palette.accent },
    { key: "REASON", val: Number(visual?.reasonTps) || 0, color: palette.warn },
  ];
  const active = clamp01(visual?.activity) > 0.04 && (Number(visual?.tps) || 0) > 0;
  return channels.map((ch) => ({
    machineId: null,
    label: ch.key,
    sub: ch.unit === "%" ? `${Math.round(ch.val)}%` : compactNum(ch.val),
    color: ch.color,
    active: active && ch.val > 0,
    foraging: active && ch.val > 0,
    hovering: false,
    petState: "idle",
    tps: ch.val,
    intensity: active && ch.val > 0 ? clamp01(0.25 + clamp01(visual?.activity) * 0.75) : 0,
    sessions: 0,
    satellites: [],
  }));
}

function pickUnitColor(target, unitIndex) {
  const sats = Array.isArray(target.satellites) ? target.satellites : [];
  if (sats.length === 0) return target.color;
  return sats[unitIndex % sats.length].color || target.color;
}

/**
 * Widescreen-first angular slots for 1..6 nodes:
 * Avoids 12-o'clock (-PI/2) top-center node placement so node label pills never
 * sit inside the hub-to-node corridor or collide with the central hub readout.
 */
function orbitalAnglesForCount(count) {
  if (count <= 1) return [0];
  if (count === 2) return [Math.PI, 0];
  if (count === 3) return [-Math.PI * 0.8, -Math.PI * 0.2, Math.PI * 0.5];
  if (count === 4) return [-Math.PI * 0.77, -Math.PI * 0.23, Math.PI * 0.23, Math.PI * 0.77];
  if (count === 5) return [-Math.PI * 0.82, -Math.PI * 0.18, Math.PI * 0.18, Math.PI * 0.5, Math.PI * 0.82];
  return Array.from({ length: count }, (_, idx) => -Math.PI * (2 / 3) + (idx / count) * Math.PI * 2);
}

function attachNodePillBox(node, nodeR, nx, ny) {
  const labelFontSize = Math.max(10, Math.round(nodeR * 0.44));
  const pillOffset = node.hovering ? 6.5 : 3.5;
  const pillW = Math.max(44, String(node.label || "").length * labelFontSize * 0.62 + 10);
  const pillH = labelFontSize + 5;
  return {
    cx: nx,
    cy: ny + nodeR + pillOffset + pillH * 0.5,
    rx: pillW * 0.5,
    ry: pillH * 0.5,
  };
}

function computeOrbitalLayout(width, height, elapsed, visual, palette) {
  const topSafe = Math.max(36, height * 0.112);
  const bottomSafe = Math.max(30, height * 0.098);
  const safeH = Math.max(120, height - topSafe - bottomSafe);
  const nodes = resolveHiveTargets(visual, palette);
  const hasBottomAnchor = nodes.length === 3 || nodes.length === 5;
  const cx = width * 0.5;
  const cy = topSafe + safeH * (hasBottomAnchor ? 0.43 : 0.47);
  const minDim = Math.min(width, safeH);
  const hubRadius = Math.max(25, Math.min(34, minDim * 0.132));
  const nodeR = Math.max(17, Math.min(22, minDim * 0.088));
  const orbitRx = Math.min(width * 0.39, Math.max(hubRadius + nodeR + 36, width * 0.5 - nodeR - 20));
  const maxUp = Math.max(54, cy - topSafe - nodeR - 6);
  const maxDown = Math.max(54, height - bottomSafe - cy - nodeR - 22);
  const orbitRy = hasBottomAnchor
    ? Math.min(maxDown, maxUp * 1.48, Math.max(hubRadius + nodeR + 28, safeH * 0.39))
    : Math.min(maxUp * 1.24, maxDown * 1.24, Math.max(hubRadius + nodeR + 26, safeH * 0.38));

  const angles = orbitalAnglesForCount(nodes.length);
  const nodePositions = nodes.map((node, index) => {
    const angle = angles[index] ?? (-Math.PI / 2 + (index / Math.max(1, nodes.length)) * Math.PI * 2);
    const bob = node.active ? Math.sin(elapsed / 1450 + index * 1.4) * (0.8 + node.intensity * 1.3) : 0;
    const nx = cx + Math.cos(angle) * orbitRx;
    const ny = cy + Math.sin(angle) * orbitRy + bob;
    return {
      ...node,
      x: nx,
      y: ny,
      angle,
      pillBox: attachNodePillBox(node, nodeR, nx, ny),
    };
  });

  return {
    cx,
    cy,
    minDim,
    topSafe,
    bottomSafe,
    safeH,
    hubRadius,
    nodeR,
    orbitRx,
    orbitRy,
    nodePositions,
  };
}

function buildStageField(
  layout,
  {
    hubPad = 14,
    nodePad = 11,
    pillPadX = 14,
    pillPadY = 11,
    marginX = 18,
    marginTop = 6,
    marginBottom = 8,
  } = {},
) {
  const circles = [
    { x: layout.cx, y: layout.cy, r: layout.hubRadius + hubPad },
  ];
  const boxes = [];
  for (const node of layout.nodePositions) {
    const hoverExtra = node.hovering ? 9 : 0;
    circles.push({ x: node.x, y: node.y, r: layout.nodeR + nodePad + hoverExtra });
    if (node.pillBox) {
      boxes.push({
        cx: node.pillBox.cx,
        cy: node.pillBox.cy,
        rx: node.pillBox.rx + pillPadX,
        ry: node.pillBox.ry + pillPadY,
      });
    }
  }
  const minX = marginX;
  const maxX = Math.max(minX + 20, (layout.stageWidth || layout.cx * 2) - marginX);
  const minY = layout.topSafe + marginTop;
  const maxY = Math.max(minY + 20, layout.topSafe + layout.safeH - marginBottom);
  return { circles, boxes, minX, maxX, minY, maxY };
}

function isNearStageFixture(x, y, layout, pad = 16) {
  if (Math.hypot(x - layout.cx, y - layout.cy) < layout.hubRadius * 1.42 + pad) return true;
  for (const node of layout.nodePositions) {
    if (Math.hypot(x - node.x, y - node.y) < layout.nodeR + pad) return true;
    if (
      node.pillBox
      && Math.abs(x - node.pillBox.cx) < node.pillBox.rx + 8
      && Math.abs(y - node.pillBox.cy) < node.pillBox.ry + 6
    ) {
      return true;
    }
  }
  return false;
}

function steerOutOfField(x, y, field, seed = 0) {
  let px = x;
  let py = y;

  for (let pass = 0; pass < 3; pass += 1) {
    for (const c of field.circles) {
      const dx = px - c.x;
      const dy = py - c.y;
      const d = Math.hypot(dx, dy);
      if (d < c.r) {
        const fallbackA = seed * GOLDEN_ANGLE;
        const ux = d > 0.001 ? dx / d : Math.cos(fallbackA);
        const uy = d > 0.001 ? dy / d : Math.sin(fallbackA);
        px = c.x + ux * (c.r + 0.4);
        py = c.y + uy * (c.r + 0.4);
      }
    }
    for (const b of field.boxes) {
      const dx = px - b.cx;
      const dy = py - b.cy;
      const nx = dx / Math.max(1, b.rx);
      const ny = dy / Math.max(1, b.ry);
      const norm = Math.hypot(nx, ny);
      if (norm < 1) {
        const fallbackA = seed * GOLDEN_ANGLE + 0.7;
        const ux = norm > 0.001 ? nx / norm : Math.cos(fallbackA);
        const uy = norm > 0.001 ? ny / norm : Math.sin(fallbackA);
        px = b.cx + ux * b.rx * 1.03;
        py = b.cy + uy * b.ry * 1.03;
      }
    }
    px = Math.max(field.minX, Math.min(field.maxX, px));
    py = Math.max(field.minY, Math.min(field.maxY, py));
  }

  return { x: px, y: py };
}

function relaxAgentSpacing(agents, minDistX, minDistY, field, passes = 4) {
  if (agents.length <= 1) return agents;
  const rx = Math.max(4, minDistX);
  const ry = Math.max(4, minDistY);

  for (let iter = 0; iter < passes; iter += 1) {
    for (let i = 0; i < agents.length; i += 1) {
      for (let j = i + 1; j < agents.length; j += 1) {
        const a = agents[i];
        const b = agents[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const nx = dx / rx;
        const ny = dy / ry;
        const distNorm = Math.hypot(nx, ny);
        if (distNorm >= 1) continue;

        const tieAngle = (i * 7 + j * 13) * GOLDEN_ANGLE;
        const ux = distNorm > 0.001 ? nx / distNorm : Math.cos(tieAngle);
        const uy = distNorm > 0.001 ? ny / distNorm : Math.sin(tieAngle);
        const overlap = (1 - distNorm) * 0.54;
        a.x -= ux * rx * overlap;
        a.y -= uy * ry * overlap;
        b.x += ux * rx * overlap;
        b.y += uy * ry * overlap;
      }
    }
    for (let i = 0; i < agents.length; i += 1) {
      const steered = steerOutOfField(agents[i].x, agents[i].y, field, i + 1);
      agents[i].x = steered.x;
      agents[i].y = steered.y;
    }
  }
  return agents;
}

function buildMeadowAnchors(layout, field) {
  const { cx, cy, orbitRx, orbitRy } = layout;
  const rawCandidates = [
    { x: cx - orbitRx * 0.52, y: cy - orbitRy * 0.72 },
    { x: cx + orbitRx * 0.52, y: cy - orbitRy * 0.72 },
    { x: cx + orbitRx * 0.56, y: cy + orbitRy * 0.68 },
    { x: cx - orbitRx * 0.56, y: cy + orbitRy * 0.68 },
    { x: cx - orbitRx * 0.92, y: cy + orbitRy * 0.02 },
    { x: cx + orbitRx * 0.92, y: cy - orbitRy * 0.02 },
    { x: cx, y: cy - orbitRy * 0.88 },
    { x: cx, y: cy + orbitRy * 0.84 },
    { x: cx - orbitRx * 0.82, y: cy - orbitRy * 0.42 },
    { x: cx + orbitRx * 0.82, y: cy + orbitRy * 0.42 },
    { x: cx + orbitRx * 0.82, y: cy - orbitRy * 0.42 },
    { x: cx - orbitRx * 0.82, y: cy + orbitRy * 0.42 },
  ];
  return rawCandidates.map((pt, idx) => steerOutOfField(pt.x, pt.y, field, idx + 3));
}

function populateNodeHitTargets(hitTargets, scope, nodePositions, cx, cy, nodeR, hubRadius) {
  if (!Array.isArray(hitTargets)) return;
  if (scope === "fleet") {
    for (const n of nodePositions) {
      if (n.machineId) {
        hitTargets.push({ kind: "machine", machineId: n.machineId, name: n.label, x: n.x, y: n.y, r: nodeR + 14 });
      }
    }
  } else {
    hitTargets.push({ kind: "hub", name: "FLEET", x: cx, y: cy, r: hubRadius + 12 });
  }
}

/* ==================== 1. HIVE SKIN (有机二维蜂群 · 分布式算力采蜜) ==================== */

/**
 * Pure 2D bee-swarm sampler:
 * - Outbound starboard petal-loop bees = Input / Context dispatch
 * - Inbound port petal-loop bees (with glowing pollen baskets) = Output / Reasoning token harvest
 * - 4-quadrant figure-8 waggle-dance scout bees = Warm Cache & active context circulation
 */
export function sampleHiveSwarm(width, height, elapsed, visual, palette) {
  const layout = computeOrbitalLayout(width, height, elapsed, visual, palette);
  const foragingNodes = layout.nodePositions.filter((n) => n.foraging);
  if (foragingNodes.length === 0) {
    return { layout, bees: [] };
  }

  const scaleFactor = Math.max(0.85, Math.min(1.48, layout.minDim / 260));
  const beeZoom = Math.min(1.22, 0.94 + (scaleFactor - 0.85) * 0.44);
  const hubPad = Math.round(layout.hubRadius * 0.38) + 7;
  const field = buildStageField(layout, {
    hubPad,
    nodePad: Math.round(10 * beeZoom),
    pillPadX: 13,
    pillPadY: 10,
    marginX: 16,
    marginTop: 5,
    marginBottom: 7,
  });
  const anchors = buildMeadowAnchors(layout, field);
  const activity = clamp01(visual?.activity);
  const cacheBoost = clamp01((Number(visual?.cachePercent) || 0) / 100);
  const maxTotalBees = width >= 620 ? 22 : 16;

  const rawBees = [];

  const perNodeCap = foragingNodes.length >= 4
    ? (width >= 620 ? 4 : 3)
    : foragingNodes.length === 3
      ? 4
      : 5;

  for (let ni = 0; ni < foragingNodes.length; ni += 1) {
    const node = foragingNodes[ni];
    const loopCount = Math.max(2, Math.min(perNodeCap, Math.round(1.6 + node.intensity * (perNodeCap - 1.1))));
    const dx = node.x - layout.cx;
    const dy = node.y - layout.cy;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const nx = -uy;
    const ny = ux;
    const launchR = Math.min(dist * 0.44, layout.hubRadius + hubPad + 1);
    const dockR = Math.min(dist * 0.38, layout.nodeR + Math.round(10 * beeZoom) + 1);

    for (let b = 0; b < loopCount; b += 1) {
      const inbound = b % 2 === 1;
      const laneRank = Math.floor(b / 2);
      const sideSign = inbound ? -1 : 1;
      const bowMag = Math.max(34, dist * (0.36 + laneRank * 0.2)) * sideSign;
      const cycleMs = (3350 - node.intensity * 950) * (1 + (b % 3) * 0.14 + (ni % 2) * 0.08);
      const seed = ni * 0.31 + b * R2_ALPHA_X;

      const evalPetal = (timeMs) => {
        const phase = loadParticlePhase(timeMs, cycleMs, seed);
        const t = inbound ? 1 - phase : phase;
        const portAngleOffset = sideSign * (0.44 + laneRank * 0.19);
        const hubA = Math.atan2(dy, dx) + portAngleOffset;
        const nodeA = Math.atan2(-dy, -dx) - portAngleOffset;
        const sx = layout.cx + Math.cos(hubA) * launchR;
        const sy = layout.cy + Math.sin(hubA) * launchR;
        const ex = node.x + Math.cos(nodeA) * dockR;
        const ey = node.y + Math.sin(nodeA) * dockR;
        const midX = (sx + ex) * 0.5 + nx * bowMag;
        const midY = (sy + ey) * 0.5 + ny * bowMag;
        const base = quadBezierPoint(sx, sy, midX, midY, ex, ey, t);
        const envelope = Math.sin(Math.PI * phase);
        const waggle = Math.sin(phase * Math.PI * 5 + seed * 9) * (6.8 * scaleFactor) * envelope;
        const surge = Math.cos(phase * Math.PI * 3 + seed * 5) * (3.6 * scaleFactor) * envelope;
        const steered = steerOutOfField(base.x + nx * waggle + ux * surge, base.y + ny * waggle + uy * surge, field, ni * 11 + b);
        return { x: steered.x, y: steered.y, phase };
      };

      const nowPt = evalPetal(elapsed);
      const aheadPt = evalPetal(elapsed + 55);
      const heading = Math.atan2(aheadPt.y - nowPt.y, aheadPt.x - nowPt.x);
      const fade = Math.min(1, 0.35 + Math.sin(Math.PI * nowPt.phase) * 1.15);

      rawBees.push({
        x: nowPt.x,
        y: nowPt.y,
        vx: aheadPt.x - nowPt.x,
        vy: aheadPt.y - nowPt.y,
        heading,
        color: pickUnitColor(node, b),
        carryingPollen: inbound,
        scale: (inbound ? 0.98 : 0.88) * beeZoom,
        alpha: Math.min(0.96, fade * (0.74 + node.intensity * 0.22)),
        seedMs: ni * 97 + b * 43,
        role: "forager",
      });
    }
  }

  // Scout count scales with active Cache Hit % + overall fleet activity
  const scoutBudget = Math.max(
    3,
    Math.min(maxTotalBees - rawBees.length, Math.round(2.6 + activity * 4.5 + cacheBoost * 2.5 + foragingNodes.length * 0.8)),
  );
  const roamRxBase = Math.max(24, layout.orbitRx * 0.29);
  const roamRyBase = Math.max(18, layout.orbitRy * 0.33);

  for (let s = 0; s < scoutBudget; s += 1) {
    const owner = foragingNodes[s % foragingNodes.length];
    const meadow = anchors[(s * 3 + 1) % anchors.length];
    const homeX = meadow.x * 0.76 + owner.x * 0.24;
    const homeY = meadow.y * 0.76 + owner.y * 0.24;
    const rx = roamRxBase * (0.78 + ((s * 37) % 7) * 0.08);
    const ry = roamRyBase * (0.78 + ((s * 53) % 7) * 0.08);
    const periodMs = 5100 - activity * 1250 + (s % 4) * 520;
    const phi1 = s * GOLDEN_ANGLE;
    const phi2 = s * 1.71 + 0.9;

    const evalScout = (timeMs) => {
      const theta = ((timeMs / periodMs) + s * 0.29) * Math.PI * 2;
      const px = homeX + rx * (0.72 * Math.sin(theta + phi1) + 0.34 * Math.sin(2 * theta + phi2));
      const py = homeY + ry * (0.70 * Math.cos(theta + phi2) + 0.36 * Math.sin(3 * theta + phi1));
      return steerOutOfField(px, py, field, 50 + s);
    };

    const nowPt = evalScout(elapsed);
    const aheadPt = evalScout(elapsed + 60);
    const heading = Math.atan2(aheadPt.y - nowPt.y, aheadPt.x - nowPt.x);

    rawBees.push({
      x: nowPt.x,
      y: nowPt.y,
      vx: aheadPt.x - nowPt.x,
      vy: aheadPt.y - nowPt.y,
      heading,
      color: pickUnitColor(owner, s + 1),
      carryingPollen: s % 2 === 0,
      scale: 0.92 * beeZoom,
      alpha: 0.9,
      seedMs: 310 + s * 61,
      role: "scout",
    });
  }

  const minBeeDist = 17.5 * scaleFactor;
  relaxAgentSpacing(rawBees, minBeeDist, minBeeDist * 0.9, field, 5);

  return { layout, bees: rawBees };
}

function drawPixelBee(
  context,
  x,
  y,
  angleRad,
  bodyColor,
  wingColor,
  pollenColor,
  stripeColor,
  elapsed,
  { scale = 1, hover = false, carryingPollen = false, alpha = 0.96 } = {},
) {
  const flap = Math.floor(elapsed / (hover ? 125 : 58)) % 2 === 0;
  context.save();
  context.translate(x, y);
  context.rotate(angleRad);
  context.scale(scale, scale);

  if (carryingPollen && !hover) {
    const motePulse = ((elapsed / 260) % 1);
    context.fillStyle = pollenColor || bodyColor;
    context.globalAlpha = alpha * (1 - motePulse) * 0.52;
    context.fillRect(-6.2 - motePulse * 4.5, -0.7, 1.5, 1.5);
    context.globalAlpha = alpha * 0.34;
    context.fillRect(-4.8, 0.8, 1.3, 1.3);
  }

  context.globalAlpha = alpha * 0.24;
  context.fillStyle = bodyColor;
  context.fillRect(-3.8, -3.2, 7.6, 6.4);

  const wingSpread = flap ? 3.8 : 2.1;
  const wingLen = flap ? 2.4 : 3.2;
  context.globalAlpha = Math.min(1, alpha * 0.92);
  context.fillStyle = wingColor;
  context.fillRect(-1.2, -wingSpread - 1.2, wingLen, 1.8);
  context.fillRect(-1.2, wingSpread - 0.6, wingLen, 1.8);

  context.globalAlpha = alpha;
  context.fillStyle = bodyColor;
  context.fillRect(-3.2, -1.6, 6.4, 3.2);
  context.fillStyle = stripeColor;
  context.fillRect(-1.4, -1.6, 1.4, 3.2);
  context.fillStyle = wingColor;
  context.fillRect(2.0, -1.1, 1.5, 2.2);

  if (carryingPollen && !hover) {
    context.fillStyle = pollenColor || wingColor;
    context.fillRect(-2.4, 1.4, 1.7, 1.5);
    context.fillRect(-2.4, -2.9, 1.7, 1.5);
  }
  context.restore();
}

function paintHiveSkin(context, width, height, elapsed, visual, palette, hitTargets = null) {
  const themeId = resolveStageTheme(visual, palette);
  const activity = clamp01(visual?.activity);
  const stateColor = stateToneColor(visual?.stateId, palette);
  const { layout, bees } = sampleHiveSwarm(width, height, elapsed, visual, palette);
  const { cx, cy, minDim, hubRadius, nodeR, nodePositions } = layout;
  const pixel = Math.max(2, Math.round(minDim / 92));
  const pollenTone = themeId === "nothing" ? palette.accent : themeId === "phosphor" ? palette.accent : palette.warn;

  drawThemeBackdrop(context, width, height, elapsed, themeId, stateColor, 0.12 + activity * 0.24, palette, {
    gridStep: Math.max(18, pixel * 8),
  });

  context.save();
  context.fillStyle = pollenTone;
  for (let m = 0; m < 14; m += 1) {
    const mx = Math.round(((((m + 1) * R2_ALPHA_X + 0.17) % 1) * 0.86 + 0.07) * width);
    const my = Math.round(((((m + 1) * R2_ALPHA_Y + 0.29) % 1) * 0.72 + 0.14) * height);
    if (isNearStageFixture(mx, my, layout, 14)) continue;
    const shimmer = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(elapsed / 1100 + m * 1.7));
    context.globalAlpha = (bees.length > 0 ? 0.2 : 0.08) * shimmer;
    context.fillRect(mx, my, 2, 2);
  }
  context.restore();

  populateNodeHitTargets(hitTargets, visual?.scope, nodePositions, cx, cy, nodeR, hubRadius);

  for (let i = 0; i < nodePositions.length; i += 1) {
    const target = nodePositions[i];
    const dx = target.x - cx;
    const dy = target.y - cy;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;

    context.save();
    if (target.foraging) {
      context.strokeStyle = target.color;
      context.globalAlpha = 0.28 + target.intensity * 0.16;
      context.lineWidth = 1.4;
      context.beginPath();
      context.moveTo(cx + ux * (hubRadius + 5), cy + uy * (hubRadius + 5));
      context.lineTo(cx + ux * (hubRadius + 11), cy + uy * (hubRadius + 11));
      context.moveTo(target.x - ux * (nodeR + 4), target.y - uy * (nodeR + 4));
      context.lineTo(target.x - ux * (nodeR + 10), target.y - uy * (nodeR + 10));
      context.stroke();
    } else {
      context.strokeStyle = target.hovering ? palette.secondary : palette.muted;
      context.globalAlpha = target.hovering ? 0.13 : 0.07;
      context.lineWidth = 1;
      context.setLineDash([2, 7]);
      context.beginPath();
      context.moveTo(cx + ux * (hubRadius + 8), cy + uy * (hubRadius + 8));
      context.lineTo(target.x - ux * (nodeR + 8), target.y - uy * (nodeR + 8));
      context.stroke();
      context.setLineDash([]);
    }
    context.restore();
  }

  if (visual?.arrivalAgeMs >= 0 && visual.arrivalAgeMs < 1100) {
    const p = visual.arrivalAgeMs / 1100;
    context.save();
    context.strokeStyle = stateColor;
    context.globalAlpha = (1 - p) * 0.52;
    context.lineWidth = 1.8;
    drawHexPath(context, cx, cy, hubRadius * (1 + p * 1.42), elapsed * 0.00025);
    context.stroke();
    context.restore();
  }

  for (const node of nodePositions) {
    drawHiveNode(context, node, nodeR, elapsed, pollenTone, palette);
  }
  drawCentralHive(context, cx, cy, hubRadius, elapsed, visual, stateColor, palette);

  for (const bee of bees) {
    drawPixelBee(
      context,
      bee.x,
      bee.y,
      bee.heading,
      bee.color,
      palette.text,
      pollenTone,
      palette.bg,
      elapsed + bee.seedMs,
      {
        scale: bee.scale,
        hover: false,
        carryingPollen: bee.carryingPollen,
        alpha: bee.alpha,
      },
    );
  }
}

function drawHiveNode(context, node, radius, elapsed, pollenTone, palette) {
  context.save();
  const isWaiting = node.petState === "waiting";
  const isFault = node.petState === "failed";
  if (node.foraging || isWaiting) {
    drawRadialGlow(
      context,
      node.x,
      node.y,
      radius * 2.05,
      isWaiting ? palette.warn : node.color,
      isWaiting ? 0.26 : 0.12 + node.intensity * 0.18,
    );
  }

  const hoverCount = node.hovering ? Math.max(1, Math.min(6, node.sessions)) : 0;

  if (hoverCount > 0) {
    const satOrbitR = radius + 7.5;
    context.strokeStyle = palette.secondary;
    context.globalAlpha = 0.24;
    context.lineWidth = 1;
    context.setLineDash([2, 4]);
    context.beginPath();
    context.arc(node.x, node.y, satOrbitR, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);

    const angularSpeed = 0.00048;
    for (let s = 0; s < hoverCount; s += 1) {
      const angle = elapsed * angularSpeed + (s / hoverCount) * Math.PI * 2 + node.angle;
      const wobble = Math.sin(elapsed / 420 + s * 1.7) * 1.2;
      const sx = node.x + Math.cos(angle) * (satOrbitR + wobble);
      const sy = node.y + Math.sin(angle) * (satOrbitR + wobble);
      const beeColor = pickUnitColor(node, s);
      const isLeadOverflow = node.sessions > 6 && s === 0;
      drawPixelBee(context, sx, sy, angle + Math.PI * 0.5, beeColor, palette.text, pollenTone, palette.bg, elapsed + s * 53, {
        scale: isLeadOverflow ? 1.22 : 0.86,
        hover: true,
        alpha: 0.94,
      });
    }
  }

  context.fillStyle = palette.bg;
  context.strokeStyle = isWaiting ? palette.warn : isFault ? palette.danger : node.active ? node.color : palette.muted;
  context.globalAlpha = node.active || isWaiting ? 0.98 : 0.46;
  context.lineWidth = node.foraging || isWaiting ? 1.9 : 1.1;
  drawHexPath(context, node.x, node.y, radius, Math.PI / 6);
  context.fill();
  context.stroke();

  if (node.foraging) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed / 320 + node.angle);
    context.strokeStyle = node.color;
    context.globalAlpha = 0.24 + pulse * 0.38;
    context.lineWidth = 1;
    drawHexPath(context, node.x, node.y, radius + 3.2, Math.PI / 6);
    context.stroke();
  }

  if (isWaiting) {
    drawCornerLockBrackets(context, node.x, node.y, radius + 5.5, 5, elapsed, palette.warn);
  }

  drawNodeBadgeAndLabel(context, node, radius, hoverCount > 0 ? 6.5 : 3.5, palette);
  context.restore();
}

function drawCentralHive(context, cx, cy, radius, elapsed, visual, stateColor, palette) {
  const activity = clamp01(visual?.activity);
  const score = clamp01(visual?.score);
  const cacheRatio = clamp01((Number(visual?.cachePercent) || 0) / 100);
  const hasTps = (Number(visual?.tps) || 0) > 0;
  const pulse = 0.5 + 0.5 * Math.sin(elapsed / Math.max(220, 760 - activity * 440));
  const rotation = elapsed * (hasTps ? 0.0002 + activity * 0.00065 : 0.00006);
  // Outer honey-shield arc span reflects Cache Hit %
  const cacheSpan = Math.max(0.35, cacheRatio > 0 ? cacheRatio * Math.PI * 1.85 : Math.PI * 1.15);

  context.save();
  context.strokeStyle = palette.secondary;
  context.globalAlpha = hasTps ? 0.34 + activity * 0.38 : 0.16;
  context.lineWidth = 1.6;
  context.beginPath();
  context.arc(cx, cy, radius * 1.24, rotation, rotation + cacheSpan);
  context.stroke();

  if (visual?.overdrive) {
    const overdriveRot = -elapsed * 0.0012;
    context.strokeStyle = palette.warn;
    context.globalAlpha = 0.46 + pulse * 0.44;
    context.lineWidth = 1.8;
    context.setLineDash([4, 5]);
    context.beginPath();
    context.arc(cx, cy, radius * 1.38, overdriveRot, overdriveRot + Math.PI * 1.55);
    context.stroke();
    context.setLineDash([]);
  }

  context.fillStyle = palette.bg;
  drawHexPath(context, cx, cy, radius, 0);
  context.fill();

  const subR = radius * 0.27;
  const ringDist = subR * 1.82;
  const cellOffsets = [{ x: 0, y: 0 }];
  for (let c = 0; c < 6; c += 1) {
    const a = -Math.PI / 2 + (c / 6) * Math.PI * 2;
    cellOffsets.push({ x: Math.cos(a) * ringDist, y: Math.sin(a) * ringDist });
  }
  const litCells = hasTps ? Math.max(1, Math.min(7, Math.ceil(score * 7))) : 0;
  for (let c = 0; c < cellOffsets.length; c += 1) {
    const lit = c < litCells;
    const cellColor = visual?.overdrive && c > 0 ? palette.warn : stateColor;
    drawHexPath(context, cx + cellOffsets[c].x, cy + cellOffsets[c].y, subR, Math.PI / 6);
    context.fillStyle = lit ? hexAlpha(cellColor, 0.22 + pulse * 0.14) : hexAlpha(palette.grid, 0.16);
    context.fill();
    context.strokeStyle = lit ? cellColor : palette.grid;
    context.globalAlpha = lit ? 0.55 : 0.25;
    context.lineWidth = 0.9;
    context.stroke();
  }

  context.strokeStyle = stateColor;
  context.globalAlpha = hasTps ? 0.98 : 0.62;
  context.lineWidth = 2.2;
  drawHexPath(context, cx, cy, radius, 0);
  context.stroke();

  drawHubReadoutPlate(
    context,
    cx,
    cy,
    radius,
    compactNum(visual?.tps),
    visual?.scope === "host" ? "HOST HIVE" : "TPS HIVE",
    stateColor,
    palette,
  );
  context.restore();
}

/* ==================== 2. PIGLETS SKIN (Q版牧场猪仔 · 算力拱松露) ==================== */

/**
 * Keeps the pasture backdrop, fences, and trough harmonized with the active Cockpit theme
 * while giving the piglets themselves natural, adorable rosy/peach/blush-white piglet tones
 * (so green meadow themes render cute pink piglets on green grass rather than green pigs).
 */
export function resolvePigletPalette(themeId, palette) {
  const safeTheme = normalizeThemeId(themeId);
  if (safeTheme === "phosphor") {
    return {
      coat: "#ffb3c6",
      shade: "#e57399",
      snout: "#ffe4ec",
      earInner: "#ff7fa6",
      outline: "#3d1222",
      nostril: "#471024",
      cheek: "#ff5c8a",
      hoof: "#4a1c2e",
      truffle: "#facc15",
      eye: "#1a0912",
      eyeSpark: "#ffffff",
      fence: palette.primary,
      stageGlow: palette.primary,
    };
  }
  if (safeTheme === "amber") {
    return {
      coat: "#ffb5a7",
      shade: "#e07a68",
      snout: "#ffe5dc",
      earInner: "#f28482",
      outline: "#421712",
      nostril: "#4a1812",
      cheek: "#ff6b6b",
      hoof: "#5c261c",
      truffle: "#ffb020",
      eye: "#1c0c08",
      eyeSpark: "#fffbeb",
      fence: palette.secondary,
      stageGlow: palette.primary,
    };
  }
  if (safeTheme === "nothing") {
    return {
      coat: "#f5ecee",
      shade: "#c9aeb5",
      snout: "#ffd6e0",
      earInner: "#ff8fa3",
      outline: "#18181b",
      nostril: "#2b0d14",
      cheek: "#ff2d42",
      hoof: "#27272a",
      truffle: "#ff2d42",
      eye: "#09090b",
      eyeSpark: "#ffffff",
      fence: palette.primary,
      stageGlow: palette.accent,
    };
  }
  return {
    coat: "#ff9ebb",
    shade: "#e8648b",
    snout: "#ffe3ec",
    earInner: "#ff6b93",
    outline: "#4a1228",
    nostril: "#4a0e22",
    cheek: "#ff4d7d",
    hoof: "#4a1b33",
    truffle: palette.warn,
    eye: "#160812",
    eyeSpark: "#ffffff",
    fence: "#ff9ebb",
    stageGlow: "#ff9ebb",
  };
}

export function samplePigletPasture(width, height, elapsed, visual, palette) {
  const layout = computeOrbitalLayout(width, height, elapsed, visual, palette);
  const foragingNodes = layout.nodePositions.filter((n) => n.foraging);
  if (foragingNodes.length === 0) {
    return { layout, piglets: [], pasturePatches: [] };
  }

  const scaleFactor = Math.max(0.85, Math.min(1.45, layout.minDim / 260));
  const pigZoom = Math.min(1.32, 1.0 + (scaleFactor - 0.85) * 0.5);
  const field = buildStageField(layout, {
    hubPad: Math.round(layout.hubRadius * 0.48) + 12,
    nodePad: Math.round(15 * scaleFactor),
    pillPadX: 16,
    pillPadY: 13,
    marginX: 28,
    marginTop: 12,
    marginBottom: 14,
  });
  const meadowAnchors = buildMeadowAnchors(layout, field);
  const activity = clamp01(visual?.activity);
  const score = clamp01(visual?.score);
  const cacheRatio = clamp01((Number(visual?.cachePercent) || 0) / 100);
  const harvestWindow = Math.max(0.52, Math.min(0.82, 0.48 + cacheRatio * 0.34));

  const maxHerd = width >= 620 ? 11 : 8;
  const targetHerd = Math.max(
    3,
    Math.min(
      maxHerd,
      Math.round(2.4 + foragingNodes.length * 1.25 + Math.max(activity, score) * 4.2),
    ),
  );

  const weightedOwners = [];
  for (const node of foragingNodes) {
    const slots = Math.max(1, Math.round(1 + node.intensity * 3));
    for (let s = 0; s < slots; s += 1) weightedOwners.push(node);
  }

  const roamRxBase = Math.max(28, layout.orbitRx * 0.35);
  const roamRyBase = Math.max(20, layout.orbitRy * 0.39);
  const piglets = [];

  for (let p = 0; p < targetHerd; p += 1) {
    const owner = weightedOwners[p % weightedOwners.length] || foragingNodes[p % foragingNodes.length];
    const anchor = meadowAnchors[(p * 5 + 2) % meadowAnchors.length];
    const homeX = anchor.x * 0.78 + owner.x * 0.22;
    const homeY = anchor.y * 0.80 + owner.y * 0.20;
    const rx = roamRxBase * (0.76 + ((p * 29) % 6) * 0.08);
    const ry = roamRyBase * (0.76 + ((p * 43) % 6) * 0.08);

    const boutMs = (4600 - owner.intensity * 950) + (p % 4) * 560;
    const tau = elapsed / boutMs + p * R2_ALPHA_Y;
    const pauseStrength = 0.88;
    const s = tau - (pauseStrength / (Math.PI * 2)) * Math.sin(Math.PI * 2 * tau);
    const gaitSpeed = 1 - pauseStrength * Math.cos(Math.PI * 2 * tau);

    const w1 = 0.85 + (p % 3) * 0.19;
    const w2 = 1.72 + (p % 4) * 0.23;
    const w3 = 0.96 + ((p + 1) % 3) * 0.21;
    const w4 = 1.94 + ((p + 2) % 4) * 0.17;
    const p1 = p * GOLDEN_ANGLE;
    const p2 = p * 1.47 + 0.6;
    const p3 = p * 2.13 + 1.2;
    const p4 = p * 0.93 + 2.1;

    const evalCurve = (paramS) => {
      const rawX = homeX + rx * (0.68 * Math.sin(w1 * paramS + p1) + 0.32 * Math.cos(w2 * paramS + p2));
      const rawY = homeY + ry * (0.66 * Math.cos(w3 * paramS + p3) + 0.34 * Math.sin(w4 * paramS + p4));
      return steerOutOfField(rawX, rawY, field, p + 7);
    };

    const pos = evalCurve(s);
    const ahead = evalCurve(s + 0.16);
    let dx = ahead.x - pos.x;
    const dy = ahead.y - pos.y;
    if (Math.abs(dx) < 1.2) {
      dx = Math.cos(w1 * s + p1) >= 0 ? 1.2 : -1.2;
    }
    const heading = Math.atan2(dy, dx);

    const rooting = gaitSpeed < 0.36;
    const sprint = !rooting && gaitSpeed > 1.32 && (owner.intensity >= 0.38 || Boolean(visual?.overdrive));
    const boutFrac = ((tau % 1) + 1) % 1;
    const carrying = !rooting && boutFrac > 0.08 && boutFrac < harvestWindow && (p % 3 !== 2);

    piglets.push({
      x: pos.x,
      y: pos.y,
      heading,
      bandanaColor: pickUnitColor(owner, p),
      rooting,
      sprint,
      carrying,
      scale: (carrying ? 1.06 : 0.98) * pigZoom,
      alpha: 0.98,
      seedOffset: p * 137 + 41,
    });
  }

  relaxAgentSpacing(piglets, 34 * scaleFactor, 25 * scaleFactor, field, 5);
  piglets.sort((a, b) => a.y - b.y);

  return { layout, piglets, pasturePatches: meadowAnchors.slice(0, 8) };
}

function drawPixelPiglet(
  context,
  x,
  y,
  headingRad,
  bandanaColor,
  pigColors,
  palette,
  elapsed,
  {
    scale = 1,
    sprint = false,
    stroll = false,
    rooting = false,
    sleeping = false,
    carrying = false,
    alpha = 0.98,
  } = {},
) {
  const facingLeft = Math.cos(headingRad) < 0;
  const stridePeriod = sleeping ? 2400 : rooting ? 165 : stroll ? 250 : sprint ? 102 : 142;
  const trotPhase = elapsed / stridePeriod;
  const breath = sleeping ? Math.sin(elapsed / 950) * 0.045 : 0;
  const bounce = sleeping
    ? 0
    : rooting
      ? Math.abs(Math.sin(trotPhase)) * 0.45
      : Math.abs(Math.sin(trotPhase)) * (sprint ? 2.6 : stroll ? 0.95 : 1.75);
  const pitch = sleeping
    ? 0
    : rooting
      ? 0.22 + Math.sin(trotPhase * 2) * 0.045
      : Math.sin(trotPhase * 2) * (sprint ? 0.07 : 0.036);
  const outlineColor = pigColors.outline || pigColors.nostril || "#1a0b12";
  const earInnerColor = pigColors.earInner || pigColors.shade;

  context.save();
  context.translate(x, y);
  context.globalAlpha = alpha;

  // Soft ground shadow directly beneath the chubby belly
  context.fillStyle = "rgba(0, 0, 0, 0.42)";
  const shadowRx = Math.max(3, (8.6 - bounce * 0.45) * scale);
  context.beginPath();
  context.ellipse(0, 7.0 * scale, shadowRx, 2.3 * scale, 0, 0, Math.PI * 2);
  context.fill();

  // Playful dust puffs behind a sprinting piglet
  if (sprint && !sleeping && !rooting) {
    const dir = facingLeft ? 1 : -1;
    for (let d = 0; d < 2; d += 1) {
      const puffPhase = ((elapsed / 280) + d * 0.5) % 1;
      context.globalAlpha = alpha * (1 - puffPhase) * 0.42;
      context.fillStyle = pigColors.snout;
      const px = dir * (8.5 + puffPhase * 7.0) * scale;
      const py = (5.2 - puffPhase * 3.0 - d * 1.1) * scale;
      context.beginPath();
      context.arc(px, py, (1.8 - puffPhase * 0.8) * scale, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = alpha;
  }

  context.translate(0, -bounce * scale);
  context.scale((facingLeft ? -scale : scale) * (1 + breath * 0.5), scale * (1 - breath * 0.4));
  context.rotate(pitch);

  // 1. Curly spring pig tail on the round rump
  const wag = sleeping ? 0.1 : Math.sin(elapsed / (rooting ? 90 : sprint ? 95 : 165)) * (rooting ? 0.9 : 0.7);
  context.strokeStyle = pigColors.shade;
  context.lineWidth = 1.5;
  context.lineCap = "round";
  context.beginPath();
  context.moveTo(-8.4, -0.4);
  context.bezierCurveTo(-11.2, -1.6 + wag, -11.4, -4.4 + wag, -9.2, -3.7 + wag * 0.7);
  context.bezierCurveTo(-7.8, -3.2 + wag * 0.6, -8.5, -1.2 + wag * 0.5, -10.0, -1.8 + wag * 0.8);
  context.stroke();

  // 2. Far-side chubby trotters (behind body)
  const swing = sleeping
    ? 0
    : rooting
      ? Math.sin(trotPhase) * 0.45
      : Math.sin(trotPhase) * (sprint ? 2.1 : stroll ? 0.95 : 1.45);
  if (!sleeping) {
    const drawLeg = (lx, ly, legColor) => {
      context.fillStyle = legColor;
      context.strokeStyle = outlineColor;
      context.lineWidth = 0.85;
      context.beginPath();
      context.roundRect(lx - 1.35, ly, 2.7, 3.6, 1.1);
      context.fill();
      context.stroke();
      context.fillStyle = pigColors.hoof;
      context.beginPath();
      context.roundRect(lx - 1.25, ly + 2.1, 2.5, 1.6, 0.7);
      context.fill();
    };
    drawLeg(-3.0 - swing * 0.65, 3.1, pigColors.shade);
    drawLeg(3.6 + swing * 0.65, 3.1, pigColors.shade);

    // 3. Plump round chibi body with subtle outline & warm back highlight
    context.fillStyle = pigColors.coat;
    context.strokeStyle = outlineColor;
    context.lineWidth = 1.1;
    context.beginPath();
    context.ellipse(-1.4, 0.2, 7.6, 5.7, 0, 0, Math.PI * 2);
    context.fill();
    context.stroke();

    // Soft belly shadow & dorsal highlight for 3D squishy volume
    context.fillStyle = pigColors.shade;
    context.globalAlpha = alpha * 0.28;
    context.beginPath();
    context.ellipse(-1.4, 3.4, 5.8, 2.0, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = pigColors.snout;
    context.globalAlpha = alpha * 0.36;
    context.beginPath();
    context.ellipse(-2.2, -3.1, 4.4, 1.5, -0.08, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = alpha;

    // Near-side chubby trotters (in front of belly)
    drawLeg(-5.2 + swing * 0.75, 3.4, pigColors.coat);
    drawLeg(1.5 - swing * 0.75, 3.4, pigColors.coat);
  } else {
    // Cozy curled-up sleeping piglet body with tucked paws
    context.fillStyle = pigColors.coat;
    context.strokeStyle = outlineColor;
    context.lineWidth = 1.1;
    context.beginPath();
    context.ellipse(-1.2, 1.2, 7.8, 5.3, 0, 0, Math.PI * 2);
    context.fill();
    context.stroke();

    context.fillStyle = pigColors.snout;
    context.globalAlpha = alpha * 0.34;
    context.beginPath();
    context.ellipse(-2.0, -1.8, 4.5, 1.4, -0.06, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = alpha;

    // Tucked little hooves resting neatly on the ground
    context.fillStyle = pigColors.hoof;
    context.beginPath();
    context.ellipse(-4.6, 5.6, 1.7, 1.0, 0, 0, Math.PI * 2);
    context.ellipse(2.0, 5.6, 1.7, 1.0, 0, 0, Math.PI * 2);
    context.fill();
  }

  // 4. Cute compact neck ribbon / bowtie accent (harness identity without bisecting the body)
  if (bandanaColor) {
    const ribbonY = sleeping ? 4.0 : 3.2;
    context.fillStyle = bandanaColor;
    context.strokeStyle = outlineColor;
    context.lineWidth = 0.7;
    context.beginPath();
    context.moveTo(2.4, ribbonY);
    context.lineTo(0.2, ribbonY - 1.5);
    context.lineTo(0.2, ribbonY + 1.5);
    context.closePath();
    context.moveTo(2.4, ribbonY);
    context.lineTo(4.6, ribbonY - 1.4);
    context.lineTo(4.6, ribbonY + 1.4);
    context.closePath();
    context.fill();
    context.stroke();
    context.beginPath();
    context.arc(2.4, ribbonY, 1.0, 0, Math.PI * 2);
    context.fill();
  }

  // 5. Oversized round chibi head + floppy pig ears
  const headY = sleeping ? 0.3 : -1.1;
  const earFlop = sleeping ? 0.55 : Math.sin(trotPhase + 0.8) * 0.65;

  // Far ear (behind head)
  context.fillStyle = pigColors.shade;
  context.strokeStyle = outlineColor;
  context.lineWidth = 0.95;
  context.beginPath();
  context.moveTo(5.2, headY - 3.9);
  context.quadraticCurveTo(7.4, headY - 7.4 + earFlop * 0.4, 8.2, headY - 4.4 + earFlop * 0.5);
  context.quadraticCurveTo(7.4, headY - 3.1, 5.6, headY - 3.3);
  context.closePath();
  context.fill();
  context.stroke();

  // Plump round head
  context.fillStyle = pigColors.coat;
  context.strokeStyle = outlineColor;
  context.lineWidth = 1.1;
  context.beginPath();
  context.ellipse(4.4, headY, 5.4, 5.0, 0, 0, Math.PI * 2);
  context.fill();
  context.stroke();

  // Soft forehead sheen
  context.fillStyle = pigColors.snout;
  context.globalAlpha = alpha * 0.34;
  context.beginPath();
  context.ellipse(3.8, headY - 2.9, 2.6, 1.1, -0.15, 0, Math.PI * 2);
  context.fill();
  context.globalAlpha = alpha;

  // Near floppy ear (rounded triangular pig ear with inner-ear tint)
  context.fillStyle = pigColors.coat;
  context.strokeStyle = outlineColor;
  context.lineWidth = 1.0;
  context.beginPath();
  context.moveTo(1.2, headY - 3.0);
  context.quadraticCurveTo(0.2, headY - 7.8 + earFlop, 3.8, headY - 6.6 + earFlop * 0.7);
  context.quadraticCurveTo(5.2, headY - 5.2 + earFlop * 0.4, 3.8, headY - 2.8);
  context.closePath();
  context.fill();
  context.stroke();

  context.fillStyle = earInnerColor;
  context.globalAlpha = alpha * 0.68;
  context.beginPath();
  context.moveTo(1.8, headY - 3.5);
  context.quadraticCurveTo(1.4, headY - 6.2 + earFlop * 0.85, 3.4, headY - 5.5 + earFlop * 0.6);
  context.quadraticCurveTo(4.0, headY - 4.4, 3.1, headY - 3.3);
  context.closePath();
  context.fill();
  context.globalAlpha = alpha;

  // 6. Iconic chubby oval pig snout with two crisp vertical oval nostrils
  const snoutX = 9.0;
  const snoutY = headY + 0.75;
  context.fillStyle = pigColors.snout;
  context.strokeStyle = pigColors.shade;
  context.lineWidth = 1.05;
  context.beginPath();
  context.ellipse(snoutX, snoutY, 3.15, 2.45, 0.05, 0, Math.PI * 2);
  context.fill();
  context.stroke();

  // Snout highlight
  context.fillStyle = pigColors.eyeSpark;
  context.globalAlpha = alpha * 0.5;
  context.beginPath();
  context.ellipse(snoutX - 0.3, snoutY - 1.35, 1.3, 0.45, 0, 0, Math.PI * 2);
  context.fill();
  context.globalAlpha = alpha;

  // Two clearly spaced dark oval nostrils
  context.fillStyle = pigColors.nostril;
  context.beginPath();
  context.ellipse(snoutX - 0.85, snoutY + 0.05, 0.58, 0.98, 0, 0, Math.PI * 2);
  context.ellipse(snoutX + 0.92, snoutY + 0.05, 0.58, 0.98, 0, 0, Math.PI * 2);
  context.fill();

  // 7. Soft rosy cheek blush
  context.fillStyle = pigColors.cheek;
  context.globalAlpha = alpha * 0.56;
  context.beginPath();
  context.ellipse(5.3, headY + 2.1, 1.55, 0.95, 0, 0, Math.PI * 2);
  context.fill();
  context.globalAlpha = alpha;

  // 8. Expressive kawaii eyes
  const eyeX = 5.7;
  const eyeY = headY - 0.85;
  if (sleeping) {
    // Peaceful curved closed eye (u)
    context.strokeStyle = pigColors.eye;
    context.lineWidth = 1.25;
    context.lineCap = "round";
    context.beginPath();
    context.arc(eyeX, eyeY - 0.2, 1.3, Math.PI * 0.14, Math.PI * 0.86);
    context.stroke();
  } else if (rooting || (carrying && sprint)) {
    // Joyful upward smiling arc (^) — sweet when snuffling truffles or happily sprinting
    context.strokeStyle = pigColors.eye;
    context.lineWidth = 1.3;
    context.lineCap = "round";
    context.beginPath();
    context.arc(eyeX, eyeY + 0.45, 1.35, Math.PI * 1.12, Math.PI * 1.88);
    context.stroke();
  } else {
    // Big sparkling glossy eye
    context.fillStyle = pigColors.eye;
    context.beginPath();
    context.arc(eyeX, eyeY, 1.42, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = pigColors.eyeSpark;
    context.beginPath();
    context.arc(eyeX + 0.48, eyeY - 0.5, 0.56, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(eyeX - 0.45, eyeY + 0.5, 0.26, 0, Math.PI * 2);
    context.fill();
  }

  // 9. Cute truffle / rooting animation positioned cleanly without obscuring the snout
  if (rooting && !sleeping) {
    const dig = (elapsed / 220) % 1;
    context.fillStyle = pigColors.truffle;
    context.globalAlpha = alpha * (1 - dig) * 0.85;
    context.beginPath();
    context.arc(11.4 + dig * 2.8, 2.8 - dig * 3.0, 1.25, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = palette.primary;
    context.globalAlpha = alpha * 0.65;
    context.beginPath();
    context.arc(10.6, 4.2, 1.0, 0, Math.PI * 2);
    context.fill();
  } else if (carrying && !sleeping) {
    // Glowing golden truffle carried neatly below the chin + tiny sparkle
    const glowColor = bandanaColor || pigColors.truffle;
    const tx = 10.6;
    const ty = headY + 3.6;
    context.fillStyle = glowColor;
    context.globalAlpha = alpha * 0.28;
    context.beginPath();
    context.arc(tx, ty, 3.2, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = alpha;
    context.fillStyle = pigColors.truffle;
    context.strokeStyle = outlineColor;
    context.lineWidth = 0.75;
    context.beginPath();
    context.arc(tx, ty, 1.85, 0, Math.PI * 2);
    context.fill();
    context.stroke();
    context.fillStyle = pigColors.eyeSpark;
    context.beginPath();
    context.arc(tx - 0.5, ty - 0.55, 0.55, 0, Math.PI * 2);
    context.fill();
  }

  context.restore();
}

function paintPigletsSkin(context, width, height, elapsed, visual, palette, hitTargets = null) {
  const themeId = resolveStageTheme(visual, palette);
  const activity = clamp01(visual?.activity);
  const stateColor = stateToneColor(visual?.stateId, palette);
  const pigColors = resolvePigletPalette(themeId, palette);
  const { layout, piglets, pasturePatches } = samplePigletPasture(width, height, elapsed, visual, palette);
  const { cx, cy, minDim, hubRadius, nodeR, nodePositions } = layout;
  const pixel = Math.max(2, Math.round(minDim / 92));

  drawThemeBackdrop(context, width, height, elapsed, themeId, pigColors.stageGlow || pigColors.coat, 0.09 + activity * 0.18, palette, {
    gridStep: Math.max(20, pixel * 8),
  });

  context.save();
  for (let g = 0; g < 22; g += 1) {
    const gx = Math.round(((((g + 1) * R2_ALPHA_X + 0.11) % 1) * 0.86 + 0.07) * width);
    const gy = Math.round(((((g + 1) * R2_ALPHA_Y + 0.23) % 1) * 0.72 + 0.14) * height);
    if (isNearStageFixture(gx, gy, layout, 15)) continue;
    context.fillStyle = palette.primary;
    context.globalAlpha = themeId === "nothing" ? 0.26 : 0.2;
    context.fillRect(gx, gy, 2, 3);
    context.fillRect(gx + 3, gy + 1, 2, 2);
    if (g % 4 === 0) {
      context.fillStyle = pigColors.truffle;
      context.globalAlpha = piglets.length > 0 ? 0.28 : 0.12;
      context.fillRect(gx + 6, gy + 2, 1.8, 1.8);
    }
  }
  for (let i = 0; i < pasturePatches.length; i += 1) {
    const patch = pasturePatches[i];
    context.fillStyle = palette.primary;
    context.globalAlpha = 0.16;
    context.fillRect(Math.round(patch.x - 4), Math.round(patch.y + 3), 2, 2);
    context.fillRect(Math.round(patch.x - 1), Math.round(patch.y + 2), 2, 3);
    context.fillRect(Math.round(patch.x + 2), Math.round(patch.y + 3), 2, 2);
  }
  context.restore();

  populateNodeHitTargets(hitTargets, visual?.scope, nodePositions, cx, cy, nodeR, hubRadius);

  if (visual?.arrivalAgeMs >= 0 && visual.arrivalAgeMs < 1100) {
    const p = visual.arrivalAgeMs / 1100;
    context.save();
    context.strokeStyle = pigColors.fence || pigColors.coat;
    context.globalAlpha = (1 - p) * 0.48;
    context.lineWidth = 1.8;
    context.beginPath();
    context.arc(cx, cy, hubRadius * (1 + p * 1.42), 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  for (const node of nodePositions) {
    drawPigletPaddock(context, node, nodeR, elapsed, pigColors, palette);
  }

  drawCentralTrough(context, cx, cy, hubRadius, elapsed, visual, pigColors, stateColor, palette);

  for (const pig of piglets) {
    drawPixelPiglet(
      context,
      pig.x,
      pig.y,
      pig.heading,
      pig.bandanaColor,
      pigColors,
      palette,
      elapsed + pig.seedOffset,
      {
        scale: pig.scale,
        sprint: pig.sprint,
        rooting: pig.rooting,
        carrying: pig.carrying,
        alpha: pig.alpha,
      },
    );
  }
}

function drawPigletPaddock(context, node, radius, elapsed, pigColors, palette) {
  context.save();
  const isWaiting = node.petState === "waiting";
  const isFault = node.petState === "failed";
  const fenceTone = pigColors.fence || pigColors.coat;
  const borderColor = isWaiting
    ? palette.warn
    : isFault
      ? palette.danger
      : node.foraging
        ? fenceTone
        : node.hovering
          ? palette.secondary
          : palette.muted;

  if (node.foraging || isWaiting) {
    drawRadialGlow(
      context,
      node.x,
      node.y,
      radius * 2.05,
      isWaiting ? palette.warn : fenceTone,
      isWaiting ? 0.26 : 0.12 + node.intensity * 0.16,
    );
  }

  const strollCount = node.hovering ? Math.max(1, Math.min(6, node.sessions)) : 0;

  context.fillStyle = palette.bg;
  context.globalAlpha = node.active || isWaiting ? 0.96 : 0.55;
  context.beginPath();
  context.arc(node.x, node.y, radius, 0, Math.PI * 2);
  context.fill();

  const gateDir = Math.atan2(-Math.sin(node.angle), -Math.cos(node.angle));
  const gateHalfGap = 0.38;

  context.strokeStyle = borderColor;
  context.lineWidth = node.foraging || isWaiting ? 2.0 : 1.2;
  if (node.foraging) {
    context.beginPath();
    context.arc(node.x, node.y, radius, gateDir + gateHalfGap, gateDir + Math.PI * 2 - gateHalfGap);
    context.stroke();
  } else {
    context.beginPath();
    context.arc(node.x, node.y, radius, 0, Math.PI * 2);
    context.stroke();
  }

  const postCount = 8;
  context.fillStyle = borderColor;
  context.globalAlpha = node.active || isWaiting ? 0.85 : 0.36;
  for (let p = 0; p < postCount; p += 1) {
    const a = (p / postCount) * Math.PI * 2;
    if (node.foraging) {
      const delta = Math.abs(Math.atan2(Math.sin(a - gateDir), Math.cos(a - gateDir)));
      if (delta < gateHalfGap + 0.08) continue;
    }
    const px = node.x + Math.cos(a) * radius;
    const py = node.y + Math.sin(a) * radius;
    context.fillRect(Math.round(px - 1.5), Math.round(py - 1.5), 3, 3);
  }
  if (node.foraging) {
    for (const side of [-1, 1]) {
      const ga = gateDir + side * gateHalfGap;
      const gx = node.x + Math.cos(ga) * radius;
      const gy = node.y + Math.sin(ga) * radius;
      context.fillRect(Math.round(gx - 1.5), Math.round(gy - 1.5), 3, 3);
    }
  }

  if (isWaiting) {
    drawCornerLockBrackets(context, node.x, node.y, radius + 5.5, 5, elapsed, palette.warn);
  }

  drawNodeBadgeAndLabel(context, node, radius, strollCount > 0 ? 14 : 3.5, palette);

  if (strollCount > 0) {
    const orbitR = radius + 9.5;
    context.strokeStyle = palette.secondary;
    context.globalAlpha = 0.22;
    context.lineWidth = 1;
    context.setLineDash([2, 4]);
    context.beginPath();
    context.arc(node.x, node.y, orbitR, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);

    for (let s = 0; s < strollCount; s += 1) {
      const a = elapsed * 0.00038 + (s / strollCount) * Math.PI * 2 + node.angle;
      const px = node.x + Math.cos(a) * orbitR;
      const py = node.y + Math.sin(a) * orbitR;
      drawPixelPiglet(
        context,
        px,
        py,
        a + Math.PI * 0.5,
        pickUnitColor(node, s),
        pigColors,
        palette,
        elapsed + s * 110,
        { scale: 0.84, stroll: true, alpha: 0.94 },
      );
    }
  } else if (!node.foraging && !isFault) {
    drawPixelPiglet(
      context,
      node.x,
      node.y - radius - 8.5,
      0,
      isWaiting ? palette.warn : palette.muted,
      pigColors,
      palette,
      elapsed,
      { scale: 0.88, sleeping: !isWaiting, stroll: isWaiting, alpha: isWaiting ? 0.96 : 0.86 },
    );
    if (!isWaiting) {
      const zPhase = loadParticlePhase(elapsed, 3400, (node.angle + Math.PI) / (Math.PI * 2));
      drawDotGlyph(
        context,
        "Z",
        node.x + 10 + zPhase * 7,
        node.y - radius - 16 - zPhase * 9,
        1.25,
        palette.secondary,
        Math.sin(zPhase * Math.PI) * 0.72,
      );
    }
  }
  context.restore();
}

function drawCentralTrough(context, cx, cy, radius, elapsed, visual, pigColors, stateColor, palette) {
  const activity = clamp01(visual?.activity);
  const score = clamp01(visual?.score);
  const cacheRatio = clamp01((Number(visual?.cachePercent) || 0) / 100);
  const hasTps = (Number(visual?.tps) || 0) > 0;
  const pulse = 0.5 + 0.5 * Math.sin(elapsed / Math.max(220, 760 - activity * 440));
  const rot = elapsed * (hasTps ? 0.00018 + activity * 0.00055 : 0.00005);

  const fenceTone = pigColors.fence || pigColors.coat;
  context.save();
  context.strokeStyle = fenceTone;
  context.globalAlpha = hasTps ? 0.34 + activity * 0.32 : 0.15;
  context.lineWidth = 1.5;
  context.setLineDash([5, 5]);
  context.beginPath();
  context.arc(cx, cy, radius * 1.24, rot, rot + Math.PI * 2);
  context.stroke();
  context.setLineDash([]);

  if (visual?.overdrive) {
    context.strokeStyle = palette.warn;
    context.globalAlpha = 0.45 + pulse * 0.45;
    context.lineWidth = 1.9;
    context.beginPath();
    context.arc(cx, cy, radius * 1.38, -rot * 2, -rot * 2 + Math.PI * 1.5);
    context.stroke();
  }

  context.fillStyle = palette.bg;
  context.globalAlpha = 0.96;
  drawPolygonPath(context, cx, cy, radius * 1.04, 8, Math.PI / 8);
  context.fill();

  // Granary truffle nuggets reflect Cache Hit % (or overall load score)
  const nuggetSlots = 8;
  const reserveRatio = cacheRatio > 0 ? cacheRatio * 0.65 + score * 0.35 : score;
  const litNuggets = hasTps ? Math.max(1, Math.min(nuggetSlots, Math.ceil(reserveRatio * nuggetSlots))) : 0;
  for (let n = 0; n < nuggetSlots; n += 1) {
    const a = -Math.PI / 2 + (n / nuggetSlots) * Math.PI * 2;
    const nx = cx + Math.cos(a) * radius * 0.72;
    const ny = cy + Math.sin(a) * radius * 0.72;
    const lit = n < litNuggets;
    context.fillStyle = lit ? (visual?.overdrive ? palette.warn : pigColors.truffle) : palette.grid;
    context.globalAlpha = lit ? 0.68 + pulse * 0.28 : 0.25;
    context.beginPath();
    context.arc(nx, ny, radius * 0.12, 0, Math.PI * 2);
    context.fill();
  }

  context.strokeStyle = hasTps ? fenceTone : stateColor;
  context.globalAlpha = hasTps ? 0.96 : 0.62;
  context.lineWidth = 2.2;
  drawPolygonPath(context, cx, cy, radius * 1.04, 8, Math.PI / 8);
  context.stroke();

  drawHubReadoutPlate(
    context,
    cx,
    cy,
    radius,
    compactNum(visual?.tps),
    visual?.scope === "host" ? "HOST PEN" : "PIG PEN",
    hasTps ? fenceTone : stateColor,
    palette,
  );
  context.restore();
}

/* ==================== 3. FLEET SKIN (旗舰护航编队 · 航母打击群/星舰纵队巡航) ==================== */

/**
 * Echelon formation offsets `(alongFwd, acrossPortStarboard)` in normalized `[-1, 1]` fleet coordinates
 * so 1..6 escort destroyers form an unmistakable Carrier Strike Group / Starfleet V-echelon around
 * the Flagship Carrier, all aligned on `FLEET_HEADING_RAD`.
 */
function armadaFormationSlots(count) {
  if (count <= 1) return [{ fwd: 0.78, side: -0.35 }];
  if (count === 2) return [{ fwd: 0.58, side: -0.74 }, { fwd: 0.52, side: 0.74 }];
  if (count === 3) {
    return [
      { fwd: 0.72, side: -0.68 },
      { fwd: 0.64, side: 0.72 },
      { fwd: -0.74, side: -0.58 },
    ];
  }
  if (count === 4) {
    return [
      { fwd: 0.74, side: -0.66 }, // Vanguard Port Destroyer
      { fwd: 0.68, side: 0.72 },  // Vanguard Starboard Destroyer
      { fwd: -0.72, side: -0.72 }, // Rearguard Port Cruiser
      { fwd: -0.66, side: 0.68 },  // Rearguard Starboard Cruiser
    ];
  }
  if (count === 5) {
    return [
      { fwd: 0.86, side: -0.18 }, // Point Vanguard Picket
      { fwd: 0.36, side: -0.82 }, // Port Wing Lead
      { fwd: 0.32, side: 0.82 },  // Starboard Wing Lead
      { fwd: -0.72, side: -0.68 }, // Port Rearguard
      { fwd: -0.68, side: 0.68 },  // Starboard Rearguard
    ];
  }
  return [
    { fwd: 0.84, side: -0.44 },
    { fwd: 0.78, side: 0.52 },
    { fwd: 0.06, side: -0.88 },
    { fwd: 0.02, side: 0.88 },
    { fwd: -0.76, side: -0.58 },
    { fwd: -0.74, side: 0.58 },
  ];
}

/**
 * Pure deterministic Armada formation & sortie squadron sampler:
 * Positions the Command Carrier Flagship and 1..6 Escort Destroyers on a unified forward
 * cruise heading (`FLEET_HEADING_RAD`), computes wake lengths from TPS, and samples wide
 * Carrier Air Wing strike/recon sorties without overlapping ships or nameplates.
 */
export function sampleFleetArmada(width, height, elapsed, visual, palette) {
  const topSafe = Math.max(36, height * 0.112);
  const bottomSafe = Math.max(30, height * 0.098);
  const safeH = Math.max(120, height - topSafe - bottomSafe);
  const nodes = resolveHiveTargets(visual, palette);
  const minDim = Math.min(width, safeH);
  const hubRadius = Math.max(26, Math.min(35, minDim * 0.135));
  const nodeR = Math.max(17, Math.min(22, minDim * 0.086));
  const heading = FLEET_HEADING_RAD;
  const fwdX = Math.cos(heading);
  const fwdY = Math.sin(heading);
  const sideX = -fwdY;
  const sideY = fwdX;

  const activity = clamp01(visual?.activity);
  const hasTps = (Number(visual?.tps) || 0) > 0;
  const flagHeave = Math.sin(elapsed / 1600) * (hasTps ? 1.4 : 0.5);
  const cx = width * 0.49 + sideX * flagHeave;
  const cy = topSafe + safeH * 0.46 + sideY * flagHeave;

  const spanX = Math.min(width * 0.39, Math.max(hubRadius + nodeR + 36, width * 0.5 - nodeR - 22));
  const spanY = Math.min(
    cy - topSafe - nodeR - 8,
    height - bottomSafe - cy - nodeR - 22,
    Math.max(hubRadius + nodeR + 26, safeH * 0.37),
  );

  const slots = armadaFormationSlots(nodes.length);
  const nodePositions = nodes.map((node, index) => {
    const slot = slots[index] || { fwd: Math.cos(index), side: Math.sin(index) };
    // Map echelon (fwd, side) into stage coordinates while respecting 16:9 safe bounds
    const rawDx = fwdX * slot.fwd * spanX * 0.92 + sideX * slot.side * spanX * 0.46;
    const rawDy = fwdY * slot.fwd * spanY * 0.52 + sideY * slot.side * spanY * 0.94;
    const stationHeave = Math.sin(elapsed / 1320 + index * 1.25) * (node.active ? 1.5 : 0.4);
    const nx = Math.max(nodeR + 20, Math.min(width - nodeR - 20, cx + rawDx));
    const ny = Math.max(topSafe + nodeR + 6, Math.min(height - bottomSafe - nodeR - 22, cy + rawDy + stationHeave));
    const wakeLen = node.foraging ? 12 + node.intensity * 24 : node.hovering ? 7 : 3;
    return {
      ...node,
      x: nx,
      y: ny,
      heading,
      wakeLen,
      angle: Math.atan2(ny - cy, nx - cx),
      pillBox: attachNodePillBox(node, nodeR, nx, ny),
    };
  });

  const layout = {
    cx,
    cy,
    stageWidth: width,
    minDim,
    topSafe,
    bottomSafe,
    safeH,
    hubRadius,
    nodeR,
    heading,
    fwdX,
    fwdY,
    sideX,
    sideY,
    flagshipWakeLen: hasTps ? 20 + activity * (visual?.overdrive ? 42 : 30) : 8,
    nodePositions,
  };

  const field = buildStageField(layout, {
    hubPad: Math.round(hubRadius * 0.42) + 8,
    nodePad: 11,
    pillPadX: 13,
    pillPadY: 10,
    marginX: 16,
    marginTop: 5,
    marginBottom: 7,
  });

  const sortieCraft = [];
  const foragingNodes = nodePositions.filter((n) => n.foraging);

  // 1. Carrier Air Wing Strike/Supply Sorties between Command Carrier flight deck and Escort Destroyers
  for (let i = 0; i < foragingNodes.length; i += 1) {
    const target = foragingNodes[i];
    const dx = target.x - cx;
    const dy = target.y - cy;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = -dy / dist;
    const ny = dx / dist;
    const sx = cx + fwdX * (hubRadius * 0.85);
    const sy = cy + fwdY * (hubRadius * 0.85);
    const ex = target.x - (dx / dist) * (nodeR + 9);
    const ey = target.y - (dy / dist) * (nodeR + 9);

    const craftCount = Math.max(2, Math.min(4, Math.round(1.6 + target.intensity * 2.2)));
    const cycleMs = 2850 - target.intensity * 820;

    for (let c = 0; c < craftCount; c += 1) {
      const inbound = c % 2 === 1;
      const side = inbound ? -1 : 1;
      const laneIdx = Math.floor(c / 2);
      const bow = Math.max(28, dist * (0.34 + laneIdx * 0.18)) * side;
      const seed = i * 0.29 + c * R2_ALPHA_X;
      const evalSortie = (timeMs) => {
        const phase = loadParticlePhase(timeMs, cycleMs * (1 + (c % 2) * 0.15), seed);
        const t = inbound ? 1 - phase : phase;
        const pt = quadBezierPoint(sx, sy, (sx + ex) * 0.5 + nx * bow, (sy + ey) * 0.5 + ny * bow, ex, ey, t);
        const steered = steerOutOfField(pt.x, pt.y, field, i * 9 + c);
        return { x: steered.x, y: steered.y, phase };
      };
      const nowPt = evalSortie(elapsed);
      const aheadPt = evalSortie(elapsed + 50);
      sortieCraft.push({
        x: nowPt.x,
        y: nowPt.y,
        heading: Math.atan2(aheadPt.y - nowPt.y, aheadPt.x - nowPt.x),
        color: pickUnitColor(target, c),
        afterburner: inbound || Boolean(visual?.overdrive),
        scale: inbound ? 1.0 : 0.88,
        alpha: Math.min(0.96, 0.38 + Math.sin(Math.PI * nowPt.phase) * 1.1),
        role: "strike",
      });
    }
  }

  // 2. Vanguard Combat-Air-Patrol (CAP) Reconnaissance Wing sweeping ahead of the Armada
  if (foragingNodes.length > 0) {
    const sweepCount = Math.min(4, Math.max(2, Math.round(1.5 + activity * 2.5)));
    for (let s = 0; s < sweepCount; s += 1) {
      const owner = foragingNodes[s % foragingNodes.length];
      const period = 5600 - activity * 1400 + s * 410;
      const evalRecon = (timeMs) => {
        const theta = ((timeMs / period) + s * 0.33) * Math.PI * 2;
        const leadDist = spanX * (0.58 + 0.24 * Math.sin(theta));
        const lateral = spanY * 0.78 * Math.cos(theta + s * 0.8);
        return steerOutOfField(
          cx + fwdX * leadDist + sideX * lateral,
          cy + fwdY * leadDist + sideY * lateral,
          field,
          80 + s,
        );
      };
      const p0 = evalRecon(elapsed);
      const p1 = evalRecon(elapsed + 55);
      sortieCraft.push({
        x: p0.x,
        y: p0.y,
        heading: Math.atan2(p1.y - p0.y, p1.x - p0.x),
        color: pickUnitColor(owner, s + 1),
        afterburner: Boolean(visual?.overdrive),
        scale: 0.88,
        alpha: 0.88,
        role: "cap",
      });
    }
  }

  relaxAgentSpacing(sortieCraft, 18, 16, field, 4);

  return { layout, escorts: layout.nodePositions, sortieCraft };
}

function paintFleetSkin(context, width, height, elapsed, visual, palette, hitTargets = null) {
  const themeId = resolveStageTheme(visual, palette);
  const activity = clamp01(visual?.activity);
  const stateColor = stateToneColor(visual?.stateId, palette, themeId);
  const hasTps = (Number(visual?.tps) || 0) > 0;
  const { layout, sortieCraft } = sampleFleetArmada(width, height, elapsed, visual, palette);
  const { cx, cy, hubRadius, nodeR, heading, fwdX, fwdY, sideX, sideY, nodePositions } = layout;

  drawThemeBackdrop(context, width, height, elapsed, themeId, stateColor, 0.1 + activity * 0.2, palette, {
    gridStep: 24,
  });

  // Scrolling naval/starfleet course lanes + astern velocity markers (conveys forward Armada cruise!)
  context.save();
  const cruiseSpeed = hasTps ? 26 + activity * (visual?.overdrive ? 68 : 46) : 5;
  const travelOffset = (elapsed * 0.001 * cruiseSpeed) % 44;

  // Parallel formation course lanes along FLEET_HEADING_RAD
  context.strokeStyle = palette.grid;
  context.globalAlpha = 0.34;
  context.lineWidth = 1;
  context.setLineDash([6, 10]);
  for (const laneOffset of [-1.05, -0.52, 0, 0.52, 1.05]) {
    const ox = cx + sideX * (laneOffset * layout.safeH * 0.42);
    const oy = cy + sideY * (laneOffset * layout.safeH * 0.42);
    context.beginPath();
    context.moveTo(ox - fwdX * (width * 0.65 + travelOffset), oy - fwdY * (width * 0.65 + travelOffset));
    context.lineTo(ox + fwdX * width * 0.65, oy + fwdY * width * 0.65);
    context.stroke();
  }
  context.setLineDash([]);

  // Astern-drifting sea/star markers along course vector
  const streakLen = hasTps ? 3 + activity * (visual?.overdrive ? 12 : 7) : 2;
  for (let s = 0; s < 26; s += 1) {
    const depth = 0.45 + (s % 4) * 0.2;
    const prog = ((((s + 1) * R2_ALPHA_X) - (elapsed * 0.000045 * cruiseSpeed * depth)) % 1 + 1) % 1;
    const lateral = (((s + 1) * R2_ALPHA_Y + 0.13) % 1) - 0.5;
    const px = cx + fwdX * ((prog - 0.5) * width * 1.06) + sideX * (lateral * height * 0.92);
    const py = cy + fwdY * ((prog - 0.5) * width * 1.06) + sideY * (lateral * height * 0.92);
    if (py < layout.topSafe - 4 || py > height - layout.bottomSafe + 4) continue;
    context.strokeStyle = s % 5 === 0 ? palette.secondary : palette.text;
    context.globalAlpha = (hasTps ? 0.24 + depth * 0.28 : 0.18);
    context.lineWidth = s % 3 === 0 ? 1.6 : 1.1;
    context.beginPath();
    context.moveTo(px, py);
    context.lineTo(px - fwdX * streakLen * depth, py - fwdY * streakLen * depth);
    context.stroke();
  }

  // Tactical Aegis range ring + RPM-driven radar sweep centered on Flagship
  const ringRx = Math.min(width * 0.37, layout.safeH * 0.58);
  const ringRy = layout.safeH * 0.41;
  context.strokeStyle = palette.grid;
  context.globalAlpha = 0.32;
  context.lineWidth = 1;
  context.beginPath();
  context.ellipse(cx, cy, ringRx, ringRy, heading, 0, Math.PI * 2);
  context.stroke();

  const radarAngle = (elapsed * (hasTps ? 0.001 + activity * 0.0016 : 0.00024)) % (Math.PI * 2);
  const rx = cx + Math.cos(radarAngle) * ringRx;
  const ry = cy + Math.sin(radarAngle) * ringRy;
  const sweepGrad = context.createLinearGradient(cx, cy, rx, ry);
  sweepGrad.addColorStop(0, hexAlpha(stateColor, 0.02));
  sweepGrad.addColorStop(1, hexAlpha(stateColor, hasTps ? 0.34 : 0.14));
  context.strokeStyle = sweepGrad;
  context.lineWidth = 1.6;
  context.beginPath();
  context.moveTo(cx, cy);
  context.lineTo(rx, ry);
  context.stroke();
  context.restore();

  populateNodeHitTargets(hitTargets, visual?.scope, nodePositions, cx, cy, nodeR, hubRadius);

  // Subtle formation wing datalink lines from Flagship to Escorts
  context.save();
  context.lineWidth = 1;
  context.setLineDash([2, 6]);
  for (const node of nodePositions) {
    const dx = node.x - cx;
    const dy = node.y - cy;
    const dist = Math.hypot(dx, dy) || 1;
    context.strokeStyle = node.foraging ? node.color : node.hovering ? palette.secondary : palette.muted;
    context.globalAlpha = node.foraging ? 0.18 : node.hovering ? 0.14 : 0.08;
    context.beginPath();
    context.moveTo(cx + (dx / dist) * (hubRadius + 8), cy + (dy / dist) * (hubRadius + 8));
    context.lineTo(node.x - (dx / dist) * (nodeR + 8), node.y - (dy / dist) * (nodeR + 8));
    context.stroke();
  }
  context.setLineDash([]);
  context.restore();

  if (visual?.arrivalAgeMs >= 0 && visual.arrivalAgeMs < 1000) {
    const p = visual.arrivalAgeMs / 1000;
    context.save();
    context.strokeStyle = stateColor;
    context.globalAlpha = (1 - p) * 0.55;
    context.lineWidth = 1.8;
    context.beginPath();
    context.arc(cx, cy, hubRadius * (1.05 + p * 1.4), 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  for (const node of nodePositions) {
    drawEscortWarship(context, node, nodeR, elapsed, palette);
  }
  drawCarrierFlagship(context, cx, cy, hubRadius, heading, layout.flagshipWakeLen, elapsed, visual, stateColor, palette);

  for (const craft of sortieCraft) {
    drawDeltaCraft(context, craft.x, craft.y, craft.heading, craft.color, palette.text, {
      scale: craft.scale,
      afterburner: craft.afterburner,
      alpha: craft.alpha,
    });
  }
}

function drawDeltaCraft(context, x, y, angleRad, hullColor, canopyColor, { scale = 1, afterburner = false, alpha = 0.96 } = {}) {
  context.save();
  context.translate(x, y);
  context.rotate(angleRad);
  context.scale(scale, scale);

  if (afterburner) {
    context.globalAlpha = alpha * 0.78;
    context.fillStyle = canopyColor;
    context.beginPath();
    context.moveTo(-3.6, -1.2);
    context.lineTo(-8.2, 0);
    context.lineTo(-3.6, 1.2);
    context.closePath();
    context.fill();
  }

  context.globalAlpha = alpha;
  context.fillStyle = hullColor;
  context.beginPath();
  context.moveTo(5.4, 0);
  context.lineTo(-3.8, -3.8);
  context.lineTo(-2.0, 0);
  context.lineTo(-3.8, 3.8);
  context.closePath();
  context.fill();

  context.fillStyle = canopyColor;
  context.fillRect(0.3, -0.8, 2.4, 1.6);
  context.restore();
}

/**
 * Draws an Escort Destroyer / Cruiser hull cruising on `node.heading` with V-shaped bow/stern wakes
 * (`wakeLen` proportional to TPS) and `×N` orbiting CAP fighters when in standby (`tps === 0 && sessions > 0`).
 */
function drawEscortWarship(context, node, radius, elapsed, palette) {
  context.save();
  const isWaiting = node.petState === "waiting";
  const isFault = node.petState === "failed";
  const hullColor = isWaiting
    ? palette.warn
    : isFault
      ? palette.danger
      : node.active
        ? node.color
        : palette.muted;

  if (node.foraging || isWaiting) {
    drawRadialGlow(
      context,
      node.x,
      node.y,
      radius * 2.1,
      hullColor,
      isWaiting ? 0.28 : 0.13 + node.intensity * 0.18,
    );
  }

  // Orbiting CAP escort fighters strictly indicate standby sessions (`tps === 0 && sessions > 0`)
  const capCount = node.hovering ? Math.max(1, Math.min(6, node.sessions)) : 0;
  if (capCount > 0) {
    const capOrbitR = radius + 8.5;
    context.strokeStyle = palette.secondary;
    context.globalAlpha = 0.24;
    context.lineWidth = 1;
    context.setLineDash([2, 4]);
    context.beginPath();
    context.arc(node.x, node.y, capOrbitR, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);

    for (let s = 0; s < capCount; s += 1) {
      const a = elapsed * 0.00055 + (s / capCount) * Math.PI * 2 + node.angle;
      const sx = node.x + Math.cos(a) * capOrbitR;
      const sy = node.y + Math.sin(a) * capOrbitR;
      drawDeltaCraft(context, sx, sy, a + Math.PI * 0.5, pickUnitColor(node, s), palette.text, {
        scale: 0.74,
        afterburner: false,
        alpha: 0.92,
      });
    }
  }

  // Sleek Naval/Starship Escort Destroyer Hull + Twin Stern Wakes + Bow Wave
  context.save();
  context.translate(node.x, node.y);
  context.rotate(node.heading);

  const shipLen = radius * 1.68;
  const shipBeam = radius * 0.52;

  if (node.active && !isFault) {
    const shimmer = 0.78 + 0.22 * Math.sin(elapsed / 170 + node.x);
    const wLen = Math.max(14, node.wakeLen * 1.35 * shimmer);
    // Extended V-shaped Kelvin stern wake + centerline slipstream
    context.strokeStyle = hullColor;
    context.globalAlpha = node.foraging ? 0.48 + node.intensity * 0.3 : 0.22;
    context.lineWidth = node.foraging ? 1.5 : 1.0;
    context.beginPath();
    context.moveTo(-shipLen * 0.72, -shipBeam * 0.42);
    context.lineTo(-shipLen * 0.72 - wLen, -shipBeam * 1.15);
    context.moveTo(-shipLen * 0.72, shipBeam * 0.42);
    context.lineTo(-shipLen * 0.72 - wLen, shipBeam * 1.15);
    context.stroke();

    // Bow wave chevron
    context.strokeStyle = palette.secondary;
    context.globalAlpha = node.foraging ? 0.42 : 0.16;
    context.lineWidth = 1.1;
    context.beginPath();
    context.moveTo(shipLen * 0.62, -shipBeam * 0.95);
    context.lineTo(shipLen * 1.04, 0);
    context.lineTo(shipLen * 0.62, shipBeam * 0.95);
    context.stroke();

    if (node.foraging) {
      for (const side of [-1, 1]) {
        const ty = side * shipBeam * 0.34;
        context.fillStyle = palette.text;
        context.globalAlpha = 0.62 + node.intensity * 0.32;
        context.beginPath();
        context.moveTo(-shipLen * 0.72, ty - 2.0);
        context.lineTo(-shipLen * 0.72 - wLen * 0.48, ty);
        context.lineTo(-shipLen * 0.72, ty + 2.0);
        context.closePath();
        context.fill();
      }
    }
  }

  // Elongated warship hull silhouette (unmistakable naval destroyer / starcruiser profile)
  context.fillStyle = palette.bg;
  context.globalAlpha = node.active || isWaiting ? 0.96 : 0.6;
  context.beginPath();
  context.moveTo(shipLen * 0.96, 0);                 // Razor bow prow
  context.lineTo(shipLen * 0.26, -shipBeam * 0.72);  // Port forward flare
  context.lineTo(-shipLen * 0.48, -shipBeam * 0.88); // Port midship wing/sponson
  context.lineTo(-shipLen * 0.74, -shipBeam * 0.56); // Port stern quarter
  context.lineTo(-shipLen * 0.64, 0);                // Notched twin-engine transom
  context.lineTo(-shipLen * 0.74, shipBeam * 0.56);  // Starboard stern quarter
  context.lineTo(-shipLen * 0.48, shipBeam * 0.88);  // Starboard midship sponson
  context.lineTo(shipLen * 0.26, shipBeam * 0.72);   // Starboard forward flare
  context.closePath();
  context.fill();

  context.strokeStyle = hullColor;
  context.globalAlpha = node.active || isWaiting ? 0.96 : 0.5;
  context.lineWidth = node.foraging || isWaiting ? 1.85 : 1.2;
  context.stroke();

  // Forward VLS deck spine + command bridge superstructure
  context.strokeStyle = palette.secondary;
  context.globalAlpha = node.foraging ? 0.78 : 0.32;
  context.lineWidth = 1.2;
  context.beginPath();
  context.moveTo(shipLen * 0.14, 0);
  context.lineTo(shipLen * 0.82, 0);
  context.stroke();

  context.fillStyle = hullColor;
  context.globalAlpha = node.active || isWaiting ? 0.45 : 0.22;
  context.fillRect(-shipLen * 0.34, -shipBeam * 0.36, shipLen * 0.42, shipBeam * 0.72);
  context.restore();

  if (isWaiting) {
    drawCornerLockBrackets(context, node.x, node.y, radius + 6, 5.5, elapsed, palette.warn);
  }

  // Render TPS / ×N readout slightly offset below bow centerline or crisp over bridge
  drawNodeBadgeAndLabel(context, node, radius, capCount > 0 ? 7.5 : 4.5, palette);
  context.restore();
}

/**
 * Draws the Command Carrier / Star-Dreadnought Flagship (`FLEET HQ` / `HOST HQ`) oriented on `heading`
 * with angled flight deck, dual catapult stripes, starboard command island, twin stern thrusters, and `CACHE` Aegis shield.
 */
function drawCarrierFlagship(context, cx, cy, radius, heading, wakeLen, elapsed, visual, stateColor, palette) {
  const themeId = resolveStageTheme(visual, palette);
  const hotColor = themeId === "nothing" ? palette.accent : palette.warn;
  const activity = clamp01(visual?.activity);
  const score = clamp01(visual?.score);
  const cacheRatio = clamp01((Number(visual?.cachePercent) || 0) / 100);
  const hasTps = (Number(visual?.tps) || 0) > 0;
  const pulse = 0.5 + 0.5 * Math.sin(elapsed / Math.max(190, 680 - activity * 420));

  context.save();
  // 6-Arc Aegis Shield around Flagship: lit arcs encode Cache Hit % (or overall load score)
  const shieldR = radius * 1.48;
  const shieldRatio = cacheRatio > 0 ? cacheRatio : score;
  const litArcs = hasTps ? Math.max(1, Math.min(6, Math.ceil(shieldRatio * 6))) : 0;
  const shieldRot = elapsed * (hasTps ? 0.00022 + activity * 0.00055 : 0.00005);
  for (let s = 0; s < 6; s += 1) {
    const start = shieldRot + (s / 6) * Math.PI * 2 + 0.09;
    const end = shieldRot + ((s + 1) / 6) * Math.PI * 2 - 0.09;
    const lit = s < litArcs;
    context.strokeStyle = lit ? (visual?.overdrive ? hotColor : palette.secondary) : palette.grid;
    context.globalAlpha = lit ? 0.5 + pulse * 0.34 : 0.2;
    context.lineWidth = lit ? 2.0 : 1.0;
    context.beginPath();
    context.arc(cx, cy, shieldR, start, end);
    context.stroke();
  }

  // Oriented Command Carrier hull (elongated capital ship silhouette)
  context.save();
  context.translate(cx, cy);
  context.rotate(heading);

  const deckLen = radius * 1.44;
  const deckBeam = radius * 0.72;
  const dynamicWake = Math.max(18, wakeLen * 1.3 * (0.85 + pulse * 0.25));

  // Twin streaming carrier Kelvin wakes + center prop wash astern
  context.strokeStyle = visual?.overdrive ? hotColor : palette.secondary;
  context.globalAlpha = hasTps ? 0.5 + activity * 0.34 : 0.2;
  context.lineWidth = hasTps ? 1.8 : 1.1;
  context.beginPath();
  context.moveTo(-deckLen * 0.84, -deckBeam * 0.45);
  context.lineTo(-deckLen * 0.84 - dynamicWake, -deckBeam * 1.08);
  context.moveTo(-deckLen * 0.84, deckBeam * 0.45);
  context.lineTo(-deckLen * 0.84 - dynamicWake, deckBeam * 1.08);
  context.stroke();

  if (hasTps) {
    for (const side of [-1, 1]) {
      const ty = side * deckBeam * 0.38;
      context.fillStyle = visual?.overdrive ? hotColor : stateColor;
      context.globalAlpha = 0.52 + activity * 0.38;
      context.beginPath();
      context.moveTo(-deckLen * 0.82, ty - 3.6);
      context.lineTo(-deckLen * 0.82 - dynamicWake * 0.6, ty);
      context.lineTo(-deckLen * 0.82, ty + 3.6);
      context.closePath();
      context.fill();
    }
  }

  // Asymmetric Carrier Flight Deck +Twin Bow Catapult Prongs
  context.fillStyle = palette.bg;
  context.globalAlpha = 0.97;
  context.beginPath();
  context.moveTo(deckLen * 1.02, -deckBeam * 0.18); // Port bow catapult tip
  context.lineTo(deckLen * 1.02, deckBeam * 0.22);  // Starboard bow catapult tip
  context.lineTo(deckLen * 0.38, deckBeam * 0.78);  // Starboard deck elevator
  context.lineTo(-deckLen * 0.74, deckBeam * 0.74); // Starboard aft quarter
  context.lineTo(-deckLen * 0.86, deckBeam * 0.42); // Stern starboard thruster bay
  context.lineTo(-deckLen * 0.86, -deckBeam * 0.42);// Stern port thruster bay
  context.lineTo(-deckLen * 0.68, -deckBeam * 0.94);// Port angled landing deck overhang!
  context.lineTo(deckLen * 0.32, -deckBeam * 0.76); // Port waist catapult
  context.closePath();
  context.fill();

  context.strokeStyle = stateColor;
  context.globalAlpha = hasTps ? 0.98 : 0.68;
  context.lineWidth = 2.2;
  context.stroke();

  // Dual illuminated flight-deck runway stripes (bow launch + angled recovery deck)
  context.strokeStyle = palette.secondary;
  context.globalAlpha = hasTps ? 0.68 : 0.3;
  context.lineWidth = 1.25;
  context.setLineDash([3, 3]);
  context.beginPath();
  context.moveTo(-deckLen * 0.62, -deckBeam * 0.72);
  context.lineTo(deckLen * 0.9, -deckBeam * 0.06);
  context.moveTo(-deckLen * 0.72, deckBeam * 0.14);
  context.lineTo(deckLen * 0.9, deckBeam * 0.14);
  context.stroke();
  context.setLineDash([]);

  // Starboard Command Island Superstructure + Radar Mast
  context.fillStyle = stateColor;
  context.globalAlpha = 0.76;
  context.fillRect(-deckLen * 0.28, deckBeam * 0.44, deckLen * 0.44, deckBeam * 0.22);
  context.fillStyle = palette.text;
  context.globalAlpha = 0.85;
  context.fillRect(-deckLen * 0.1, deckBeam * 0.5, 2.5, 2.5);
  context.restore();

  drawHubReadoutPlate(
    context,
    cx,
    cy,
    radius * 0.88,
    compactNum(visual?.tps),
    visual?.scope === "host" ? "HOST HQ" : "FLEET HQ",
    stateColor,
    palette,
  );
  context.restore();
}

/* ==================== 4. REACTOR SKIN (托卡马克磁约束聚变堆 · 多节点注入环) ==================== */

/**
 * Pure deterministic Tokamak fusion reactor sampler:
 * - Maps 1..6 machines (or 4 token channels in host scope) to radial Injector Manifolds
 * - Samples inward quantized fuel pellets from active injectors (`TPS` injection rate)
 * - Samples 14..32 confined toroidal plasma ions racing along magnetic flux ellipses
 *   (`angular speed = TPS`, `turbulence = CPU/MEM pressure`, `high-energy sparks = reasonRatio`)
 */
export function sampleReactorCore(width, height, elapsed, visual, palette) {
  const themeId = resolveStageTheme(visual, palette);
  const sparkTone = themeId === "nothing" ? palette.accent : palette.warn;
  const layout = computeOrbitalLayout(width, height, elapsed, visual, palette);
  const { cx, cy, minDim, hubRadius, nodeR, nodePositions } = layout;
  const activity = clamp01(visual?.activity);
  const score = clamp01(visual?.score);
  const hasTps = (Number(visual?.tps) || 0) > 0;
  const cpuRatio = visual?.cpu === null || visual?.cpu === undefined ? 0 : clamp01(Number(visual.cpu) / 100);
  const memRatio = visual?.memory === null || visual?.memory === undefined ? 0 : clamp01(Number(visual.memory) / 100);
  const pressure = Math.max(cpuRatio, memRatio);
  const outputTps = Math.max(0, Number(visual?.outputTps) || 0);
  const reasonRatio = outputTps > 0 ? clamp01((Number(visual?.reasonTps) || 0) / outputTps) : 0;

  const torusOuterR = Math.max(hubRadius + 20, Math.min(minDim * 0.32, Math.min(layout.orbitRx, layout.orbitRy) - nodeR - 8));
  const torusMidR = (hubRadius * 1.12 + torusOuterR) * 0.5;

  // 12 Toroidal Magnetic D-Coils
  const coils = Array.from({ length: 12 }, (_, c) => ({
    index: c,
    angle: (c / 12) * Math.PI * 2,
  }));

  // 1. Fuel pellets fired from active radial Injector Manifolds into the Tokamak torus
  const fuelPellets = [];
  for (let i = 0; i < nodePositions.length; i += 1) {
    const node = nodePositions[i];
    if (!node.foraging) continue;
    const dx = cx - node.x;
    const dy = cy - node.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const startR = nodeR + 6;
    const endDist = Math.max(startR + 6, dist - torusOuterR);
    const pelletCount = Math.max(2, Math.min(4, Math.round(1.5 + node.intensity * 2.5)));
    const cycleMs = 1350 - node.intensity * 520;

    for (let p = 0; p < pelletCount; p += 1) {
      const phase = loadParticlePhase(elapsed, cycleMs * (1 + (p % 2) * 0.14), p / pelletCount + i * 0.19);
      const travel = startR + (endDist - startR) * phase;
      fuelPellets.push({
        x: node.x + ux * travel,
        y: node.y + uy * travel,
        color: pickUnitColor(node, p),
        alpha: Math.sin(Math.PI * phase) * 0.94,
        size: p === 0 ? 3.5 : 2.6,
      });
    }
  }

  // 2. Swirling confined plasma ions racing inside the magnetic torus (0 roaming ions when TPS === 0)
  const ionCount = hasTps ? Math.round(16 + Math.max(activity, score) * 18) : 0;
  const baseOmega = 0.0012 + activity * 0.0022 + reasonRatio * 0.0009;
  const plasmaIons = [];

  for (let i = 0; i < ionCount; i += 1) {
    const band = (i % 3) - 1;
    const dir = i % 5 === 0 ? -1 : 1;
    const theta = elapsed * baseOmega * dir * (1 + (i % 4) * 0.09) + i * GOLDEN_ANGLE;
    const thermalJitter = Math.sin(elapsed / (130 - pressure * 55) + i * 2.3) * (1.2 + pressure * 4.2);
    const r = torusMidR + band * ((torusOuterR - hubRadius * 1.12) * 0.25) + thermalJitter;
    const isReasonSpark = reasonRatio > 0.12 && (i % Math.max(2, Math.round(5 - reasonRatio * 3)) === 0);
    const isHotIon = pressure >= 0.85 && i % 4 === 1;
    plasmaIons.push({
      x: cx + Math.cos(theta) * r,
      y: cy + Math.sin(theta) * r,
      theta,
      dir,
      r,
      isSpark: isReasonSpark,
      color: isHotIon
        ? palette.danger
        : isReasonSpark
          ? sparkTone
          : i % 2 === 0
            ? palette.primary
            : palette.secondary,
      alpha: 0.62 + 0.36 * (0.5 + 0.5 * Math.sin(theta * 2 + i)),
      length: 4.5 + activity * 7.5,
    });
  }

  return {
    layout,
    coils,
    manifolds: nodePositions,
    torusOuterR,
    torusMidR,
    pressure,
    reasonRatio,
    fuelPellets,
    plasmaIons,
  };
}

function paintReactorSkin(context, width, height, elapsed, visual, palette, hitTargets = null) {
  const themeId = resolveStageTheme(visual, palette);
  const hotTone = themeId === "nothing" ? palette.accent : palette.warn;
  const activity = clamp01(visual?.activity);
  const score = clamp01(visual?.score);
  const cacheRatio = clamp01((Number(visual?.cachePercent) || 0) / 100);
  const hasTps = (Number(visual?.tps) || 0) > 0;
  const stateColor = stateToneColor(visual?.stateId, palette, themeId);

  const {
    layout,
    coils,
    torusOuterR,
    torusMidR,
    pressure,
    reasonRatio,
    fuelPellets,
    plasmaIons,
  } = sampleReactorCore(width, height, elapsed, visual, palette);
  const { cx, cy, hubRadius, nodeR, nodePositions } = layout;

  drawThemeBackdrop(context, width, height, elapsed, themeId, stateColor, 0.14 + activity * 0.24, palette, {
    gridStep: 20,
  });

  populateNodeHitTargets(hitTargets, visual?.scope, nodePositions, cx, cy, nodeR, hubRadius);

  // 1. Toroidal Containment Vessel + Dual Magnetic Flux Rings + 12 Electromagnetic D-Coils
  context.save();
  context.strokeStyle = palette.secondary;
  context.globalAlpha = 0.42;
  context.lineWidth = 1.4;
  context.beginPath();
  context.arc(cx, cy, torusOuterR, 0, Math.PI * 2);
  context.stroke();

  context.strokeStyle = palette.grid;
  context.globalAlpha = 0.55;
  context.lineWidth = 1.0;
  context.setLineDash([4, 4]);
  context.beginPath();
  context.arc(cx, cy, torusMidR, 0, Math.PI * 2);
  context.stroke();
  context.setLineDash([]);

  // Segmented Cryo CACHE (left wall) & Thermal CPU/MEM Pressure (right wall) gauges outside torus
  const gaugeR = torusOuterR + 5;
  drawArcGauge(context, cx, cy, gaugeR, Math.PI * 0.62, Math.PI * 1.38, cacheRatio, palette.primary, palette.grid, 3.2);
  drawArcGauge(
    context,
    cx,
    cy,
    gaugeR,
    -Math.PI * 0.38,
    Math.PI * 0.38,
    pressure,
    pressure >= 0.88 ? palette.danger : hotTone,
    palette.grid,
    3.2,
  );

  // Glowing confined plasma belt inside torus
  if (hasTps) {
    context.strokeStyle = themeId === "nothing" ? palette.accent : stateColor;
    context.globalAlpha = themeId === "nothing" ? 0.18 + activity * 0.16 : 0.14 + activity * 0.18;
    context.lineWidth = Math.max(7, (torusOuterR - hubRadius * 1.12) * 0.65);
    context.beginPath();
    context.arc(cx, cy, torusMidR, 0, Math.PI * 2);
    context.stroke();
  }

  // 12 Toroidal Magnetic D-Coil clamps pulsing sequentially around the plasma chamber
  const coilCount = coils.length;
  const waveHead = (elapsed * (hasTps ? 0.004 + activity * 0.005 : 0.0008)) % coilCount;
  for (const coil of coils) {
    const a = coil.angle;
    const distToWave = Math.min(
      Math.abs(coil.index - waveHead),
      coilCount - Math.abs(coil.index - waveHead),
    );
    const coilPulse = Math.max(0, 1 - distToWave / 2.6);
    context.strokeStyle = coilPulse > 0.35 ? (themeId === "nothing" ? palette.primary : stateColor) : palette.muted;
    context.globalAlpha = hasTps ? 0.28 + coilPulse * 0.62 : 0.22;
    context.lineWidth = coilPulse > 0.35 ? 2.6 : 1.5;
    context.beginPath();
    context.moveTo(cx + Math.cos(a) * (hubRadius * 1.08), cy + Math.sin(a) * (hubRadius * 1.08));
    context.lineTo(cx + Math.cos(a) * (torusOuterR + 1.5), cy + Math.sin(a) * (torusOuterR + 1.5));
    context.stroke();
  }

  // Swirling confined plasma ions inside the magnetic chamber
  for (const ion of plasmaIons) {
    const tangent = ion.theta + (ion.dir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    context.save();
    context.translate(ion.x, ion.y);
    context.rotate(tangent);
    context.fillStyle = ion.color;
    context.globalAlpha = ion.alpha;
    if (themeId === "nothing") {
      context.fillRect(-2, -2, 4, 4);
      context.globalAlpha = ion.alpha * 0.5;
      context.fillRect(-6, -1.5, 3, 3);
    } else {
      context.fillRect(-ion.length * 0.5, -1.3, ion.length, 2.6);
    }
    context.restore();
  }
  context.restore();

  // 2. Radial Neutral-Beam Injector Manifolds & Fuel Pellet Beams
  for (const node of nodePositions) {
    drawReactorInjector(context, node, cx, cy, torusOuterR, nodeR, elapsed, palette);
  }
  for (const pellet of fuelPellets) {
    context.save();
    context.fillStyle = pellet.color;
    context.globalAlpha = pellet.alpha;
    context.fillRect(
      Math.round(pellet.x - pellet.size * 0.5),
      Math.round(pellet.y - pellet.size * 0.5),
      pellet.size,
      pellet.size,
    );
    context.restore();
  }

  if (visual?.arrivalAgeMs >= 0 && visual.arrivalAgeMs < 850) {
    const p = visual.arrivalAgeMs / 850;
    context.save();
    context.strokeStyle = stateColor;
    context.globalAlpha = (1 - p) * 0.5;
    context.lineWidth = 1.8;
    context.beginPath();
    context.arc(cx, cy, hubRadius + p * (torusOuterR - hubRadius + 14), 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  // 3. Central Armored Fusion Core Readout
  context.save();
  context.fillStyle = palette.bg;
  context.globalAlpha = 0.96;
  drawPolygonPath(context, cx, cy, hubRadius * 1.04, 8, Math.PI / 8);
  context.fill();

  context.strokeStyle = visual?.overdrive ? hotTone : stateColor;
  context.globalAlpha = hasTps ? 0.96 : 0.62;
  context.lineWidth = 2.2;
  drawPolygonPath(context, cx, cy, hubRadius * 1.04, 8, Math.PI / 8);
  context.stroke();

  // Inner reasoning turbine ring
  const blades = 8;
  const rot = -elapsed * (hasTps ? 0.0005 + reasonRatio * 0.0018 + activity * 0.0008 : 0.00008);
  context.strokeStyle = reasonRatio > 0.2 ? hotTone : palette.secondary;
  context.globalAlpha = hasTps ? 0.62 : 0.24;
  context.lineWidth = 1.5;
  for (let b = 0; b < blades; b += 1) {
    const ba = rot + (b / blades) * Math.PI * 2;
    context.beginPath();
    context.moveTo(cx + Math.cos(ba) * hubRadius * 0.78, cy + Math.sin(ba) * hubRadius * 0.78);
    context.lineTo(cx + Math.cos(ba + 0.14) * hubRadius * 0.94, cy + Math.sin(ba + 0.14) * hubRadius * 0.94);
    context.stroke();
  }

  drawHubReadoutPlate(
    context,
    cx,
    cy,
    hubRadius,
    compactNum(visual?.tps),
    `${Math.round(score * 100)}% CORE`,
    stateColor,
    palette,
  );
  context.restore();
}

function drawReactorInjector(context, node, cx, cy, torusOuterR, radius, elapsed, palette) {
  context.save();
  const isWaiting = node.petState === "waiting";
  const isFault = node.petState === "failed";
  const tone = isWaiting
    ? palette.warn
    : isFault
      ? palette.danger
      : node.active
        ? node.color
        : palette.muted;

  const dx = cx - node.x;
  const dy = cy - node.y;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const aimAngle = Math.atan2(dy, dx);

  // Injector plasma beam conduit into torus
  context.strokeStyle = tone;
  context.globalAlpha = node.foraging ? 0.28 + node.intensity * 0.34 : 0.12;
  context.lineWidth = node.foraging ? 2.0 : 1.0;
  if (!node.foraging) context.setLineDash([2, 5]);
  context.beginPath();
  context.moveTo(node.x + ux * (radius + 2), node.y + uy * (radius + 2));
  context.lineTo(cx - ux * torusOuterR, cy - uy * torusOuterR);
  context.stroke();
  context.setLineDash([]);

  // Standby `×N` session capacitor pips orbiting injector bay (`tps === 0 && sessions > 0`)
  const capCount = node.hovering ? Math.max(1, Math.min(6, node.sessions)) : 0;
  if (capCount > 0) {
    const orbitR = radius + 6.5;
    for (let s = 0; s < capCount; s += 1) {
      const a = elapsed * 0.00045 + (s / capCount) * Math.PI * 2 + node.angle;
      const px = node.x + Math.cos(a) * orbitR;
      const py = node.y + Math.sin(a) * orbitR;
      context.fillStyle = pickUnitColor(node, s);
      context.globalAlpha = 0.9;
      context.fillRect(Math.round(px - 2), Math.round(py - 2), 4, 4);
    }
  }

  // Neutral-Beam Injector Turret housing + accelerator muzzle aimed radially into the Tokamak torus
  context.save();
  context.translate(node.x, node.y);
  context.rotate(aimAngle);
  context.fillStyle = palette.bg;
  context.globalAlpha = node.active || isWaiting ? 0.96 : 0.58;
  context.beginPath();
  context.moveTo(radius * 1.28, -radius * 0.24); // Accelerator nozzle top
  context.lineTo(radius * 1.28, radius * 0.24);  // Accelerator nozzle bottom
  context.lineTo(radius * 0.58, radius * 0.34);
  context.lineTo(radius * 0.42, radius * 0.86);  // Capacitor shoulder
  context.lineTo(-radius * 0.94, radius * 0.86); // Rear breech
  context.lineTo(-radius * 0.94, -radius * 0.86);
  context.lineTo(radius * 0.42, -radius * 0.86);
  context.lineTo(radius * 0.58, -radius * 0.34);
  context.closePath();
  context.fill();

  context.strokeStyle = tone;
  context.globalAlpha = node.active || isWaiting ? 0.95 : 0.48;
  context.lineWidth = node.foraging || isWaiting ? 1.9 : 1.2;
  context.stroke();

  // Glowing nozzle collar when actively firing fuel pellets
  if (node.foraging) {
    context.fillStyle = tone;
    context.globalAlpha = 0.72;
    context.fillRect(radius * 0.96, -radius * 0.2, radius * 0.22, radius * 0.4);
  }
  context.restore();

  if (isWaiting) {
    drawCornerLockBrackets(context, node.x, node.y, radius + 5.5, 5, elapsed, palette.warn);
  }

  drawNodeBadgeAndLabel(context, node, radius, capCount > 0 ? 6.5 : 3.5, palette);
  context.restore();
}

/* ==================== SHARED PRIMITIVES ==================== */

function drawCornerLockBrackets(context, cx, cy, br, arm, elapsed, warnColor) {
  const blink = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed / 200));
  context.save();
  context.strokeStyle = warnColor;
  context.globalAlpha = blink;
  context.lineWidth = 1.8;
  for (const dx of [-1, 1]) {
    for (const dy of [-1, 1]) {
      context.beginPath();
      context.moveTo(cx + dx * (br - arm), cy + dy * br);
      context.lineTo(cx + dx * br, cy + dy * br);
      context.lineTo(cx + dx * br, cy + dy * (br - arm));
      context.stroke();
    }
  }
  context.restore();
}

function drawNodeBadgeAndLabel(context, node, radius, pillOffset, palette) {
  const isWaiting = node.petState === "waiting";
  const subText = String(node.sub || "");
  const subScale = subText.length > 5 ? 0.38 : subText.length > 4 ? 0.43 : 0.52;
  context.globalAlpha = node.active || isWaiting ? 1 : 0.68;
  context.fillStyle = isWaiting ? palette.warn : node.active ? node.color : palette.muted;
  context.font = `700 ${Math.max(8.5, Math.round(radius * subScale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(subText, node.x, node.y);

  const labelFontSize = Math.max(10, Math.round(radius * 0.44));
  context.font = `700 ${labelFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const textW = context.measureText(node.label).width;
  const pillW = textW + 10;
  const pillH = labelFontSize + 5;
  const pillY = node.y + radius + pillOffset;
  context.globalAlpha = 0.88;
  context.fillStyle = palette.bg;
  context.fillRect(Math.round(node.x - pillW * 0.5), Math.round(pillY), Math.round(pillW), Math.round(pillH));
  context.globalAlpha = node.active || isWaiting ? 0.96 : 0.64;
  context.fillStyle = isWaiting ? palette.warn : palette.text;
  context.textBaseline = "top";
  context.fillText(node.label, node.x, pillY + 2.5);
}

function drawHubReadoutPlate(context, cx, cy, radius, valueText, subLabel, stateColor, palette) {
  context.globalAlpha = 0.82;
  context.fillStyle = palette.bg;
  context.fillRect(
    Math.round(cx - radius * 0.72),
    Math.round(cy - radius * 0.42),
    Math.round(radius * 1.44),
    Math.round(radius * 0.88),
  );

  context.globalAlpha = 1;
  context.fillStyle = palette.text;
  context.font = `700 ${Math.max(11, Math.round(radius * 0.42))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(valueText, cx, cy - radius * 0.13);

  context.fillStyle = stateColor;
  context.font = `700 ${Math.max(8, Math.round(radius * 0.23))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.fillText(subLabel, cx, cy + radius * 0.28);
}

function stateToneColor(stateId, palette, themeId = "obsidian") {
  if (stateId === "constrained") return palette.danger;
  if (stateId === "heavy") return themeId === "nothing" ? palette.accent : palette.warn;
  if (stateId === "active") return palette.primary;
  return palette.secondary;
}

function drawArcGauge(context, cx, cy, r, start, end, ratio, color, trackColor, width) {
  context.save();
  context.lineCap = "round";
  context.lineWidth = width;
  context.strokeStyle = trackColor;
  context.globalAlpha = 0.45;
  context.beginPath();
  context.arc(cx, cy, r, start, end);
  context.stroke();

  if (ratio > 0.01) {
    context.strokeStyle = color;
    context.globalAlpha = 0.95;
    context.beginPath();
    context.arc(cx, cy, r, start, start + (end - start) * clamp01(ratio));
    context.stroke();
  }
  context.restore();
}

function drawHexPath(context, cx, cy, r, rotation = 0) {
  drawPolygonPath(context, cx, cy, r, 6, rotation);
}

function drawPolygonPath(context, cx, cy, r, sides, rotation = 0) {
  context.beginPath();
  for (let i = 0; i < sides; i += 1) {
    const a = rotation + (i / sides) * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
}

function drawSubtleGrid(context, width, height, step, color, alpha = 0.4) {
  context.save();
  context.fillStyle = color;
  context.globalAlpha = alpha;
  for (let x = step; x < width; x += step) context.fillRect(Math.round(x), 0, 1, height);
  for (let y = step; y < height; y += step) context.fillRect(0, Math.round(y), width, 1);
  context.restore();
}

function drawRadialGlow(context, cx, cy, radius, color, alpha) {
  if (radius <= 1 || alpha <= 0) return;
  context.save();
  const grad = context.createRadialGradient(cx, cy, 0, cx, cy, radius);
  grad.addColorStop(0, hexAlpha(color, alpha));
  grad.addColorStop(0.55, hexAlpha(color, alpha * 0.35));
  grad.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = grad;
  context.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
  context.restore();
}

function quadBezierPoint(x0, y0, cx, cy, x1, y1, t) {
  const mt = 1 - t;
  return {
    x: mt * mt * x0 + 2 * mt * t * cx + t * t * x1,
    y: mt * mt * y0 + 2 * mt * t * cy + t * t * y1,
  };
}

function hexAlpha(hex, alpha) {
  const key = String(hex || "#38bdf8");
  let rgb = HEX_RGB_CACHE.get(key);
  if (!rgb) {
    const clean = key.replace("#", "");
    rgb = clean.length === 6
      ? `${parseInt(clean.slice(0, 2), 16)}, ${parseInt(clean.slice(2, 4), 16)}, ${parseInt(clean.slice(4, 6), 16)}`
      : "56, 189, 248";
    if (HEX_RGB_CACHE.size > 128) HEX_RGB_CACHE.clear();
    HEX_RGB_CACHE.set(key, rgb);
  }
  return `rgba(${rgb}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

function compactNum(value) {
  const n = Number(value) || 0;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  if (n >= 100) return `${Math.round(n)}`;
  return n.toFixed(1).replace(/\.0$/, "");
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value) || 0));
}
