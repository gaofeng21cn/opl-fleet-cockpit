import { petAnimationForState } from "./pet-display.mjs";

// Short same-row stationary micro-morph only; cross-row and stride/jump transitions cut crisply
// so differing limb silhouettes never produce double-exposure jelly ghosting.
const CROSSFADE_WINDOW_MS = 26;
export const TURBO_ENTER_TPS = 5_000;
export const TURBO_EXIT_TPS = 3_200;
export const WORK_ENTER_TPS = 8;
export const WORK_EXIT_TPS = 2;
export const CPU_HOT_ENTER_PCT = 85;
export const CPU_HOT_EXIT_PCT = 78;
export const MEM_HOT_ENTER_PCT = 88;
export const MEM_HOT_EXIT_PCT = 82;
export const COT_ENTER_REASON_PCT = 25;
export const SLEEP_IDLE_THRESHOLD_MS = 180_000;
export const DONE_CELEBRATION_MS = 2_600;

const TIMELINE_CACHE = new Map();

export function inferPetArchetype(pet) {
  const probe = `${pet?.id || ""} ${pet?.displayName || ""}`.toLowerCase();
  if (/rabbit|bunny|hare|lapin|usagi|xunxun|兔|循循/.test(probe)) return "hopper";
  if (/owl|bird|hawk|crow|raven|鸮|鹰|鸟/.test(probe)) return "avian";
  if (/cat|kitty|neko|fox|dog|pup|shiba|pig|boar|猫|狐|狗|犬|猪/.test(probe)) return "agile";
  return "companion";
}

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

function buildV2PatrolSteps(walkMs, ledgerDurations, waveMs, { turboLeap = false } = {}) {
  // Closed seamless 3-station patrol loop:
  // Center (0.0) -> walk right (+1.0) -> inspect & celebrate/wave at +1.0 -> cross stage (-1.0) -> inspect at -1.0 -> return to 0.0
  return [
    ...buildRowSteps(10, [0, 1, 2, 3], ledgerDurations.slice(0, 4)),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: false, moveDir: 1, moveStep: 0.125 }),
    ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], ledgerDurations),
    ...(turboLeap ? buildRowSteps(4, [0, 1, 2, 3, 4], [78, 72, 104, 76, 88]) : []),
    ...buildRowSteps(3, [0, 1, 2, 3, 2, 1], waveMs),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: true, moveDir: -1, moveStep: 0.125 }),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: true, moveDir: -1, moveStep: 0.125 }),
    ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], ledgerDurations, { flipX: true }),
    ...buildRowSteps(9, [0, 1, 2, 1, 0], [125, 115, 125, 115, 130], { flipX: true }),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: false, moveDir: 1, moveStep: 0.125 }),
  ];
}

function buildV1PatrolSteps(walkMs, workDurations, waveMs, { turboLeap = false } = {}) {
  // Rich 3-station patrol choreography for v1 (9-row) companions (e.g. Rabbit, custom pets),
  // skipping Row 2 (edge slice artifacts) and Row 7 Col 4 (prop pop-in) for silky frame morphs.
  return [
    ...buildRowSteps(7, [0, 1, 2, 3, 2, 1], workDurations.slice(0, 6)),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: false, moveDir: 1, moveStep: 0.125 }),
    ...buildRowSteps(7, [0, 1, 2, 3, 5, 3, 1], workDurations),
    ...buildRowSteps(8, [0, 1, 0], [140, 135, 145]),
    ...(turboLeap ? buildRowSteps(4, [0, 1, 2, 3, 4], [80, 74, 108, 78, 90]) : []),
    ...buildRowSteps(3, [0, 1, 2, 3, 2, 1], waveMs),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: true, moveDir: -1, moveStep: 0.125 }),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: true, moveDir: -1, moveStep: 0.125 }),
    ...buildRowSteps(7, [0, 1, 2, 3, 5, 2, 1], workDurations, { flipX: true }),
    ...buildRowSteps(8, [0, 1, 0], [140, 135, 145], { flipX: true }),
    ...buildRowSteps(1, [0, 1, 2, 3, 4, 5, 6, 7], walkMs, { flipX: false, moveDir: 1, moveStep: 0.125 }),
  ];
}

