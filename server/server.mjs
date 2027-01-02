import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { StatusStore } from "./store.mjs";
import {
  bindPairedIdentity,
  buildDashboard,
  buildHealthSummary,
  normalizeSnapshot,
  reconcilePairedMachineIdentities,
} from "./status-model.mjs";
import { pollUnifi } from "./unifi.mjs";
import { createUnifiSnmpPoller } from "./unifi-snmp.mjs";
import { updateDemo } from "./demo.mjs";
import { HomeAssistantBridge } from "./home-assistant.mjs";
import { formatListenOrigin, listenHttpServer } from "./listen-host.mjs";
import { renderPrometheus } from "./prometheus.mjs";
import { createDiscoveryPublisher, resolveInstanceId } from "./discovery.mjs";
import {
  authorizedBearer,
  missingPetAssets,
  PetAssetStore,
  petAssetUrl,
  readPetAssetBody,
  validatePetUpload,
} from "./pet-assets.mjs";
import { DevicePairingStore } from "./pairing.mjs";
import {
  KIOSK_UPDATE_PATH,
  KioskReleaseStore,
} from "./kiosk-release.mjs";
import { sendBody, staticAssetCacheControl } from "./http-response.mjs";
import {
  readUiRevision,
  UI_REVISION_PATH,
} from "./ui-revision.mjs";
import {
  buildPublicStatus,
  buildStatusSummary,
  PUBLIC_STATUS_PATH,
} from "./public-status.mjs";
import { MatrixLiveStore } from "./matrix-live-store.mjs";
import {
  computeSourcePollDelayMs,
  createSourcePollScheduler,
  shouldSendSseHeartbeat,
  writeSseClients,
} from "./sse-helpers.mjs";
import packageMetadata from "../package.json" with { type: "json" };

const EVENTS_PATH = "/api/v1/events";
const MATRIX_LIVE_PATH = "/api/v1/matrix/live";
const MAX_SSE_CLIENTS = 64;
const SSE_MIN_INTERVAL_MS = 400;
const SSE_MATRIX_MIN_INTERVAL_MS = 200;
const SSE_HEARTBEAT_MS = 15_000;

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = process.env.DIST_DIR || join(root, "dist");
const config = {
  port: numberEnv("PORT", 8787),
  dataDir: process.env.DATA_DIR || join(root, "data"),
  demo: booleanEnv("DEMO_MODE", !process.env.UNIFI_API_KEY && !process.env.UNIFI_SNMP_HOST),
  siteName: String(process.env.SITE_NAME || "Ambient Ops").slice(0, 80),
  displayTimeZone: String(process.env.DISPLAY_TIME_ZONE || "Asia/Shanghai").slice(0, 80),
  discoveryEnabled: booleanEnv("DISCOVERY_ENABLED", true),
  instanceId: process.env.INSTANCE_ID || "",
  pushToken: secretEnv("AGENT_PUSH_TOKEN", "AGENT_PUSH_TOKEN_KEYCHAIN_SERVICE"),
  pairingEnabled: booleanEnv("DEVICE_PAIRING_ENABLED", true),
  unifiBaseUrl: process.env.UNIFI_BASE_URL || "",
  unifiSite: process.env.UNIFI_SITE || "default",
  unifiApiKey: secretEnv("UNIFI_API_KEY"),
  allowSelfSigned: booleanEnv("UNIFI_ALLOW_SELF_SIGNED", false),
  unifiCaFile: process.env.UNIFI_CA_FILE || "",
  unifiPollMs: numberEnv("UNIFI_POLL_MS", 500),
  unifiRateWindowMs: numberEnv("UNIFI_RATE_WINDOW_MS", 2000),
  statePersistMs: Math.max(1000, numberEnv("STATE_PERSIST_MS", 15_000)),
  snmpHost: process.env.UNIFI_SNMP_HOST || "",
  snmpPort: numberEnv("UNIFI_SNMP_PORT", 161),
  snmpUser: process.env.UNIFI_SNMP_USER || "",
  snmpAuthPassword: secretEnv("UNIFI_SNMP_AUTH_PASSWORD", "UNIFI_SNMP_PASSWORD_KEYCHAIN_SERVICE"),
  snmpPrivPassword: secretEnv("UNIFI_SNMP_PRIV_PASSWORD", "UNIFI_SNMP_PASSWORD_KEYCHAIN_SERVICE"),
  snmpAuthProtocol: process.env.UNIFI_SNMP_AUTH_PROTOCOL || "sha",
  snmpPrivProtocol: process.env.UNIFI_SNMP_PRIV_PROTOCOL || "aes",
  snmpInterfaces: listEnv("UNIFI_SNMP_INTERFACES"),
  snmpClientInterfaces: listEnv("UNIFI_SNMP_CLIENT_INTERFACES"),
  snmpTimeoutMs: numberEnv("UNIFI_SNMP_TIMEOUT_MS", 3000),
  networkLatencyHost: process.env.NETWORK_LATENCY_HOST || "",
  networkLatencyPort: numberEnv("NETWORK_LATENCY_PORT", 443),
  networkLatencyTimeoutMs: numberEnv("NETWORK_LATENCY_TIMEOUT_MS", 1500),
  networkAuxiliaryPollMs: numberEnv("NETWORK_AUXILIARY_POLL_MS", 30_000),
  liveAfterSeconds: numberEnv("LIVE_AFTER_SECONDS", 30),
  staleAfterSeconds: numberEnv("STALE_AFTER_SECONDS", 300),
  haEnabled: booleanEnv("HA_ENABLED", false),
  haBaseUrl: process.env.HA_BASE_URL || "",
  haToken: secretEnv("HA_TOKEN"),
  haEntityPrefix: process.env.HA_ENTITY_PREFIX || "ambient_ops",
  haSyncMs: numberEnv("HA_SYNC_MS", 30_000),
  haTimeoutMs: numberEnv("HA_TIMEOUT_MS", 5000),
  kioskReleaseDir: process.env.KIOSK_RELEASE_DIR || join(root, "kiosk-release"),
  matrixLiveStreamEnabled: booleanEnv("MATRIX_LIVE_STREAM_ENABLED", true),
};

const contentTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".webp", "image/webp"],
]);
process.on("uncaughtExceptionMonitor", (error, origin) => {
  console.error(`[${new Date().toISOString()}] Fatal ${origin}:`, error);
});
process.on("unhandledRejection", (reason) => {
  console.error(`[${new Date().toISOString()}] Unhandled promise rejection:`, reason);
});

const store = new StatusStore(config.dataDir, {
  persistIntervalMs: config.statePersistMs,
  networkPersistIntervalMs: config.statePersistMs,
});
await store.load();
const petAssets = new PetAssetStore(config.dataDir);
await petAssets.load();
const pairingStore = new DevicePairingStore(config.dataDir);
await pairingStore.load();
await reconcilePersistedPairedMachineIdentities();
const kioskReleases = new KioskReleaseStore(config.kioskReleaseDir);
await kioskReleases.load();
const matrixLiveStore = new MatrixLiveStore();
const uiRevision = await readUiRevision(dist);
await pruneStaleMachines();
const instanceId = await resolveInstanceId(config.dataDir, config.instanceId);
if (config.demo) updateDemo(store, Date.now(), config.displayTimeZone);
const unifiCa = config.unifiCaFile ? await readFile(config.unifiCaFile) : undefined;
const snmpEnabled = Boolean(
  config.snmpHost
  && config.snmpUser
  && config.snmpAuthPassword
  && config.snmpInterfaces.length
);
const pollUnifiSnmp = snmpEnabled ? createUnifiSnmpPoller({
  host: config.snmpHost,
  port: config.snmpPort,
  user: config.snmpUser,
  authPassword: config.snmpAuthPassword,
  privPassword: config.snmpPrivPassword,
  authProtocol: config.snmpAuthProtocol,
  privProtocol: config.snmpPrivProtocol,
  interfaces: config.snmpInterfaces,
  clientInterfaces: config.snmpClientInterfaces,
  timeoutMs: config.snmpTimeoutMs,
  pollMs: config.unifiPollMs,
  rateWindowMs: config.unifiRateWindowMs,
  latencyHost: config.networkLatencyHost,
  latencyPort: config.networkLatencyPort,
  latencyTimeoutMs: config.networkLatencyTimeoutMs,
  auxiliaryPollMs: config.networkAuxiliaryPollMs,
  isIdle: () => sseClients.size === 0,
}) : null;
const haBridge = new HomeAssistantBridge({
  enabled: config.haEnabled,
  baseUrl: config.haBaseUrl,
  token: config.haToken,
  entityPrefix: config.haEntityPrefix,
  timeoutMs: config.haTimeoutMs,
});

const SNAPSHOT_MEMO_WINDOW_MS = 250;
let snapshotMemoKey = "";
let cachedDashboard = null;
let cachedPublicStatus = null;
let cachedPublicJson = "";

function invalidateSnapshotMemo() {
  snapshotMemoKey = "";
  cachedDashboard = null;
  cachedPublicStatus = null;
  cachedPublicJson = "";
}

