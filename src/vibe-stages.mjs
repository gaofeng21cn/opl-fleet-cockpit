import { harnessPresentation } from "./themes.mjs";
import { loadParticlePhase } from "./load-model.mjs";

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

  const activity = clamp01(visual.activity);
  const stateColor = stateToneColor(visual.stateId, palette);
  const localHour = Number.isFinite(Number(visual.localHour)) ? Number(visual.localHour) : 12;
  const isNight = localHour >= 21 || localHour < 7;
  const isTwilight = !isNight && (localHour >= 18 || localHour < 9);
  const cx = width * 0.5;
  const cy = height * 0.5;
  const baseY = height * 0.8;
  const radiusX = Math.min(width * 0.42, height * 0.56);
  const radiusY = radiusX * 0.23;

  drawSubtleGrid(context, width, height, 24, palette.grid, isNight ? 0.24 : 0.4);

  if (isNight) {
    // Cozy late-night desk-lamp cone + twinkling micro-starfield in upper sky
    const lamp = context.createRadialGradient(cx, height * 0.08, 6, cx, cy * 0.92, Math.max(width, height) * 0.68);
    lamp.addColorStop(0, hexAlpha(palette.warn, 0.16));
    lamp.addColorStop(0.45, hexAlpha(stateColor, 0.12 + activity * 0.12));
    lamp.addColorStop(1, "rgba(0,0,0,0)");
    context.fillStyle = lamp;
    context.fillRect(0, 0, width, height);

    for (let i = 0; i < 20; i += 1) {
      const sx = (((i * 0.6180339) % 1) * 0.9 + 0.05) * width;
      const sy = (((i * 0.381966 + 0.17) % 1) * 0.48 + 0.06) * height;
      const twinkle = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(elapsed / (900 + (i % 5) * 320) + i * 1.9));
      context.fillStyle = i % 4 === 0 ? palette.warn : palette.text;
      context.globalAlpha = twinkle * 0.52;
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

  drawRadialGlow(context, cx, cy * 0.9, Math.min(width, height) * 0.58, stateColor, (isNight ? 0.14 : 0.18) + activity * 0.24);

  const ringCount = 3;
  for (let i = 0; i < ringCount; i += 1) {
    const phase = loadParticlePhase(elapsed, Math.max(1200, 3200 - activity * 1700), i / ringCount);
    const r = radiusX * (0.52 + phase * 0.68);
    context.save();
    context.strokeStyle = i % 2 === 0 ? stateColor : palette.secondary;
    context.globalAlpha = (1 - phase) * (0.14 + activity * 0.26);
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(cx, cy * 0.9, r, 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  context.save();
  context.translate(cx, baseY);
  const grad = context.createRadialGradient(0, 0, radiusX * 0.1, 0, 0, radiusX * 1.1);
  grad.addColorStop(0, hexAlpha(stateColor, 0.28 + activity * 0.18));
  grad.addColorStop(0.7, hexAlpha(palette.secondary, 0.08));
  grad.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = grad;
  context.beginPath();
  context.ellipse(0, 0, radiusX * 1.15, radiusY * 1.35, 0, 0, Math.PI * 2);
  context.fill();

  for (let ring = 0; ring < 3; ring += 1) {
    const scale = 0.58 + ring * 0.22;
    context.strokeStyle = ring === 1 ? palette.secondary : stateColor;
    context.globalAlpha = 0.26 + (2 - ring) * 0.16 + activity * 0.18;
    context.lineWidth = ring === 2 ? 1 : 1.5;
    context.beginPath();
    context.ellipse(0, 0, radiusX * scale, radiusY * scale, 0, 0, Math.PI * 2);
    context.stroke();
  }

  const markers = Math.max(2, Math.min(8, 2 + Math.round(activity * 6)));
  const speed = 1 / Math.max(1800, 6200 - activity * 3800);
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
  drawRadialGlow(context, cx, cy, minDim * 0.72, stateColor, 0.16 + activity * 0.26);

  const hubRadius = Math.max(25, Math.min(34, minDim * 0.132));
  const nodeR = Math.max(17, Math.min(22, minDim * 0.088));
  const orbitRx = Math.min(width * 0.385, Math.max(hubRadius + nodeR + 34, width * 0.5 - nodeR - 18));
  const orbitRy = isTriad
    ? Math.min(106, cy - topSafe - nodeR - 9, (height - bottomSafe - cy - nodeR - 20) * 1.85)
    : Math.max(hubRadius * 1.38 + nodeR + 22, Math.min(cy - topSafe - nodeR - 8, height - bottomSafe - cy - nodeR - 22));

  const nodePositions = nodes.map((node, index) => {
    const angle = -Math.PI / 2 + (index / Math.max(1, nodes.length)) * Math.PI * 2;
    const bob = Math.sin(elapsed / 1400 + index * 1.4) * (0.9 + activity * 1.5);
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

  // Curved bee flight corridors trimmed to node perimeters
  for (let i = 0; i < nodePositions.length; i += 1) {
    const target = nodePositions[i];
    const active = target.active;
    const dx = target.x - cx;
    const dy = target.y - cy;
    const dist = Math.hypot(dx, dy) || 1;
    const sx = cx + (dx / dist) * (hubRadius + 6);
    const sy = cy + (dy / dist) * (hubRadius + 6);
    const ex = target.x - (dx / dist) * (nodeR + 4);
    const ey = target.y - (dy / dist) * (nodeR + 4);
    const ctrlOffset = ((i % 2 === 0 ? 1 : -1) * 16) + Math.sin(elapsed / 2200 + i) * 5;
    const midX = (sx + ex) * 0.5 - Math.sin(target.angle) * ctrlOffset;
    const midY = (sy + ey) * 0.5 + Math.cos(target.angle) * ctrlOffset;

    context.save();
    context.strokeStyle = active ? target.color : palette.muted;
    context.globalAlpha = active ? 0.28 + target.intensity * 0.38 : 0.16;
    context.lineWidth = active ? 1.5 : 1;
    context.setLineDash([4, 5]);
    context.beginPath();
    context.moveTo(sx, sy);
    context.quadraticCurveTo(midX, midY, ex, ey);
    context.stroke();
    context.setLineDash([]);
    context.restore();

    const beeCount = active
      ? Math.max(2, Math.min(10, Math.round(2 + target.intensity * 8)))
      : 1;
    const cycleMs = active
      ? Math.max(900, 2700 - target.intensity * 1600)
      : 5800;

    for (let b = 0; b < beeCount; b += 1) {
      const phase = loadParticlePhase(elapsed, cycleMs * (1 + (b % 3) * 0.11), b / beeCount + i * 0.19);
      const outbound = b % 2 === 0;
      const t = outbound ? phase : 1 - phase;
      const pos = quadBezierPoint(sx, sy, midX, midY, ex, ey, t);
      const prevT = Math.max(0, Math.min(1, t + (outbound ? -0.06 : 0.06)));
      const tail = quadBezierPoint(sx, sy, midX, midY, ex, ey, prevT);
      const alpha = active
        ? Math.min(0.95, 0.4 + target.intensity * 0.55) * Math.sin(Math.PI * phase)
        : 0.25 * Math.sin(Math.PI * phase);

      context.save();
      context.strokeStyle = target.color;
      context.globalAlpha = alpha * 0.58;
      context.lineWidth = active ? 2.2 : 1.4;
      context.beginPath();
      context.moveTo(tail.x, tail.y);
      context.lineTo(pos.x, pos.y);
      context.stroke();

      context.fillStyle = b % 3 === 0 ? "#ffffff" : target.color;
      context.globalAlpha = Math.min(1, alpha + 0.15);
      const beeR = active && b % 3 === 0 ? 2.8 : 2.1;
      context.beginPath();
      context.arc(pos.x, pos.y, beeR, 0, Math.PI * 2);
      context.fill();
      context.restore();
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

function resolveHiveTargets(visual, palette) {
  if (visual.scope === "fleet" && Array.isArray(visual.nodes) && visual.nodes.length > 0) {
    return visual.nodes.map((node, index) => {
      const working = node.status === "live" && (Number(node.tps || 0) > 0 || Number(node.sessions || 0) > 0);
      const tone = node.status === "error"
        ? palette.danger
        : node.status === "stale"
          ? palette.warn
          : working
            ? (index % 2 === 0 ? palette.primary : palette.secondary)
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
        sub: node.tps > 0 ? compactNum(node.tps) : (node.sessions > 0 ? `${node.sessions} sess` : (node.status?.toUpperCase() || "IDLE")),
        color: tone,
        active: working,
        intensity: clamp01(node.intensity),
        sessions: Number(node.sessions) || 0,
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
      const tps = Number(metrics?.tps) || 0;
      const sessions = Number(metrics?.activeSessions) || 0;
      return {
        machineId: null,
        label: meta.label,
        sub: tps > 0 ? compactNum(tps) : `${sessions} sess`,
        color: meta.color,
        active: tps > 0 || sessions > 0,
        intensity: clamp01(Math.max(0.22, tps / totalTps)),
        sessions,
        satellites: [],
      };
    });
  }

  const channels = [
    { key: "INPUT", val: Number(visual.inputTps) || 0, color: palette.secondary },
    { key: "CACHE", val: Number(visual.cachePercent) || 0, unit: "%", color: palette.primary },
    { key: "OUTPUT", val: Number(visual.outputTps) || 0, color: palette.accent },
    { key: "REASON", val: Number(visual.reasonTps) || 0, color: palette.warn },
  ];
  const active = clamp01(visual.activity) > 0.04;
  return channels.map((ch) => ({
    machineId: null,
    label: ch.key,
    sub: ch.unit === "%" ? `${Math.round(ch.val)}%` : compactNum(ch.val),
    color: ch.color,
    active: active && ch.val > 0,
    intensity: active ? clamp01(0.25 + clamp01(visual.activity) * 0.75) : 0,
    sessions: 0,
    satellites: [],
  }));
}

function drawHiveNode(context, node, radius, elapsed, palette) {
  context.save();
  if (node.active) {
    drawRadialGlow(context, node.x, node.y, radius * 2.1, node.color, 0.16 + node.intensity * 0.22);
  }

  // Dual-ring worker bee / harness satellites orbiting each machine node
  const satellites = Array.isArray(node.satellites) ? node.satellites : [];
  if (satellites.length > 0) {
    const satOrbitR = radius + 6.5;
    context.strokeStyle = palette.muted;
    context.globalAlpha = 0.2;
    context.lineWidth = 1;
    context.setLineDash([2, 4]);
    context.beginPath();
    context.arc(node.x, node.y, satOrbitR, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);

    const angularSpeed = 0.00055 + node.intensity * 0.0014;
    for (let s = 0; s < satellites.length; s += 1) {
      const sat = satellites[s];
      const angle = elapsed * angularSpeed + (s / satellites.length) * Math.PI * 2 + node.angle;
      const sx = node.x + Math.cos(angle) * satOrbitR;
      const sy = node.y + Math.sin(angle) * satOrbitR;
      context.fillStyle = sat.color;
      context.globalAlpha = 0.34;
      context.beginPath();
      context.arc(sx, sy, 4.6, 0, Math.PI * 2);
      context.fill();

      context.globalAlpha = 0.96;
      context.beginPath();
      context.arc(sx, sy, 2.5, 0, Math.PI * 2);
      context.fill();
    }
  }

  context.fillStyle = palette.bg;
  context.strokeStyle = node.active ? node.color : palette.muted;
  context.globalAlpha = node.active ? 0.96 : 0.55;
  context.lineWidth = node.active ? 1.8 : 1;
  drawHexPath(context, node.x, node.y, radius, Math.PI / 6);
  context.fill();
  context.stroke();

  if (node.active) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsed / 320 + node.angle);
    context.strokeStyle = node.color;
    context.globalAlpha = 0.24 + pulse * 0.4;
    context.lineWidth = 1;
    drawHexPath(context, node.x, node.y, radius + 3.2, Math.PI / 6);
    context.stroke();
  }

  // Crisp rate / session count inside hex (scaled so `2 sess` never clips)
  const subText = String(node.sub || "");
  const subScale = subText.length > 5 ? 0.38 : subText.length > 4 ? 0.43 : 0.52;
  context.globalAlpha = node.active ? 1 : 0.82;
  context.fillStyle = node.active ? node.color : palette.muted;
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
  const pillY = node.y + radius + (satellites.length > 0 ? 5.5 : 3.5);
  context.globalAlpha = 0.86;
  context.fillStyle = palette.bg;
  context.fillRect(Math.round(node.x - pillW * 0.5), Math.round(pillY), Math.round(pillW), Math.round(pillH));
  context.globalAlpha = node.active ? 0.96 : 0.68;
  context.fillStyle = palette.text;
  context.textBaseline = "top";
  context.fillText(node.label, node.x, pillY + 2.5);
  context.restore();
}

function drawCentralHive(context, cx, cy, radius, elapsed, visual, stateColor, palette) {
  const activity = clamp01(visual.activity);
  const pulse = 0.5 + 0.5 * Math.sin(elapsed / Math.max(220, 760 - activity * 440));
  const rotation = elapsed * (0.00018 + activity * 0.0006);

  context.save();
  context.strokeStyle = palette.secondary;
  context.globalAlpha = 0.3 + activity * 0.35;
  context.lineWidth = 1.5;
  context.beginPath();
  context.arc(cx, cy, radius * 1.24, rotation, rotation + Math.PI * 1.25);
  context.stroke();
  context.beginPath();
  context.arc(cx, cy, radius * 1.24, rotation + Math.PI, rotation + Math.PI * 1.72);
  context.stroke();

  if (visual.overdrive) {
    const overdriveRot = -elapsed * 0.0011;
    context.strokeStyle = palette.warn;
    context.globalAlpha = 0.42 + pulse * 0.42;
    context.lineWidth = 1.6;
    context.setLineDash([4, 5]);
    context.beginPath();
    context.arc(cx, cy, radius * 1.38, overdriveRot, overdriveRot + Math.PI * 1.55);
    context.stroke();
    context.setLineDash([]);
  }

  // Opaque backdrop first so lines never bleed through center typography
  context.fillStyle = palette.bg;
  drawHexPath(context, cx, cy, radius, 0);
  context.fill();

  context.fillStyle = hexAlpha(stateColor, 0.12 + pulse * 0.08);
  context.strokeStyle = stateColor;
  context.globalAlpha = 0.98;
  context.lineWidth = 2.2;
  drawHexPath(context, cx, cy, radius, 0);
  context.fill();
  context.stroke();

  drawHexPath(context, cx, cy, radius * 0.78, 0);
  context.globalAlpha = 0.35 + pulse * 0.35;
  context.lineWidth = 1;
  context.stroke();

  context.globalAlpha = 1;
  context.fillStyle = palette.text;
  context.font = `700 ${Math.max(11, Math.round(radius * 0.42))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(compactNum(visual.tps), cx, cy - radius * 0.14);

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

  drawSubtleGrid(context, width, height, 26, palette.grid, 0.3);
  drawRadialGlow(context, cx, cy, outerR * 1.65, stateColor, 0.14 + activity * 0.26);

  // 270-degree top-heavy arc compass (leaves bottom 90° clear for CPU & CACHE readouts)
  const arcStart = Math.PI * 0.75;
  const arcSpan = Math.PI * 1.5;
  const tickCount = 36;
  const pulseShift = (elapsed * (0.0002 + activity * 0.0008)) % (Math.PI * 2);

  context.save();
  context.translate(cx, cy);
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

  // Outer-inner instrument arcs mapped cleanly along the 270° gauge
  drawArcGauge(context, 0, 0, outerR * 0.81, arcStart, arcStart + arcSpan, score, stateColor, palette.grid, 5);
  drawArcGauge(context, 0, 0, outerR * 0.71, arcStart, arcStart + arcSpan * 0.48, cacheRatio, palette.secondary, palette.grid, 4);
  drawArcGauge(context, 0, 0, outerR * 0.71, arcStart + arcSpan * 0.52, arcStart + arcSpan, Math.max(cpuRatio, memRatio), palette.warn, palette.grid, 4);

  const wavePoints = 48;
  context.strokeStyle = palette.secondary;
  context.globalAlpha = 0.65 + activity * 0.3;
  context.lineWidth = 1.8;
  context.beginPath();
  for (let i = 0; i <= wavePoints; i += 1) {
    const a = (i / wavePoints) * Math.PI * 2;
    const ripple = Math.sin(a * 6 - elapsed / 240) * (1.2 + activity * 5)
      + Math.cos(a * 3 + elapsed / 410) * (0.8 + activity * 2.5);
    const r = outerR * 0.54 + ripple;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
  context.stroke();

  context.fillStyle = hexAlpha(palette.bg, 0.9);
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

  // Cleanly positioned in open bottom 90° wedge (no tick overlap!)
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

  drawSubtleGrid(context, width, height, 22, palette.grid, 0.34);
  drawRadialGlow(context, width * 0.5, height * 0.6, width * 0.46, stateColor, 0.1 + activity * 0.2);

  const padX = Math.max(8, width * 0.025);
  const topY = Math.max(40, height * 0.14);
  const baseY = height - Math.max(26, height * 0.095);
  const plotW = width - padX * 2;
  const plotH = Math.max(30, baseY - topY);

  const bars = 24;
  const slotW = plotW / bars;
  const barW = Math.max(4, Math.floor(slotW * 0.64));
  const segH = 4;
  const segGap = 2;
  const histSlice = history.slice(-bars);
  const histMax = Math.max(1, ...histSlice.map((v) => Number(v) || 0), Number(visual.tps) || 1);

  for (let i = 0; i < bars; i += 1) {
    const histVal = histSlice.length
      ? Number(histSlice[Math.min(histSlice.length - 1, Math.floor((i / bars) * histSlice.length))]) || 0
      : 0;
    const baseLevel = clamp01(histVal / histMax);
    const wave = 0.5 + 0.5 * Math.sin(elapsed / 260 + i * 0.42);
    const liveLevel = clamp01(baseLevel * 0.55 + activity * (0.25 + wave * 0.55));
    const level = Math.max(0.06, liveLevel);
    const totalSegs = Math.max(4, Math.floor(plotH / (segH + segGap)));
    const litSegs = Math.max(1, Math.round(totalSegs * level));
    const x = Math.round(padX + i * slotW + (slotW - barW) * 0.5);

    for (let s = 0; s < litSegs; s += 1) {
      const y = Math.round(baseY - (s + 1) * (segH + segGap));
      const ratio = s / totalSegs;
      context.fillStyle = ratio > 0.78 ? palette.danger : ratio > 0.55 ? palette.warn : i % 3 === 0 ? palette.secondary : palette.primary;
      context.globalAlpha = 0.35 + ratio * 0.58;
      context.fillRect(x, y, barW, segH);
    }

    const capSeg = Math.min(totalSegs - 1, litSegs + 1);
    const capY = Math.round(baseY - (capSeg + 1) * (segH + segGap));
    context.fillStyle = palette.text;
    context.globalAlpha = 0.78;
    context.fillRect(x, capY, barW, 2);
  }

  const steps = 48;
  context.save();
  context.strokeStyle = palette.secondary;
  context.globalAlpha = 0.85;
  context.lineWidth = 2;
  context.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const nx = i / steps;
    const x = padX + nx * plotW;
    const amp = plotH * (0.08 + activity * 0.22);
    const y = topY + plotH * 0.38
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

  drawSubtleGrid(context, width, height, pixel * 6, palette.grid, 0.45);
  drawRadialGlow(context, width * 0.25, height * 0.48, Math.min(width, height) * 0.62, stateColor, 0.16 + activity * 0.26);

  if (visual.scope === "fleet" && Array.isArray(visual.nodes) && visual.nodes.length > 0) {
    paintFleetWorkbench(context, width, height, elapsed, visual, assets?.fleetWorkstation, pixel, palette, hitTargets);
    return;
  }

  const spriteSize = Math.round(Math.min(height * 1.25, width * 0.45));
  const spriteX = Math.round(Math.max(6, width * 0.02));
  const spriteY = Math.round((height - spriteSize) / 2 + Math.sin(elapsed / 1700) * (0.4 + activity * 0.9));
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
  drawRadialGlow(context, sx + sw * 0.5, sy + sh * 0.5, sw * 1.4, palette.secondary, 0.18 + activity * 0.25);

  const pulse = 0.55 + 0.45 * Math.sin(elapsed / Math.max(190, 640 - activity * 330));
  context.fillStyle = palette.bg;
  context.fillRect(sx, sy, sw, sh);
  const rows = 4 + Math.round(activity * 4);
  for (let row = 0; row < rows; row += 1) {
    const wf = 0.28 + ((row * 37 % 10) / 16) * (0.45 + activity * 0.25);
    context.fillStyle = row % 3 === 0 ? palette.secondary : row % 3 === 1 ? palette.primary : palette.accent;
    context.globalAlpha = 0.5 + pulse * 0.3;
    context.fillRect(Math.round(sx + pixel * 1.6), Math.round(sy + pixel * (1.5 + row * 2.1)), Math.max(pixel, Math.round(sw * wf)), Math.max(1, Math.round(pixel * 0.72)));
  }

  const emitterX = Math.min(width * 0.58, spriteX + spriteSize * 0.78);
  const emitterY = spriteY + spriteSize * 0.36;
  const travel = Math.max(pixel * 10, width - pixel * 4 - emitterX);
  const count = Math.round(24 + clamp01(visual.taskDensity) * 110 + clamp01(visual.parallel) * 40);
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

  // Glowing links with moving work packets between workstations
  for (let i = 0; i < positions.length - 1; i += 1) {
    const a = positions[i];
    const b = positions[i + 1];
    context.save();
    context.strokeStyle = palette.secondary;
    context.globalAlpha = 0.72;
    context.lineWidth = 1.8;
    context.setLineDash([4, 4]);
    context.beginPath();
    context.moveTo(a.x, a.y);
    context.lineTo(b.x, b.y);
    context.stroke();
    context.setLineDash([]);

    for (let p = 0; p < 3; p += 1) {
      const phase = loadParticlePhase(elapsed, 2200, p / 3 + i * 0.21);
      const px = a.x + (b.x - a.x) * phase;
      const py = a.y + (b.y - a.y) * phase;
      context.fillStyle = palette.primary;
      context.globalAlpha = 0.95 * Math.sin(Math.PI * phase);
      context.fillRect(Math.round(px - 2.5), Math.round(py - 2.5), 5, 5);
    }
    context.restore();
  }

  for (let i = 0; i < positions.length; i += 1) {
    const { x, y, node } = positions[i];
    const active = node.status === "live" && (node.tps > 0 || node.sessions > 0);
    const tone = node.status === "error" ? palette.danger : node.status === "stale" ? palette.warn : active ? palette.primary : palette.muted;
    if (active) drawRadialGlow(context, x, y, size * 1.18, tone, 0.22);
    context.save();
    context.fillStyle = palette.bg;
    context.globalAlpha = 0.88;
    context.fillRect(Math.round(x - size * 0.48), Math.round(y - size * 0.46), Math.round(size * 0.96), Math.round(size * 0.9));
    if (workstation) {
      context.globalAlpha = node.status === "live" ? 0.96 : 0.68;
      context.imageSmoothingEnabled = false;
      context.drawImage(workstation, Math.round(x - size / 2), Math.round(y - size / 2), size, size);
    }
    context.globalAlpha = node.status === "live" ? 0.9 : 0.68;
    context.strokeStyle = tone;
    context.lineWidth = 1.4;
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
    context.fillText(node.tps > 0 ? `${compactNum(node.tps)} TPS` : (node.status?.toUpperCase() || "IDLE"), x, y + size * 0.53 + nameSize + 3);

    if (rows === 1) {
      const barW = Math.round(size * 0.72);
      const barY = Math.round(y + size * 0.53 + nameSize + subSize + 8);
      context.fillStyle = palette.grid;
      context.globalAlpha = 0.55;
      context.fillRect(Math.round(x - barW * 0.5), barY, barW, 3);
      context.fillStyle = tone;
      context.globalAlpha = active ? 0.92 : 0.45;
      context.fillRect(Math.round(x - barW * 0.5), barY, Math.max(3, Math.round(barW * Math.max(0.08, clamp01(node.intensity)))), 3);
    }
    context.restore();
  }
}

function resolveStreamColors(visual, palette) {
  if (visual.harnesses && typeof visual.harnesses === "object") {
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
