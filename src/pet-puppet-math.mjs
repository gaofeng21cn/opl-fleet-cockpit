/**
 * Pure deterministic 2D Layered Cutout Puppet animation solver for OPL Fleet Cockpit.
 *
 * Inspired by studio 2D cutout craft (Cult of the Lamb / Don't Starve / Duolingo):
 * - Zero 3D WebGL overhead, 100% locked character volume & foot grounding.
 * - Zero high-frequency twitching: smooth C-infinity cosine easing, explicit rest holds,
 *   and analytic phase-delayed secondary follow-through (immune to spring derivative spikes).
 * - Locomotion-coupled foot stepping: feet only stride while horizontal patrol velocity is
 *   non-zero, planting firmly on the desk during station inspections (zero ice-skating).
 * - Pure DOM/Canvas-free module so Node unit tests verify every animation invariant directly.
 */

export const LEDGER_OWL_PUPPET_RIG_URL = "/pets/ledger-owl/puppet-rig.json";
export const LEDGER_OWL_PUPPET_ATLAS_URL = "/pets/ledger-owl/puppet-atlas.webp";
export const XUNXUN_PUPPET_RIG_URL = "/pets/xunxun/puppet-rig.json";
export const XUNXUN_PUPPET_ATLAS_URL = "/pets/xunxun/puppet-atlas.webp";