function buildV2Steps(state) {
  if (state === "turbo") {
    return buildV2PatrolSteps(
      70,
      [86, 80, 80, 90, 84, 80, 92],
      86,
      { turboLeap: true },
    );
  }

  if (state === "running") {
    return buildV2PatrolSteps(
      90,
      [118, 110, 110, 124, 114, 110, 132],
      108,
    );
  }

  if (state === "standby") {
    // Session open at desk: alert front posture, brief ledger glance, friendly ready-wave
    return [
      ...buildRowSteps(0, [0, 1, 2, 1, 0], [1150, 110, 120, 110, 980]),
      ...buildRowSteps(10, [0, 1, 2, 3, 2, 1, 0], [150, 140, 140, 160, 140, 140, 170]),
      ...buildRowSteps(9, [0, 1, 2, 3, 2, 1, 0], [210, 185, 185, 220, 185, 185, 260]),
      ...buildRowSteps(3, [0, 1, 2, 1, 0], [125, 115, 140, 115, 160]),
    ];
  }

  if (state === "waiting") {
    // High-salience double wave + eager hop + attentive front gaze (without Row 6 limb pop)
    return [
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 1, 2, 3, 2, 1, 0], [110, 100, 100, 130, 100, 100, 100, 130, 100, 100, 120]),
      ...buildRowSteps(4, [0, 1, 2, 3, 4], [92, 86, 120, 90, 108]),
      ...buildRowSteps(9, [0, 1, 2, 3, 2, 1, 0], [160, 145, 145, 175, 145, 145, 190]),
    ];
  }

  if (state === "review") {
    return [
      ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], [165, 155, 155, 170, 155, 155, 185]),
      ...buildRowSteps(9, [0, 1, 2, 1, 0], [160, 145, 160, 145, 175]),
      ...buildRowSteps(8, [0, 1, 2, 1, 0], [175, 160, 180, 160, 195]),
      ...buildRowSteps(10, [0, 1, 2, 3, 4, 5, 6], [160, 150, 150, 170, 155, 155, 180]),
    ];
  }

  if (state === "failed") {
    // Ping-ponged slump cycle so Col 7 -> Col 0 never snaps at loop wrap
    return buildRowSteps(5, [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 2, 1], [160, 150, 150, 155, 150, 155, 165, 260, 160, 150, 150, 150, 155]);
  }

  if (state === "jumping") {
    // Full 5-frame Row 4 jump arc (crouch -> launch -> apex -> descent -> landing squash) + celebration wave
    return [
      ...buildRowSteps(4, [0, 1, 2, 3, 4, 0], [98, 86, 134, 92, 114, 92]),
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 1, 0], [105, 98, 102, 130, 100, 98, 115]),
    ];
  }

  if (state === "sleep") {
    return buildRowSteps(8, [2, 3, 4, 5, 4, 3], [1150, 1280, 1450, 1340, 1280, 1150]);
  }

  // Idle / Chill: calm long stillness, crisp natural blink, smooth glance (row 9) & soft nod (row 8)
  return [
    ...buildRowSteps(0, [0, 1, 3, 4, 0], [1950, 82, 92, 86, 2050]),
    ...buildRowSteps(9, [0, 1, 2, 3, 4, 5, 6], [280, 230, 220, 260, 220, 230, 340]),
    ...buildRowSteps(0, [0, 1, 2, 1, 0], [1650, 120, 140, 120, 1550]),
    ...buildRowSteps(8, [0, 1, 2, 3, 2, 1], [260, 240, 250, 260, 240, 320]),
  ];
}

