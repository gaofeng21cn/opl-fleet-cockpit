import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  appendHistorySample,
  STATUS_HISTORY_RETENTION_MS,
  STATUS_HISTORY_SAMPLE_MS,
} from "../src/status-history.mjs";

const STREAK_IDLE_GAP_SECONDS = 600;
const HOUR_FORMATTERS = new Map();
const DATE_FORMATTERS = new Map();

export class StatusStore {
  constructor(dataDir, { networkPersistIntervalMs = 5000, persistIntervalMs = 0 } = {}) {
    this.dataDir = dataDir;
    this.path = join(dataDir, "state.json");
    this.machines = new Map();
    this.machineHistory = new Map();
    this.machineNetworkHistory = new Map();
    this.fleetHistory = [];
    this.network = { status: "error", source: "unconfigured", error: "UniFi is not configured" };
    this.networkHistory = [];
    this.dailyTelemetry = createEmptyDailyTelemetry(localDateKey(new Date(), "UTC"));
    this.persistChain = Promise.resolve();
    this.persistSequence = 0;
    this.revision = 0;
    this.persistIntervalMs = Math.max(0, Number(persistIntervalMs) || 0);
    this.networkPersistIntervalMs = Math.max(1, Number(networkPersistIntervalMs) || 5000);
    this.idlePersistIntervalMs = this.persistIntervalMs >= 5000
      ? Math.max(this.persistIntervalMs, 120_000)
      : (this.persistIntervalMs || this.networkPersistIntervalMs);
    this.persistTimer = null;
    this.persistScheduledDelayMs = 0;
    this.dirty = false;
  }

  bumpRevision() {
    this.revision = (this.revision + 1) >>> 0;
  }

  async load() {
    await mkdir(this.dataDir, { recursive: true });
    try {
      const saved = JSON.parse(await readFile(this.path, "utf8"));
      this.machines = new Map((saved.machines || []).map((machine) => [machine.machineId, machine]));
      this.machineHistory = new Map(
        Object.entries(saved.machineHistory || {}).map(([machineId, history]) => [
          machineId,
          Array.isArray(history) ? history.slice(-1_000) : [],
        ]),
      );
      this.machineNetworkHistory = new Map(
        Object.entries(saved.machineNetworkHistory || {}).map(([machineId, history]) => [
          machineId,
          Array.isArray(history) ? history.slice(-1_000) : [],
        ]),
      );
      this.fleetHistory = Array.isArray(saved.fleetHistory) ? saved.fleetHistory.slice(-1_000) : [];
      this.network = saved.network || this.network;
      this.networkHistory = (saved.networkHistory || []).slice(-300);
      if (saved.dailyTelemetry && typeof saved.dailyTelemetry === "object") {
        this.dailyTelemetry = normalizeDailyTelemetry(saved.dailyTelemetry);
      }
      this.bumpRevision();
    } catch (error) {
      if (error.code !== "ENOENT") console.warn("Unable to load persisted state:", error.message);
    }
  }

  setMachine(snapshot) {
    const isNewMachine = !this.machines.has(snapshot.machineId);
    this.machines.set(snapshot.machineId, snapshot);
    this.recordMachineHistory(snapshot);
    this.bumpRevision();
    return isNewMachine ? this.persist() : this.requestPersist();
  }

  async removeMachine(machineId) {
    if (!this.machines.delete(machineId)) return false;
    this.machineHistory.delete(machineId);
    this.machineNetworkHistory.delete(machineId);
    this.bumpRevision();
    await this.persist();
    return true;
  }

  async pruneMachines(before) {
    const cutoff = before.valueOf();
    const removed = [];
    for (const [machineId, snapshot] of this.machines) {
      const receivedAt = new Date(snapshot.receivedAt || snapshot.generatedAt).valueOf();
      if (!Number.isFinite(receivedAt) || receivedAt < cutoff) {
        this.machines.delete(machineId);
        this.machineHistory.delete(machineId);
        this.machineNetworkHistory.delete(machineId);
        removed.push(machineId);
      }
    }
    if (removed.length) {
      this.bumpRevision();
      await this.persist();
    }
    return removed;
  }

  setNetwork(network, { recordHistory = true } = {}) {
    const materiallyChanged = hasNetworkChangedMaterially(this.network, network);
    this.network = network;
    if (recordHistory && Number.isFinite(network.downloadMbps) && Number.isFinite(network.uploadMbps)) {
      this.networkHistory.push({
        at: network.updatedAt,
        downloadMbps: network.downloadMbps,
        uploadMbps: network.uploadMbps,
      });
      this.networkHistory = this.networkHistory.slice(-300);
    }
    this.bumpRevision();
    this.dirty = true;
    const delayMs = this.persistIntervalMs >= 5000 && !materiallyChanged
      ? this.idlePersistIntervalMs
      : (this.persistIntervalMs || this.networkPersistIntervalMs);
    this.schedulePersist(delayMs);
    return this.persistChain;
  }

