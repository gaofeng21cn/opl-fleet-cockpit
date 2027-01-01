import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MatrixLiveStore, parseAnsiLine, redactLiveText } from "./matrix-live-store.mjs";
import { DevicePairingStore, signingInput } from "./pairing.mjs";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

test("parseAnsiLine extracts tone, strips ANSI codes, and redacts secrets", () => {
  const errLine = parseAnsiLine("\x1b[1;31merror TS2345: --token supersecret123 sk-test1234567890\x1b[0m", "normal");
  assert.equal(errLine.tone, "danger");
  assert.equal(errLine.text, "error TS2345: --token *** ***");

  const okLine = parseAnsiLine("\x1b[32m180 passed in 1.92s\x1b[0m", "normal");
  assert.equal(okLine.tone, "primary");
  assert.equal(okLine.text, "180 passed in 1.92s");

  assert.equal(redactLiveText("API_KEY=mysecret mac aa:bb:cc:dd:ee:ff"), "API_KEY=*** mac [redacted-mac]");
});

test("MatrixLiveStore handles pane_upsert, CR progress overwrite, snapshot reconciliation, and expiry", () => {
  const store = new MatrixLiveStore();
  const t0 = 1_000_000;

  store.ingestPayload("mac-studio", "Mac Studio", {
    events: [
      {
        schema: "opl_fleet_matrix_event.v1",
        type: "pane_upsert",
        pane: {
          paneId: "run-1",
          executedOn: "gaofeng-workstation",
          routeChannel: "lan",
          originCarrier: "codex",
          taskCategory: "gpu_ml",
          commandSummary: "torchrun eval.py --token secret123",
          lifecycle: "running",
          status: "running",
          startedAt: "2026-12-07T00:00:00.000Z",
          lines: [],
        },
      },
      {
        schema: "opl_fleet_matrix_event.v1",
        type: "pane_chunk",
        paneId: "run-1",
        stream: "stdout",
        chunk: "init...\nEvaluating 25%\rEvaluating 80%",
        lineCount: 2,
      },
    ],
  }, t0);

  let snap = store.snapshot(t0 + 100);
  assert.equal(snap.enabled, true);
  assert.equal(snap.panes.length, 1);
  assert.equal(snap.panes[0].commandSummary, "torchrun eval.py --token ***");
  assert.deepEqual(
    snap.panes[0].lines.map((l) => l.text),
    ["init...", "Evaluating 80%"],
  );

  // Multi-chunk \r overwrite followed by \n
  store.ingestPayload("mac-studio", "Mac Studio", {
    events: [{ type: "pane_chunk", paneId: "run-1", stream: "stdout", chunk: "\rEvaluating 95%" }],
  }, t0 + 200);
  store.ingestPayload("mac-studio", "Mac Studio", {
    events: [{ type: "pane_chunk", paneId: "run-1", stream: "stdout", chunk: "\rEvaluating 100%\ndone!\n" }],
  }, t0 + 300);
  assert.deepEqual(
    store.snapshot(t0 + 350).panes[0].lines.map((l) => l.text),
    ["init...", "Evaluating 100%", "done!"],
  );

  // Finish pane -> lingers briefly then prunes after FINISHED_LINGER_MS
  store.ingestPayload("mac-studio", "Mac Studio", {
    events: [
      {
        schema: "opl_fleet_matrix_event.v1",
        type: "pane_upsert",
        pane: {
          paneId: "run-1",
          status: "completed",
          lifecycle: "lingering",
          exitCode: 0,
          durationMs: 2400,
          lingerRemainingMs: 2000,
        },
      },
    ],
  }, t0 + 1000);

  snap = store.snapshot(t0 + 2500);
  assert.equal(snap.panes.length, 1);
  assert.equal(snap.panes[0].status, "completed");
  assert.equal(snap.panes[0].lingerRemainingMs, 500);

  snap = store.snapshot(t0 + 3200);
  assert.equal(snap.panes.length, 0);

  // Retain 20 concurrent panes without premature eviction
  store.ingestPayload("bulk-host", "Bulk Host", {
    events: Array.from({ length: 20 }, (_, i) => ({
      type: "pane_upsert",
      pane: {
        paneId: `bulk-${i}`,
        commandSummary: `task ${i}`,
        status: "running",
        lifecycle: "running",
        startedAt: `2026-12-07T00:01:${String(i).padStart(2, "0")}Z`,
      },
    })),
  }, t0 + 3500);
  const bulkSnap = store.snapshot(t0 + 3550);
  assert.equal(bulkSnap.panes.length, 20);
  assert.equal(bulkSnap.panes[0].lingerRemainingMs, null);
  store.ingestPayload("bulk-host", "Bulk Host", {
    events: [{ type: "snapshot", panes: [] }],
  }, t0 + 3600);

  // Snapshot reconciliation clears orphaned panes from the same machine only
  store.ingestPayload("mac-a", "Mac A", {
    events: [
      { type: "pane_upsert", pane: { paneId: "p1", commandSummary: "echo 1", startedAt: "2026-12-07T00:00:01Z" } },
      { type: "pane_upsert", pane: { paneId: "p2", commandSummary: "echo 2", startedAt: "2026-12-07T00:00:02Z" } },
    ],
  }, t0 + 4000);
  store.ingestPayload("mac-b", "Mac B", {
    events: [
      { type: "pane_upsert", pane: { paneId: "p3", commandSummary: "echo 3", startedAt: "2026-12-07T00:00:03Z" } },
    ],
  }, t0 + 4000);

  store.ingestPayload("mac-a", "Mac A", {
    events: [
      { type: "snapshot", panes: [{ paneId: "p2", commandSummary: "echo 2", startedAt: "2026-12-07T00:00:02Z" }] },
    ],
  }, t0 + 4500);

  snap = store.snapshot(t0 + 4600);
  assert.deepEqual(
    snap.panes.map((p) => `${p.machineId}:${p.paneId}`),
    ["mac-a:p2", "mac-b:p3"],
  );
});

