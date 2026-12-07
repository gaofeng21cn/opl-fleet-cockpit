import test from "node:test";
import assert from "node:assert/strict";
import {
  bindPairedIdentity,
  buildDashboard,
  buildHealthSummary,
  freshness,
  networkFreshness,
  normalizeSnapshot,
  reconcilePairedMachineIdentities,
} from "./status-model.mjs";

test("normalizes a machine snapshot without retaining unknown content", () => {
  const snapshot = normalizeSnapshot("mac", {
    machineName: "Mac",
    generatedAt: "2026-07-25T00:00:00.000Z",
    prompt: "must not be retained",
    oneMinute: { tps: 12.5, inputTokens: 100, cachedInputTokens: 80 },
  }, new Date("2026-07-25T00:00:01.000Z"));
  assert.equal(snapshot.oneMinute.tps, 12.5);
  assert.equal(snapshot.prompt, undefined);
  assert.equal(snapshot.oplFleet, null);
});

test("normalizes the current OPL Fleet Agent telemetry envelope", () => {
  const snapshot = normalizeSnapshot("primary-mac", {
    schemaVersion: 3,
    machineName: "Primary Mac",
    platform: "macOS",
    generatedAt: "2026-08-01T00:00:00.000Z",
    oneMinute: { tps: 12.5 },
    oplFleet: {
      schema: "opl_fleet_agent_telemetry.v1",
      product: "OPL Fleet Agent",
      stableNodeID: "primary-mac",
      agentVersion: "0.2.27",
      modes: ["local", "direct", "fleet"],
      capabilities: [
        "node_local_observation",
        "node_local_doctor",
        "node_local_execution_constraints",
        "sanitized_execution_receipts",
        "local_codex_telemetry",
        "host_dashboard",
      ],
      authority: "node_agent",
    },
  }, new Date("2026-08-01T00:00:01.000Z"));

  assert.deepEqual(snapshot.oplFleet, {
    schema: "opl_fleet_agent_telemetry.v1",
    product: "OPL Fleet Agent",
    stableNodeID: "primary-mac",
    agentVersion: "0.2.27",
    modes: ["local", "direct", "fleet"],
    capabilities: [
      "node_local_observation",
      "node_local_doctor",
      "node_local_execution_constraints",
      "sanitized_execution_receipts",
      "local_codex_telemetry",
      "host_dashboard",
    ],
    authority: "node_agent",
  });
});

test("rejects the retired Fleet Agent wire identity", () => {
  const retiredProduct = ["OPL Fleet Agent", ["Codex", "TPS"].join(" ")].join(" · ");

  assert.throws(() => normalizeSnapshot("retired-mac", {
    schemaVersion: 3,
    oplFleet: {
      schema: "opl_fleet_agent_telemetry.v1",
      product: retiredProduct,
      stableNodeID: "retired-mac",
      agentVersion: "0.2.29",
      modes: ["local", "direct", "fleet"],
      capabilities: ["local_codex_telemetry", "host_dashboard"],
      authority: "node_agent",
    },
  }), /product/);
});

test("rejects invalid OPL Fleet Agent identity and authority", () => {
  const valid = {
    schemaVersion: 3,
    oplFleet: {
      schema: "opl_fleet_agent_telemetry.v1",
      product: "OPL Fleet Agent",
      stableNodeID: "primary-mac",
      agentVersion: "0.2.27",
      modes: ["local", "direct", "fleet"],
      capabilities: ["local_codex_telemetry", "host_dashboard"],
      authority: "node_agent",
    },
  };

  assert.throws(
    () => normalizeSnapshot("other-mac", valid),
    /stableNodeID must match/,
  );
  assert.throws(
    () => normalizeSnapshot("primary-mac", {
      ...valid,
      oplFleet: { ...valid.oplFleet, authority: "controller" },
    }),
    /authority/,
  );
  const extended = normalizeSnapshot("primary-mac", {
    ...valid,
    prompt: "must be discarded",
    oplFleet: { ...valid.oplFleet, dispatch: true },
  });
  assert.equal(extended.prompt, undefined);
  assert.deepEqual(extended.oplFleet, valid.oplFleet);
  assert.throws(
    () => normalizeSnapshot("primary-mac", {
      ...valid,
      oplFleet: { ...valid.oplFleet, product: "Unknown Fleet Agent" },
    }),
    /product/,
  );
});

