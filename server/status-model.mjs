import {
  DEFAULT_V2_PET_HASH,
  DEFAULT_V2_PET_ID,
  DEFAULT_V2_PET_URL,
  LEGACY_PET_HASH,
  LEGACY_PET_ID,
  LEGACY_PET_URL,
} from "./pet-assets.mjs";

const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const PET_STATES = new Set(["idle", "running", "waiting", "review", "failed"]);
const OPL_FLEET_SCHEMA = "opl_fleet_agent_telemetry.v1";
const OPL_FLEET_PRODUCT = "OPL Fleet Agent";
const OPL_FLEET_AUTHORITY = "node_agent";
const OPL_FLEET_MODES = new Set(["local", "direct", "fleet"]);
const OPL_FLEET_CAPABILITIES = new Set([
  "node_local_observation",
  "node_local_doctor",
  "node_local_execution_constraints",
  "sanitized_execution_receipts",
  "local_codex_telemetry",
  "host_dashboard",
]);
const ALLOWED_HARNESS_KEYS = new Set([
  "codex",
  "antigravity",
  "claude",
  "gemini",
  "opencode",
  "cursor",
  "cromma_bees",
  "other",
]);

export const DEFAULT_FLEET_COMPANION = Object.freeze({
  id: DEFAULT_V2_PET_ID,
  displayName: "Ledger Owl",
  spriteVersionNumber: 2,
  assetHash: DEFAULT_V2_PET_HASH,
  assetUrl: DEFAULT_V2_PET_URL,
});

export function normalizeSnapshot(machineId, payload, receivedAt = new Date()) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new TypeError("Snapshot payload must be an object");
  }
  const oplFleet = payload.oplFleet === undefined
    ? null
    : normalizeOplFleet(machineId, payload);
  const strict = Boolean(oplFleet);
  const candidateGeneratedAt = new Date(payload.generatedAt || receivedAt);
  const futureLimit = receivedAt.valueOf() + 5 * 60 * 1000;
  const safeGeneratedAt = Number.isNaN(candidateGeneratedAt.valueOf()) || candidateGeneratedAt.valueOf() > futureLimit
    ? receivedAt
    : candidateGeneratedAt;
  const oneMinute = payload.oneMinute || {};
  const fiveMinutes = payload.fiveMinutes || {};

  return {
    machineId,
    machineName: String(payload.machineName || machineId).slice(0, 80),
    platform: String(payload.platform || "unknown").slice(0, 32),
    generatedAt: safeGeneratedAt.toISOString(),
    receivedAt: receivedAt.toISOString(),
    reportedStatus: ["live", "error"].includes(payload.status) ? payload.status : "live",
    error: payload.error ? String(payload.error).slice(0, 240) : null,
    oneMinute: normalizeWindow(oneMinute),
    fiveMinutes: normalizeWindow(fiveMinutes),
    activeSessions: Math.max(0, finite(payload.activeSessions)),
    cpuPercent: optionalPercent(payload.cpuPercent),
    memoryPercent: optionalPercent(payload.memoryPercent),
    network: normalizeHostNetwork(payload.network, safeGeneratedAt),
    pet: normalizePet(payload.pet, safeGeneratedAt),
    harnesses: normalizeHarnesses(payload.harnesses, strict),
    oplFleet,
  };
}

function normalizeOplFleet(machineId, payload) {
  if (payload.schemaVersion !== 3) {
    throw new TypeError("oplFleet snapshots must use schemaVersion 3");
  }
  const envelope = payload.oplFleet;
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    throw new TypeError("oplFleet must be an object");
  }
  if (envelope.schema !== OPL_FLEET_SCHEMA) {
    throw new TypeError("Unsupported oplFleet schema");
  }
  if (envelope.product !== OPL_FLEET_PRODUCT) {
    throw new TypeError("Unsupported oplFleet product");
  }
  if (envelope.stableNodeID !== machineId) {
    throw new TypeError("oplFleet stableNodeID must match the machine ID");
  }
  if (envelope.authority !== OPL_FLEET_AUTHORITY) {
    throw new TypeError("Unsupported oplFleet authority");
  }
  const agentVersion = String(envelope.agentVersion || "");
  if (agentVersion.length > 32 || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(agentVersion)) {
    throw new TypeError("oplFleet agentVersion must be a semantic version");
  }
  return {
    schema: OPL_FLEET_SCHEMA,
    product: OPL_FLEET_PRODUCT,
    stableNodeID: machineId,
    agentVersion,
    modes: normalizeKnownList(envelope.modes, OPL_FLEET_MODES, "oplFleet modes"),
    capabilities: normalizeKnownList(
      envelope.capabilities,
      OPL_FLEET_CAPABILITIES,
      "oplFleet capabilities",
    ),
    authority: OPL_FLEET_AUTHORITY,
  };
}

