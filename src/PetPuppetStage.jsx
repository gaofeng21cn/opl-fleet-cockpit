import React, { useEffect, useRef, useState } from "react";
import { shouldReducePetMotion } from "./pet-display.mjs";
import { normalizePetTimelineState } from "./pet-motion.mjs";
import { samplePuppetPose } from "./pet-puppet-math.mjs";

const PUPPET_ASSET_CACHE = new Map();

function buildShadedFarAtlas(image) {
  if (typeof document === "undefined") return image;
  const w = image.naturalWidth || image.width || 0;
  const h = image.naturalHeight || image.height || 0;
  if (w < 4 || h < 4) return image;
  try {
    const offscreen = document.createElement("canvas");
    offscreen.width = w;
    offscreen.height = h;
    const octx = offscreen.getContext("2d");
    if (!octx) return image;
    octx.drawImage(image, 0, 0);
    octx.globalCompositeOperation = "source-atop";
    octx.fillStyle = "rgba(14, 12, 22, 0.22)";
    octx.fillRect(0, 0, w, h);
    return offscreen;
  } catch {
    return image;
  }
}

function loadPuppetBundle(rigUrl, atlasUrl) {
  const key = `${rigUrl}|${atlasUrl}`;
  let promise = PUPPET_ASSET_CACHE.get(key);
  if (promise) return promise;

  promise = Promise.all([
    fetch(rigUrl).then((resp) => {
      if (!resp.ok) throw new Error(`Failed to load puppet rig (${resp.status})`);
      return resp.json();
    }),
    new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load puppet atlas: ${atlasUrl}`));
      img.src = atlasUrl;
    }),
  ]).then(([rig, image]) => ({
    rig,
    image,
    darkImage: buildShadedFarAtlas(image),
  })).catch((err) => {
    PUPPET_ASSET_CACHE.delete(key);
    throw err;
  });

  PUPPET_ASSET_CACHE.set(key, promise);
  return promise;
}

function lerp(a, b, k) {
  return a + (b - a) * k;
}

function clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function drawRigPart(ctx, image, part, x, y, scale, rotRad, scaleX = 1, scaleY = 1) {
  if (!part) return;
  ctx.save();
  ctx.translate(x, y);
  if (rotRad) ctx.rotate(rotRad);
  ctx.scale(scale * scaleX, scale * scaleY);
  const dx = -part.w * part.pivotX;
  const dy = -part.h * part.pivotY;
  ctx.drawImage(image, part.x, part.y, part.w, part.h, dx, dy, part.w, part.h);
  ctx.restore();
}

function drawRadialGlow(ctx, x, y, radius, rgb, alpha) {
  if (alpha <= 0.01 || radius <= 1) return;
  const grad = ctx.createRadialGradient(x, y, radius * 0.08, x, y, radius);
  grad.addColorStop(0, `rgba(${rgb}, ${alpha.toFixed(3)})`);
  grad.addColorStop(0.45, `rgba(${rgb}, ${(alpha * 0.42).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function drawLensOpticGlint(ctx, x, y, radius, gazeX, gazeY, alpha) {
  if (alpha <= 0.02) return;
  const gx = x + (gazeX || 0) * radius * 0.24 - radius * 0.22;
  const gy = y + (gazeY || 0) * radius * 0.20 - radius * 0.24;
  ctx.fillStyle = `rgba(232, 252, 255, ${Math.min(0.85, alpha).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(gx, gy, Math.max(1.8, radius * 0.15), 0, Math.PI * 2);
  ctx.fill();
}

function paintSleepZzz(ctx, headX, headY, phase) {
  if (phase < 0) return;
  ctx.save();
  ctx.font = "bold 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 3; i += 1) {
    const p = (phase + i * 0.33) % 1;
    const alpha = Math.sin(p * Math.PI) * 0.72;
    if (alpha <= 0.02) continue;
    const zx = headX + 62 + Math.sin(p * Math.PI * 2 + i) * 9 + p * 24;
    const zy = headY - 88 - p * 64;
    const sc = 0.68 + p * 0.44;
    ctx.save();
    ctx.translate(zx, zy);
    ctx.scale(sc, sc);
    ctx.fillStyle = `rgba(148, 218, 255, ${alpha.toFixed(3)})`;
    ctx.fillText(i === 2 ? "Z" : "z", 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

const OWL_WIND_LANES = [
  { y: 122, span: 124, speedMul: 1.05, phase: 0.08, slope: 0.08 },
  { y: 168, span: 152, speedMul: 1.22, phase: 0.41, slope: 0.06 },
  { y: 214, span: 136, speedMul: 0.94, phase: 0.73, slope: 0.09 },
  { y: 262, span: 118, speedMul: 1.14, phase: 0.27, slope: 0.05 },
  { y: 308, span: 98, speedMul: 0.88, phase: 0.62, slope: 0.04 },
];

const XUN_WIND_LANES = [
  { y: 236, span: 120, speedMul: 1.08, phase: 0.14, slope: 0.03 },
  { y: 288, span: 146, speedMul: 1.24, phase: 0.52, slope: 0.02 },
  { y: 342, span: 138, speedMul: 0.98, phase: 0.81, slope: 0.02 },
  { y: 396, span: 126, speedMul: 1.16, phase: 0.33, slope: 0.01 },
  { y: 444, span: 108, speedMul: 1.30, phase: 0.67, slope: 0.0 },
];

function drawAerodynamicSlipstream(ctx, species, elapsedSec, pose, layer = "back") {
  const intensity = clamp01(pose.windIntensity || 0);
  if (intensity <= 0.04) return;
  const rgb = pose.glowTheme?.windRgb || pose.glowTheme?.coreRgb || "120, 242, 218";
  const speed = Math.max(0.45, Number(pose.windSpeed) || 1);
  const headwind = Boolean(pose.headwindMode);
  const lanes = species === "xunxun" ? XUN_WIND_LANES : OWL_WIND_LANES;

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";

  for (let i = 0; i < lanes.length; i += 1) {
    const isFrontLane = i === 1 || i === 3;
    if ((layer === "front") !== isFrontLane) continue;
    if (!headwind && intensity < 0.55 && i === 4) continue;

    const lane = lanes[i];
    const cycle = (elapsedSec * speed * lane.speedMul * 1.35 + lane.phase) % 1;
    const env = Math.sin(cycle * Math.PI);
    const alpha = env * intensity * (isFrontLane ? (headwind ? 0.34 : 0.20) : (headwind ? 0.46 : 0.34));
    if (alpha <= 0.02) continue;

    const xHead = 16 + cycle * 246;
    const len = (42 + intensity * (headwind ? 64 : 52)) * (0.7 + 0.3 * env);
    const xTail = xHead + Math.min(lane.span, len);
    const dy = (xTail - xHead) * (headwind ? lane.slope * 1.45 : lane.slope);
    const y0 = lane.y + (species === "ledger-owl" ? (pose.rootY || 0) * 0.35 : 0);

    const grad = ctx.createLinearGradient(xHead, y0, xTail, y0 + dy);
    grad.addColorStop(0, `rgba(${rgb}, 0)`);
    grad.addColorStop(0.35, `rgba(232, 253, 255, ${(alpha * 0.95).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);

    ctx.strokeStyle = grad;
    ctx.lineWidth = headwind ? 2.4 : (intensity > 0.68 ? 2.0 : 1.5);
    ctx.beginPath();
    ctx.moveTo(xHead, y0);
    ctx.quadraticCurveTo((xHead + xTail) * 0.5, y0 + dy * 0.35 - 2.2, xTail, y0 + dy);
    ctx.stroke();
  }
  ctx.restore();
}

function drawGallopPawDust(ctx, floorY, elapsedSec, pose) {
  const intensity = clamp01(pose.windIntensity || 0);
  if (pose.stance !== "locomotion" || intensity <= 0.05) return;
  const rgb = pose.glowTheme?.windRgb || pose.glowTheme?.coreRgb || "164, 248, 228";
  const speed = Math.max(0.5, Number(pose.windSpeed) || 1);
  const stride = Number(pose.stridePhase) || 0;

  ctx.save();
  ctx.globalCompositeOperation = "lighter";

  ctx.lineCap = "round";
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 4; i += 1) {
    const p = (elapsedSec * speed * 1.7 + i * 0.25) % 1;
    const a = Math.sin(p * Math.PI) * intensity * 0.32;
    if (a <= 0.02) continue;
    const gx = 84 + p * 204;
    const glen = 16 + intensity * 18;
    ctx.strokeStyle = `rgba(${rgb}, ${a.toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(gx, floorY + 1.5);
    ctx.lineTo(gx + glen, floorY + 1.5);
    ctx.stroke();
  }

  for (let i = 0; i < 5; i += 1) {
    const p = (stride + i * 0.21) % 1;
    const a = Math.sin(p * Math.PI) * (1 - p * 0.35) * intensity * 0.44;
    if (a <= 0.02) continue;
    const px = 226 + p * 86 + (i % 2) * 7;
    const py = floorY - 4 - Math.sin(p * Math.PI * 0.85) * (14 + (i % 3) * 6);
    const r = (2.6 + p * 5.2) * (0.75 + intensity * 0.35);
    drawRadialGlow(ctx, px, py, r * 2.1, rgb, a);
    ctx.fillStyle = `rgba(238, 255, 250, ${(a * 0.75).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(px, py, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

const BODY_SMOOTH_KEYS = [
  "rootX", "rootY",
  "torsoX", "torsoY", "torsoRot", "torsoScaleX", "torsoScaleY",
  "headX", "headY", "headRot",
  "earRRot", "earLRot",
  "armRRot", "armRY", "armLRot", "armLY",
  "tailRot", "ribbonRot",
  "wingRX", "wingRRot", "wingRY", "wingLX", "wingLY", "wingLRot",
  "ledgerX", "ledgerY", "ledgerRot", "ledgerScale",
  "footRX", "footRY", "footRRot", "footLX", "footLY", "footLRot",
  "gazeX", "gazeY",
  "shadowScale", "shadowAlpha",
  "windIntensity", "windSpeed",
];

const CYCLIC_LIMB_KEYS = [
  "flightWingRRot", "flightWingLRot", "flightWingFold",
  "runLiftY", "runSpineRot",
  "runForeNearRot", "runForeFarRot", "runHindNearRot", "runHindFarRot",
];

export function PetPuppetStage({
  pet,
  rigUrl,
  atlasUrl,
  effectiveAct = null,
  timelineState = null,
  workMode = null,
  machineName = "Host",
  tps = 0,
  sessions = 0,
  harnessCount = 0,
  cpu = null,
  memory = null,
  reasonPercent = 0,
  allowPatrol = false,
  compactPatrol = false,
  paused = false,
  interactive = true,
  reduceMotion: reduceMotionProp = undefined,
  prefersReducedMotion = false,
  stateLabel = "",
  renderFallback = null,
}) {
  const hostRef = useRef(null);
  const canvasRef = useRef(null);
  const bundleRef = useRef(null);
  const smoothPoseRef = useRef(null);
  const pointerRef = useRef({ x: 0, y: 0, active: false });
  const pokedAtRef = useRef(Number.NEGATIVE_INFINITY);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const propsRef = useRef({});
  const petState = pet?.state || "idle";
  const badgeState = effectiveAct || petState;
  const resolvedState = normalizePetTimelineState(timelineState || effectiveAct || petState);
  const reduceMotion = paused || (typeof reduceMotionProp === "boolean"
    ? reduceMotionProp
    : shouldReducePetMotion(
      typeof navigator !== "undefined" ? navigator.userAgent : "",
      prefersReducedMotion,
    ));
  const useWideStage = allowPatrol && !compactPatrol;
  propsRef.current = {
    resolvedState,
    effectiveAct: badgeState,
    workMode,
    tps,
    sessions,
    harnessCount,
    cpu,
    memory,
    reasonPercent,
    allowPatrol,
    compactPatrol,
    useWideStage,
    reduceMotion,
    machineName,
    petId: pet?.id || "ledger-owl",
  };

  useEffect(() => {
    if (!rigUrl || !atlasUrl) return undefined;
    let cancelled = false;
    setFailed(false);
    loadPuppetBundle(rigUrl, atlasUrl)
      .then((bundle) => {
        if (cancelled) return;
        bundleRef.current = bundle;
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [atlasUrl, rigUrl]);

  useEffect(() => {
    if (!interactive || compactPatrol) return undefined;
    const onMove = (event) => {
      const host = hostRef.current;
      if (!host) return;
      const rect = host.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.45;
      const nx = Math.max(-1, Math.min(1, (event.clientX - cx) / Math.max(120, rect.width * 1.4)));
      const ny = Math.max(-1, Math.min(1, (event.clientY - cy) / Math.max(120, rect.height * 1.4)));
      pointerRef.current = { x: nx, y: ny, active: true };
    };
    const onLeave = () => {
      pointerRef.current.active = false;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
    };
  }, [compactPatrol, interactive]);

  useEffect(() => {
    if (!ready || !bundleRef.current) return undefined;
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let cssW = 0;
    let cssH = 0;
    let hostW = 0;
    let hostH = 0;
    let hostBottomInCanvas = 0;
    let pedestalDeskInCanvas = null;
    let pedestalTopSafeInCanvas = null;
    let hasPedestalStage = false;
    let dpr = 1;

    const syncSize = () => {
      const hostRect = host.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();
      const parentEl = host.parentElement;
      const onPedestal = Boolean(!propsRef.current.compactPatrol && parentEl?.classList?.contains("pet-stage"));
      const stageRect = onPedestal ? parentEl.getBoundingClientRect() : null;

      const nextHostW = Math.max(40, Math.round(hostRect.width));
      const nextHostH = Math.max(40, Math.round(hostRect.height));
      const nextW = Math.max(nextHostW, Math.round(canvasRect.width || nextHostW));
      const nextH = Math.max(nextHostH, Math.round(canvasRect.height || nextHostH));
      const nextBottom = canvasRect.height > 0
        ? (hostRect.bottom - canvasRect.top)
        : nextH;
      const nextDeskY = (stageRect && stageRect.height > 80 && canvasRect.height > 0)
        ? (stageRect.top - canvasRect.top) + stageRect.height * 0.756
        : null;
      const nextTopSafeY = (stageRect && stageRect.height > 80 && canvasRect.height > 0)
        ? (stageRect.top - canvasRect.top) + Math.max(32, stageRect.height * 0.102)
        : null;
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);

      if (
        nextW !== cssW
        || nextH !== cssH
        || nextHostW !== hostW
        || nextHostH !== hostH
        || Math.abs(nextBottom - hostBottomInCanvas) > 0.5
        || (nextDeskY !== null && (pedestalDeskInCanvas === null || Math.abs(nextDeskY - pedestalDeskInCanvas) > 0.5))
        || (nextDeskY === null && pedestalDeskInCanvas !== null)
        || nextDpr !== dpr
      ) {
        cssW = nextW;
        cssH = nextH;
        hostW = nextHostW;
        hostH = nextHostH;
        hostBottomInCanvas = nextBottom;
        pedestalDeskInCanvas = nextDeskY;
        pedestalTopSafeInCanvas = nextTopSafeY;
        hasPedestalStage = onPedestal;
        dpr = nextDpr;
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
    };
    syncSize();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(syncSize) : null;
    ro?.observe(host);
    ro?.observe(canvas);
    if (host.parentElement) ro?.observe(host.parentElement);

    const startedAt = performance.now();
    let lastRenderedAt = startedAt;
    let rafId = null;

    const renderFrame = (now) => {
      const p = propsRef.current;
      const minIntervalMs = p.reduceMotion ? 110 : (p.resolvedState === "sleep" ? 45 : 15);
      const sinceLast = now - lastRenderedAt;
      if (sinceLast < minIntervalMs && smoothPoseRef.current !== null) {
        if (!paused) rafId = window.requestAnimationFrame(renderFrame);
        return;
      }
      const dtSec = Math.max(0.004, Math.min(0.08, sinceLast / 1000));
      lastRenderedAt = now;

      syncSize();
      const bundle = bundleRef.current;
      if (!bundle) return;
      const { rig, image, darkImage } = bundle;
      const { joints, parts, glowAnchors, logicalWidth, logicalHeight, groundY, centerX } = rig;

      let fitScale = p.compactPatrol
        ? Math.min(hostW / logicalWidth, Math.max(28, hostH - 4) / logicalHeight) * 0.99
        : Math.min(hostW / logicalWidth, hostH / logicalHeight) * 1.04;

      let floorCanvasY = hostBottomInCanvas - (p.compactPatrol ? 2 : 5);
      if (!p.compactPatrol && pedestalDeskInCanvas !== null) {
        floorCanvasY = Math.min(cssH - 16, pedestalDeskInCanvas);
        if (pedestalTopSafeInCanvas !== null) {
          const availStageH = Math.max(80, floorCanvasY - pedestalTopSafeInCanvas);
          const maxScaleForStage = availStageH / (groundY + 18);
          fitScale = Math.min(fitScale, maxScaleForStage);
        }
      }

      const elapsedMs = now - startedAt;
      const target = samplePuppetPose(rig.species, elapsedMs, {
        state: p.resolvedState,
        effectiveAct: p.effectiveAct,
        workMode: p.workMode,
        tps: p.tps,
        sessions: p.sessions,
        harnessCount: p.harnessCount,
        cpu: p.cpu,
        memory: p.memory,
        reasonPercent: p.reasonPercent,
        reduceMotion: p.reduceMotion,
        seedKey: `${p.machineName}:${p.petId}`,
        pointerX: pointerRef.current.x,
        pointerY: pointerRef.current.y,
        pointerActive: pointerRef.current.active,
        pokedAgoMs: now - pokedAtRef.current,
      });

      if (p.compactPatrol && target.rootY < 0) {
        target.rootY *= 0.62;
      }

      if (!smoothPoseRef.current || p.reduceMotion || smoothPoseRef.current.stance !== target.stance) {
        smoothPoseRef.current = { ...target };
      } else {
        const kBody = 1 - Math.exp(-dtSec * 15.0);
        const kFast = 1 - Math.exp(-dtSec * 44.0);
        const cur = smoothPoseRef.current;
        for (const key of BODY_SMOOTH_KEYS) {
          cur[key] = lerp(cur[key] ?? target[key] ?? 0, target[key] ?? 0, kBody);
        }
        for (const key of CYCLIC_LIMB_KEYS) {
          cur[key] = lerp(cur[key] ?? target[key] ?? 0, target[key] ?? 0, kFast);
        }
        cur.stance = target.stance;
        cur.expression = target.expression;
        cur.glowTheme = target.glowTheme;
        cur.glowPulse = target.glowPulse;
        cur.sleepPhase = target.sleepPhase;
        cur.workMode = target.workMode;
        cur.headwindMode = target.headwindMode;
        cur.stridePhase = target.stridePhase;
      }
      const pose = smoothPoseRef.current;
      const isLocomotion = pose.stance === "locomotion" && (
        rig.species === "xunxun"
          ? Boolean(parts.run_torso && parts.run_fore && parts.run_hind && joints.run_torso)
          : Boolean(parts.wing_r_flight && parts.wing_l_flight && joints.wing_r_flight && joints.wing_l_flight)
      );

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      const originX = cssW * 0.5 - centerX * fitScale;
      const originY = floorCanvasY - groundY * fitScale;

      ctx.save();
      ctx.translate(originX, originY);
      ctx.scale(fitScale, fitScale);

      const cx = centerX + pose.rootX;
      const floorY = groundY;
      const elapsedSec = elapsedMs / 1000;

      const deskGlowAlpha = pose.glowTheme.intensity * (p.compactPatrol ? 0.20 : 0.40) * pose.glowPulse * pose.shadowScale;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.translate(cx, floorY + 2);
      ctx.scale(1.85, 0.36);
      drawRadialGlow(ctx, 0, 0, 72 * pose.shadowScale, pose.glowTheme.deskRgb, deskGlowAlpha);
      ctx.restore();

      if (!p.compactPatrol) {
        ctx.save();
        ctx.translate(cx, floorY + 1.5);
        ctx.scale(1.58 * pose.shadowScale, 0.32 * pose.shadowScale);
        const shGrad = ctx.createRadialGradient(0, 0, 10, 0, 0, 66);
        shGrad.addColorStop(0, `rgba(1, 4, 10, ${Math.min(0.92, pose.shadowAlpha * 1.05).toFixed(3)})`);
        shGrad.addColorStop(0.55, `rgba(2, 6, 12, ${(pose.shadowAlpha * 0.48).toFixed(3)})`);
        shGrad.addColorStop(1, "rgba(2, 6, 12, 0)");
        ctx.fillStyle = shGrad;
        ctx.beginPath();
        ctx.arc(0, 0, 66, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        if (!isLocomotion) {
          const baseFootAO = Math.max(0, Math.min(0.76, (pose.shadowAlpha - 0.32) * 1.65));
          if (baseFootAO > 0.04) {
            const feetSpec = [
              { x: joints.foot_r.x + pose.rootX + (pose.footRX || 0), lift: Math.max(0, -(pose.footRY || 0)) },
              { x: joints.foot_l.x + pose.rootX + (pose.footLX || 0), lift: Math.max(0, -(pose.footLY || 0)) },
            ];
            for (const f of feetSpec) {
              const liftAtten = Math.max(0.18, 1 - f.lift * 0.058);
              const fAlpha = baseFootAO * liftAtten;
              if (fAlpha <= 0.04) continue;
              ctx.save();
              ctx.translate(f.x, floorY + 0.5);
              ctx.scale(1.26 * liftAtten, 0.34 * liftAtten);
              const fGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 25);
              fGrad.addColorStop(0, `rgba(0, 2, 6, ${fAlpha.toFixed(3)})`);
              fGrad.addColorStop(1, "rgba(0, 2, 6, 0)");
              ctx.fillStyle = fGrad;
              ctx.beginPath();
              ctx.arc(0, 0, 25, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            }
          }
        }
      }

      if (!p.reduceMotion && (!p.compactPatrol || hostW >= 110)) {
        drawAerodynamicSlipstream(ctx, rig.species, elapsedSec, pose, "back");
        if (rig.species === "xunxun" && isLocomotion) {
          drawGallopPawDust(ctx, floorY, elapsedSec, pose);
        }
      }

      ctx.save();
      ctx.translate(pose.rootX, pose.rootY);

      if (isLocomotion && rig.species === "xunxun") {
        const rt = joints.run_torso;
        ctx.save();
        ctx.translate(rt.x + pose.torsoX, rt.y + (pose.runLiftY || 0));
        ctx.rotate(pose.runSpineRot || 0);
        ctx.scale(pose.torsoScaleX, pose.torsoScaleY);

        const farImg = darkImage || image;
        if (joints.run_fore_r) {
          drawRigPart(
            ctx, farImg, parts.run_fore,
            joints.run_fore_r.dx, joints.run_fore_r.dy,
            joints.run_fore_r.scale, (joints.run_fore_r.restRot || 0) + (pose.runForeFarRot || 0),
          );
        }
        if (joints.run_hind_r) {
          drawRigPart(
            ctx, farImg, parts.run_hind,
            joints.run_hind_r.dx, joints.run_hind_r.dy,
            joints.run_hind_r.scale, (joints.run_hind_r.restRot || 0) + (pose.runHindFarRot || 0),
          );
        }

        if (parts.tail) {
          drawRigPart(ctx, image, parts.tail, 78, -24, 0.82, pose.tailRot || 0);
        }

        drawRigPart(ctx, image, parts.run_torso, 0, 0, rt.scale, 0);

        if (glowAnchors?.collar) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          drawRadialGlow(
            ctx, -46, -24,
            glowAnchors.collar.r * 0.85 * (0.94 + 0.12 * pose.glowPulse),
            pose.glowTheme.coreRgb,
            pose.glowTheme.intensity * 0.18 * pose.glowPulse,
          );
          ctx.restore();
        }

        if (parts.ribbon) {
          drawRigPart(ctx, image, parts.ribbon, -42, -34, 0.74, pose.ribbonRot || 0);
        }

        if (joints.run_hind_l) {
          drawRigPart(
            ctx, image, parts.run_hind,
            joints.run_hind_l.dx, joints.run_hind_l.dy,
            joints.run_hind_l.scale, (joints.run_hind_l.restRot || 0) + (pose.runHindNearRot || 0),
          );
        }
        if (joints.run_fore_l) {
          drawRigPart(
            ctx, image, parts.run_fore,
            joints.run_fore_l.dx, joints.run_fore_l.dy,
            joints.run_fore_l.scale, (joints.run_fore_l.restRot || 0) + (pose.runForeNearRot || 0),
          );
        }

        const headPart = parts[pose.expression] || parts.head_neutral;
        ctx.save();
        ctx.translate(-68 + pose.headX, -32 + pose.headY);
        ctx.rotate(pose.headRot);
        if (joints.ear_r && parts.ear_r) {
          drawRigPart(
            ctx, image, parts.ear_r,
            joints.ear_r.dx, joints.ear_r.dy,
            joints.ear_r.scale, (joints.ear_r.restRot || 0) + pose.earRRot,
          );
        }
        if (joints.ear_l && parts.ear_l) {
          drawRigPart(
            ctx, image, parts.ear_l,
            joints.ear_l.dx, joints.ear_l.dy,
            joints.ear_l.scale, (joints.ear_l.restRot || 0) + pose.earLRot,
          );
        }
        drawRigPart(ctx, image, headPart, 0, 0, 0.84, 0);

        if (glowAnchors?.cheek_r || glowAnchors?.cheek_l) {
          const blushAlpha = pose.glowTheme.intensity * 0.16 * pose.glowPulse;
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          if (glowAnchors.cheek_r) {
            drawRadialGlow(ctx, glowAnchors.cheek_r.dx * 0.96, glowAnchors.cheek_r.dy * 0.96, glowAnchors.cheek_r.r, pose.glowTheme.lensRgb, blushAlpha);
          }
          if (glowAnchors.cheek_l) {
            drawRadialGlow(ctx, glowAnchors.cheek_l.dx * 0.96, glowAnchors.cheek_l.dy * 0.96, glowAnchors.cheek_l.r, pose.glowTheme.lensRgb, blushAlpha);
          }
          ctx.restore();
        }
        ctx.restore();
        ctx.restore();
      } else if (isLocomotion && rig.species !== "xunxun") {
        const tx = joints.torso.x + pose.torsoX;
        const ty = joints.torso.y + pose.torsoY;
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(pose.torsoRot);
        ctx.scale(pose.torsoScaleX, pose.torsoScaleY);
        ctx.translate(-joints.torso.x, -joints.torso.y);

        const fold = pose.flightWingFold ?? 1;
        drawRigPart(
          ctx, image, parts.wing_r_flight,
          joints.wing_r_flight.x, joints.wing_r_flight.y,
          joints.wing_r_flight.scale,
          (joints.wing_r_flight.restRot || 0) + (pose.flightWingRRot || 0),
          fold, 1,
        );
        drawRigPart(
          ctx, image, parts.wing_l_flight,
          joints.wing_l_flight.x, joints.wing_l_flight.y,
          joints.wing_l_flight.scale,
          (joints.wing_l_flight.restRot || 0) + (pose.flightWingLRot || 0),
          fold, 1,
        );

        drawRigPart(
          ctx, image, parts.ledger,
          joints.ledger.x + pose.ledgerX,
          joints.ledger.y + pose.ledgerY,
          joints.ledger.scale * pose.ledgerScale,
          (joints.ledger.restRot || 0) + pose.ledgerRot,
        );
        drawRigPart(
          ctx, image, parts.foot_r,
          joints.foot_r.x + (pose.footRX || 0),
          joints.foot_r.y + pose.footRY,
          joints.foot_r.scale * 0.85,
          (joints.foot_r.restRot || 0) + pose.footRRot,
        );
        drawRigPart(
          ctx, image, parts.foot_l,
          joints.foot_l.x + (pose.footLX || 0),
          joints.foot_l.y + pose.footLY,
          joints.foot_l.scale * 0.85,
          (joints.foot_l.restRot || 0) + pose.footLRot,
        );

        drawRigPart(ctx, image, parts.torso, joints.torso.x, joints.torso.y, joints.torso.scale, 0);
        if (glowAnchors?.core) {
          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          drawRadialGlow(
            ctx,
            joints.torso.x + glowAnchors.core.dx,
            joints.torso.y + glowAnchors.core.dy,
            glowAnchors.core.r * (0.98 + 0.16 * pose.glowPulse),
            pose.glowTheme.coreRgb,
            pose.glowTheme.intensity * 0.48 * pose.glowPulse,
          );
          ctx.restore();
        }

        const hx = joints.head.x + pose.headX;
        const hy = joints.head.y + pose.headY;
        const headPart = parts[pose.expression] || parts.head_neutral;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(pose.headRot);
        drawRigPart(ctx, image, headPart, 0, 0, joints.head.scale, 0);

        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const lensAlpha = pose.glowTheme.intensity * 0.38 * pose.glowPulse;
        const glintAlpha = pose.expression === "head_blink" ? 0 : pose.glowTheme.intensity * 0.42 * pose.glowPulse;
        if (glowAnchors?.goggle_r) {
          drawRadialGlow(ctx, glowAnchors.goggle_r.dx, glowAnchors.goggle_r.dy, glowAnchors.goggle_r.r, pose.glowTheme.lensRgb, lensAlpha);
          drawLensOpticGlint(ctx, glowAnchors.goggle_r.dx, glowAnchors.goggle_r.dy, glowAnchors.goggle_r.r, pose.gazeX, pose.gazeY, glintAlpha);
        }
        if (glowAnchors?.goggle_l) {
          drawRadialGlow(ctx, glowAnchors.goggle_l.dx, glowAnchors.goggle_l.dy, glowAnchors.goggle_l.r, pose.glowTheme.lensRgb, lensAlpha);
          drawLensOpticGlint(ctx, glowAnchors.goggle_l.dx, glowAnchors.goggle_l.dy, glowAnchors.goggle_l.r, pose.gazeX, pose.gazeY, glintAlpha);
        }
        ctx.restore();
        ctx.restore();
        ctx.restore();
      } else {
        if (rig.species === "xunxun" && joints.tail && parts.tail) {
          drawRigPart(
            ctx, image, parts.tail,
            joints.tail.x + pose.torsoX * 0.65, joints.tail.y + pose.torsoY * 0.65,
            joints.tail.scale, (joints.tail.restRot || 0) + (pose.tailRot || 0),
          );
        }

        drawRigPart(
          ctx, image, parts.foot_r,
          joints.foot_r.x + (pose.footRX || 0), joints.foot_r.y + pose.footRY,
          joints.foot_r.scale, (joints.foot_r.restRot || 0) + pose.footRRot,
        );
        drawRigPart(
          ctx, image, parts.foot_l,
          joints.foot_l.x + (pose.footLX || 0), joints.foot_l.y + pose.footLY,
          joints.foot_l.scale, (joints.foot_l.restRot || 0) + pose.footLRot,
        );

        const tx = joints.torso.x + pose.torsoX;
        const ty = joints.torso.y + pose.torsoY;
        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(pose.torsoRot);
        ctx.scale(pose.torsoScaleX, pose.torsoScaleY);
        ctx.translate(-joints.torso.x, -joints.torso.y);

        if (rig.species === "xunxun") {
          drawRigPart(
            ctx, image, parts.torso,
            joints.torso.x, joints.torso.y,
            joints.torso.scale, 0,
          );
          if (glowAnchors?.collar) {
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            drawRadialGlow(
              ctx,
              joints.torso.x + glowAnchors.collar.dx,
              joints.torso.y + glowAnchors.collar.dy,
              glowAnchors.collar.r * (0.94 + 0.12 * pose.glowPulse),
              pose.glowTheme.coreRgb,
              pose.glowTheme.intensity * 0.18 * pose.glowPulse,
            );
            ctx.restore();
          }
          if (joints.ribbon && parts.ribbon) {
            drawRigPart(
              ctx, image, parts.ribbon,
              joints.ribbon.x, joints.ribbon.y,
              joints.ribbon.scale, (joints.ribbon.restRot || 0) + (pose.ribbonRot || 0),
            );
          }
          const absArmR = (joints.arm_r.restRot || 0) + pose.armRRot;
          const absArmL = (joints.arm_l.restRot || 0) + pose.armLRot;
          drawRigPart(
            ctx, image, parts.arm_r,
            joints.arm_r.x, joints.arm_r.y + pose.armRY,
            joints.arm_r.scale, absArmR, 1, 1,
          );
          drawRigPart(
            ctx, image, parts.arm_l,
            joints.arm_l.x, joints.arm_l.y + pose.armLY,
            joints.arm_l.scale, absArmL, 1, 1,
          );

          const hx = joints.head.x + pose.headX;
          const hy = joints.head.y + pose.headY;
          const headPart = parts[pose.expression] || parts.head_neutral;
          ctx.save();
          ctx.translate(hx, hy);
          ctx.rotate(pose.headRot);
          if (joints.ear_r && parts.ear_r) {
            drawRigPart(
              ctx, image, parts.ear_r,
              joints.ear_r.dx, joints.ear_r.dy,
              joints.ear_r.scale, (joints.ear_r.restRot || 0) + pose.earRRot,
            );
          }
          if (joints.ear_l && parts.ear_l) {
            drawRigPart(
              ctx, image, parts.ear_l,
              joints.ear_l.dx, joints.ear_l.dy,
              joints.ear_l.scale, (joints.ear_l.restRot || 0) + pose.earLRot,
            );
          }
          drawRigPart(ctx, image, headPart, 0, 0, joints.head.scale, 0);

          if (glowAnchors?.cheek_r || glowAnchors?.cheek_l) {
            const blushBoost = pose.expression === "head_happy" ? 1.45 : 1.0;
            const blushAlpha = pose.glowTheme.intensity * 0.14 * pose.glowPulse * blushBoost;
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            if (glowAnchors.cheek_r) {
              drawRadialGlow(ctx, glowAnchors.cheek_r.dx, glowAnchors.cheek_r.dy, glowAnchors.cheek_r.r, pose.glowTheme.lensRgb, blushAlpha);
            }
            if (glowAnchors.cheek_l) {
              drawRadialGlow(ctx, glowAnchors.cheek_l.dx, glowAnchors.cheek_l.dy, glowAnchors.cheek_l.r, pose.glowTheme.lensRgb, blushAlpha);
            }
            ctx.restore();
          }
          ctx.restore();

          if (pose.sleepPhase >= 0 && !hasPedestalStage) {
            paintSleepZzz(ctx, hx, hy - 32, pose.sleepPhase);
          }
        } else {
          drawRigPart(
            ctx, image, parts.wing_r,
            joints.wing_r.x + (pose.wingRX || 0), joints.wing_r.y + pose.wingRY,
            joints.wing_r.scale, (joints.wing_r.restRot || 0) + pose.wingRRot,
          );

          drawRigPart(
            ctx, image, parts.torso,
            joints.torso.x, joints.torso.y,
            joints.torso.scale, 0,
          );

          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          if (glowAnchors?.core) {
            drawRadialGlow(
              ctx,
              joints.torso.x + glowAnchors.core.dx,
              joints.torso.y + glowAnchors.core.dy,
              glowAnchors.core.r * (0.95 + 0.14 * pose.glowPulse),
              pose.glowTheme.coreRgb,
              pose.glowTheme.intensity * 0.44 * pose.glowPulse,
            );
          }
          ctx.restore();

          const lx = joints.ledger.x + pose.ledgerX;
          const ly = joints.ledger.y + pose.ledgerY;
          const lRot = (joints.ledger.restRot || 0) + pose.ledgerRot;
          const lScale = joints.ledger.scale * pose.ledgerScale;
          drawRigPart(ctx, image, parts.ledger, lx, ly, lScale, lRot);

          if (glowAnchors?.ledger) {
            ctx.save();
            ctx.globalCompositeOperation = "lighter";
            drawRadialGlow(
              ctx,
              lx + glowAnchors.ledger.dx,
              ly + glowAnchors.ledger.dy,
              glowAnchors.ledger.r * pose.ledgerScale,
              pose.glowTheme.lensRgb,
              pose.glowTheme.intensity * 0.24 * pose.glowPulse,
            );
            ctx.restore();
          }

          drawRigPart(
            ctx, image, parts.wing_l,
            joints.wing_l.x + (pose.wingLX || 0), joints.wing_l.y + pose.wingLY,
            joints.wing_l.scale, (joints.wing_l.restRot || 0) + pose.wingLRot,
          );

          const hx = joints.head.x + pose.headX;
          const hy = joints.head.y + pose.headY;
          const headPart = parts[pose.expression] || parts.head_neutral;
          ctx.save();
          ctx.translate(hx, hy);
          ctx.rotate(pose.headRot);
          drawRigPart(ctx, image, headPart, 0, 0, joints.head.scale, 0);

          ctx.save();
          ctx.globalCompositeOperation = "lighter";
          const lensAlpha = pose.glowTheme.intensity * 0.34 * pose.glowPulse;
          const glintAlpha = pose.expression === "head_blink" ? 0 : pose.glowTheme.intensity * 0.38 * pose.glowPulse;
          if (glowAnchors?.goggle_r) {
            drawRadialGlow(ctx, glowAnchors.goggle_r.dx, glowAnchors.goggle_r.dy, glowAnchors.goggle_r.r, pose.glowTheme.lensRgb, lensAlpha);
            drawLensOpticGlint(ctx, glowAnchors.goggle_r.dx, glowAnchors.goggle_r.dy, glowAnchors.goggle_r.r, pose.gazeX, pose.gazeY, glintAlpha);
          }
          if (glowAnchors?.goggle_l) {
            drawRadialGlow(ctx, glowAnchors.goggle_l.dx, glowAnchors.goggle_l.dy, glowAnchors.goggle_l.r, pose.glowTheme.lensRgb, lensAlpha);
            drawLensOpticGlint(ctx, glowAnchors.goggle_l.dx, glowAnchors.goggle_l.dy, glowAnchors.goggle_l.r, pose.gazeX, pose.gazeY, glintAlpha);
          }
          ctx.restore();
          ctx.restore();

          if (pose.sleepPhase >= 0 && !hasPedestalStage) {
            paintSleepZzz(ctx, hx, hy, pose.sleepPhase);
          }
        }

        ctx.restore();
      }

      ctx.restore();

      if (!p.reduceMotion && (!p.compactPatrol || hostW >= 110)) {
        drawAerodynamicSlipstream(ctx, rig.species, elapsedSec, pose, "front");
      }

      ctx.restore();

      if (!paused) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(startedAt);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [paused, ready]);

  if (failed) {
    return typeof renderFallback === "function" ? renderFallback() : null;
  }

  const onTap = () => {
    if (!interactive) return;
    const now = performance.now();
    if (now - pokedAtRef.current < 420) return;
    pokedAtRef.current = now;
  };

  const stageLabel = `${machineName} ${pet?.displayName || "Ledger Owl"} ${stateLabel || resolvedState}`;
  const canvasClass = `pet-puppet-canvas${useWideStage ? " is-wide-stage" : ""}`;

  if (!interactive) {
    return (
      <div
        ref={hostRef}
        className={`pet-sprite pet-puppet-shell ${badgeState} ${ready ? "is-ready" : ""}`}
        data-pet-renderer="2d-puppet"
        data-pet-state={resolvedState}
        data-pet-work-mode={workMode || undefined}
        aria-label={stageLabel}
      >
        <canvas ref={canvasRef} className={canvasClass} aria-hidden="true" />
      </div>
    );
  }

  return (
    <button
      ref={hostRef}
      type="button"
      className={`pet-sprite pet-puppet-shell ${badgeState} ${ready ? "is-ready" : ""}`}
      data-pet-renderer="2d-puppet"
      data-pet-state={resolvedState}
      data-pet-work-mode={workMode || undefined}
      onClick={onTap}
      aria-label={stageLabel}
      title={`${pet?.displayName || "Ledger Owl"} — tap to cheer`}
    >
      <canvas ref={canvasRef} className={canvasClass} aria-hidden="true" />
    </button>
  );
}
