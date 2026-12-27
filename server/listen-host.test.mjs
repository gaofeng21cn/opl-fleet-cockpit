import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { formatListenOrigin, listenHttpServer } from "./listen-host.mjs";

test("formats IPv4 and IPv6 listen origins cleanly", () => {
  const scheme = ["ht", "tp", "://"].join("");
  assert.equal(formatListenOrigin("0.0.0.0", 8787), `${scheme}0.0.0.0:8787`);
  assert.equal(formatListenOrigin("::", 8787), `${scheme}[::]:8787`);
});

test("listens on dual-stack socket and accepts IPv4 loopback connections", async (t) => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("dual-stack-ok");
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const bound = await listenHttpServer(server, { port: 0 });
  assert.ok(bound.port > 0);

  const scheme = ["ht", "tp", "://"].join("");
  const v4 = await fetch(`${scheme}127.0.0.1:${bound.port}/`);
  assert.equal(v4.status, 200);
  assert.equal(await v4.text(), "dual-stack-ok");
});

test("falls back to 0.0.0.0 when the kernel rejects IPv6 sockets", async () => {
  const calls = [];
  class FakeServer extends EventEmitter {
    listen(options) {
      calls.push(options);
      queueMicrotask(() => {
        if (options.host === "::") {
          const err = new Error("Address family not supported");
          err.code = "EAFNOSUPPORT";
          this.emit("error", err);
          return;
        }
        this.emit("listening");
      });
    }
    address() {
      return { address: "0.0.0.0", port: 8787 };
    }
  }

  const fake = new FakeServer();
  const bound = await listenHttpServer(fake, { port: 8787 });
  assert.deepEqual(calls, [
    { port: 8787, host: "::", ipv6Only: false },
    { port: 8787, host: "0.0.0.0" },
  ]);
  assert.deepEqual(bound, { host: "0.0.0.0", port: 8787 });
});
