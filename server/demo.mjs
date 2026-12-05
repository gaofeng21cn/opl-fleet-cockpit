import { DEFAULT_V2_PET_HASH } from "./pet-assets.mjs";
import { normalizeSnapshot } from "./status-model.mjs";

const machineSeeds = [
  {
    id: "primary-laptop",
    name: "Primary Laptop",
    platform: "macOS",
    base: 1285,
    sessions: 7,
    downloadMbps: 342,
    uploadMbps: 48,
    explicitPet: true,
    harnesses: {
      codex: { ratio: 0.58, sessions: 3, requests: 8 },
      antigravity: { ratio: 0.28, sessions: 2, requests: 4 },
      cromma_bees: { ratio: 0.14, sessions: 2, requests: 2 },
    },
  },
  {
    id: "workstation",
    name: "Workstation",
    platform: "Windows",
    base: 1012,
    sessions: 5,
    downloadMbps: 215,
    uploadMbps: 34,
    explicitPet: false,
    harnesses: {
      codex: { ratio: 0.72, sessions: 3, requests: 7 },
      claude: { ratio: 0.28, sessions: 2, requests: 5 },
    },
  },
  {
    id: "studio-desktop",
    name: "Studio Desktop",
    platform: "macOS",
    base: 545,
    sessions: 2,
    stale: true,
    downloadMbps: 28,
    uploadMbps: 6,
    explicitPet: false,
    harnesses: {
      codex: { ratio: 0.65, sessions: 1, requests: 5 },
      antigravity: { ratio: 0.35, sessions: 1, requests: 3 },
    },
  },
];

