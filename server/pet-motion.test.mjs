import test from "node:test";
import assert from "node:assert/strict";
import {
  buildNaturalPetTimeline,
  computeSafePatrolRadius,
  effectiveHostSessions,
  effectiveHostTps,
  inferPetArchetype,
  resolveEffectivePetAct,
  sampleNaturalPetMotion,
} from "../src/pet-motion.mjs";

test("v2 timeline chooses smooth continuous rows and avoids jerky rows", () => {
  const idle = buildNaturalPetTimeline("idle", 2, false);
  const idleRows = new Set(idle.frames.map((f) => f.rowIndex));
  assert.ok(idleRows.has(9));
  assert.ok(idleRows.has(0));
  assert.ok(idleRows.has(8));
  assert.ok(idle.durationMs >= 7_000, "idle cycle stays calm and unhurried");

  const running = buildNaturalPetTimeline("running", 2, false);
  const runningRows = new Set(running.frames.map((f) => f.rowIndex));
  assert.ok(runningRows.has(10));
  assert.ok(runningRows.has(1));
  assert.ok(runningRows.has(3));
  assert.ok(!runningRows.has(7));
  assert.ok(!runningRows.has(2));
  assert.ok(running.frames.some((f) => f.moveDir === 1 && !f.flipX));
  assert.ok(running.frames.some((f) => f.moveDir === -1 && f.flipX));

  const waiting = buildNaturalPetTimeline("waiting", 2, false);
  assert.ok(!waiting.frames.some((f) => f.rowIndex === 6));
});

test("v1 timeline upgrades 9-row pets such as Rabbit to full multi-station choreography without double-blinks or edge artifacts", () => {
  const v1Idle = buildNaturalPetTimeline("idle", 1, false);
  assert.ok(v1Idle.frames.length > 8);
  assert.equal(v1Idle.frames[0].rowIndex, 0);
  assert.ok(v1Idle.durationMs >= 8_000, "v1 idle avoids rapid twitching");
  const blinkFrames = v1Idle.frames.filter((f) => f.rowIndex === 0 && f.columnIndex === 3);
  assert.equal(blinkFrames.length, 1, "v1 idle performs a single crisp blink rather than slow double-blinking");

  const v1Run = buildNaturalPetTimeline("running", 1, false);
  assert.equal(Math.max(...v1Run.patrolPositions), 1);
  assert.equal(Math.min(...v1Run.patrolPositions), -1);
  assert.ok(!v1Run.frames.some((f) => f.rowIndex === 2), "v1 patrol skips Row 2 slicing artifacts");
  assert.ok(!v1Run.frames.some((f) => f.rowIndex === 7 && f.columnIndex === 4), "v1 patrol skips Col 4 prop pop-in");

  const v1Review = buildNaturalPetTimeline("review", 1, false);
  assert.ok(v1Review.durationMs >= 3_200, "v1 review inspects deliberately instead of frantic 1s head-nodding");

  const v1Standby = buildNaturalPetTimeline("standby", 1, false);
  assert.ok(v1Standby.frames.some((f) => f.rowIndex === 3), "standby includes attentive ready acknowledgment");

  const reduced = buildNaturalPetTimeline("running", 2, true);
  assert.equal(reduced.staticMode, true);
  assert.equal(reduced.frames.length, 1);
  assert.equal(reduced.frames[0].rowIndex, 10);
});

test("species-aware hopper physics enriches rabbit companions with springier stride and jump arcs", () => {
  assert.equal(inferPetArchetype({ id: "rabbit", displayName: "兔子" }), "hopper");
  assert.equal(inferPetArchetype({ id: "bunny-v1", displayName: "Moon Bunny" }), "hopper");
  assert.equal(inferPetArchetype({ id: "ledger-owl", displayName: "Ledger Owl" }), "avian");

  const v1Run = buildNaturalPetTimeline("running", 1, false);
  const walkOffset = v1Run.offsetsMs.find((_, i) => v1Run.frames[i].moveDir === 1);
  const sampleTime = walkOffset + 45;
  const owlStride = sampleNaturalPetMotion(v1Run, sampleTime, {
    state: "running",
    tps: 240,
    pet: { id: "ledger-owl", displayName: "Ledger Owl" },
    allowPatrol: true,
  });
  const rabbitStride = sampleNaturalPetMotion(v1Run, sampleTime, {
    state: "running",
    tps: 240,
    pet: { id: "rabbit", displayName: "兔子" },
    allowPatrol: true,
  });
  assert.ok(Math.abs(rabbitStride.translateY) > Math.abs(owlStride.translateY));

  const jumpTimeline = buildNaturalPetTimeline("jumping", 1, false);
  const apexOffset = jumpTimeline.offsetsMs.find((_, i) => jumpTimeline.frames[i].rowIndex === 4 && jumpTimeline.frames[i].columnIndex === 2);
  const rabbitApex = sampleNaturalPetMotion(jumpTimeline, apexOffset + 60, {
    state: "jumping",
    pet: { id: "rabbit", displayName: "兔子" },
  });
  assert.ok(rabbitApex.translateY < -14, "rabbit binky apex lifts higher cleanly");
});