  requestPersist() {
    if (this.persistIntervalMs <= 0) return this.persist();
    this.dirty = true;
    this.schedulePersist(this.persistIntervalMs);
    return this.persistChain;
  }

  async persist() {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
      this.persistScheduledDelayMs = 0;
    }
    this.dirty = false;
    const body = JSON.stringify({
      machines: [...this.machines.values()],
      machineHistory: Object.fromEntries(this.machineHistory),
      machineNetworkHistory: Object.fromEntries(this.machineNetworkHistory),
      fleetHistory: this.fleetHistory,
      dailyTelemetry: this.dailyTelemetry,
      network: this.network,
      networkHistory: this.networkHistory,
    });
    const sequence = ++this.persistSequence;
    this.persistChain = this.persistChain.catch(() => undefined).then(async () => {
      const temporary = `${this.path}.${process.pid}.${sequence}.tmp`;
      try {
        await writeFile(temporary, body, { mode: 0o600 });
        await rename(temporary, this.path);
      } catch (error) {
        await rm(temporary, { force: true }).catch(() => undefined);
        throw error;
      }
    });
    return this.persistChain;
  }

  flush() {
    return this.dirty ? this.persist() : this.persistChain;
  }

  schedulePersist(delayMs = this.networkPersistIntervalMs) {
    const effectiveDelay = Math.max(1, Number(delayMs) || this.networkPersistIntervalMs);
    if (this.persistTimer) {
      if (effectiveDelay >= this.persistScheduledDelayMs) return;
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.persistScheduledDelayMs = effectiveDelay;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistScheduledDelayMs = 0;
      if (!this.dirty) return;
      this.persist().catch((error) => {
        this.dirty = true;
        console.error("Failed to persist gateway state:", error?.message || error);
      });
    }, effectiveDelay);
    this.persistTimer.unref?.();
  }

  recordMachineHistory(snapshot) {
    const directTps = Math.max(0, Number(snapshot.oneMinute?.tps) || 0);
    let harnessSum = 0;
    if (snapshot.harnesses && typeof snapshot.harnesses === "object") {
      for (const entry of Object.values(snapshot.harnesses)) {
        harnessSum += Math.max(0, Number(entry?.tps) || 0);
      }
    }
    const history = appendHistorySample(
      this.machineHistory.get(snapshot.machineId),
      {
        at: snapshot.generatedAt,
        tps: Math.max(directTps, harnessSum),
      },
    );
    this.machineHistory.set(snapshot.machineId, history);
    if (snapshot.network) {
      const networkHistory = appendNetworkHistorySample(
        this.machineNetworkHistory.get(snapshot.machineId),
        {
          at: snapshot.network.updatedAt || snapshot.generatedAt,
          downloadMbps: snapshot.network.downloadMbps,
          uploadMbps: snapshot.network.uploadMbps,
        },
      );
      this.machineNetworkHistory.set(snapshot.machineId, networkHistory);
    }
  }

  recordFleetHistory(sample) {
    const prevIdleZero = this.fleetHistory.length > 0 && (Number(this.fleetHistory.at(-1)?.tps) || 0) === 0;
    this.fleetHistory = appendHistorySample(this.fleetHistory, sample, { sampleIntervalMs: 10_000 });
    this.bumpRevision();
    if (this.persistIntervalMs >= 5000 && prevIdleZero && (Number(sample?.tps) || 0) === 0) {
      this.dirty = true;
      this.schedulePersist(this.idlePersistIntervalMs);
      return this.persistChain;
    }
    return this.requestPersist();
  }

  recordDailySample(sample, { timeZone = "Asia/Shanghai" } = {}) {
    const atDate = new Date(sample?.at || Date.now());
    const atMs = atDate.valueOf();
    if (!Number.isFinite(atMs)) return this.persistChain;
    const atIso = atDate.toISOString();
    const dateKey = localDateKey(atDate, timeZone);
    let dailyStateChanged = false;
    if (this.dailyTelemetry.date !== dateKey) {
      this.dailyTelemetry = createEmptyDailyTelemetry(dateKey);
      dailyStateChanged = true;
    }
    const lastSampleMs = this.dailyTelemetry.lastSampleAt
      ? Date.parse(this.dailyTelemetry.lastSampleAt)
      : Number.NaN;
    if (Number.isFinite(lastSampleMs) && atMs < lastSampleMs) {
      return this.persistChain;
    }

    const dtSec = Number.isFinite(lastSampleMs)
      ? Math.max(0, Math.min(60, (atMs - lastSampleMs) / 1000))
      : 0;
    const tps = Math.max(0, Number(sample?.oneMinuteTps) || 0);
    const cachedInput = Math.max(0, Number(sample?.oneMinuteCachedInputTokens) || 0);
    const reasoningOutput = Math.max(0, Number(sample?.oneMinuteReasoningOutputTokens) || 0);
    const requests = Math.max(0, Number(sample?.oneMinuteRequests) || 0);
    const activeSessions = Math.max(0, Number(sample?.activeSessions) || 0);

    if (dtSec > 0 && (tps > 0 || cachedInput > 0 || reasoningOutput > 0 || requests > 0)) {
      const hour = localHourIndex(atDate, timeZone);
      const bucketTokens = tps * dtSec;
      this.dailyTelemetry.hourlyTokens[hour] = (this.dailyTelemetry.hourlyTokens[hour] || 0) + bucketTokens;
      this.dailyTelemetry.totalTokens += bucketTokens;
      this.dailyTelemetry.cachedTokens += (cachedInput / 60) * dtSec;
      this.dailyTelemetry.reasoningTokens += (reasoningOutput / 60) * dtSec;
      this.dailyTelemetry.totalRequests += (requests / 60) * dtSec;
      dailyStateChanged = true;
    }
    if (tps > this.dailyTelemetry.peakOneMinuteTps) {
      this.dailyTelemetry.peakOneMinuteTps = tps;
      this.dailyTelemetry.peakAt = atIso;
      dailyStateChanged = true;
    }

    const working = tps > 0.005 || activeSessions > 0;
    const lastActiveMs = this.dailyTelemetry.lastActiveAt
      ? Date.parse(this.dailyTelemetry.lastActiveAt)
      : Number.NaN;
    if (working) {
      this.dailyTelemetry.activeSeconds += dtSec;
      if (Number.isFinite(lastActiveMs) && (atMs - lastActiveMs) / 1000 <= STREAK_IDLE_GAP_SECONDS) {
        this.dailyTelemetry.currentStreakSeconds += dtSec;
      } else {
        this.dailyTelemetry.currentStreakSeconds = 0;
      }
      this.dailyTelemetry.longestStreakSeconds = Math.max(
        this.dailyTelemetry.longestStreakSeconds,
        this.dailyTelemetry.currentStreakSeconds,
      );
      this.dailyTelemetry.lastActiveAt = atIso;
      dailyStateChanged = true;
    } else if (Number.isFinite(lastActiveMs) && (atMs - lastActiveMs) / 1000 > STREAK_IDLE_GAP_SECONDS && this.dailyTelemetry.currentStreakSeconds !== 0) {
      this.dailyTelemetry.currentStreakSeconds = 0;
      dailyStateChanged = true;
    }

    this.dailyTelemetry.lastSampleAt = atIso;
    this.bumpRevision();
    if (this.persistIntervalMs >= 5000 && !dailyStateChanged) {
      return this.persistChain;
    }
    return this.requestPersist();
  }

  getDailyTelemetry(timeZone = "Asia/Shanghai", now = new Date()) {
    const dateKey = localDateKey(now, timeZone);
    const source = this.dailyTelemetry.date === dateKey
      ? this.dailyTelemetry
      : createEmptyDailyTelemetry(dateKey);
    const totalTokens = Math.round(source.totalTokens);
    const cachedTokens = Math.round(source.cachedTokens);
    const reasoningTokens = Math.round(source.reasoningTokens);
    const totalRequests = Math.round(source.totalRequests);
    const cacheSavingsPercent = totalTokens > 0
      ? Math.min(100, Math.round((cachedTokens / totalTokens) * 100))
      : 0;
    return {
      date: source.date,
      totalTokens,
      cachedTokens,
      reasoningTokens,
      totalRequests,
      peakOneMinuteTps: Number(source.peakOneMinuteTps.toFixed(1)),
      peakAt: source.peakAt,
      activeSeconds: Math.round(source.activeSeconds),
      currentStreakSeconds: Math.round(source.currentStreakSeconds),
      longestStreakSeconds: Math.round(source.longestStreakSeconds),
      cacheSavingsPercent,
      hourlyTokens: normalizeHourlyTokens(source.hourlyTokens).map((v) => Math.round(v)),
    };
  }
}

