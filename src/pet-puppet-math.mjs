/**
 * Pure deterministic 2D Layered Cutout Puppet animation solver for OPL Fleet Cockpit.
 *
 * Pure Animal-Instinct AI Spirit Choreography (Dual-Stance Shared-Head Rig):
 * - Companion pets embody the living animal spirit of AI compute rather than human desk clerks:
 *   zero keyboards, zero floating UI windows, zero horizontal crab-hop patrol.
 * - `stance: "upright"` (idle, standby, sleep, waiting, failed, review, CoT thinking, done celebration):
 *   Xunxun sits upright on nimble paws (with tall radar-listening ears & nose-sniff during CoT thinking,
 *   and joyful airborne Binky Jump on DONE); Ledger Owl perches on talons (with crisp raptor head-cock
 *   prey-lock during CoT thinking/review, and happy wing-flare hop on DONE).
 * - `stance: "locomotion"` (active WORKING, high-speed TURBO, multi-session scouting, and local CPU headwind):
 *   - Xunxun drops onto all fours into a directional 3/4 forward quadrupedal bounding gallop (`run_torso`,
 *     `run_fore`, `run_hind`), sweeping long ears flat back ("飞机耳") in TURBO full-tilt sprint while kicking
 *     up trailing dust motes along a scrolling ground wind track.
 *   - Ledger Owl tucks talons & lifts cleanly into airborne dual-wing flight (`wing_r_flight`, `wing_l_flight`),
 *     beating wide symmetrical feathered wings in hover-cruise (`WORKING`) or forward-banked gale swoop (`TURBO`).
 */

import { resolvePetWorkMode } from "./pet-motion.mjs";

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