function buildV1Steps(state) {
  if (state === "turbo") {
    return buildV1PatrolSteps(
      72,
      [88, 82, 82, 94, 86, 82, 96],
      88,
      { turboLeap: true },
    );
  }

  if (state === "running") {
    return buildV1PatrolSteps(
      92,
      [120, 112, 112, 126, 116, 112, 132],
      110,
    );
  }

  if (state === "standby") {
    // Attentive desk-ready posture for v1 pets (e.g. Rabbit companion with active session open)
    return [
      ...buildRowSteps(0, [0, 1, 2, 1, 0], [1150, 125, 145, 125, 980]),
      ...buildRowSteps(7, [0, 1, 2, 3, 2, 1, 0], [150, 140, 140, 160, 140, 140, 175]),
      ...buildRowSteps(0, [0, 4, 5, 4, 0], [520, 185, 240, 185, 640]),
      ...buildRowSteps(3, [0, 1, 2, 1, 0], [125, 115, 140, 115, 165]),
    ];
  }

  if (state === "waiting") {
    return [
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 1, 2, 3, 2, 1, 0], [112, 102, 102, 132, 102, 102, 102, 132, 102, 102, 122]),
      ...buildRowSteps(4, [0, 1, 2, 3, 4], [94, 88, 124, 92, 110]),
      ...buildRowSteps(0, [0, 1, 2, 4, 5, 4, 1, 0], [175, 150, 155, 155, 185, 150, 145, 200]),
    ];
  }

  if (state === "review") {
    // Deliberate, unhurried inspection + thoughtful nod (~3.9s cycle instead of rapid head-bobbing)
    return [
      ...buildRowSteps(7, [0, 1, 2, 3, 2, 1], [165, 155, 155, 175, 155, 170]),
      ...buildRowSteps(0, [0, 1, 2, 4, 2, 1, 0], [260, 155, 170, 170, 155, 150, 280]),
      ...buildRowSteps(8, [0, 1, 2, 1, 0], [185, 165, 190, 165, 235]),
      ...buildRowSteps(7, [0, 1, 2, 5, 2, 1], [160, 150, 155, 175, 155, 175]),
    ];
  }

  if (state === "failed") {
    return buildRowSteps(5, [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 2, 1], [160, 150, 150, 155, 150, 155, 165, 260, 160, 150, 150, 150, 155]);
  }

  if (state === "jumping") {
    return [
      ...buildRowSteps(4, [0, 1, 2, 3, 4, 0], [98, 86, 134, 92, 114, 92]),
      ...buildRowSteps(3, [0, 1, 2, 3, 2, 1, 0], [105, 98, 102, 130, 100, 98, 115]),
    ];
  }

  if (state === "sleep") {
    return buildRowSteps(8, [2, 3, 4, 5, 4, 3], [1150, 1280, 1450, 1340, 1280, 1150]);
  }

  // Calm natural idle for v1 pets:
  // Long stillness -> crisp single blink (Col 3) -> open-eyed curious ear/head perk (Cols 1,2,4,5 skipping closed-eye Col 3) -> soft contented nod
  return [
    ...buildRowSteps(0, [0, 1, 3, 4, 0], [2100, 82, 92, 86, 2150]),
    ...buildRowSteps(0, [1, 2, 4, 5, 4, 2, 1, 0], [170, 225, 210, 310, 180, 175, 160, 1850]),
    ...buildRowSteps(8, [0, 1, 2, 1, 0], [250, 230, 240, 230, 1550]),
  ];
}

export function normalizePetTimelineState(state = "idle") {
  if (state === "waving") return "waiting";
  if (state === "done") return "jumping";
  if (state === "work") return "running";
  if (state === "chill") return "idle";
  if (["idle", "standby", "sleep", "running", "turbo", "waiting", "review", "failed", "jumping"].includes(state)) {
    return state;
  }
  return "idle";
}

function computeWalkSegments(frames, offsetsMs, patrolPositions, totalDurationMs) {
  const segments = [];
  let i = 0;
  while (i < frames.length) {
    const dir = frames[i].moveDir || 0;
    if (dir === 0) {
      i += 1;
      continue;
    }
    const startIndex = i;
    const startMs = offsetsMs[i];
    const startPos = patrolPositions[i] ?? 0;
    while (i < frames.length && frames[i].moveDir === dir) {
      i += 1;
    }
    const endIndex = i - 1;
    const endMs = i < frames.length ? offsetsMs[i] : totalDurationMs;
    const endPos = i < frames.length ? (patrolPositions[i] ?? 0) : 0;
    segments.push(Object.freeze({
      startIndex,
      endIndex,
      startMs,
      endMs,
      durationMs: Math.max(1, endMs - startMs),
      startPos,
      endPos,
      dir,
    }));
  }
  return Object.freeze(segments);
}