function ensureSnapshotMemo() {
  const bucket = Math.floor(Date.now() / SNAPSHOT_MEMO_WINDOW_MS);
  const key = `${store.revision}:${bucket}`;
  if (key === snapshotMemoKey && cachedDashboard && cachedPublicStatus) {
    return;
  }
  snapshotMemoKey = key;
  cachedDashboard = {
    site: { name: config.siteName, timeZone: config.displayTimeZone },
    ...buildDashboard({
      machines: store.machines,
      machineHistory: store.machineHistory,
      machineNetworkHistory: store.machineNetworkHistory,
      fleetHistory: store.fleetHistory,
      daily: store.getDailyTelemetry(config.displayTimeZone),
      network: store.network,
      history: store.networkHistory,
      demo: config.demo,
    }, {
      ...config,
      equipFleetCompanions: true,
      upgradeLegacyCompanions: true,
      petAssetUrl: (pet) => petAssetUrl(pet, petAssets),
    }),
  };
  cachedPublicStatus = buildPublicStatus(cachedDashboard, {
    instanceId,
    serverVersion: packageMetadata.version,
    matrixLiveStreamEnabled: config.matrixLiveStreamEnabled,
  });
  cachedPublicJson = "";
}

function dashboard() {
  ensureSnapshotMemo();
  return cachedDashboard;
}

function publicStatusSnapshot() {
  ensureSnapshotMemo();
  return cachedPublicStatus;
}

function publicStatusJson() {
  ensureSnapshotMemo();
  if (!cachedPublicJson) {
    cachedPublicJson = JSON.stringify(cachedPublicStatus);
  }
  return cachedPublicJson;
}

const MAX_STATIC_CACHE_BYTES = 4 * 1024 * 1024;
const MATRIX_MEMO_WINDOW_MS = 100;
const sseClients = new Set();
let sseBroadcastTimer = null;
let lastSseBroadcastAt = 0;
let sseMatrixTimer = null;
let lastMatrixSseAt = 0;
let lastSseActivityAt = 0;
let matrixMemoBucket = -1;
let cachedMatrixJson = "";
const staticAssetCache = new Map();
let staticAssetCachedBytes = 0;

function invalidateMatrixMemo() {
  matrixMemoBucket = -1;
  cachedMatrixJson = "";
}

function matrixLiveSnapshot() {
  return matrixLiveStore.snapshot(Date.now(), {
    enabled: config.matrixLiveStreamEnabled,
  });
}

function matrixLiveJson() {
  const bucket = Math.floor(Date.now() / MATRIX_MEMO_WINDOW_MS);
  if (bucket !== matrixMemoBucket || !cachedMatrixJson) {
    matrixMemoBucket = bucket;
    cachedMatrixJson = JSON.stringify(matrixLiveSnapshot());
  }
  return cachedMatrixJson;
}

function flushMatrixSseBroadcast() {
  if (sseMatrixTimer) {
    clearTimeout(sseMatrixTimer);
    sseMatrixTimer = null;
  }
  if (shuttingDown || sseClients.size === 0) return;
  const now = Date.now();
  lastMatrixSseAt = now;
  const payload = `event: matrix\ndata: ${matrixLiveJson()}\n\n`;
  if (writeSseClients(sseClients, payload) > 0) {
    lastSseActivityAt = now;
  }
}

function scheduleMatrixSseBroadcast() {
  if (shuttingDown || sseClients.size === 0 || sseMatrixTimer) return;
  const remaining = Math.max(0, SSE_MATRIX_MIN_INTERVAL_MS - (Date.now() - lastMatrixSseAt));
  if (remaining === 0) {
    flushMatrixSseBroadcast();
    return;
  }
  sseMatrixTimer = setTimeout(flushMatrixSseBroadcast, remaining);
  sseMatrixTimer.unref?.();
}

function flushSseBroadcast() {
  if (sseBroadcastTimer) {
    clearTimeout(sseBroadcastTimer);
    sseBroadcastTimer = null;
  }
  if (shuttingDown || sseClients.size === 0) return;
  const now = Date.now();
  lastSseBroadcastAt = now;
  const payload = `event: status\ndata: ${publicStatusJson()}\n\n`;
  if (writeSseClients(sseClients, payload) > 0) {
    lastSseActivityAt = now;
  }
}

function scheduleSseBroadcast() {
  if (shuttingDown || sseClients.size === 0 || sseBroadcastTimer) return;
  const remaining = Math.max(0, SSE_MIN_INTERVAL_MS - (Date.now() - lastSseBroadcastAt));
  if (remaining === 0) {
    flushSseBroadcast();
    return;
  }
  sseBroadcastTimer = setTimeout(flushSseBroadcast, remaining);
  sseBroadcastTimer.unref?.();
}