export function updateDemo(store, tick = Date.now(), timeZone = "Asia/Shanghai") {
  const phase = tick / 5800;
  const downloadMbps = 680 + Math.sin(phase) * 165 + Math.sin(phase * 2.7) * 75;
  const uploadMbps = 115 + Math.cos(phase * 1.4) * 32 + Math.sin(phase * 3.2) * 14;
  store.network = {
    status: "live",
    source: "demo",
    downloadMbps: Math.max(0, downloadMbps),
    uploadMbps: Math.max(0, uploadMbps),
    clients: 63,
    latencyMs: 8,
    updatedAt: new Date(tick).toISOString(),
    error: null,
  };
  if (store.networkHistory.length < 10) {
    store.networkHistory = Array.from({ length: 48 }, (_, index) => {
      const sampleTime = tick - (48 - index) * 2_000;
      const p = sampleTime / 5800;
      return {
        at: new Date(sampleTime).toISOString(),
        downloadMbps: Math.max(20, 680 + Math.sin(p) * 165 + Math.sin(p * 2.7) * 75),
        uploadMbps: Math.max(5, 115 + Math.cos(p * 1.4) * 32 + Math.sin(p * 3.2) * 14),
      };
    });
  } else {
    store.networkHistory.push({
      at: store.network.updatedAt,
      downloadMbps: store.network.downloadMbps,
      uploadMbps: store.network.uploadMbps,
    });
    store.networkHistory = store.networkHistory.slice(-120);
  }

  if (store.fleetHistory.length < 10) {
    store.fleetHistory = Array.from({ length: 28 }, (_, index) => {
      const sampleTime = tick - (28 - index) * 10_000;
      const p = sampleTime / 5800;
      const tps = 2297 + Math.sin(p * 1.2) * 340 + Math.cos(p * 0.7) * 180;
      return { at: new Date(sampleTime).toISOString(), tps: Math.max(0, tps) };
    });
  }

  let liveTps = 0;
  let liveCachedInput = 0;
  let liveReasoningOut = 0;
  let liveRequests = 0;
  let liveSessions = 0;

  machineSeeds.forEach((seed, index) => {
    const pulse = Math.sin(phase * (1.2 + index * 0.16) + index) * seed.base * 0.08;
    const tps = Math.max(0, seed.base + pulse);
    const generatedAt = new Date(tick - (seed.stale ? 122_000 : index * 1_800));
    const inputTokens = 100_000 + index * 34_000;
    const outputTokens = 19_000 + index * 6_000;
    const cachedInputTokens = (86 - index * 4) * 1000;
    const reasoningOutputTokens = 4200 + index * 900;
    const requests = 14 - index * 2;
    const harnesses = Object.fromEntries(
      Object.entries(seed.harnesses).map(([key, spec]) => [
        key,
        {
          tps: Number((tps * spec.ratio).toFixed(1)),
          activeSessions: spec.sessions,
          requests: spec.requests,
        },
      ]),
    );
    const snapshot = normalizeSnapshot(seed.id, {
      machineName: seed.name,
      platform: seed.platform,
      generatedAt,
      oneMinute: {
        tps,
        inputTokens,
        outputTokens,
        cachedInputTokens,
        reasoningOutputTokens,
        requests,
      },
      fiveMinutes: { tps: seed.base * 0.93 + pulse * 0.4, requests: requests * 4 },
      activeSessions: seed.sessions,
      cpuPercent: Math.max(18, Math.min(97, 34 + seed.base / 18 + Math.sin(phase * 1.6 + index) * 8)),
      memoryPercent: Math.max(22, Math.min(92, 38 + index * 10 + Math.cos(phase * 1.2) * 4)),
      network: {
        downloadMbps: Math.max(1, seed.downloadMbps + Math.sin(phase + index) * 28),
        uploadMbps: Math.max(0.5, seed.uploadMbps + Math.cos(phase + index) * 6),
        sampledAt: generatedAt,
      },
      pet: seed.explicitPet
        ? {
            id: "ledger-owl",
            displayName: "Ledger Owl",
            spriteVersionNumber: 2,
            assetHash: DEFAULT_V2_PET_HASH,
            state: seed.stale ? "waiting" : "running",
            stateSince: generatedAt,
          }
        : null,
      harnesses,
    }, new Date(tick));
    store.machines.set(seed.id, snapshot);
    store.recordMachineHistory(snapshot);
    if (!seed.stale) {
      liveTps += tps;
      liveCachedInput += cachedInputTokens;
      liveReasoningOut += reasoningOutputTokens;
      liveRequests += requests;
      liveSessions += seed.sessions;
    }
  });

  if (store.dailyTelemetry && store.dailyTelemetry.totalTokens === 0 && store.dailyTelemetry.peakOneMinuteTps === 0) {
    const nowDate = new Date(tick);
    const dateKey = store.getDailyTelemetry(timeZone, nowDate).date;
    const currentHour = Number.parseInt(
      new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hour12: false }).format(nowDate),
      10,
    ) % 24;
    const hourlyTokens = Array.from({ length: 24 }, (_, hour) => {
      if (hour > currentHour) return 0;
      const workdayBoost = hour >= 9 && hour <= 22 ? 1 : 0.28;
      const wave = 0.45 + 0.55 * Math.abs(Math.sin((hour + 1) * 0.72));
      return Math.round(1_250_000 * workdayBoost * wave);
    });
    store.dailyTelemetry = {
      ...store.dailyTelemetry,
      date: dateKey,
      totalTokens: 18_420_000,
      cachedTokens: 13_980_000,
      reasoningTokens: 1_140_000,
      totalRequests: 486,
      peakOneMinuteTps: 3_420,
      peakAt: new Date(tick - 1_800_000).toISOString(),
      activeSeconds: 11_400,
      currentStreakSeconds: 2_340,
      longestStreakSeconds: 5_400,
      lastActiveAt: nowDate.toISOString(),
      lastSampleAt: new Date(tick - 1_000).toISOString(),
      hourlyTokens,
    };
  }
  store.recordDailySample({
    at: new Date(tick).toISOString(),
    oneMinuteTps: liveTps,
    oneMinuteCachedInputTokens: liveCachedInput,
    oneMinuteReasoningOutputTokens: liveReasoningOut,
    oneMinuteRequests: liveRequests,
    activeSessions: liveSessions,
  }, { timeZone });
  store.bumpRevision?.();
}
