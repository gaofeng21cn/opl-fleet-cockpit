import test from "node:test";
import assert from "node:assert/strict";
import {
  DOT_FONT_5X7,
  buildHourlyStripBuckets,
  resolvePetStatusBubble,
} from "../src/chrono-dot-matrix.mjs";

test("DOT_FONT_5X7 defines complete 7-row bitmaps for digits and colon", () => {
  for (const ch of "0123456789") {
    assert.equal(DOT_FONT_5X7[ch].length, 7);
    assert.ok(DOT_FONT_5X7[ch].every((row) => /^[01]{5}$/.test(row)), `digit ${ch} row shape`);
  }
  assert.equal(DOT_FONT_5X7[":"].length, 7);
  assert.ok(DOT_FONT_5X7[":"].every((row) => /^[01]$/.test(row)));
});

test("buildHourlyStripBuckets normalizes 24 hours and highlights peak and current hour", () => {
  const input = Array.from({ length: 24 }, (_, hour) => (hour === 14 ? 1000 : hour === 9 ? 250 : 0));
  const buckets = buildHourlyStripBuckets(input, 9);
  assert.equal(buckets.length, 24);
  assert.equal(buckets[14].isPeak, true);
  assert.equal(buckets[14].level, 1);
  assert.equal(buckets[9].isCurrent, true);
  assert.equal(buckets[9].level, 0.25);
  assert.equal(buckets[0].level, 0);

  const empty = buildHourlyStripBuckets(null, 5);
  assert.equal(empty.length, 24);
  assert.equal(empty[5].isCurrent, true);
  assert.ok(empty.every((b) => b.level === 0 && !b.isPeak));
});

test("resolvePetStatusBubble prioritizes failure, thermal pressure, deep thinking, and night watch", () => {
  assert.equal(resolvePetStatusBubble({ petState: "failed", tps: 5000, cpu: 95 }).tone, "danger");
  assert.equal(resolvePetStatusBubble({ petState: "running", cpu: 91 }).label, "HOT 91%");
  assert.equal(resolvePetStatusBubble({ petState: "running", tps: 2400, cpu: 52 }).label, "OVERDRIVE");
  assert.equal(resolvePetStatusBubble({ petState: "running", tps: 800, reasonPercent: 30, cpu: 50 }).label, "THINK 30%");
  assert.equal(resolvePetStatusBubble({ petState: "running", tps: 800, cachePercent: 85, reasonPercent: 10 }).label, "CACHE 85%");
  assert.equal(resolvePetStatusBubble({ petState: "idle", tps: 0, localHour: 23 }).icon, "moon");
});