export function buildNaturalPetTimeline(state = "idle", spriteVersionNumber = 1, reduceMotion = false) {
  const normalizedState = normalizePetTimelineState(state);
  const isV2 = Number(spriteVersionNumber) === 2;
  const cacheKey = `${normalizedState}:${isV2 ? 2 : 1}:${reduceMotion ? 1 : 0}`;
  const cached = TIMELINE_CACHE.get(cacheKey);
  if (cached) return cached;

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
      : petAnimationForState(
          normalizedState === "turbo"
            ? "running"
            : normalizedState === "sleep" || normalizedState === "standby"
              ? "idle"
              : normalizedState,
        ).row;
    const staticCol = normalizedState === "review" ? 1 : normalizedState === "sleep" ? 3 : 0;
    const single = step(staticRow, staticCol, 1000);
    const result = Object.freeze({
      state: normalizedState,
      spriteVersionNumber: isV2 ? 2 : 1,
      frames: Object.freeze([single]),
      durationMs: 1000,
      offsetsMs: Object.freeze([0]),
      patrolPositions: Object.freeze([0]),
      walkSegments: Object.freeze([]),
      staticMode: true,
    });
    TIMELINE_CACHE.set(cacheKey, result);
    return result;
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
  }
  const durationMs = Math.max(1, total);
  const walkSegments = computeWalkSegments(rawSteps, offsetsMs, patrolPositions, durationMs);

  const result = Object.freeze({
    state: normalizedState,
    spriteVersionNumber: isV2 ? 2 : 1,
    frames: Object.freeze(rawSteps),
    durationMs,
    offsetsMs: Object.freeze(offsetsMs),
    patrolPositions: Object.freeze(patrolPositions),
    walkSegments,
    staticMode: false,
  });
  TIMELINE_CACHE.set(cacheKey, result);
  return result;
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

export function effectiveActiveHarnessCount(machine) {
  if (!machine?.harnesses || typeof machine.harnesses !== "object") return 0;
  let count = 0;
  for (const entry of Object.values(machine.harnesses)) {
    if ((Number(entry?.tps) || 0) > 0 || (Number(entry?.activeSessions) || 0) > 0) {
      count += 1;
    }
  }
  return count;
}

export function effectiveReasonPercent(machine) {
  if (Number.isFinite(Number(machine?.reasonPercent))) {
    return Math.max(0, Math.min(100, Math.round(Number(machine.reasonPercent))));
  }
  const outputTok = Math.max(0, Number(machine?.oneMinute?.outputTokens) || 0);
  const reasonTok = Math.max(0, Number(machine?.oneMinute?.reasoningOutputTokens) || 0);
  return outputTok > 0 ? Math.min(100, Math.round((reasonTok / outputTok) * 100)) : 0;
}

export function resolvePetWorkMode({
  tps = 0,
  sessions = 0,
  harnessCount = 0,
  cpu = null,
  memory = null,
  reasonPercent = 0,
  wasHot = false,
} = {}) {
  const cpuNum = cpu !== null && cpu !== undefined && cpu !== "" && Number.isFinite(Number(cpu)) ? Number(cpu) : null;
  const memNum = memory !== null && memory !== undefined && memory !== "" && Number.isFinite(Number(memory)) ? Number(memory) : null;
  const cpuHot = cpuNum !== null && (cpuNum >= CPU_HOT_ENTER_PCT || (wasHot && cpuNum >= CPU_HOT_EXIT_PCT));
  const memHot = memNum !== null && (memNum >= MEM_HOT_ENTER_PCT || (wasHot && memNum >= MEM_HOT_EXIT_PCT));
  const isHot = cpuHot || memHot;

  if (isHot) {
    return {
      workMode: "hardware_hot",
      isHot: true,
      label: cpuHot ? "HEAVY CPU" : "HEAVY MEM",
    };
  }
  if ((Number(reasonPercent) || 0) >= COT_ENTER_REASON_PCT) {
    return {
      workMode: "thinking",
      isHot: false,
      label: "THINKING",
    };
  }
  if ((Number(sessions) || 0) >= 2 || (Number(harnessCount) || 0) >= 2) {
    return {
      workMode: "multitask",
      isHot: false,
      label: "MULTITASK",
    };
  }
  return {
    workMode: "coding",
    isHot: false,
    label: (Number(tps) || 0) >= TURBO_ENTER_TPS ? "TURBO" : "WORKING",
  };
}