test("rejects unsupported OPL Fleet Agent versions, modes, and capabilities", () => {
  const envelope = {
    schema: "opl_fleet_agent_telemetry.v1",
    product: "OPL Fleet Agent",
    stableNodeID: "primary-mac",
    agentVersion: "0.2.27",
    modes: ["local", "direct", "fleet"],
    capabilities: ["local_codex_telemetry"],
    authority: "node_agent",
  };

  assert.throws(
    () => normalizeSnapshot("primary-mac", {
      schemaVersion: 2,
      oplFleet: envelope,
    }),
    /schemaVersion 3/,
  );
  assert.throws(
    () => normalizeSnapshot("primary-mac", {
      schemaVersion: 3,
      oplFleet: { ...envelope, agentVersion: "latest" },
    }),
    /semantic version/,
  );
  assert.throws(
    () => normalizeSnapshot("primary-mac", {
      schemaVersion: 3,
      oplFleet: { ...envelope, modes: ["dispatch"] },
    }),
    /modes contains an unsupported value/,
  );
  assert.throws(
    () => normalizeSnapshot("primary-mac", {
      schemaVersion: 3,
      oplFleet: { ...envelope, capabilities: ["fleet_dispatch"] },
    }),
    /capabilities contains an unsupported value/,
  );
});

test("binds a paired machine name over an untrusted snapshot name", () => {
  const snapshot = normalizeSnapshot("gaofeng-worksta", {
    machineName: "Gaofeng-WS",
    generatedAt: "2026-07-25T00:00:00.000Z",
  });
  const bound = bindPairedIdentity(snapshot, {
    machineId: "gaofeng-worksta",
    machineName: "GAOFENG-WORKSTA",
    platform: "Windows",
  });

  assert.equal(bound.machineId, "gaofeng-worksta");
  assert.equal(bound.machineName, "GAOFENG-WORKSTA");
  assert.equal(bound.platform, "unknown");
});

test("reconciles persisted snapshots to paired names at startup", () => {
  const machines = new Map([
    ["gaofeng-worksta", normalizeSnapshot("gaofeng-worksta", {
      machineName: "Gaofeng-WS",
      generatedAt: "2026-07-25T00:00:00.000Z",
    })],
    ["unpaired", normalizeSnapshot("unpaired", {
      machineName: "Unpaired host",
      generatedAt: "2026-07-25T00:00:00.000Z",
    })],
  ]);

  assert.equal(reconcilePairedMachineIdentities(machines, (machineId) => (
    machineId === "gaofeng-worksta"
      ? { machineName: "GAOFENG-WORKSTA" }
      : null
  )), true);
  assert.equal(machines.get("gaofeng-worksta").machineName, "GAOFENG-WORKSTA");
  assert.equal(machines.get("unpaired").machineName, "Unpaired host");
  assert.equal(reconcilePairedMachineIdentities(machines, () => null), false);
});

test("normalizes only supported host pet fields", () => {
  const snapshot = normalizeSnapshot("mac", {
    generatedAt: "2026-07-25T00:00:00.000Z",
    pet: {
      id: "Ledger-Owl",
      displayName: "Ledger Owl",
      spriteVersionNumber: 1,
      assetHash: "a".repeat(64),
      state: "running",
      stateSince: "2026-07-24T23:59:50.000Z",
      prompt: "must not be retained",
    },
  }, new Date("2026-07-25T00:00:01.000Z"));

  assert.deepEqual(snapshot.pet, {
    id: "ledger-owl",
    displayName: "Ledger Owl",
    spriteVersionNumber: 1,
    assetHash: "a".repeat(64),
    state: "running",
    stateSince: "2026-07-24T23:59:50.000Z",
  });
  assert.equal(snapshot.pet.prompt, undefined);
});

test("rejects invalid pet identity and clamps unsupported state", () => {
  const invalid = normalizeSnapshot("mac", { pet: { id: "../owl" } });
  const fallback = normalizeSnapshot("mac", {
    pet: { id: "ledger-owl", state: "unknown", assetHash: "not-a-hash" },
  });

  assert.equal(invalid.pet, null);
  assert.equal(fallback.pet.state, "idle");
  assert.equal(fallback.pet.assetHash, null);
});

