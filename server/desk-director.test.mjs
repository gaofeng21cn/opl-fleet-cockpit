import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";
import {
  buildTickerEntry,
  burnInShiftOffset,
  countActiveLiveCliPanes,
  decideDirectorView,
  findAttentionMachine,
  normalizeRequestedView,
  recommendedKioskBrightness,
  resolveDefaultAutoStandby,
  resolveInitialView,
  shouldAllowSwipeNavigation,
  VIEW_LABELS,
  VIEWS,
} from "../src/desk-director.mjs";
import { nextThemeId, normalizeThemeId, themeCanvasPalette } from "../src/themes.mjs";

nodeTest("normalizes legacy and current display views and resolves persisted user selection", () => {
  assert.equal(normalizeRequestedView("overview"), "pulse");
  assert.equal(normalizeRequestedView("network"), "pulse");
  assert.equal(normalizeRequestedView("load"), "vibe");
  assert.equal(normalizeRequestedView("chrono"), "chrono");
  assert.equal(normalizeRequestedView("matrix"), "matrix");
  assert.equal(normalizeRequestedView("wall"), "matrix");
  assert.equal(normalizeRequestedView("unknown"), "vibe");
  assert.deepEqual(VIEWS, ["vibe", "pet", "matrix", "pulse", "machines", "chrono"]);
  assert.equal(VIEW_LABELS.matrix, "Matrix");

  // Explicit query parameter > URL pathname > persisted user-pinned view > fallback
  assert.equal(
    resolveInitialView({ requestedView: "pet", pathname: "/display/pulse", savedView: "machines" }),
    "pet",
  );
  assert.equal(
    resolveInitialView({ requestedView: null, pathname: "/display/pulse", savedView: "machines" }),
    "pulse",
  );
  assert.equal(
    resolveInitialView({ requestedView: null, pathname: "/", savedView: "pet" }),
    "pet",
  );
  assert.equal(
    resolveInitialView({ requestedView: null, pathname: "/display", savedView: "machines" }),
    "machines",
  );
  assert.equal(
    resolveInitialView({ requestedView: null, pathname: "/", savedView: "invalid" }),
    "vibe",
  );
});

nodeTest("defaults auto-standby off everywhere and restricts swipe navigation to touch pointers", () => {
  assert.equal(resolveDefaultAutoStandby(null), false);
  assert.equal(resolveDefaultAutoStandby("0"), false);
  assert.equal(resolveDefaultAutoStandby("1"), true);

  assert.equal(shouldAllowSwipeNavigation("touch"), true);
  assert.equal(shouldAllowSwipeNavigation("mouse"), false);
  assert.equal(shouldAllowSwipeNavigation("pen"), false);
  assert.equal(shouldAllowSwipeNavigation(undefined), false);
});

nodeTest("counts only actively running or spawning live CLI panes for non-intrusive badges", () => {
  const sample = {
    enabled: true,
    panes: [
      { paneId: "a", status: "running", lifecycle: "running" },
      { paneId: "b", status: "completed", lifecycle: "lingering" },
      { paneId: "c", status: "failed", lifecycle: "collapsing" },
      { paneId: "d", status: "running", lifecycle: "spawning" },
    ],
  };
  assert.equal(countActiveLiveCliPanes(sample, { liveCliEnabled: true }), 2);
  assert.equal(countActiveLiveCliPanes(sample, { liveCliEnabled: false }), 0);
  assert.equal(countActiveLiveCliPanes({ enabled: false, panes: sample.panes }), 0);
});

nodeTest("user-pinned first: never hijacks selected screen for live CLI or waiting alerts, and returns from standby to pinned view", () => {
  const now = 1_000_000;

  // Default disabled: stays permanently on the user's selected view across CLI, waiting, and idle
  for (const view of VIEWS) {
    assert.equal(
      decideDirectorView({
        currentView: view,
        pinnedView: view,
        enabled: false,
        hasWork: true,
        hasLiveCli: true,
        hasWaiting: true,
        idleSinceMs: now - 500_000,
        nowMs: now,
        lastManualNavMs: 0,
      }),
      view,
    );
  }

  // Even when optional Auto-Standby is explicitly enabled, live CLI and waiting NEVER yank away from user's screen
  for (const view of ["vibe", "pet", "pulse", "machines"]) {
    assert.equal(
      decideDirectorView({
        currentView: view,
        pinnedView: view,
        enabled: true,
        hasWork: true,
        hasLiveCli: true,
        liveCliEnabled: true,
        hasWaiting: true,
        nowMs: now,
        lastManualNavMs: now - 200_000,
      }),
      view,
    );
  }

  // Optional Auto-Standby enters Chrono after 180s silence (respecting manual cooldown)
  assert.equal(
    decideDirectorView({
      currentView: "pet",
      pinnedView: "pet",
      enabled: true,
      hasWork: false,
      idleSinceMs: now - 181_000,
      nowMs: now,
      lastManualNavMs: now - 20_000,
    }),
    "pet",
  );
  assert.equal(
    decideDirectorView({
      currentView: "pet",
      pinnedView: "pet",
      enabled: true,
      hasWork: false,
      idleSinceMs: now - 181_000,
      nowMs: now,
      lastManualNavMs: now - 100_000,
    }),
    "chrono",
  );

  // Borrow-and-return wake: waking from Chrono restores the exact user-pinned view (not hardcoded Vibe or Matrix)
  assert.equal(
    decideDirectorView({
      currentView: "chrono",
      pinnedView: "pet",
      enabled: true,
      hasWork: true,
      hasLiveCli: true,
      nowMs: now,
      lastManualNavMs: 0,
    }),
    "pet",
  );
  assert.equal(
    decideDirectorView({
      currentView: "chrono",
      pinnedView: "pulse",
      enabled: true,
      hasWork: false,
      hasLiveCli: true,
      nowMs: now,
      lastManualNavMs: 0,
    }),
    "pulse",
  );

  // If the user explicitly selected Chrono itself, incoming work does not kick them off Chrono
  assert.equal(
    decideDirectorView({
      currentView: "chrono",
      pinnedView: "chrono",
      enabled: true,
      hasWork: true,
      hasLiveCli: true,
      nowMs: now,
      lastManualNavMs: 0,
    }),
    "chrono",
  );

  // Opt-in showcase rotation still works when explicitly enabled alongside Auto-Standby
  assert.equal(
    decideDirectorView({
      currentView: "vibe",
      pinnedView: "vibe",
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
      pinnedView: "vibe",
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
