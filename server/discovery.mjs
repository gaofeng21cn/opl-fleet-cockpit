import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { hostname as systemHostname, networkInterfaces as systemNetworkInterfaces } from "node:os";
import { Bonjour } from "bonjour-service";

export const DISCOVERY_SERVICE_TYPE = "ambient-ops";
export const DISCOVERY_PROTOCOL_VERSION = "1";
export const DEFAULT_REANNOUNCE_INTERVAL_MS = 60_000;

export async function resolveInstanceId(dataDir, configuredId = "") {
  const explicit = normalizeInstanceId(configuredId);
  if (explicit) return explicit;

  const path = new URL("instance-id", `file://${dataDir.replace(/\/?$/, "/")}`);
  try {
    const persisted = normalizeInstanceId(await readFile(path, "utf8"));
    if (persisted) return persisted;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const generated = `ao-${createHash("sha256")
    .update(randomUUID())
    .digest("hex")
    .slice(0, 16)}`;
  await writeFile(path, `${generated}\n`, { mode: 0o600 });
  return generated;
}

export function createDiscoveryPublisher({
  enabled = true,
  instanceId,
  name,
  host,
  port,
  displayPath = "/display/overview",
  apiPath = "/api/v1/status",
  pairingEnabled = true,
  version = "0.1.5",
  interfaceAddress = "",
  bonjour = null,
  onError = defaultDiscoveryErrorHandler,
  stopTimeoutMs = 2000,
  reannounceIntervalMs = DEFAULT_REANNOUNCE_INTERVAL_MS,
}) {
  let service = null;
  let client = bonjour;
  let mdnsListeners = null;
  let reannounceTimer = null;
  const handleError = typeof onError === "function" ? onError : defaultDiscoveryErrorHandler;

  function detachAuxiliaryHandlers() {
    if (reannounceTimer) {
      clearInterval(reannounceTimer);
      reannounceTimer = null;
    }
    if (mdnsListeners) {
      const { mdns, onMdnsError, onUnicastQuery } = mdnsListeners;
      mdns.removeListener?.("error", onMdnsError);
      mdns.removeListener?.("query", onUnicastQuery);
      mdnsListeners = null;
    }
  }

  return {
    start() {
      if (!enabled || service) return;
      const discoveryAddress = resolveDiscoveryInterface(interfaceAddress);
      if (!client) {
        // Linux must receive queries sent to the multicast group, not only
        // datagrams addressed to this interface's unicast IP.
        client = new Bonjour(
          discoveryAddress
            ? { bind: "0.0.0.0", interface: discoveryAddress }
            : {},
          handleError,
        );
      }
      service = client.publish({
        name: String(name || "Ambient Ops").slice(0, 63),
        host: normalizeDiscoveryHost(host),
        type: DISCOVERY_SERVICE_TYPE,
        protocol: "tcp",
        port,
        txt: {
          id: instanceId,
          name: String(name || "Ambient Ops").slice(0, 80),
          path: normalizePath(displayPath, "/display/overview"),
          api: normalizePath(apiPath, "/api/v1/status"),
          protocol: DISCOVERY_PROTOCOL_VERSION,
          pairing: pairingEnabled ? "1" : "0",
          version: String(version).slice(0, 32),
        },
      });
      if (discoveryAddress) {
        restrictDiscoveryRecords(service, discoveryAddress);
      }

      const mdns = client?.server?.mdns;
      if (mdns && !mdnsListeners && typeof mdns.on === "function") {
        const onMdnsError = (err) => handleError(err);
        const onUnicastQuery = (query, rinfo) => {
          respondUnicastToSolicitedQuery({
            mdns,
            service,
            query,
            rinfo,
            onError: handleError,
          });
        };
        mdns.on("error", onMdnsError);
        mdns.on("query", onUnicastQuery);
        mdnsListeners = { mdns, onMdnsError, onUnicastQuery };
      }

      const interval = Number(reannounceIntervalMs);
      if (mdns && typeof mdns.respond === "function" && Number.isFinite(interval) && interval > 0) {
        reannounceTimer = setInterval(() => {
          if (!service || service.destroyed || typeof service.records !== "function") return;
          const records = service.records();
          if (!Array.isArray(records) || records.length === 0) return;
          try {
            mdns.respond(records, (err) => {
              if (err) handleError(err);
            });
          } catch (error) {
            handleError(error);
          }
        }, interval);
        reannounceTimer.unref?.();
      }
    },
    async stop() {
      detachAuxiliaryHandlers();
      try {
        service?.stop?.();
      } catch (error) {
        handleError(error);
      }
      service = null;
      if (!client) return;
      const activeClient = client;
      client = null;
      try {
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(finish, Math.max(1, Number(stopTimeoutMs) || 2000));
          try {
            activeClient.unpublishAll(finish);
          } catch (error) {
            handleError(error);
            finish();
          }
        });
      } finally {
        try {
          activeClient.destroy();
        } catch (error) {
          handleError(error);
        }
      }
    },
  };
}