test("freshness moves from live through stale to error", () => {
  const snapshot = normalizeSnapshot("mac", { generatedAt: "2026-07-25T00:00:00.000Z" });
  assert.equal(freshness(snapshot, new Date("2026-07-25T00:00:20.000Z"), 30, 300).status, "live");
  assert.equal(freshness(snapshot, new Date("2026-07-25T00:01:00.000Z"), 30, 300).status, "stale");
  assert.equal(freshness(snapshot, new Date("2026-07-25T00:06:00.000Z"), 30, 300).status, "error");
});

test("dashboard aggregates machine throughput", () => {
  const now = new Date("2026-07-25T00:00:10.000Z");
  const machines = new Map([
    ["a", normalizeSnapshot("a", { generatedAt: now, oneMinute: { tps: 10 }, fiveMinutes: { tps: 8 }, activeSessions: 2 }, now)],
    ["b", normalizeSnapshot("b", { generatedAt: now, oneMinute: { tps: 20 }, fiveMinutes: { tps: 18 }, activeSessions: 3 }, now)],
  ]);
  const dashboard = buildDashboard({ machines, network: { status: "live" }, history: [], demo: false }, { now });
  assert.equal(dashboard.codex.oneMinuteTps, 30);
  assert.equal(dashboard.codex.fiveMinuteTps, 26);
  assert.equal(dashboard.codex.activeSessions, 5);
  assert.equal(dashboard.fleet.oneMinuteTps, 30);
  assert.equal(dashboard.fleet.liveMachineCount, 2);
  assert.equal(dashboard.fleet.workingMachineCount, 2);
  assert.equal(dashboard.codex.tpsHistory, undefined);
  assert.ok(Array.isArray(dashboard.fleet.tpsHistory));
});

test("dashboard exposes persisted fleet and per-host network histories", () => {
  const now = new Date("2026-07-25T00:00:10.000Z");
  const machines = new Map([
    ["a", normalizeSnapshot("a", {
      generatedAt: now,
      oneMinute: { tps: 20 },
      network: { downloadMbps: 123.4, uploadMbps: 12.3, sampledAt: now },
    }, now)],
  ]);
  const fleetHistory = [{ at: "2026-07-25T00:00:10.000Z", tps: 20 }];
  const machineNetworkHistory = new Map([["a", [{
    at: "2026-07-25T00:00:10.000Z",
    downloadMbps: 123.4,
    uploadMbps: 12.3,
  }]]]);

  const dashboard = buildDashboard({
    machines,
    machineNetworkHistory,
    fleetHistory,
    network: { status: "live" },
    history: [],
    demo: false,
  }, { now });

  assert.deepEqual(dashboard.fleet.tpsHistory, fleetHistory);
  assert.equal(dashboard.machines[0].network.source, "host");
  assert.deepEqual(dashboard.machines[0].network.history, machineNetworkHistory.get("a"));
});

test("dashboard keeps absent host network telemetry unavailable", () => {
  const now = new Date("2026-07-25T00:00:10.000Z");
  const machines = new Map([
    ["a", normalizeSnapshot("a", { generatedAt: now }, now)],
  ]);
  const dashboard = buildDashboard({ machines, network: { status: "live" }, history: [], demo: false }, { now });

  assert.equal(dashboard.machines[0].network.status, "unavailable");
  assert.equal(dashboard.machines[0].network.downloadMbps, null);
});

test("dashboard exposes the persisted TPS history for each rendered machine", () => {
  const now = new Date("2026-07-25T00:00:10.000Z");
  const machines = new Map([
    ["a", normalizeSnapshot("a", { generatedAt: now, oneMinute: { tps: 20 } }, now)],
  ]);
  const machineHistory = new Map([
    ["a", [
      { at: "2026-07-25T00:00:05.000Z", tps: 10 },
      { at: "2026-07-25T00:00:10.000Z", tps: 20 },
    ]],
  ]);

  const dashboard = buildDashboard({
    machines,
    machineHistory,
    network: { status: "live" },
    history: [],
    demo: false,
  }, { now });

  assert.deepEqual(dashboard.machines[0].tpsHistory, machineHistory.get("a"));
});

