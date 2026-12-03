import { petAnimationForState } from "./pet-display.mjs";

const CROSSFADE_WINDOW_MS = 55;
export const TURBO_ENTER_TPS = 5_000;
export const TURBO_EXIT_TPS = 3_200;
export const WORK_ENTER_TPS = 8;
export const WORK_EXIT_TPS = 2;
export const SLEEP_IDLE_THRESHOLD_MS = 180_000;
export const DONE_CELEBRATION_MS = 2_600;

function step(rowIndex, columnIndex, frameDurationMs, { flipX = false, moveDir = 0, moveStep = 0.125 } = {}) {
  return Object.freeze({
    rowIndex,
    columnIndex,
    frameDurationMs,
    flipX,
    moveDir,
    moveStep,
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

function buildPatrolWorkSteps(walkMs, ledgerDurations, waveMs) {
  // Closed seamless patrol loop:
  // 0.0 -> walk right (+1.0) -> inspect & wave at +1.0 -> walk left across stage (-1.0) -> inspect at -1.0 -> return to 0.0
  return [
    ...buildRowSteps(10, [0, 1, 2, 3], ledgerDurations.slice(0, 4)),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: false, moveDir: 1, moveStep: 0.125 }),
    ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], ledgerDurations),
    ...buildRowSteps(3, [0, 1, 2, 3, 2, 1], waveMs),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: true, moveDir: -1, moveStep: 0.125 }),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: true, moveDir: -1, moveStep: 0.125 }),
    ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], ledgerDurations, { flipX: true }),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: false, moveDir: 1, moveStep: 0.125 }),
  ];
}

function buildV2Steps(state) {
  if (state === "turbo") {
    return buildPatrolWorkSteps(
      72,
      [88, 82, 82, 92, 85, 82, 96],
      88,
    );
  }

  if (state === "running") {
    // Brisk patrol + station ledger inspection without row 2 (clipped) or row 7 (pop-in).
    return buildPatrolWorkSteps(
      92,
      [120, 112, 112, 125, 115, 112, 135],
      110,
    );
  }

  if (state === "waiting") {
    // High-salience wave + attentive front gaze to signal human input needed
    return [
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 1, 2, 3, 2, 1, 0], [115, 105, 105, 135, 105, 105, 105, 135, 105, 105, 125]),
      ...buildRowSteps(9, [0, 1, 2, 3, 2, 1, 0], [160, 145, 145, 175, 145, 145, 190]),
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
      ...buildRowSteps(4, [0, 1, 2, 3, 2, 1, 0], 92),
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 0], 105),
    ];
  }

  if (state === "sleep") {
    // Deep, restful closed-eye nod cycle (~7.4s per breath cycle)
    return buildRowSteps(8, [2, 3, 4, 5, 4, 3], [1100, 1250, 1400, 1300, 1250, 1100]);
  }

  // Idle / Chill: calm long stillness on neutral frame (row 0 col 0), natural blink, slow occasional glance (row 9) & nod (row 8)
  return [
    ...buildRowSteps(0, [0, 1, 2, 1, 0], [1750, 105, 110, 105, 1900]),
    ...buildRowSteps(9, [0, 1, 2, 3, 4, 5, 6], [280, 230, 220, 260, 220, 230, 340]),
    ...buildRowSteps(0, [0, 1, 2, 1, 0], [1600, 105, 105, 105, 1500]),
    ...buildRowSteps(8, [0, 1, 2, 3, 4, 5], [260, 240, 240, 260, 240, 340]),
  ];
}

function buildV1Steps(state) {
  if (state === "turbo" || state === "running") {
    const walkMs = state === "turbo" ? 76 : 98;
    const workMs = state === "turbo" ? 95 : 125;
    return [
      ...buildRowSteps(7, [0, 1, 2, 3], workMs),
      ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: false, moveDir: 1, moveStep: 0.125 }),
      ...buildRowSteps(7, [0, 1, 2, 3, 2, 1], workMs),
      ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: true, moveDir: -1, moveStep: 0.125 }),
      ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: true, moveDir: -1, moveStep: 0.125 }),
      ...buildRowSteps(7, [0, 1, 2, 3, 2, 1], workMs, { flipX: true }),
      ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: false, moveDir: 1, moveStep: 0.125 }),
    ];
  }
  if (state === "waiting") {
    return [
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 1, 2, 3, 2, 1], 125),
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
  if (state === "sleep") {
    return buildRowSteps(8, [2, 3, 4, 5, 4, 3], [1100, 1250, 1400, 1300, 1250, 1100]);
  }
  // Calm idle ping-pong + gentle nod
  return [
    ...buildRowSteps(0, [0, 1, 2, 3, 4, 5, 4, 3, 2, 1], [1500, 190, 180, 190, 210, 420, 190, 180, 190, 1400]),
    ...buildRowSteps(8, [0, 1, 2, 3, 4, 5], [260, 240, 240, 260, 240, 340]),
  ];
}