export function respondUnicastToSolicitedQuery({
  mdns,
  service,
  query,
  rinfo,
  onError = defaultDiscoveryErrorHandler,
}) {
  if (!mdns || typeof mdns.respond !== "function") return false;
  if (!service || typeof service.records !== "function") return false;
  if (!rinfo || !rinfo.address || !Number.isInteger(rinfo.port) || rinfo.port <= 0) return false;
  const questions = Array.isArray(query?.questions) ? query.questions : [];
  if (questions.length === 0) return false;

  const isLegacyUnicast = rinfo.port !== 5353;
  const relevantQuestions = isLegacyUnicast
    ? questions
    : questions.filter((question) => question?.qu === true);
  if (relevantQuestions.length === 0) return false;

  const allRecords = service.records();
  if (!Array.isArray(allRecords) || allRecords.length === 0) return false;

  const answers = [];
  const additionals = [];
  const seenAnswers = new Set();
  const seenAdditionals = new Set();

  const recordKey = (record) =>
    `${record.type}:${canonicalDnsName(record.name)}:${typeof record.data === "string" ? record.data : JSON.stringify(record.data)}`;
  const adjustTtl = (record) =>
    isLegacyUnicast
      ? { ...record, ttl: Math.min(Number(record.ttl) || 120, 10) }
      : record;

  for (const question of relevantQuestions) {
    const qName = canonicalDnsName(question?.name);
    const qType = String(question?.type || "").toUpperCase();
    if (!qName || !qType) continue;

    for (const record of allRecords) {
      if (canonicalDnsName(record.name) !== qName) continue;
      if (qType !== "ANY" && String(record.type).toUpperCase() !== qType) continue;
      const key = recordKey(record);
      if (!seenAnswers.has(key)) {
        seenAnswers.add(key);
        answers.push(adjustTtl(record));
      }
    }
  }

  if (answers.length === 0) return false;

  const pushAdditional = (record) => {
    const key = recordKey(record);
    if (seenAnswers.has(key) || seenAdditionals.has(key)) return;
    seenAdditionals.add(key);
    additionals.push(adjustTtl(record));
  };

  for (const answer of answers) {
    if (answer.type === "PTR" && typeof answer.data === "string") {
      const targetFqdn = canonicalDnsName(answer.data);
      for (const rec of allRecords) {
        if ((rec.type === "SRV" || rec.type === "TXT") && canonicalDnsName(rec.name) === targetFqdn) {
          pushAdditional(rec);
        }
      }
    }
  }

  for (const srv of [...answers, ...additionals]) {
    if (srv.type === "SRV" && srv.data?.target) {
      const hostTarget = canonicalDnsName(srv.data.target);
      for (const rec of allRecords) {
        if ((rec.type === "A" || rec.type === "AAAA") && canonicalDnsName(rec.name) === hostTarget) {
          pushAdditional(rec);
        }
      }
    }
  }

  try {
    const packet = {
      id: isLegacyUnicast && Number.isInteger(query?.id) ? query.id : 0,
      answers,
      additionals,
    };
    mdns.respond(packet, rinfo, (err) => {
      if (err) onError(err);
    });
    return true;
  } catch (error) {
    onError(error);
    return false;
  }
}

function canonicalDnsName(value) {
  return String(value || "").trim().replace(/\.+$/, "").toLowerCase();
}

function defaultDiscoveryErrorHandler(error) {
  console.warn("Discovery error:", error?.message || error);
}

export function normalizeDiscoveryHost(value, fallback = systemHostname()) {
  const explicitHost = validDiscoveryHost(value);
  const fallbackHost = validDiscoveryHost(fallback);
  const safeHost = explicitHost || fallbackHost || "ambient-ops";
  return safeHost.toLowerCase().endsWith(".local") ? safeHost : `${safeHost}.local`;
}

function validDiscoveryHost(value) {
  const candidate = String(value || "").trim().replace(/\.+$/, "");
  const labels = candidate.split(".");
  return labels.every(
    (label) => label.length > 0
      && label.length <= 63
      && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
  ) ? candidate : "";
}

export function normalizeInstanceId(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{0,79}$/.test(normalized) ? normalized : "";
}

export function resolveDiscoveryInterface(value = "", interfaces = systemNetworkInterfaces()) {
  const configured = String(value || "").trim();
  if (configured) {
    const addresses = Object.values(interfaces).flatMap((entries) => entries || []);
    return addresses.some((entry) =>
      entry.address === configured
      && !entry.internal
      && (entry.family === "IPv4" || entry.family === 4))
      ? configured
      : "";
  }

  return Object.entries(interfaces)
    .filter(([name]) => !isVirtualInterface(name))
    .flatMap(([, entries]) => entries || [])
    .find((entry) =>
      !entry.internal
      && (entry.family === "IPv4" || entry.family === 4)
      && !entry.address.startsWith("169.254."))
    ?.address || "";
}

export function restrictDiscoveryRecords(service, address) {
  if (!service || typeof service.records !== "function" || !address) return service;
  const records = service.records.bind(service);
  service.records = () => records().filter((record) =>
    record.type !== "A" && record.type !== "AAAA" || record.data === address);
  return service;
}

function normalizePath(value, fallback) {
  const path = String(value || fallback).trim();
  return path.startsWith("/") ? path.slice(0, 160) : fallback;
}

function isVirtualInterface(name) {
  return /^(?:br-|docker|veth|virbr|tailscale|tun|tap)/i.test(name);
}