export const PUPPET_WORK_MODES = Object.freeze([
  "coding",
  "thinking",
  "multitask",
  "hardware_hot",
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

export function sampleMultitaskDispatch(cycle01) {
  const p = ((Number(cycle01) || 0) % 1 + 1) % 1;
  if (p < 0.40) return { look: 0, activeSide: 0 };
  if (p < 0.47) return { look: cosineEase((p - 0.40) / 0.07), activeSide: 1 };
  if (p < 0.69) return { look: 1, activeSide: 1 };
  if (p < 0.77) return { look: 1 - 2 * cosineEase((p - 0.69) / 0.08), activeSide: -1 };
  if (p < 0.93) return { look: -1, activeSide: -1 };
  return { look: -1 + cosineEase((p - 0.93) / 0.07), activeSide: 0 };
}

export function samplePuppetPatrol(elapsedMs, { state = "idle", allowPatrol = false } = {}) {
  if (!allowPatrol || state !== "patrol") {
    return { xNorm: 0, velNorm: 0, facing: 1, moving: false };
  }
  const cycleMs = 10_800;
  const p = ((Math.max(0, Number(elapsedMs) || 0)) % cycleMs) / cycleMs;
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

export function resolvePuppetWorkFocus({
  state = "idle",
  effectiveAct = "chill",
  workMode = null,
  tps = 0,
  sessions = 0,
  harnessCount = 0,
  cpu = null,
  memory = null,
  reasonPercent = 0,
} = {}) {
  const isWorkState = state === "running"
    || state === "work"
    || state === "turbo"
    || effectiveAct === "work"
    || effectiveAct === "turbo";
  if (!isWorkState) return null;
  if (workMode && PUPPET_WORK_MODES.includes(workMode)) {
    return workMode;
  }
  return resolvePetWorkMode({
    tps,
    sessions,
    harnessCount,
    cpu,
    memory,
    reasonPercent,
  }).workMode;
}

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
    const weary = (t % 3_200) / 3_200;
    return weary < 0.62 ? "head_blink" : "head_neutral";
  }

  const blinkCycle = 4_100;
  const blinkIdx = Math.floor(t / blinkCycle);
  const inBlink = t % blinkCycle;
  if (inBlink < 125) return "head_blink";
  if (blinkIdx % 3 === 2 && inBlink >= 250 && inBlink < 365) return "head_blink";

  if (state === "waiting") {
    const waitPhase = (t % 2_600) / 2_600;
    if (waitPhase >= 0.14 && waitPhase <= 0.62) return "head_happy";
    return "head_neutral";
  }

  if (state === "standby") {
    const standbyPhase = (t % 5_200) / 5_200;
    if (standbyPhase >= 0.24 && standbyPhase <= 0.46) return "head_focus";
    return "head_neutral";
  }

  if (state === "running" || state === "work" || state === "turbo" || state === "review") {
    return "head_focus";
  }
  return "head_neutral";
}

export function resolvePuppetTelemetryGlow(effectiveAct = "chill", tps = 0, { workMode = null } = {}) {
  const act = String(effectiveAct || "chill");
  const loadBoost = clamp01((Number(tps) || 0) / 10_000);

  if (workMode === "hardware_hot") {
    return {
      coreRgb: "255, 136, 84",
      lensRgb: "255, 188, 108",
      deskRgb: "238, 114, 72",
      windRgb: "255, 168, 120",
      intensity: 0.74 + loadBoost * 0.14,
      pulsePeriodMs: 920,
    };
  }
  if (workMode === "thinking") {
    return {
      coreRgb: "142, 156, 255",
      lensRgb: "118, 224, 255",
      deskRgb: "116, 132, 242",
      windRgb: "156, 178, 255",
      intensity: 0.64 + loadBoost * 0.14,
      pulsePeriodMs: 2_050,
    };
  }
  if (act === "turbo") {
    return {
      coreRgb: "46, 242, 224",
      lensRgb: "98, 238, 255",
      deskRgb: "36, 214, 202",
      windRgb: "136, 248, 238",
      intensity: 0.78 + loadBoost * 0.16,
      pulsePeriodMs: 820,
    };
  }
  if (act === "waiting") {
    return {
      coreRgb: "255, 182, 46",
      lensRgb: "255, 196, 72",
      deskRgb: "255, 176, 42",
      windRgb: "255, 192, 68",
      intensity: 0.72,
      pulsePeriodMs: 1_100,
    };
  }
  if (act === "work" || act === "running" || act === "done" || act === "jumping") {
    return {
      coreRgb: "56, 236, 200",
      lensRgb: "64, 224, 255",
      deskRgb: "48, 216, 182",
      windRgb: "120, 242, 218",
      intensity: 0.62 + loadBoost * 0.20,
      pulsePeriodMs: 1_320,
    };
  }
  if (act === "review") {
    return {
      coreRgb: "120, 214, 255",
      lensRgb: "168, 176, 255",
      deskRgb: "110, 196, 255",
      windRgb: "136, 212, 255",
      intensity: 0.62,
      pulsePeriodMs: 1_800,
    };
  }
  if (act === "failed") {
    return {
      coreRgb: "255, 92, 108",
      lensRgb: "255, 110, 122",
      deskRgb: "235, 76, 96",
      windRgb: "255, 104, 118",
      intensity: 0.36,
      pulsePeriodMs: 2_600,
    };
  }
  if (act === "sleep") {
    return {
      coreRgb: "72, 168, 236",
      lensRgb: "64, 148, 220",
      deskRgb: "58, 140, 212",
      windRgb: "72, 168, 236",
      intensity: 0.22,
      pulsePeriodMs: 4_200,
    };
  }
  return {
    coreRgb: "64, 218, 255",
    lensRgb: "82, 224, 255",
    deskRgb: "54, 196, 240",
    windRgb: "82, 224, 255",
    intensity: 0.48,
    pulsePeriodMs: 2_600,
  };
}

function defaultLocomotionFields() {
  return {
    stance: "upright",
    workMode: null,
    windIntensity: 0,
    windSpeed: 1,
    headwindMode: false,
    stridePhase: 0,
    flightWingRRot: 0,
    flightWingLRot: 0,
    flightWingFold: 1,
    runLiftY: 0,
    runSpineRot: 0,
    runForeNearRot: 0,
    runForeFarRot: 0,
    runHindNearRot: 0,
    runHindFarRot: 0,
  };
}

export function sampleOwlPuppetPose(
  elapsedMs,
  {
    state = "idle",
    effectiveAct = "chill",
    workMode: workModeProp = null,
    tps = 0,
    sessions = 0,
    harnessCount = 0,
    cpu = null,
    memory = null,
    reasonPercent = 0,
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
  const resolvedWorkMode = resolvePuppetWorkFocus({
    state,
    effectiveAct,
    workMode: workModeProp,
    tps,
    sessions,
    harnessCount,
    cpu,
    memory,
    reasonPercent,
  });
  const expression = resolvePuppetExpression(t, { state, seedOffsetMs, pokedAgoMs });
  const glowTheme = resolvePuppetTelemetryGlow(effectiveAct, tps, { workMode: resolvedWorkMode });
  const loco = defaultLocomotionFields();
  loco.workMode = resolvedWorkMode;

  const poked = Number.isFinite(pokedAgoMs) && pokedAgoMs >= 0 && pokedAgoMs < 1_350;
  const pokeU = poked ? clamp01(pokedAgoMs / 1_350) : 1;
  const isJumping = state === "jumping" || state === "done";
  const isFlyingWork = Boolean(resolvedWorkMode && resolvedWorkMode !== "thinking" && !isJumping && !poked);

  if (reduceMotion) {
    const gentlePulse = 0.88 + 0.12 * Math.sin(((t % glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * Math.PI * 2);
    const isThink = resolvedWorkMode === "thinking";
    const isRev = state === "review";
    const isWait = state === "waiting";
    const isSlp = state === "sleep";
    const isFail = state === "failed";
    const staticExpr = (isSlp || isFail)
      ? "head_blink"
      : (isWait || isJumping)
        ? "head_happy"
        : (resolvedWorkMode || isRev)
          ? "head_focus"
          : "head_neutral";
    loco.stance = isFlyingWork ? "locomotion" : "upright";
    return {
      expression: staticExpr,
      rootX: 0,
      rootY: isFlyingWork ? -26 : 0,
      flipX: false,
      torsoX: 0,
      torsoY: isSlp ? 8 : isFail ? 6 : 0,
      torsoRot: isFlyingWork ? -0.08 : isFail ? -0.04 : isRev ? 0.025 : 0,
      torsoScaleX: isSlp ? 1.03 : 1,
      torsoScaleY: isSlp ? 0.96 : 1,
      headX: isFlyingWork ? -3 : isThink ? -4 : isRev ? 3 : 0,
      headY: isSlp ? 6 : isFail ? 5 : 0,
      headRot: isThink ? -0.14 : isWait ? -0.11 : isRev ? 0.09 : isSlp ? 0.07 : isFail ? -0.07 : 0,
      wingRX: 0,
      wingRRot: isWait || isJumping ? 0.96 : isSlp ? -0.06 : isFail ? -0.10 : 0,
      wingRY: isWait || isJumping ? -3 : 0,
      wingLX: isRev ? -7.5 : 0,
      wingLY: isRev ? -11 : 0,
      wingLRot: isRev ? -0.10 : isFail ? 0.12 : 0,
      ledgerX: isFlyingWork ? -36 : isRev ? -11 : 0,
      ledgerY: isFlyingWork ? 36 : isRev ? -15 : isSlp ? 5 : isFail ? 8 : 0,
      ledgerRot: isFlyingWork ? 0.24 : isRev ? -0.18 : isFail ? 0.16 : 0,
      ledgerScale: isFlyingWork ? 0.66 : isRev ? 1.07 : 1,
      footRX: isFlyingWork ? 7 : 0,
      footRY: isFlyingWork ? 17 : 0,
      footRRot: isFlyingWork ? 0.28 : 0,
      footLX: isFlyingWork ? -7 : 0,
      footLY: isFlyingWork ? 16 : 0,
      footLRot: isFlyingWork ? -0.28 : 0,
      gazeX: isThink ? -0.35 : isRev ? 0.45 : 0,
      gazeY: isRev ? 0.25 : 0,
      shadowScale: isFlyingWork ? 0.72 : 1,
      shadowAlpha: isFlyingWork ? 0.46 : 0.72,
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
      ...loco,
    };
  }

  const tau = Math.PI * 2;
  const ts = t + seedOffsetMs;
  const isTurbo = state === "turbo" || effectiveAct === "turbo" || Number(tps) >= 5_000;
  const isWaiting = state === "waiting";
  const isReview = state === "review";
  const isStandby = state === "standby";
  const isFailed = state === "failed";
  const isSleep = state === "sleep";

  const breathPeriod = isSleep ? 4_400 : isFailed ? 3_800 : resolvedWorkMode === "thinking" ? 2_600 : isWaiting ? 1_680 : 3_200;
  const breath = Math.sin((ts / breathPeriod) * tau);
  const breathLag = Math.sin(((ts - 120) / breathPeriod) * tau);
  const wingLag = Math.sin(((ts - 180) / breathPeriod) * tau);
  const breathAmp = isSleep ? 0.022 : 0.013;

  let rootX = 0;
  let rootY = 0;
  let torsoX = 0;
  let torsoY = -breath * (isSleep ? 2.4 : 1.6);
  let torsoRot = Math.sin((ts / (breathPeriod * 1.6)) * tau) * 0.014;
  let torsoScaleX = 1 - breath * breathAmp * 0.65;
  let torsoScaleY = 1 + breath * breathAmp;

  let headX = 0;
  let headY = -breathLag * 1.2;
  let headRot = Math.sin((ts / 6_200) * tau) * 0.04;
  let wingRX = 0;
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

  if (isSleep) {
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
    const waitCycle = (ts % 2_700) / 2_700;
    const tiptoeEnv = bellWindow(waitCycle, 0.06, 0.32);
    const waveEnv = bellWindow(waitCycle, 0.08, 0.76);
    const waveOsc = Math.sin(((waitCycle - 0.08) / 0.68) * tau * 2.5);

    wingRRot = 1.04 * waveEnv + 0.18 * waveEnv * waveOsc;
    wingRY = -3.2 * waveEnv;
    rootY = -5.8 * tiptoeEnv;
    torsoX = -1.8 * waveEnv;
    torsoRot = 0.028 * waveEnv;
    torsoScaleX = 1 - 0.018 * tiptoeEnv;
    torsoScaleY = 1 + 0.022 * tiptoeEnv;
    headRot = -0.135 * (0.35 + 0.65 * waveEnv);
    headX = -2.2 * waveEnv;
    headY = -1.8 * waveEnv;
    ledgerX = -3 * waveEnv;
    ledgerY = -3.5 * waveEnv;
    ledgerRot = -0.05 * waveEnv;
    wingLRot = -0.04 * waveEnv;
    gazeX = -0.22 * waveEnv;
    gazeY = -0.12 * waveEnv;
  } else if (isReview || resolvedWorkMode === "thinking") {
    const lockCycle = (ts % 3_800) / 3_800;
    const snap = sampleMultitaskDispatch(lockCycle).look;
    const microNod = Math.sin(lockCycle * tau * 2.0) * 0.025;

    torsoX = snap * 1.4;
    torsoY = 1.2 - breath * 0.9;
    torsoRot = snap * 0.022;
    headX = snap * 5.6;
    headY = 1.8;
    headRot = (snap === 0 ? -0.145 : snap * 0.185) + microNod;
    wingRRot = 0.06 + wingLag * 0.02;
    ledgerX = -6;
    ledgerY = -5;
    ledgerRot = -0.06;
    gazeX = clamp(snap * 0.72, -0.85, 0.85);
    gazeY = -0.12;
  } else if (isStandby) {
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
  } else if (isFlyingWork) {
    loco.stance = "locomotion";
    const isHot = resolvedWorkMode === "hardware_hot";
    const isMulti = resolvedWorkMode === "multitask";

    const tpsNorm = clamp01(Math.sqrt((Number(tps) || 0) / 10_000));
    const flapPeriod = isHot
      ? 430
      : isTurbo
        ? clamp(385 - tpsNorm * 65, 315, 385)
        : clamp(590 - tpsNorm * 140, 440, 590);

    const stridePhase = (ts % flapPeriod) / flapPeriod;
    const phi = stridePhase * tau;
    const rawSin = Math.sin(phi);
    const flapWave = rawSin - 0.18 * Math.sin(phi * 2);
    const aeroLift = Math.sin(phi - 1.15);

    const beatIndex = (ts / flapPeriod) % 6.5;
    const glideBlend = (isTurbo && !isHot && beatIndex > 5.2)
      ? Math.sin(((beatIndex - 5.2) / 1.3) * Math.PI) * 0.72
      : 0;
    const effectiveFlap = flapWave * (1 - glideBlend);

    const baseAltitude = isTurbo ? -36.0 : isHot ? -28.0 : -25.0;
    const liftAmp = (isTurbo ? 10.5 : isHot ? 9.5 : 7.2) * (1 - glideBlend * 0.6);
    rootY = baseAltitude - aeroLift * liftAmp;

    const scout = isMulti ? sampleMultitaskDispatch((ts % 3_200) / 3_200).look : 0;
    const galeBuffet = isHot ? Math.sin((ts / 95) * tau) * 0.9 : 0;

    const cruisePitch = isHot ? -0.145 : isTurbo ? -0.115 : -0.055;
    torsoX = (isTurbo ? -3.0 : -1.2) + scout * 3.2 + galeBuffet;
    torsoY = 0;
    torsoRot = cruisePitch + 0.032 * aeroLift + scout * 0.045;
    torsoScaleX = 1 - aeroLift * 0.016;
    torsoScaleY = 1 + aeroLift * 0.018;

    headX = (isTurbo ? -4.8 : -2.2) + scout * 7.8 + galeBuffet * 0.7;
    headY = (isTurbo ? 3.2 : 1.4) + aeroLift * 1.1;
    headRot = -torsoRot * 0.68 + (isTurbo ? -0.035 : 0) + scout * 0.135;

    const flapAmp = isHot ? 0.64 : isTurbo ? 0.58 : 0.48;
    loco.flightWingRRot = effectiveFlap * flapAmp - glideBlend * 0.12;
    loco.flightWingLRot = -effectiveFlap * flapAmp + glideBlend * 0.12;
    loco.flightWingFold = Math.cos(phi) > 0.15 ? (1 - 0.10 * Math.cos(phi) * (1 - glideBlend)) : 1;

    footRX = 7.0;
    footRY = 17.0 + aeroLift * 1.4;
    footRRot = 0.30;
    footLX = -7.0;
    footLY = 16.0 + aeroLift * 1.4;
    footLRot = -0.28;

    ledgerX = -40.0;
    ledgerY = 36.0;
    ledgerRot = 0.24;
    ledgerScale = 0.66;

    gazeX = clamp((isTurbo ? -0.36 : -0.18) + scout * 0.72, -0.9, 0.9);
    gazeY = 0.10;

    loco.stridePhase = stridePhase;
    loco.windIntensity = isHot ? 0.96 : isTurbo ? (0.72 + tpsNorm * 0.28) : (0.34 + tpsNorm * 0.28);
    loco.windSpeed = isHot ? 1.85 : isTurbo ? (1.45 + tpsNorm * 0.65) : (0.85 + tpsNorm * 0.45);
    loco.headwindMode = isHot;
  } else {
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

  if (isJumping || poked) {
    loco.stance = "upright";
    const u = poked ? pokeU : ((t % 1_450) / 1_450);
    let jumpY = 0;
    let sx = 1;
    let sy = 1;
    let spread = 0;
    let headTuckY = 0;

    if (u < 0.16) {
      const c = Math.sin((u / 0.16) * Math.PI);
      jumpY = 4.2 * c;
      sx = 1 + 0.06 * c;
      sy = 1 - 0.064 * c;
      spread = 0.12 * c;
      headTuckY = 1.5 * c;
    } else if (u < 0.72) {
      const lu = (u - 0.16) / 0.56;
      const arc = Math.sin(lu * Math.PI);
      jumpY = -34 * arc;
      sx = 1 - 0.032 * arc;
      sy = 1 + 0.040 * arc;
      spread = arc * (1.04 + 0.14 * Math.sin(lu * tau * 2.0));
      headTuckY = 2.4 * arc;
    } else {
      const su = (u - 0.72) / 0.28;
      const settle = Math.sin(su * Math.PI) * Math.exp(-su * 2.0);
      jumpY = 3.8 * settle;
      sx = 1 + 0.048 * settle;
      sy = 1 - 0.052 * settle;
      spread = 0.36 * (1 - cosineEase(su));
      headTuckY = 1.2 * settle;
    }

    rootY = jumpY;
    torsoScaleX = sx;
    torsoScaleY = sy;
    headY = headTuckY;
    wingRRot = spread;
    wingLRot = -spread * 0.36;
    ledgerX = 0;
    ledgerY = -Math.max(0, -jumpY * 0.18);
    ledgerRot = -spread * 0.15;
    ledgerScale = 1;
    footRX = 0;
    footLX = 0;
    if (jumpY < -5) {
      footRY = 6;
      footLY = 6;
      footRRot = 0.14;
      footLRot = -0.14;
    } else {
      footRY = 0;
      footLY = 0;
      footRRot = 0;
      footLRot = 0;
    }
    headRot = Math.sin(u * tau) * 0.065;
  }

  if (pointerActive && !isSleep && !isFailed) {
    const px = clamp(Number(pointerX) || 0, -1, 1);
    const py = clamp(Number(pointerY) || 0, -1, 1);
    const atten = isFlyingWork ? 0.38 : 1.0;
    torsoRot += px * 0.018 * atten;
    headRot += px * 0.082 * atten;
    headX += px * 5.2 * atten;
    headY += py * 2.8 * atten;
    gazeX = clamp(gazeX + px * 0.75 * atten, -1, 1);
    gazeY = clamp(gazeY + py * 0.75 * atten, -1, 1);
  }

  const wingLX = ledgerX * 0.68;
  const wingLY = -wingLag * 0.9 + ledgerY * 0.72;

  const airHeight = Math.max(0, -rootY);
  const shadowScale = clamp(1 - airHeight * 0.0082, 0.56, 1.05);
  const shadowAlpha = clamp(0.74 - airHeight * 0.0095, 0.28, 0.78);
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
    wingRX,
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
    ...loco,
  };
}

export function sampleXunxunPuppetPose(
  elapsedMs,
  {
    state = "idle",
    effectiveAct = "chill",
    workMode: workModeProp = null,
    tps = 0,
    sessions = 0,
    harnessCount = 0,
    cpu = null,
    memory = null,
    reasonPercent = 0,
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
  const resolvedWorkMode = resolvePuppetWorkFocus({
    state,
    effectiveAct,
    workMode: workModeProp,
    tps,
    sessions,
    harnessCount,
    cpu,
    memory,
    reasonPercent,
  });
  const expression = resolvePuppetExpression(t, { state, seedOffsetMs, pokedAgoMs });
  const rawGlow = resolvePuppetTelemetryGlow(effectiveAct, tps, { workMode: resolvedWorkMode });
  const glowTheme = resolvedWorkMode === "hardware_hot"
    ? { ...rawGlow, coreRgb: "252, 146, 102", lensRgb: "255, 172, 138", deskRgb: "234, 118, 84", windRgb: "255, 172, 132", intensity: 0.62 }
    : resolvedWorkMode === "thinking"
      ? { ...rawGlow, coreRgb: "154, 172, 255", lensRgb: "236, 174, 212", deskRgb: "126, 144, 236", windRgb: "168, 186, 255", intensity: 0.50 }
      : (effectiveAct === "chill" || effectiveAct === "idle" || effectiveAct === "standby")
        ? { ...rawGlow, coreRgb: "162, 214, 192", lensRgb: "246, 166, 146", deskRgb: "144, 186, 168", windRgb: "162, 214, 192", intensity: 0.36 }
        : effectiveAct === "waiting"
          ? { ...rawGlow, coreRgb: "252, 176, 108", lensRgb: "255, 186, 148", deskRgb: "238, 154, 92", windRgb: "252, 184, 118", intensity: 0.56 }
          : { ...rawGlow, coreRgb: "112, 238, 208", lensRgb: "244, 168, 152", deskRgb: "86, 212, 186", windRgb: "164, 248, 228", intensity: rawGlow.intensity * 0.80 };

  const loco = defaultLocomotionFields();
  loco.workMode = resolvedWorkMode;

  const poked = Number.isFinite(pokedAgoMs) && pokedAgoMs >= 0 && pokedAgoMs < 1_350;
  const pokeU = poked ? clamp01(pokedAgoMs / 1_350) : 1;
  const isJumping = state === "jumping" || state === "done";
  const isGallopingWork = Boolean(resolvedWorkMode && resolvedWorkMode !== "thinking" && !isJumping && !poked);

  if (reduceMotion) {
    const gentlePulse = 0.88 + 0.12 * Math.sin(((t % glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * Math.PI * 2);
    const isThink = resolvedWorkMode === "thinking";
    const isRev = state === "review";
    const isWait = state === "waiting";
    const isSlp = state === "sleep";
    const isFail = state === "failed";
    const staticExpr = (isSlp || isFail)
      ? "head_blink"
      : (isWait || isJumping)
        ? "head_happy"
        : (resolvedWorkMode || isRev)
          ? "head_focus"
          : "head_neutral";
    loco.stance = isGallopingWork ? "locomotion" : "upright";
    return {
      expression: staticExpr,
      rootX: 0,
      rootY: 0,
      flipX: false,
      torsoX: 0,
      torsoY: isSlp ? 8 : isFail ? 6 : isThink ? 4 : 0,
      torsoRot: isFail ? -0.035 : isThink ? -0.04 : isRev ? 0.03 : 0,
      torsoScaleX: isSlp ? 1.03 : 1,
      torsoScaleY: isSlp ? 0.96 : 1,
      headX: 0,
      headY: isSlp ? 5 : isFail ? 4 : 0,
      headRot: isWait ? -0.09 : isThink ? -0.08 : isRev ? 0.095 : isSlp ? 0.06 : isFail ? -0.07 : 0,
      earRRot: isGallopingWork ? 0.72 : isSlp ? -0.20 : isFail ? -0.24 : isThink ? 0.12 : isWait ? 0.06 : 0,
      earLRot: isGallopingWork ? 0.64 : isSlp ? 0.20 : isFail ? 0.24 : isThink ? -0.28 : 0,
      armRRot: isWait || isJumping ? 1.62 : isThink ? -0.24 : 0,
      armRY: isThink ? -4 : 0,
      armLRot: isJumping ? -1.62 : isThink ? 0.24 : 0,
      armLY: isThink ? -4 : 0,
      tailRot: 0,
      ribbonRot: isGallopingWork ? -0.32 : isFail ? 0.10 : 0,
      wingRX: 0,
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
      ...loco,
      runForeNearRot: 0.24,
      runForeFarRot: -0.18,
      runHindNearRot: -0.28,
      runHindFarRot: 0.18,
    };
  }

  const tau = Math.PI * 2;
  const ts = t + seedOffsetMs;
  const isTurbo = state === "turbo" || effectiveAct === "turbo" || Number(tps) >= 5_000;
  const isWaiting = state === "waiting";
  const isReview = state === "review";
  const isStandby = state === "standby";
  const isFailed = state === "failed";
  const isSleep = state === "sleep";

  const breathPeriod = isSleep ? 4_200 : isFailed ? 3_600 : resolvedWorkMode === "thinking" ? 2_400 : isWaiting ? 1_600 : 3_000;
  const breath = Math.sin((ts / breathPeriod) * tau);
  const breathLag = Math.sin(((ts - 125) / breathPeriod) * tau);
  const earLag = Math.sin(((ts - 195) / breathPeriod) * tau);
  const breathAmp = isSleep ? 0.022 : 0.014;

  let rootX = 0;
  let rootY = 0;
  let torsoX = 0;
  let torsoY = -breath * (isSleep ? 2.2 : 1.5);
  let torsoRot = Math.sin((ts / (breathPeriod * 1.7)) * tau) * 0.015;
  let torsoScaleX = 1 - breath * breathAmp * 0.68;
  let torsoScaleY = 1 + breath * breathAmp;

  let headX = 0;
  let headY = -breathLag * 1.2;
  let headRot = Math.sin((ts / 5_800) * tau) * 0.035;
  let earRRot = -0.028 * earLag;
  let earLRot = 0.032 * earLag;
  let armRRot = breathLag * 0.038;
  let armRY = -breathLag * 0.7;
  let armLRot = -breathLag * 0.038;
  let armLY = -breathLag * 0.7;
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
    const waitCycle = (ts % 2_700) / 2_700;
    const tiptoeEnv = bellWindow(waitCycle, 0.06, 0.32);
    const waveEnv = bellWindow(waitCycle, 0.08, 0.76);
    const waveOsc = Math.sin(((waitCycle - 0.08) / 0.68) * tau * 2.5);

    armRRot = 1.66 * waveEnv + 0.18 * waveEnv * waveOsc;
    armLRot = -0.24 * waveEnv;
    armRY = -1.5 * waveEnv;
    rootY = -6.5 * tiptoeEnv;
    torsoX = -1.6 * waveEnv;
    torsoRot = 0.028 * waveEnv;
    torsoScaleX = 1 - 0.020 * tiptoeEnv;
    torsoScaleY = 1 + 0.024 * tiptoeEnv;
    headRot = -0.105 * (0.35 + 0.65 * waveEnv);
    headX = -2.0 * waveEnv;
    headY = -1.6 * waveEnv;
    earRRot = 0.06 * tiptoeEnv + 0.06 * waveEnv * waveOsc;
    earLRot = -0.10 * waveEnv;
    tailRot = 0.24 * waveEnv * Math.sin((ts / 240) * tau);
    ribbonRot = -0.14 * waveEnv + 0.06 * waveOsc;
  } else if (isReview || resolvedWorkMode === "thinking") {
    const listenCycle = (ts % 3_400) / 3_400;
    const sniffBurst = listenCycle < 0.36 ? Math.sin((listenCycle / 0.36) * tau * 3.0) : 0;
    const earScan = Math.sin(listenCycle * tau);

    torsoX = -1.2;
    torsoY = 4.2 - breath * 0.9;
    torsoRot = -0.038;
    torsoScaleX = 1.018;
    torsoScaleY = 0.980;

    headX = -2.6 + earScan * 1.4;
    headY = 1.4 - Math.abs(sniffBurst) * 1.5;
    headRot = -0.085 + sniffBurst * 0.022 + earScan * 0.035;

    earRRot = 0.11 + 0.12 * Math.sin(listenCycle * tau);
    earLRot = -0.28 - 0.11 * Math.cos(listenCycle * tau);

    armRRot = -0.22;
    armRY = -4.5;
    armLRot = 0.22;
    armLY = -4.5;
    tailRot = 0.08 * sniffBurst;
    ribbonRot = -0.06 + breathLag * 0.03;
    gazeX = -0.28;
    gazeY = -0.16;
  } else if (isStandby) {
    const perkCycle = (ts % 5_200) / 5_200;
    const earLead = bellWindow((perkCycle + 0.022) % 1, 0.18, 0.50);
    const headFollow = bellWindow(perkCycle, 0.20, 0.52);
    const ribbonFollow = bellWindow((perkCycle - 0.025 + 1) % 1, 0.20, 0.54);

    torsoY -= 1.0;
    torsoRot = -0.02 * headFollow;
    headRot = -0.095 * headFollow + Math.sin((ts / 6_000) * tau) * 0.022;
    headX = -2.4 * headFollow;
    earRRot = 0.08 * earLead - 0.025 * earLag;
    earLRot = -0.16 * earLead + 0.025 * earLag;
    armRRot = -0.08 - 0.06 * headFollow + breathLag * 0.03;
    armLRot = 0.08 + 0.06 * headFollow - breathLag * 0.03;
    tailRot += 0.15 * ribbonFollow * Math.sin((ts / 260) * tau);
    ribbonRot -= 0.10 * ribbonFollow;
    gazeX = -0.3 * headFollow;
  } else if (isGallopingWork) {
    loco.stance = "locomotion";
    const isHot = resolvedWorkMode === "hardware_hot";
    const isMulti = resolvedWorkMode === "multitask";
    const tpsNorm = clamp01(Math.sqrt((Number(tps) || 0) / 10_000));

    const gallopPeriod = isHot
      ? 455
      : isTurbo
        ? clamp(355 - tpsNorm * 58, 292, 355)
        : clamp(520 - tpsNorm * 115, 395, 520);

    const stridePhase = (ts % gallopPeriod) / gallopPeriod;
    const phi = stridePhase * tau;
    const gather = Math.cos(phi);
    const launch = Math.sin(phi);

    const boundHeight = isTurbo ? 20.5 : isHot ? 12.5 : 14.0;
    const runLiftY = -boundHeight * Math.max(0, Math.sin(phi - 0.35)) - (isTurbo ? 5.5 : 2.5);
    const basePitch = isHot ? -0.145 : isTurbo ? -0.12 : -0.055;
    const runSpineRot = basePitch + (isTurbo ? 0.155 : 0.125) * launch;

    const stretchAmp = isTurbo ? 0.065 : isHot ? 0.048 : 0.042;
    torsoScaleX = 1 + (-gather) * stretchAmp;
    torsoScaleY = 1 - (-gather) * (stretchAmp * 0.74);

    const foreAmp = isTurbo ? 0.48 : 0.38;
    const hindAmp = isTurbo ? 0.54 : 0.43;
    loco.runLiftY = runLiftY;
    loco.runSpineRot = runSpineRot;
    loco.runForeNearRot = foreAmp * gather + (isTurbo ? 0.12 : 0.06);
    loco.runForeFarRot = foreAmp * Math.cos(phi + 0.56) + (isTurbo ? 0.12 : 0.06);
    loco.runHindNearRot = hindAmp * gather - 0.14;
    loco.runHindFarRot = hindAmp * Math.cos(phi + 0.50) - 0.14;

    const scout = isMulti ? sampleMultitaskDispatch((ts % 3_100) / 3_100).look : 0;
    const galeBuffet = isHot ? Math.sin((ts / 90) * tau) * 0.75 : 0;

    headX = scout * 4.2 + galeBuffet;
    headY = (isHot ? 3.2 : 0) - launch * 1.4;
    headRot = -runSpineRot * 0.65 - (isHot ? 0.12 : isTurbo ? 0.08 : 0.02) + scout * 0.08;

    const baseEarSweep = isHot ? 0.78 : isTurbo ? 0.88 : 0.36;
    const earBounce = (isHot ? 0.08 : isTurbo ? 0.09 : 0.16) * Math.sin(phi - 0.65);
    earRRot = baseEarSweep + earBounce - Math.max(0, scout) * 0.18;
    earLRot = (baseEarSweep * 0.88) + earBounce + Math.max(0, scout) * 0.14;

    ribbonRot = (isHot ? -0.42 : isTurbo ? -0.38 : -0.20) + 0.12 * launch + (isHot ? 0.09 * Math.sin((ts / 120) * tau) : 0);
    tailRot = 0.25 - 0.18 * launch;

    loco.stridePhase = stridePhase;
    loco.windIntensity = isHot ? 0.96 : isTurbo ? (0.75 + tpsNorm * 0.25) : (0.36 + tpsNorm * 0.28);
    loco.windSpeed = isHot ? 1.9 : isTurbo ? (1.55 + tpsNorm * 0.65) : (0.9 + tpsNorm * 0.45);
    loco.headwindMode = isHot;
  } else {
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

  if (isJumping || poked) {
    loco.stance = "upright";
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
      const su = (u - 0.72) / 0.28;
      const settle = Math.sin(su * Math.PI * 1.5) * Math.exp(-su * 2.2);
      jumpY = 4.8 * settle;
      sx = 1 + 0.056 * settle;
      sy = 1 - 0.058 * settle;
      cheer = 0.32 * (1 - cosineEase(su));
      earFlop = 0.16 * Math.sin(su * Math.PI) * Math.exp(-su * 1.6);
    }

    rootY = jumpY;
    torsoScaleX = sx;
    torsoScaleY = sy;
    armRRot = cheer;
    armLRot = -cheer;
    earRRot = earFlop;
    earLRot = -earFlop;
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
    const atten = isGallopingWork ? 0.32 : 1.0;
    torsoRot += px * 0.016 * atten;
    headRot += px * 0.075 * atten;
    headX += px * 4.4 * atten;
    headY += py * 2.4 * atten;
    earRRot -= px * 0.045 * atten;
    earLRot -= px * 0.045 * atten;
    gazeX = clamp(gazeX + px * 0.7 * atten, -1, 1);
    gazeY = clamp(gazeY + py * 0.7 * atten, -1, 1);
  }

  const effectiveAir = loco.stance === "locomotion" ? Math.max(0, -loco.runLiftY) : Math.max(0, -rootY);
  const shadowScale = clamp((loco.stance === "locomotion" ? 1.18 : 1.0) - effectiveAir * 0.0085, 0.58, 1.18);
  const shadowAlpha = clamp(0.74 - effectiveAir * 0.011, 0.32, 0.78);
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
    wingRX: 0,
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
    ...loco,
  };
}

export function samplePuppetPose(species, elapsedMs, options = {}) {
  if (species === "xunxun") {
    return sampleXunxunPuppetPose(elapsedMs, options);
  }
  return sampleOwlPuppetPose(elapsedMs, options);
}
