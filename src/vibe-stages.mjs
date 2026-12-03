import { DOT_FONT_5X7 } from "./chrono-dot-matrix.mjs";
import { loadParticlePhase } from "./load-model.mjs";
import { harnessPresentation } from "./themes.mjs";

export const VIBE_SKINS = Object.freeze(["hive", "reactor", "synth", "workbench"]);

export const VIBE_SKIN_LABELS = Object.freeze({
  hive: "HIVE",
  reactor: "REACTOR",
  synth: "SYNTH",
  workbench: "WORKBENCH",
});

export function nextVibeSkin(current) {
  const index = VIBE_SKINS.indexOf(current);
  return VIBE_SKINS[(index + 1) % VIBE_SKINS.length];
}

export function paintVibeStage(context, width, height, elapsed, visual, assets, palette, hitTargets = null) {
  if (Array.isArray(hitTargets)) hitTargets.length = 0;
  if (width <= 1 || height <= 1) return;
  context.save();
  context.clearRect(0, 0, width, height);
  context.fillStyle = palette.bg;
  context.fillRect(0, 0, width, height);

  const skin = VIBE_SKINS.includes(visual.skin) ? visual.skin : "hive";
  if (skin === "reactor") {
    paintReactorSkin(context, width, height, elapsed, visual, palette);
  } else if (skin === "synth") {
    paintSynthSkin(context, width, height, elapsed, visual, palette);
  } else if (skin === "workbench") {
    paintWorkbenchSkin(context, width, height, elapsed, visual, assets, palette, hitTargets);
  } else {
    paintHiveSkin(context, width, height, elapsed, visual, palette, hitTargets);
  }
  context.restore();
}