export const PUPPET_EXPRESSIONS = Object.freeze([
  "head_neutral",
  "head_blink",
  "head_happy",
  "head_focus",
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function clamp01(v) {
  return v < 0 ? 0 : (v > 1 ? 1 : v);
}

function smoothstep(e0, e1, x) {
  if (Math.abs(e1 - e0) < 1e-8) return 0;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function cosineEase(u) {
  return 0.5 - 0.5 * Math.cos(clamp01(u) * Math.PI);
}

function hashSeed(text) {
  let h = 2166136261;
  const s = String(text || "owl");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 10_000;
}

/**
 * Resolves smooth 3-station horizontal patrol position (-1..+1) AND instantaneous
 * normalized horizontal velocity (-1..+1) so foot stepping ONLY occurs when the owl
 * is genuinely walking between stations (zero原地滑步!).
 */
export function samplePuppetPatrol(elapsedMs, { state = "idle", tps = 0, allowPatrol = true } = {}) {
  const isTurbo = state === "turbo" || Number(tps) >= 5_000;
  const isPatrolling = allowPatrol && (state === "running" || state === "work" || isTurbo);
  if (!isPatrolling) {
    return { xNorm: 0, velNorm: 0, facing: 1, moving: false };
  }

  const cycleMs = isTurbo ? 7_600 : 10_800;
  const p = ((Math.max(0, Number(elapsedMs) || 0)) % cycleMs) / cycleMs;

  // Segments with generous calm station holds so the owl inspects its ledger between walks:
  // [0.00..0.18] Center desk work (stationary)
  // [0.18..0.34] Walk right: 0 -> +1
  // [0.34..0.54] Right station ledger check (stationary)
  // [0.54..0.76] Walk left: +1 -> -1
  // [0.76..0.90] Left station check (stationary)
  // [0.90..1.00] Return center: -1 -> 0
  if (p < 0.18) return { xNorm: 0, velNorm: 0, facing: 1, moving: false };
  if (p < 0.34) {
    const u = (p - 0.18) / 0.16;
    return { xNorm: cosineEase(u), velNorm: Math.sin(u * Math.PI), facing: 1, moving: true };
  }
  if (p < 0.54) return { xNorm: 1, velNorm: 0, facing: 1, moving: false };
  if (p < 0.76) {
    const u = (p - 0.54) / 0.22;
    return { xNorm: 1 - 2 * cosineEase(u), velNorm: -Math.sin(u * Math.PI), facing: -1, moving: true };
  }
  if (p < 0.90) return { xNorm: -1, velNorm: 0, facing: -1, moving: false };
  const u = (p - 0.90) / 0.10;
  return { xNorm: -1 + cosineEase(u), velNorm: Math.sin(u * Math.PI), facing: 1, moving: true };
}

/**
 * Selects which of the 4 pixel-locked painterly head expressions to display.
 * Natural calm blink cadence (~4.1s with occasional double-blink), never frantic.
 */
export function resolvePuppetExpression(
  elapsedMs,
  {
    state = "idle",
    seedOffsetMs = 0,
    pokedAgoMs = Number.POSITIVE_INFINITY,
  } = {},
) {
  const poked = Number.isFinite(pokedAgoMs) && pokedAgoMs >= 0 && pokedAgoMs < 1_350;
  if (poked || state === "jumping" || state === "done") {
    return "head_happy";
  }
  if (state === "sleep") {
    return "head_blink";
  }

  const t = Math.max(0, (Number(elapsedMs) || 0) + (Number(seedOffsetMs) || 0));
  if (state === "failed") {
    // Slow heavy weary blinks
    const weary = (t % 3_200) / 3_200;
    return weary < 0.62 ? "head_blink" : "head_neutral";
  }

  // Natural crisp 125ms blink every ~4.1s (occasional double blink every 3rd cycle)
  const blinkCycle = 4_100;
  const blinkIdx = Math.floor(t / blinkCycle);
  const inBlink = t % blinkCycle;
  if (inBlink < 125) return "head_blink";
  if (blinkIdx % 3 === 2 && inBlink >= 250 && inBlink < 365) return "head_blink";

  if (state === "running" || state === "work" || state === "turbo" || state === "review") {
    return "head_focus";
  }
  return "head_neutral";
}

/**
 * Maps telemetry state to subtle, palette-matched glow accents anchored on the
 * chest arc-reactor, goggle lenses, ledger edges, and reflected desk light pool.
 */
export function resolvePuppetTelemetryGlow(effectiveAct = "chill", tps = 0) {
  const act = String(effectiveAct || "chill");
  const loadBoost = clamp01((Number(tps) || 0) / 10_000);

  if (act === "turbo") {
    return {
      coreRgb: "255, 196, 66",
      lensRgb: "90, 232, 255",
      deskRgb: "255, 184, 56",
      intensity: 0.78 + loadBoost * 0.16,
      pulsePeriodMs: 780,
    };
  }
  if (act === "waiting") {
    return {
      coreRgb: "255, 182, 46",
      lensRgb: "255, 196, 72",
      deskRgb: "255, 176, 42",
      intensity: 0.72,
      pulsePeriodMs: 1_100,
    };
  }
  if (act === "work" || act === "running" || act === "done" || act === "jumping") {
    return {
      coreRgb: "56, 236, 200",
      lensRgb: "64, 224, 255",
      deskRgb: "48, 224, 182",
      intensity: 0.62 + loadBoost * 0.22,
      pulsePeriodMs: 1_350,
    };
  }
  if (act === "review") {
    return {
      coreRgb: "120, 214, 255",
      lensRgb: "168, 176, 255",
      deskRgb: "110, 196, 255",
      intensity: 0.60,
      pulsePeriodMs: 1_800,
    };
  }
  if (act === "failed") {
    return {
      coreRgb: "255, 92, 108",
      lensRgb: "255, 110, 122",
      deskRgb: "235, 76, 96",
      intensity: 0.36,
      pulsePeriodMs: 2_600,
    };
  }
  if (act === "sleep") {
    return {
      coreRgb: "72, 168, 236",
      lensRgb: "64, 148, 220",
      deskRgb: "58, 140, 212",
      intensity: 0.22,
      pulsePeriodMs: 4_200,
    };
  }
  // chill / idle / standby
  return {
    coreRgb: "64, 218, 255",
    lensRgb: "82, 224, 255",
    deskRgb: "54, 196, 240",
    intensity: 0.48,
    pulsePeriodMs: 2_600,
  };
}

/**
 * Evaluates the full hierarchical 2D puppet pose in logical rig coordinates (360 x 404).
 * Every transform is smooth, bounded, volume-conserving, and free of sharp derivative cusps.
 */
export function sampleOwlPuppetPose(
  elapsedMs,
  {
    state = "idle",
    effectiveAct = "chill",
    tps = 0,
    allowPatrol = false,
    maxPatrolPx = 36,
    reduceMotion = false,
    seedKey = "ledger-owl",
    pointerX = 0,
    pointerY = 0,
    pointerActive = false,
    pokedAgoMs = Number.POSITIVE_INFINITY,
  } = {},
) {
  const seedOffsetMs = hashSeed(seedKey);
  const t = Math.max(0, Number(elapsedMs) || 0);
  const expression = resolvePuppetExpression(t, { state, seedOffsetMs, pokedAgoMs });
  const glowTheme = resolvePuppetTelemetryGlow(effectiveAct, tps);

  // Reduced motion: calm grounded standing pose with gentle telemetry glow pulse only
  if (reduceMotion) {
    const gentlePulse = 0.88 + 0.12 * Math.sin(((t % glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * Math.PI * 2);
    return {
      expression: state === "sleep" ? "head_blink" : state === "failed" ? "head_blink" : "head_neutral",
      rootX: 0,
      rootY: 0,
      flipX: false,
      torsoX: 0,
      torsoY: state === "sleep" ? 6 : 0,
      torsoRot: 0,
      torsoScaleX: 1,
      torsoScaleY: 1,
      headX: 0,
      headY: 0,
      headRot: 0,
      wingRRot: 0,
      wingRY: 0,
      wingLRot: 0,
      wingLY: 0,
      ledgerX: 0,
      ledgerY: 0,
      ledgerRot: 0,
      ledgerScale: 1,
      footRY: 0,
      footRRot: 0,
      footLY: 0,
      footLRot: 0,
      shadowScale: 1,
      shadowAlpha: 0.72,
      glowTheme,
      glowPulse: gentlePulse,
      sleepPhase: state === "sleep" ? (t % 3_600) / 3_600 : -1,
      earRRot: 0,
      earLRot: 0,
      armRRot: 0,
      armRY: 0,
      armLRot: 0,
      armLY: 0,
      tailRot: 0,
      ribbonRot: 0,
    };
  }

  const tau = Math.PI * 2;
  const ts = t + seedOffsetMs;
  const isTurbo = state === "turbo" || Number(tps) >= 5_000;
  const isWorking = state === "running" || state === "work" || isTurbo;
  const isWaiting = state === "waiting";
  const isReview = state === "review";
  const isStandby = state === "standby";
  const isFailed = state === "failed";
  const isSleep = state === "sleep";
  const isJumping = state === "jumping" || state === "done";

  const poked = Number.isFinite(pokedAgoMs) && pokedAgoMs >= 0 && pokedAgoMs < 1_350;
  const pokeU = poked ? clamp01(pokedAgoMs / 1_350) : 1;

  // 1. Patrol horizontal motion & velocity (feet only step when moving!)
  const patrol = samplePuppetPatrol(ts * 0.85, { state, tps, allowPatrol });
  const safePatrolPx = Math.max(0, Math.min(72, Number(maxPatrolPx) || 0));
  const rootX = allowPatrol ? patrol.xNorm * safePatrolPx : 0;
  const moveStrength = Math.abs(patrol.velNorm);

  // 2. Calm organic breathing with analytic phase-delayed follow-through
  const breathPeriod = isSleep ? 4_400 : isFailed ? 3_800 : isWorking ? (isTurbo ? 1_450 : 1_900) : isWaiting ? 1_650 : 3_200;
  const breath = Math.sin((ts / breathPeriod) * tau);
  const breathLag = Math.sin(((ts - 110) / breathPeriod) * tau);
  const breathAmp = isSleep ? 0.022 : isWorking ? 0.018 : 0.013;

  // Base volume-conserving torso breathing (zero visual shrinking/bloating!)
  let rootY = 0;
  let torsoX = 0;
  let torsoY = -breath * (isSleep ? 2.4 : 1.8);
  let torsoRot = Math.sin((ts / (breathPeriod * 1.6)) * tau) * 0.014;
  let torsoScaleX = 1 - breath * breathAmp * 0.65;
  let torsoScaleY = 1 + breath * breathAmp;

  // Secondary delayed head & limb rest motion
  let headX = 0;
  let headY = -breathLag * 1.4;
  let headRot = Math.sin((ts / 6_200) * tau) * 0.045; // slow gentle curious owl tilt
  let wingRRot = breathLag * 0.028;
  let wingRY = -breathLag * 1.2;
  let wingLRot = -breathLag * 0.022;
  let wingLY = -breathLag * 1.0;
  let ledgerX = 0;
  let ledgerY = -breathLag * 1.4;
  let ledgerRot = breathLag * 0.018;
  let ledgerScale = 1;

  let footRY = 0;
  let footRRot = 0;
  let footLY = 0;
  let footLRot = 0;

  // 3. State-specific animation choreography (smooth, expressive, never jittery!)
  if (isSleep) {
    // Cozy fluffed roosting ball settled warmly onto the desk
    torsoY = 8 + (1 - breath) * 1.6;
    torsoScaleX = 1.035 + breath * 0.016;
    torsoScaleY = 0.945 - breath * 0.014;
    headY = 6 + (1 - breathLag) * 1.4;
    headRot = 0.065 + Math.sin((ts / 5_600) * tau) * 0.022;
    wingRRot = -0.05 + breathLag * 0.014;
    wingLRot = 0.06 - breathLag * 0.012;
    ledgerY = 5;
    ledgerRot = 0.06;
  } else if (isFailed) {
    // Subdued slumped posture + slow weary head shake
    const shakeWindow = (ts % 4_200) / 4_200;
    const shake = shakeWindow < 0.32 ? Math.sin((shakeWindow / 0.32) * tau) * Math.sin((shakeWindow / 0.32) * Math.PI) : 0;
    torsoY = 6 + (1 - breath) * 1.2;
    torsoScaleX = 1.02;
    torsoScaleY = 0.96;
    headY = 5;
    headRot = -0.05 + shake * 0.085;
    wingRRot = -0.06;
    wingLRot = 0.08;
    ledgerY = 6;
    ledgerRot = 0.12;
  } else if (isWaiting) {
    // High-salience, warm friendly double right-wing wave + curious 9° owl head tilt + gentle hop
    const waitCycle = (ts % 2_600) / 2_600;
    // Double wave in [0.06..0.56], calm expectant rest in [0.56..1.0]
    const waveEnv = waitCycle > 0.06 && waitCycle < 0.58
      ? Math.sin(((waitCycle - 0.06) / 0.52) * Math.PI)
      : 0;
    const waveOsc = Math.sin(((waitCycle - 0.06) / 0.52) * tau * 2.0);
    // Sweep cleanly from tucked rest (-1.12) up to raised friendly wave (~+0.02..+0.14)
    wingRRot = 1.04 * waveEnv + 0.18 * waveEnv * waveOsc;
    wingRY = -4 * waveEnv;

    // Gentle cheerful attention bounce during wave onset
    const hopEnv = waitCycle > 0.06 && waitCycle < 0.28
      ? Math.sin(((waitCycle - 0.06) / 0.22) * Math.PI)
      : 0;
    rootY = -12 * hopEnv;
    torsoScaleX = 1 - 0.03 * hopEnv;
    torsoScaleY = 1 + 0.035 * hopEnv;
    headRot = -0.13 * (0.45 + 0.55 * waveEnv); // charming curious owl head tilt!
    headY = -2 * waveEnv;
    wingLRot = -0.05 * waveEnv;
    ledgerY = -3 * waveEnv;
  } else if (isReview) {
    // Deliberate ledger inspection: raises glowing clipboard slightly closer & nods thoughtfully
    const reviewCycle = (ts % 3_800) / 3_800;
    const nod = Math.sin(reviewCycle * tau * 2.0) * Math.sin(reviewCycle * Math.PI);
    torsoRot = 0.025;
    headRot = 0.085 + 0.035 * nod; // leans gently right toward clipboard
    headX = 3;
    headY = 2 + 2.5 * nod;
    ledgerX = -10;
    ledgerY = -14 + 2.2 * Math.sin(reviewCycle * tau);
    ledgerRot = -0.14;
    ledgerScale = 1.07;
    wingLRot = -0.12 + 0.04 * Math.sin(reviewCycle * tau);
    wingLY = -6;
    wingRRot = 0.20 + 0.06 * nod;
  } else if (isStandby) {
    // Calm desk-ready watchfulness with periodic quick glance toward ledger
    const glanceCycle = (ts % 5_400) / 5_400;
    const glance = glanceCycle > 0.20 && glanceCycle < 0.52
      ? Math.sin(((glanceCycle - 0.20) / 0.32) * Math.PI)
      : 0;
    headRot = 0.08 * glance + Math.sin((ts / 6_200) * tau) * 0.025;
    headX = 2.5 * glance;
    ledgerY = -5 * glance - breathLag * 1.4;
    ledgerRot = -0.06 * glance;
    wingRRot = 0.06 * glance + breathLag * 0.025;
  } else if (isWorking) {
    // Grounded locomotion + focused station coding (ZERO ice-skating!)
    const stridePeriod = isTurbo ? 460 : 620;
    const stridePhase = ((ts / stridePeriod) * tau);
    const s = Math.sin(stridePhase);
    // Smooth double-frequency bounce (raised cosine, zero V-cusp!)
    const stepBounce = 0.5 - 0.5 * Math.cos(stridePhase * 2);

    // Step animation scales strictly by actual movement strength!
    const stepAmt = allowPatrol ? moveStrength : (isTurbo ? 0.55 : 0.32);
    footRY = -Math.max(0, s) * 11 * stepAmt;
    footRRot = Math.max(0, s) * 0.16 * stepAmt;
    footLY = -Math.max(0, -s) * 11 * stepAmt;
    footLRot = -Math.max(0, -s) * 0.16 * stepAmt;

    // Gentle rhythmic waddle body tilt & lift coupled to foot steps
    rootY = -stepBounce * (isTurbo ? 8.5 : 5.5) * stepAmt;
    torsoRot = (patrol.velNorm * 0.055) + s * 0.032 * stepAmt;
    torsoScaleX = 1 + (0.5 - stepBounce) * 0.025 * stepAmt;
    torsoScaleY = 1 - (0.5 - stepBounce) * 0.028 * stepAmt;

    // Owl head stays smoothly stabilized while striding, leaning forward/alert in TURBO
    headRot = -torsoRot * 0.45 + (1 - stepAmt) * 0.06;
    headY = (isTurbo ? -2 : 0) + (0.5 - stepBounce) * 1.8 * stepAmt;

    // Wings swing naturally when walking; steady poised balance when checking ledger at station
    wingRRot = (0.28 + 0.26 * s) * stepAmt + (1 - stepAmt) * (0.16 + 0.05 * Math.sin((ts / 1_400) * tau));
    wingLRot = (-0.08 - 0.08 * s) * stepAmt + (1 - stepAmt) * -0.06;
    ledgerX = -4 * (1 - stepAmt);
    ledgerY = -7 * (1 - stepAmt) - stepBounce * 3 * stepAmt;
    ledgerRot = -0.08 * (1 - stepAmt) + s * 0.04 * stepAmt;
    ledgerScale = isTurbo ? 1.05 : 1.02;
  } else {
    // Calm CHILL / IDLE: long peaceful stillness with occasional curious owl tilt
    const tiltCycle = (ts % 7_400) / 7_400;
    const curious = tiltCycle > 0.35 && tiltCycle < 0.68
      ? Math.sin(((tiltCycle - 0.35) / 0.33) * Math.PI)
      : 0;
    headRot = -0.095 * curious + Math.sin((ts / 5_800) * tau) * 0.022;
    wingRRot = 0.04 * curious + breathLag * 0.024;
  }

  // 4. Celebratory Jump Arc (`jumping` / `done` OR interactive user poke!)
  if (isJumping || poked) {
    const u = poked ? pokeU : ((t % 1_450) / 1_450);
    let jumpY = 0;
    let sx = 1;
    let sy = 1;
    let spread = 0;

    if (u < 0.16) {
      // Crisp anticipation crouch
      const c = Math.sin((u / 0.16) * Math.PI);
      jumpY = 4 * c;
      sx = 1 + 0.06 * c;
      sy = 1 - 0.065 * c;
      spread = 0.10 * c;
    } else if (u < 0.72) {
      // Smooth joyful parabolic leap with happy wing spread!
      const lu = (u - 0.16) / 0.56;
      const arc = Math.sin(lu * Math.PI);
      jumpY = -36 * arc;
      sx = 1 - 0.035 * arc;
      sy = 1 + 0.045 * arc;
      spread = arc * (1.02 + 0.14 * Math.sin(lu * tau * 2.0));
    } else {
      // Soft cushioned landing squash & smooth settle
      const su = (u - 0.72) / 0.28;
      const settle = Math.sin(su * Math.PI) * Math.exp(-su * 2.0);
      jumpY = 3.5 * settle;
      sx = 1 + 0.048 * settle;
      sy = 1 - 0.052 * settle;
      spread = 0.34 * (1 - su);
    }

    rootY += jumpY;
    torsoScaleX *= sx;
    torsoScaleY *= sy;
    wingRRot = Math.max(wingRRot, spread);
    wingLRot = Math.min(wingLRot, -spread * 0.42);
    ledgerY -= Math.max(0, -jumpY * 0.22);
    ledgerRot -= spread * 0.18;
    if (jumpY < -6) {
      footRY = 6;
      footLY = 6;
      footRRot = 0.12;
      footLRot = -0.12;
    }
    headRot = Math.sin(u * tau) * 0.06;
  }

  // 5. Subtle, organic pointer awareness (never creepy or jumpy!)
  if (pointerActive && !isSleep && !isFailed) {
    const px = clamp(Number(pointerX) || 0, -1, 1);
    const py = clamp(Number(pointerY) || 0, -1, 1);
    headRot += px * 0.075;
    headX += px * 4.5;
    headY += py * 2.5;
  }

  const airHeight = Math.max(0, -rootY);
  const shadowScale = clamp(1 - airHeight * 0.0085, 0.62, 1.05);
  const shadowAlpha = clamp(0.74 - airHeight * 0.011, 0.34, 0.78);
  const glowPulse = 0.86 + 0.14 * Math.sin(((t % glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * tau);

  return {
    expression,
    rootX,
    rootY,
    flipX: false,
    torsoX,
    torsoY,
    torsoRot,
    torsoScaleX,
    torsoScaleY,
    headX,
    headY,
    headRot,
    wingRRot,
    wingRY,
    wingLRot,
    wingLY,
    ledgerX,
    ledgerY,
    ledgerRot,
    ledgerScale,
    footRY,
    footRRot,
    footLY,
    footLRot,
    shadowScale,
    shadowAlpha,
    glowTheme,
    glowPulse,
    sleepPhase: isSleep ? (t % 3_600) / 3_600 : -1,
    earRRot: 0,
    earLRot: 0,
    armRRot: 0,
    armRY: 0,
    armLRot: 0,
    armLY: 0,
    tailRot: 0,
    ribbonRot: 0,
  };
}

/**
 * Evaluates the full hierarchical 2D cutout puppet pose for Xunxun (循循) in logical
 * rig coordinates (360 x 440): minimalist matte-vinyl collectible bunny with independent
 * bouncy scalloped ears, teardrop arm waves, and true springy bunny-hop patrol locomotion.
 */
export function sampleXunxunPuppetPose(
  elapsedMs,
  {
    state = "idle",
    effectiveAct = "chill",
    tps = 0,
    allowPatrol = false,
    maxPatrolPx = 36,
    reduceMotion = false,
    seedKey = "xunxun",
    pointerX = 0,
    pointerY = 0,
    pointerActive = false,
    pokedAgoMs = Number.POSITIVE_INFINITY,
  } = {},
) {
  const seedOffsetMs = hashSeed(seedKey);
  const t = Math.max(0, Number(elapsedMs) || 0);
  const expression = resolvePuppetExpression(t, { state, seedOffsetMs, pokedAgoMs });
  const rawGlow = resolvePuppetTelemetryGlow(effectiveAct, tps);
  // Harmonize floor reflection with Xunxun's sage-green collar & warm-coral swallowtail palette
  const glowTheme = (effectiveAct === "chill" || effectiveAct === "idle" || effectiveAct === "standby")
    ? { ...rawGlow, deskRgb: "144, 186, 168", intensity: 0.34 }
    : (effectiveAct === "waiting" || effectiveAct === "turbo")
      ? { ...rawGlow, deskRgb: "238, 128, 96", intensity: 0.56 }
      : { ...rawGlow, intensity: rawGlow.intensity * 0.78 };

  if (reduceMotion) {
    const gentlePulse = 0.88 + 0.12 * Math.sin(((t % glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * Math.PI * 2);
    return {
      expression: state === "sleep" || state === "failed" ? "head_blink" : "head_neutral",
      rootX: 0,
      rootY: 0,
      flipX: false,
      torsoX: 0,
      torsoY: state === "sleep" ? 6 : 0,
      torsoRot: 0,
      torsoScaleX: 1,
      torsoScaleY: 1,
      headX: 0,
      headY: 0,
      headRot: 0,
      earRRot: state === "sleep" ? -0.18 : 0,
      earLRot: state === "sleep" ? 0.18 : 0,
      armRRot: 0,
      armRY: 0,
      armLRot: 0,
      armLY: 0,
      tailRot: 0,
      ribbonRot: 0,
      wingRRot: 0,
      wingRY: 0,
      wingLRot: 0,
      wingLY: 0,
      ledgerX: 0,
      ledgerY: 0,
      ledgerRot: 0,
      ledgerScale: 1,
      footRY: 0,
      footRRot: 0,
      footLY: 0,
      footLRot: 0,
      shadowScale: 1,
      shadowAlpha: 0.72,
      glowTheme,
      glowPulse: gentlePulse,
      sleepPhase: state === "sleep" ? (t % 3_600) / 3_600 : -1,
    };
  }

  const tau = Math.PI * 2;
  const ts = t + seedOffsetMs;
  const isTurbo = state === "turbo" || Number(tps) >= 5_000;
  const isWorking = state === "running" || state === "work" || isTurbo;
  const isWaiting = state === "waiting";
  const isReview = state === "review";
  const isStandby = state === "standby";
  const isFailed = state === "failed";
  const isSleep = state === "sleep";
  const isJumping = state === "jumping" || state === "done";

  const poked = Number.isFinite(pokedAgoMs) && pokedAgoMs >= 0 && pokedAgoMs < 1_350;
  const pokeU = poked ? clamp01(pokedAgoMs / 1_350) : 1;

  const patrol = samplePuppetPatrol(ts * 0.9, { state, tps, allowPatrol });
  const safePatrolPx = Math.max(0, Math.min(72, Number(maxPatrolPx) || 0));
  const rootX = allowPatrol ? patrol.xNorm * safePatrolPx : 0;
  const moveStrength = Math.abs(patrol.velNorm);

  const breathPeriod = isSleep ? 4_200 : isFailed ? 3_600 : isWorking ? (isTurbo ? 1_380 : 1_800) : isWaiting ? 1_550 : 3_000;
  const breath = Math.sin((ts / breathPeriod) * tau);
  const breathLag = Math.sin(((ts - 125) / breathPeriod) * tau);
  const earLag = Math.sin(((ts - 185) / breathPeriod) * tau);
  const breathAmp = isSleep ? 0.022 : isWorking ? 0.018 : 0.014;

  let rootY = 0;
  let torsoX = 0;
  let torsoY = -breath * (isSleep ? 2.2 : 1.7);
  let torsoRot = Math.sin((ts / (breathPeriod * 1.7)) * tau) * 0.015;
  let torsoScaleX = 1 - breath * breathAmp * 0.68;
  let torsoScaleY = 1 + breath * breathAmp;

  let headX = 0;
  let headY = -breathLag * 1.4;
  let headRot = Math.sin((ts / 5_800) * tau) * 0.038;
  let earRRot = -0.025 * earLag;
  let earLRot = 0.025 * earLag;
  let armRRot = breathLag * 0.035;
  let armRY = -breathLag * 0.9;
  let armLRot = -breathLag * 0.035;
  let armLY = -breathLag * 0.9;
  // Independent cotton-puff tail wag & silky coral swallowtail ribbon breeze follow-through!
  let tailRot = Math.sin((ts / 2_300) * tau) * 0.09;
  let ribbonRot = Math.sin(((ts - 160) / 2_100) * tau) * 0.10 + Math.sin((ts / 1_150) * tau) * 0.035;

  let footRY = 0;
  let footRRot = 0;
  let footLY = 0;
  let footLRot = 0;

  if (isSleep) {
    torsoY = 8 + (1 - breath) * 1.5;
    torsoScaleX = 1.036 + breath * 0.015;
    torsoScaleY = 0.946 - breath * 0.014;
    headY = 5 + (1 - breathLag) * 1.3;
    headRot = 0.055 + Math.sin((ts / 5_400) * tau) * 0.018;
    earRRot = -0.22 - breathLag * 0.03;
    earLRot = 0.22 + breathLag * 0.03;
    armRRot = -0.05;
    armLRot = 0.05;
    tailRot = Math.sin((ts / 4_400) * tau) * 0.03;
    ribbonRot = 0.08 + breathLag * 0.03;
  } else if (isFailed) {
    const shakeWindow = (ts % 4_200) / 4_200;
    const shake = shakeWindow < 0.32 ? Math.sin((shakeWindow / 0.32) * tau) * Math.sin((shakeWindow / 0.32) * Math.PI) : 0;
    torsoY = 6 + (1 - breath) * 1.1;
    torsoScaleX = 1.02;
    torsoScaleY = 0.965;
    headY = 4;
    headRot = -0.04 + shake * 0.08;
    earRRot = -0.24 - shake * 0.08;
    earLRot = 0.24 - shake * 0.08;
    armRRot = -0.06;
    armLRot = 0.06;
    tailRot = -0.04;
    ribbonRot = 0.12 - shake * 0.06;
  } else if (isWaiting) {
    // Cheerful double arm wave + perky bouncing ears + wagging cotton tail + fluttering ribbon!
    const waitCycle = (ts % 2_400) / 2_400;
    const waveEnv = waitCycle > 0.06 && waitCycle < 0.58
      ? Math.sin(((waitCycle - 0.06) / 0.52) * Math.PI)
      : 0;
    const waveOsc = Math.sin(((waitCycle - 0.06) / 0.52) * tau * 2.0);
    armRRot = 2.08 * waveEnv + 0.16 * waveEnv * waveOsc;
    armLRot = -0.34 * waveEnv - 0.10 * waveEnv * waveOsc;
    armRY = -10 * waveEnv;

    const hopEnv = waitCycle > 0.06 && waitCycle < 0.30
      ? Math.sin(((waitCycle - 0.06) / 0.24) * Math.PI)
      : 0;
    rootY = -16 * hopEnv;
    torsoScaleX = 1 - 0.038 * hopEnv;
    torsoScaleY = 1 + 0.044 * hopEnv;
    headRot = -0.09 * (0.4 + 0.6 * waveEnv);
    earRRot = 0.09 * waveEnv - 0.14 * hopEnv;
    earLRot = -0.09 * waveEnv + 0.14 * hopEnv;
    tailRot = 0.24 * waveEnv * Math.sin((ts / 240) * tau) + 0.12 * hopEnv;
    ribbonRot = -0.26 * hopEnv - 0.14 * waveEnv + 0.06 * waveOsc;
    if (hopEnv > 0.25) {
      footRY = 4 * hopEnv;
      footLY = 4 * hopEnv;
    }
  } else if (isReview) {
    const reviewCycle = (ts % 3_600) / 3_600;
    const nod = Math.sin(reviewCycle * tau * 2.0) * Math.sin(reviewCycle * Math.PI);
    torsoRot = 0.02;
    headRot = 0.09 + 0.032 * nod;
    headY = 1.5 + 2.2 * nod;
    // Thoughtful asymmetric ear tilt (left ear curious perk, right ear soft tilt)
    earRRot = -0.09 - 0.05 * nod;
    earLRot = -0.04 + 0.05 * nod;
    armRRot = 0.22 + 0.08 * nod;
    armLRot = -0.18 - 0.05 * nod;
  } else if (isStandby) {
    const perkCycle = (ts % 5_000) / 5_000;
    const perk = perkCycle > 0.18 && perkCycle < 0.48
      ? Math.sin(((perkCycle - 0.18) / 0.30) * Math.PI)
      : 0;
    headRot = -0.07 * perk + Math.sin((ts / 6_000) * tau) * 0.022;
    earRRot = 0.06 * perk - 0.02 * earLag;
    earLRot = -0.12 * perk + 0.02 * earLag;
    armRRot = 0.08 * perk + breathLag * 0.03;
  } else if (isWorking) {
    // True springy bunny hops while moving between stations; feet firmly planted when working at station!
    const hopPeriod = isTurbo ? 420 : 560;
    const hopPhase = ((ts / hopPeriod) * tau);
    const hopArc = 0.5 - 0.5 * Math.cos(hopPhase); // C-infinity raised cosine hop (0..1)
    const hopVel = Math.sin(hopPhase);
    const hopAmt = allowPatrol ? moveStrength : (isTurbo ? 0.52 : 0.28);

    rootY = -hopArc * (isTurbo ? 18 : 12.5) * hopAmt;
    footRY = hopArc * 5.5 * hopAmt;
    footLY = hopArc * 5.5 * hopAmt;
    footRRot = hopArc * 0.14 * hopAmt;
    footLRot = -hopArc * 0.14 * hopAmt;

    torsoRot = (patrol.velNorm * 0.065) + hopVel * 0.025 * hopAmt;
    torsoScaleX = 1 + (0.45 - hopArc) * 0.05 * hopAmt;
    torsoScaleY = 1 - (0.45 - hopArc) * 0.055 * hopAmt;

    headRot = -torsoRot * 0.4 + (1 - hopAmt) * 0.045;
    headY = (0.45 - hopArc) * 2.2 * hopAmt;
    // Tall ears trail backward on hop rise and flop gently on landing; steady perk at station!
    earRRot = (-0.16 * hopArc - 0.08 * patrol.velNorm) * hopAmt + (1 - hopAmt) * (0.04 * Math.sin((ts / 1_300) * tau));
    earLRot = (0.16 * hopArc - 0.08 * patrol.velNorm) * hopAmt + (1 - hopAmt) * (-0.04 * Math.sin((ts / 1_300) * tau));

    // Teardrop arms pump cheerfully while hopping, gentle focused typing rhythm at station!
    const typePulse = Math.sin((ts / (isTurbo ? 260 : 380)) * tau);
    armRRot = (0.34 * hopArc) * hopAmt + (1 - hopAmt) * (0.18 + 0.09 * typePulse);
    armLRot = (-0.34 * hopArc) * hopAmt + (1 - hopAmt) * (-0.18 + 0.09 * typePulse);
    tailRot = (0.24 * hopArc + 0.10 * hopVel) * hopAmt + (1 - hopAmt) * (0.08 * Math.sin((ts / 900) * tau));
    ribbonRot = (-0.28 * hopArc - 0.22 * patrol.velNorm) * hopAmt + (1 - hopAmt) * (-0.06 + 0.08 * Math.sin((ts / 1_450) * tau));
  } else {
    // Calm CHILL / IDLE: serene lightness with cute one-ear curious twitch & happy tail double-wag
    const earCycle = (ts % 6_800) / 6_800;
    const twitch = earCycle > 0.30 && earCycle < 0.58
      ? Math.sin(((earCycle - 0.30) / 0.28) * Math.PI)
      : 0;
    headRot = -0.075 * twitch + Math.sin((ts / 5_600) * tau) * 0.02;
    earRRot = -0.02 * earLag - 0.14 * twitch;
    earLRot = 0.02 * earLag + 0.05 * twitch;
    armRRot = 0.04 * twitch + breathLag * 0.026;
    armLRot = -0.04 * twitch - breathLag * 0.026;
    tailRot += 0.18 * twitch * Math.sin((ts / 280) * tau);
    ribbonRot -= 0.08 * twitch;
  }

  // Joyful rabbit binky leap (`jumping` / `done` / tap poke!)
  if (isJumping || poked) {
    const u = poked ? pokeU : ((t % 1_400) / 1_400);
    let jumpY = 0;
    let sx = 1;
    let sy = 1;
    let cheer = 0;

    if (u < 0.16) {
      const c = Math.sin((u / 0.16) * Math.PI);
      jumpY = 4.5 * c;
      sx = 1 + 0.068 * c;
      sy = 1 - 0.072 * c;
      cheer = 0.12 * c;
    } else if (u < 0.72) {
      const lu = (u - 0.16) / 0.56;
      const arc = Math.sin(lu * Math.PI);
      jumpY = -42 * arc;
      sx = 1 - 0.042 * arc;
      sy = 1 + 0.052 * arc;
      cheer = arc * (2.05 + 0.16 * Math.sin(lu * tau * 2.0));
    } else {
      const su = (u - 0.72) / 0.28;
      const settle = Math.sin(su * Math.PI) * Math.exp(-su * 2.1);
      jumpY = 4 * settle;
      sx = 1 + 0.055 * settle;
      sy = 1 - 0.058 * settle;
      cheer = 0.28 * (1 - su);
    }

    rootY += jumpY;
    torsoScaleX *= sx;
    torsoScaleY *= sy;
    armRRot = Math.max(armRRot, cheer);
    armLRot = Math.min(armLRot, -cheer);
    if (cheer > 0.95) {
      armRY -= 10 * Math.min(1, (cheer - 0.95) / 0.6);
      armLY -= 10 * Math.min(1, (cheer - 0.95) / 0.6);
    }
    earRRot -= cheer * 0.20;
    earLRot += cheer * 0.20;
    tailRot = 0.26 * Math.sin(u * tau * 3.0);
    ribbonRot = 0.16 * Math.min(1, cheer * 0.75);
    if (jumpY < -6) {
      footRY = 6.5;
      footLY = 6.5;
      footRRot = 0.16;
      footLRot = -0.16;
    }
    headRot = Math.sin(u * tau) * 0.07;
  }

  if (pointerActive && !isSleep && !isFailed) {
    const px = clamp(Number(pointerX) || 0, -1, 1);
    const py = clamp(Number(pointerY) || 0, -1, 1);
    headRot += px * 0.07;
    headX += px * 4;
    headY += py * 2.2;
    earRRot -= px * 0.04;
    earLRot -= px * 0.04;
  }

  const airHeight = Math.max(0, -rootY);
  const shadowScale = clamp(1 - airHeight * 0.0085, 0.58, 1.05);
  const shadowAlpha = clamp(0.74 - airHeight * 0.011, 0.32, 0.78);
  const glowPulse = 0.86 + 0.14 * Math.sin(((t % glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * tau);

  return {
    expression,
    rootX,
    rootY,
    flipX: false,
    torsoX,
    torsoY,
    torsoRot,
    torsoScaleX,
    torsoScaleY,
    headX,
    headY,
    headRot,
    earRRot,
    earLRot,
    armRRot,
    armRY,
    armLRot,
    armLY,
    tailRot,
    ribbonRot,
    wingRRot: 0,
    wingRY: 0,
    wingLRot: 0,
    wingLY: 0,
    ledgerX: 0,
    ledgerY: 0,
    ledgerRot: 0,
    ledgerScale: 1,
    footRY,
    footRRot,
    footLY,
    footLRot,
    shadowScale,
    shadowAlpha,
    glowTheme,
    glowPulse,
    sleepPhase: isSleep ? (t % 3_600) / 3_600 : -1,
  };
}

export function samplePuppetPose(species, elapsedMs, options = {}) {
  if (species === "xunxun") {
    return sampleXunxunPuppetPose(elapsedMs, options);
  }
  return sampleOwlPuppetPose(elapsedMs, options);
}
