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
    const zx = headX + 66 + Math.sin(p * Math.PI * 2 + i) * 10 + p * 26;
    const zy = headY - 92 - p * 68;
    const sc = 0.68 + p * 0.46;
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
  "wingRRot", "wingRY", "wingLRot", "wingLY",
  "ledgerX", "ledgerY", "ledgerRot", "ledgerScale",
  "footRY", "footRRot", "footLY", "footLRot",
  "shadowScale", "shadowAlpha",
];

/**
 * Zero-dependency 2D Layered Cutout Puppet stage for OPL Fleet Cockpit.
 * Renders studio 2.5D painterly layers on a crisp Retina Canvas 2D surface with
 * strictly constant character volume, grounded talons, natural blinks/expressions,
 * smooth state transitions, and live telemetry glow fused into the pixel workbench.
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

  // Subtle stage-wide pointer awareness for natural owl gaze tilt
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
    let dpr = 1;
    const syncSize = () => {
      const hostRect = host.getBoundingClientRect();
      const canvasRect = canvas.getBoundingClientRect();
      const nextHostW = Math.max(40, Math.round(hostRect.width));
      const nextHostH = Math.max(40, Math.round(hostRect.height));
      const nextW = Math.max(nextHostW, Math.round(canvasRect.width || nextHostW));
      const nextH = Math.max(nextHostH, Math.round(canvasRect.height || nextHostH));
      const nextBottom = canvasRect.height > 0
        ? Math.max(nextHostH, hostRect.bottom - canvasRect.top)
        : nextH;
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (
        nextW !== cssW
        || nextH !== cssH
        || nextHostW !== hostW
        || nextHostH !== hostH
        || Math.abs(nextBottom - hostBottomInCanvas) > 0.5
        || nextDpr !== dpr
      ) {
        cssW = nextW;
        cssH = nextH;
        hostW = nextHostW;
        hostH = nextHostH;
        hostBottomInCanvas = nextBottom;
        dpr = nextDpr;
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }
    };
    syncSize();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(syncSize) : null;
    ro?.observe(host);
    ro?.observe(canvas);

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

      // Fit logical puppet cleanly to the host box while keeping patrol inside the workbench runway!
      const fitScale = Math.min(hostW / logicalWidth, hostH / logicalHeight) * (p.compactPatrol ? 1.06 : 1.04);
      const sideBleedLogical = Math.max(0, (cssW - hostW) * 0.5 / Math.max(0.05, fitScale));
      const isKioskTight = hostW < 240;
      const maxPatrolLogical = p.allowPatrol
        ? (p.compactPatrol
          ? 12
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

      // Smooth continuous pose blending eliminates single-frame state-switch snaps
      if (!smoothPoseRef.current || p.reduceMotion) {
        smoothPoseRef.current = { ...target };
      } else {
        const k = 1 - Math.exp(-dtSec * 10.5);
        const cur = smoothPoseRef.current;
        for (const key of SMOOTH_KEYS) {
          cur[key] = lerp(cur[key], target[key], k);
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

      // Fit logical puppet space cleanly inside host box, anchoring feet snugly near bottom!
      const originX = cssW * 0.5 - centerX * fitScale;
      const originY = hostBottomInCanvas - (p.compactPatrol ? 2 : 5) - groundY * fitScale;

      ctx.save();
      ctx.translate(originX, originY);
      ctx.scale(fitScale, fitScale);

      const cx = centerX + pose.rootX;
      const floorY = groundY;

      // 1. Soft reflected telemetry light pool cast directly onto the pixel workbench beneath the talons!
      const deskGlowAlpha = pose.glowTheme.intensity * (p.compactPatrol ? 0.24 : 0.48) * pose.glowPulse * pose.shadowScale;
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.translate(cx, floorY + 3);
      ctx.scale(1.85, 0.38);
      drawRadialGlow(ctx, 0, 0, 74 * pose.shadowScale, pose.glowTheme.deskRgb, deskGlowAlpha);
      ctx.restore();

      // 2. Crisp ground contact shadow + tight talon AO ellipses anchoring feet firmly onto the desk
      if (!p.compactPatrol) {
        ctx.save();
        ctx.translate(cx, floorY + 2);
        ctx.scale(1.62 * pose.shadowScale, 0.34 * pose.shadowScale);
        const shGrad = ctx.createRadialGradient(0, 0, 10, 0, 0, 68);
        shGrad.addColorStop(0, `rgba(1, 4, 10, ${Math.min(0.92, pose.shadowAlpha * 1.05).toFixed(3)})`);
        shGrad.addColorStop(0.55, `rgba(2, 6, 12, ${(pose.shadowAlpha * 0.48).toFixed(3)})`);
        shGrad.addColorStop(1, "rgba(2, 6, 12, 0)");
        ctx.fillStyle = shGrad;
        ctx.beginPath();
        ctx.arc(0, 0, 68, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Tight contact occlusion directly under each grounded talon (fades smoothly while airborne)
        const footContactAlpha = Math.max(0, Math.min(0.76, (pose.shadowAlpha - 0.32) * 1.65));
        if (footContactAlpha > 0.05) {
          for (const footX of [joints.foot_r.x + pose.rootX, joints.foot_l.x + pose.rootX]) {
            ctx.save();
            ctx.translate(footX, floorY + 1);
            ctx.scale(1.3, 0.36);
            const fGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
            fGrad.addColorStop(0, `rgba(0, 2, 6, ${footContactAlpha.toFixed(3)})`);
            fGrad.addColorStop(1, "rgba(0, 2, 6, 0)");
            ctx.fillStyle = fGrad;
            ctx.beginPath();
            ctx.arc(0, 0, 26, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
      }

      // 3. Draw hierarchical 2D layered cutout puppet (strict volume & bone chain!)
      ctx.save();
      ctx.translate(pose.rootX, pose.rootY);

      // 3a. Optional wagging cotton-puff bunny tail behind hip
      if (rig.species === "xunxun" && joints.tail && parts.tail) {
        drawRigPart(
          ctx, image, parts.tail,
          joints.tail.x + pose.torsoX * 0.6, joints.tail.y + pose.torsoY * 0.6,
          joints.tail.scale, (joints.tail.restRot || 0) + (pose.tailRot || 0),
        );
      }

      // Grounded feet (lift cleanly during walk strides & jumps)
      drawRigPart(
        ctx, image, parts.foot_r,
        joints.foot_r.x, joints.foot_r.y + pose.footRY,
        joints.foot_r.scale, pose.footRRot,
      );
      drawRigPart(
        ctx, image, parts.foot_l,
        joints.foot_l.x, joints.foot_l.y + pose.footLY,
        joints.foot_l.scale, pose.footLRot,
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
        // Slim agile 2.5D bunny (循循 v2): slim torso -> silk ribbon -> chest-tucked/raised arms -> head-coupled ears -> head!
        drawRigPart(
          ctx, image, parts.torso,
          joints.torso.x, joints.torso.y,
          joints.torso.scale, 0,
        );
        if (joints.ribbon && parts.ribbon) {
          drawRigPart(
            ctx, image, parts.ribbon,
            joints.ribbon.x, joints.ribbon.y,
            joints.ribbon.scale, (joints.ribbon.restRot || 0) + (pose.ribbonRot || 0),
          );
        }
        const absArmR = (joints.arm_r.restRot || 0) + pose.armRRot;
        const absArmL = (joints.arm_l.restRot || 0) + pose.armLRot;
        const armRFlip = Math.abs(absArmR) > 0.95 ? -1 : 1;
        const armLFlip = Math.abs(absArmL) > 0.95 ? -1 : 1;
        drawRigPart(
          ctx, image, parts.arm_r,
          joints.arm_r.x, joints.arm_r.y + pose.armRY,
          joints.arm_r.scale, absArmR, armRFlip, 1,
        );
        drawRigPart(
          ctx, image, parts.arm_l,
          joints.arm_l.x, joints.arm_l.y + pose.armLY,
          joints.arm_l.scale, absArmL, armLFlip, 1,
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
        ctx.restore();

        if (pose.sleepPhase >= 0) {
          paintSleepZzz(ctx, hx, hy - 32, pose.sleepPhase);
        }
      } else {
        // Right Wing (viewer-left, sits cleanly behind shoulder pauldron)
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
            pose.glowTheme.intensity * 0.42 * pose.glowPulse,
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
            pose.glowTheme.intensity * 0.22 * pose.glowPulse,
          );
          ctx.restore();
        }

        // Left Wing (viewer-right, softly cradling lower-right rim of the ledger)
        drawRigPart(
          ctx, image, parts.wing_l,
          joints.wing_l.x, joints.wing_l.y + pose.wingLY,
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

        // Additive goggle lens shimmer riding strictly on the head bone!
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        const lensAlpha = pose.glowTheme.intensity * 0.34 * pose.glowPulse;
        if (glowAnchors?.goggle_r) {
          drawRadialGlow(ctx, glowAnchors.goggle_r.dx, glowAnchors.goggle_r.dy, glowAnchors.goggle_r.r, pose.glowTheme.lensRgb, lensAlpha);
        }
        if (glowAnchors?.goggle_l) {
          drawRadialGlow(ctx, glowAnchors.goggle_l.dx, glowAnchors.goggle_l.dy, glowAnchors.goggle_l.r, pose.glowTheme.lensRgb, lensAlpha);
        }
        ctx.restore();
        ctx.restore(); // end head

        // Floating gentle Zzz particles during sleep
        if (pose.sleepPhase >= 0) {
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
    pokedAtRef.current = performance.now();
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
