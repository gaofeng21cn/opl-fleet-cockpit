import assert from "node:assert/strict";
import test from "node:test";
import {
  computeSourcePollDelayMs,
  createSourcePollScheduler,
  shouldSendSseHeartbeat,
  SSE_HIGH_WATER_BYTES,
  SSE_MAX_BACKPRESSURE_BYTES,
  writeSseClients,
} from "./sse-helpers.mjs";

test("writeSseClients skips high-water clients and disconnects stalled clients", () => {
  const healthy = { writableEnded: false, destroyed: false, writableLength: 0, frames: [], destroyedCalled: false, write(v) { this.frames.push(v); }, destroy() { this.destroyedCalled = true; } };
  const congested = { writableEnded: false, destroyed: false, writableLength: SSE_HIGH_WATER_BYTES + 1, frames: [], destroyedCalled: false, write(v) { this.frames.push(v); }, destroy() { this.destroyedCalled = true; } };
  const stalled = { writableEnded: false, destroyed: false, writableLength: SSE_MAX_BACKPRESSURE_BYTES + 1, frames: [], destroyedCalled: false, write(v) { this.frames.push(v); }, destroy() { this.destroyedCalled = true; } };

  const clients = new Set([healthy, congested, stalled]);
  const wrote = writeSseClients(clients, "event: status\ndata: {}\n\n");

  assert.equal(wrote, 1);
  assert.equal(healthy.frames.length, 1);
  assert.equal(congested.frames.length, 0);
  assert.equal(clients.has(congested), true);
  assert.equal(clients.has(stalled), false);
  assert.equal(stalled.destroyedCalled, true);
});

test("shouldSendSseHeartbeat suppresses redundant pings right after a broadcast", () => {
  assert.equal(shouldSendSseHeartbeat(20_000, 15_000, 15_000), false);
  assert.equal(shouldSendSseHeartbeat(30_000, 15_000, 15_000), true);
});

test("computeSourcePollDelayMs slows down on idle and applies bounded jitter on consecutive errors", () => {
  assert.equal(computeSourcePollDelayMs({ baseIntervalMs: 500, clientCount: 1 }), 500);
  assert.equal(computeSourcePollDelayMs({ baseIntervalMs: 500, clientCount: 0 }), 5000);
  assert.equal(
    computeSourcePollDelayMs({ baseIntervalMs: 500, clientCount: 0, consecutiveErrors: 2, random: () => 1 }),
    2000,
  );
  assert.equal(
    computeSourcePollDelayMs({ baseIntervalMs: 500, clientCount: 0, consecutiveErrors: 2, random: () => 0 }),
    1500,
  );
  for (let i = 0; i < 20; i += 1) {
    const jittered = computeSourcePollDelayMs({ baseIntervalMs: 500, clientCount: 1, consecutiveErrors: 3 });
    assert.ok(jittered >= 3000 && jittered <= 4000, `expected [3000, 4000], got ${jittered}`);
  }
});

test("createSourcePollScheduler survives multi-tick upstream failures, recovers on success, and guards against delay errors", async () => {
  const scheduled = [];
  let consecutiveSourceErrors = 0;
  let shouldFail = true;
  let clientCount = 1;
  const loggedErrors = [];

  const scheduler = createSourcePollScheduler({
    baseIntervalMs: 500,
    getClientCount: () => clientCount,
    getConsecutiveErrors: () => consecutiveSourceErrors,
    random: () => 0.5,
    poll: async () => {
      if (shouldFail) {
        consecutiveSourceErrors += 1;
        return;
      }
      consecutiveSourceErrors = 0;
    },
    onError: (err) => loggedErrors.push(err),
    setTimer: (fn, delayMs) => {
      const handle = { fn, delayMs, cleared: false };
      scheduled.push(handle);
      return handle;
    },
    clearTimer: (handle) => {
      handle.cleared = true;
    },
  });

  scheduler.run();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(consecutiveSourceErrors, 1);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delayMs, 875);

  scheduled[0].fn();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(consecutiveSourceErrors, 2);
  assert.equal(scheduled.length, 2);
  assert.equal(scheduled[1].delayMs, 1750);

  shouldFail = false;
  scheduled[1].fn();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(consecutiveSourceErrors, 0);
  assert.equal(scheduled.length, 3);
  assert.equal(scheduled[2].delayMs, 500);
  assert.equal(loggedErrors.length, 0);

  // Verify fallback timer keeps polling alive even if getConsecutiveErrors throws
  const brokenScheduled = [];
  const resilientScheduler = createSourcePollScheduler({
    baseIntervalMs: 500,
    getClientCount: () => clientCount,
    getConsecutiveErrors: () => {
      throw new ReferenceError("consecutiveErrors is not defined");
    },
    fallbackDelayMs: 5000,
    poll: async () => {},
    onError: (err) => loggedErrors.push(err),
    setTimer: (fn, delayMs) => {
      const handle = { fn, delayMs };
      brokenScheduled.push(handle);
      return handle;
    },
  });
  resilientScheduler.run();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(brokenScheduled.length, 1);
  assert.equal(brokenScheduled[0].delayMs, 5000);
  assert.equal(loggedErrors.length, 1);
});