export function paintPetPedestal(context, width, height, elapsed, visual, palette) {
  if (width <= 1 || height <= 1) return;
  context.save();
  context.clearRect(0, 0, width, height);
  context.fillStyle = palette.bg;
  context.fillRect(0, 0, width, height);

  const act = String(visual.effectiveAct || "chill");
  const activity = clamp01(visual.activity);
  const stateColor = act === "waiting"
    ? palette.warn
    : act === "failed"
      ? palette.danger
      : act === "review"
        ? palette.accent
        : act === "turbo"
          ? palette.warn
          : stateToneColor(visual.stateId, palette);
  const localHour = Number.isFinite(Number(visual.localHour)) ? Number(visual.localHour) : 12;
  const isNight = localHour >= 21 || localHour < 7;
  const isTwilight = !isNight && (localHour >= 18 || localHour < 9);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const baseY = height * 0.8;
  const radiusX = Math.min(width * 0.42, height * 0.56);
  const radiusY = radiusX * 0.23;

  drawSubtleGrid(context, width, height, 24, palette.grid, isNight ? 0.22 : 0.38);

  if (isNight || act === "sleep") {
    const lamp = context.createRadialGradient(cx, height * 0.08, 6, cx, cy * 0.92, Math.max(width, height) * 0.68);
    lamp.addColorStop(0, hexAlpha(palette.warn, act === "sleep" ? 0.1 : 0.16));
    lamp.addColorStop(0.45, hexAlpha(stateColor, 0.1 + activity * 0.12));
    lamp.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = lamp;
    context.fillRect(0, 0, width, height);

    for (let i = 0; i < 18; i += 1) {
      const sx = (((i * 0.6180339) % 1) * 0.9 + 0.05) * width;
      const sy = (((i * 0.381966 + 0.17) % 1) * 0.48 + 0.06) * height;
      const twinkle = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(elapsed / (1050 + (i % 5) * 320) + i * 1.9));
      context.fillStyle = i % 4 === 0 ? palette.warn : palette.text;
      context.globalAlpha = twinkle * (act === "sleep" ? 0.62 : 0.46);
      context.fillRect(Math.round(sx), Math.round(sy), i % 3 === 0 ? 2 : 1.5, i % 3 === 0 ? 2 : 1.5);
    }
    context.globalAlpha = 1;
  } else if (isTwilight) {
    const dusk = context.createLinearGradient(0, 0, 0, height * 0.78);
    dusk.addColorStop(0, hexAlpha(palette.accent, 0.08));
    dusk.addColorStop(0.65, hexAlpha(palette.warn, 0.09));
    dusk.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = dusk;
    context.fillRect(0, 0, width, height * 0.78);
  }

  const glowBoost = act === "turbo" ? 0.32 : act === "waiting" ? 0.28 : act === "sleep" ? 0.08 : 0.18 + activity * 0.22;
  drawRadialGlow(context, cx, cy * 0.9, Math.min(width, height) * 0.58, stateColor, glowBoost);

  // Expanding concentric halo rings
  const ringCount = act === "sleep" ? 1 : act === "turbo" || act === "waiting" ? 4 : 3;
  const ringPeriod = act === "turbo"
    ? 1100
    : act === "waiting"
      ? 1350
      : act === "sleep"
        ? 5200
        : Math.max(1400, 3200 - activity * 1700);
  for (let i = 0; i < ringCount; i += 1) {
    const phase = loadParticlePhase(elapsed, ringPeriod, i / ringCount);
    const r = radiusX * (0.5 + phase * 0.74);
    context.save();
    context.strokeStyle = act === "waiting" ? palette.warn : i % 2 === 0 ? stateColor : palette.secondary;
    context.globalAlpha = (1 - phase) * (act === "sleep" ? 0.1 : act === "waiting" ? 0.42 : 0.14 + activity * 0.26);
    context.lineWidth = act === "waiting" || act === "turbo" ? 1.8 : 1.4;
    context.beginPath();
    context.arc(cx, cy * 0.9, r, 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  // Zero-extra-layer tactical dot-matrix stage props & VFX
  if (act === "sleep") {
    drawSleepDotZzz(context, cx + radiusX * 0.42, cy * 0.56, elapsed, palette.secondary);
  } else if (act === "waiting") {
    drawWaitingBeacon(context, cx, cy * 0.48, radiusX, elapsed, palette.warn);
  } else if (act === "done") {
    drawDoneCelebrationSparks(context, cx, cy * 0.62, radiusX, elapsed, palette);
  } else if (act === "work" || act === "turbo") {
    drawWorkMatrixSparks(context, cx, baseY, radiusX, height, elapsed, act === "turbo", palette);
  }

  // Pedestal base
  context.save();
  context.translate(cx, baseY);
  const grad = context.createRadialGradient(0, 0, radiusX * 0.1, 0, 0, radiusX * 1.12);
  grad.addColorStop(0, hexAlpha(stateColor, act === "sleep" ? 0.16 : 0.28 + activity * 0.2));
  grad.addColorStop(0.7, hexAlpha(palette.secondary, 0.08));
  grad.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = grad;
  context.beginPath();
  context.ellipse(0, 0, radiusX * 1.15, radiusY * 1.35, 0, 0, Math.PI * 2);
  context.fill();

  for (let ring = 0; ring < 3; ring += 1) {
    const scale = 0.58 + ring * 0.22;
    context.strokeStyle = ring === 1 ? palette.secondary : stateColor;
    context.globalAlpha = (act === "sleep" ? 0.16 : 0.28) + (2 - ring) * 0.15 + activity * 0.18;
    context.lineWidth = ring === 2 ? 1 : 1.5;
    context.beginPath();
    context.ellipse(0, 0, radiusX * scale, radiusY * scale, 0, 0, Math.PI * 2);
    context.stroke();
  }

  if (act === "turbo") {
    // High-velocity radial speed ticks around pedestal perimeter
    const streaks = 12;
    for (let s = 0; s < streaks; s += 1) {
      const a = (s / streaks) * Math.PI * 2 + elapsed * 0.0024;
      context.strokeStyle = s % 2 === 0 ? palette.warn : palette.primary;
      context.globalAlpha = 0.45;
      context.lineWidth = 1.4;
      context.beginPath();
      context.moveTo(Math.cos(a) * radiusX * 0.96, Math.sin(a) * radiusY * 0.96);
      context.lineTo(Math.cos(a) * radiusX * 1.16, Math.sin(a) * radiusY * 1.16);
      context.stroke();
    }
  }

  const markers = act === "sleep" ? 2 : Math.max(2, Math.min(10, 2 + Math.round(activity * 7)));
  const speed = 1 / (act === "turbo" ? 1350 : act === "sleep" ? 8400 : Math.max(1800, 6200 - activity * 3800));
  for (let i = 0; i < markers; i += 1) {
    const angle = elapsed * speed * Math.PI * 2 + (i / markers) * Math.PI * 2;
    const mx = Math.cos(angle) * radiusX * 0.94;
    const my = Math.sin(angle) * radiusY * 0.94;
    context.fillStyle = i % 2 === 0 ? stateColor : palette.secondary;
    context.globalAlpha = 0.55 + Math.sin(angle) * 0.35;
    context.fillRect(Math.round(mx - 2), Math.round(my - 1.5), 4, 3);
  }
  context.restore();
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
        context.fillRect(Math.round(x + c * dotSize), Math.round(y + r * dotSize), Math.max(1, dotSize - 0.5), Math.max(1, dotSize - 0.5));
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
  const offset = radiusX * 0.78;
  context.save();
  context.strokeStyle = warnColor;
  context.lineWidth = 2;
  context.globalAlpha = 0.45 + pulse * 0.5;

  // Left & right tactical lock brackets `[   ]`
  const bh = 26;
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
  const count = isTurbo ? 18 : 8;
  const cycle = isTurbo ? 1250 : 2300;
  const colors = [palette.primary, palette.secondary, palette.warn, palette.accent];
  context.save();
  for (let i = 0; i < count; i += 1) {
    const phase = loadParticlePhase(elapsed, cycle * (0.85 + (i % 4) * 0.1), (i * 0.618) % 1);
    const side = i % 2 === 0 ? -1 : 1;
    const lane = 0.52 + ((i * 37) % 10) / 18;
    const x = cx + side * radiusX * lane + Math.sin(phase * Math.PI * 2 + i) * 4;
    const y = baseY - phase * (height * (isTurbo ? 0.66 : 0.48));
    const h = isTurbo ? (i % 3 === 0 ? 7 : 4) : 3;
    context.fillStyle = colors[i % colors.length];
    context.globalAlpha = Math.sin(phase * Math.PI) * (isTurbo ? 0.85 : 0.56);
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
    const dist = radiusX * (0.28 + phase * 0.85);
    const x = cx + Math.cos(angle) * dist;
    const y = cy + Math.sin(angle) * dist + phase * phase * 18;
    context.fillStyle = colors[i % colors.length];
    context.globalAlpha = (1 - phase) * 0.92;
    context.fillRect(Math.round(x - 2), Math.round(y - 2), 4, 4);
  }
  context.restore();
}

export function resolveHiveTargets(visual, palette) {
  if (visual.scope === "fleet" && Array.isArray(visual.nodes) && visual.nodes.length > 0) {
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
            ...harnessPresentation(key),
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

  const harnesses = visual.harnesses && typeof visual.harnesses === "object"
    ? Object.entries(visual.harnesses).filter(([, m]) => (Number(m?.tps) || 0) > 0 || (Number(m?.activeSessions) || 0) > 0)
    : [];
  if (harnesses.length > 0) {
    const totalTps = harnesses.reduce((sum, [, m]) => sum + (Number(m?.tps) || 0), 0) || 1;
    return harnesses.slice(0, 6).map(([key, metrics]) => {
      const meta = harnessPresentation(key);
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
    { key: "INPUT", val: Number(visual.inputTps) || 0, color: palette.secondary },
    { key: "CACHE", val: Number(visual.cachePercent) || 0, unit: "%", color: palette.primary },
    { key: "OUTPUT", val: Number(visual.outputTps) || 0, color: palette.accent },
    { key: "REASON", val: Number(visual.reasonTps) || 0, color: palette.warn },
  ];
  const active = clamp01(visual.activity) > 0.04 && (Number(visual.tps) || 0) > 0;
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
    intensity: active && ch.val > 0 ? clamp01(0.25 + clamp01(visual.activity) * 0.75) : 0,
    sessions: 0,
    satellites: [],
  }));
}

function pickBeeColor(target, beeIndex) {
  const sats = Array.isArray(target.satellites) ? target.satellites : [];
  if (sats.length === 0) return target.color;
  return sats[beeIndex % sats.length].color || target.color;
}

/**
 * Draws a crisp 5x5 tactical pixel bee oriented along `angleRad` with 2-frame flapping pixel wings.
 */
function drawPixelBee(context, x, y, angleRad, bodyColor, wingColor, elapsed, { scale = 1, hover = false, alpha = 0.96 } = {}) {
  const flap = Math.floor(elapsed / (hover ? 125 : 54)) % 2 === 0;
  context.save();
  context.translate(x, y);
  context.rotate(angleRad);
  context.scale(scale, scale);

  // Subtle thorax glow
  context.globalAlpha = alpha * 0.28;
  context.fillStyle = bodyColor;
  context.fillRect(-4, -3.5, 8, 7);

  // Flapping pixel wings (left/right perpendicular to heading)
  const wingSpread = flap ? 3.8 : 2.1;
  const wingLen = flap ? 2.4 : 3.2;
  context.globalAlpha = Math.min(1, alpha * 0.92);
  context.fillStyle = wingColor;
  context.fillRect(-1.2, -wingSpread - 1.2, wingLen, 1.8);
  context.fillRect(-1.2, wingSpread - 0.6, wingLen, 1.8);

  // Abdomen + dark tactical stripe + bright head
  context.globalAlpha = alpha;
  context.fillStyle = bodyColor;
  context.fillRect(-3.2, -1.6, 6.4, 3.2);
  context.fillStyle = "#05090e";
  context.fillRect(-1.4, -1.6, 1.4, 3.2);
  context.fillStyle = wingColor;
  context.fillRect(2.0, -1.1, 1.5, 2.2);
  context.restore();
}

function paintHiveSkin(context, width, height, elapsed, visual, palette, hitTargets = null) {
  const activity = clamp01(visual.activity);
  const stateColor = stateToneColor(visual.stateId, palette);
  const topSafe = Math.max(32, height * 0.105);
  const bottomSafe = Math.max(28, height * 0.095);
  const safeH = Math.max(120, height - topSafe - bottomSafe);
  const nodes = resolveHiveTargets(visual, palette);
  const isTriad = nodes.length === 3;
  const cx = width * 0.5;
  const cy = topSafe + safeH * (isTriad ? 0.54 : 0.48);
  const minDim = Math.min(width, safeH);
  const pixel = Math.max(2, Math.round(minDim / 92));

  drawSubtleGrid(context, width, height, Math.max(18, pixel * 8), palette.grid, 0.34);
  drawRadialGlow(context, cx, cy, minDim * 0.72, stateColor, 0.14 + activity * 0.28);

  const hubRadius = Math.max(25, Math.min(34, minDim * 0.132));
  const nodeR = Math.max(17, Math.min(22, minDim * 0.088));
  const orbitRx = Math.min(width * 0.385, Math.max(hubRadius + nodeR + 34, width * 0.5 - nodeR - 18));
  const orbitRy = isTriad
    ? Math.min(106, cy - topSafe - nodeR - 9, (height - bottomSafe - cy - nodeR - 20) * 1.85)
    : Math.max(hubRadius * 1.38 + nodeR + 22, Math.min(cy - topSafe - nodeR - 8, height - bottomSafe - cy - nodeR - 22));

  const nodePositions = nodes.map((node, index) => {
    const angle = -Math.PI / 2 + (index / Math.max(1, nodes.length)) * Math.PI * 2;
    const bob = node.active ? Math.sin(elapsed / 1400 + index * 1.4) * (0.8 + node.intensity * 1.5) : 0;
    return {
      ...node,
      x: cx + Math.cos(angle) * orbitRx,
      y: cy + Math.sin(angle) * orbitRy + bob,
      angle,
    };
  });

  if (Array.isArray(hitTargets)) {
    if (visual.scope === "fleet") {
      for (const n of nodePositions) {
        if (n.machineId) {
          hitTargets.push({ kind: "machine", machineId: n.machineId, name: n.label, x: n.x, y: n.y, r: nodeR + 14 });
        }
      }
    } else {
      hitTargets.push({ kind: "hub", name: "FLEET", x: cx, y: cy, r: hubRadius + 12 });
    }
  }

  // Curved bee flight corridors: ZERO corridor bees when tps === 0 (true stillness & standby clarity!)
  for (let i = 0; i < nodePositions.length; i += 1) {
    const target = nodePositions[i];
    const foraging = Boolean(target.foraging);
    const dx = target.x - cx;
    const dy = target.y - cy;
    const dist = Math.hypot(dx, dy) || 1;
    const sx = cx + (dx / dist) * (hubRadius + 6);
    const sy = cy + (dy / dist) * (hubRadius + 6);
    const ex = target.x - (dx / dist) * (nodeR + 4);
    const ey = target.y - (dy / dist) * (nodeR + 4);
    const ctrlOffset = ((i % 2 === 0 ? 1 : -1) * 16) + (foraging ? Math.sin(elapsed / 2200 + i) * 5 : 0);
    const midX = (sx + ex) * 0.5 - Math.sin(target.angle) * ctrlOffset;
    const midY = (sy + ey) * 0.5 + Math.cos(target.angle) * ctrlOffset;

    context.save();
    context.strokeStyle = foraging ? target.color : target.hovering ? palette.secondary : palette.muted;
    context.globalAlpha = foraging ? 0.3 + target.intensity * 0.42 : target.hovering ? 0.18 : 0.1;
    context.lineWidth = foraging ? 1.5 : 1;
    context.setLineDash([4, 5]);
    context.beginPath();
    context.moveTo(sx, sy);
    context.quadraticCurveTo(midX, midY, ex, ey);
    context.stroke();
    context.setLineDash([]);
    context.restore();

    if (!foraging) continue;

    const beeCount = Math.max(2, Math.min(12, Math.round(2 + target.intensity * 9 + Math.min(2, target.sessions * 0.25))));
    const cycleMs = Math.max(780, 2600 - target.intensity * 1650);

    for (let b = 0; b < beeCount; b += 1) {
      const phase = loadParticlePhase(elapsed, cycleMs * (1 + (b % 3) * 0.11), b / beeCount + i * 0.19);
      const inbound = b % 2 === 1; // Inbound carries tokens from node -> central hive
      const t = inbound ? 1 - phase : phase;
      const pos = quadBezierPoint(sx, sy, midX, midY, ex, ey, t);
      const trailSpan = inbound ? 0.06 + target.intensity * 0.08 : 0.04;
      const prevT = Math.max(0, Math.min(1, t + (inbound ? trailSpan : -trailSpan)));
      const tail = quadBezierPoint(sx, sy, midX, midY, ex, ey, prevT);
      const heading = Math.atan2(pos.y - tail.y, pos.x - tail.x);
      const beeColor = pickBeeColor(target, b);
      const alpha = Math.min(0.98, (inbound ? 0.52 : 0.38) + target.intensity * 0.46) * Math.sin(Math.PI * phase);

      context.save();
      context.strokeStyle = beeColor;
      context.globalAlpha = alpha * (inbound ? 0.68 : 0.4);
      context.lineWidth = inbound ? 2.2 : 1.4;
      context.beginPath();
      context.moveTo(tail.x, tail.y);
      context.lineTo(pos.x, pos.y);
      context.stroke();
      context.restore();

      drawPixelBee(context, pos.x, pos.y, heading, beeColor, palette.text, elapsed + b * 37, {
        scale: inbound ? 1.06 : 0.9,
        hover: false,
        alpha: Math.min(1, alpha + 0.18),
      });
    }
  }

  if (visual.arrivalAgeMs >= 0 && visual.arrivalAgeMs < 1100) {
    const p = visual.arrivalAgeMs / 1100;
    context.save();
    context.strokeStyle = stateColor;
    context.globalAlpha = (1 - p) * 0.55;
    context.lineWidth = 2;
    drawHexPath(context, cx, cy, hubRadius * (1 + p * 1.45), elapsed * 0.00025);
    context.stroke();
    context.restore();
  }

  for (const node of nodePositions) {
    drawHiveNode(context, node, nodeR, elapsed, palette);
  }
  drawCentralHive(context, cx, cy, hubRadius, elapsed, visual, stateColor, palette);
}

function drawHiveNode(context, node, radius, elapsed, palette) {
  context.save();
  const isWaiting = node.petState === "waiting";
  const isFault = node.petState === "failed";
  if (node.foraging || isWaiting) {
    drawRadialGlow(
      context,
      node.x,
      node.y,
      radius * 2.2,
      isWaiting ? palette.warn : node.color,
      isWaiting ? 0.28 : 0.16 + node.intensity * 0.22,
    );
  }

  // Standby guard bees: when sessions > 0 and tps === 0, N capped pixel bees hover calmly around the node hex!
  const hoverCount = node.hovering
    ? Math.max(1, Math.min(6, node.sessions))
    : (node.foraging && Array.isArray(node.satellites) ? Math.min(4, node.satellites.length) : 0);

  if (hoverCount > 0) {
    const satOrbitR = radius + 7.2;
    context.strokeStyle = node.hovering ? palette.secondary : palette.muted;
    context.globalAlpha = node.hovering ? 0.26 : 0.18;
    context.lineWidth = 1;
    context.setLineDash([2, 4]);
    context.beginPath();
    context.arc(node.x, node.y, satOrbitR, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);

    const angularSpeed = node.hovering ? 0.00048 : 0.00085 + node.intensity * 0.0012;
    for (let s = 0; s < hoverCount; s += 1) {
      const angle = elapsed * angularSpeed + (s / hoverCount) * Math.PI * 2 + node.angle;
      const wobble = node.hovering ? Math.sin(elapsed / 420 + s * 1.7) * 1.3 : 0;
      const sx = node.x + Math.cos(angle) * (satOrbitR + wobble);
      const sy = node.y + Math.sin(angle) * (satOrbitR + wobble);
      const beeColor = pickBeeColor(node, s);
      const isLeadOverflow = node.hovering && node.sessions > 6 && s === 0;
      drawPixelBee(context, sx, sy, angle + Math.PI * 0.5, beeColor, palette.text, elapsed + s * 53, {
        scale: isLeadOverflow ? 1.24 : 0.86,
        hover: true,
        alpha: node.hovering ? 0.94 : 0.82,
      });
    }
  }

  // Node hex body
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
    context.globalAlpha = 0.24 + pulse * 0.4;
    context.lineWidth = 1;
    drawHexPath(context, node.x, node.y, radius + 3.2, Math.PI / 6);
    context.stroke();
  }

  // Cross-view tactical lock brackets when a host's agent is awaiting human approval!
  if (isWaiting) {
    const blink = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed / 200));
    const br = radius + 5.5;
    const arm = 5;
    context.strokeStyle = palette.warn;
    context.globalAlpha = blink;
    context.lineWidth = 1.8;
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        context.beginPath();
        context.moveTo(node.x + dx * (br - arm), node.y + dy * br);
        context.lineTo(node.x + dx * br, node.y + dy * br);
        context.lineTo(node.x + dx * br, node.y + dy * (br - arm));
        context.stroke();
      }
    }
  }

  // Crisp rate / standby count inside hex
  const subText = String(node.sub || "");
  const subScale = subText.length > 5 ? 0.38 : subText.length > 4 ? 0.43 : 0.52;
  context.globalAlpha = node.active || isWaiting ? 1 : 0.68;
  context.fillStyle = isWaiting ? palette.warn : node.active ? node.color : palette.muted;
  context.font = `700 ${Math.max(8.5, Math.round(radius * subScale))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(subText, node.x, node.y);

  // Full machine/harness name cleanly below hex on dark backdrop pill
  const labelFontSize = Math.max(10, Math.round(radius * 0.44));
  context.font = `700 ${labelFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const textW = context.measureText(node.label).width;
  const pillW = textW + 10;
  const pillH = labelFontSize + 5;
  const pillY = node.y + radius + (hoverCount > 0 ? 6 : 3.5);
  context.globalAlpha = 0.88;
  context.fillStyle = palette.bg;
  context.fillRect(Math.round(node.x - pillW * 0.5), Math.round(pillY), Math.round(pillW), Math.round(pillH));
  context.globalAlpha = node.active || isWaiting ? 0.96 : 0.64;
  context.fillStyle = isWaiting ? palette.warn : palette.text;
  context.textBaseline = "top";
  context.fillText(node.label, node.x, pillY + 2.5);
  context.restore();
}

