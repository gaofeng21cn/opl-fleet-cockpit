import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createDiscoveryPublisher,
  normalizeDiscoveryHost,
  normalizeInstanceId,
  resolveDiscoveryInterface,
  restrictDiscoveryRecords,
  resolveInstanceId,
} from "./discovery.mjs";

test("persists a stable generated discovery instance id", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), "ambient-ops-discovery-"));
  const first = await resolveInstanceId(dataDir);
  const second = await resolveInstanceId(dataDir);

  assert.match(first, /^ao-[a-f0-9]{16}$/);
  assert.equal(second, first);
});

test("accepts only DNS-SD-safe configured instance ids", () => {
  assert.equal(normalizeInstanceId("Home-Ops.1"), "home-ops.1");
  assert.equal(normalizeInstanceId("../unsafe"), "");
  assert.equal(normalizeInstanceId("contains spaces"), "");
});

test("publishes a resolvable local discovery hostname", () => {
  assert.equal(normalizeDiscoveryHost("ambient-nas"), "ambient-nas.local");
  assert.equal(normalizeDiscoveryHost("ambient-nas.local."), "ambient-nas.local");
  assert.equal(normalizeDiscoveryHost("invalid host", "fallback-nas"), "fallback-nas.local");
});

test("selects a physical LAN address instead of a container bridge", () => {
  const interfaces = {
    docker0: [
      { address: "172.17.0.1", family: "IPv4", internal: false },
    ],
    eth2: [
      { address: "192.168.1.170", family: "IPv4", internal: false },
      { address: "fe80::1", family: "IPv6", internal: false },
    ],
    tailscale0: [
      { address: "100.71.43.17", family: "IPv4", internal: false },
    ],
  };

  assert.equal(resolveDiscoveryInterface("", interfaces), "192.168.1.170");
  assert.equal(resolveDiscoveryInterface("172.17.0.1", interfaces), "172.17.0.1");
  assert.equal(resolveDiscoveryInterface("not-an-interface", interfaces), "");
});

test("publishes only the selected address for the discovery hostname", () => {
  const service = {
    records() {
      return [
        { name: "_ambient-ops._tcp.local", type: "PTR" },
        { name: "home.local", type: "A", data: "192.168.1.170" },
        { name: "home.local", type: "A", data: "172.17.0.1" },
        { name: "home.local", type: "AAAA", data: "fe80::1" },
      ];
    },
  };

  restrictDiscoveryRecords(service, "192.168.1.170");

  assert.deepEqual(service.records(), [
    { name: "_ambient-ops._tcp.local", type: "PTR" },
    { name: "home.local", type: "A", data: "192.168.1.170" },
  ]);
});

test("publishes the shared Ambient Ops discovery contract", async () => {
  let published;
  let destroyed = false;
  const bonjour = {
    publish(options) {
      published = options;
      return { stop() {} };
    },
    unpublishAll(callback) {
      callback();
    },
    destroy() {
      destroyed = true;
    },
  };
  const publisher = createDiscoveryPublisher({
    instanceId: "home-ops",
    name: "Example Home",
    host: "ambient-nas",
    port: 8791,
    version: "0.1.5",
    interfaceAddress: "192.168.1.170",
    bonjour,
  });

  publisher.start();
  assert.deepEqual(published, {
    name: "Example Home",
    host: "ambient-nas.local",
    type: "ambient-ops",
    protocol: "tcp",
    port: 8791,
    txt: {
      id: "home-ops",
      name: "Example Home",
      path: "/display/overview",
      api: "/api/v1/status",
      protocol: "1",
      pairing: "1",
      version: "0.1.5",
    },
  });
  await publisher.stop();
  assert.equal(destroyed, true);
});