function normalizeKnownList(value, allowed, label) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new TypeError(`${label} must be a non-empty array`);
  }
  const normalized = [];
  for (const item of value) {
    if (typeof item !== "string" || !allowed.has(item)) {
      throw new TypeError(`${label} contains an unsupported value`);
    }
    if (normalized.includes(item)) {
      throw new TypeError(`${label} must not contain duplicates`);
    }
    normalized.push(item);
  }
  return normalized;
}

export function bindPairedIdentity(snapshot, identity) {
  if (!identity?.machineName) return snapshot;
  return {
    ...snapshot,
    machineName: String(identity.machineName).slice(0, 80),
  };
}

export function reconcilePairedMachineIdentities(machines, pairedIdentityForMachine) {
  let changed = false;
  for (const [machineId, snapshot] of machines) {
    const reconciled = bindPairedIdentity(snapshot, pairedIdentityForMachine(machineId));
    if (reconciled.machineName !== snapshot.machineName) {
      machines.set(machineId, reconciled);
      changed = true;
    }
  }
  return changed;
}

function normalizeWindow(window) {
  return {
    tps: Math.max(0, finite(window.tps)),
    inputTokens: Math.max(0, finite(window.inputTokens)),
    outputTokens: Math.max(0, finite(window.outputTokens)),
    cachedInputTokens: Math.max(0, finite(window.cachedInputTokens)),
    reasoningOutputTokens: Math.max(0, finite(window.reasoningOutputTokens)),
    requests: Math.max(0, finite(window.requests)),
  };
}

function optionalPercent(value) {
  if (value === null || value === undefined || value === "") return null;
  return Math.max(0, Math.min(100, finite(value, 0)));
}

function normalizeHarnesses(harnesses, strict = false) {
  if (harnesses === undefined || harnesses === null) return null;
  if (typeof harnesses !== "object" || Array.isArray(harnesses)) {
    if (strict) throw new TypeError("harnesses must be an object");
    return null;
  }
  const normalized = {};
  for (const [key, entry] of Object.entries(harnesses)) {
    if (!ALLOWED_HARNESS_KEYS.has(key)) {
      continue;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      if (strict) throw new TypeError(`harnesses.${key} must be an object`);
      continue;
    }
    normalized[key] = {
      tps: Math.max(0, finite(entry.tps)),
      activeSessions: Math.max(0, Math.round(finite(entry.activeSessions))),
      requests: Math.max(0, Math.round(finite(entry.requests))),
    };
  }
  return Object.keys(normalized).length ? normalized : null;
}

function normalizeHostNetwork(network, generatedAt) {
  if (!network || typeof network !== "object" || Array.isArray(network)) return null;
  const downloadMbps = optionalNumber(network.downloadMbps);
  const uploadMbps = optionalNumber(network.uploadMbps);
  if (downloadMbps === null && uploadMbps === null) return null;
  const candidate = new Date(network.sampledAt || network.updatedAt || generatedAt);
  const updatedAt = Number.isNaN(candidate.valueOf()) ? generatedAt : candidate.toISOString();
  return {
    status: "live",
    source: "host",
    downloadMbps,
    uploadMbps,
    clients: null,
    latencyMs: null,
    updatedAt,
    error: null,
  };
}

function optionalNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  return Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : null;
}