const sseHeartbeatTimer = setInterval(() => {
  if (shuttingDown || sseClients.size === 0) return;
  const now = Date.now();
  if (!shouldSendSseHeartbeat(now, lastSseActivityAt, SSE_HEARTBEAT_MS)) return;
  if (writeSseClients(sseClients, "event: ping\ndata: {}\n\n") > 0) {
    lastSseActivityAt = now;
  }
}, SSE_HEARTBEAT_MS);
sseHeartbeatTimer.unref();

let polling = false;
let shuttingDown = false;
let consecutiveSourceErrors = 0;

async function updateSources() {
  if (config.demo) {
    updateDemo(store, Date.now(), config.displayTimeZone);
    scheduleSseBroadcast();
    return;
  }
  if ((!pollUnifiSnmp && !config.unifiApiKey) || polling) return;
  polling = true;
  try {
    const network = pollUnifiSnmp
      ? await pollUnifiSnmp()
      : await pollUnifi({
        baseUrl: config.unifiBaseUrl,
        site: config.unifiSite,
        apiKey: config.unifiApiKey,
        allowSelfSigned: config.allowSelfSigned,
        ca: unifiCa,
      });
    consecutiveSourceErrors = 0;
    try {
      await store.setNetwork(network);
    } catch (persistError) {
      console.error("Failed to persist network state:", persistError?.message || persistError);
    }
    scheduleSseBroadcast();
  } catch (error) {
    consecutiveSourceErrors += 1;
    try {
      await store.setNetwork({
        ...store.network,
        status: store.network.updatedAt ? "stale" : "error",
        source: pollUnifiSnmp ? "unifi-snmp-v3" : "unifi",
        error: error.message,
      }, { recordHistory: false });
    } catch (persistError) {
      console.error("Failed to persist network error state:", persistError?.message || persistError);
    }
    scheduleSseBroadcast();
  } finally {
    polling = false;
  }
}

const sourceIntervalMs = pollUnifiSnmp
  ? Math.max(200, config.unifiPollMs)
  : Math.max(1000, config.unifiPollMs);

const sourcePollScheduler = createSourcePollScheduler({
  baseIntervalMs: sourceIntervalMs,
  getClientCount: () => sseClients.size,
  getConsecutiveErrors: () => consecutiveSourceErrors,
  isShuttingDown: () => shuttingDown,
  poll: () => updateSources(),
  onError: (error) => {
    console.error("Unexpected source poll error:", error);
  },
});
sourcePollScheduler.run();

function schedulePruneStaleMachines() {
  pruneStaleMachines().catch((error) => {
    console.error("Failed to prune stale machines:", error);
  });
}
const machinePruneTimer = setInterval(schedulePruneStaleMachines, Math.min(30_000, config.staleAfterSeconds * 1000));
machinePruneTimer.unref();

const matrixPruneTimer = setInterval(() => {
  if (matrixLiveStore.size > 0 && matrixLiveStore.prune()) {
    invalidateMatrixMemo();
    scheduleMatrixSseBroadcast();
  }
}, 3000);
matrixPruneTimer.unref();

const fleetHistoryTimer = setInterval(scheduleFleetHistorySample, 10_000);
fleetHistoryTimer.unref();
scheduleFleetHistorySample();

async function syncHomeAssistant() {
  await haBridge.sync(dashboard());
}
function scheduleHomeAssistantSync() {
  syncHomeAssistant().catch((error) => {
    console.error("Failed to sync Home Assistant:", error);
  });
}
const haTimer = setInterval(scheduleHomeAssistantSync, Math.max(5000, config.haSyncMs));
haTimer.unref();
scheduleHomeAssistantSync();