/**
 * Pure Schmitt-trigger state arbiter combining agent `pet.state` priority
 * with whole-host multi-harness TPS, hardware thermal load, CoT reasoning ratio,
 * sleep timeout, and task-completion celebration.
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
  const harnessCount = effectiveActiveHarnessCount(machine);
  const reasonPercent = effectiveReasonPercent(machine);
  const cpu = machine?.cpuPercent !== null && machine?.cpuPercent !== undefined && machine?.cpuPercent !== "" && Number.isFinite(Number(machine.cpuPercent))
    ? Number(machine.cpuPercent)
    : null;
  const memory = machine?.memoryPercent !== null && machine?.memoryPercent !== undefined && machine?.memoryPercent !== "" && Number.isFinite(Number(machine.memoryPercent))
    ? Number(machine.memoryPercent)
    : null;
  const safeHour = Number.isFinite(Number(localHour)) ? ((Math.floor(Number(localHour)) % 24) + 24) % 24 : 12;

  const prevAct = previousTracker?.act || null;
  const wasTurbo = prevAct === "turbo";
  const wasWorking = prevAct === "work" || wasTurbo;
  const wasHot = Boolean(previousTracker?.wasHot);
  const prevPeakTps = Math.max(0, Number(previousTracker?.workingPeakTps) || 0);
  let idleSinceMs = Number.isFinite(previousTracker?.idleSinceMs) ? previousTracker.idleSinceMs : null;
  let doneUntilMs = Number.isFinite(previousTracker?.doneUntilMs) ? previousTracker.doneUntilMs : 0;

  // Priority 0: Fault / Disconnected
  if (machineStatus === "error" || rawState === "failed") {
    return {
      act: "failed",
      timelineState: "failed",
      workMode: null,
      label: "OFFLINE",
      tps,
      sessions,
      harnessCount,
      reasonPercent,
      cpu,
      memory,
      justCompleted: false,
      tracker: { act: "failed", workingPeakTps: 0, idleSinceMs: null, doneUntilMs: 0, wasHot: false },
    };
  }

  // Priority 1: Human intervention required (never masked by background harness TPS)
  if (rawState === "waiting" || machineStatus === "stale") {
    return {
      act: "waiting",
      timelineState: "waiting",
      workMode: null,
      label: "NEEDS INPUT",
      tps,
      sessions,
      harnessCount,
      reasonPercent,
      cpu,
      memory,
      justCompleted: false,
      tracker: { act: "waiting", workingPeakTps: prevPeakTps, idleSinceMs: null, doneUntilMs: 0, wasHot: false },
    };
  }

  // Priority 2: Agent explicit review state
  if (rawState === "review") {
    return {
      act: "review",
      timelineState: "review",
      workMode: null,
      label: "REVIEWING",
      tps,
      sessions,
      harnessCount,
      reasonPercent,
      cpu,
      memory,
      justCompleted: false,
      tracker: { act: "review", workingPeakTps: 0, idleSinceMs: null, doneUntilMs: 0, wasHot: false },
    };
  }

  const modeInfo = resolvePetWorkMode({
    tps,
    sessions,
    harnessCount,
    cpu,
    memory,
    reasonPercent,
    wasHot,
  });

  // Priority 3: Whole-host load ladder with Schmitt hysteresis
  const isTurbo = tps >= TURBO_ENTER_TPS || (wasTurbo && tps >= TURBO_EXIT_TPS);
  if (isTurbo) {
    return {
      act: "turbo",
      timelineState: "turbo",
      workMode: modeInfo.workMode,
      label: modeInfo.isHot ? modeInfo.label : "TURBO",
      tps,
      sessions,
      harnessCount,
      reasonPercent,
      cpu,
      memory,
      justCompleted: false,
      tracker: {
        act: "turbo",
        workingPeakTps: Math.max(prevPeakTps, tps),
        idleSinceMs: null,
        doneUntilMs: 0,
        wasHot: modeInfo.isHot,
      },
    };
  }

  const isWork = rawState === "running" || modeInfo.isHot || tps >= WORK_ENTER_TPS || (wasWorking && tps >= WORK_EXIT_TPS);
  if (isWork) {
    return {
      act: "work",
      timelineState: "running",
      workMode: modeInfo.workMode,
      label: modeInfo.isHot
        ? modeInfo.label
        : (modeInfo.workMode === "thinking" ? "THINKING" : "WORKING"),
      tps,
      sessions,
      harnessCount,
      reasonPercent,
      cpu,
      memory,
      justCompleted: false,
      tracker: {
        act: "work",
        workingPeakTps: Math.max(prevPeakTps, tps),
        idleSinceMs: null,
        doneUntilMs: 0,
        wasHot: modeInfo.isHot,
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
      workMode: null,
      label: "DONE",
      tps,
      sessions,
      harnessCount,
      reasonPercent,
      cpu,
      memory,
      justCompleted,
      tracker: {
        act: "done",
        workingPeakTps: 0,
        idleSinceMs: idleSinceMs ?? nowMs,
        doneUntilMs,
        wasHot: false,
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
      workMode: null,
      label: "SLEEPING",
      tps,
      sessions,
      harnessCount,
      reasonPercent,
      cpu,
      memory,
      justCompleted: false,
      tracker: { act: "sleep", workingPeakTps: 0, idleSinceMs, doneUntilMs: 0, wasHot: false },
    };
  }

  return {
    act: "chill",
    timelineState: sessions > 0 ? "standby" : "idle",
    workMode: null,
    label: sessions > 0 ? "STANDBY" : "CHILL",
    tps,
    sessions,
    harnessCount,
    reasonPercent,
    cpu,
    memory,
    justCompleted: false,
    tracker: { act: "chill", workingPeakTps: 0, idleSinceMs, doneUntilMs: 0, wasHot: false },
  };
}

export function computeSafePatrolRadius(stageWidthPx, spriteWidthPx) {
  const stageW = Number(stageWidthPx) || 0;
  const spriteW = Number(spriteWidthPx) || 0;
  if (stageW <= 0 || spriteW <= 0 || stageW <= spriteW + 24) return 24;
  return Math.max(24, Math.min(68, Math.round((stageW - spriteW) * 0.38)));
}

function sampleRow4JumpPhysics(columnIndex, frameProgress, hopperBonus = 1) {
  // Synchronizes vertical trajectory & squash/stretch directly to Row 4's 5 sprite frames:
  // Col 0: crouch anticipation | Col 1: launch | Col 2: apex hang | Col 3: descent | Col 4: soft landing cushion
  const p = Math.max(0, Math.min(1, frameProgress));
  if (columnIndex === 0) {
    const crouch = Math.sin(p * Math.PI);
    return { y: crouch * 1.6, sx: 1 + crouch * 0.055, sy: 1 - crouch * 0.065, rot: 0 };
  }
  if (columnIndex === 1) {
    const lift = 1 - (1 - p) * (1 - p);
    return { y: -lift * 10.5 * hopperBonus, sx: 0.95, sy: 1.06, rot: -1.8 * (1 - p) };
  }
  if (columnIndex === 2) {
    const hang = Math.sin(p * Math.PI);
    return { y: -(10.5 + hang * 3.8) * hopperBonus, sx: 0.97 + hang * 0.02, sy: 1.03 - hang * 0.02, rot: Math.sin(p * Math.PI * 2) * 1.6 };
  }
  if (columnIndex === 3) {
    const fall = 1 - p * p;
    return { y: -fall * 10.5 * hopperBonus, sx: 0.96, sy: 1.04, rot: 1.6 * p };
  }
  if (columnIndex === 4) {
    const settle = Math.sin(p * Math.PI);
    return { y: settle * 1.4, sx: 1 + settle * 0.05, sy: 1 - settle * 0.058, rot: 0 };
  }
  return { y: 0, sx: 1, sy: 1, rot: 0 };
}

export function sampleNaturalPetMotion(
  timeline,
  elapsedMs,
  {
    state = "idle",
    tps = 0,
    pet = null,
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

  // Binary search frame index for O(log N) lookup
  let low = 0;
  let high = frames.length - 1;
  let index = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const start = offsets[mid];
    const end = start + frames[mid].frameDurationMs;
    if (cyclePos < start) {
      high = mid - 1;
    } else if (cyclePos >= end) {
      low = mid + 1;
    } else {
      index = mid;
      break;
    }
  }

  const currentFrame = frames[index];
  const isFirstFrameOfFirstCycle = safeElapsed < currentFrame.frameDurationMs;
  const prevIndex = isFirstFrameOfFirstCycle ? index : (index - 1 + frames.length) % frames.length;
  const previousFrame = frames[prevIndex];
  const timeInFrame = Math.max(0, cyclePos - offsets[index]);
  const frameProgress = Math.min(1, timeInFrame / Math.max(1, currentFrame.frameDurationMs));
  const sameFacing = Boolean(previousFrame.flipX) === Boolean(currentFrame.flipX);
  const sameRow = previousFrame.rowIndex === currentFrame.rowIndex;
  const crispActionRow = currentFrame.rowIndex === 1 || currentFrame.rowIndex === 4;
  const morphSpan = Math.min(CROSSFADE_WINDOW_MS, currentFrame.frameDurationMs * 0.35);
  const rawAlpha = !isFirstFrameOfFirstCycle && sameFacing && sameRow && !crispActionRow && morphSpan > 0
    ? Math.min(1, timeInFrame / morphSpan)
    : 1;
  // Smoothstep easing on stationary same-row micro-fade
  const crossfadeAlpha = rawAlpha * rawAlpha * (3 - 2 * rawAlpha);

  // Segment-wide ease-in-out patrol interpolation (zero start/stop velocity jerk)
  let patrolNorm = timeline.patrolPositions[index] ?? 0;
  if (currentFrame.moveDir !== 0 && Array.isArray(timeline.walkSegments)) {
    const seg = timeline.walkSegments.find((s) => index >= s.startIndex && index <= s.endIndex);
    if (seg) {
      const u = Math.max(0, Math.min(1, (cyclePos - seg.startMs) / seg.durationMs));
      const cosineEase = 0.5 - 0.5 * Math.cos(u * Math.PI);
      const blendedU = u * 0.36 + cosineEase * 0.64;
      patrolNorm = seg.startPos + (seg.endPos - seg.startPos) * blendedU;
    } else {
      const p0 = timeline.patrolPositions[index] ?? 0;
      const nextIndex = (index + 1) % frames.length;
      const p1 = nextIndex === 0 ? 0 : (timeline.patrolPositions[nextIndex] ?? p0);
      patrolNorm = p0 + (p1 - p0) * frameProgress;
    }
  }
  const safeMaxPatrol = Math.max(0, Number.isFinite(Number(maxPatrolPx)) ? Number(maxPatrolPx) : 14);
  const translateX = allowPatrol ? patrolNorm * safeMaxPatrol : 0;

  const archetype = inferPetArchetype(pet);
  const isHopper = archetype === "hopper";
  const hopperJumpScale = isHopper ? 1.18 : 1;

  const normalized = normalizePetTimelineState(state);
  const isTurbo = normalized === "turbo" || Number(tps) >= TURBO_ENTER_TPS;
  const isSleeping = normalized === "sleep";
  const isWaiting = normalized === "waiting";
  const isStandby = normalized === "standby";
  const isRunning = normalized === "running" || isTurbo;
  const workEnergy = Math.min(1, Math.max(0, (Number(tps) || 0) / 16000));
  const isMoving = currentFrame.moveDir !== 0;
  const onJumpRow = currentFrame.rowIndex === 4;

  if (onJumpRow) {
    const jumpPose = sampleRow4JumpPhysics(currentFrame.columnIndex, frameProgress, hopperJumpScale);
    const shadowScale = Math.max(0.68, Math.min(1.06, 1 - Math.max(0, -jumpPose.y) * 0.019));
    return {
      currentFrame,
      previousFrame,
      crossfadeAlpha,
      translateX,
      translateY: jumpPose.y,
      scaleX: jumpPose.sx,
      scaleY: jumpPose.sy,
      rotateDeg: jumpPose.rot,
      flipX: Boolean(currentFrame.flipX),
      shadowScale,
      ghostOffsetX: 0,
      ghostAlpha: 0,
    };
  }

  const breathPeriod = isMoving
    ? (isTurbo ? 230 : 300)
    : isRunning
      ? 1020
      : isWaiting
        ? 880
        : isStandby
          ? 2100
          : isSleeping
            ? 3900
            : (isHopper ? 2450 : 2950);
  const breathWave = Math.sin((safeElapsed / breathPeriod) * Math.PI * 2);
  const swayPeriod = isMoving ? (isTurbo ? 340 : 440) : isSleeping ? 5400 : isWaiting ? 1050 : isStandby ? 2700 : 3600;
  const swayWave = Math.sin((safeElapsed / swayPeriod) * Math.PI * 2);

  // Synchronize locomotion stride bounce directly to Row 1's 8-column walk cycle (2 steps per 8-frame loop)
  const stridePhase = isMoving ? (((currentFrame.columnIndex + frameProgress) / 4) % 1) : 0;
  const strideArc = isMoving ? Math.sin(stridePhase * Math.PI) : 0;

  const squashAmp = isMoving
    ? (isHopper ? (isTurbo ? 0.044 : 0.034) : (isTurbo ? 0.034 : 0.024))
    : isRunning
      ? 0.018 + workEnergy * 0.014
      : isWaiting
        ? 0.022
        : isSleeping
          ? 0.016
          : isStandby
            ? 0.012
            : 0.008;

  const scaleY = isMoving
    ? 1 + (strideArc - 0.35) * squashAmp * 1.4
    : 1 + breathWave * squashAmp;
  const scaleX = isMoving
    ? 1 - (strideArc - 0.35) * squashAmp * 0.95
    : 1 - breathWave * (squashAmp * 0.65);

  const rotateAmp = isMoving
    ? (isHopper ? (isTurbo ? 4.0 : 3.1) : (isTurbo ? 3.2 : 2.3))
    : isRunning
      ? 1.7
      : isWaiting
        ? 2.6
        : normalized === "failed"
          ? 0.7
          : isSleeping
            ? 0.42
            : isStandby
              ? 1.05
              : 0.72;
  const rotateDeg = isMoving
    ? Math.sin(stridePhase * Math.PI * 2) * rotateAmp * (currentFrame.moveDir > 0 ? 1 : -1)
    : swayWave * rotateAmp;

  // Waiting gets an unmistakable double-hop attention knock every 2.2 seconds
  const waitPhase = (safeElapsed % 2200) / 2200;
  const waitHop = isWaiting && waitPhase < 0.28
    ? -Math.abs(Math.sin((waitPhase / 0.28) * Math.PI * 2)) * (isHopper ? 7.8 : 6.2)
    : 0;

  const strideHeight = isHopper
    ? (isTurbo ? 7.2 : 5.4)
    : (isTurbo ? 4.8 : 3.3);
  const translateY = isWaiting
    ? waitHop + (1 - breathWave) * -0.75
    : isMoving
      ? -strideArc * strideHeight
      : isSleeping
        ? (1 - breathWave) * -0.38
        : (1 - breathWave) * (isRunning ? -1.45 : isStandby ? -0.85 : -0.55);

  const shadowScale = Math.max(0.7, Math.min(1.08, 1 - Math.max(0, -translateY) * 0.018 - breathWave * 0.02));

  // Subtle trailing afterimage when sprinting in TURBO mode
  const ghostOffsetX = isTurbo && isMoving ? (currentFrame.moveDir > 0 ? -11 : 11) : 0;
  const ghostAlpha = isTurbo && isMoving ? 0.25 : 0;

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

/**
 * Pure per-cell baseline & torso-volume stabilizer for custom v1/v2 spritesheets (e.g. Rabbit, Fox).
 * Takes measured per-cell metrics `{ bottomY, centerX, coreWidth, valid }` relative to cell dimensions
 * and returns gently clamped `{ dxPct, dyPct, scale }` offsets anchored on Row 0 Col 0 so cross-row
 * proportion & foot-height drift never creates subtle "breathing shrink/expand" jitter.
 */