function normalizePet(pet, generatedAt) {
  if (!pet || typeof pet !== "object" || Array.isArray(pet)) return null;
  const id = String(pet.id || "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/.test(id)) return null;
  const state = PET_STATES.has(pet.state) ? pet.state : "idle";
  const candidateStateSince = new Date(pet.stateSince || generatedAt);
  const stateSince = Number.isNaN(candidateStateSince.valueOf())
    ? generatedAt
    : candidateStateSince;
  const assetHash = String(pet.assetHash || "").trim().toLowerCase();
  return {
    id,
    displayName: String(pet.displayName || id).slice(0, 80),
    spriteVersionNumber: Math.max(1, Math.trunc(finite(pet.spriteVersionNumber, 1))),
    assetHash: /^[a-f0-9]{64}$/.test(assetHash) ? assetHash : null,
    state,
    stateSince: stateSince.toISOString(),
  };
}

export function effectiveSnapshotTps(snapshot) {
  const direct = Math.max(0, finite(snapshot?.oneMinute?.tps));
  if (!snapshot?.harnesses || typeof snapshot.harnesses !== "object") return direct;
  let harnessSum = 0;
  for (const entry of Object.values(snapshot.harnesses)) {
    harnessSum += Math.max(0, finite(entry?.tps));
  }
  return Math.max(direct, harnessSum);
}

export function effectiveSnapshotSessions(snapshot) {
  const direct = Math.max(0, Math.round(finite(snapshot?.activeSessions)));
  if (!snapshot?.harnesses || typeof snapshot.harnesses !== "object") return direct;
  let harnessSum = 0;
  for (const entry of Object.values(snapshot.harnesses)) {
    harnessSum += Math.max(0, Math.round(finite(entry?.activeSessions)));
  }
  return Math.max(direct, harnessSum);
}

function bundledPetUrlFallback(pet) {
  if (!pet) return null;
  if (
    pet.id === DEFAULT_V2_PET_ID
    && (pet.assetHash === DEFAULT_V2_PET_HASH || (Number(pet.spriteVersionNumber) === 2 && !pet.assetHash))
  ) {
    return DEFAULT_V2_PET_URL;
  }
  if (pet.id === LEGACY_PET_ID && (!pet.assetHash || pet.assetHash === LEGACY_PET_HASH)) {
    return LEGACY_PET_URL;
  }
  return null;
}

function isLegacyDefaultPet(pet) {
  return Boolean(
    pet
    && pet.id === LEGACY_PET_ID
    && Number(pet.spriteVersionNumber) === 1
    && (!pet.assetHash || pet.assetHash === LEGACY_PET_HASH),
  );
}

function deriveHostPetState(snapshot, status) {
  if (status === "error") return "failed";
  if (status === "stale") return "waiting";
  const tps = effectiveSnapshotTps(snapshot);
  const sessions = effectiveSnapshotSessions(snapshot);
  const requests = Math.max(0, Math.round(finite(snapshot?.oneMinute?.requests)));
  return tps > 0 && (sessions > 0 || requests > 0) ? "running" : "idle";
}

export function freshness(snapshot, now, liveAfterSeconds, staleAfterSeconds) {
  if (snapshot.reportedStatus === "error") return { status: "error", ageSeconds: age(snapshot, now) };
  const ageSeconds = age(snapshot, now);
  if (ageSeconds <= liveAfterSeconds) return { status: "live", ageSeconds };
  if (ageSeconds <= staleAfterSeconds) return { status: "stale", ageSeconds };
  return { status: "error", ageSeconds };
}

function age(snapshot, now) {
  return Math.max(0, Math.round((now.valueOf() - new Date(snapshot.generatedAt).valueOf()) / 1000));
}

export function buildDashboard({
  machines,
  machineHistory = new Map(),
  machineNetworkHistory = new Map(),
  fleetHistory = [],
  daily = null,
  network,
  history,
  demo,
}, options = {}) {
  const now = options.now || new Date();
  const liveAfterSeconds = options.liveAfterSeconds || 30;
  const staleAfterSeconds = options.staleAfterSeconds || 300;
  const equipFleetCompanions = options.equipFleetCompanions !== false;
  const upgradeLegacyCompanions = Boolean(options.upgradeLegacyCompanions);

  const renderedMachines = [...machines.values()].map((snapshot) => {
    const current = freshness(snapshot, now, liveAfterSeconds, staleAfterSeconds);
    const totalInput = snapshot.oneMinute.inputTokens;
    const cachePercent = totalInput > 0
      ? Math.round((snapshot.oneMinute.cachedInputTokens / totalInput) * 100)
      : 0;

    let pet = null;
    if (snapshot.pet) {
      const projectedState = current.status === "live"
        ? snapshot.pet.state
        : current.status === "stale" ? "waiting" : "failed";
      // Strictly preserve every computer's own species & custom pet (e.g. Rabbit, Fox, custom Owl).
      // Only upgrade the exact factory-bundled v1 Ledger Owl hash to the v2 Ledger Owl sheet.
      if (upgradeLegacyCompanions && isLegacyDefaultPet(snapshot.pet)) {
        pet = {
          ...snapshot.pet,
          id: DEFAULT_FLEET_COMPANION.id,
          displayName: snapshot.pet.displayName || DEFAULT_FLEET_COMPANION.displayName,
          spriteVersionNumber: DEFAULT_FLEET_COMPANION.spriteVersionNumber,
          assetHash: DEFAULT_FLEET_COMPANION.assetHash,
          assetUrl: DEFAULT_FLEET_COMPANION.assetUrl,
          state: projectedState,
        };
      } else {
        pet = {
          ...snapshot.pet,
          assetUrl: options.petAssetUrl?.(snapshot.pet) || bundledPetUrlFallback(snapshot.pet),
          state: projectedState,
        };
      }
    } else if (equipFleetCompanions) {
      pet = {
        id: DEFAULT_FLEET_COMPANION.id,
        displayName: DEFAULT_FLEET_COMPANION.displayName,
        spriteVersionNumber: DEFAULT_FLEET_COMPANION.spriteVersionNumber,
        assetHash: DEFAULT_FLEET_COMPANION.assetHash,
        assetUrl: DEFAULT_FLEET_COMPANION.assetUrl,
        state: deriveHostPetState(snapshot, current.status),
        stateSince: snapshot.generatedAt,
      };
    }

    const hostNetworkHistory = historyForMachine(machineNetworkHistory, snapshot.machineId);
    const hostNetwork = snapshot.network
      ? { ...networkFreshness(snapshot.network, now, liveAfterSeconds, staleAfterSeconds), history: hostNetworkHistory }
      : { status: "unavailable", source: "host", downloadMbps: null, uploadMbps: null, history: [] };
    return {
      ...snapshot,
      ...current,
      cachePercent,
      pet,
      network: hostNetwork,
      tpsHistory: historyForMachine(machineHistory, snapshot.machineId),
    };
  })
    .filter((machine) => machine.ageSeconds <= staleAfterSeconds)
    .sort((a, b) => effectiveSnapshotTps(b) - effectiveSnapshotTps(a));

  const aggregateMachines = renderedMachines.filter((machine) => machine.status === "live");
  let oneMinuteTps = 0;
  let fiveMinuteTps = 0;
  let activeSessions = 0;
  let oneMinuteRequests = 0;
  let fiveMinuteRequests = 0;
  let oneMinuteInputTokens = 0;
  let oneMinuteCachedInputTokens = 0;
  let oneMinuteOutputTokens = 0;
  let oneMinuteReasoningOutputTokens = 0;
  let weightedCache = 0;
  let cacheWeight = 0;
  let cpuTotal = 0;
  let cpuReportedMachineCount = 0;
  let memoryTotal = 0;
  let memoryReportedMachineCount = 0;
  const harnessTotals = {};
  for (const machine of aggregateMachines) {
    oneMinuteTps += machine.oneMinute.tps;
    fiveMinuteTps += machine.fiveMinutes.tps;
    activeSessions += machine.activeSessions;
    oneMinuteRequests += Number(machine.oneMinute?.requests) || 0;
    fiveMinuteRequests += Number(machine.fiveMinutes?.requests) || 0;
    oneMinuteInputTokens += Number(machine.oneMinute?.inputTokens) || 0;
    oneMinuteCachedInputTokens += Number(machine.oneMinute?.cachedInputTokens) || 0;
    oneMinuteOutputTokens += Number(machine.oneMinute?.outputTokens) || 0;
    oneMinuteReasoningOutputTokens += Number(machine.oneMinute?.reasoningOutputTokens) || 0;
    const weight = Math.max(machine.oneMinute.inputTokens, 1);
    weightedCache += machine.cachePercent * weight;
    cacheWeight += weight;
    if (machine.cpuPercent !== null) {
      cpuTotal += machine.cpuPercent;
      cpuReportedMachineCount += 1;
    }
    if (machine.memoryPercent !== null) {
      memoryTotal += machine.memoryPercent;
      memoryReportedMachineCount += 1;
    }
    if (machine.harnesses && typeof machine.harnesses === "object") {
      for (const [key, entry] of Object.entries(machine.harnesses)) {
        if (!ALLOWED_HARNESS_KEYS.has(key) || !entry) continue;
        if (!harnessTotals[key]) {
          harnessTotals[key] = { tps: 0, activeSessions: 0, requests: 0 };
        }
        harnessTotals[key].tps += Math.max(0, finite(entry.tps));
        harnessTotals[key].activeSessions += Math.max(0, Math.round(finite(entry.activeSessions)));
        harnessTotals[key].requests += Math.max(0, Math.round(finite(entry.requests)));
      }
    }
  }

  const liveMachines = renderedMachines.filter((machine) => machine.status === "live").length;
  const workingMachines = aggregateMachines.filter((machine) => (
    effectiveSnapshotTps(machine) > 0 || effectiveSnapshotSessions(machine) > 0
  )).length;
  const staleMachines = renderedMachines.filter((machine) => machine.status === "stale").length;
  const codexStatus = liveMachines > 0 ? "live" : staleMachines > 0 ? "stale" : "error";
  const renderedNetwork = networkFreshness(network, now, liveAfterSeconds, staleAfterSeconds);
  const networkStatus = renderedNetwork.status;
  const harnesses = Object.keys(harnessTotals).length ? harnessTotals : null;

  const aggregate = {
    status: codexStatus,
    oneMinuteTps,
    fiveMinuteTps,
    oneMinuteRequests,
    fiveMinuteRequests,
    oneMinuteInputTokens,
    oneMinuteCachedInputTokens,
    oneMinuteOutputTokens,
    oneMinuteReasoningOutputTokens,
    cachePercent: cacheWeight ? Math.round(weightedCache / cacheWeight) : 0,
    activeSessions,
    cpuPercent: cpuReportedMachineCount ? Math.round(cpuTotal / cpuReportedMachineCount) : null,
    cpuReportedMachineCount,
    memoryPercent: memoryReportedMachineCount ? Math.round(memoryTotal / memoryReportedMachineCount) : null,
    memoryReportedMachineCount,
    machineCount: renderedMachines.length,
    liveMachineCount: liveMachines,
    staleMachineCount: staleMachines,
    workingMachineCount: workingMachines,
    harnesses,
    tpsHistory: Array.isArray(fleetHistory) ? fleetHistory : [],
  };

  const { tpsHistory: _codexTpsHistory, ...codexSummary } = aggregate;
  return {
    generatedAt: now.toISOString(),
    demo,
    overallStatus: networkStatus === "error" || codexStatus === "error" ? "error" : networkStatus === "stale" || codexStatus === "stale" ? "stale" : "live",
    network: { ...renderedNetwork, history },
    fleet: aggregate,
    codex: codexSummary,
    daily: daily || null,
    machines: renderedMachines,
  };
}

function historyForMachine(machineHistory, machineId) {
  const history = machineHistory instanceof Map
    ? machineHistory.get(machineId)
    : machineHistory?.[machineId];
  return Array.isArray(history) ? history : [];
}

export function buildHealthSummary({ machines, network }, options = {}) {
  const now = options.now || new Date();
  const liveAfterSeconds = options.liveAfterSeconds || 30;
  const staleAfterSeconds = options.staleAfterSeconds || 300;
  let machineCount = 0;
  let liveMachines = 0;
  let staleMachines = 0;
  for (const snapshot of machines.values()) {
    const current = freshness(snapshot, now, liveAfterSeconds, staleAfterSeconds);
    if (current.ageSeconds > staleAfterSeconds) continue;
    machineCount += 1;
    if (current.status === "live") liveMachines += 1;
    else if (current.status === "stale") staleMachines += 1;
  }
  const codexStatus = liveMachines > 0 ? "live" : staleMachines > 0 ? "stale" : "error";
  const networkStatus = networkFreshness(network, now, liveAfterSeconds, staleAfterSeconds).status;
  const overallStatus = networkStatus === "error" || codexStatus === "error"
    ? "error"
    : networkStatus === "stale" || codexStatus === "stale" ? "stale" : "live";
  return {
    overallStatus,
    networkStatus,
    codexStatus,
    machineCount,
  };
}

export function networkFreshness(network, now, liveAfterSeconds, staleAfterSeconds) {
  if (!network.updatedAt) return { ...network, status: network.status || "error", ageSeconds: null };
  const ageSeconds = Math.max(0, Math.round((now.valueOf() - new Date(network.updatedAt).valueOf()) / 1000));
  if (network.status === "error") return { ...network, status: "error", ageSeconds };
  if (network.status === "stale") {
    return { ...network, status: ageSeconds <= staleAfterSeconds ? "stale" : "error", ageSeconds };
  }
  const status = ageSeconds <= liveAfterSeconds ? "live" : ageSeconds <= staleAfterSeconds ? "stale" : "error";
  return { ...network, status, ageSeconds };
}