const server = createServer(async (request, response) => {
  try {
    let url;
    try {
      url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    } catch {
      throw httpError(400, "Invalid request URL");
    }
    if (request.method === "GET" && url.pathname === "/healthz") {
      const health = buildHealthSummary({
        machines: store.machines,
        network: store.network,
      }, config);
      return await json(response, 200, {
        ok: true,
        mode: config.demo ? "demo" : "live",
        status: health.overallStatus,
        network: health.networkStatus,
        codex: health.codexStatus,
        machines: health.machineCount,
        devicePairing: config.pairingEnabled,
        pairedDevices: pairingStore.pairedDeviceCount,
        homeAssistant: haBridge.health(),
        matrixLiveStream: config.matrixLiveStreamEnabled,
        liveMatrixPanes: matrixLiveStore.size,
        uiRevision,
        kioskUpdate: kioskReleases.manifest
          ? {
              versionCode: kioskReleases.manifest.versionCode,
              versionName: kioskReleases.manifest.versionName,
            }
          : null,
      });
    }
    if (request.method === "GET" && url.pathname === "/api/status") {
      return await json(response, 200, dashboard());
    }
    if (request.method === "GET" && url.pathname === PUBLIC_STATUS_PATH) {
      if (url.searchParams.get("view") === "summary") {
        return await json(response, 200, buildStatusSummary(publicStatusSnapshot()));
      }
      return await sendBody(response, 200, publicStatusJson(), {
        headers: responseHeaders("application/json; charset=utf-8"),
      });
    }
    if (request.method === "GET" && url.pathname === MATRIX_LIVE_PATH) {
      return await json(response, 200, matrixLiveSnapshot());
    }
    if (request.method === "GET" && url.pathname === EVENTS_PATH) {
      if (sseClients.size >= MAX_SSE_CLIENTS) {
        return await json(response, 503, { error: "Too many SSE subscribers" });
      }
      request.setTimeout?.(0);
      response.setTimeout?.(0);
      response.writeHead(200, {
        ...securityHeaders("text/event-stream; charset=utf-8", "no-store"),
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      sseClients.add(response);
      const cleanup = () => {
        sseClients.delete(response);
      };
      request.on("close", cleanup);
      response.on("close", cleanup);
      response.on("error", cleanup);
      response.write(`event: status\ndata: ${publicStatusJson()}\n\n`);
      response.write(`event: matrix\ndata: ${matrixLiveJson()}\n\n`);
      lastSseActivityAt = Date.now();
      if (sseClients.size === 1 && !polling && sourcePollScheduler.hasPendingTimer) {
        sourcePollScheduler.wakeImmediate();
      }
      return;
    }
    if (["GET", "HEAD"].includes(request.method) && url.pathname === UI_REVISION_PATH) {
      const body = Buffer.from(JSON.stringify({ revision: uiRevision }));
      return await sendBody(response, 200, body, {
        headers: responseHeaders("application/json; charset=utf-8"),
        headOnly: request.method === "HEAD",
      });
    }
    if (request.method === "GET" && url.pathname === "/metrics") {
      return await text(
        response,
        200,
        renderPrometheus(dashboard()),
        "text/plain; version=0.0.4; charset=utf-8",
      );
    }
    if (["GET", "HEAD"].includes(request.method) && url.pathname === KIOSK_UPDATE_PATH) {
      if (!kioskReleases.manifest) {
        return await json(response, 404, { error: "Kiosk update is not available" });
      }
      const body = Buffer.from(JSON.stringify(kioskReleases.manifest));
      return await sendBody(response, 200, body, {
        headers: responseHeaders("application/json; charset=utf-8"),
        headOnly: request.method === "HEAD",
      });
    }
    if (["GET", "HEAD"].includes(request.method) && kioskReleases.matchesArtifact(url.pathname)) {
      const body = await kioskReleases.readArtifact();
      return await sendBody(response, 200, body, {
        headers: {
          ...securityHeaders("application/vnd.android.package-archive", "public, max-age=31536000, immutable"),
          etag: `"${kioskReleases.manifest.sha256}"`,
        },
        headOnly: request.method === "HEAD",
      });
    }
    if (config.pairingEnabled && request.method === "POST" && url.pathname === "/api/v1/pairings") {
      const body = await readJson(request, 16 * 1024);
      const paired = await pairingStore.request(body, {
        preauthorized: authorizedBearer(request.headers.authorization, config.pushToken),
      });
      return await json(response, 202, paired);
    }
    const pairingMatch = config.pairingEnabled
      && url.pathname.match(/^\/api\/v1\/pairings\/([a-zA-Z0-9_-]{32,80})$/);
    if (pairingMatch && request.method === "GET") {
      const pairing = pairingStore.get(pairingMatch[1]);
      return pairing
        ? await json(response, 200, pairing)
        : await json(response, 404, { error: "Pairing request not found or expired" });
    }
    if (pairingMatch && request.method === "POST") {
      if (!sameOriginApproval(request)) {
        return await json(response, 403, { error: "Pairing approval must come from this Ambient Ops page" });
      }
      const body = await readJson(request, 4 * 1024);
      if (!["approve", "reject"].includes(body.action)) {
        return await json(response, 400, { error: "Pairing action must be approve or reject" });
      }
      const pairing = body.action === "reject"
        ? pairingStore.reject(pairingMatch[1])
        : await pairingStore.approve(pairingMatch[1], body.verificationCode);
      return pairing
        ? await json(response, 200, pairing)
        : await json(response, 404, { error: "Pairing request not found or expired" });
    }
    const petReadMatch = ["GET", "HEAD"].includes(request.method)
      && url.pathname.match(/^\/api\/v1\/pets\/([a-f0-9]{64})\.webp$/);
    if (petReadMatch) {
      const hash = petReadMatch[1];
      const etag = `"${hash}"`;
      const baseHeaders = {
        ...securityHeaders("image/webp", "public, max-age=31536000, immutable"),
        etag,
      };
      if (petAssets.has(hash) && request.headers["if-none-match"] === etag) {
        response.writeHead(304, baseHeaders);
        return response.end();
      }
      const body = await petAssets.read(hash);
      const headers = {
        ...baseHeaders,
        "content-length": body.length,
      };
      if (request.headers["if-none-match"] === etag) {
        response.writeHead(304, headers);
        return response.end();
      }
      return await sendBody(response, 200, body, {
        headers,
        headOnly: request.method === "HEAD",
      });
    }
    const matrixPushMatch = request.method === "POST"
      && url.pathname.match(/^\/api\/v1\/agents\/([a-zA-Z0-9._-]{1,80})\/matrix$/);
    if (matrixPushMatch) {
      const machineId = matrixPushMatch[1];
      const body = await readJsonBody(request, 128 * 1024);
      if (!authorizedAgentRequest(request, machineId, url.pathname, body.raw)) {
        return await json(response, 401, { error: "Unauthorized" });
      }
      if (!config.matrixLiveStreamEnabled) {
        return await json(response, 202, {
          accepted: false,
          disabled: true,
          machineId,
        });
      }
      const machineName = store.machines.get(machineId)?.machineName
        || pairingStore.pairedIdentity(machineId)?.machineName
        || machineId;
      const ingested = matrixLiveStore.ingestPayload(machineId, machineName, body.value);
      if (ingested.changed) {
        invalidateMatrixMemo();
        scheduleMatrixSseBroadcast();
      }
      return await json(response, 202, {
        accepted: true,
        machineId,
        eventsAccepted: ingested.accepted,
        activePanes: ingested.activePanes,
      });
    }
    const pushMatch = request.method === "POST" && url.pathname.match(/^\/api\/v1\/agents\/([a-zA-Z0-9._-]{1,80})\/snapshot$/);
    if (pushMatch) {
      const body = await readJsonBody(request, 64 * 1024);
      if (!authorizedAgentRequest(request, pushMatch[1], url.pathname, body.raw)) {
        return await json(response, 401, { error: "Unauthorized" });
      }
      let snapshot;
      try {
        snapshot = bindPairedIdentity(
          normalizeSnapshot(pushMatch[1], body.value),
          pairingStore.pairedIdentity(pushMatch[1]),
        );
      } catch (error) {
        if (error instanceof TypeError) throw httpError(400, error.message);
        throw error;
      }
      await store.setMachine(snapshot);
      scheduleSseBroadcast();
      return await json(response, 202, {
        accepted: true,
        machineId: snapshot.machineId,
        generatedAt: snapshot.generatedAt,
        missingPetAssets: missingPetAssets(snapshot, petAssets),
      });
    }
    const petUploadMatch = request.method === "PUT"
      && url.pathname.match(/^\/api\/v1\/agents\/([a-zA-Z0-9._-]{1,80})\/pets\/([a-f0-9]{64})$/);
    if (petUploadMatch) {
      const [machineId, hash] = petUploadMatch.slice(1);
      const body = await readPetAssetBody(request);
      if (!authorizedAgentRequest(request, machineId, url.pathname, body)) {
        return await json(response, 401, { error: "Unauthorized" });
      }
      validatePetUpload({
        machine: store.machines.get(machineId),
        machineId,
        hash,
        contentType: request.headers["content-type"],
        contentEncoding: request.headers["content-encoding"],
      });
      const stored = await petAssets.put(hash, body, {
        spriteVersionNumber: store.machines.get(machineId).pet.spriteVersionNumber,
      });
      invalidateSnapshotMemo();
      scheduleSseBroadcast();
      const location = `/api/v1/pets/${hash}.webp`;
      if (!stored.created) {
        response.writeHead(204, { ...responseHeaders("image/webp"), location, etag: `"${hash}"` });
        return response.end();
      }
      return await json(response, 201, {
        stored: true,
        assetHash: hash,
        assetUrl: location,
      }, { location, etag: `"${hash}"` });
    }
    if (url.pathname.startsWith("/api/")) return await json(response, 404, { error: "Not found" });
    if (request.method !== "GET" && request.method !== "HEAD") {
      return await json(response, 405, { error: "Method not allowed" });
    }
    return await serveApp(url.pathname, request, response, request.method === "HEAD");
  } catch (error) {
    const statusCode = error.statusCode || 500;
    if (statusCode >= 500) console.error(error);
    if (response.headersSent) {
      response.destroy(error);
      return;
    }
    try {
      await json(response, statusCode, {
        error: statusCode >= 500 ? "Internal server error" : error.message,
      });
    } catch (writeError) {
      console.error(writeError);
      response.destroy(writeError);
    }
  }
});

server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 15_000;

const discovery = createDiscoveryPublisher({
  enabled: config.discoveryEnabled,
  instanceId,
  name: config.siteName,
  host: process.env.DISCOVERY_HOST || "",
  interfaceAddress: process.env.DISCOVERY_INTERFACE || "",
  port: config.port,
  pairingEnabled: config.pairingEnabled,
  version: packageMetadata.version,
});

const boundAddress = await listenHttpServer(server, {
  port: config.port,
  host: process.env.HOST || "",
});
server.on("error", (error) => {
  console.error("HTTP server error:", error);
});
console.log(`Ambient Ops listening on ${formatListenOrigin(boundAddress.host, boundAddress.port)}`);
console.log(`Mode: ${config.demo ? "demo" : "live"}`);
discovery.start();
if (config.discoveryEnabled) {
  console.log(`Discovery: ${instanceId}._ambient-ops._tcp.local`);
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down`);
  sourcePollScheduler.cancel();
  if (sseBroadcastTimer) clearTimeout(sseBroadcastTimer);
  if (sseMatrixTimer) clearTimeout(sseMatrixTimer);
  clearInterval(sseHeartbeatTimer);
  clearInterval(machinePruneTimer);
  clearInterval(matrixPruneTimer);
  clearInterval(fleetHistoryTimer);
  clearInterval(haTimer);
  for (const client of [...sseClients]) {
    sseClients.delete(client);
    try {
      client.end();
      client.destroy();
    } catch { /* ignore */ }
  }
  pollUnifiSnmp?.close?.();
  server.close();
  server.closeIdleConnections?.();
  let shutdownTimer;
  try {
    await Promise.race([
      Promise.allSettled([store.flush(), pairingStore.flush(), discovery.stop()]),
      new Promise((resolve) => {
        shutdownTimer = setTimeout(resolve, 5000);
        shutdownTimer.unref?.();
      }),
    ]);
  } finally {
    if (shutdownTimer) clearTimeout(shutdownTimer);
    process.exit(0);
  }
}

async function recordFleetHistory() {
  const current = dashboard();
  await store.recordFleetHistory({
    at: current.generatedAt,
    tps: current.fleet.oneMinuteTps,
  });
  await store.recordDailySample({
    at: current.generatedAt,
    oneMinuteTps: current.fleet.oneMinuteTps,
    oneMinuteCachedInputTokens: current.fleet.oneMinuteCachedInputTokens,
    oneMinuteReasoningOutputTokens: current.fleet.oneMinuteReasoningOutputTokens,
    oneMinuteRequests: current.fleet.oneMinuteRequests,
    activeSessions: current.fleet.activeSessions,
  }, { timeZone: config.displayTimeZone });
  scheduleSseBroadcast();
}

function scheduleFleetHistorySample() {
  recordFleetHistory().catch((error) => {
    console.error("Failed to record fleet history", error);
  });
}

async function pruneStaleMachines() {
  const cutoff = new Date(Date.now() - config.staleAfterSeconds * 1000);
  const removed = await store.pruneMachines(cutoff);
  if (removed.length) console.log(`Retired inactive machines: ${removed.join(", ")}`);
}

async function reconcilePersistedPairedMachineIdentities() {
  const changed = reconcilePairedMachineIdentities(
    store.machines,
    (machineId) => pairingStore.pairedIdentity(machineId),
  );
  if (changed) await store.persist();
}

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

async function readJson(request, limit) {
  return (await readJsonBody(request, limit)).value;
}

async function readJsonBody(request, limit) {
  const declaredLength = request.headers["content-length"];
  if (declaredLength != null) {
    const expected = Number(declaredLength);
    if (!Number.isInteger(expected) || expected < 0) throw httpError(400, "Invalid Content-Length");
    if (expected > limit) throw httpError(413, "Payload too large");
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    length += bytes.length;
    if (length > limit) throw httpError(413, "Payload too large");
    chunks.push(bytes);
  }
  const raw = Buffer.concat(chunks, length);
  let parsed;
  try { parsed = JSON.parse(raw.toString("utf8")); } catch { throw httpError(400, "Invalid JSON"); }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw httpError(400, "JSON body must be an object");
  return { raw, value: parsed };
}

function readCachedStaticAsset(path, fileStat) {
  const cached = staticAssetCache.get(path);
  if (
    cached
    && cached.size === fileStat.size
    && cached.mtimeMs === fileStat.mtimeMs
    && cached.ino === fileStat.ino
  ) {
    staticAssetCache.delete(path);
    staticAssetCache.set(path, cached);
    return cached.body;
  }
  return null;
}

function writeCachedStaticAsset(path, fileStat, body) {
  if (body.length > MAX_STATIC_CACHE_BYTES) return;
  const existing = staticAssetCache.get(path);
  if (existing) {
    staticAssetCachedBytes = Math.max(0, staticAssetCachedBytes - existing.body.length);
    staticAssetCache.delete(path);
  }
  while (staticAssetCache.size > 0 && staticAssetCachedBytes + body.length > MAX_STATIC_CACHE_BYTES) {
    const oldestKey = staticAssetCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = staticAssetCache.get(oldestKey);
    staticAssetCachedBytes = Math.max(0, staticAssetCachedBytes - (evicted?.body.length || 0));
    staticAssetCache.delete(oldestKey);
  }
  staticAssetCache.set(path, {
    body,
    size: fileStat.size,
    mtimeMs: fileStat.mtimeMs,
    ino: fileStat.ino,
  });
  staticAssetCachedBytes += body.length;
}

async function serveApp(pathname, request, response, headOnly) {
  const requested = pathname === "/" || pathname.startsWith("/display/") ? "index.html" : pathname.slice(1);
  const relative = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, "");
  let path = join(dist, relative);
  let fileStat;
  try {
    fileStat = await stat(path);
    if (!fileStat.isFile()) throw new Error("not a file");
  } catch {
    path = join(dist, "index.html");
    fileStat = await stat(path);
  }
  const ext = extname(path);
  const etag = `W/"${fileStat.size.toString(16)}-${Math.trunc(fileStat.mtimeMs).toString(16)}"`;
  const headers = {
    ...securityHeaders(
      contentTypes.get(ext) || "application/octet-stream",
      staticAssetCacheControl(path === join(dist, "index.html") ? "index.html" : relative),
    ),
    etag,
  };
  if (request.headers["if-none-match"] === etag) {
    response.writeHead(304, headers);
    return response.end();
  }
  let body = readCachedStaticAsset(path, fileStat);
  if (!body) {
    body = await readFile(path);
    writeCachedStaticAsset(path, fileStat, body);
  }
  return sendBody(response, 200, body, {
    headers,
    headOnly,
  });
}

function json(response, statusCode, payload, extraHeaders = {}) {
  return sendBody(response, statusCode, JSON.stringify(payload), {
    headers: { ...responseHeaders("application/json; charset=utf-8"), ...extraHeaders },
  });
}

function text(response, statusCode, body, contentType) {
  return sendBody(response, statusCode, body, {
    headers: responseHeaders(contentType),
  });
}

function securityHeaders(contentType, cacheControl) {
  return {
    "content-type": contentType,
    "cache-control": cacheControl,
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "SAMEORIGIN",
  };
}

function responseHeaders(contentType) {
  return securityHeaders(contentType, "no-store");
}

function sameOriginApproval(request) {
  const origin = request.headers.origin;
  const host = request.headers.host;
  const fetchSite = request.headers["sec-fetch-site"];
  if (!origin || !host || (fetchSite && fetchSite !== "same-origin")) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function authorizedAgentRequest(request, machineId, pathname, body) {
  if (authorizedBearer(request.headers.authorization, config.pushToken)) {
    return true;
  }
  return config.pairingEnabled && pairingStore.authorizeRequest({
    machineId,
    method: request.method,
    pathname,
    body,
    authorization: request.headers.authorization || "",
    timestamp: request.headers["x-ambient-timestamp"],
    nonce: request.headers["x-ambient-nonce"],
    signature: request.headers["x-ambient-signature"],
  });
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function numberEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
}

function booleanEnv(name, fallback) {
  const value = process.env[name];
  return value == null ? fallback : ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function listEnv(name) {
  return String(process.env[name] || "").split(",").map((value) => value.trim()).filter(Boolean);
}

function secretEnv(name, keychainServiceName) {
  const value = process.env[name];
  if (value) return value;
  const secretFile = process.env[`${name}_FILE`];
  if (secretFile) {
    try {
      return readFileSync(secretFile, "utf8").trim();
    } catch {
      return "";
    }
  }
  const service = process.env[keychainServiceName];
  if (!service || process.platform !== "darwin") return "";
  const account = process.env.KEYCHAIN_ACCOUNT || process.env.USER;
  if (!account) return "";
  try {
    return execFileSync("/usr/bin/security", [
      "find-generic-password", "-a", account, "-s", service, "-w",
    ], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}