test("MatrixLiveStore enforces terminal monotonicity, blocks late zombie chunks via tombstones, and admits strictly newer runs", () => {
  const store = new MatrixLiveStore();
  const t0 = 2_000_000;

  store.ingestPayload("mac-studio", "Mac Studio", {
    events: [
      {
        type: "pane_upsert",
        pane: {
          paneId: "job-42",
          commandSummary: "pytest -q",
          status: "running",
          lifecycle: "running",
          startedAt: "2026-12-11T01:00:00.000Z",
        },
      },
      {
        type: "pane_chunk",
        paneId: "job-42",
        stream: "stdout",
        chunk: "12 passed\n",
      },
      {
        type: "pane_upsert",
        pane: {
          paneId: "job-42",
          status: "completed",
          lifecycle: "lingering",
          exitCode: 0,
          lingerRemainingMs: 2000,
        },
      },
    ],
  }, t0);

  // 1) Late chunk on lingering terminal pane is rejected
  const lateDuringLinger = store.ingestPayload("mac-studio", "Mac Studio", {
    events: [{ type: "pane_chunk", paneId: "job-42", stream: "stdout", chunk: "late out-of-order line\n" }],
  }, t0 + 500);
  assert.equal(lateDuringLinger.changed, false);
  let snap = store.snapshot(t0 + 500);
  assert.equal(snap.panes.length, 1);
  assert.equal(snap.panes[0].status, "completed");
  assert.deepEqual(snap.panes[0].lines.map((l) => l.text), ["12 passed"]);

  // 2) Out-of-order running upsert for same startedAt cannot regress terminal status
  store.ingestPayload("mac-studio", "Mac Studio", {
    events: [
      {
        type: "pane_upsert",
        pane: {
          paneId: "job-42",
          status: "running",
          lifecycle: "running",
          startedAt: "2026-12-11T01:00:00.000Z",
        },
      },
    ],
  }, t0 + 800);
  snap = store.snapshot(t0 + 800);
  assert.equal(snap.panes[0].status, "completed");
  assert.equal(snap.panes[0].lifecycle, "lingering");

  // 3) After linger expiry prunes the pane, active tombstone blocks late chunk & stale upsert resurrection
  snap = store.snapshot(t0 + 2500);
  assert.equal(snap.panes.length, 0);

  const zombieChunk = store.ingestPayload("mac-studio", "Mac Studio", {
    events: [{ type: "pane_chunk", paneId: "job-42", stream: "stderr", chunk: "zombie trailing stderr\n" }],
  }, t0 + 3000);
  assert.equal(zombieChunk.changed, false);
  assert.equal(store.snapshot(t0 + 3000).panes.length, 0);

  const staleUpsert = store.ingestPayload("mac-studio", "Mac Studio", {
    events: [
      {
        type: "pane_upsert",
        pane: {
          paneId: "job-42",
          status: "running",
          startedAt: "2026-12-11T01:00:00.000Z",
        },
      },
    ],
  }, t0 + 3500);
  assert.equal(staleUpsert.changed, false);
  assert.equal(store.snapshot(t0 + 3500).panes.length, 0);

  // 4) Explicitly newer startedAt clears tombstone and launches fresh running pane
  const newerRun = store.ingestPayload("mac-studio", "Mac Studio", {
    events: [
      {
        type: "pane_upsert",
        pane: {
          paneId: "job-42",
          commandSummary: "pytest -q (rerun)",
          status: "running",
          lifecycle: "running",
          startedAt: "2026-12-11T01:05:00.000Z",
        },
      },
    ],
  }, t0 + 4000);
  assert.equal(newerRun.changed, true);
  snap = store.snapshot(t0 + 4000);
  assert.equal(snap.panes.length, 1);
  assert.equal(snap.panes[0].status, "running");
  assert.equal(snap.panes[0].commandSummary, "pytest -q (rerun)");
});

