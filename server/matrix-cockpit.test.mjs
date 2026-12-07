import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";
import {
  advanceRadarSweep,
  computeCockpitBspRects,
  deriveLiveCliStreams,
  deriveMatrixStreams,
  didSweepCrossAngle,
  formatStreamInitLines,
  formatStreamTickLines,
  hexToRgba,
  reconcileMatrixPaneSlots,
} from "../src/matrix-cockpit-model.mjs";

nodeTest("hexToRgba safely parses 3/6-digit hex and falls back cleanly", () => {
  assert.equal(hexToRgba("#38d891", 0.5), "rgba(56, 216, 145, 0.5)");
  assert.equal(hexToRgba("#0f8", 0.25), "rgba(0, 255, 136, 0.25)");
  assert.equal(hexToRgba("invalid", 2), "rgba(56, 216, 145, 1)");
});

nodeTest("advanceRadarSweep completes uninterrupted 360° rotations and detects crossings across 2π wrap", () => {
  let angle = 0;
  const targets = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  const hitCounts = new Map(targets.map((t) => [t, 0]));
  const dt = 0.04;

  // Simulate 10.0 seconds at 5.0s/revolution -> 2 full 360° revolutions (250 frames)
  for (let frame = 0; frame < 250; frame++) {
    const next = advanceRadarSweep(angle, dt, 5.0);
    for (const target of targets) {
      if (didSweepCrossAngle(angle, next, target)) {
        hitCounts.set(target, (hitCounts.get(target) || 0) + 1);
      }
    }
    angle = next;
  }

  for (const target of targets) {
    assert.equal(hitCounts.get(target), 2, `target ${target} should ping once per 360° revolution`);
  }

  // Direct wrap-around edge test (355° -> 5° crossing 0°)
  assert.equal(didSweepCrossAngle(6.2, 0.09, 0), true);
  assert.equal(didSweepCrossAngle(6.2, 0.09, 3.14), false);
});

nodeTest("computeCockpitBspRects conserves 100% area with zero overlap across 1..16 panes", () => {
  for (let count = 1; count <= 16; count++) {
    const ids = Array.from({ length: count }, (_, idx) => `p-${idx}`);
    for (const aspect of [16 / 9, 640 / 330, 9 / 16]) {
      const rects = computeCockpitBspRects(ids, aspect);
      assert.equal(rects.length, count);
      const area = rects.reduce((acc, r) => acc + r.w * r.h, 0);
      assert.ok(Math.abs(area - 10_000) < 1e-6, `count=${count} aspect=${aspect} area=${area}`);
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i];
          const b = rects[j];
          const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          assert.ok(overlapX <= 1e-6 || overlapY <= 1e-6, `overlap between ${a.id} and ${b.id}`);
        }
      }
    }
  }
});

