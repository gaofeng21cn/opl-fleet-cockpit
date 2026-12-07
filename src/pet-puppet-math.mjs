/**
 * Pure deterministic 2D Layered Cutout Puppet animation solver for OPL Fleet Cockpit.
 *
 * Inspired by studio 2D cutout craft (Cult of the Lamb / Don't Starve / Duolingo):
 * - Zero 3D WebGL overhead, 100% locked character volume & foot grounding.
 * - Zero high-frequency twitching: smooth C-infinity cosine easing, explicit rest holds,
 *   and analytic phase-delayed secondary follow-through (immune to spring derivative spikes).
 * - Locomotion-coupled elliptical foot stepping: feet swing horizontally and lift vertically
 *   ONLY while horizontal patrol velocity is non-zero, planting firmly on the desk during
 *   station inspections (zero ice-skating).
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

function cosineEase(u) {
  return 0.5 - 0.5 * Math.cos(clamp01(u) * Math.PI);
}

function bellWindow(p, start, end) {
  if (p <= start || p >= end || end <= start) return 0;
  return Math.sin(((p - start) / (end - start)) * Math.PI);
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
 * normalized horizontal velocity (-1..+1) so foot stepping ONLY occurs when the companion
 * is genuinely walking/hopping between stations (zero原地滑步!).
 */
