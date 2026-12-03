import test from "node:test";
import assert from "node:assert/strict";
import {
  buildNaturalPetTimeline,
  computeSafePatrolRadius,
  effectiveHostSessions,
  effectiveHostTps,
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

test("patrol loop holds destination station without snap-back and returns seamlessly to origin", () => {
  const running = buildNaturalPetTimeline("running", 2, false);
  const maxPos = Math.max(...running.patrolPositions);
  const minPos = Math.min(...running.patrolPositions);
  assert.equal(maxPos, 1);
  assert.equal(minPos, -1);

  // Stationary inspection frames at +1.0 must hold +1.0 instead of decaying by 0.35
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

test("v1 timeline uses smooth ping-pong idle and reduced motion stays static", () => {
  const v1Idle = buildNaturalPetTimeline("idle", 1, false);
  assert.ok(v1Idle.frames.length > 8);
  assert.equal(v1Idle.frames[0].rowIndex, 0);

  const reduced = buildNaturalPetTimeline("running", 2, true);
  assert.equal(reduced.staticMode, true);
  assert.equal(reduced.frames.length, 1);
  assert.equal(reduced.frames[0].rowIndex, 10);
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
  assert.ok(midWalk.shadowScale >= 0.72 && midWalk.shadowScale <= 1.08);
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

test("resolveEffectivePetAct enforces waiting priority, multi-harness Schmitt hysteresis, done celebration, and sleep", () => {
  const baseNow = 1_000_000;
  // Multi-harness TPS drives turbo even when pet.state is idle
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

  // Hysteresis holds turbo at 3600 TPS (>= 3200 exit threshold)
  const step2 = resolveEffectivePetAct(
    { ...hostBusy, harnesses: { antigravity: { tps: 3600, activeSessions: 2 } } },
    step1.tracker,
    { nowMs: baseNow + 2000, localHour: 14 },
  );
  assert.equal(step2.act, "turbo");

  // Waiting state is NEVER masked by high background harness TPS
  const waitingUnderLoad = resolveEffectivePetAct(
    { ...hostBusy, pet: { state: "waiting" } },
    step2.tracker,
    { nowMs: baseNow + 3000, localHour: 14 },
  );
  assert.equal(waitingUnderLoad.act, "waiting");
  assert.equal(waitingUnderLoad.label, "NEEDS INPUT");

  // Finishing active work triggers 2.6s done celebration, then chill, then sleep after 180s
  const finished = resolveEffectivePetAct(
    { status: "live", oneMinute: { tps: 0 }, activeSessions: 0, pet: { state: "idle" }, harnesses: {} },
    step2.tracker,
    { nowMs: baseNow + 4000, localHour: 14 },
  );
  assert.equal(finished.act, "done");
  assert.equal(finished.justCompleted, true);

  const afterCelebration = resolveEffectivePetAct(
    { status: "live", oneMinute: { tps: 0 }, activeSessions: 0, pet: { state: "idle" }, harnesses: {} },
    finished.tracker,
    { nowMs: baseNow + 7000, localHour: 14 },
  );
  assert.equal(afterCelebration.act, "chill");

  const deepSleep = resolveEffectivePetAct(
    { status: "live", oneMinute: { tps: 0 }, activeSessions: 0, pet: { state: "idle" }, harnesses: {} },
    afterCelebration.tracker,
    { nowMs: baseNow + 190_000, localHour: 14 },
  );
  assert.equal(deepSleep.act, "sleep");
});