nodeTest("deriveMatrixStreams splits concurrent (machine x harness) workloads plus sys/bus panes", () => {
  const demoMachines = [
    {
      machineId: "node-alpha",
      machineName: "Alpha",
      platform: "macOS",
      status: "live",
      oneMinute: { tps: 1200, inputTokens: 100_000, outputTokens: 19_000, cachedInputTokens: 86_000, cachePercent: 86, requests: 12 },
      cpuPercent: 58,
      memoryPercent: 44,
      harnesses: {
        codex: { tps: 700, activeSessions: 3, requests: 8 },
        antigravity: { tps: 350, activeSessions: 2, requests: 3 },
        cromma_bees: { tps: 150, activeSessions: 2, requests: 1 },
      },
      tpsHistory: [{ tps: 980 }, { tps: 1200 }],
    },
    {
      machineId: "node-beta",
      machineName: "Beta",
      platform: "Linux",
      status: "live",
      oneMinute: { tps: 900, inputTokens: 80_000, outputTokens: 15_000, cachePercent: 82, requests: 9 },
      cpuPercent: 46,
      memoryPercent: 52,
      harnesses: {
        codex: { tps: 620, activeSessions: 2, requests: 6 },
        claude: { tps: 280, activeSessions: 1, requests: 3 },
      },
      tpsHistory: [{ tps: 810 }, { tps: 900 }],
    },
  ];

  // Multi-machine fleet splits into 5 harness streams + fleet::bus = 6 panes
  const fleetStreams = deriveMatrixStreams({
    machines: demoMachines,
    fleet: { status: "live", oneMinuteTps: 2100, activeSessions: 10, cachePercent: 84, liveMachineCount: 2, machineCount: 2 },
    network: { downloadMbps: 420, uploadMbps: 65, latencyMs: 7 },
    displayScope: "fleet",
    maxPanes: 8,
  });
  assert.deepEqual(
    fleetStreams.map((s) => s.id),
    [
      "node-alpha::codex",
      "node-beta::codex",
      "node-alpha::antigravity",
      "node-beta::claude",
      "node-alpha::cromma_bees",
      "fleet::bus",
    ],
  );

  // Single-harness host scope still splits into harness + sys + bus (3 panes)
  const singleHostStreams = deriveMatrixStreams({
    machines: [
      {
        machineId: "solo",
        machineName: "Solo Host",
        platform: "macOS",
        status: "live",
        oneMinute: { tps: 450, cachePercent: 75, requests: 5 },
        harnesses: { codex: { tps: 450, activeSessions: 2, requests: 5 } },
      },
    ],
    fleet: { status: "live", oneMinuteTps: 450, activeSessions: 2 },
    displayScope: "host",
    selected: {
      machineId: "solo",
      machineName: "Solo Host",
      platform: "macOS",
      status: "live",
      oneMinute: { tps: 450, cachePercent: 75, requests: 5 },
      harnesses: { codex: { tps: 450, activeSessions: 2, requests: 5 } },
    },
  });
  assert.deepEqual(singleHostStreams.map((s) => s.id), ["solo::codex", "solo::sys", "fleet::bus"]);

  // Idle fleet yields 0 streams unless forceWall=true
  const idleMachines = [{ machineId: "idle-1", machineName: "Idle 1", status: "live", oneMinute: { tps: 0 }, activeSessions: 0 }];
  assert.equal(deriveMatrixStreams({ machines: idleMachines, forceWall: false }).length, 0);
  const forcedWall = deriveMatrixStreams({ machines: idleMachines, forceWall: true });
  assert.deepEqual(forcedWall.map((s) => s.id), ["idle-1::standby", "fleet::bus"]);
});

nodeTest("reconcileMatrixPaneSlots preserves stable slot ordering and runs spawn -> linger -> hover-hold -> collapse", () => {
  const s1 = { id: "a::codex", kind: "harness", machineName: "A", harnessKey: "codex", tps: 500, activeSessions: 2, requests: 4 };
  const s2 = { id: "b::claude", kind: "harness", machineName: "B", harnessKey: "claude", tps: 200, activeSessions: 1, requests: 2 };

  let state = reconcileMatrixPaneSlots([], [s1, s2], { nowMs: 1_000, lingerMs: 5_000, collapseMs: 300 });
  assert.deepEqual(state.slots.map((s) => s.id), ["a::codex", "b::claude"]);
  assert.equal(state.slots[0].lifecycle, "spawning");

  // Even if s2 TPS overtakes s1, existing slot order MUST NOT shuffle
  state = reconcileMatrixPaneSlots(
    state.slots,
    [{ ...s2, tps: 900 }, { ...s1, tps: 100 }],
    { nowMs: 1_500, lingerMs: 5_000, collapseMs: 300 },
  );
  assert.deepEqual(state.slots.map((s) => s.id), ["a::codex", "b::claude"]);
  assert.equal(state.slots[0].lifecycle, "running");

  // s2 stops working -> enters lingering
  state = reconcileMatrixPaneSlots(state.slots, [s1], { nowMs: 2_000, lingerMs: 5_000, collapseMs: 300 });
  assert.equal(state.slots[1].lifecycle, "lingering");

  // Hovering on lingering pane freezes remaining countdown
  state.slots[1] = { ...state.slots[1], hovered: true };
  state = reconcileMatrixPaneSlots(state.slots, [s1], { nowMs: 12_000, lingerMs: 5_000, collapseMs: 300 });
  assert.equal(state.slots[1].lifecycle, "lingering");
  assert.equal(state.slots[1].lingerRemainingMs, 5_000);

  // Release hover and advance past 5s linger + 300ms collapse
  state.slots[1] = { ...state.slots[1], hovered: false, lastTickAtMs: 12_000 };
  state = reconcileMatrixPaneSlots(state.slots, [s1], { nowMs: 17_100, lingerMs: 5_000, collapseMs: 300 });
  assert.equal(state.slots[1].lifecycle, "collapsing");
  state = reconcileMatrixPaneSlots(state.slots, [s1], { nowMs: 17_500, lingerMs: 5_000, collapseMs: 300 });
  assert.deepEqual(state.slots.map((s) => s.id), ["a::codex"]);
});

