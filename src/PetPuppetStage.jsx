import React, { useEffect, useRef, useState } from "react";
import { shouldReducePetMotion } from "./pet-display.mjs";
import { normalizePetTimelineState } from "./pet-motion.mjs";
import { samplePuppetPose } from "./pet-puppet-math.mjs";

const PUPPET_ASSET_CACHE = new Map();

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
  ]).then(([rig, image]) => ({ rig, image })).catch((err) => {
    PUPPET_ASSET_CACHE.delete(key);
    throw err;
  });

  PUPPET_ASSET_CACHE.set(key, promise);
  return promise;
}

function lerp(a, b, k) {
  return a + (b - a) * k;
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

const SMOOTH_KEYS = [
  "rootX", "rootY",
  "torsoX", "torsoY", "torsoRot", "torsoScaleX", "torsoScaleY",
  "headX", "headY", "headRot",
  "earRRot", "earLRot",
  "armRRot", "armRY", "armLRot", "armLY",
  "tailRot", "ribbonRot",
  "wingRRot", "wingRY", "wingLX", "wingLY", "wingLRot",
  "ledgerX", "ledgerY", "ledgerRot", "ledgerScale",
  "footRX", "footRY", "footRRot", "footLX", "footLY", "footLRot",
  "gazeX", "gazeY",
  "shadowScale", "shadowAlpha",
];

/**
 * Zero-dependency 2D Layered Cutout Puppet stage for OPL Fleet Cockpit.
 * Renders studio 2.5D painterly layers on a crisp Retina Canvas 2D surface with
 * strictly constant character volume, desk-aligned grounding across 640x360 Kiosk & Desktop,
 * natural blinks/expressions, smooth state transitions, and live telemetry glow.
 */
export function PetPuppetStage({
  pet,
  rigUrl,
  atlasUrl,
  effectiveAct = null,
  timelineState = null,
  machineName = "Host",
  tps = 0,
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
    tps,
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

  // Subtle stage-wide pointer awareness for natural companion gaze & ear/goggle reaction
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
      // Align feet directly onto paintPetPedestal's pixel workstation mat (baseY = stageHeight * 0.755)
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
    // Strictly track last ACTUAL rendered timestamp so 120Hz frame pacing NEVER corrupts dt!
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
      const { rig, image } = bundle;
      const { joints, parts, glowAnchors, logicalWidth, logicalHeight, groundY, centerX } = rig;

      // Fit logical puppet cleanly inside host/stage bounds, guaranteeing headroom under status bubble
      // AND exact talon/paw grounding on the pixel workbench mat across 640x360 Kiosk & Desktop!
      let fitScale = p.compactPatrol
        ? Math.min(hostW / logicalWidth, Math.max(28, hostH - 4) / logicalHeight) * 0.99
        : Math.min(hostW / logicalWidth, hostH / logicalHeight) * 1.04;

      let floorCanvasY = hostBottomInCanvas - (p.compactPatrol ? 2 : 5);
      if (!p.compactPatrol && pedestalDeskInCanvas !== null) {
        floorCanvasY = Math.min(cssH - 16, pedestalDeskInCanvas);
        if (pedestalTopSafeInCanvas !== null) {
          const availStageH = Math.max(80, floorCanvasY - pedestalTopSafeInCanvas);
          // Reserve ~18 logical px above y=0 so celebratory jump apex clears the top status bubble
          const maxScaleForStage = availStageH / (groundY + 18);
          fitScale = Math.min(fitScale, maxScaleForStage);
        }
      }

      const sideBleedLogical = Math.max(0, (cssW - hostW) * 0.5 / Math.max(0.05, fitScale));
      const isKioskTight = hostW < 240;
      const maxPatrolLogical = p.allowPatrol
        ? (p.compactPatrol
          ? 11
          : isKioskTight
            ? Math.min(30, Math.max(16, sideBleedLogical * 0.44))
            : Math.min(48, Math.max(24, sideBleedLogical * 0.62)))
        : 0;

      const target = samplePuppetPose(rig.species, now - startedAt, {
        state: p.resolvedState,
        effectiveAct: p.effectiveAct,
        tps: p.tps,
        allowPatrol: p.allowPatrol,
        maxPatrolPx: maxPatrolLogical,
        reduceMotion: p.reduceMotion,
        seedKey: `${p.machineName}:${p.petId}`,
        pointerX: pointerRef.current.x,
        pointerY: pointerRef.current.y,
        pointerActive: pointerRef.current.active,
        pokedAgoMs: now - pokedAtRef.current,
      });

      // Gently damp vertical jump amplitude inside compact 6-grid Fleet cards so ears never clip
      if (p.compactPatrol && target.rootY < 0) {
        target.rootY *= 0.58;
      }

      // Smooth continuous pose blending eliminates single-frame state-switch snaps
      if (!smoothPoseRef.current || p.reduceMotion) {
        smoothPoseRef.current = { ...target };
      } else {
        const k = 1 - Math.exp(-dtSec * 11.5);
        const cur = smoothPoseRef.current;
        for (const key of SMOOTH_KEYS) {
          cur[key] = lerp(cur[key] ?? target[key] ?? 0, target[key] ?? 0, k);
        }
        cur.expression = target.expression;
        cur.glowTheme = target.glowTheme;
        cur.glowPulse = target.glowPulse;
        cur.sleepPhase = target.sleepPhase;
      }
      const pose = smoothPoseRef.current;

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

      // 1. Soft reflected telemetry light pool cast directly onto the pixel workbench beneath the feet!
      const deskGlowAlpha = pose.glowTheme.intensity * (p.compactPatrol ? 0.22 : 0.46) * pose.glowPulse * pose.shadowScale;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.translate(cx, floorY + 2);
      ctx.scale(1.85, 0.36);
      drawRadialGlow(ctx, 0, 0, 72 * pose.shadowScale, pose.glowTheme.deskRgb, deskGlowAlpha);
      ctx.restore();

      // 2. Crisp ground contact shadow + per-foot weight-transfer AO ellipses anchoring feet firmly onto the mat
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

        // Individual foot contact AO fades smoothly as each foot lifts during walking strides!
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

      // 3. Draw hierarchical 2D layered cutout puppet (strict volume & bone chain!)
      ctx.save();
      ctx.translate(pose.rootX, pose.rootY);

      // 3a. Wagging cotton-puff bunny tail behind hip
      if (rig.species === "xunxun" && joints.tail && parts.tail) {
        drawRigPart(
          ctx, image, parts.tail,
          joints.tail.x + pose.torsoX * 0.65, joints.tail.y + pose.torsoY * 0.65,
          joints.tail.scale, (joints.tail.restRot || 0) + (pose.tailRot || 0),
        );
      }

      // Grounded feet with natural outward stance & elliptical stride reach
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

      // 3b. Upper body hierarchy pivoted at lower torso belly so breathing & leaning stay rock-solid!
      const tx = joints.torso.x + pose.torsoX;
      const ty = joints.torso.y + pose.torsoY;
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(pose.torsoRot);
      ctx.scale(pose.torsoScaleX, pose.torsoScaleY);
      ctx.translate(-joints.torso.x, -joints.torso.y);

      if (rig.species === "xunxun") {
        // Slim agile 2.5D bunny (循循): torso -> coral silk ribbon -> continuous shoulder-pinned arms -> head-coupled ears -> head!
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

        // Subtle warm painterly cheek blush glow during joyful / active states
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

        // Only draw canvas Zzz when NOT inside HostPetView pedestal (which draws its own pixel Zzz)
        if (pose.sleepPhase >= 0 && !hasPedestalStage) {
          paintSleepZzz(ctx, hx, hy - 32, pose.sleepPhase);
        }
      } else {
        // Right Wing (viewer-left, shoulder root tucked cleanly behind brass shoulder pauldron)
        drawRigPart(
          ctx, image, parts.wing_r,
          joints.wing_r.x, joints.wing_r.y + pose.wingRY,
          joints.wing_r.scale, (joints.wing_r.restRot || 0) + pose.wingRRot,
        );

        // Armored Steampunk Torso (pauldrons, leather belt, pouches, arc-reactor chest core)
        drawRigPart(
          ctx, image, parts.torso,
          joints.torso.x, joints.torso.y,
          joints.torso.scale, 0,
        );

        // Subtle additive glow pulse directly on the chest arc-reactor!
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

        // Glowing Steampunk Ledger Clipboard (independent bob, tilt & review close-up!)
        const lx = joints.ledger.x + pose.ledgerX;
        const ly = joints.ledger.y + pose.ledgerY;
        const lRot = (joints.ledger.restRot || 0) + pose.ledgerRot;
        drawRigPart(
          ctx, image, parts.ledger,
          lx, ly,
          joints.ledger.scale * pose.ledgerScale, lRot,
        );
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

        // Left Wing (viewer-right, coupled smoothly to cradle the outer rim of the ledger)
        drawRigPart(
          ctx, image, parts.wing_l,
          joints.wing_l.x + (pose.wingLX || 0), joints.wing_l.y + pose.wingLY,
          joints.wing_l.scale, (joints.wing_l.restRot || 0) + pose.wingLRot,
        );

        // Head with 4 pixel-locked painterly expression swaps + glowing cyan goggle optics!
        const hx = joints.head.x + pose.headX;
        const hy = joints.head.y + pose.headY;
        const headPart = parts[pose.expression] || parts.head_neutral;
        ctx.save();
        ctx.translate(hx, hy);
        ctx.rotate(pose.headRot);
        drawRigPart(ctx, image, headPart, 0, 0, joints.head.scale, 0);

        // Additive goggle lens shimmer + gaze-reactive optic specular glint riding strictly on head bone!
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
        ctx.restore(); // end head

        if (pose.sleepPhase >= 0 && !hasPedestalStage) {
          paintSleepZzz(ctx, hx, hy, pose.sleepPhase);
        }
      }

      ctx.restore(); // end torso hierarchy
      ctx.restore(); // end root translation
      ctx.restore(); // end logical fit transform

      if (!paused) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    // Paint first frame immediately on ready so zero blank frame flashes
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
    // Prevent mid-leap reset snap if tapped rapidly twice in a row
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
      onClick={onTap}
      aria-label={stageLabel}
      title={`${pet?.displayName || "Ledger Owl"} — tap to cheer`}
    >
      <canvas ref={canvasRef} className={canvasClass} aria-hidden="true" />
    </button>
  );
}