test("keeps optional host telemetry bounded and aggregates only reported live hosts", () => {
  const now = new Date("2026-07-25T00:00:10.000Z");
  const machines = new Map([
    ["a", normalizeSnapshot("a", {
      generatedAt: now,
      cpuPercent: 72,
      memoryPercent: 44,
      oneMinute: { tps: 10 },
    }, now)],
    ["b", normalizeSnapshot("b", {
      generatedAt: now,
      cpuPercent: 140,
      memoryPercent: -10,
      oneMinute: { tps: 20 },
    }, now)],
    ["c", normalizeSnapshot("c", {
      generatedAt: "2026-07-24T23:59:00.000Z",
      cpuPercent: 99,
      oneMinute: { tps: 999 },
    }, now)],
  ]);
  const dashboard = buildDashboard({ machines, network: { status: "live" }, history: [], demo: false }, { now });
  assert.equal(dashboard.machines.find((machine) => machine.machineId === "b").cpuPercent, 100);
  assert.equal(dashboard.machines.find((machine) => machine.machineId === "b").memoryPercent, 0);
  assert.equal(dashboard.codex.cpuPercent, 86);
  assert.equal(dashboard.codex.cpuReportedMachineCount, 2);
  assert.equal(dashboard.codex.memoryPercent, 22);
  assert.equal(dashboard.codex.memoryReportedMachineCount, 2);
});

test("an expired machine is retired from the dashboard and aggregate", () => {
  const now = new Date("2026-07-25T00:10:00.000Z");
  const machines = new Map([
    ["live", normalizeSnapshot("live", { generatedAt: now, oneMinute: { tps: 20 } }, now)],
    ["expired", normalizeSnapshot("expired", { generatedAt: "2026-07-25T00:00:00.000Z", oneMinute: { tps: 999 } }, now)],
  ]);
  const dashboard = buildDashboard({ machines, network: { status: "live", updatedAt: now }, history: [], demo: false }, { now, liveAfterSeconds: 30, staleAfterSeconds: 300 });
  assert.equal(dashboard.codex.status, "live");
  assert.equal(dashboard.codex.oneMinuteTps, 20);
  assert.equal(dashboard.machines.length, 1);
});

test("a stale duplicate stays visible but is excluded from aggregate TPS", () => {
  const now = new Date("2026-07-25T00:01:00.000Z");
  const machines = new Map([
    ["live", normalizeSnapshot("live", { generatedAt: now, oneMinute: { tps: 20 } }, now)],
    ["stale", normalizeSnapshot("stale", { generatedAt: "2026-07-25T00:00:20.000Z", oneMinute: { tps: 999 } }, now)],
  ]);
  const dashboard = buildDashboard(
    { machines, network: { status: "live", updatedAt: now }, history: [], demo: false },
    { now, liveAfterSeconds: 30, staleAfterSeconds: 300 },
  );
  assert.equal(dashboard.machines.find((machine) => machine.machineId === "stale").status, "stale");
  assert.equal(dashboard.codex.oneMinuteTps, 20);
  assert.equal(dashboard.fleet.workingMachineCount, 1);
});

test("projects a host pet to waiting when its machine is stale", () => {
  const now = new Date("2026-07-25T00:01:00.000Z");
  const machines = new Map([
    ["stale", normalizeSnapshot("stale", {
      generatedAt: "2026-07-25T00:00:20.000Z",
      pet: { id: "ledger-owl", state: "running" },
    }, now)],
  ]);
  const dashboard = buildDashboard(
    { machines, network: { status: "live", updatedAt: now }, history: [], demo: false },
    { now, liveAfterSeconds: 30, staleAfterSeconds: 300 },
  );

  assert.equal(dashboard.machines[0].status, "stale");
  assert.equal(dashboard.machines[0].pet.state, "waiting");
});

test("network status ages from live to stale to error", () => {
  const network = { status: "live", updatedAt: "2026-07-25T00:00:00.000Z" };
  assert.equal(networkFreshness(network, new Date("2026-07-25T00:00:10.000Z"), 30, 300).status, "live");
  assert.equal(networkFreshness(network, new Date("2026-07-25T00:01:00.000Z"), 30, 300).status, "stale");
  assert.equal(networkFreshness(network, new Date("2026-07-25T00:06:00.000Z"), 30, 300).status, "error");
});

