import test from "node:test";
import assert from "node:assert/strict";
import { resolveHiveTargets } from "../src/vibe-stages.mjs";
import { themeCanvasPalette } from "../src/themes.mjs";

test("resolveHiveTargets separates idle stillness, ×N standby guard bees, foraging bees, and WAIT alert", () => {
  const palette = themeCanvasPalette("obsidian");
  const targets = resolveHiveTargets({
    scope: "fleet",
    nodes: [
      {
        id: "idle-node",
        machineId: "idle-node",
        name: "Quiet Mini",
        status: "live",
        petState: "idle",
        tps: 0,
        sessions: 0,
        intensity: 0,
        harnesses: {},
      },
      {
        id: "standby-node",
        machineId: "standby-node",
        name: "Standby Laptop",
        status: "live",
        petState: "idle",
        tps: 0,
        sessions: 2,
        intensity: 0.2,
        harnesses: {
          cromma_bees: { tps: 0, activeSessions: 2 },
        },
      },
      {
        id: "busy-node",
        machineId: "busy-node",
        name: "Primary Studio",
        status: "live",
        petState: "running",
        tps: 17041,
        sessions: 3,
        intensity: 0.9,
        harnesses: {
          antigravity: { tps: 13210, activeSessions: 2 },
          codex: { tps: 3831, activeSessions: 1 },
        },
      },
      {
        id: "wait-node",
        machineId: "wait-node",
        name: "Review Rig",
        status: "live",
        petState: "waiting",
        tps: 0,
        sessions: 1,
        intensity: 0.1,
        harnesses: {
          claude: { tps: 0, activeSessions: 1 },
        },
      },
    ],
  }, palette);

  assert.equal(targets.length, 4);

  // 0 TPS + 0 sessions => completely quiet, no foraging, no hovering
  assert.equal(targets[0].foraging, false);
  assert.equal(targets[0].hovering, false);
  assert.equal(targets[0].sub, "LIVE");

  // 0 TPS + 2 sessions => standby guard bees only (`×2`, never `2 sess`)
  assert.equal(targets[1].foraging, false);
  assert.equal(targets[1].hovering, true);
  assert.equal(targets[1].sub, "×2");
  assert.equal(targets[1].satellites[0].short, "BEE");

  // 17k TPS => foraging corridor active with multi-harness colors sorted by TPS
  assert.equal(targets[2].foraging, true);
  assert.equal(targets[2].hovering, false);
  assert.equal(targets[2].sub, "17k");
  assert.equal(targets[2].satellites[0].short, "AGY");
  assert.equal(targets[2].satellites[1].short, "CDX");

  // Waiting node => amber WAIT callout
  assert.equal(targets[3].sub, "WAIT");
  assert.equal(targets[3].color, palette.warn);
});
