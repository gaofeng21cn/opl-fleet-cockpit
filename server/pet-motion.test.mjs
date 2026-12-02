import test from "node:test";
import assert from "node:assert/strict";
import { buildNaturalPetTimeline, sampleNaturalPetMotion } from "../src/pet-motion.mjs";

test("v2 timeline chooses smooth continuous rows and avoids jerky rows", () => {
  const idle = buildNaturalPetTimeline("idle", 2, false);
  const idleRows = new Set(idle.frames.map((f) => f.rowIndex));
  assert.ok(idleRows.has(9));
  assert.ok(idleRows.has(0));
  assert.ok(idleRows.has(8));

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

test("v1 timeline uses smooth ping-pong idle and reduced motion stays static", () => {
  const v1Idle = buildNaturalPetTimeline("idle", 1, false);
  assert.ok(v1Idle.frames.length > 8);
  assert.equal(v1Idle.frames[0].rowIndex, 0);

  const reduced = buildNaturalPetTimeline("running", 2, true);
  assert.equal(reduced.staticMode, true);
  assert.equal(reduced.frames.length, 1);
  assert.equal(reduced.frames[0].rowIndex, 10);
});

test("samples deterministic natural breathing, crossfade, patrol, and ground shadow", () => {
  const running = buildNaturalPetTimeline("running", 2, false);
  const early = sampleNaturalPetMotion(running, 12, { state: "running", tps: 12000, allowPatrol: true });
  const midWalk = sampleNaturalPetMotion(running, running.offsetsMs.find((_, i) => running.frames[i].moveDir === 1) + 400, {
    state: "running",
    tps: 12000,
    allowPatrol: true,
  });

  assert.ok(early.crossfadeAlpha >= 0 && early.crossfadeAlpha <= 1);
  assert.ok(midWalk.translateX > 0 && midWalk.translateX <= 14);
  assert.ok(midWalk.shadowScale >= 0.76 && midWalk.shadowScale <= 1.06);
  assert.notEqual(midWalk.scaleY, 1);

  const reducedSample = sampleNaturalPetMotion(running, 500, { reduceMotion: true });
  assert.equal(reducedSample.translateX, 0);
  assert.equal(reducedSample.rotateDeg, 0);
  assert.equal(reducedSample.crossfadeAlpha, 1);
});