test("future generated timestamps are clamped to receipt time", () => {
  const receivedAt = new Date("2026-07-25T00:00:00.000Z");
  const snapshot = normalizeSnapshot("machine", { generatedAt: "2030-01-01T00:00:00.000Z" }, receivedAt);
  assert.equal(snapshot.generatedAt, receivedAt.toISOString());
});

test("buildHealthSummary matches buildDashboard across live, stale, error, and expired states", () => {
  const now = new Date("2026-07-25T00:10:00.000Z");
  const options = { now, liveAfterSeconds: 30, staleAfterSeconds: 300 };
  const cases = [
    {
      machines: new Map([
        ["live", normalizeSnapshot("live", { generatedAt: now }, now)],
        ["expired", normalizeSnapshot("expired", { generatedAt: "2026-07-25T00:00:00.000Z" }, now)],
      ]),
      network: { status: "live", updatedAt: now.toISOString() },
    },
    {
      machines: new Map([
        ["stale", normalizeSnapshot("stale", { generatedAt: "2026-07-25T00:09:00.000Z" }, now)],
      ]),
      network: { status: "live", updatedAt: now.toISOString() },
    },
    {
      machines: new Map([
        ["errored", normalizeSnapshot("errored", { generatedAt: now, status: "error" }, now)],
      ]),
      network: { status: "stale", updatedAt: "2026-07-25T00:08:00.000Z" },
    },
    {
      machines: new Map(),
      network: { status: "error", error: "offline" },
    },
  ];

  for (const state of cases) {
    const dashboard = buildDashboard({ ...state, history: [], demo: false }, options);
    assert.deepEqual(buildHealthSummary(state, options), {
      overallStatus: dashboard.overallStatus,
      networkStatus: dashboard.network.status,
      codexStatus: dashboard.codex.status,
      machineCount: dashboard.codex.machineCount,
    });
  }
});

test("normalizes allowlisted harnesses and aggregates live fleet harness metrics", () => {
  const now = new Date("2026-07-25T00:00:10.000Z");
  const validEnvelope = {
    schema: "opl_fleet_agent_telemetry.v1",
    product: "OPL Fleet Agent",
    stableNodeID: "mac",
    agentVersion: "0.2.58",
    modes: ["local", "direct", "fleet"],
    capabilities: ["local_codex_telemetry", "host_dashboard"],
    authority: "node_agent",
  };

  const machines = new Map([
    ["mac", normalizeSnapshot("mac", {
      schemaVersion: 3,
      generatedAt: now,
      oneMinute: { tps: 120, requests: 6, inputTokens: 6000, cachedInputTokens: 4800, outputTokens: 1200, reasoningOutputTokens: 300 },
      activeSessions: 3,
      harnesses: {
        codex: { tps: 90, activeSessions: 2, requests: 4, responseTimeMs: 15 },
        unknown_harness: { tps: 999 },
        antigravity: { tps: 30, activeSessions: 1, requests: 2 },
        cromma_bees: { tps: 0, activeSessions: 2, requests: 0 },
      },
      oplFleet: validEnvelope,
    }, now)],
    ["ws", normalizeSnapshot("ws", {
      generatedAt: now,
      oneMinute: { tps: 80, requests: 4 },
      activeSessions: 2,
      harnesses: {
        codex: { tps: 80, activeSessions: 2, requests: 4 },
        ignored_legacy_key: { tps: 999 },
      },
    }, now)],
  ]);
  assert.equal(machines.get("mac").harnesses.unknown_harness, undefined);
  assert.deepEqual(machines.get("mac").harnesses.codex, {
    tps: 90, activeSessions: 2, requests: 4,
  });

  const dashboard = buildDashboard({ machines, network: { status: "live" }, history: [], demo: false }, { now });
  assert.equal(dashboard.fleet.oneMinuteRequests, 10);
  assert.equal(dashboard.fleet.oneMinuteReasoningOutputTokens, 300);
  assert.deepEqual(dashboard.fleet.harnesses, {
    codex: { tps: 170, activeSessions: 4, requests: 8 },
    antigravity: { tps: 30, activeSessions: 1, requests: 2 },
    cromma_bees: { tps: 0, activeSessions: 2, requests: 0 },
  });

  for (const host of dashboard.machines) {
    assert.equal(host.pet.spriteVersionNumber, 2);
    assert.equal(host.pet.state, "running");
  }
});