nodeTest("stream formatters emit strictly allowlisted scrolling telemetry lines", () => {
  const stream = {
    id: "alpha::codex",
    kind: "harness",
    machineId: "alpha",
    machineName: "Alpha",
    platform: "macOS",
    status: "live",
    harnessKey: "codex",
    tps: 742,
    activeSessions: 3,
    requests: 8,
    cachePercent: 86,
    cpuPercent: 54,
    memoryPercent: 42,
    oneMinute: { inputTokens: 100_000, outputTokens: 19_000, cachedInputTokens: 86_000 },
    fiveMinutes: { tps: 680 },
    hostNetwork: { downloadMbps: 342, uploadMbps: 48 },
    tpsHistory: [{ tps: 400 }, { tps: 742 }],
  };

  const initLines = formatStreamInitLines(stream, { stamp: "23:10:00" });
  assert.equal(initLines.length, 4);
  assert.match(initLines[0].text, /ALPHA :: CODEX/);

  const tickLines = formatStreamTickLines(
    stream,
    { ...stream, tps: 700 },
    { stamp: "23:10:02", seq: 0 },
  );
  assert.equal(tickLines.length, 1);
  assert.match(tickLines[0].text, /\+42\.0/);
});

nodeTest("deriveMatrixStreams tiles all active CLI panes without compact viewport caps and shrinks on completion", () => {
  const livePanes = [
    {
      key: "alpha::p-done",
      machineId: "alpha",
      machineName: "Alpha",
      paneId: "p-done",
      executedOn: "workstation",
      originCarrier: "codex",
      routeChannel: "lan",
      taskCategory: "test",
      commandSummary: "pytest tests/",
      status: "completed",
      lifecycle: "lingering",
      lingerRemainingMs: 1800,
      startedAt: "2026-12-07T00:00:01Z",
      lines: [{ text: "10 passed", tone: "primary" }],
    },
    {
      key: "alpha::p-run-1",
      machineId: "alpha",
      machineName: "Alpha",
      paneId: "p-run-1",
      executedOn: "mac-studio",
      originCarrier: "antigravity",
      routeChannel: "local",
      taskCategory: "build",
      commandSummary: "swift build",
      status: "running",
      lifecycle: "running",
      startedAt: "2026-12-07T00:00:02Z",
      lines: [{ text: "Compiling...", tone: "normal" }],
    },
    {
      key: "beta::p-run-2",
      machineId: "beta",
      machineName: "Beta",
      paneId: "p-run-2",
      executedOn: "nuc",
      originCarrier: "gemini",
      routeChannel: "lan",
      taskCategory: "docker_container",
      commandSummary: "docker buildx build .",
      status: "running",
      lifecycle: "running",
      startedAt: "2026-12-07T00:00:03Z",
      lines: [{ text: "#1 CACHED", tone: "secondary" }],
    },
    {
      key: "gamma::p-run-3",
      machineId: "gamma",
      machineName: "Gamma",
      paneId: "p-run-3",
      executedOn: "mini-m5",
      originCarrier: "codex",
      routeChannel: "lan",
      taskCategory: "lint_typecheck",
      commandSummary: "npm run typecheck",
      status: "running",
      lifecycle: "running",
      startedAt: "2026-12-07T00:00:04Z",
      lines: [{ text: "Checking...", tone: "normal" }],
    },
    {
      key: "delta::p-run-4",
      machineId: "delta",
      machineName: "Delta",
      paneId: "p-run-4",
      executedOn: "mbp-i9",
      originCarrier: "claude",
      routeChannel: "tailscale_or_ssh",
      taskCategory: "media_render",
      commandSummary: "ffmpeg -i in.mov out.mp4",
      status: "running",
      lifecycle: "running",
      startedAt: "2026-12-07T00:00:05Z",
      lines: [{ text: "frame=120", tone: "normal" }],
    },
  ];

  // Running panes sort ahead of completed; compact viewport keeps all 5 CLI panes without forcing telemetry fillers
  const compactStreams = deriveMatrixStreams({
    livePanes,
    liveCliEnabled: true,
    compactViewport: true,
    machines: [{ machineId: "alpha", machineName: "Alpha", status: "live", oneMinute: { tps: 500 }, activeSessions: 1 }],
  });
  assert.deepEqual(
    compactStreams.map((s) => s.id),
    [
      "cli::alpha::p-run-1",
      "cli::beta::p-run-2",
      "cli::gamma::p-run-3",
      "cli::delta::p-run-4",
      "cli::alpha::p-done",
    ],
  );
  assert.equal(compactStreams.every((s) => s.kind === "cli"), true);
  assert.equal(compactStreams[4].lingerRemainingMs, 1800);

  // CLI completion projects server lingerRemainingMs and collapses immediately once server drops it (no second 7s wait)
  let cliSlots = reconcileMatrixPaneSlots([], compactStreams, { nowMs: 10_000, lingerMs: 7_000, collapseMs: 280 });
  assert.equal(cliSlots.slots.length, 5);
  const doneSlot = cliSlots.slots.find((s) => s.id === "cli::alpha::p-done");
  assert.equal(doneSlot?.lifecycle, "lingering");
  assert.equal(doneSlot?.lingerRemainingMs, 1800);

  cliSlots = reconcileMatrixPaneSlots(
    cliSlots.slots,
    compactStreams.filter((s) => s.id !== "cli::alpha::p-done"),
    { nowMs: 12_000, lingerMs: 7_000, collapseMs: 280 },
  );
  const collapsingSlot = cliSlots.slots.find((s) => s.id === "cli::alpha::p-done");
  assert.equal(collapsingSlot?.lifecycle, "collapsing");
  cliSlots = reconcileMatrixPaneSlots(
    cliSlots.slots,
    compactStreams.filter((s) => s.id !== "cli::alpha::p-done"),
    { nowMs: 12_300, lingerMs: 7_000, collapseMs: 280 },
  );
  assert.equal(cliSlots.slots.length, 4);
  assert.equal(cliSlots.slots.some((s) => s.id === "cli::alpha::p-done"), false);

  // Host scope matches machineId or executedOn
  const hostCli = deriveLiveCliStreams({
    livePanes,
    displayScope: "host",
    selected: { machineId: "nuc", machineName: "NUC" },
  });
  assert.deepEqual(hostCli.map((s) => s.id), ["cli::beta::p-run-2"]);

  // Disabling liveCliEnabled falls back seamlessly to telemetry streams
  const fallbackStreams = deriveMatrixStreams({
    livePanes,
    liveCliEnabled: false,
    machines: [{ machineId: "alpha", machineName: "Alpha", status: "live", oneMinute: { tps: 500 }, activeSessions: 1 }],
    fleet: { status: "live", oneMinuteTps: 500, activeSessions: 1, liveMachineCount: 1, machineCount: 1 },
  });
  assert.equal(fallbackStreams[0].kind, "host");
  assert.equal(fallbackStreams[0].id, "alpha::agent");
});
