import { petAnimationForState } from "./pet-display.mjs";

const CROSSFADE_WINDOW_MS = 55;

function step(rowIndex, columnIndex, frameDurationMs, { flipX = false, moveDir = 0 } = {}) {
  return Object.freeze({
    rowIndex,
    columnIndex,
    frameDurationMs,
    flipX,
    moveDir,
  });
}

function buildRowSteps(rowIndex, columns, durations, options = {}) {
  return columns.map((col, idx) => step(
    rowIndex,
    col,
    Array.isArray(durations) ? durations[idx] : durations,
    options,
  ));
}

function buildV2Steps(state) {
  if (state === "running") {
    // Smooth ledger inspection (row 10) + brisk right/left patrol (row 1 + mirrored row 1) + wave (row 3)
    // Avoids row 2 (clipped edges) and row 7 (sudden magnifying glass pop-in).
    return [
      ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], [125, 115, 115, 130, 120, 115, 145]),
      ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], [120, 110, 115, 125, 115, 115, 140]),
      ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], 95, { flipX: false, moveDir: 1 }),
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 1], 115),
      ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], 95, { flipX: true, moveDir: -1 }),
      ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], 125),
    ];
  }

  if (state === "waiting") {
    return [
      ...buildRowSteps(9, [0, 1, 2, 3, 4, 5, 6], [160, 150, 150, 165, 150, 150, 190]),
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 1, 0], [140, 135, 135, 160, 135, 135, 150]),
      ...buildRowSteps(9, [0, 1, 2, 3, 4, 5, 6], [155, 150, 150, 165, 150, 150, 185]),
    ];
  }

  if (state === "review") {
    return [
      ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], [165, 155, 155, 170, 155, 155, 185]),
      ...buildRowSteps(9, [0, 1, 2, 1, 0], [160, 145, 160, 145, 175]),
      ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], [160, 150, 150, 170, 155, 155, 180]),
    ];
  }

  if (state === "failed") {
    return buildRowSteps(5, [0, 1, 2, 3, 4, 5, 6, 7], [155, 150, 150, 155, 150, 150, 155, 220]);
  }

  if (state === "jumping") {
    return [
      ...buildRowSteps(4, [0, 1, 2, 3, 2, 1, 0], 95),
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 0], 110),
    ];
  }

  // Idle: alert look-around (row 9), quick natural blink (row 0), occasional drowsy nod (row 8)
  return [
    ...buildRowSteps(9, [0, 1, 2, 3, 4, 5, 6], [185, 160, 155, 175, 155, 160, 210]),
    ...buildRowSteps(0, [0, 1, 2, 1, 0], [140, 105, 105, 105, 160]),
    ...buildRowSteps(9, [0, 1, 2, 3, 4, 5, 6], [180, 155, 155, 175, 155, 160, 210]),
    ...buildRowSteps(8, [0, 1, 2, 3, 4, 5], [175, 165, 165, 170, 165, 220]),
  ];
}

function buildV1Steps(state) {
  if (state === "running") {
    return [
      ...buildRowSteps(7, [0, 1, 2, 3, 2, 1], 125),
      ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], 100, { flipX: false, moveDir: 1 }),
      ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], 100, { flipX: true, moveDir: -1 }),
      ...buildRowSteps(7, [0, 1, 2, 3, 2, 1], 125),
    ];
  }
  if (state === "waiting") {
    return [
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 1], 145),
      ...buildRowSteps(0, [0, 1, 2, 3, 2, 1], 165),
    ];
  }
  if (state === "review") {
    return buildRowSteps(8, [0, 1, 2, 3, 4, 5], [160, 155, 155, 160, 160, 220]);
  }
  if (state === "failed") {
    return buildRowSteps(5, [0, 1, 2, 3, 4, 5, 6, 7], [155, 150, 150, 155, 150, 150, 155, 220]);
  }
  if (state === "jumping") {
    return [
      ...buildRowSteps(4, [0, 1, 2, 3, 2, 0], 95),
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 0], 115),
    ];
  }
  // Idle smooth ping-pong + gentle nod
  return [
    ...buildRowSteps(0, [0, 1, 2, 3, 4, 5, 4, 3, 2, 1], [190, 145, 140, 145, 150, 210, 145, 140, 145, 160]),
    ...buildRowSteps(8, [0, 1, 2, 3, 4, 5], [175, 165, 165, 175, 165, 220]),
  ];
}

export function buildNaturalPetTimeline(state = "idle", spriteVersionNumber = 1, reduceMotion = false) {
  const normalizedState = ["idle", "running", "waiting", "review", "failed", "jumping", "waving"].includes(state)
    ? (state === "waving" ? "waiting" : state)
    : "idle";
  const isV2 = Number(spriteVersionNumber) === 2;

  if (reduceMotion) {
    const staticRow = isV2
      ? (normalizedState === "running"
        ? 10
        : normalizedState === "review"
          ? 10
          : normalizedState === "failed"
            ? 5
            : 9)
      : petAnimationForState(normalizedState).row;
    const single = step(staticRow, normalizedState === "review" ? 1 : 0, 1000);
    return Object.freeze({
      state: normalizedState,
      spriteVersionNumber: isV2 ? 2 : 1,
      frames: Object.freeze([single]),
      durationMs: 1000,
      offsetsMs: Object.freeze([0]),
      patrolPositions: Object.freeze([0]),
      staticMode: true,
    });
  }

  const rawSteps = isV2 ? buildV2Steps(normalizedState) : buildV1Steps(normalizedState);
  let total = 0;
  let patrolPos = 0;
  const offsetsMs = [];
  const patrolPositions = [];
  for (const s of rawSteps) {
    offsetsMs.push(total);
    patrolPositions.push(patrolPos);
    total += s.frameDurationMs;
    if (s.moveDir > 0) patrolPos = Math.min(1, patrolPos + 0.125);
    else if (s.moveDir < 0) patrolPos = Math.max(-1, patrolPos - 0.125);
    else patrolPos *= 0.35;
  }

  return Object.freeze({
    state: normalizedState,
    spriteVersionNumber: isV2 ? 2 : 1,
    frames: Object.freeze(rawSteps),
    durationMs: Math.max(1, total),
    offsetsMs: Object.freeze(offsetsMs),
    patrolPositions: Object.freeze(patrolPositions),
    staticMode: false,
  });
}

