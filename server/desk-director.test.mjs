import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTickerEntry,
  burnInShiftOffset,
  decideDirectorView,
  normalizeRequestedView,
  recommendedKioskBrightness,
} from "../src/desk-director.mjs";
import { nextThemeId, normalizeThemeId, themeCanvasPalette } from "../src/themes.mjs";

test("normalizes legacy and current display views safely", () => {
  assert.equal(normalizeRequestedView("overview"), "pulse");
  assert.equal(normalizeRequestedView("network"), "pulse");
  assert.equal(normalizeRequestedView("load"), "vibe");
  assert.equal(normalizeRequestedView("chrono"), "chrono");
  assert.equal(normalizeRequestedView("unknown"), "vibe");
});

test("auto-director switches between standby chrono and active vibe after idle threshold and cooldown", () => {
  const now = 1_000_000;
  assert.equal(
    decideDirectorView({
      currentView: "vibe",
      enabled: true,
      hasWork: false,
      idleSinceMs: now - 181_000,
      nowMs: now,
      lastManualNavMs: now - 100_000,
    }),
    "chrono",
  );
  // Respects manual navigation cooldown
  assert.equal(
    decideDirectorView({
      currentView: "vibe",
      enabled: true,
      hasWork: false,
      idleSinceMs: now - 181_000,
      nowMs: now,
      lastManualNavMs: now - 20_000,
    }),
    "vibe",
  );
  // Wakes from chrono when work starts
  assert.equal(
    decideDirectorView({
      currentView: "chrono",
      enabled: true,
      hasWork: true,
      nowMs: now,
      lastManualNavMs: 0,
    }),
    "vibe",
  );
});

test("computes circadian kiosk brightness and bounded burn-in shift", () => {
  assert.equal(recommendedKioskBrightness({ hour: 2, hasWork: false }), 0.12);
  assert.equal(recommendedKioskBrightness({ hour: 2, hasWork: true }), 0.28);
  assert.equal(recommendedKioskBrightness({ hour: 14, hasWork: true }), 0.68);
  const shift = burnInShiftOffset(150_000);
  assert.ok(Math.abs(shift.x) <= 3 && Math.abs(shift.y) <= 2);
});

test("builds compact ticker dispatch lines when metrics change", () => {
  const entry = buildTickerEntry(null, {
    generatedAt: "2026-07-25T12:00:00.000Z",
    fleet: { oneMinuteTps: 1280, cachePercent: 86, oneMinuteRequests: 14, activeSessions: 3 },
    network: { latencyMs: 6.4 },
    machines: [{ machineId: "mac", machineName: "Primary Laptop", status: "live", oneMinute: { tps: 1280 } }],
  }, { timeZone: "UTC" });
  assert.ok(entry);
  assert.match(entry.text, /12:00:00 \[FLEET\] 1,280 t\/s/);
  assert.match(entry.text, /top Primary Laptop 1,280/);
});

test("cycles and normalizes themes safely", () => {
  assert.equal(normalizeThemeId("invalid"), "obsidian");
  assert.equal(nextThemeId("obsidian"), "phosphor");
  assert.equal(nextThemeId("nothing"), "obsidian");
  assert.ok(themeCanvasPalette("amber").primary);
});