function createEmptyDailyTelemetry(date) {
  return {
    date: String(date || localDateKey(new Date(), "UTC")),
    totalTokens: 0,
    cachedTokens: 0,
    reasoningTokens: 0,
    totalRequests: 0,
    peakOneMinuteTps: 0,
    peakAt: null,
    activeSeconds: 0,
    currentStreakSeconds: 0,
    longestStreakSeconds: 0,
    lastActiveAt: null,
    lastSampleAt: null,
    hourlyTokens: Array.from({ length: 24 }, () => 0),
  };
}

function normalizeHourlyTokens(raw) {
  return Array.from({ length: 24 }, (_, hour) => (
    Array.isArray(raw) ? Math.max(0, Number(raw[hour]) || 0) : 0
  ));
}

function normalizeDailyTelemetry(raw) {
  const empty = createEmptyDailyTelemetry(typeof raw.date === "string" ? raw.date : localDateKey(new Date(), "UTC"));
  return {
    date: empty.date,
    totalTokens: Math.max(0, Number(raw.totalTokens) || 0),
    cachedTokens: Math.max(0, Number(raw.cachedTokens) || 0),
    reasoningTokens: Math.max(0, Number(raw.reasoningTokens) || 0),
    totalRequests: Math.max(0, Number(raw.totalRequests) || 0),
    peakOneMinuteTps: Math.max(0, Number(raw.peakOneMinuteTps) || 0),
    peakAt: typeof raw.peakAt === "string" ? raw.peakAt : null,
    activeSeconds: Math.max(0, Number(raw.activeSeconds) || 0),
    currentStreakSeconds: Math.max(0, Number(raw.currentStreakSeconds) || 0),
    longestStreakSeconds: Math.max(0, Number(raw.longestStreakSeconds) || 0),
    lastActiveAt: typeof raw.lastActiveAt === "string" ? raw.lastActiveAt : null,
    lastSampleAt: typeof raw.lastSampleAt === "string" ? raw.lastSampleAt : null,
    hourlyTokens: normalizeHourlyTokens(raw.hourlyTokens),
  };
}