export function sampleNaturalPetMotion(
  timeline,
  elapsedMs,
  {
    state = "idle",
    tps = 0,
    allowPatrol = false,
    reduceMotion = false,
  } = {},
) {
  const frames = timeline?.frames || [];
  if (frames.length === 0) {
    return {
      currentFrame: step(0, 0, 1000),
      previousFrame: step(0, 0, 1000),
      crossfadeAlpha: 1,
      translateX: 0,
      translateY: 0,
      scaleX: 1,
      scaleY: 1,
      rotateDeg: 0,
      flipX: false,
      shadowScale: 1,
    };
  }
  if (reduceMotion || timeline.staticMode || frames.length === 1) {
    return {
      currentFrame: frames[0],
      previousFrame: frames[0],
      crossfadeAlpha: 1,
      translateX: 0,
      translateY: 0,
      scaleX: 1,
      scaleY: 1,
      rotateDeg: 0,
      flipX: Boolean(frames[0].flipX),
      shadowScale: 1,
    };
  }

  const safeElapsed = Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : 0;
  const cyclePos = safeElapsed % timeline.durationMs;
  const offsets = timeline.offsetsMs;

  let index = 0;
  for (let i = 0; i < frames.length; i += 1) {
    const start = offsets[i];
    const end = start + frames[i].frameDurationMs;
    if (cyclePos >= start && cyclePos < end) {
      index = i;
      break;
    }
  }

  const currentFrame = frames[index];
  const prevIndex = (index - 1 + frames.length) % frames.length;
  const previousFrame = frames[prevIndex];
  const timeInFrame = Math.max(0, cyclePos - offsets[index]);
  const sameFacing = Boolean(previousFrame.flipX) === Boolean(currentFrame.flipX);
  const morphSpan = Math.min(CROSSFADE_WINDOW_MS, currentFrame.frameDurationMs * 0.45);
  const rawAlpha = sameFacing && morphSpan > 0 ? Math.min(1, timeInFrame / morphSpan) : 1;
  // Smooth ease-out curve for crossfade blend
  const crossfadeAlpha = 1 - (1 - rawAlpha) * (1 - rawAlpha);

  // Smoothly interpolate patrol position across current frame duration
  const p0 = timeline.patrolPositions[index] ?? 0;
  const p1 = timeline.patrolPositions[(index + 1) % frames.length] ?? 0;
  const frameProgress = Math.min(1, timeInFrame / Math.max(1, currentFrame.frameDurationMs));
  const patrolNorm = p0 + (p1 - p0) * frameProgress;
  const translateX = allowPatrol ? patrolNorm * 14 : 0;

  // Continuous organic breathing, gentle sway & bounce driven by absolute elapsed time
  const workEnergy = Math.min(1, Math.max(0, (Number(tps) || 0) / 18000));
  const isMoving = currentFrame.moveDir !== 0;
  const isJumping = state === "jumping";
  const breathPeriod = isMoving ? 340 : state === "running" ? 1350 : 2100;
  const breathWave = Math.sin((safeElapsed / breathPeriod) * Math.PI * 2);
  const swayWave = Math.sin((safeElapsed / (isMoving ? 480 : 2900)) * Math.PI * 2);

  const squashAmp = isJumping ? 0.045 : isMoving ? 0.024 : state === "running" ? 0.018 + workEnergy * 0.012 : 0.014;
  const scaleY = 1 + breathWave * squashAmp;
  const scaleX = 1 - breathWave * (squashAmp * 0.65);

  const rotateAmp = isMoving ? 2.4 : state === "running" ? 1.8 : state === "failed" ? 0.6 : 1.35;
  const rotateDeg = swayWave * rotateAmp;

  const hop = isJumping
    ? -Math.abs(Math.sin((safeElapsed / 380) * Math.PI)) * 10
    : isMoving
      ? -Math.abs(Math.sin((safeElapsed / 280) * Math.PI)) * 3.2
      : (1 - breathWave) * (state === "running" ? -1.4 : -0.9);
  const translateY = hop;
  const shadowScale = Math.max(0.76, Math.min(1.06, 1 - Math.max(0, -translateY) * 0.016 - breathWave * 0.025));

  return {
    currentFrame,
    previousFrame,
    crossfadeAlpha,
    translateX,
    translateY,
    scaleX,
    scaleY,
    rotateDeg,
    flipX: Boolean(currentFrame.flipX),
    shadowScale,
  };
}