export function samplePuppetPatrol(elapsedMs, { state = "idle", tps = 0, allowPatrol = true } = {}) {
  const isTurbo = state === "turbo" || Number(tps) >= 5_000;
  const isPatrolling = allowPatrol && (state === "running" || state === "work" || isTurbo);
  if (!isPatrolling) {
    return { xNorm: 0, velNorm: 0, facing: 1, moving: false };
  }

  const cycleMs = isTurbo ? 7_600 : 10_800;
  const p = ((Math.max(0, Number(elapsedMs) || 0)) % cycleMs) / cycleMs;

  // Segments with generous calm station holds so the companion works at each station between walks:
  // [0.00..0.18] Center desk work (stationary)
  // [0.18..0.34] Walk right: 0 -> +1
  // [0.34..0.54] Right station check (stationary)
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
 * Natural calm blink cadence (~4.1s with occasional double-blink), joyful smile during
 * wave peaks & celebrations, and attentive focus glances during standby/work/review.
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

  if (state === "waiting") {
    // Warm welcoming smile during the main friendly wave crest, attentive neutral while expectant
    const waitPhase = (t % 2_500) / 2_500;
    if (waitPhase >= 0.16 && waitPhase <= 0.56) return "head_happy";
    return "head_neutral";
  }

  if (state === "standby") {
    // Brief focused check when glancing toward ledger/terminal
    const standbyPhase = (t % 5_200) / 5_200;
    if (standbyPhase >= 0.24 && standbyPhase <= 0.46) return "head_focus";
    return "head_neutral";
  }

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
      intensity: 0.74,
      pulsePeriodMs: 1_050,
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
      intensity: 0.62,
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
 * Evaluates the full hierarchical 2D puppet pose for Ledger Owl in logical rig coordinates (360 x 404).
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

  // Reduced motion: strictly grounded & zero locomotion, while preserving distinct readable state silhouettes!
  if (reduceMotion) {
    const gentlePulse = 0.88 + 0.12 * Math.sin(((t % glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * Math.PI * 2);
    const isWorkState = state === "running" || state === "work" || state === "turbo";
    const isRev = state === "review";
    const isWait = state === "waiting";
    const isJump = state === "jumping" || state === "done";
    const isSlp = state === "sleep";
    const isFail = state === "failed";
    const staticExpr = (isSlp || isFail)
      ? "head_blink"
      : (isWait || isJump)
        ? "head_happy"
        : (isWorkState || isRev)
          ? "head_focus"
          : "head_neutral";
    const ldx = isRev ? -11 : isWorkState ? -4 : 0;
    const ldy = isRev ? -15 : isWorkState ? -6 : isSlp ? 5 : isFail ? 8 : 0;
    return {
      expression: staticExpr,
      rootX: 0,
      rootY: 0,
      flipX: false,
      torsoX: 0,
      torsoY: isSlp ? 8 : isFail ? 6 : 0,
      torsoRot: isFail ? -0.04 : isRev ? 0.025 : 0,
      torsoScaleX: isSlp ? 1.03 : 1,
      torsoScaleY: isSlp ? 0.96 : 1,
      headX: isRev ? 3 : 0,
      headY: isSlp ? 6 : isFail ? 5 : 0,
      headRot: isWait ? -0.11 : isRev ? 0.09 : isSlp ? 0.07 : isFail ? -0.07 : 0,
      wingRRot: isWait || isJump ? 0.96 : isWorkState ? 0.18 : isSlp ? -0.06 : isFail ? -0.10 : 0,
      wingRY: isWait || isJump ? -3 : 0,
      wingLX: ldx * 0.68,
      wingLY: ldy * 0.72,
      wingLRot: isRev ? -0.10 : isFail ? 0.12 : 0,
      ledgerX: ldx,
      ledgerY: ldy,
      ledgerRot: isRev ? -0.18 : isWorkState ? -0.07 : isFail ? 0.16 : 0,
      ledgerScale: isRev ? 1.07 : 1,
      footRX: 0,
      footRY: 0,
      footRRot: 0,
      footLX: 0,
      footLY: 0,
      footLRot: 0,
      gazeX: isRev ? 0.45 : 0,
      gazeY: isRev ? 0.25 : 0,
      shadowScale: 1,
      shadowAlpha: 0.72,
      glowTheme,
      glowPulse: gentlePulse,
      sleepPhase: isSlp ? (t % 3_600) / 3_600 : -1,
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

  // 1. Patrol horizontal motion & velocity (feet only step when genuinely moving!)
  const patrol = samplePuppetPatrol(ts * 0.85, { state, tps, allowPatrol });
  const safePatrolPx = Math.max(0, Math.min(72, Number(maxPatrolPx) || 0));
  const rootX = allowPatrol ? patrol.xNorm * safePatrolPx : 0;
  const moveStrength = Math.abs(patrol.velNorm);

  // 2. Calm organic breathing with analytic phase-delayed follow-through
  const breathPeriod = isSleep ? 4_400 : isFailed ? 3_800 : isWorking ? (isTurbo ? 1_420 : 1_880) : isWaiting ? 1_620 : 3_200;
  const breath = Math.sin((ts / breathPeriod) * tau);
  const breathLag = Math.sin(((ts - 120) / breathPeriod) * tau);
  const wingLag = Math.sin(((ts - 180) / breathPeriod) * tau);
  const breathAmp = isSleep ? 0.022 : isWorking ? 0.018 : 0.013;

  // Base volume-conserving torso breathing (zero visual shrinking/bloating!)
  let rootY = 0;
  let torsoX = 0;
  let torsoY = -breath * (isSleep ? 2.4 : 1.8);
  let torsoRot = Math.sin((ts / (breathPeriod * 1.6)) * tau) * 0.015;
  let torsoScaleX = 1 - breath * breathAmp * 0.65;
  let torsoScaleY = 1 + breath * breathAmp;

  // Secondary delayed head & limb rest motion
  let headX = 0;
  let headY = -breathLag * 1.3;
  let headRot = Math.sin((ts / 6_200) * tau) * 0.042;
  let wingRRot = wingLag * 0.03;
  let wingRY = -wingLag * 1.1;
  let ledgerX = 0;
  let ledgerY = -breathLag * 1.4;
  let ledgerRot = breathLag * 0.018;
  let ledgerScale = 1;
  let wingLRot = -wingLag * 0.022;
  let gazeX = 0;
  let gazeY = 0;

  let footRX = 0;
  let footRY = 0;
  let footRRot = 0;
  let footLX = 0;
  let footLY = 0;
  let footLRot = 0;

  // 3. State-specific animation choreography (distinct silhouettes, fluid follow-through!)
  if (isSleep) {
    // Cozy fluffed roosting ball settled warmly onto the desk (head tucked right, wings wrapped close)
    torsoY = 9.2 + (1 - breath) * 1.7;
    torsoRot = 0.025 + breath * 0.008;
    torsoScaleX = 1.038 + breath * 0.015;
    torsoScaleY = 0.944 - breath * 0.014;
    headX = 2.0;
    headY = 6.8 + (1 - breathLag) * 1.4;
    headRot = 0.082 + Math.sin((ts / 5_600) * tau) * 0.02;
    wingRRot = -0.06 + wingLag * 0.014;
    wingLRot = 0.07 - wingLag * 0.012;
    ledgerX = -2;
    ledgerY = 5.5;
    ledgerRot = 0.08;
  } else if (isFailed) {
    // Unmistakable defeated slump (distinct from sleep: leans left-down, drooped wings, lowered ledger + slow sigh shake)
    const shakeWindow = (ts % 4_200) / 4_200;
    const shake = shakeWindow < 0.34 ? Math.sin((shakeWindow / 0.34) * tau) * Math.sin((shakeWindow / 0.34) * Math.PI) : 0;
    torsoX = -2.5;
    torsoY = 6.5 + (1 - breath) * 1.4;
    torsoRot = -0.048;
    torsoScaleX = 1.022;
    torsoScaleY = 0.962;
    headX = -3.5 + shake * 2.2;
    headY = 5.8;
    headRot = -0.095 + shake * 0.09;
    wingRRot = -0.11;
    wingRY = 3;
    wingLRot = 0.14;
    ledgerX = 4;
    ledgerY = 9.5;
    ledgerRot = 0.20;
    gazeY = 0.4;
  } else if (isWaiting) {
    // Crisp crouch anticipation -> cheerful hop -> wide friendly double right-wing wave (64% active visibility!)
    const waitCycle = (ts % 2_500) / 2_500;
    const crouchEnv = bellWindow(waitCycle, 0.02, 0.11);
    const hopEnv = bellWindow(waitCycle, 0.10, 0.34);
    const waveEnv = bellWindow(waitCycle, 0.09, 0.73);
    const waveOsc = Math.sin(((waitCycle - 0.09) / 0.64) * tau * 2.5);

    // Sweep cleanly from tucked rest (-1.08) up to raised friendly wave (-0.02..+0.18) while keeping root behind pauldron
    wingRRot = 1.06 * waveEnv + 0.19 * waveEnv * waveOsc - 0.05 * crouchEnv;
    wingRY = -3.5 * waveEnv + 2 * crouchEnv;

    rootY = 3.2 * crouchEnv - 15.5 * hopEnv;
    torsoX = -2.0 * waveEnv;
    torsoRot = 0.032 * waveEnv;
    torsoScaleX = 1 + 0.036 * crouchEnv - 0.034 * hopEnv;
    torsoScaleY = 1 - 0.038 * crouchEnv + 0.040 * hopEnv;

    headRot = -0.145 * (0.35 + 0.65 * waveEnv);
    headX = -2.5 * waveEnv;
    headY = -2.2 * waveEnv + 1.5 * crouchEnv;
    ledgerX = -3 * waveEnv;
    ledgerY = -4 * waveEnv;
    ledgerRot = -0.05 * waveEnv;
    wingLRot = -0.04 * waveEnv;
    gazeX = -0.25 * waveEnv;
    gazeY = -0.15 * waveEnv;
    if (hopEnv > 0.2) {
      footRY = 4.5 * hopEnv;
      footLY = 4.5 * hopEnv;
      footRRot = 0.09 * hopEnv;
      footLRot = -0.09 * hopEnv;
    }
  } else if (isReview) {
    // Deliberate ledger inspection: holds glowing clipboard up toward goggles, scans lines & double-nods thoughtfully
    const reviewCycle = (ts % 3_800) / 3_800;
    const nod = Math.sin(reviewCycle * tau * 2.0) * Math.sin(reviewCycle * Math.PI);
    const lineScan = Math.sin(reviewCycle * tau);
    torsoX = 2.0;
    torsoRot = 0.038;
    headRot = 0.115 + 0.045 * nod;
    headX = 4.5 + 2.2 * lineScan;
    headY = 2.2 + 3.2 * nod;
    ledgerX = -13;
    ledgerY = -18 + 2.4 * lineScan;
    ledgerRot = -0.22 + 0.025 * nod;
    ledgerScale = 1.08;
    wingLRot = -0.16 + 0.03 * lineScan;
    wingRRot = 0.28 + 0.07 * nod; // thoughtful chin/chest wing pose
    wingRY = -2.5;
    gazeX = 0.55 + 0.25 * lineScan;
    gazeY = 0.30;
  } else if (isStandby) {
    // Alert desk-ready watchfulness: upright poise, raised ledger, periodic crisp inspection glance
    const glanceCycle = (ts % 5_200) / 5_200;
    const glance = bellWindow(glanceCycle, 0.20, 0.52);
    torsoY -= 1.0;
    torsoRot = 0.022 * glance;
    headRot = 0.115 * glance + Math.sin((ts / 6_200) * tau) * 0.024;
    headX = 4.2 * glance;
    headY = 1.4 * glance - breathLag * 1.2;
    ledgerX = -6.5 * glance;
    ledgerY = -7.5 * glance - 2.0 - breathLag * 1.2;
    ledgerRot = -0.11 * glance;
    ledgerScale = 1 + 0.03 * glance;
    wingRRot = 0.14 * glance + wingLag * 0.028;
    wingLRot = -0.07 * glance;
    gazeX = 0.48 * glance;
    gazeY = 0.18 * glance;
  } else if (isWorking) {
    // Grounded elliptical 2D stride while moving + focused ledger checking when at station!
    const stridePeriod = isTurbo ? 440 : 600;
    const stridePhase = (ts / stridePeriod) * tau;
    const s = Math.sin(stridePhase);
    const c = Math.cos(stridePhase);
    // Smooth double-frequency bounce (raised cosine, zero V-cusp!)
    const stepBounce = 0.5 - 0.5 * Math.cos(stridePhase * 2);

    const stepAmt = allowPatrol ? moveStrength : (isTurbo ? 0.58 : 0.34);
    const dir = allowPatrol ? patrol.facing : 1;
    const strideSpanX = isTurbo ? 7.0 : 5.2;
    const strideLiftY = isTurbo ? 13.5 : 10.5;

    // Elliptical talon trajectory: lift on sin > 0 while swinging forward on cos!
    footRX = c * strideSpanX * dir * stepAmt;
    footRY = -Math.max(0, s) * strideLiftY * stepAmt;
    footRRot = (Math.max(0, s) * 0.18 - c * 0.06 * dir) * stepAmt;

    footLX = -c * strideSpanX * dir * stepAmt;
    footLY = -Math.max(0, -s) * strideLiftY * stepAmt;
    footLRot = (-Math.max(0, -s) * 0.18 + c * 0.06 * dir) * stepAmt;

    // Dynamic waddle sway + clear forward sprint lean in TURBO
    const forwardLean = isTurbo ? 0.078 * patrol.velNorm : 0.048 * patrol.velNorm;
    rootY = -stepBounce * (isTurbo ? 9.5 : 6.2) * stepAmt;
    torsoX = patrol.velNorm * (isTurbo ? 4.5 : 2.5);
    torsoRot = forwardLean + s * 0.038 * stepAmt + (1 - stepAmt) * (isTurbo ? 0.035 : 0.018);
    torsoScaleX = 1 + (0.5 - stepBounce) * 0.028 * stepAmt;
    torsoScaleY = 1 - (0.5 - stepBounce) * 0.030 * stepAmt;

    // Stabilized determined owl head + active feather-stylus pulse at station
    const stationPulse = Math.sin((ts / (isTurbo ? 320 : 520)) * tau);
    headRot = -torsoRot * 0.42 + (isTurbo ? 0.05 * dir * stepAmt : 0) + (1 - stepAmt) * (0.075 + 0.022 * stationPulse);
    headX = patrol.velNorm * (isTurbo ? 4.2 : 2.2) + (1 - stepAmt) * 2.5;
    headY = (isTurbo ? -2.2 : -0.5) + (0.5 - stepBounce) * 1.8 * stepAmt;

    wingRRot = (0.34 + 0.28 * s) * stepAmt + (1 - stepAmt) * (0.22 + 0.08 * stationPulse);
    wingRY = -2.0 * stepAmt;
    ledgerX = -6 * (1 - stepAmt);
    ledgerY = -10 * (1 - stepAmt) - stepBounce * 3.2 * stepAmt;
    ledgerRot = -0.12 * (1 - stepAmt) + s * 0.045 * stepAmt;
    ledgerScale = isTurbo ? 1.06 : 1.03;
    wingLRot = (-0.10 - 0.08 * s) * stepAmt + (1 - stepAmt) * -0.09;
    gazeX = allowPatrol && stepAmt > 0.25 ? 0.45 * dir : 0.38;
    gazeY = 0.18;
  } else {
    // Calm CHILL / IDLE: serene stillness punctuated by charming curious avian head-cock & delayed wing settle
    const tiltCycle = (ts % 7_200) / 7_200;
    const curious = bellWindow(tiltCycle, 0.32, 0.68);
    const curiousLag = bellWindow((tiltCycle - 0.025 + 1) % 1, 0.32, 0.68);
    torsoX = -2.2 * curious;
    torsoRot = -0.022 * curious + Math.sin((ts / 5_200) * tau) * 0.012;
    headRot = -0.135 * curious + Math.sin((ts / 5_800) * tau) * 0.022;
    headX = -3.0 * curious;
    headY += 1.2 * curious;
    wingRRot = 0.09 * curiousLag + wingLag * 0.026;
    ledgerY -= 2.0 * curiousLag;
    gazeX = -0.28 * curious;
  }

  // 4. Celebratory Jump Arc (`jumping` / `done` OR interactive user poke!)
  if (isJumping || poked) {
    const u = poked ? pokeU : ((t % 1_450) / 1_450);
    let jumpY = 0;
    let sx = 1;
    let sy = 1;
    let spread = 0;
    let headTuckY = 0;

    if (u < 0.16) {
      // Crisp anticipation crouch
      const c = Math.sin((u / 0.16) * Math.PI);
      jumpY = 4.2 * c;
      sx = 1 + 0.06 * c;
      sy = 1 - 0.064 * c;
      spread = 0.12 * c;
      headTuckY = 1.5 * c;
    } else if (u < 0.72) {
      // Joyful parabolic leap with happy wing spread & snug neck ruff!
      const lu = (u - 0.16) / 0.56;
      const arc = Math.sin(lu * Math.PI);
      jumpY = -34 * arc;
      sx = 1 - 0.032 * arc;
      sy = 1 + 0.040 * arc;
      spread = arc * (1.04 + 0.14 * Math.sin(lu * tau * 2.0));
      headTuckY = 2.4 * arc; // keeps neck feathers tightly overlapping chest collar at apex!
    } else {
      // Soft cushioned landing squash & delayed wing settle
      const su = (u - 0.72) / 0.28;
      const settle = Math.sin(su * Math.PI) * Math.exp(-su * 2.0);
      jumpY = 3.8 * settle;
      sx = 1 + 0.048 * settle;
      sy = 1 - 0.052 * settle;
      spread = 0.36 * (1 - cosineEase(su));
      headTuckY = 1.2 * settle;
    }

    rootY += jumpY;
    torsoScaleX *= sx;
    torsoScaleY *= sy;
    headY += headTuckY;
    wingRRot = Math.max(wingRRot, spread);
    wingLRot = Math.min(wingLRot, -spread * 0.36);
    ledgerY -= Math.max(0, -jumpY * 0.18);
    ledgerRot -= spread * 0.15;
    if (jumpY < -5) {
      footRY = 6;
      footLY = 6;
      footRRot = 0.14;
      footLRot = -0.14;
    }
    headRot = Math.sin(u * tau) * 0.065;
  }

  // 5. Subtle, organic pointer awareness (drives head tilt, slight torso follow, and goggle optic glint!)
  if (pointerActive && !isSleep && !isFailed) {
    const px = clamp(Number(pointerX) || 0, -1, 1);
    const py = clamp(Number(pointerY) || 0, -1, 1);
    torsoRot += px * 0.018;
    headRot += px * 0.082;
    headX += px * 5.2;
    headY += py * 2.8;
    gazeX = clamp(gazeX + px * 0.75, -1, 1);
    gazeY = clamp(gazeY + py * 0.75, -1, 1);
  }

  // Couple wing_l cleanly to ledger motion so the left wing cradles the clipboard as one unit!
  const wingLX = ledgerX * 0.68;
  const wingLY = -wingLag * 0.9 + ledgerY * 0.72;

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
    wingLX,
    wingLY,
    wingLRot,
    ledgerX,
    ledgerY,
    ledgerRot,
    ledgerScale,
    footRX,
    footRY,
    footRRot,
    footLX,
    footLY,
    footLRot,
    gazeX,
    gazeY,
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
 * rig coordinates (360 x 496): sculpted 2.5D painterly bunny with lead-and-follow
 * asymmetric ears, continuous non-flipping arm waves, fluttering coral swallowtail
 * silk ribbon, wagging cotton-puff tail, and springy bunny-hop patrol locomotion.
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
  // Harmonize floor & collar reflection with Xunxun's sage-green collar & warm-coral swallowtail palette
  const glowTheme = (effectiveAct === "chill" || effectiveAct === "idle" || effectiveAct === "standby")
    ? { ...rawGlow, coreRgb: "162, 214, 192", lensRgb: "246, 166, 146", deskRgb: "144, 186, 168", intensity: 0.36 }
    : (effectiveAct === "waiting" || effectiveAct === "turbo")
      ? { ...rawGlow, coreRgb: "252, 164, 118", lensRgb: "255, 186, 148", deskRgb: "238, 128, 96", intensity: 0.58 }
      : { ...rawGlow, coreRgb: "148, 224, 198", lensRgb: "244, 168, 152", intensity: rawGlow.intensity * 0.78 };

  if (reduceMotion) {
    const gentlePulse = 0.88 + 0.12 * Math.sin(((t % glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * Math.PI * 2);
    const isWorkState = state === "running" || state === "work" || state === "turbo";
    const isRev = state === "review";
    const isWait = state === "waiting";
    const isJump = state === "jumping" || state === "done";
    const isSlp = state === "sleep";
    const isFail = state === "failed";
    const staticExpr = (isSlp || isFail)
      ? "head_blink"
      : (isWait || isJump)
        ? "head_happy"
        : (isWorkState || isRev)
          ? "head_focus"
          : "head_neutral";
    return {
      expression: staticExpr,
      rootX: 0,
      rootY: 0,
      flipX: false,
      torsoX: 0,
      torsoY: isSlp ? 8 : isFail ? 6 : 0,
      torsoRot: isFail ? -0.035 : isRev ? 0.03 : 0,
      torsoScaleX: isSlp ? 1.03 : 1,
      torsoScaleY: isSlp ? 0.96 : 1,
      headX: 0,
      headY: isSlp ? 5 : isFail ? 4 : 0,
      headRot: isWait ? -0.09 : isRev ? 0.095 : isSlp ? 0.06 : isFail ? -0.07 : 0,
      earRRot: isSlp ? -0.20 : isFail ? -0.24 : isWait ? 0.06 : 0,
      earLRot: isSlp ? 0.20 : isFail ? 0.24 : isWorkState ? -0.08 : 0,
      armRRot: isWait || isJump ? 1.62 : isWorkState || isRev ? 0.20 : 0,
      armRY: 0,
      armLRot: isJump ? -1.62 : isWorkState || isRev ? -0.20 : 0,
      armLY: 0,
      tailRot: 0,
      ribbonRot: isFail ? 0.10 : 0,
      wingRRot: 0,
      wingRY: 0,
      wingLX: 0,
      wingLY: 0,
      wingLRot: 0,
      ledgerX: 0,
      ledgerY: 0,
      ledgerRot: 0,
      ledgerScale: 1,
      footRX: 0,
      footRY: 0,
      footRRot: 0,
      footLX: 0,
      footLY: 0,
      footLRot: 0,
      gazeX: 0,
      gazeY: 0,
      shadowScale: 1,
      shadowAlpha: 0.72,
      glowTheme,
      glowPulse: gentlePulse,
      sleepPhase: isSlp ? (t % 3_600) / 3_600 : -1,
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
  const earLag = Math.sin(((ts - 195) / breathPeriod) * tau);
  const breathAmp = isSleep ? 0.022 : isWorking ? 0.018 : 0.014;

  let rootY = 0;
  let torsoX = 0;
  let torsoY = -breath * (isSleep ? 2.2 : 1.7);
  let torsoRot = Math.sin((ts / (breathPeriod * 1.7)) * tau) * 0.016;
  let torsoScaleX = 1 - breath * breathAmp * 0.68;
  let torsoScaleY = 1 + breath * breathAmp;

  let headX = 0;
  let headY = -breathLag * 1.3;
  let headRot = Math.sin((ts / 5_800) * tau) * 0.036;
  let earRRot = -0.028 * earLag;
  let earLRot = 0.032 * earLag;
  let armRRot = breathLag * 0.038;
  let armRY = -breathLag * 0.7;
  let armLRot = -breathLag * 0.038;
  let armLY = -breathLag * 0.7;
  // Independent cotton-puff tail wag & silky coral swallowtail ribbon breeze follow-through!
  let tailRot = Math.sin((ts / 2_300) * tau) * 0.10;
  let ribbonRot = Math.sin(((ts - 170) / 2_100) * tau) * 0.11 + Math.sin((ts / 1_180) * tau) * 0.035;
  let gazeX = 0;
  let gazeY = 0;

  let footRX = 0;
  let footRY = 0;
  let footRRot = 0;
  let footLX = 0;
  let footLY = 0;
  let footLRot = 0;

  if (isSleep) {
    // Cozy sleeping bunny nestled warmly: relaxed draped ears, tucked paws, slow peaceful breath
    torsoY = 8.5 + (1 - breath) * 1.5;
    torsoRot = 0.022 + breath * 0.008;
    torsoScaleX = 1.038 + breath * 0.015;
    torsoScaleY = 0.945 - breath * 0.014;
    headX = 1.8;
    headY = 5.5 + (1 - breathLag) * 1.3;
    headRot = 0.068 + Math.sin((ts / 5_400) * tau) * 0.018;
    earRRot = -0.22 - earLag * 0.028;
    earLRot = 0.20 + earLag * 0.028;
    armRRot = -0.06;
    armLRot = 0.06;
    tailRot = Math.sin((ts / 4_400) * tau) * 0.03;
    ribbonRot = 0.09 + breathLag * 0.03;
  } else if (isFailed) {
    // Subdued slumped posture (distinct from sleep: leans left-down, low drooped ears, slow sigh shake)
    const shakeWindow = (ts % 4_200) / 4_200;
    const shake = shakeWindow < 0.34 ? Math.sin((shakeWindow / 0.34) * tau) * Math.sin((shakeWindow / 0.34) * Math.PI) : 0;
    torsoX = -2.2;
    torsoY = 6.2 + (1 - breath) * 1.2;
    torsoRot = -0.042;
    torsoScaleX = 1.022;
    torsoScaleY = 0.964;
    headX = -2.5 + shake * 2.0;
    headY = 4.6;
    headRot = -0.08 + shake * 0.085;
    earRRot = -0.28 - shake * 0.06;
    earLRot = 0.25 - shake * 0.06;
    armRRot = -0.08;
    armLRot = 0.08;
    tailRot = -0.08;
    ribbonRot = 0.14 - shake * 0.06;
    gazeY = 0.35;
  } else if (isWaiting) {
    // Anticipation crouch -> perky bunny hop -> smooth continuous non-flipping arm wave (64% active visibility!)
    const waitCycle = (ts % 2_500) / 2_500;
    const crouchEnv = bellWindow(waitCycle, 0.02, 0.11);
    const hopEnv = bellWindow(waitCycle, 0.10, 0.35);
    const waveEnv = bellWindow(waitCycle, 0.09, 0.73);
    const waveOsc = Math.sin(((waitCycle - 0.09) / 0.64) * tau * 2.5);

    // Continuous shoulder-pinned wave (+1.68 rad peak with zero scaleX mirror flip and zero shoulder detachment!)
    armRRot = 1.66 * waveEnv + 0.18 * waveEnv * waveOsc - 0.06 * crouchEnv;
    armLRot = -0.28 * waveEnv - 0.09 * waveEnv * waveOsc + 0.06 * crouchEnv;
    armRY = -1.5 * waveEnv + 1.5 * crouchEnv;

    rootY = 3.5 * crouchEnv - 17.5 * hopEnv;
    torsoX = -1.8 * waveEnv;
    torsoRot = 0.032 * waveEnv - 0.015 * crouchEnv;
    torsoScaleX = 1 + 0.042 * crouchEnv - 0.038 * hopEnv;
    torsoScaleY = 1 - 0.045 * crouchEnv + 0.044 * hopEnv;

    headRot = -0.105 * (0.35 + 0.65 * waveEnv);
    headX = -2.2 * waveEnv;
    headY = -1.8 * waveEnv + 1.5 * crouchEnv;
    // Ears perk on anticipation, trail slightly on hop launch, and bounce with wave!
    earRRot = 0.08 * crouchEnv - 0.16 * hopEnv + 0.07 * waveEnv * waveOsc;
    earLRot = -0.10 * crouchEnv + 0.14 * hopEnv - 0.08 * waveEnv;
    tailRot = 0.26 * waveEnv * Math.sin((ts / 230) * tau) + 0.14 * hopEnv;
    ribbonRot = -0.24 * hopEnv - 0.12 * waveEnv + 0.07 * waveOsc;
    if (hopEnv > 0.2) {
      footRY = 5.0 * hopEnv;
      footLY = 5.0 * hopEnv;
      footRRot = 0.12 * hopEnv;
      footLRot = -0.12 * hopEnv;
    }
  } else if (isReview) {
    // Thoughtful reading & clear rhythmic double-nod (~6° pitch) + curious ear asymmetry
    const reviewCycle = (ts % 3_600) / 3_600;
    const nod = Math.sin(reviewCycle * tau * 2.0) * Math.sin(reviewCycle * Math.PI);
    const scan = Math.sin(reviewCycle * tau);
    torsoX = 2.0;
    torsoRot = 0.036 + 0.012 * nod;
    headRot = 0.115 + 0.058 * nod;
    headX = 3.2 + 1.8 * scan;
    headY = 2.0 + 3.4 * nod;
    // Left ear perks attentively forward while right ear tilts softly with the nod
    earRRot = -0.08 - 0.07 * nod;
    earLRot = -0.12 + 0.06 * nod;
    armRRot = 0.28 + 0.09 * nod;
    armLRot = -0.24 - 0.07 * nod;
    tailRot = 0.12 + 0.06 * scan;
    ribbonRot = -0.08 + 0.06 * nod;
    gazeX = 0.42;
    gazeY = 0.25;
  } else if (isStandby) {
    // Ear-led alert desk-ready poise: ear perks 90ms BEFORE head turns!
    const perkCycle = (ts % 5_200) / 5_200;
    const earLead = bellWindow((perkCycle + 0.022) % 1, 0.18, 0.50);
    const headFollow = bellWindow(perkCycle, 0.20, 0.52);
    const ribbonFollow = bellWindow((perkCycle - 0.025 + 1) % 1, 0.20, 0.54);

    torsoY -= 1.0;
    torsoRot = -0.02 * headFollow;
    headRot = -0.095 * headFollow + Math.sin((ts / 6_000) * tau) * 0.022;
    headX = -2.4 * headFollow;
    earRRot = 0.08 * earLead - 0.025 * earLag;
    earLRot = -0.16 * earLead + 0.025 * earLag; // lifts the relaxed ear alertly!
    armRRot = 0.14 + 0.08 * headFollow + breathLag * 0.03;
    armLRot = -0.14 - 0.06 * headFollow - breathLag * 0.03;
    tailRot += 0.15 * ribbonFollow * Math.sin((ts / 260) * tau);
    ribbonRot -= 0.10 * ribbonFollow;
    gazeX = -0.3 * headFollow;
  } else if (isWorking) {
    // True springy bunny hops with horizontal paw reach while moving; alternating nimble paw typing at station!
    const hopPeriod = isTurbo ? 420 : 560;
    const hopPhase = (ts / hopPeriod) * tau;
    const hopArc = 0.5 - 0.5 * Math.cos(hopPhase); // C-infinity raised cosine hop (0..1)
    const hopVel = Math.sin(hopPhase);
    const hopAmt = allowPatrol ? moveStrength : (isTurbo ? 0.52 : 0.28);
    const dir = allowPatrol ? patrol.facing : 1;

    rootY = -hopArc * (isTurbo ? 18.5 : 13.0) * hopAmt;
    footRX = hopVel * (isTurbo ? 5.5 : 4.0) * dir * hopAmt;
    footLX = hopVel * (isTurbo ? 4.5 : 3.2) * dir * hopAmt;
    footRY = hopArc * 5.8 * hopAmt;
    footLY = hopArc * 5.8 * hopAmt;
    footRRot = (hopArc * 0.15 - hopVel * 0.05 * dir) * hopAmt;
    footLRot = (-hopArc * 0.15 - hopVel * 0.05 * dir) * hopAmt;

    torsoX = patrol.velNorm * (isTurbo ? 4.2 : 2.4);
    torsoRot = (patrol.velNorm * (isTurbo ? 0.082 : 0.062)) + hopVel * 0.028 * hopAmt + (1 - hopAmt) * 0.022;
    torsoScaleX = 1 + (0.45 - hopArc) * 0.05 * hopAmt;
    torsoScaleY = 1 - (0.45 - hopArc) * 0.054 * hopAmt;

    headRot = -torsoRot * 0.4 + (1 - hopAmt) * 0.055;
    headX = patrol.velNorm * 2.8 + (1 - hopAmt) * 1.8;
    headY = (0.45 - hopArc) * 2.4 * hopAmt;

    // Tall ears trail backward on hop rise and flop gently on landing; attentive perk at station!
    const earLagHop = 0.5 - 0.5 * Math.cos(hopPhase - 0.45);
    earRRot = (-0.19 * earLagHop - 0.08 * patrol.velNorm) * hopAmt + (1 - hopAmt) * (0.045 * Math.sin((ts / 1_250) * tau));
    earLRot = (0.17 * earLagHop - 0.08 * patrol.velNorm) * hopAmt + (1 - hopAmt) * (-0.08 + 0.045 * Math.sin((ts / 1_250) * tau));

    // Alternating left/right paw typing rhythm at station; cheerful pump while hopping!
    const typePhase = (ts / (isTurbo ? 250 : 370)) * tau;
    armRRot = (0.38 * hopArc) * hopAmt + (1 - hopAmt) * (0.22 + 0.11 * Math.sin(typePhase));
    armLRot = (-0.38 * hopArc) * hopAmt + (1 - hopAmt) * (-0.22 + 0.11 * Math.cos(typePhase));
    tailRot = (0.26 * hopArc + 0.12 * hopVel) * hopAmt + (1 - hopAmt) * (0.10 * Math.sin((ts / 880) * tau));
    ribbonRot = (-0.28 * earLagHop - 0.22 * patrol.velNorm) * hopAmt + (1 - hopAmt) * (-0.06 + 0.09 * Math.sin((ts / 1_400) * tau));
    gazeX = allowPatrol && hopAmt > 0.25 ? 0.42 * dir : 0.32;
  } else {
    // Calm CHILL / IDLE: ear-first curious twitch -> delayed head tilt -> delayed ribbon & double cotton-tail wag!
    const earCycle = (ts % 6_800) / 6_800;
    const earLead = bellWindow((earCycle + 0.024) % 1, 0.28, 0.58);
    const headFollow = bellWindow(earCycle, 0.30, 0.60);
    const tailFollow = bellWindow((earCycle - 0.025 + 1) % 1, 0.30, 0.62);

    torsoX = -1.8 * headFollow;
    torsoRot = -0.02 * headFollow + Math.sin((ts / 5_100) * tau) * 0.012;
    headRot = -0.105 * headFollow + Math.sin((ts / 5_600) * tau) * 0.022;
    headX = -2.5 * headFollow;
    earRRot = -0.025 * earLag - 0.16 * earLead;
    earLRot = 0.028 * earLag - 0.09 * earLead;
    armRRot = 0.07 * headFollow + breathLag * 0.028;
    armLRot = -0.05 * headFollow - breathLag * 0.028;
    tailRot += 0.22 * tailFollow * Math.sin((ts / 260) * tau);
    ribbonRot -= 0.11 * tailFollow;
  }

  // Joyful rabbit binky leap (`jumping` / `done` / tap poke!) — zero arm mirror-flip, soft ear & tail landing rebound!
  if (isJumping || poked) {
    const u = poked ? pokeU : ((t % 1_400) / 1_400);
    let jumpY = 0;
    let sx = 1;
    let sy = 1;
    let cheer = 0;
    let earFlop = 0;

    if (u < 0.16) {
      const c = Math.sin((u / 0.16) * Math.PI);
      jumpY = 4.6 * c;
      sx = 1 + 0.065 * c;
      sy = 1 - 0.068 * c;
      cheer = 0.14 * c;
      earFlop = 0.10 * c;
    } else if (u < 0.72) {
      const lu = (u - 0.16) / 0.56;
      const arc = Math.sin(lu * Math.PI);
      jumpY = -38 * arc;
      sx = 1 - 0.038 * arc;
      sy = 1 + 0.048 * arc;
      cheer = arc * (1.72 + 0.14 * Math.sin(lu * tau * 2.0));
      earFlop = -0.18 * arc;
    } else {
      // Cushioned landing sink + delayed ear/tail rebound!
      const su = (u - 0.72) / 0.28;
      const settle = Math.sin(su * Math.PI * 1.5) * Math.exp(-su * 2.2);
      jumpY = 4.8 * settle;
      sx = 1 + 0.056 * settle;
      sy = 1 - 0.058 * settle;
      cheer = 0.32 * (1 - cosineEase(su));
      earFlop = 0.16 * Math.sin(su * Math.PI) * Math.exp(-su * 1.6);
    }

    rootY += jumpY;
    torsoScaleX *= sx;
    torsoScaleY *= sy;
    armRRot = Math.max(armRRot, cheer);
    armLRot = Math.min(armLRot, -cheer);
    earRRot += earFlop;
    earLRot -= earFlop;
    tailRot = 0.28 * Math.sin(u * tau * 3.0);
    ribbonRot = -0.22 * Math.max(0, -jumpY / 38) + 0.14 * earFlop;
    if (jumpY < -5) {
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
    torsoRot += px * 0.016;
    headRot += px * 0.075;
    headX += px * 4.4;
    headY += py * 2.4;
    earRRot -= px * 0.045;
    earLRot -= px * 0.045;
    gazeX = clamp(gazeX + px * 0.7, -1, 1);
    gazeY = clamp(gazeY + py * 0.7, -1, 1);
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
    wingLX: 0,
    wingLY: 0,
    wingLRot: 0,
    ledgerX: 0,
    ledgerY: 0,
    ledgerRot: 0,
    ledgerScale: 1,
    footRX,
    footRY,
    footRRot,
    footLX,
    footLY,
    footLRot,
    gazeX,
    gazeY,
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
