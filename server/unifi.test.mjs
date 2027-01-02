import http from "node:http";
import test from "node:test";
import assert from "node:assert/strict";
import { bytesPerSecondToMbps, pollUnifi, tlsAgentOptions } from "./unifi.mjs";

test("converts bytes per second to decimal megabits per second", () => {
  assert.equal(bytesPerSecondToMbps(125_000_000), 1000);
  assert.equal(bytesPerSecondToMbps(undefined), 0);
});

test("builds strict TLS options with an explicit UniFi CA", () => {
  const ca = Buffer.from("certificate");
  assert.deepEqual(tlsAgentOptions({ allowSelfSigned: false, ca }), {
    rejectUnauthorized: true,
    ca,
  });
  assert.deepEqual(tlsAgentOptions({ allowSelfSigned: true }), {
    rejectUnauthorized: false,
  });
});

test("pollUnifi reuses keep-alive HTTP connections and rejects oversized or non-2xx responses", async () => {
  const seenConnections = [];
  let mode = "ok";
  const server = http.createServer((req, res) => {
    seenConnections.push(req.headers.connection);
    if (mode === "error") {
      res.writeHead(502);
      res.end("bad gateway");
      return;
    }
    if (mode === "huge") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("x".repeat(1024 * 1024 + 64));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ data: [{ subsystem: "wan", "rx_bytes-r": 125_000, "tx_bytes-r": 25_000, num_user: 4, wan_ip: "1.2.3.4", latency: 12 }] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const first = await pollUnifi({ baseUrl, site: "default", apiKey: "k" });
    const second = await pollUnifi({ baseUrl, site: "default", apiKey: "k" });
    assert.equal(first.downloadMbps, 1);
    assert.equal(second.uploadMbps, 0.2);
    assert.equal(seenConnections[0], "keep-alive");
    assert.equal(seenConnections[1], "keep-alive");

    mode = "error";
    await assert.rejects(() => pollUnifi({ baseUrl, site: "default", apiKey: "k" }), /HTTP 502/);

    mode = "huge";
    await assert.rejects(() => pollUnifi({ baseUrl, site: "default", apiKey: "k" }), /size limit/);
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
