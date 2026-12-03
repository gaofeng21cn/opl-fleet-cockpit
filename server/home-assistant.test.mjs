import test from "node:test";
import assert from "node:assert/strict";
import { homeAssistantStates } from "./home-assistant.mjs";

test("maps aggregate status and desk lighting attributes to stable Home Assistant entities", () => {
  const states = homeAssistantStates({
    generatedAt: "2026-07-25T00:00:00.000Z",
    overallStatus: "live",
    demo: false,
    network: { status: "live", downloadMbps: 100, uploadMbps: 20 },
    codex: { status: "live", oneMinuteTps: 50, fiveMinuteTps: 45, activeSessions: 2, machineCount: 1 },
    fleet: {
      oneMinuteTps: 6200,
      loadVisualState: { state: "heavy" },
      harnesses: {
        antigravity: { tps: 4800, activeSessions: 2 },
        codex: { tps: 1400, activeSessions: 1 },
      },
    },
    machines: [
      { machineId: "m1", machineName: "Studio Host", status: "live", pet: { state: "waiting" } },
      { machineId: "m2", machineName: "Laptop Host", status: "live", pet: { state: "running" } },
    ],
  }, "Home Ops");
  assert.equal(states.find((state) => state.entityId === "sensor.home_ops_opl_fleet_agent_1m").state, 50);
  const statusSensor = states.find((state) => state.entityId === "sensor.home_ops_status");
  assert.equal(statusSensor.state, "live");
  assert.equal(statusSensor.attributes.load_state, "heavy");
  assert.equal(statusSensor.attributes.fleet_tps, 6200);
  assert.equal(statusSensor.attributes.waiting_machine_count, 1);
  assert.deepEqual(statusSensor.attributes.waiting_machines, ["Studio Host"]);
  assert.equal(statusSensor.attributes.dominant_harness, "antigravity");
});