test("buildDashboard preserves per-computer custom pets such as v1 rabbit while upgrading only legacy bundled owls and unconfigured hosts", () => {
  const now = new Date("2026-12-05T00:00:10.000Z");
  const owlHash = "f".repeat(64);
  const rabbitHash = "b".repeat(64);
  const syncedAssets = new Set([owlHash, rabbitHash]);
  const machines = new Map([
    ["primary", normalizeSnapshot("primary", {
      machineName: "Mac mini M5 Pro",
      generatedAt: now,
      oneMinute: { tps: 420, requests: 8 },
      activeSessions: 2,
      pet: {
        id: "star-owl",
        displayName: "Star Owl",
        spriteVersionNumber: 2,
        assetHash: owlHash,
        state: "running",
      },
    }, now)],
    ["studio-laptop", normalizeSnapshot("studio-laptop", {
      machineName: "Studio Laptop",
      generatedAt: now,
      oneMinute: { tps: 64, requests: 3 },
      activeSessions: 1,
      pet: {
        id: "rabbit",
        displayName: "兔子",
        spriteVersionNumber: 1,
        assetHash: rabbitHash,
        state: "running",
      },
    }, now)],
    ["studio-syncing", normalizeSnapshot("studio-syncing", {
      machineName: "Studio Syncing",
      generatedAt: now,
      oneMinute: { tps: 0, requests: 0 },
      activeSessions: 1,
      pet: {
        id: "bunny",
        displayName: "Bunny",
        spriteVersionNumber: 1,
        assetHash: "d".repeat(64),
        state: "idle",
      },
    }, now)],
    ["peer-win", normalizeSnapshot("peer-win", {
      machineName: "Workstation",
      generatedAt: now,
      oneMinute: { tps: 0, requests: 0 },
      activeSessions: 0,
      harnesses: {
        antigravity: { tps: 95, activeSessions: 1, requests: 2 },
      },
      pet: null,
    }, now)],
    ["peer-nuc", normalizeSnapshot("peer-nuc", {
      machineName: "NUC",
      generatedAt: now,
      oneMinute: { tps: 0, requests: 0 },
      activeSessions: 0,
      pet: { id: "ledger-owl", spriteVersionNumber: 1, state: "idle" },
    }, now)],
  ]);

  const dashboard = buildDashboard(
    { machines, network: { status: "live" }, history: [], demo: false },
    {
      now,
      upgradeLegacyCompanions: true,
      petAssetUrl: (pet) => (pet.assetHash && syncedAssets.has(pet.assetHash) ? `/api/v1/pets/${pet.assetHash}.webp` : null),
    },
  );

  const primary = dashboard.machines.find((m) => m.machineId === "primary");
  const rabbitHost = dashboard.machines.find((m) => m.machineId === "studio-laptop");
  const syncingRabbit = dashboard.machines.find((m) => m.machineId === "studio-syncing");
  const peerWin = dashboard.machines.find((m) => m.machineId === "peer-win");
  const peerNuc = dashboard.machines.find((m) => m.machineId === "peer-nuc");

  assert.equal(primary.pet.id, "star-owl");
  assert.equal(rabbitHost.pet.id, "rabbit");
  assert.equal(rabbitHost.pet.displayName, "兔子");
  assert.equal(rabbitHost.pet.spriteVersionNumber, 1);
  assert.equal(rabbitHost.pet.assetUrl, `/api/v1/pets/${rabbitHash}.webp`);
  assert.equal(rabbitHost.pet.state, "running");

  assert.equal(syncingRabbit.pet.id, "bunny");
  assert.equal(syncingRabbit.pet.assetUrl, null);

  assert.equal(peerWin.pet.id, "ledger-owl");
  assert.equal(peerWin.pet.spriteVersionNumber, 2);
  assert.equal(peerWin.pet.state, "running");

  assert.equal(peerNuc.pet.id, "ledger-owl");
  assert.equal(peerNuc.pet.spriteVersionNumber, 2);
  assert.equal(peerNuc.pet.state, "idle");
});