export function computeSpriteCellStabilization(cells, { cols = 8, cellWidth = 24, cellHeight = 26 } = {}) {
  if (!Array.isArray(cells) || cells.length === 0) return [];
  const ref = cells[0];
  if (!ref || !ref.valid || ref.coreWidth <= 0) {
    return cells.map(() => ({ dxPct: 0, dyPct: 0, scale: 1 }));
  }
  const safeW = Math.max(1, Number(cellWidth) || 24);
  const safeH = Math.max(1, Number(cellHeight) || 26);

  return cells.map((cell, idx) => {
    if (!cell || !cell.valid || cell.coreWidth <= 0) {
      return { dxPct: 0, dyPct: 0, scale: 1 };
    }
    const row = Math.floor(idx / cols);
    // Preserve intentional airborne arc on Row 4 (jumping) and intentional slump on Row 5 (failed)
    const lockFootY = row !== 4 && row !== 5;
    const rawDyPct = lockFootY ? ((ref.bottomY - cell.bottomY) / safeH) * 100 : 0;
    const rawDxPct = ((ref.centerX - cell.centerX) / safeW) * 100;
    const widthRatio = ref.coreWidth / cell.coreWidth;
    const rawScale = (row !== 5 && widthRatio >= 0.84 && widthRatio <= 1.2)
      ? 1 + (widthRatio - 1) * 0.72
      : 1;

    return {
      dxPct: Math.max(-3.5, Math.min(3.5, rawDxPct)),
      dyPct: Math.max(-4.5, Math.min(4.5, rawDyPct)),
      scale: Math.max(0.94, Math.min(1.06, rawScale)),
    };
  });
}
