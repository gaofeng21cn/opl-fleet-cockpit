import assert from "node:assert/strict";
import test from "node:assert/strict";
import { test as nodeTest } from "node:test";
import {
  buildTickerEntry,
  burnInShiftOffset,
  decideDirectorView,
  findAttentionMachine,
  normalizeRequestedView,
  recommendedKioskBrightness,
  VIEW_LABELS,
  VIEWS,
} from "../src/desk-director.mjs";
import { nextThemeId, normalizeThemeId, themeCanvasPalette } from "../src/themes.mjs";

void test;

nodeTest("normalizes legacy and current display views safely", () => {
  assert.equal(normalizeRequestedView("overview"), "pulse");
  assert.equal(normalizeRequestedView("network"), "pulse");
  assert.equal(normalizeRequestedView("load"), "vibe");
  assert.equal(normalizeRequestedView("chrono"), "chrono");
  assert.equal(normalizeRequestedView("matrix"), "matrix");
  assert.equal(normalizeRequestedView("wall"), "matrix");
  assert.equal(normalizeRequestedView("unknown"), "vibe");
  assert.deepEqual(VIEWS, ["vibe", "pet", "matrix", "pulse", "machines", "chrono"]);
  assert.equal(VIEW_LABELS.matrix, "Matrix");
});

nodeTest("auto-director switches between standby chrono, waiting preemption, and showcase cycle", () => {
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

  // Immediate preemption when an agent needs approval
  assert.equal(
    decideDirectorView({
      currentView: "chrono",
      enabled: true,
      hasWork: false,
      hasWaiting: true,
      nowMs: now,
      lastManualNavMs: now - 10_000,
    }),
    "pet",
  );
  assert.equal(
    decideDirectorView({
      currentView: "vibe",
      enabled: true,
      hasWork: true,
      hasWaiting: true,
      nowMs: now,
      lastManualNavMs: now - 100_000,
    }),
    "pet",
  );

  // Active showcase rotation (Vibe 75s -> Pet 25s -> Pulse 20s)
  assert.equal(
    decideDirectorView({
      currentView: "vibe",
      enabled: true,
      hasWork: true,
      showcaseCycle: true,
      wanBusy: true,
      workSinceMs: now - 205_000,
      nowMs: now,
      lastManualNavMs: 0,
    }),
    "pet",
  );
  assert.equal(
    decideDirectorView({
      currentView: "pet",
      enabled: true,
      hasWork: true,
      showcaseCycle: true,
      wanBusy: true,
      workSinceMs: now - 230_000,
      nowMs: now,
      lastManualNavMs: 0,
    }),
    "pulse",
  );

  // Live CLI preempts to Matrix (unless disabled or waiting for user approval) and Matrix idles to Chrono
  assert.equal(
    decideDirectorView({
      currentView: "vibe",
      enabled: true,
      hasWork: true,
      hasLiveCli: true,
      liveCliEnabled: true,
      nowMs: now,
      lastManualNavMs: now - 100_000,
    }),
    "matrix",
  );
  assert.equal(
    decideDirectorView({
      currentView: "vibe",
      enabled: true,
      hasWork: true,
      hasLiveCli: true,
      liveCliEnabled: false,
      nowMs: now,
      lastManualNavMs: now - 100_000,
    }),
    "vibe",
  );
  assert.equal(
    decideDirectorView({
      currentView: "matrix",
      enabled: true,
      hasWork: true,
      hasLiveCli: true,
      hasWaiting: true,
      nowMs: now,
      lastManualNavMs: now - 100_000,
    }),
    "pet",
  );
  assert.equal(
    decideDirectorView({
      currentView: "matrix",
      enabled: true,
      hasWork: false,
      hasLiveCli: false,
      idleSinceMs: now - 181_000,
      nowMs: now,
      lastManualNavMs: now - 100_000,
    }),
    "chrono",
  );
});

nodeTest("finds attention machine and boosts circadian kiosk brightness on waiting", () => {
  const found = findAttentionMachine([
    { machineId: "a", machineName: "Alpha", status: "live", pet: { state: "running" } },
    { machineId: "b", machineName: "Studio", status: "live", pet: { state: "waiting" } },
  ]);
  assert.equal(found?.kind, "waiting");
  assert.equal(found?.machine.machineId, "b");

  assert.equal(recommendedKioskBrightness({ hour: 2, hasWork: false }), 0.12);
  assert.equal(recommendedKioskBrightness({ hour: 2, hasWork: true }), 0.28);
  assert.equal(recommendedKioskBrightness({ hour: 2, hasWork: false, hasWaiting: true }), 0.42);
  assert.equal(recommendedKioskBrightness({ hour: 14, hasWork: true }), 0.68);
  const shift = burnInShiftOffset(150_000);
  assert.ok(Math.abs(shift.x) <= 3 && Math.abs(shift.y) <= 2);
});

nodeTest("builds compact ticker dispatch lines with ×N sessions and WAIT callout", () => {
  const entry = buildTickerEntry(null, {
    generatedAt: "2026-07-25T12:00:00.000Z",
    fleet: { oneMinuteTps: 1280, cachePercent: 86, oneMinuteRequests: 14, activeSessions: 3 },
    network: { latencyMs: 6.4 },
    machines: [{ machineId: "mac", machineName: "Primary Laptop", status: "live", oneMinute: { tps: 1280 } }],
  }, { timeZone: "UTC" });
  assert.ok(entry);
  assert.match(entry.text, /12:00:00 \[FLEET\] 1,280 t\/s/);
  assert.match(entry.text, /top Primary Laptop 1,280/);
  assert.match(entry.text, /×3/);

  const waitEntry = buildTickerEntry(entry, {
    generatedAt: "2026-07-25T12:00:05.000Z",
    fleet: { oneMinuteTps: 0, cachePercent: 80, oneMinuteRequests: 0, activeSessions: 1 },
    machines: [{ machineId: "mac", machineName: "Primary Laptop", status: "live", pet: { state: "waiting" }, oneMinute: { tps: 0 } }],
  }, { timeZone: "UTC" });
  assert.equal(waitEntry.tone, "warn");
  assert.match(waitEntry.text, /WAIT Primary Lap…/);
});

nodeTest("cycles and normalizes themes safely", () => {
  assert.equal(normalizeThemeId("invalid"), "obsidian");
  assert.equal(nextThemeId("obsidian"), "phosphor");
  assert.equal(nextThemeId("nothing"), "obsidian");
  assert.ok(themeCanvasPalette("amber").primary);
});