test("patrol loop eases smoothly between stations, holds destination without snap-back, and closes at origin", () => {
  const running = buildNaturalPetTimeline("running", 2, false);
  const maxPos = Math.max(...running.patrolPositions);
  const minPos = Math.min(...running.patrolPositions);
  assert.equal(maxPos, 1);
  assert.equal(minPos, -1);

  const rightStationIndices = running.frames
    .map((f, idx) => ({ f, pos: running.patrolPositions[idx] }))
    .filter((entry) => entry.f.moveDir === 0 && entry.pos === 1);
  assert.ok(rightStationIndices.length >= 10);

  const endSample = sampleNaturalPetMotion(running, running.durationMs - 1, {
    state: "running",
    tps: 1000,
    allowPatrol: true,
    maxPatrolPx: 48,
  });
  assert.ok(Math.abs(endSample.translateX) < 6, "patrol closes cleanly near origin");
});

test("samples deterministic natural breathing, crossfade, wide patrol, turbo ghost, and ground shadow", () => {
  const running = buildNaturalPetTimeline("running", 2, false);
  const early = sampleNaturalPetMotion(running, 12, { state: "running", tps: 12000, allowPatrol: true });
  const walkOffset = running.offsetsMs.find((_, i) => running.frames[i].moveDir === 1);
  const midWalk = sampleNaturalPetMotion(running, walkOffset + 400, {
    state: "running",
    tps: 12000,
    allowPatrol: true,
  });

  assert.ok(early.crossfadeAlpha >= 0 && early.crossfadeAlpha <= 1);
  assert.ok(midWalk.translateX > 0 && midWalk.translateX <= 14);
  assert.ok(midWalk.shadowScale >= 0.7 && midWalk.shadowScale <= 1.08);
  assert.notEqual(midWalk.scaleY, 1);

  const kioskRadius = computeSafePatrolRadius(396, 214);
  assert.ok(kioskRadius >= 34 && kioskRadius <= 68);
  assert.equal(computeSafePatrolRadius(720, 290), 68);

  const turbo = buildNaturalPetTimeline("turbo", 2, false);
  const turboWalkOffset = turbo.offsetsMs.find((_, i) => turbo.frames[i].moveDir === 1);
  const turboSample = sampleNaturalPetMotion(turbo, turboWalkOffset + 200, {
    state: "turbo",
    tps: 9000,
    allowPatrol: true,
    maxPatrolPx: kioskRadius,
  });
  assert.ok(turboSample.ghostAlpha > 0);
  assert.notEqual(turboSample.ghostOffsetX, 0);

  const reducedSample = sampleNaturalPetMotion(running, 500, { reduceMotion: true });
  assert.equal(reducedSample.translateX, 0);
  assert.equal(reducedSample.rotateDeg, 0);
  assert.equal(reducedSample.crossfadeAlpha, 1);
});

test("resolveEffectivePetAct enforces waiting priority, standby distinction, Schmitt hysteresis, done celebration, and sleep", () => {
  const baseNow = 1_000_000;
  const hostBusy = {
    status: "live",
    oneMinute: { tps: 0 },
    activeSessions: 1,
    pet: { state: "idle" },
    harnesses: {
      antigravity: { tps: 5400, activeSessions: 2 },
      cromma_bees: { tps: 0, activeSessions: 2 },
    },
  };
  assert.equal(effectiveHostTps(hostBusy), 5400);
  assert.equal(effectiveHostSessions(hostBusy), 4);

  const step1 = resolveEffectivePetAct(hostBusy, null, { nowMs: baseNow, localHour: 14 });
  assert.equal(step1.act, "turbo");

  const step2 = resolveEffectivePetAct(
    { ...hostBusy, harnesses: { antigravity: { tps: 3600, activeSessions: 2 } } },
    step1.tracker,
    { nowMs: baseNow + 2000, localHour: 14 },
  );
  assert.equal(step2.act, "turbo");

  const waitingUnderLoad = resolveEffectivePetAct(
    { ...hostBusy, pet: { state: "waiting" } },
    step2.tracker,
    { nowMs: baseNow + 3000, localHour: 14 },
  );
  assert.equal(waitingUnderLoad.act, "waiting");
  assert.equal(waitingUnderLoad.label, "NEEDS INPUT");

  const finished = resolveEffectivePetAct(
    { status: "live", oneMinute: { tps: 0 }, activeSessions: 0, pet: { state: "idle" }, harnesses: {} },
    step2.tracker,
    { nowMs: baseNow + 4000, localHour: 14 },
  );
  assert.equal(finished.act, "done");
  assert.equal(finished.justCompleted, true);

  const standbyWithSession = resolveEffectivePetAct(
    { status: "live", oneMinute: { tps: 0 }, activeSessions: 1, pet: { state: "idle" }, harnesses: {} },
    finished.tracker,
    { nowMs: baseNow + 7000, localHour: 14 },
  );
  assert.equal(standbyWithSession.act, "chill");
  assert.equal(standbyWithSession.timelineState, "standby");
  assert.equal(standbyWithSession.label, "STANDBY");

  const afterCelebration = resolveEffectivePetAct(
    { status: "live", oneMinute: { tps: 0 }, activeSessions: 0, pet: { state: "idle" }, harnesses: {} },
    finished.tracker,
    { nowMs: baseNow + 7000, localHour: 14 },
  );
  assert.equal(afterCelebration.act, "chill");
  assert.equal(afterCelebration.timelineState, "idle");

  const deepSleep = resolveEffectivePetAct(
    { status: "live", oneMinute: { tps: 0 }, activeSessions: 0, pet: { state: "idle" }, harnesses: {} },
    afterCelebration.tracker,
    { nowMs: baseNow + 190_000, localHour: 14 },
  );
  assert.equal(deepSleep.act, "sleep");
});