function drawCentralHive(context, cx, cy, radius, elapsed, visual, stateColor, palette) {
  const activity = clamp01(visual.activity);
  const score = clamp01(visual.score);
  const hasTps = (Number(visual.tps) || 0) > 0;
  const pulse = 0.5 + 0.5 * Math.sin(elapsed / Math.max(220, 760 - activity * 440));
  const rotation = elapsed * (hasTps ? 0.0002 + activity * 0.00065 : 0.00006);

  context.save();
  context.strokeStyle = palette.secondary;
  context.globalAlpha = hasTps ? 0.32 + activity * 0.38 : 0.16;
  context.lineWidth = 1.5;
  context.beginPath();
  context.arc(cx, cy, radius * 1.24, rotation, rotation + Math.PI * 1.25);
  context.stroke();
  context.beginPath();
  context.arc(cx, cy, radius * 1.24, rotation + Math.PI, rotation + Math.PI * 1.72);
  context.stroke();

  if (visual.overdrive) {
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

  // Opaque backdrop first
  context.fillStyle = palette.bg;
  drawHexPath(context, cx, cy, radius, 0);
  context.fill();

  // 1+6 Honeycomb energy sub-cells inside central hive!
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
    const cellColor = visual.overdrive && c > 0 ? palette.warn : stateColor;
    drawHexPath(context, cx + cellOffsets[c].x, cy + cellOffsets[c].y, subR, Math.PI / 6);
    context.fillStyle = lit ? hexAlpha(cellColor, 0.22 + pulse * 0.14) : hexAlpha(palette.grid, 0.16);
    context.fill();
    context.strokeStyle = lit ? cellColor : palette.grid;
    context.globalAlpha = lit ? 0.55 : 0.25;
    context.lineWidth = 0.9;
    context.stroke();
  }

  // Outer hex border
  context.strokeStyle = stateColor;
  context.globalAlpha = hasTps ? 0.98 : 0.62;
  context.lineWidth = 2.2;
  drawHexPath(context, cx, cy, radius, 0);
  context.stroke();

  // Crisp translucent plate behind center numbers so honeycomb cells never reduce text contrast
  context.globalAlpha = 0.76;
  context.fillStyle = palette.bg;
  context.fillRect(Math.round(cx - radius * 0.72), Math.round(cy - radius * 0.42), Math.round(radius * 1.44), Math.round(radius * 0.88));

  context.globalAlpha = 1;
  context.fillStyle = palette.text;
  context.font = `700 ${Math.max(11, Math.round(radius * 0.42))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(compactNum(visual.tps), cx, cy - radius * 0.13);

  context.fillStyle = stateColor;
  context.font = `700 ${Math.max(8.5, Math.round(radius * 0.25))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.fillText(visual.scope === "host" ? "HOST HIVE" : "TPS HIVE", cx, cy + radius * 0.28);
  context.restore();
}

function paintReactorSkin(context, width, height, elapsed, visual, palette) {
  const activity = clamp01(visual.activity);
  const score = clamp01(visual.score);
  const stateColor = stateToneColor(visual.stateId, palette);
  const topSafe = Math.max(30, height * 0.105);
  const bottomSafe = Math.max(26, height * 0.092);
  const safeH = Math.max(120, height - topSafe - bottomSafe);
  const cx = width * 0.5;
  const cy = topSafe + safeH * 0.48;
  const outerR = Math.min(width * 0.42, safeH * 0.485);
  const hasTps = (Number(visual.tps) || 0) > 0;

  drawSubtleGrid(context, width, height, 26, palette.grid, 0.3);
  drawRadialGlow(context, cx, cy, outerR * 1.65, stateColor, 0.14 + activity * 0.26);

  const arcStart = Math.PI * 0.75;
  const arcSpan = Math.PI * 1.5;
  const tickCount = 36;
  const pulseShift = (elapsed * (hasTps ? 0.00025 + activity * 0.0009 : 0.00005)) % (Math.PI * 2);

  context.save();
  context.translate(cx, cy);

  // Arrival shockwave pulse on fresh SSE telemetry frame
  if (visual.arrivalAgeMs >= 0 && visual.arrivalAgeMs < 750) {
    const p = visual.arrivalAgeMs / 750;
    context.strokeStyle = stateColor;
    context.globalAlpha = (1 - p) * 0.48;
    context.lineWidth = 1.8;
    context.beginPath();
    context.arc(0, 0, outerR * (0.44 + p * 0.62), 0, Math.PI * 2);
    context.stroke();
  }

  for (let i = 0; i <= tickCount; i += 1) {
    const a = arcStart + (i / tickCount) * arcSpan;
    const major = i % 3 === 0;
    const r0 = outerR * (major ? 0.9 : 0.94);
    const r1 = outerR * 1.01;
    const shimmer = 0.5 + 0.5 * Math.sin(a * 2 - pulseShift * 3);
    context.strokeStyle = major ? stateColor : palette.muted;
    context.globalAlpha = major ? 0.5 + shimmer * 0.4 : 0.25 + activity * 0.2;
    context.lineWidth = major ? 2 : 1;
    context.beginPath();
    context.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    context.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    context.stroke();
  }

  const cacheRatio = clamp01((Number(visual.cachePercent) || 0) / 100);
  const cpuRatio = visual.cpu === null || visual.cpu === undefined ? 0 : clamp01(Number(visual.cpu) / 100);
  const memRatio = visual.memory === null || visual.memory === undefined ? 0 : clamp01(Number(visual.memory) / 100);
  const outputTps = Math.max(0, Number(visual.outputTps) || 0);
  const reasonRatio = outputTps > 0 ? clamp01((Number(visual.reasonTps) || 0) / outputTps) : 0;

  drawArcGauge(context, 0, 0, outerR * 0.81, arcStart, arcStart + arcSpan, score, stateColor, palette.grid, 5);
  drawArcGauge(context, 0, 0, outerR * 0.71, arcStart, arcStart + arcSpan * 0.48, cacheRatio, palette.secondary, palette.grid, 4);
  drawArcGauge(context, 0, 0, outerR * 0.71, arcStart + arcSpan * 0.52, arcStart + arcSpan, Math.max(cpuRatio, memRatio), palette.warn, palette.grid, 4);

  // Counter-rotating reasoning turbine ring
  const blades = 16;
  const turbineRot = -elapsed * (hasTps ? 0.0004 + reasonRatio * 0.0018 + activity * 0.0008 : 0.00008);
  context.strokeStyle = reasonRatio > 0.2 ? palette.accent : palette.secondary;
  context.globalAlpha = hasTps ? 0.42 + reasonRatio * 0.45 : 0.18;
  context.lineWidth = 1.6;
  for (let b = 0; b < blades; b += 1) {
    const ba = turbineRot + (b / blades) * Math.PI * 2;
    context.beginPath();
    context.moveTo(Math.cos(ba) * outerR * 0.58, Math.sin(ba) * outerR * 0.58);
    context.lineTo(Math.cos(ba + 0.08) * outerR * 0.64, Math.sin(ba + 0.08) * outerR * 0.64);
    context.stroke();
  }

  const wavePoints = 48;
  context.strokeStyle = palette.secondary;
  context.globalAlpha = hasTps ? 0.65 + activity * 0.3 : 0.28;
  context.lineWidth = 1.8;
  context.beginPath();
  for (let i = 0; i <= wavePoints; i += 1) {
    const a = (i / wavePoints) * Math.PI * 2;
    const ripple = hasTps
      ? Math.sin(a * 6 - elapsed / 240) * (1.2 + activity * 5) + Math.cos(a * 3 + elapsed / 410) * (0.8 + activity * 2.5)
      : 0;
    const r = outerR * 0.52 + ripple;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
  context.stroke();

  context.fillStyle = hexAlpha(palette.bg, 0.92);
  context.beginPath();
  context.arc(0, 0, outerR * 0.43, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = stateColor;
  context.globalAlpha = 0.85;
  context.lineWidth = 1.5;
  context.stroke();

  context.globalAlpha = 1;
  context.fillStyle = palette.text;
  context.font = `700 ${Math.max(13, Math.round(outerR * 0.27))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(compactNum(visual.tps), 0, -outerR * 0.06);

  context.fillStyle = stateColor;
  context.font = `700 ${Math.max(8, Math.round(outerR * 0.11))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.fillText(`${Math.round(score * 100)}% LOAD`, 0, outerR * 0.16);

  const labelFont = Math.max(10, Math.round(outerR * 0.11));
  context.font = `700 ${labelFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.fillStyle = palette.secondary;
  context.fillText(`CACHE ${Math.round(cacheRatio * 100)}%`, -outerR * 0.42, outerR * 0.86);
  context.fillStyle = palette.warn;
  context.fillText(
    visual.cpu === null || visual.cpu === undefined ? "CPU N/A" : `CPU ${Math.round(cpuRatio * 100)}%`,
    outerR * 0.42,
    outerR * 0.86,
  );
  context.restore();
}

function paintSynthSkin(context, width, height, elapsed, visual, palette) {
  const activity = clamp01(visual.activity);
  const stateColor = stateToneColor(visual.stateId, palette);
  const history = Array.isArray(visual.history) ? visual.history : [];
  const hasTps = (Number(visual.tps) || 0) > 0.05;

  drawSubtleGrid(context, width, height, 22, palette.grid, 0.34);
  drawRadialGlow(context, width * 0.5, height * 0.6, width * 0.46, stateColor, hasTps ? 0.12 + activity * 0.22 : 0.05);

  const padX = Math.max(8, width * 0.025);
  const topY = Math.max(40, height * 0.14);
  const baseY = height - Math.max(26, height * 0.095);
  const plotW = width - padX * 2;
  const plotH = Math.max(30, baseY - topY);

  // Compute real 4-band token composition shares (Cached / Fresh Input / Output / Reasoning)
  const inTps = Math.max(0, Number(visual.inputTps) || 0);
  const cacheShareInput = clamp01((Number(visual.cachePercent) || 0) / 100);
  const cachedTps = inTps * cacheShareInput;
  const freshInTps = Math.max(0, inTps - cachedTps);
  const outTps = Math.max(0, Number(visual.outputTps) || 0);
  const reasonTps = Math.min(outTps, Math.max(0, Number(visual.reasonTps) || 0));
  const plainOutTps = Math.max(0, outTps - reasonTps);
  const compTotal = cachedTps + freshInTps + plainOutTps + reasonTps;

  const cBand = compTotal > 0 ? cachedTps / compTotal : 0.45;
  const iBand = compTotal > 0 ? (cachedTps + freshInTps) / compTotal : 0.72;
  const oBand = compTotal > 0 ? (cachedTps + freshInTps + plainOutTps) / compTotal : 0.9;

  const bars = 24;
  const slotW = plotW / bars;
  const barW = Math.max(4, Math.floor(slotW * 0.66));
  const segH = 4;
  const segGap = 2;
  const totalSegs = Math.max(4, Math.floor(plotH / (segH + segGap)));
  const histSlice = history.slice(-bars);
  const histMax = Math.max(10, ...histSlice.map((v) => Number(v) || 0), Number(visual.tps) || 0);

  for (let i = 0; i < bars; i += 1) {
    const sampleIdx = histSlice.length - bars + i;
    const histVal = sampleIdx >= 0 ? Math.max(0, Number(histSlice[sampleIdx]) || 0) : 0;
    const baseLevel = clamp01(histVal / histMax);
    const liveShimmer = hasTps && histVal > 0
      ? (0.5 + 0.5 * Math.sin(elapsed / 210 + i * 0.55)) * 0.08 * activity
      : 0;
    const level = clamp01(baseLevel + liveShimmer);
    const litSegs = level > 0.01 ? Math.max(1, Math.round(totalSegs * level)) : 0;
    const x = Math.round(padX + i * slotW + (slotW - barW) * 0.5);

    if (litSegs === 0) {
      // Crisp quiet baseline tick when idle — zero fake sine bounce!
      context.fillStyle = palette.grid;
      context.globalAlpha = 0.55;
      context.fillRect(x, baseY - 2, barW, 2);
      continue;
    }

    for (let s = 0; s < litSegs; s += 1) {
      const y = Math.round(baseY - (s + 1) * (segH + segGap));
      const bandRatio = (s + 0.5) / litSegs;
      context.fillStyle = bandRatio <= cBand
        ? palette.primary
        : bandRatio <= iBand
          ? palette.secondary
          : bandRatio <= oBand
            ? palette.accent
            : palette.warn;
      context.globalAlpha = 0.42 + (s / totalSegs) * 0.54;
      context.fillRect(x, y, barW, segH);
    }

    // Deterministic gravity-decay peak-hold cap
    const neighborPeak = Math.max(
      histVal,
      sampleIdx > 0 ? (Number(histSlice[sampleIdx - 1]) || 0) * 0.92 : 0,
      sampleIdx > 1 ? (Number(histSlice[sampleIdx - 2]) || 0) * 0.82 : 0,
    );
    const decayDrop = ((elapsed / 900 + i * 0.13) % 1) * 0.06;
    const peakSeg = Math.min(
      totalSegs - 1,
      Math.max(litSegs, Math.round(totalSegs * clamp01(neighborPeak / histMax - decayDrop))),
    );
    const capY = Math.round(baseY - (peakSeg + 1) * (segH + segGap));
    context.fillStyle = peakSeg > totalSegs * 0.8 ? palette.warn : palette.text;
    context.globalAlpha = 0.88;
    context.fillRect(x, capY, barW, 2);
  }

  // Carrier trace: flat calm horizon when idle, energetic harmonic carrier when crunching
  const steps = 48;
  context.save();
  context.strokeStyle = hasTps ? palette.secondary : palette.muted;
  context.globalAlpha = hasTps ? 0.82 : 0.25;
  context.lineWidth = hasTps ? 1.8 : 1;
  context.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const nx = i / steps;
    const x = padX + nx * plotW;
    const amp = hasTps ? plotH * (0.04 + activity * 0.18) : 0;
    const y = (hasTps ? topY + plotH * 0.34 : baseY - 8)
      + Math.sin(nx * Math.PI * 4 - elapsed / 240) * amp
      + Math.cos(nx * Math.PI * 9 + elapsed / 380) * amp * 0.35;
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.stroke();
  context.restore();
}

function paintWorkbenchSkin(context, width, height, elapsed, visual, assets, palette, hitTargets = null) {
  const activity = clamp01(visual.activity);
  const stateColor = stateToneColor(visual.stateId, palette);
  const pixel = Math.max(2, Math.round(Math.min(width, height) / 86));
  const hasTps = (Number(visual.tps) || 0) > 0;

  drawSubtleGrid(context, width, height, pixel * 6, palette.grid, 0.45);
  drawRadialGlow(context, width * 0.25, height * 0.48, Math.min(width, height) * 0.62, stateColor, hasTps ? 0.16 + activity * 0.26 : 0.08);

  if (visual.scope === "fleet" && Array.isArray(visual.nodes) && visual.nodes.length > 0) {
    paintFleetWorkbench(context, width, height, elapsed, visual, assets?.fleetWorkstation, pixel, palette, hitTargets);
    return;
  }

  const spriteSize = Math.round(Math.min(height * 1.25, width * 0.45));
  const spriteX = Math.round(Math.max(6, width * 0.02));
  const spriteY = Math.round((height - spriteSize) / 2 + (hasTps ? Math.sin(elapsed / 1700) * (0.4 + activity * 0.9) : 0));
  if (Array.isArray(hitTargets) && visual.scope === "host") {
    hitTargets.push({ kind: "hub", name: "FLEET", x: spriteX + spriteSize * 0.5, y: spriteY + spriteSize * 0.5, r: spriteSize * 0.36 });
  }
  const workstation = assets?.operatorWorkbench;

  if (workstation) {
    context.imageSmoothingEnabled = false;
    context.drawImage(workstation, spriteX, spriteY, spriteSize, spriteSize);
  } else {
    context.fillStyle = "#101c22";
    context.fillRect(Math.round(spriteX + spriteSize * 0.52), Math.round(spriteY + spriteSize * 0.22), Math.round(spriteSize * 0.28), Math.round(spriteSize * 0.2));
  }

  const sx = spriteX + spriteSize * 0.56;
  const sy = spriteY + spriteSize * 0.205;
  const sw = spriteSize * 0.225;
  const sh = spriteSize * 0.205;
  drawRadialGlow(context, sx + sw * 0.5, sy + sh * 0.5, sw * 1.4, palette.secondary, hasTps ? 0.18 + activity * 0.25 : 0.08);

  const pulse = 0.55 + 0.45 * Math.sin(elapsed / Math.max(190, 640 - activity * 330));
  context.fillStyle = palette.bg;
  context.fillRect(sx, sy, sw, sh);
  const rows = hasTps ? 4 + Math.round(activity * 4) : 2;
  for (let row = 0; row < rows; row += 1) {
    const wf = hasTps ? 0.28 + ((row * 37 % 10) / 16) * (0.45 + activity * 0.25) : 0.22;
    context.fillStyle = row % 3 === 0 ? palette.secondary : row % 3 === 1 ? palette.primary : palette.accent;
    context.globalAlpha = hasTps ? 0.5 + pulse * 0.3 : 0.28;
    context.fillRect(Math.round(sx + pixel * 1.6), Math.round(sy + pixel * (1.5 + row * 2.1)), Math.max(pixel, Math.round(sw * wf)), Math.max(1, Math.round(pixel * 0.72)));
  }

  if (hasTps) {
    const emitterX = Math.min(width * 0.58, spriteX + spriteSize * 0.78);
    const emitterY = spriteY + spriteSize * 0.36;
    const travel = Math.max(pixel * 10, width - pixel * 4 - emitterX);
    const count = Math.round(16 + clamp01(visual.taskDensity) * 110 + clamp01(visual.parallel) * 40);
    const flowCount = Math.max(1, Math.min(4, Math.round(visual.clusterCount || 1)));
    const travelMs = Math.max(760, Number(visual.travelMs) || 3000);
    const spread = height * (0.12 + activity * 0.36);
    const colors = resolveStreamColors(visual, palette);

    for (let i = 0; i < count; i += 1) {
      const duration = travelMs * (0.82 + (i % 7) * 0.055);
      const phase = loadParticlePhase(elapsed, duration, ((i * 0.618) % 1));
      const x = emitterX + travel * phase;
      const band = i % flowCount;
      const bandY = (band - (flowCount - 1) / 2) * spread * (0.34 / Math.max(1, flowCount - 1));
      const wave = Math.sin(elapsed / (230 + (i % 5) * 47) + i) * pixel * (0.8 + activity * 2.5);
      const y = emitterY + bandY + wave;
      const tail = Math.round(pixel * (2 + (Number(visual.tempo) || 0.5) * 1.6));
      context.fillStyle = colors[i % colors.length];
      context.globalAlpha = Math.min(0.95, 0.38 + activity * 0.5) * Math.sin(Math.PI * phase);
      context.fillRect(Math.round(x - tail), Math.round(y), tail + pixel, pixel);
    }
  }

  context.globalAlpha = 0.45;
  context.fillStyle = stateColor;
  context.fillRect(0, Math.round(height * 0.88), width, 1);
}

function paintFleetWorkbench(context, width, height, elapsed, visual, workstation, pixel, palette, hitTargets = null) {
  const nodes = visual.nodes.slice(0, 6);
  const cols = nodes.length <= 3 ? nodes.length : Math.ceil(nodes.length / 2);
  const rows = nodes.length <= 3 ? 1 : 2;
  const topSafe = Math.max(34, height * 0.115);
  const bottomSafe = Math.max(28, height * 0.1);
  const safeH = Math.max(120, height - topSafe - bottomSafe);
  const size = rows === 1
    ? Math.min(116, safeH * 0.58, width * 0.27)
    : Math.min(56, safeH * 0.33, width * 0.17);

  const positions = nodes.map((node, index) => {
    const row = rows === 1 ? 0 : index < cols ? 0 : 1;
    const rowCount = rows === 1 ? nodes.length : row === 0 ? cols : nodes.length - cols;
    const col = row === 0 ? index : index - cols;
    return {
      x: width * (0.075 + (col + 0.5) * 0.85 / Math.max(1, rowCount)),
      y: topSafe + (rows === 1 ? safeH * 0.42 : row === 0 ? safeH * 0.26 : safeH * 0.72),
      node,
    };
  });

  if (Array.isArray(hitTargets)) {
    for (const pos of positions) {
      const id = pos.node.machineId || (String(pos.node.id || "").startsWith("group-") ? null : pos.node.id);
      if (id) hitTargets.push({ kind: "machine", machineId: id, name: pos.node.name, x: pos.x, y: pos.y, r: size * 0.62 });
    }
  }

  // Inter-workstation bus: packets ONLY fly when at least one endpoint has real TPS > 0!
  for (let i = 0; i < positions.length - 1; i += 1) {
    const a = positions[i];
    const b = positions[i + 1];
    const busTps = (Number(a.node.tps) || 0) + (Number(b.node.tps) || 0);
    const busActive = busTps > 0;

    context.save();
    context.strokeStyle = busActive ? palette.secondary : palette.muted;
    context.globalAlpha = busActive ? 0.68 : 0.22;
    context.lineWidth = busActive ? 1.8 : 1;
    context.setLineDash([4, 4]);
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.stroke();
    context.setLineDash([]);

    if (busActive) {
      const colors = resolveStreamColors({ harnesses: a.node.harnesses || b.node.harnesses }, palette);
      const packetCount = Math.max(2, Math.min(5, Math.round(2 + Math.sqrt(busTps / 15_000) * 3)));
      const cycleMs = Math.max(950, 2400 - Math.min(1300, Math.sqrt(busTps / 20_000) * 1300));
      for (let p = 0; p < packetCount; p += 1) {
        const phase = loadParticlePhase(elapsed, cycleMs, p / packetCount + i * 0.21);
        const px = a.x + (b.x - a.x) * phase;
        const py = a.y + (b.y - a.y) * phase;
        context.fillStyle = colors[p % colors.length];
        context.globalAlpha = 0.95 * Math.sin(Math.PI * phase);
        context.fillRect(Math.round(px - 2.5), Math.round(py - 2.5), 5, 5);
      }
    }
    context.restore();
  }

  for (let i = 0; i < positions.length; i += 1) {
    const { x, y, node } = positions[i];
    const isWaiting = node.petState === "waiting" && node.status === "live";
    const foraging = node.status === "live" && (Number(node.tps) || 0) > 0;
    const standby = node.status === "live" && !foraging && (Number(node.sessions) || 0) > 0;
    const tone = node.status === "error" || node.petState === "failed"
      ? palette.danger
      : isWaiting || node.status === "stale"
        ? palette.warn
        : foraging
          ? palette.primary
          : standby
            ? palette.secondary
            : palette.muted;
    if (foraging || isWaiting) drawRadialGlow(context, x, y, size * 1.18, tone, 0.22);
    context.save();
    context.fillStyle = palette.bg;
    context.globalAlpha = 0.88;
    context.fillRect(Math.round(x - size * 0.48), Math.round(y - size * 0.46), Math.round(size * 0.96), Math.round(size * 0.9));
    if (workstation) {
      context.globalAlpha = node.status === "live" ? (foraging ? 0.98 : 0.76) : 0.55;
      context.imageSmoothingEnabled = false;
      context.drawImage(workstation, Math.round(x - size / 2), Math.round(y - size / 2), size, size);
    }
    context.globalAlpha = node.status === "live" ? 0.92 : 0.65;
    context.strokeStyle = tone;
    context.lineWidth = isWaiting || foraging ? 1.7 : 1.2;
    context.strokeRect(Math.round(x - size * 0.48), Math.round(y - size * 0.46), Math.round(size * 0.96), Math.round(size * 0.9));

    const nameSize = Math.max(10, Math.round(size * 0.118));
    context.globalAlpha = 0.96;
    context.fillStyle = palette.text;
    context.font = `700 ${nameSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    context.textAlign = "center";
    context.textBaseline = "top";
    context.fillText(String(node.name || "Node"), x, y + size * 0.53);

    const subSize = Math.max(9.5, nameSize - 0.5);
    context.fillStyle = tone;
    context.font = `700 ${subSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const subLabel = isWaiting
      ? "NEEDS INPUT"
      : foraging
        ? `${compactNum(node.tps)} TPS`
        : standby
          ? `STANDBY ×${node.sessions}`
          : (node.status?.toUpperCase() || "IDLE");
    context.fillText(subLabel, x, y + size * 0.53 + nameSize + 3);

    if (rows === 1) {
      const barW = Math.round(size * 0.72);
      const barY = Math.round(y + size * 0.53 + nameSize + subSize + 8);
      context.fillStyle = palette.grid;
      context.globalAlpha = 0.55;
      context.fillRect(Math.round(x - barW * 0.5), barY, barW, 3);
      if (foraging || standby || isWaiting) {
        context.fillStyle = tone;
        context.globalAlpha = 0.92;
        const fillRatio = isWaiting ? 1 : foraging ? Math.max(0.12, clamp01(node.intensity)) : 0.22;
        context.fillRect(Math.round(x - barW * 0.5), barY, Math.max(3, Math.round(barW * fillRatio)), 3);
      }
    }
    context.restore();
  }
}

function resolveStreamColors(visual, palette) {
  if (visual?.harnesses && typeof visual.harnesses === "object") {
    const list = Object.entries(visual.harnesses)
      .filter(([, m]) => (Number(m?.tps) || 0) > 0 || (Number(m?.activeSessions) || 0) > 0)
      .map(([k]) => harnessPresentation(k).color);
    if (list.length > 0) return list;
  }
  return [palette.primary, palette.secondary, palette.accent];
}

function stateToneColor(stateId, palette) {
  if (stateId === "constrained") return palette.danger;
  if (stateId === "heavy") return palette.warn;
  if (stateId === "active") return palette.primary;
  return palette.secondary;
}

function drawArcGauge(context, cx, cy, r, start, end, ratio, color, trackColor, width) {
  context.save();
  context.lineCap = "round";
  context.lineWidth = width;
  context.strokeStyle = trackColor;
  context.globalAlpha = 0.5;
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
  context.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = rotation + (i / 6) * Math.PI * 2;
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
  const clean = String(hex || "#38bdf8").replace("#", "");
  if (clean.length !== 6) return `rgba(56, 189, 248, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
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
