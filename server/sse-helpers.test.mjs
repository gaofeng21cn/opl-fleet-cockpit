import assert from "node:assert/strict";
import test from "node:test";
import {
  computeSourcePollDelayMs,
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

test("computeSourcePollDelayMs slows down when zero SSE clients are connected", () => {
  assert.equal(computeSourcePollDelayMs({ baseIntervalMs: 500, clientCount: 1 }), 500);
  assert.equal(computeSourcePollDelayMs({ baseIntervalMs: 500, clientCount: 0 }), 5000);
  assert.equal(computeSourcePollDelayMs({ baseIntervalMs: 500, clientCount: 0, consecutiveErrors: 2 }), 2000);
});