test("attaches an error handler to mDNS and bounds stop when unpublish hangs", async () => {
  const mdns = new EventEmitter();
  let destroyed = false;
  const errors = [];
  const bonjour = {
    server: { mdns },
    publish() {
      return { stop() {} };
    },
    unpublishAll() {},
    destroy() {
      destroyed = true;
    },
  };
  const publisher = createDiscoveryPublisher({
    instanceId: "home-ops",
    name: "Example Home",
    host: "ambient-nas",
    port: 8791,
    interfaceAddress: "192.168.1.170",
    bonjour,
    stopTimeoutMs: 50,
    onError: (error) => errors.push(error),
  });

  publisher.start();
  mdns.emit("error", new Error("transient send failure"));
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message, "transient send failure");

  await publisher.stop();
  assert.equal(destroyed, true);
});

test("answers QU unicast-response and legacy non-5353 queries directly and reannounces periodically", async () => {
  const mdns = new EventEmitter();
  const responses = [];
  mdns.respond = (packet, rinfoOrCb, maybeCb) => {
    const rinfo = typeof rinfoOrCb === "function" ? null : rinfoOrCb;
    const cb = typeof rinfoOrCb === "function" ? rinfoOrCb : maybeCb;
    responses.push({ packet, rinfo });
    cb?.();
  };

  const bonjour = {
    server: { mdns },
    publish() {
      return {
        destroyed: false,
        stop() {},
        records() {
          return [
            { name: "_ambient-ops._tcp.local", type: "PTR", ttl: 28800, data: "Gaofeng Home._ambient-ops._tcp.local" },
            { name: "Gaofeng Home._ambient-ops._tcp.local", type: "SRV", ttl: 120, data: { port: 8787, target: "Gaofeng-Home.local" } },
            { name: "Gaofeng Home._ambient-ops._tcp.local", type: "TXT", ttl: 4500, data: [] },
            { name: "Gaofeng-Home.local", type: "A", ttl: 120, data: "192.168.1.170" },
          ];
        },
      };
    },
    unpublishAll(cb) {
      cb?.();
    },
    destroy() {},
  };

  const publisher = createDiscoveryPublisher({
    instanceId: "ao-5fe778791a09f38c",
    name: "Gaofeng Home",
    host: "Gaofeng-Home",
    port: 8787,
    interfaceAddress: "192.168.1.170",
    bonjour,
    reannounceIntervalMs: 30,
  });

  publisher.start();

  mdns.emit(
    "query",
    { id: 0, questions: [{ name: "Gaofeng-Home.local", type: "A", qu: false }] },
    { address: "192.168.1.172", port: 5353 },
  );
  assert.equal(responses.length, 0);

  mdns.emit(
    "query",
    { id: 0, questions: [{ name: "Gaofeng-Home.local.", type: "A", qu: true }] },
    { address: "192.168.1.172", port: 5353 },
  );
  assert.equal(responses.length, 1);
  assert.deepEqual(responses[0].rinfo, { address: "192.168.1.172", port: 5353 });
  assert.equal(responses[0].packet.answers[0].data, "192.168.1.170");
  assert.equal(responses[0].packet.answers[0].ttl, 120);

  mdns.emit(
    "query",
    { id: 0x1234, questions: [{ name: "_ambient-ops._tcp.local", type: "PTR", qu: false }] },
    { address: "192.168.1.172", port: 55123 },
  );
  assert.equal(responses.length, 2);
  assert.deepEqual(responses[1].rinfo, { address: "192.168.1.172", port: 55123 });
  assert.equal(responses[1].packet.id, 0x1234);
  assert.equal(responses[1].packet.answers[0].ttl, 10);
  assert.ok(responses[1].packet.additionals.some((r) => r.type === "A" && r.data === "192.168.1.170"));

  await new Promise((resolve) => setTimeout(resolve, 75));
  const countBeforeStop = responses.filter((r) => r.rinfo === null).length;
  assert.ok(countBeforeStop >= 1);

  await publisher.stop();
  const totalAtStop = responses.length;
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(responses.length, totalAtStop);
});