test("MatrixLiveStore tombstones overflow-evicted terminal panes so late chunks cannot resurrect them", () => {
  const store = new MatrixLiveStore();
  const t0 = 3_000_000;
  const events = [
    {
      type: "pane_upsert",
      pane: {
        paneId: "done-victim",
        commandSummary: "finished job",
        status: "completed",
        lifecycle: "lingering",
        startedAt: "2026-12-12T00:00:00.000Z",
        lingerRemainingMs: 12_000,
      },
    },
    ...Array.from({ length: 63 }, (_, i) => ({
      type: "pane_upsert",
      pane: {
        paneId: `run-${i}`,
        commandSummary: `active ${i}`,
        status: "running",
        lifecycle: "running",
        startedAt: `2026-12-12T00:01:${String(i).padStart(2, "0")}.000Z`,
      },
    })),
  ];
  store.ingestPayload("node-1", "Node 1", { events }, t0);
  assert.equal(store.size, 64);

  // 65th pane triggers evictOverflowIfNeeded -> picks completed done-victim
  store.ingestPayload("node-1", "Node 1", {
    events: [{
      type: "pane_upsert",
      pane: {
        paneId: "run-64",
        commandSummary: "active 64",
        status: "running",
        lifecycle: "running",
        startedAt: "2026-12-12T00:02:00.000Z",
      },
    }],
  }, t0 + 100);
  assert.equal(store.size, 64);
  assert.equal(store.panes.has("node-1::done-victim"), false);
  assert.ok(store.getActiveTombstone("node-1::done-victim", t0 + 200));

  // Late chunk and stale upsert cannot resurrect the evicted terminal pane
  const lateChunk = store.ingestPayload("node-1", "Node 1", {
    events: [{ type: "pane_chunk", paneId: "done-victim", stream: "stdout", chunk: "trailing\n" }],
  }, t0 + 200);
  assert.equal(lateChunk.changed, false);
  assert.equal(store.panes.has("node-1::done-victim"), false);

  const staleUpsert = store.ingestPayload("node-1", "Node 1", {
    events: [{
      type: "pane_upsert",
      pane: { paneId: "done-victim", status: "running", lifecycle: "running", startedAt: "2026-12-12T00:00:00.000Z" },
    }],
  }, t0 + 250);
  assert.equal(staleUpsert.changed, false);
  assert.equal(store.panes.has("node-1::done-victim"), false);

  // Strictly newer run for same paneId is still admitted
  const freshRun = store.ingestPayload("node-1", "Node 1", {
    events: [{
      type: "pane_upsert",
      pane: { paneId: "done-victim", status: "running", lifecycle: "running", startedAt: "2026-12-12T00:05:00.000Z" },
    }],
  }, t0 + 300);
  assert.equal(freshRun.changed, true);
  assert.equal(store.panes.get("node-1::done-victim")?.status, "running");
});