function getHourFormatter(timeZone) {
  let fmt = HOUR_FORMATTERS.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      hour12: false,
    });
    if (HOUR_FORMATTERS.size >= 16) HOUR_FORMATTERS.clear();
    HOUR_FORMATTERS.set(timeZone, fmt);
  }
  return fmt;
}

function getDateFormatter(timeZone) {
  let fmt = DATE_FORMATTERS.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    if (DATE_FORMATTERS.size >= 16) DATE_FORMATTERS.clear();
    DATE_FORMATTERS.set(timeZone, fmt);
  }
  return fmt;
}

function localHourIndex(date, timeZone = "UTC") {
  const safeDate = date instanceof Date && Number.isFinite(date.valueOf()) ? date : new Date();
  try {
    const raw = getHourFormatter(timeZone).format(safeDate);
    const parsed = Number.parseInt(raw, 10);
    if (Number.isFinite(parsed)) return ((parsed % 24) + 24) % 24;
  } catch {
    // Fallback to UTC hour below
  }
  return safeDate.getUTCHours();
}

function localDateKey(date, timeZone = "UTC") {
  const safeDate = date instanceof Date && Number.isFinite(date.valueOf()) ? date : new Date();
  try {
    return getDateFormatter(timeZone).format(safeDate);
  } catch {
    return safeDate.toISOString().slice(0, 10);
  }
}

function hasNetworkChangedMaterially(previous, next) {
  if (!previous || !next) return true;
  if (previous.status !== next.status || previous.source !== next.source || previous.error !== next.error) {
    return true;
  }
  if ((previous.clients ?? null) !== (next.clients ?? null) || (previous.latencyMs ?? null) !== (next.latencyMs ?? null)) {
    return true;
  }
  const downDelta = Math.abs((Number(previous.downloadMbps) || 0) - (Number(next.downloadMbps) || 0));
  const upDelta = Math.abs((Number(previous.uploadMbps) || 0) - (Number(next.uploadMbps) || 0));
  return downDelta >= 0.05 || upDelta >= 0.05;
}

function appendNetworkHistorySample(history, sample) {
  const sampleAt = new Date(sample?.at).valueOf();
  if (!Number.isFinite(sampleAt)) return Array.isArray(history) ? history : [];
  const cutoff = sampleAt - STATUS_HISTORY_RETENTION_MS;
  const retained = (Array.isArray(history) ? history : []).filter((entry) => {
    const at = new Date(entry?.at).valueOf();
    return Number.isFinite(at) && at >= cutoff && at <= sampleAt;
  });
  const normalized = {
    at: new Date(sampleAt).toISOString(),
    downloadMbps: Math.max(0, Number(sample?.downloadMbps) || 0),
    uploadMbps: Math.max(0, Number(sample?.uploadMbps) || 0),
  };
  const last = retained.at(-1);
  if (!last) return [normalized];
  const lastAt = new Date(last.at).valueOf();
  if (sampleAt < lastAt) return retained;
  if (sampleAt - lastAt < STATUS_HISTORY_SAMPLE_MS) {
    return [...retained.slice(0, -1), { ...normalized, at: last.at }];
  }
  return [...retained, normalized].slice(-1_000);
}