export function normalizePetTimelineState(state = "idle") {
  if (state === "waving") return "waiting";
  if (state === "done") return "jumping";
  if (state === "work") return "running";
  if (state === "chill") return "idle";
  if (["idle", "sleep", "running", "turbo", "waiting", "review", "failed", "jumping"].includes(state)) {
    return state;
  }
  return "idle";
}

export function buildNaturalPetTimeline(state = "idle", spriteVersionNumber = 1, reduceMotion = false) {
  const normalizedState = normalizePetTimelineState(state);
  const isV2 = Number(spriteVersionNumber) === 2;

  if (reduceMotion) {
    const staticRow = isV2
      ? (normalizedState === "running" || normalizedState === "turbo"
        ? 10
        : normalizedState === "review"
          ? 10
          : normalizedState === "failed"
            ? 5
            : normalizedState === "sleep"
              ? 8
              : 9)
      : petAnimationForState(normalizedState === "turbo" ? "running" : normalizedState === "sleep" ? "idle" : normalizedState).row;
    const staticCol = normalizedState === "review" ? 1 : normalizedState === "sleep" ? 3 : 0;
    const single = step(staticRow, staticCol, 1000);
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
    const delta = Number(s.moveStep) || 0.125;
    if (s.moveDir > 0) patrolPos = Math.min(1, patrolPos + delta);
    else if (s.moveDir < 0) patrolPos = Math.max(-1, patrolPos - delta);
    // Stationary frames intentionally hold current `patrolPos` so the pet works at its destination instead of sliding back.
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

export function effectiveHostTps(machine) {
  const directTps = Math.max(0, Number(machine?.oneMinute?.tps ?? machine?.tps) || 0);
  if (!machine?.harnesses || typeof machine.harnesses !== "object") return directTps;
  let harnessSum = 0;
  for (const entry of Object.values(machine.harnesses)) {
    harnessSum += Math.max(0, Number(entry?.tps) || 0);
  }
  return Math.max(directTps, harnessSum);
}

export function effectiveHostSessions(machine) {
  const directSessions = Math.max(0, Number(machine?.activeSessions ?? machine?.sessions) || 0);
  if (!machine?.harnesses || typeof machine.harnesses !== "object") return directSessions;
  let harnessSum = 0;
  for (const entry of Object.values(machine.harnesses)) {
    harnessSum += Math.max(0, Math.round(Number(entry?.activeSessions) || 0));
  }
  return Math.max(directSessions, harnessSum);
}

/**
 * Pure Schmitt-trigger state arbiter combining agent `pet.state` priority
 * with whole-host multi-harness TPS, sleep timeout, and task-completion celebration.
 */
export function resolveEffectivePetAct(
  machine,
  previousTracker = null,
  {
    nowMs = Date.now(),
    localHour = 12,
    sleepIdleMs = SLEEP_IDLE_THRESHOLD_MS,
    doneDurationMs = DONE_CELEBRATION_MS,
  } = {},
) {
  const rawState = String(machine?.pet?.state || "idle");
  const machineStatus = String(machine?.status || "live");
  const tps = effectiveHostTps(machine);
  const sessions = effectiveHostSessions(machine);
  const safeHour = Number.isFinite(Number(localHour)) ? ((Math.floor(Number(localHour)) % 24) + 24) % 24 : 12;

  const prevAct = previousTracker?.act || null;
  const wasTurbo = prevAct === "turbo";
  const wasWorking = prevAct === "work" || wasTurbo;
  const prevPeakTps = Math.max(0, Number(previousTracker?.workingPeakTps) || 0);
  let idleSinceMs = Number.isFinite(previousTracker?.idleSinceMs) ? previousTracker.idleSinceMs : null;
  let doneUntilMs = Number.isFinite(previousTracker?.doneUntilMs) ? previousTracker.doneUntilMs : 0;

  // Priority 0: Fault / Disconnected
  if (machineStatus === "error" || rawState === "failed") {
    return {
      act: "failed",
      timelineState: "failed",
      label: "OFFLINE",
      tps,
      sessions,
      justCompleted: false,
      tracker: { act: "failed", workingPeakTps: 0, idleSinceMs: null, doneUntilMs: 0 },
    };
  }

  // Priority 1: Human intervention required (never masked by background harness TPS)
  if (rawState === "waiting" || machineStatus === "stale") {
    return {
      act: "waiting",
      timelineState: "waiting",
      label: "NEEDS INPUT",
      tps,
      sessions,
      justCompleted: false,
      tracker: { act: "waiting", workingPeakTps: prevPeakTps, idleSinceMs: null, doneUntilMs: 0 },
    };
  }

  // Priority 2: Agent explicit review state
  if (rawState === "review") {
    return {
      act: "review",
      timelineState: "review",
      label: "REVIEWING",
      tps,
      sessions,
      justCompleted: false,
      tracker: { act: "review", workingPeakTps: 0, idleSinceMs: null, doneUntilMs: 0 },
    };
  }

  // Priority 3: Whole-host load ladder with Schmitt hysteresis
  const isTurbo = tps >= TURBO_ENTER_TPS || (wasTurbo && tps >= TURBO_EXIT_TPS);
  if (isTurbo) {
    return {
      act: "turbo",
      timelineState: "turbo",
      label: "TURBO",
      tps,
      sessions,
      justCompleted: false,
      tracker: {
        act: "turbo",
        workingPeakTps: Math.max(prevPeakTps, tps),
        idleSinceMs: null,
        doneUntilMs: 0,
      },
    };
  }

  const isWork = rawState === "running" || tps >= WORK_ENTER_TPS || (wasWorking && tps >= WORK_EXIT_TPS);
  if (isWork) {
    return {
      act: "work",
      timelineState: "running",
      label: "WORKING",
      tps,
      sessions,
      justCompleted: false,
      tracker: {
        act: "work",
        workingPeakTps: Math.max(prevPeakTps, tps),
        idleSinceMs: null,
        doneUntilMs: 0,
      },
    };
  }

  // Transitioned from active work -> idle: trigger brief celebration jump!
  let justCompleted = false;
  if (wasWorking && doneDurationMs > 0) {
    doneUntilMs = nowMs + doneDurationMs;
    idleSinceMs = nowMs;
    justCompleted = true;
  }

  if (doneUntilMs > nowMs) {
    return {
      act: "done",
      timelineState: "jumping",
      label: "DONE",
      tps,
      sessions,
      justCompleted,
      tracker: {
        act: "done",
        workingPeakTps: 0,
        idleSinceMs: idleSinceMs ?? nowMs,
        doneUntilMs,
      },
    };
  }

  if (idleSinceMs === null) {
    const stateSinceMs = machine?.pet?.stateSince ? Date.parse(machine.pet.stateSince) : Number.NaN;
    idleSinceMs = Number.isFinite(stateSinceMs) && stateSinceMs <= nowMs ? stateSinceMs : nowMs;
  }

  const isNight = safeHour >= 23 || safeHour < 7;
  const longIdle = nowMs - idleSinceMs >= sleepIdleMs;
  if (sessions === 0 && (longIdle || isNight)) {
    return {
      act: "sleep",
      timelineState: "sleep",
      label: "SLEEPING",
      tps,
      sessions,
      justCompleted: false,
      tracker: { act: "sleep", workingPeakTps: 0, idleSinceMs, doneUntilMs: 0 },
    };
  }

  return {
    act: "chill",
    timelineState: "idle",
    label: sessions > 0 ? "STANDBY" : "CHILL",
    tps,
    sessions,
    justCompleted: false,
    tracker: { act: "chill", workingPeakTps: 0, idleSinceMs, doneUntilMs: 0 },
  };
}

export function computeSafePatrolRadius(stageWidthPx, spriteWidthPx) {
  const stageW = Number(stageWidthPx) || 0;
  const spriteW = Number(spriteWidthPx) || 0;
  if (stageW <= 0 || spriteW <= 0 || stageW <= spriteW + 24) return 24;
  return Math.max(24, Math.min(68, Math.round((stageW - spriteW) * 0.38)));
}

export function sampleNaturalPetMotion(
  timeline,
  elapsedMs,
  {
    state = "idle",
    tps = 0,
    allowPatrol = false,
    maxPatrolPx = 14,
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
      ghostOffsetX: 0,
      ghostAlpha: 0,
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
      ghostOffsetX: 0,
      ghostAlpha: 0,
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
  const crossfadeAlpha = 1 - (1 - rawAlpha) * (1 - rawAlpha);

  // Smoothly interpolate patrol position across current frame duration without snap-back
  const p0 = timeline.patrolPositions[index] ?? 0;
  const nextIndex = (index + 1) % frames.length;
  const p1 = nextIndex === 0 ? 0 : (timeline.patrolPositions[nextIndex] ?? p0);
  const frameProgress = Math.min(1, timeInFrame / Math.max(1, currentFrame.frameDurationMs));
  const patrolNorm = p0 + (p1 - p0) * frameProgress;
  const safeMaxPatrol = Math.max(0, Number.isFinite(Number(maxPatrolPx)) ? Number(maxPatrolPx) : 14);
  const translateX = allowPatrol ? patrolNorm * safeMaxPatrol : 0;

  // Distinct silhouette dynamics across SLEEP / CHILL / WORK / TURBO / WAITING / JUMPING
  const normalized = normalizePetTimelineState(state);
  const isTurbo = normalized === "turbo" || Number(tps) >= TURBO_ENTER_TPS;
  const isSleeping = normalized === "sleep";
  const isWaiting = normalized === "waiting";
  const isJumping = normalized === "jumping";
  const isRunning = normalized === "running" || isTurbo;
  const workEnergy = Math.min(1, Math.max(0, (Number(tps) || 0) / 16000));
  const isMoving = currentFrame.moveDir !== 0;

  const breathPeriod = isJumping
    ? 300
    : isMoving
      ? (isTurbo ? 230 : 310)
      : isRunning
        ? 1050
        : isWaiting
          ? 920
          : isSleeping
            ? 3800
            : 2900;
  const breathWave = Math.sin((safeElapsed / breathPeriod) * Math.PI * 2);
  const swayPeriod = isMoving ? (isTurbo ? 340 : 460) : isSleeping ? 5200 : isWaiting ? 1100 : 3600;
  const swayWave = Math.sin((safeElapsed / swayPeriod) * Math.PI * 2);

  const squashAmp = isJumping
    ? 0.052
    : isMoving
      ? (isTurbo ? 0.036 : 0.026)
      : isRunning
        ? 0.02 + workEnergy * 0.015
        : isWaiting
          ? 0.024
          : isSleeping
            ? 0.018
            : 0.009;
  const scaleY = 1 + breathWave * squashAmp;
  const scaleX = 1 - breathWave * (squashAmp * 0.65);

  const rotateAmp = isMoving
    ? (isTurbo ? 3.4 : 2.5)
    : isRunning
      ? 1.9
      : isWaiting
        ? 2.8
        : normalized === "failed"
          ? 0.8
          : isSleeping
            ? 0.45
            : 0.75;
  const rotateDeg = swayWave * rotateAmp;

  // Waiting gets an unmistakable double-hop attention knock every 2.2 seconds
  const waitPhase = (safeElapsed % 2200) / 2200;
  const waitHop = isWaiting && waitPhase < 0.28
    ? -Math.abs(Math.sin((waitPhase / 0.28) * Math.PI * 2)) * 6.5
    : 0;

  const hop = isJumping
    ? -Math.abs(Math.sin((safeElapsed / 340) * Math.PI)) * 12
    : isWaiting
      ? waitHop + (1 - breathWave) * -0.8
      : isMoving
        ? -Math.abs(Math.sin((safeElapsed / (isTurbo ? 210 : 270)) * Math.PI)) * (isTurbo ? 5.2 : 3.6)
        : isSleeping
          ? (1 - breathWave) * -0.4
          : (1 - breathWave) * (isRunning ? -1.6 : -0.6);
  const translateY = hop;
  const shadowScale = Math.max(0.72, Math.min(1.08, 1 - Math.max(0, -translateY) * 0.018 - breathWave * 0.022));

  // Subtle trailing afterimage when sprinting in TURBO mode
  const ghostOffsetX = isTurbo && isMoving ? (currentFrame.moveDir > 0 ? -11 : 11) : 0;
  const ghostAlpha = isTurbo && isMoving ? 0.26 : 0;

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
    ghostOffsetX,
    ghostAlpha,
  };
}