async function startTestServer(extraEnv = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), "cockpit-matrix-srv-"));
  const distDir = join(dataDir, "dist");
  await mkdir(distDir, { recursive: true });
  await writeFile(join(distDir, "index.html"), "<!doctype html><html><body>test</body></html>");
  const port = 28000 + Math.floor(Math.random() * 10000);
  const stderrChunks = [];
  const child = spawn(process.execPath, ["server/server.mjs"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(port),
      DATA_DIR: dataDir,
      DIST_DIR: distDir,
      DEMO_MODE: "true",
      DISCOVERY_ENABLED: "false",
      HA_ENABLED: "false",
      AGENT_PUSH_TOKEN: "matrix-test-bearer",
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", (chunk) => stderrChunks.push(chunk));

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 10_000;
  let healthy = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    try {
      const res = await fetch(`${baseUrl}/healthz`);
      if (res.ok) {
        healthy = true;
        break;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!healthy) {
    child.kill("SIGKILL");
    const errText = Buffer.concat(stderrChunks).toString("utf8").trim();
    await rm(dataDir, { recursive: true, force: true });
    throw new Error(`Cockpit test server failed to become healthy: ${errText || "no stderr"}`);
  }

  return {
    baseUrl,
    dataDir,
    async stop() {
      child.kill("SIGTERM");
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 2000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

test("HTTP matrix relay accepts Bearer & AmbientKey pushes, broadcasts SSE event: matrix, and honors disable flag", async () => {
  const srv = await startTestServer({ MATRIX_LIVE_STREAM_ENABLED: "true" });
  try {
    // 1) Unauthorized request -> 401
    const unauth = await fetch(`${srv.baseUrl}/api/v1/agents/mac-studio/matrix`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ events: [] }),
    });
    assert.equal(unauth.status, 401);

    // 2) Bearer push -> 202 and readable via /api/v1/matrix/live
    const bearerRes = await fetch(`${srv.baseUrl}/api/v1/agents/mac-studio/matrix`, {
      method: "POST",
      headers: {
        authorization: "Bearer matrix-test-bearer",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        events: [
          {
            type: "pane_upsert",
            pane: {
              paneId: "build-1",
              executedOn: "mac-studio",
              originCarrier: "codex",
              commandSummary: "swift test --filter OPLFleetAgentCoreTests",
              status: "running",
              lifecycle: "running",
            },
          },
          {
            type: "pane_chunk",
            paneId: "build-1",
            stream: "stdout",
            chunk: "\x1b[32mTest Suite 'All tests' passed\x1b[0m\n",
          },
        ],
      }),
    });
    assert.equal(bearerRes.status, 202);
    const bearerBody = await bearerRes.json();
    assert.equal(bearerBody.accepted, true);
    assert.equal(bearerBody.activePanes, 1);

    const liveRes = await fetch(`${srv.baseUrl}/api/v1/matrix/live`);
    assert.equal(liveRes.status, 200);
    const liveData = await liveRes.json();
    assert.equal(liveData.enabled, true);
    assert.equal(liveData.panes.length, 1);
    assert.equal(liveData.panes[0].lines[0].text, "Test Suite 'All tests' passed");
    assert.equal(liveData.panes[0].lines[0].tone, "primary");

    // 3) Check SSE stream emits initial event: status and event: matrix
    const controller = new AbortController();
    const sseRes = await fetch(`${srv.baseUrl}/api/v1/events`, { signal: controller.signal });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    let sseBuf = "";
    while (!sseBuf.includes("event: matrix") && sseBuf.length < 65536) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuf += Buffer.from(value).toString("utf8");
    }
    controller.abort();
    assert.match(sseBuf, /event: status/);
    assert.match(sseBuf, /event: matrix/);
    assert.match(sseBuf, /Test Suite 'All tests' passed/);
  } finally {
    await srv.stop();
  }

  // 4) AmbientKey P-256 signature verification against DevicePairingStore
  const pairingDir = await mkdtemp(join(tmpdir(), "cockpit-matrix-pair-"));
  try {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const spkiDer = publicKey.export({ type: "spki", format: "der" }).toString("base64");
    const store = new DevicePairingStore(pairingDir);
    await store.load();
    await store.request({
      schemaVersion: 1,
      machineId: "mini-m5",
      machineName: "Mini M5",
      platform: "macOS",
      publicKey: spkiDer,
    }, { preauthorized: true });

    const body = Buffer.from(JSON.stringify({ events: [{ type: "pane_upsert", pane: { paneId: "x" } }] }));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const nonce = randomBytes(16).toString("base64url");
    const pathname = "/api/v1/agents/mini-m5/matrix";
    const sig = sign("sha256", signingInput({ method: "POST", pathname, timestamp, nonce, body }), privateKey).toString("base64");
    assert.equal(store.authorizeRequest({
      machineId: "mini-m5",
      method: "POST",
      pathname,
      body,
      authorization: "AmbientKey mini-m5",
      timestamp,
      nonce,
      signature: sig,
    }), true);
  } finally {
    await rm(pairingDir, { recursive: true, force: true });
  }

  // 5) Disabled server switch -> returns accepted: false, disabled: true, empty live panes
  const disabledSrv = await startTestServer({ MATRIX_LIVE_STREAM_ENABLED: "false" });
  try {
    const res = await fetch(`${disabledSrv.baseUrl}/api/v1/agents/mac-studio/matrix`, {
      method: "POST",
      headers: {
        authorization: "Bearer matrix-test-bearer",
        "content-type": "application/json",
      },
      body: JSON.stringify({ events: [{ type: "pane_upsert", pane: { paneId: "ignored" } }] }),
    });
    assert.equal(res.status, 202);
    const body = await res.json();
    assert.equal(body.accepted, false);
    assert.equal(body.disabled, true);

    const liveRes = await fetch(`${disabledSrv.baseUrl}/api/v1/matrix/live`);
    const liveData = await liveRes.json();
    assert.equal(liveData.enabled, false);
    assert.deepEqual(liveData.panes, []);
  } finally {
    await disabledSrv.stop();
  }
});
