import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  AudioLines,
  Bird,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Eye,
  Flame,
  Gauge,
  Laptop,
  Maximize2,
  Monitor,
  Moon,
  Network,
  Palette,
  PanelTopClose,
  Pause,
  Pin,
  Play,
  Radio,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Terminal,
  Volume2,
  VolumeX,
  WifiOff,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import {
  DOT_FONT_5X7,
  buildHourlyStripBuckets,
  formatPeakClock,
  resolvePetStatusBubble,
} from "./chrono-dot-matrix.mjs";
import {
  petAnimationForState,
  petSpriteGrid,
  petSpriteKey,
  resolveDisplayMachineSelection,
  resolveDisplayPet,
  resolvePetPuppetPresentation,
  selectDisplayMachine,
  selectedMachineIdForFollowMode,
  shouldReducePetMotion,
} from "./pet-display.mjs";
import {
  buildNaturalPetTimeline,
  computeSafePatrolRadius,
  computeSpriteCellStabilization,
  effectiveHostSessions,
  effectiveHostTps,
  normalizePetTimelineState,
  resolveEffectivePetAct,
  sampleNaturalPetMotion,
} from "./pet-motion.mjs";
import { PetPuppetStage } from "./PetPuppetStage.jsx";
import { fetchWithTimeout } from "./http.mjs";
import {
  connectionAfterFailure,
  displayConnectionConfiguration,
  eventsEndpointForStatus,
  resolveStatusAssetURLs,
} from "./status-connection.mjs";
import {
  appendHistorySample,
  mergeHistorySamples,
} from "./status-history.mjs";
import {
  fleetLoadPresentation,
  fleetMachineVisual,
  machineLoadPresentation,
} from "./load-model.mjs";
import { shouldReduceKioskMotion } from "./kiosk-motion.mjs";
import {
  defaultVibeSkinForTheme,
  harnessPresentation,
  nextThemeId,
  normalizeThemeId,
  THEME_ORDER,
  THEMES,
  themeCanvasPalette,
} from "./themes.mjs";
import {
  buildTickerEntry,
  burnInShiftOffset,
  countActiveLiveCliPanes,
  decideDirectorView,
  findAttentionMachine,
  recommendedKioskBrightness,
  resolveDefaultAutoStandby,
  resolveInitialView,
  shouldAllowSwipeNavigation,
  VIEW_LABELS,
  VIEWS,
} from "./desk-director.mjs";
import {
  nextVibeSkin,
  normalizeVibeSkin,
  paintPetPedestal,
  paintVibeStage,
  VIBE_SKIN_LABELS,
  VIBE_SKINS,
} from "./vibe-stages.mjs";
import { OscilloscopeCanvas } from "./OscilloscopeCanvas.jsx";
import { GeekAudioEngine } from "./geek-audio.mjs";
import { MatrixCockpitView } from "./MatrixCockpitView.jsx";

const FLEET_COCKPIT_NAME = "OPL Fleet Cockpit";
const FLEET_GATEWAY_NAME = "OPL Fleet Telemetry Gateway";
const FLEET_AGENT_NAME = "OPL Fleet Agent";
const CONNECTION_STALE_GRACE_MS = 5_000;
const STATUS_CACHE_PERSIST_MS = 10_000;
const DISPLAY_CONNECTION = displayConnectionConfiguration();
const PET_STATE_LABELS = {
  idle: "IDLE",
  chill: "CHILL",
  sleep: "SLEEPING",
  work: "WORKING",
  running: "WORKING",
  turbo: "TURBO",
  done: "DONE",
  failed: "OFFLINE",
  waiting: "NEEDS INPUT",
  review: "REVIEWING",
};
const EMPTY_STATUS = {
  productName: "OPL Fleet Cockpit · Ambient Ops",
  serverVersion: "—",
  instanceId: "",
  site: { name: FLEET_COCKPIT_NAME, timeZone: "Asia/Shanghai" },
  generatedAt: new Date().toISOString(),
  demo: false,
  overallStatus: "error",
  network: { status: "error", history: [] },
  codex: {
    status: "error",
    oneMinuteTps: 0,
    fiveMinuteTps: 0,
    oneMinuteRequests: 0,
    cachePercent: 0,
    activeSessions: 0,
    cpuPercent: null,
    memoryPercent: null,
    machineCount: 0,
    harnesses: null,
  },
  fleet: {
    status: "error",
    oneMinuteTps: 0,
    fiveMinuteTps: 0,
    oneMinuteRequests: 0,
    cachePercent: 0,
    activeSessions: 0,
    cpuPercent: null,
    memoryPercent: null,
    machineCount: 0,
    liveMachineCount: 0,
    workingMachineCount: 0,
    tpsHistory: [],
    harnesses: null,
  },
  daily: null,
  machines: [],
};

// Cached Intl formatters & singleton stage images to eliminate per-render / per-switch allocations
const COMPACT_NUM_FMT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const METRIC_NUM_FMT = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TPS_INT_FMT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const TPS_DEC_FMT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
const TIME_HM_FORMATTERS = new Map();
const TIME_HMS_FORMATTERS = new Map();
const DATE_FORMATTERS = new Map();
const HOUR_FORMATTERS = new Map();


function getCachedDateTimeFormatter(cache, timeZone, locale, options) {
  const key = String(timeZone || "Asia/Shanghai");
  let fmt = cache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, { ...options, timeZone: key });
    if (cache.size > 16) cache.clear();
    cache.set(key, fmt);
  }
  return fmt;
}

export function App() {
  const pairingMatch = location.pathname.match(/^\/pair\/([a-zA-Z0-9_-]{32,80})$/);
  if (pairingMatch) return <PairingApproval requestId={pairingMatch[1]} />;
  const eink = location.pathname.startsWith("/display/eink");
  const statusState = useStatus(DISPLAY_CONNECTION.statusEndpoint);
  if (eink) return <EinkDisplay status={statusState.status} connection={statusState.connection} />;
  return <Dashboard statusState={statusState} displayConnection={DISPLAY_CONNECTION} />;
}

function PairingApproval({ requestId }) {
  const [pairing, setPairing] = useState(null);
  const [state, setState] = useState("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    let stopped = false;
    fetchWithTimeout(`/api/v1/pairings/${requestId}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
        if (!stopped) {
          setPairing(payload);
          setState(payload.status);
        }
      })
      .catch((nextError) => {
        if (!stopped) {
          setError(nextError.message);
          setState("error");
        }
      });
    return () => { stopped = true; };
  }, [requestId]);

  const respond = async (action) => {
    setState("submitting");
    setError("");
    try {
      const response = await fetch(`/api/v1/pairings/${requestId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          verificationCode: pairing.verificationCode,
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      setPairing(payload);
      setState(payload.status);
    } catch (nextError) {
      setError(nextError.message);
      setState("error");
    }
  };

  const finished = state === "approved" || state === "rejected";
  return (
    <main className="pairing-shell">
      <section className={`pairing-panel ${finished ? state : ""}`}>
        <div className="pairing-brand-row">
          <span className="opl-cockpit-parent">OPL</span>
          <span className="opl-cockpit-sep">/</span>
          <span className="pairing-brand-product">Fleet Cockpit</span>
        </div>
        <div className="pairing-mark" aria-hidden="true">
          {state === "approved" ? <CheckCircle2 /> : state === "rejected" || state === "error" ? <XCircle /> : <ShieldCheck />}
        </div>
        {state === "loading" ? (
          <>
            <h1>Checking request</h1>
            <p>Reading the OPL Fleet Agent pairing request.</p>
          </>
        ) : null}
        {pairing && (state === "pending" || state === "submitting") ? (
          <>
            <h1>Connect OPL Fleet Agent</h1>
            <p>Approve this device only when the code matches OPL Fleet Agent.</p>
            <dl className="pairing-device">
              <div><dt>Device</dt><dd>{pairing.machineName}</dd></div>
              <div><dt>Platform</dt><dd>{pairing.platform}</dd></div>
              <div className="pairing-code-row"><dt>Pairing code</dt><dd>{pairing.verificationCode}</dd></div>
            </dl>
            {pairing.replacement ? <p className="pairing-warning">This replaces the existing key for the same machine ID.</p> : null}
            <div className="pairing-actions">
              <button type="button" className="pairing-secondary" disabled={state === "submitting"} onClick={() => respond("reject")}>Reject</button>
              <button type="button" className="pairing-primary" disabled={state === "submitting"} onClick={() => respond("approve")}>
                {state === "submitting" ? "Approving..." : "Allow device"}
              </button>
            </div>
          </>
        ) : null}
        {state === "approved" ? (
          <>
            <h1>Device connected</h1>
            <p>{pairing.machineName} can now send signed aggregate metrics. You can close this page.</p>
          </>
        ) : null}
        {state === "rejected" ? (
          <>
            <h1>Request rejected</h1>
            <p>No device key was added. You can close this page.</p>
          </>
        ) : null}
        {state === "error" ? (
          <>
            <h1>Pairing unavailable</h1>
            <p>{error || "This request expired or could not be read."}</p>
          </>
        ) : null}
      </section>
    </main>
  );
}

function isKioskUserAgent() {
  return typeof navigator !== "undefined" && navigator.userAgent.includes("AmbientOpsKiosk/");
}

function useStatus(statusEndpoint = "/api/v1/status") {
  const cached = useMemo(() => {
    try { return JSON.parse(safeLocalStorageGet(STORAGE_KEYS.LAST_STATUS) || "null"); } catch { return null; }
  }, []);
  const [status, setStatus] = useState(cached || EMPTY_STATUS);
  const [connection, setConnection] = useState(cached ? "stale" : "loading");
  const [transport, setTransport] = useState("poll");
  const [lastArrivalAt, setLastArrivalAt] = useState(0);
  const [rttMs, setRttMs] = useState(null);
  const [tickerEntries, setTickerEntries] = useState([]);
  const [liveMatrix, setLiveMatrix] = useState({ enabled: true, panes: [] });
  const lastSuccessAt = useRef(0);
  const lastCachePersistAt = useRef(0);
  const cacheDirtyRef = useRef(false);
  const latestStatusRef = useRef(cached || EMPTY_STATUS);

  const flushCachedStatus = useCallback(() => {
    if (!cacheDirtyRef.current) return;
    cacheDirtyRef.current = false;
    lastCachePersistAt.current = Date.now();
    try {
      safeLocalStorageSet(STORAGE_KEYS.LAST_STATUS, JSON.stringify(latestStatusRef.current));
    } catch { /* ignore storage quota */ }
  }, []);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") flushCachedStatus();
    };
    window.addEventListener("pagehide", flushCachedStatus);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      flushCachedStatus();
      window.removeEventListener("pagehide", flushCachedStatus);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [flushCachedStatus]);

  const applyIncoming = useCallback((rawPayload, nextTransport, measuredRtt = null) => {
    const next = resolveStatusAssetURLs(rawPayload, statusEndpoint);
    const merged = mergeStatusHistory(latestStatusRef.current, next);
    const entry = buildTickerEntry(latestStatusRef.current, merged, {
      timeZone: merged.site?.timeZone || "Asia/Shanghai",
    });
    latestStatusRef.current = merged;
    cacheDirtyRef.current = true;
    const now = Date.now();
    if (now - lastCachePersistAt.current >= STATUS_CACHE_PERSIST_MS) {
      flushCachedStatus();
    }
    setStatus(merged);
    lastSuccessAt.current = now;
    setLastArrivalAt(now);
    setConnection("live");
    setTransport(nextTransport);
    if (measuredRtt !== null) setRttMs(measuredRtt);
    if (entry) {
      setTickerEntries((prev) => [entry, ...prev].slice(0, 6));
    }
  }, [flushCachedStatus, statusEndpoint]);

  useEffect(() => {
    let stopped = false;
    let pollTimer = null;
    let sseReconnectTimer = null;
    let sseWatchdogTimer = null;
    let eventSource = null;
    const eventsUrl = eventsEndpointForStatus(statusEndpoint);
    const supportsSse = Boolean(eventsUrl) && typeof EventSource === "function";
    const SSE_WATCHDOG_MS = 40_000;

    const isKioskUa = isKioskUserAgent();
    const isPausedHidden = () => (
      !isKioskUa
      && typeof document !== "undefined"
      && document.visibilityState === "hidden"
    );

    const clearWatchdog = () => {
      if (sseWatchdogTimer) {
        clearTimeout(sseWatchdogTimer);
        sseWatchdogTimer = null;
      }
    };

    const armWatchdog = () => {
      clearWatchdog();
      if (stopped || !eventSource) return;
      sseWatchdogTimer = setTimeout(() => {
        sseWatchdogTimer = null;
        if (stopped || !eventSource) return;
        eventSource.close();
        eventSource = null;
        if (isPausedHidden()) return;
        setTransport("poll");
        setConnection(connectionAfterFailure(lastSuccessAt.current, Date.now(), CONNECTION_STALE_GRACE_MS));
        schedulePoll(250);
        if (!sseReconnectTimer) {
          sseReconnectTimer = setTimeout(() => {
            sseReconnectTimer = null;
            connectSse();
          }, 5_000);
        }
      }, SSE_WATCHDOG_MS);
    };

    const schedulePoll = (delayMs) => {
      if (stopped || pollTimer || isPausedHidden()) return;
      pollTimer = setTimeout(async () => {
        pollTimer = null;
        if (stopped || isPausedHidden() || (eventSource && eventSource.readyState === 1)) return;
        const started = performance.now();
        try {
          const response = await fetchWithTimeout(statusEndpoint, { cache: "no-store" });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const payload = await response.json();
          if (stopped) return;
          applyIncoming(payload, "poll", Math.round(performance.now() - started));
          if (statusEndpoint === "/api/v1/status") {
            fetchWithTimeout("/api/v1/matrix/live", { cache: "no-store" })
              .then((res) => (res.ok ? res.json() : null))
              .then((matrixPayload) => {
                if (!stopped && matrixPayload && Array.isArray(matrixPayload.panes)) {
                  setLiveMatrix(matrixPayload);
                }
              })
              .catch(() => { /* fail-open for older gateways */ });
          }
        } catch {
          if (!stopped) {
            setConnection(connectionAfterFailure(lastSuccessAt.current, Date.now(), CONNECTION_STALE_GRACE_MS));
          }
        } finally {
          if (!stopped && !isPausedHidden() && (!eventSource || eventSource.readyState !== 1)) {
            const active = (latestStatusRef.current?.fleet?.oneMinuteTps || 0) > 0;
            schedulePoll(active ? 1500 : 2500);
          }
        }
      }, delayMs);
    };

    const connectSse = () => {
      if (stopped || !supportsSse || eventSource || isPausedHidden()) return;
      try {
        eventSource = new EventSource(eventsUrl);
        eventSource.addEventListener("status", (event) => {
          if (stopped) return;
          armWatchdog();
          try {
            const payload = JSON.parse(event.data);
            applyIncoming(payload, "sse", 0);
          } catch { /* ignore malformed frame */ }
        });
        eventSource.addEventListener("matrix", (event) => {
          if (stopped) return;
          armWatchdog();
          try {
            const payload = JSON.parse(event.data);
            if (payload && Array.isArray(payload.panes)) {
              setLiveMatrix(payload);
            }
          } catch { /* ignore malformed matrix frame */ }
        });
        eventSource.addEventListener("ping", () => {
          if (stopped) return;
          armWatchdog();
        });
        eventSource.onopen = () => {
          if (stopped) return;
          setTransport("sse");
          armWatchdog();
          if (pollTimer) {
            clearTimeout(pollTimer);
            pollTimer = null;
          }
        };
        eventSource.onerror = () => {
          if (stopped) return;
          clearWatchdog();
          eventSource?.close();
          eventSource = null;
          if (isPausedHidden()) return;
          setTransport("poll");
          setConnection(connectionAfterFailure(lastSuccessAt.current, Date.now(), CONNECTION_STALE_GRACE_MS));
          schedulePoll(250);
          if (!sseReconnectTimer) {
            sseReconnectTimer = setTimeout(() => {
              sseReconnectTimer = null;
              connectSse();
            }, 12_000);
          }
        };
      } catch {
        clearWatchdog();
        eventSource = null;
        schedulePoll(50);
      }
    };

    const onVisibilityChange = () => {
      if (stopped || isKioskUa || typeof document === "undefined") return;
      if (document.visibilityState === "hidden") {
        clearWatchdog();
        if (pollTimer) {
          clearTimeout(pollTimer);
          pollTimer = null;
        }
        if (sseReconnectTimer) {
          clearTimeout(sseReconnectTimer);
          sseReconnectTimer = null;
        }
        eventSource?.close();
        eventSource = null;
        return;
      }
      if (sseReconnectTimer) {
        clearTimeout(sseReconnectTimer);
        sseReconnectTimer = null;
      }
      if (supportsSse) {
        connectSse();
        schedulePoll(450);
      } else {
        schedulePoll(0);
      }
    };

    if (!isKioskUa && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

    if (!isPausedHidden()) {
      if (supportsSse) {
        connectSse();
        schedulePoll(450);
      } else {
        schedulePoll(10);
      }
    }

    return () => {
      stopped = true;
      clearWatchdog();
      if (pollTimer) clearTimeout(pollTimer);
      if (sseReconnectTimer) clearTimeout(sseReconnectTimer);
      if (!isKioskUa && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      eventSource?.close();
    };
  }, [applyIncoming, statusEndpoint]);

  return { status, connection, transport, lastArrivalAt, rttMs, tickerEntries, liveMatrix };
}

function Dashboard({ statusState, displayConnection }) {
  const { status, connection, transport, lastArrivalAt, rttMs, tickerEntries, liveMatrix } = statusState;
  const isKioskUa = isKioskUserAgent();
  const isCompactDesk = useIsCompactDesk();
  const documentVisible = useDocumentVisible();

  const [pinnedView, setPinnedView] = useState(() => initialView(displayConnection));
  const [view, setView] = useState(pinnedView);
  const [displayScope, setDisplayScope] = useState(() => {
    const stored = safeLocalStorageGet(STORAGE_KEYS.DISPLAY_SCOPE);
    if (stored === "fleet" || stored === "host") return stored;
    return displayConnection.embedded ? "host" : "fleet";
  });
  const [selectedMachineId, setSelectedMachineId] = useState(
    () => safeLocalStorageGet(STORAGE_KEYS.MACHINE_ID) || status.machines[0]?.machineId || null,
  );
  const [pinnedMachineName, setPinnedMachineName] = useState(
    () => safeLocalStorageGet(STORAGE_KEYS.MACHINE_NAME) || "",
  );
  const [machineFollowMode, setMachineFollowMode] = useState(() => {
    const storedMode = safeLocalStorageGet(STORAGE_KEYS.MACHINE_MODE);
    if (storedMode === "auto" || storedMode === "fixed") return storedMode;
    return safeLocalStorageGet(STORAGE_KEYS.MACHINE_ID) ? "fixed" : "auto";
  });

  const [theme, setTheme] = useState(() => normalizeThemeId(safeLocalStorageGet(STORAGE_KEYS.THEME)));
  const [surfaceMode, setSurfaceMode] = useState(() => (
    safeLocalStorageGet(STORAGE_KEYS.SURFACE_MODE) === "porcelain" ? "porcelain" : "obsidian"
  ));
  const [standbyClean, setStandbyClean] = useState(() => safeLocalStorageGet(STORAGE_KEYS.STANDBY_CLEAN) === "1");
  const [vibeSkin, setVibeSkin] = useState(() => normalizeVibeSkin(
    safeLocalStorageGet(STORAGE_KEYS.VIBE_SKIN),
    normalizeThemeId(safeLocalStorageGet(STORAGE_KEYS.THEME)),
  ));
  const [immersive, setImmersive] = useState(() => {
    const saved = safeLocalStorageGet(STORAGE_KEYS.IMMERSIVE);
    if (saved === "1") return true;
    if (saved === "0") return false;
    return isKioskUa || isCompactDesk;
  });
  const [autoDirector, setAutoDirector] = useState(
    () => resolveDefaultAutoStandby(safeLocalStorageGet(STORAGE_KEYS.AUTO_STANDBY)),
  );
  const [showcaseCycle, setShowcaseCycle] = useState(() => safeLocalStorageGet(STORAGE_KEYS.SHOWCASE_CYCLE) === "1");
  const [liveCliEnabled, setLiveCliEnabled] = useState(() => safeLocalStorageGet(STORAGE_KEYS.MATRIX_LIVE_CLI) !== "0");
  const [motionPaused, setMotionPaused] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [capsuleOpen, setCapsuleOpen] = useState(false);
  const [toastText, setToastText] = useState("");
  const [hudOpen, setHudOpen] = useState(false);
  const [uiRevision, setUiRevision] = useState(null);
  const [actTick, setActTick] = useState(0);

  const hudDialogRef = useRef(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const pinnedViewRef = useRef(pinnedView);
  pinnedViewRef.current = pinnedView;
  const pointerStart = useRef(null);
  const longPressTimer = useRef(null);
  const capsuleTimer = useRef(null);
  const toastTimer = useRef(null);
  const cornerTapRef = useRef([]);
  const lastManualNavMs = useRef(Date.now());
  const idleSinceMs = useRef(null);
  const workSinceMs = useRef(null);
  const audioRef = useRef(null);
  const lastAudioPulseAt = useRef(0);
  const prevWaitingIdRef = useRef(null);
  const prevPeakTpsRef = useRef(0);
  const petTrackersRef = useRef(new Map());
  const lastAutoMachineIdRef = useRef(null);

  const selectionKey = machineFollowMode === "auto"
    ? (lastAutoMachineIdRef.current || selectedMachineId)
    : selectedMachineId;
  const machineSelection = resolveDisplayMachineSelection(
    status.machines,
    selectionKey,
    machineFollowMode,
  );
  const selectedMachine = machineSelection.machine;
  const pinnedMachineOffline = machineSelection.pinnedMissing;
  if (machineFollowMode === "auto" && selectedMachine?.machineId) {
    lastAutoMachineIdRef.current = selectedMachine.machineId;
  }
  const scopedNetwork = networkForDisplay(status, displayScope, selectedMachine);
  const scopedCodex = codexForDisplay(status, displayScope, selectedMachine);
  const fleet = fleetForStatus(status);
  const palette = useMemo(() => themeCanvasPalette(theme), [theme]);
  const prefersReducedMotion = usePrefersReducedMotion();
  const effectivePaused = motionPaused || !documentVisible;
  const reduceMotion = effectivePaused || shouldReduceKioskMotion(navigator.userAgent, prefersReducedMotion);

  const attention = useMemo(() => findAttentionMachine(status.machines), [status.machines]);
  const waitingMachine = attention?.kind === "waiting" ? attention.machine : null;
  const hasWaiting = Boolean(waitingMachine);
  const wanBusy = (Number(status.network?.downloadMbps) || 0) + (Number(status.network?.uploadMbps) || 0) >= 30;
  const hasLiveWork = Number(fleet.oneMinuteTps || 0) > 0.05 || Number(fleet.activeSessions || 0) > 0;
  const liveCliCount = useMemo(
    () => countActiveLiveCliPanes(liveMatrix, { liveCliEnabled }),
    [liveCliEnabled, liveMatrix],
  );
  const hasLiveCli = liveCliCount > 0;
  const hasConstrained = status.machines.some((m) => m.status === "live" && m.cpuPercent !== null && m.cpuPercent >= 88);

  // Schmitt-trigger Pet 5-act state resolution across all connected computers
  const petActs = useMemo(() => {
    const nowMs = Date.now();
    const localHour = currentHourInZone(status.site?.timeZone);
    const map = new Map();
    const seen = new Set();
    let anyJustCompleted = false;
    for (const machine of status.machines) {
      seen.add(machine.machineId);
      const prev = petTrackersRef.current.get(machine.machineId) || null;
      const resolved = resolveEffectivePetAct(machine, prev, { nowMs, localHour });
      petTrackersRef.current.set(machine.machineId, resolved.tracker);
      map.set(machine.machineId, resolved);
      if (resolved.justCompleted) anyJustCompleted = true;
    }
    for (const key of petTrackersRef.current.keys()) {
      if (!seen.has(key)) petTrackersRef.current.delete(key);
    }
    if (anyJustCompleted && audioEnabled && !isKioskUa) {
      audioRef.current?.triggerDoneChord();
    }
    return map;
  }, [actTick, audioEnabled, isKioskUa, status.machines, status.site?.timeZone]);

  useEffect(() => {
    let earliestExpiry = Number.POSITIVE_INFINITY;
    const nowMs = Date.now();
    for (const resolved of petActs.values()) {
      const until = Number(resolved.tracker?.doneUntilMs) || 0;
      if (until > nowMs && until < earliestExpiry) earliestExpiry = until;
    }
    if (!Number.isFinite(earliestExpiry)) return undefined;
    const delay = Math.max(80, earliestExpiry - nowMs + 40);
    const timer = setTimeout(() => setActTick((n) => n + 1), delay);
    return () => clearTimeout(timer);
  }, [petActs]);

  const showToast = useCallback((message) => {
    setToastText(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastText(""), 1400);
  }, []);

  const revealCapsule = useCallback(() => {
    setCapsuleOpen(true);
    if (capsuleTimer.current) clearTimeout(capsuleTimer.current);
    capsuleTimer.current = setTimeout(() => setCapsuleOpen(false), 7500);
  }, []);

  const navigateView = useCallback((nextView, manual = true) => {
    if (manual) {
      lastManualNavMs.current = Date.now();
      pinnedViewRef.current = nextView;
      setPinnedView(nextView);
    }
    const changed = viewRef.current !== nextView;
    viewRef.current = nextView;
    setView(nextView);
    if (immersive && manual && changed) revealCapsule();
  }, [immersive, revealCapsule]);

  const switchBy = useCallback((offset) => {
    lastManualNavMs.current = Date.now();
    const currentIdx = VIEWS.indexOf(viewRef.current);
    const next = VIEWS[((currentIdx < 0 ? 0 : currentIdx) + offset + VIEWS.length) % VIEWS.length];
    pinnedViewRef.current = next;
    viewRef.current = next;
    setPinnedView(next);
    setView(next);
    if (immersive) revealCapsule();
  }, [immersive, revealCapsule]);

  const cycleSkin = useCallback((step = 1) => {
    setVibeSkin((current) => {
      const next = nextVibeSkin(current, step);
      showToast(`STAGE · ${VIBE_SKIN_LABELS[next]}`);
      return next;
    });
  }, [showToast]);

  const selectThemeWithPairedSkin = useCallback((requestedTheme) => {
    const next = normalizeThemeId(requestedTheme);
    const pairedSkin = defaultVibeSkinForTheme(next);
    setTheme(next);
    setVibeSkin(pairedSkin);
    showToast(`THEME · ${THEMES[next].label} · ${VIBE_SKIN_LABELS[pairedSkin]}`);
  }, [showToast]);

  const cycleTheme = useCallback(() => {
    setTheme((current) => {
      const next = nextThemeId(current);
      const pairedSkin = defaultVibeSkinForTheme(next);
      setVibeSkin(pairedSkin);
      showToast(`THEME · ${THEMES[next].label} · ${VIBE_SKIN_LABELS[pairedSkin]}`);
      return next;
    });
  }, [showToast]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    safeLocalStorageSet(STORAGE_KEYS.THEME, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.surface = surfaceMode;
    safeLocalStorageSet(STORAGE_KEYS.SURFACE_MODE, surfaceMode);
  }, [surfaceMode]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEYS.STANDBY_CLEAN, standbyClean ? "1" : "0");
  }, [standbyClean]);

  const toggleSurfaceMode = useCallback(() => {
    setSurfaceMode((prev) => {
      const next = prev === "porcelain" ? "obsidian" : "porcelain";
      showToast(next === "porcelain" ? "SURFACE · PORCELAIN DAYLIGHT" : "SURFACE · OBSIDIAN DARK");
      return next;
    });
  }, [showToast]);

  const toggleStandbyClean = useCallback(() => {
    setStandbyClean((prev) => {
      const next = !prev;
      showToast(next ? "PURE STANDBY · CLEAN DESK ON" : "PURE STANDBY · OFF");
      return next;
    });
  }, [showToast]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEYS.VIBE_SKIN, vibeSkin);
  }, [vibeSkin]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEYS.IMMERSIVE, immersive ? "1" : "0");
  }, [immersive]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEYS.PINNED_VIEW, pinnedView);
  }, [pinnedView]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEYS.AUTO_STANDBY, autoDirector ? "1" : "0");
  }, [autoDirector]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEYS.SHOWCASE_CYCLE, showcaseCycle ? "1" : "0");
  }, [showcaseCycle]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEYS.MATRIX_LIVE_CLI, liveCliEnabled ? "1" : "0");
  }, [liveCliEnabled]);

  const toggleAutoDirector = useCallback((forcedValue) => {
    setAutoDirector((prev) => {
      const next = typeof forcedValue === "boolean" ? forcedValue : !prev;
      if (!next && viewRef.current !== pinnedViewRef.current) {
        viewRef.current = pinnedViewRef.current;
        setView(pinnedViewRef.current);
      }
      showToast(next ? "AUTO-STANDBY · ON" : "AUTO-STANDBY · OFF");
      return next;
    });
  }, [showToast]);

  const toggleLiveCli = useCallback((forcedValue) => {
    setLiveCliEnabled((prev) => {
      const next = typeof forcedValue === "boolean" ? forcedValue : !prev;
      showToast(next ? "LIVE CLI · ON" : "LIVE CLI · OFF");
      return next;
    });
  }, [showToast]);

  useEffect(() => {
    window.AmbientOpsNative?.statusChanged?.(connection);
  }, [connection]);

  useEffect(() => {
    if (displayConnection.embedded) return;
    const next = `/display/${pinnedView}`;
    if (location.pathname !== next) history.replaceState(null, "", next);
  }, [displayConnection.embedded, pinnedView]);

  useEffect(() => {
    if (selectedMachineId) {
      safeLocalStorageSet(STORAGE_KEYS.MACHINE_ID, selectedMachineId);
      const matched = status.machines.find((machine) => machine.machineId === selectedMachineId);
      if (matched?.machineName) {
        setPinnedMachineName(matched.machineName);
        safeLocalStorageSet(STORAGE_KEYS.MACHINE_NAME, matched.machineName);
      }
    }
    safeLocalStorageSet(STORAGE_KEYS.MACHINE_MODE, machineFollowMode);
  }, [machineFollowMode, selectedMachineId, status.machines]);

  useEffect(() => {
    safeLocalStorageSet(STORAGE_KEYS.DISPLAY_SCOPE, displayScope);
  }, [displayScope]);

  // Optional Auto-Standby (borrow-and-return Chrono on prolonged silence) & independent Kiosk circadian brightness
  useEffect(() => {
    const anyWork = hasLiveWork || hasLiveCli;
    if (anyWork) {
      idleSinceMs.current = null;
      if (workSinceMs.current === null) workSinceMs.current = Date.now();
    } else {
      workSinceMs.current = null;
      if (idleSinceMs.current === null) idleSinceMs.current = Date.now();
    }

    const evaluate = () => {
      if (autoDirector && !hudOpen) {
        const nowMs = Date.now();
        const targetView = decideDirectorView({
          currentView: viewRef.current,
          pinnedView: pinnedViewRef.current,
          enabled: true,
          hasWork: anyWork,
          hasWaiting,
          hasLiveCli,
          liveCliEnabled,
          showcaseCycle,
          wanBusy,
          workSinceMs: workSinceMs.current,
          idleSinceMs: idleSinceMs.current,
          nowMs,
          lastManualNavMs: lastManualNavMs.current,
        });

        if (targetView !== viewRef.current) {
          viewRef.current = targetView;
          setView(targetView);
          showToast(
            targetView === "chrono"
              ? "AUTO · STANDBY"
              : `AUTO · ${VIEW_LABELS[targetView]?.toUpperCase() || "RESUME"}`,
          );
        }
      }

      if (isKioskUa) {
        const hour = currentHourInZone(status.site?.timeZone);
        const brightness = recommendedKioskBrightness({
          hour,
          hasWork: anyWork,
          hasWaiting,
          constrained: hasConstrained,
        });
        window.AmbientOpsNative?.setScreenBrightness?.(brightness);
      }
    };

    evaluate();
    const timer = setInterval(evaluate, 12_000);
    return () => clearInterval(timer);
  }, [
    autoDirector,
    hasConstrained,
    hasLiveCli,
    hasLiveWork,
    hasWaiting,
    hudOpen,
    isKioskUa,
    liveCliEnabled,
    pinnedView,
    showcaseCycle,
    showToast,
    status.site?.timeZone,
    view,
    wanBusy,
  ]);

  // Optional WebAudio telemetry synthesis (desktop opt-in only)
  useEffect(() => {
    if (!audioRef.current) audioRef.current = new GeekAudioEngine();
    audioRef.current.setEnabled(audioEnabled && !isKioskUa);
    return () => {
      if (!audioEnabled) audioRef.current?.close();
    };
  }, [audioEnabled, isKioskUa]);

  useEffect(() => () => audioRef.current?.close(), []);

  useEffect(() => {
    const nextWaitingId = waitingMachine?.machineId || null;
    const prevWaitingId = prevWaitingIdRef.current;
    prevWaitingIdRef.current = nextWaitingId;
    if (nextWaitingId && nextWaitingId !== prevWaitingId && audioEnabled && !isKioskUa) {
      audioRef.current?.triggerWaitingChime();
    }
  }, [audioEnabled, isKioskUa, waitingMachine]);

  useEffect(() => {
    const nextPeak = Number(status.daily?.peakOneMinuteTps) || 0;
    const prevPeak = prevPeakTpsRef.current;
    prevPeakTpsRef.current = nextPeak;
    if (prevPeak > 0 && nextPeak > prevPeak * 1.01 && audioEnabled && !isKioskUa) {
      audioRef.current?.triggerPeakChime();
    }
  }, [audioEnabled, isKioskUa, status.daily?.peakOneMinuteTps]);

  useEffect(() => {
    if (!audioEnabled || isKioskUa || !lastArrivalAt || lastArrivalAt === lastAudioPulseAt.current) return;
    lastAudioPulseAt.current = lastArrivalAt;
    const intensity = Math.min(1, Math.sqrt((Number(fleet.oneMinuteTps) || 0) / 10_000));
    audioRef.current?.triggerDataPulse(intensity);
  }, [audioEnabled, fleet.oneMinuteTps, isKioskUa, lastArrivalAt]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.target.closest("input, select, textarea")) return;
      if (event.key >= "1" && event.key <= String(VIEWS.length)) {
        navigateView(VIEWS[Number(event.key) - 1], true);
      } else if (event.key === "ArrowRight") {
        switchBy(1);
      } else if (event.key === "ArrowLeft") {
        switchBy(-1);
      } else if (event.key.toLowerCase() === "s") {
        cycleSkin(event.shiftKey ? -1 : 1);
      } else if (event.key.toLowerCase() === "t") {
        cycleTheme();
      } else if (event.key.toLowerCase() === "l") {
        toggleSurfaceMode();
      } else if (event.key.toLowerCase() === "b") {
        toggleStandbyClean();
      } else if (event.key.toLowerCase() === "i") {
        setImmersive((prev) => !prev);
      } else if (event.key.toLowerCase() === "h") {
        setHudOpen((prev) => !prev);
      } else if (event.key === " ") {
        event.preventDefault();
        setMotionPaused((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cycleSkin, cycleTheme, navigateView, switchBy, toggleStandbyClean, toggleSurfaceMode]);

  // Sync native <dialog> for Geek HUD
  useEffect(() => {
    const dialog = hudDialogRef.current;
    if (!dialog) return;
    if (hudOpen && !dialog.open) {
      dialog.showModal?.();
      if (!displayConnection.embedded && uiRevision === null) {
        fetchWithTimeout("/api/v1/ui/revision", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => { if (d?.revision) setUiRevision(d.revision); })
          .catch(() => {});
      }
    } else if (!hudOpen && dialog.open) {
      dialog.close?.();
    }
  }, [displayConnection.embedded, hudOpen, uiRevision]);

  const onPointerDown = (event) => {
    if (event.target.closest("button, select, input, a, dialog")) return;
    const allowTouchGesture = shouldAllowSwipeNavigation(event.pointerType);
    pointerStart.current = {
      x: event.clientX,
      y: event.clientY,
      time: Date.now(),
      pointerType: event.pointerType,
    };
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    if (allowTouchGesture) {
      longPressTimer.current = setTimeout(() => {
        longPressTimer.current = null;
        pointerStart.current = null;
        cycleTheme();
      }, 680);
    }
  };

  const onPointerMove = (event) => {
    if (pointerStart.current && longPressTimer.current) {
      const dist = Math.hypot(event.clientX - pointerStart.current.x, event.clientY - pointerStart.current.y);
      if (dist > 14) {
        clearTimeout(longPressTimer.current);
        longPressTimer.current = null;
      }
    }
  };

  const onPointerUp = (event) => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    if (!pointerStart.current) return;
    const start = pointerStart.current;
    pointerStart.current = null;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const dt = Date.now() - start.time;

    if (
      shouldAllowSwipeNavigation(start.pointerType)
      && Math.abs(dx) > 75
      && Math.abs(dx) > Math.abs(dy) * 1.35
    ) {
      switchBy(dx < 0 ? 1 : -1);
      return;
    }
    if (dt < 320 && Math.hypot(dx, dy) < 12) {
      if (event.clientX < 96 && event.clientY < 76) {
        const now = Date.now();
        const recent = cornerTapRef.current.filter((t) => now - t < 900);
        recent.push(now);
        cornerTapRef.current = recent;
        if (recent.length >= 3) {
          cornerTapRef.current = [];
          setHudOpen(true);
          return;
        }
      }
      if (immersive) revealCapsule();
    }
  };

  const goToMachine = (machineId) => {
    setSelectedMachineId(machineId);
    setMachineFollowMode("fixed");
    setDisplayScope("host");
    navigateView("machines", true);
  };
  const drillToHost = useCallback((machineId, targetView = null) => {
    const targetMachine = status.machines.find((m) => m.machineId === machineId);
    const targetName = targetMachine?.machineName || "HOST";
    setSelectedMachineId(machineId);
    setMachineFollowMode("fixed");
    setDisplayScope("host");
    if (targetView) navigateView(targetView, true);
    else if (targetMachine?.pet?.state === "waiting") navigateView("pet", true);
    showToast(`HOST · ${targetName}`);
  }, [navigateView, showToast, status.machines]);

  const focusWaitingMachine = useCallback(() => {
    if (!waitingMachine) return;
    setSelectedMachineId(waitingMachine.machineId);
    setMachineFollowMode("fixed");
    setDisplayScope("host");
    navigateView("pet", true);
    showToast(`WAIT · ${waitingMachine.machineName}`);
  }, [navigateView, showToast, waitingMachine]);

  const focusMatrixCli = useCallback(() => {
    navigateView("matrix", true);
    showToast("MATRIX · LIVE CLI");
  }, [navigateView, showToast]);

  const backToFleet = useCallback(() => {
    setDisplayScope("fleet");
    showToast("SCOPE · FLEET");
  }, [showToast]);
  const selectMachine = (machineId) => {
    const targetMachine = status.machines.find((m) => m.machineId === machineId);
    setSelectedMachineId(machineId);
    setMachineFollowMode("fixed");
    if (targetMachine?.machineName) {
      setPinnedMachineName(targetMachine.machineName);
      safeLocalStorageSet(STORAGE_KEYS.MACHINE_NAME, targetMachine.machineName);
    }
    showToast(`PINNED · ${targetMachine?.machineName || machineId}`);
  };
  const changeMachineFollowMode = (nextMode) => {
    const nextId = selectedMachineIdForFollowMode(selectedMachineId, selectedMachine, nextMode);
    setSelectedMachineId(nextId);
    setMachineFollowMode(nextMode);
    if (nextMode === "fixed") {
      const targetMachine = status.machines.find((m) => m.machineId === nextId) || selectedMachine;
      if (targetMachine?.machineName) {
        setPinnedMachineName(targetMachine.machineName);
        safeLocalStorageSet(STORAGE_KEYS.MACHINE_NAME, targetMachine.machineName);
      }
      showToast(`PINNED · ${targetMachine?.machineName || pinnedMachineName || nextId || "HOST"}`);
    } else {
      showToast("HOST · AUTO");
    }
  };

  const activeState = machineLoadPresentation(
    displayScope === "fleet"
      ? {
          oneMinute: { tps: fleet.oneMinuteTps },
          activeSessions: fleet.activeSessions,
          cpuPercent: fleet.cpuPercent,
          loadVisualState: fleet.loadVisualState,
        }
      : selectedMachine,
  ).state;

  const isAlert = connection !== "live" || status.overallStatus === "error" || hasConstrained;

  const isStandbyCleanActive = standbyClean && (view === "chrono" || view === "pet");

  return (
    <div
      data-standby-clean={isStandbyCleanActive ? "1" : "0"}
      className={`app-shell ${immersive ? "is-immersive" : "is-framed"} ${isStandbyCleanActive ? "is-standby-clean" : ""} ${capsuleOpen ? "has-capsule-open" : ""} ${isAlert ? "has-edge-alert" : ""} ${hasWaiting ? "has-waiting-alert" : ""} state-tone-${activeState.id}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      {immersive ? (
        <ImmersiveBar
          status={status}
          connection={connection}
          transport={transport}
          view={view}
          displayScope={displayScope}
          onDisplayScope={setDisplayScope}
          waitingMachine={waitingMachine}
          onFocusWaiting={focusWaitingMachine}
          liveCliCount={liveCliCount}
          onFocusMatrix={focusMatrixCli}
          onReveal={revealCapsule}
          onOpenHud={() => setHudOpen(true)}
        />
      ) : (
        <Header
          status={status}
          connection={connection}
          transport={transport}
          view={view}
          displayScope={displayScope}
          onDisplayScope={setDisplayScope}
          waitingMachine={waitingMachine}
          onFocusWaiting={focusWaitingMachine}
          liveCliCount={liveCliCount}
          onFocusMatrix={focusMatrixCli}
          theme={theme}
          onCycleTheme={cycleTheme}
          surfaceMode={surfaceMode}
          onToggleSurface={toggleSurfaceMode}
          immersive={immersive}
          onToggleImmersive={() => setImmersive((prev) => !prev)}
          onOpenHud={() => setHudOpen(true)}
        />
      )}

      <main className="view-stage">
        {view === "vibe" ? (
          <VibeView
            status={status}
            machines={status.machines}
            selected={selectedMachine}
            fleet={fleet}
            displayScope={displayScope}
            followMode={machineFollowMode}
            pinnedMachineId={machineSelection.pinnedMachineId}
            pinnedMachineName={pinnedMachineName}
            pinnedMachineOffline={pinnedMachineOffline}
            onFollowMode={changeMachineFollowMode}
            onSelect={selectMachine}
            onDrillMachine={(machineId) => drillToHost(machineId)}
            onBackToFleet={backToFleet}
            vibeSkin={vibeSkin}
            onCycleSkin={() => cycleSkin(1)}
            theme={theme}
            palette={palette}
            reduceMotion={reduceMotion}
            paused={effectivePaused}
            lastArrivalAt={lastArrivalAt}
            tickerEntries={tickerEntries}
          />
        ) : null}

        {view === "pulse" ? (
          <PulseView
            status={status}
            network={scopedNetwork}
            codex={scopedCodex}
            displayScope={displayScope}
            selected={selectedMachine}
            palette={palette}
            reduceMotion={reduceMotion}
            paused={effectivePaused}
            lastArrivalAt={lastArrivalAt}
            onMachine={goToMachine}
            onAllMachines={() => navigateView("machines", true)}
          />
        ) : null}

        {view === "machines" ? (
          <MachinesView
            status={status}
            fleet={fleet}
            machines={status.machines}
            selected={selectedMachine}
            displayScope={displayScope}
            onSelect={selectMachine}
            onFocus={goToMachine}
            theme={theme}
            palette={palette}
            reduceMotion={reduceMotion}
            paused={effectivePaused}
            lastArrivalAt={lastArrivalAt}
          />
        ) : null}

        {view === "pet" ? (
          <PetView
            status={status}
            machines={status.machines}
            selected={selectedMachine}
            fleet={fleet}
            petActs={petActs}
            displayScope={displayScope}
            followMode={machineFollowMode}
            pinnedMachineId={machineSelection.pinnedMachineId}
            pinnedMachineName={pinnedMachineName}
            pinnedMachineOffline={pinnedMachineOffline}
            onFollowMode={changeMachineFollowMode}
            onSelect={selectMachine}
            onSelectHost={(machineId) => drillToHost(machineId)}
            theme={theme}
            palette={palette}
            reduceMotion={reduceMotion}
            paused={effectivePaused}
          />
        ) : null}

        {view === "chrono" ? (
          <ChronoView
            status={status}
            fleet={fleet}
            codex={scopedCodex}
            displayScope={displayScope}
            selected={selectedMachine}
            theme={theme}
            isKioskUa={isKioskUa}
            paused={effectivePaused}
          />
        ) : null}

        {view === "matrix" ? (
          <MatrixCockpitView
            status={status}
            fleet={fleet}
            network={scopedNetwork}
            machines={status.machines}
            selected={selectedMachine}
            displayScope={displayScope}
            theme={theme}
            palette={palette}
            reduceMotion={reduceMotion}
            paused={effectivePaused}
            isKioskUa={isKioskUa}
            lastArrivalAt={lastArrivalAt}
            tickerEntries={tickerEntries}
            liveMatrix={liveMatrix}
            liveCliEnabled={liveCliEnabled}
            onSelectMachine={(id) => selectMachine(id)}
          />
        ) : null}
      </main>

      {immersive ? (
        <FloatingCapsule
          open={capsuleOpen}
          view={view}
          setView={(v) => navigateView(v, true)}
          liveCliCount={liveCliCount}
          displayScope={displayScope}
          onDisplayScope={(s) => { setDisplayScope(s); revealCapsule(); }}
          vibeSkin={vibeSkin}
          onCycleSkin={() => { cycleSkin(1); revealCapsule(); }}
          theme={theme}
          onCycleTheme={() => { cycleTheme(); revealCapsule(); }}
          surfaceMode={surfaceMode}
          onToggleSurface={() => { toggleSurfaceMode(); revealCapsule(); }}
          autoDirector={autoDirector}
          onToggleAutoDirector={() => { toggleAutoDirector(); revealCapsule(); }}
          onOpenHud={() => { setHudOpen(true); setCapsuleOpen(false); }}
          audioEnabled={audioEnabled}
          onToggleAudio={() => { setAudioEnabled((p) => !p); revealCapsule(); }}
          isKioskUa={isKioskUa}
        />
      ) : (
        <BottomNav
          view={view}
          setView={(v) => navigateView(v, true)}
          liveCliCount={liveCliCount}
          status={status}
          connection={connection}
          transport={transport}
          vibeSkin={vibeSkin}
          onCycleSkin={() => cycleSkin(1)}
          autoDirector={autoDirector}
          onToggleAutoDirector={() => toggleAutoDirector()}
          audioEnabled={audioEnabled}
          onToggleAudio={() => setAudioEnabled((p) => !p)}
          isKioskUa={isKioskUa}
        />
      )}

      {toastText ? (
        <div className="desk-toast" role="status" aria-live="polite">{toastText}</div>
      ) : null}

      <GeekHudDialog
        dialogRef={hudDialogRef}
        open={hudOpen}
        onClose={() => setHudOpen(false)}
        status={status}
        connection={connection}
        transport={transport}
        rttMs={rttMs}
        uiRevision={uiRevision}
        theme={theme}
        onTheme={selectThemeWithPairedSkin}
        surfaceMode={surfaceMode}
        onToggleSurface={toggleSurfaceMode}
        standbyClean={standbyClean}
        onToggleStandbyClean={toggleStandbyClean}
        vibeSkin={vibeSkin}
        onVibeSkin={setVibeSkin}
        immersive={immersive}
        onImmersive={setImmersive}
        autoDirector={autoDirector}
        onAutoDirector={toggleAutoDirector}
        liveCliEnabled={liveCliEnabled}
        onLiveCliEnabled={toggleLiveCli}
        showcaseCycle={showcaseCycle}
        onShowcaseCycle={setShowcaseCycle}
        motionPaused={motionPaused}
        onMotionPaused={setMotionPaused}
        isKioskUa={isKioskUa}
        displayScope={displayScope}
        onDisplayScope={setDisplayScope}
      />
    </div>
  );
}

const STORAGE_KEYS = {
  LAST_STATUS: "home-status-last",
  DISPLAY_SCOPE: "ambient-ops-display-scope",
  MACHINE_ID: "ambient-ops-machine-id",
  MACHINE_NAME: "ambient-ops-machine-name",
  MACHINE_MODE: "ambient-ops-machine-mode",
  THEME: "cockpit-theme",
  SURFACE_MODE: "cockpit-surface-mode",
  STANDBY_CLEAN: "cockpit-standby-clean",
  VIBE_SKIN: "cockpit-vibe-skin",
  IMMERSIVE: "cockpit-immersive",
  PINNED_VIEW: "cockpit-pinned-view",
  AUTO_STANDBY: "cockpit-auto-standby",
  SHOWCASE_CYCLE: "cockpit-showcase-cycle",
  MATRIX_LIVE_CLI: "cockpit-matrix-live-cli",
};

function safeLocalStorageGet(key) {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeLocalStorageSet(key, value) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  } catch {
    /* ignore storage quota / privacy errors */
  }
}

function initialView(displayConnection = DISPLAY_CONNECTION) {
  return resolveInitialView({
    requestedView: displayConnection.requestedView,
    pathname: location.pathname,
    savedView: safeLocalStorageGet(STORAGE_KEYS.PINNED_VIEW),
    fallback: "vibe",
  });
}

function ImmersiveBar({
  status,
  connection,
  transport,
  view,
  displayScope,
  onDisplayScope,
  waitingMachine,
  onFocusWaiting,
  liveCliCount = 0,
  onFocusMatrix,
  onReveal,
  onOpenHud,
}) {
  const now = useMinuteClock();
  const displayStatus = connection === "live" ? status.overallStatus : "stale";
  return (
    <header className="immersive-bar">
      <div className="immersive-hairline" aria-hidden="true" />
      <div className="immersive-row">
        <div className="immersive-left">
          <button type="button" className="immersive-view-pill" onClick={onReveal} title="Tap for desk controls">
            <span>{VIEW_LABELS[view]?.toUpperCase() || "VIBE"}</span>
          </button>
          <button
            type="button"
            className="immersive-scope-pill"
            onClick={() => onDisplayScope(displayScope === "fleet" ? "host" : "fleet")}
            title="Switch Fleet / Host scope"
          >
            {displayScope.toUpperCase()}
          </button>
          {waitingMachine ? (
            <button
              type="button"
              className="immersive-wait-pill"
              onClick={onFocusWaiting}
              title={`${waitingMachine.machineName} awaits input`}
            >
              <AlertTriangle size={10} />
              <span>WAIT · {compactHostLabel(waitingMachine.machineName, 10)}</span>
            </button>
          ) : null}
          {liveCliCount > 0 && view !== "matrix" ? (
            <button
              type="button"
              className="immersive-cli-pill"
              onClick={onFocusMatrix}
              title={`${liveCliCount} active live CLI stream(s) in Matrix`}
            >
              <Terminal size={10} />
              <span>CLI ×{liveCliCount}</span>
            </button>
          ) : null}
          {status.demo ? <span className="immersive-demo-tag">DEMO</span> : null}
        </div>
        <div className="immersive-corner">
          <button type="button" className="immersive-pill" onClick={onReveal} title="Tap for desk controls">
            <i className={`dot ${displayStatus}`} />
            <span>{transport === "sse" ? "SSE" : "POLL"}</span>
            <span className="pill-sep">·</span>
            <time>{formatTime(now, status.site?.timeZone)}</time>
          </button>
          <button type="button" className="immersive-hud-btn" onClick={onOpenHud} aria-label="Open geek diagnostics">
            <SlidersHorizontal size={15} />
          </button>
        </div>
      </div>
    </header>
  );
}

function Header({
  status,
  connection,
  transport,
  view,
  displayScope,
  onDisplayScope,
  waitingMachine,
  onFocusWaiting,
  liveCliCount = 0,
  onFocusMatrix,
  theme,
  onCycleTheme,
  surfaceMode,
  onToggleSurface,
  immersive,
  onToggleImmersive,
  onOpenHud,
}) {
  const now = useMinuteClock();
  const direct = status.provider?.scope === "machine";
  return (
    <header className="top-header">
      <div className="header-identity">
        <span className="opl-cockpit-brand">
          <svg className="opl-cockpit-mark" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="1" y="1" width="22" height="22" rx="6" fill="var(--surface)" stroke="var(--line)" />
            <path d="M5.4 11.4A6.8 6.8 0 0 1 11.2 5.3" stroke="#3b5998" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M13.6 5.4A6.8 6.8 0 0 1 18.5 10.1" stroke="#10b981" strokeWidth="2.1" strokeLinecap="round" />
            <path d="M18.3 14.3A6.8 6.8 0 0 1 5.7 14.2" stroke="#38bdf8" strokeWidth="2.1" strokeLinecap="round" />
            <circle cx="18.7" cy="12.1" r="1.7" fill="#f59e0b" />
            <rect x="8.3" y="7.8" width="7.4" height="8.6" rx="1.7" fill="var(--bg)" stroke="var(--line)" strokeWidth="0.9" />
            <rect x="9.6" y="9.3" width="2.6" height="1.8" rx="0.5" fill="#38bdf8" />
            <path d="M9.6 12.6h4.6M9.6 14.3h3.4" stroke="#10b981" strokeWidth="1.1" strokeLinecap="round" />
          </svg>
          <span className="opl-cockpit-parent">OPL</span>
          <span className="opl-cockpit-sep">/</span>
        </span>
        <h1>Fleet Cockpit</h1>
        <ScopeSwitch value={displayScope} onChange={onDisplayScope} />
        <span className="header-site-name">{status.site?.name || FLEET_COCKPIT_NAME}</span>
      </div>
      <div className="header-status">
        {waitingMachine ? (
          <button
            type="button"
            className="header-wait-pill"
            onClick={onFocusWaiting}
            title={`${waitingMachine.machineName} awaits input`}
          >
            <AlertTriangle size={12} />
            <span>WAIT · {compactHostLabel(waitingMachine.machineName, 14)}</span>
          </button>
        ) : null}
        {liveCliCount > 0 && view !== "matrix" ? (
          <button
            type="button"
            className="header-cli-pill"
            onClick={onFocusMatrix}
            title={`${liveCliCount} active live CLI stream(s) in Matrix`}
          >
            <Terminal size={12} />
            <span>CLI ×{liveCliCount}</span>
          </button>
        ) : null}
        {status.demo ? <span className="mode-label">DEMO</span> : null}
        <span className={`transport-badge ${transport}`}>{transport === "sse" ? "SSE LIVE" : "POLL"}</span>
        <StatusLabel status={connection === "live" ? status.overallStatus : "stale"} />
        <span className="divider" />
        <span className="source-label">
          {status.provider?.productName || (direct ? FLEET_AGENT_NAME : FLEET_GATEWAY_NAME)}
        </span>
        <button
          type="button"
          className="icon-button"
          onClick={onToggleSurface}
          title={surfaceMode === "porcelain" ? "Switch to Obsidian Dark (L)" : "Switch to Porcelain Daylight (L)"}
          aria-label={surfaceMode === "porcelain" ? "Switch to Obsidian Dark" : "Switch to Porcelain Daylight"}
        >
          {surfaceMode === "porcelain" ? <Moon size={17} /> : <Sun size={17} />}
        </button>
        <button type="button" className="icon-button" onClick={onCycleTheme} title={`Theme: ${THEMES[theme].label}`}>
          <Palette size={17} />
        </button>
        <button type="button" className="icon-button" onClick={onToggleImmersive} title={immersive ? "Framed mode" : "Immersive desk mode"}>
          <PanelTopClose size={17} />
        </button>
        <button type="button" className="icon-button" onClick={onOpenHud} title="Geek HUD">
          <SlidersHorizontal size={17} />
        </button>
        <FullscreenButton />
      </div>
      <time>{formatTime(now, status.site?.timeZone)}</time>
    </header>
  );
}

function ScopeSwitch({ value, onChange }) {
  return (
    <div className="scope-switch" role="group" aria-label="Display scope">
      {[
        ["fleet", "FLEET"],
        ["host", "HOST"],
      ].map(([id, label]) => (
        <button
          key={id}
          type="button"
          className={value === id ? "active" : ""}
          aria-pressed={value === id}
          onClick={() => onChange(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function VibeView({
  status,
  machines,
  selected,
  fleet,
  displayScope,
  followMode,
  pinnedMachineId,
  pinnedMachineName,
  pinnedMachineOffline,
  onFollowMode,
  onSelect,
  onDrillMachine,
  onBackToFleet,
  vibeSkin,
  onCycleSkin,
  theme = "obsidian",
  palette,
  reduceMotion,
  paused,
  lastArrivalAt,
  tickerEntries,
}) {
  const isFleet = displayScope === "fleet";
  const target = isFleet ? null : selected;
  const tps = isFleet ? fleet.oneMinuteTps : (target ? effectiveHostTps(target) : 0);
  const dampedTps = useDampedNumber(tps, { reduceMotion, paused });
  const visualNodes = useMemo(() => fleetVisualNodes(machines), [machines]);

  if (!isFleet && !target) {
    return <section className="vibe-view"><EmptyState /></section>;
  }

  const load = isFleet
    ? fleetLoadPresentation(fleet)
    : machineLoadPresentation({ ...target, oneMinute: { ...target.oneMinute, tps } });
  const state = load.state;
  const fiveMinTps = isFleet ? fleet.fiveMinuteTps : target.fiveMinutes?.tps || 0;
  const sessions = isFleet ? fleet.activeSessions || 0 : effectiveHostSessions(target);
  const rpm = isFleet ? fleet.oneMinuteRequests || 0 : target.oneMinute?.requests || 0;
  const cpu = finiteMetric(isFleet ? fleet.cpuPercent : target.cpuPercent);
  const mem = finiteMetric(isFleet ? fleet.memoryPercent : target.memoryPercent);
  const cache = isFleet ? fleet.cachePercent || 0 : target.cachePercent || 0;
  const harnesses = isFleet ? fleet.harnesses : target.harnesses;
  const outputTok = isFleet ? fleet.oneMinuteOutputTokens || 0 : target.oneMinute?.outputTokens || 0;
  const reasonTok = isFleet ? fleet.oneMinuteReasoningOutputTokens || 0 : target.oneMinute?.reasoningOutputTokens || 0;
  const reasonPercent = outputTok > 0 ? Math.min(100, Math.round((reasonTok / outputTok) * 100)) : 0;
  const tpsHistory = isFleet
    ? (fleet.tpsHistory || []).map((p) => p.tps)
    : (target.tpsHistory || []).map((p) => p.tps);
  const liveNodes = Math.max(0, Number(fleet.liveMachineCount) || 0);
  const totalNodes = Math.max(liveNodes, Number(fleet.machineCount) || machines.length);
  const overdrive = Boolean(
    (status.daily?.peakOneMinuteTps > 0 && tps >= status.daily.peakOneMinuteTps * 0.92)
    || load.score >= 0.85,
  );

  const visual = useMemo(() => ({
    ...load.sceneProfile,
    theme,
    skin: vibeSkin,
    scope: displayScope,
    stateId: state.id,
    score: load.score,
    tps,
    sessions,
    cpu,
    memory: mem,
    cachePercent: cache,
    overdrive,
    inputTps: (isFleet ? fleet.oneMinuteInputTokens || 0 : target?.oneMinute?.inputTokens || 0) / 60,
    outputTps: outputTok / 60,
    reasonTps: reasonTok / 60,
    harnesses,
    nodes: visualNodes,
    history: tpsHistory,
  }), [
    cache,
    cpu,
    displayScope,
    fleet.oneMinuteInputTokens,
    harnesses,
    isFleet,
    load.sceneProfile,
    load.score,
    mem,
    outputTok,
    overdrive,
    reasonTok,
    sessions,
    state.id,
    target,
    theme,
    tps,
    tpsHistory,
    vibeSkin,
    visualNodes,
  ]);

  const latestTicker = tickerEntries[0]?.text
    || `${totalNodes} NODES ONLINE · ${TPS_INT_FMT.format(Math.round(tps))} TOK/S · ${cache}% CACHE`;

  return (
    <section className={`vibe-view load-state-${state.id}`}>
      <div
        className="vibe-stage"
        onDoubleClick={(event) => {
          if (!event.target.closest("button, select, input, a")) onCycleSkin();
        }}
      >
        <VibeStageCanvas
          visual={visual}
          palette={palette}
          reduceMotion={reduceMotion}
          paused={paused}
          lastArrivalAt={lastArrivalAt}
          onDrillMachine={onDrillMachine}
          onBackToFleet={onBackToFleet}
        />

        <div className="vibe-stage-overlay-top">
          <div className="vibe-scope-chip">
            {isFleet ? (
              <span className="fleet-badge">
                <Network size={13} />
                <strong>{totalNodes} NODES</strong>
                <small>{fleet.workingMachineCount || 0} BUSY</small>
              </span>
            ) : (
              <PetMachineControl
                machines={machines}
                selected={target}
                followMode={followMode}
                pinnedMachineId={pinnedMachineId}
                pinnedMachineName={pinnedMachineName}
                pinnedMachineOffline={pinnedMachineOffline}
                onFollowMode={onFollowMode}
                onSelect={onSelect}
                ariaLabel="Vibe host"
              />
            )}
            <button
              type="button"
              className="skin-cycle-pill"
              onClick={onCycleSkin}
              title="Cycle Vibe stage skin (S / Shift+S / double-tap stage)"
            >
              <Sparkles size={12} />
              <span>{VIBE_SKIN_LABELS[vibeSkin]}</span>
            </button>
          </div>
          <div className="vibe-state-pill">
            <i />
            <span>{state.label}</span>
          </div>
        </div>

        <div className="vibe-ticker" aria-live="off">
          <span className="ticker-dot" />
          <span className="ticker-text">{latestTicker}</span>
        </div>
      </div>

      <aside className="vibe-sidebar">
        <div className="vibe-hero">
          <div className="vibe-hero-head">
            <span>{isFleet ? "FLEET THROUGHPUT" : "HOST THROUGHPUT"}</span>
            <small>5M {formatTps(fiveMinTps)}</small>
          </div>
          <div className="vibe-hero-value">
            <strong>{formatTps(dampedTps)}</strong>
            <small>TPS</small>
          </div>
          <div className="vibe-load-bar" aria-label={`Load ${Math.round(load.score * 100)}%`}>
            <i style={{ width: `${Math.max(4, load.score * 100)}%` }} />
          </div>
        </div>

        <div className="vibe-matrix">
          <MatrixStat label="SESS" value={sessions > 0 ? `×${sessions}` : 0} accent="primary" />
          <MatrixStat label="RPM" value={rpm} accent="secondary" />
          <MatrixStat
            label="CPU"
            value={cpu === null ? "N/A" : `${Math.round(cpu)}%`}
            accent={cpu !== null && cpu >= 88 ? "danger" : cpu !== null && cpu >= 75 ? "warn" : "normal"}
            barPercent={cpu}
          />
          <MatrixStat
            label="MEM"
            value={mem === null ? "N/A" : `${Math.round(mem)}%`}
            accent={mem !== null && mem >= 85 ? "warn" : "normal"}
            barPercent={mem}
          />
        </div>

        <div className="vibe-harnesses">
          <div className="vibe-eff-row">
            <span>CACHE <strong>{cache}%</strong></span>
            <span>REASON <strong>{reasonPercent}%</strong></span>
          </div>
          <HarnessPills harnesses={harnesses} theme={theme} />
        </div>

        <div className="vibe-arena-foot">
          <div>
            <span>TODAY</span>
            <strong>{status.daily ? formatCompact(status.daily.totalTokens) : "—"}</strong>
          </div>
          <div>
            <span>PEAK</span>
            <strong>{status.daily ? formatTps(status.daily.peakOneMinuteTps) : "—"}</strong>
          </div>
          <div>
            <span>STREAK</span>
            <strong>{status.daily ? formatDuration(status.daily.currentStreakSeconds) : "—"}</strong>
          </div>
        </div>
      </aside>
    </section>
  );
}

function MatrixStat({ label, value, accent = "normal", barPercent = null }) {
  const clamped = barPercent === null || !Number.isFinite(Number(barPercent))
    ? null
    : Math.max(2, Math.min(100, Number(barPercent)));
  return (
    <div className={`matrix-stat tone-${accent}`}>
      <div className="matrix-stat-head">
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      {clamped !== null ? (
        <span className="matrix-stat-bar" aria-hidden="true">
          <i style={{ width: `${clamped}%` }} />
        </span>
      ) : null}
    </div>
  );
}

function HarnessPills({ harnesses, theme = "obsidian" }) {
  if (!harnesses || typeof harnesses !== "object") {
    return (
      <div className="harness-pills empty">
        <span className="harness-pill muted"><i />AGGREGATE ONLY</span>
      </div>
    );
  }
  const entries = Object.entries(harnesses)
    .filter(([, m]) => (Number(m?.tps) || 0) > 0 || (Number(m?.activeSessions) || 0) > 0)
    .sort((a, b) => (Number(b[1]?.tps) || 0) - (Number(a[1]?.tps) || 0))
    .slice(0, 4);

  if (entries.length === 0) {
    return (
      <div className="harness-pills empty">
        <span className="harness-pill muted"><i />STANDBY</span>
      </div>
    );
  }

  return (
    <div className="harness-pills">
      {entries.map(([key, metrics]) => {
        const meta = harnessPresentation(key, theme);
        const tps = Number(metrics?.tps) || 0;
        const sess = Math.max(1, Math.round(Number(metrics?.activeSessions) || 0));
        const standby = tps <= 0;
        return (
          <span
            className={`harness-pill ${standby ? "is-standby" : "is-active"}`}
            key={key}
            style={{ "--harness-color": meta.color }}
            title={standby ? `${meta.label}: ${sess} standby session(s)` : `${meta.label}: ${formatTps(tps)} TPS`}
          >
            <i />
            <b>{meta.short}</b>
            <small>{tps > 0 ? formatTps(tps) : `×${sess}`}</small>
          </span>
        );
      })}
    </div>
  );
}

function lerpScalar(current, target, alpha) {
  const c = Number.isFinite(current) ? current : target;
  return Math.abs(target - c) < 0.002 ? target : c + (target - c) * alpha;
}

function VibeStageCanvas({
  visual,
  palette,
  reduceMotion,
  paused,
  lastArrivalAt,
  onDrillMachine,
  onBackToFleet,
}) {
  const canvasRef = useRef(null);
  const visualRef = useRef(visual);
  const paletteRef = useRef(palette);
  const arrivalRef = useRef(lastArrivalAt);
  const hitTargetsRef = useRef([]);
  const tapStartRef = useRef(null);
  const startedAtRef = useRef(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  const repaintNowRef = useRef(null);
  const skinSwitchAtRef = useRef(-1);
  const prevSkinRef = useRef(visual.skin);
  const smoothRef = useRef(null);

  if (prevSkinRef.current !== visual.skin) {
    prevSkinRef.current = visual.skin;
    skinSwitchAtRef.current = performance.now();
  }

  visualRef.current = visual;
  paletteRef.current = palette;
  arrivalRef.current = lastArrivalAt;

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return undefined;
    const context = canvas.getContext("2d");
    if (!context) return undefined;

    if (startedAtRef.current === null) {
      startedAtRef.current = performance.now();
    }
    const startedAt = startedAtRef.current;
    let lastSmoothAt = startedAt;

    const buildSmoothedVisual = (now, snap = false) => {
      const raw = visualRef.current;
      const dt = Math.max(0, Math.min(250, now - lastSmoothAt));
      lastSmoothAt = now;
      const k = snap || dt <= 0 ? 1 : (1 - Math.exp(-dt / 210));
      const rawTps = Number(raw.tps) || 0;

      if (!smoothRef.current) {
        smoothRef.current = {
          score: Number(raw.score) || 0,
          activity: Number(raw.activity) || 0,
          tps: rawTps,
          nodeIntensities: new Map(),
        };
      }
      const sm = smoothRef.current;
      sm.score = rawTps <= 0 ? 0 : lerpScalar(sm.score, Number(raw.score) || 0, k);
      sm.activity = rawTps <= 0 ? 0 : lerpScalar(sm.activity, Number(raw.activity) || 0, k);
      sm.tps = rawTps <= 0 ? 0 : lerpScalar(sm.tps, rawTps, k);

      let nodes = raw.nodes;
      if (Array.isArray(raw.nodes)) {
        nodes = raw.nodes.map((node) => {
          const nodeKey = node.machineId || node.id || node.name;
          const targetInt = (Number(node.tps) || 0) <= 0 ? 0 : (Number(node.intensity) || 0);
          const nextInt = targetInt <= 0
            ? 0
            : lerpScalar(sm.nodeIntensities.get(nodeKey) ?? targetInt, targetInt, k);
          sm.nodeIntensities.set(nodeKey, nextInt);
          return nextInt === node.intensity ? node : { ...node, intensity: nextInt };
        });
      }

      const arrivalAgeMs = arrivalRef.current ? Math.max(0, Date.now() - arrivalRef.current) : -1;
      const skinTransitionAgeMs = skinSwitchAtRef.current > 0 ? Math.max(0, now - skinSwitchAtRef.current) : -1;

      return {
        ...raw,
        score: sm.score,
        activity: sm.activity,
        tps: rawTps <= 0 ? 0 : Math.max(0.05, sm.tps),
        nodes,
        arrivalAgeMs,
        skinTransitionAgeMs,
      };
    };

    const repaintOnce = (now = performance.now(), snap = false) => {
      const { width, height } = sizeRef.current;
      if (width <= 1 || height <= 1) return;
      paintVibeStage(
        context,
        width,
        height,
        now - startedAt,
        buildSmoothedVisual(now, snap),
        {},
        paletteRef.current,
        hitTargetsRef.current,
      );
    };
    repaintNowRef.current = repaintOnce;

    const resize = (repaint = false) => {
      const bounds = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const nextCssW = Math.max(1, Math.round(bounds.width));
      const nextCssH = Math.max(1, Math.round(bounds.height));
      const nextBufW = Math.max(1, Math.round(nextCssW * dpr));
      const nextBufH = Math.max(1, Math.round(nextCssH * dpr));
      const prev = sizeRef.current;
      const changed = canvas.width !== nextBufW || canvas.height !== nextBufH || prev.width !== nextCssW || prev.height !== nextCssH;
      if (!changed) return;
      sizeRef.current = { width: nextCssW, height: nextCssH };
      canvas.width = nextBufW;
      canvas.height = nextBufH;
      context.setTransform(nextBufW / nextCssW, 0, 0, nextBufH / nextCssH, 0, 0);
      if (repaint) repaintOnce(performance.now(), true);
    };
    resize(true);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => resize(true)) : null;
    observer?.observe(host);

    return () => {
      repaintNowRef.current = null;
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (paused) {
      repaintNowRef.current?.(performance.now(), true);
      return undefined;
    }
    let frameId = null;
    let lastPaintAt = -Infinity;

    const paint = (timestamp) => {
      const budget = reduceMotion ? 110 : 34;
      if (timestamp - lastPaintAt >= budget || lastPaintAt === -Infinity) {
        lastPaintAt = timestamp;
        repaintNowRef.current?.(timestamp, reduceMotion);
      }
      frameId = requestAnimationFrame(paint);
    };
    frameId = requestAnimationFrame(paint);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [paused, reduceMotion]);

  useEffect(() => {
    if (paused) repaintNowRef.current?.(performance.now(), true);
  }, [paused, visual, palette]);

  const onCanvasPointerDown = (event) => {
    tapStartRef.current = { x: event.clientX, y: event.clientY, time: Date.now() };
  };

  const onCanvasPointerUp = (event) => {
    const start = tapStartRef.current;
    tapStartRef.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const dt = Date.now() - start.time;
    if (dt > 340 || Math.hypot(dx, dy) > 12 || event.detail >= 2) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const lx = event.clientX - rect.left;
    const ly = event.clientY - rect.top;
    const hit = findCanvasHitTarget(hitTargetsRef.current, lx, ly);
    if (!hit) return;
    event.stopPropagation();
    if (hit.kind === "machine" && hit.machineId) {
      onDrillMachine?.(hit.machineId);
    } else if (hit.kind === "hub") {
      onBackToFleet?.();
    }
  };

  return (
    <canvas
      ref={canvasRef}
      className="vibe-canvas"
      aria-label={`Vibe stage in ${visual.skin} mode`}
      onPointerDown={onCanvasPointerDown}
      onPointerUp={onCanvasPointerUp}
    />
  );
}

function findCanvasHitTarget(targets, x, y) {
  let closest = null;
  let closestDist = Number.POSITIVE_INFINITY;
  for (const target of targets || []) {
    const dist = Math.hypot(x - target.x, y - target.y);
    if (dist <= target.r && dist < closestDist) {
      closest = target;
      closestDist = dist;
    }
  }
  return closest;
}

function PulseView({
  status,
  network,
  codex,
  displayScope,
  selected,
  palette,
  reduceMotion,
  paused,
  lastArrivalAt,
  onMachine,
  onAllMachines,
}) {
  const wanPoints = trafficData(network.history || [], displayScope === "fleet" && status.demo);
  const dlValues = wanPoints.map((p) => Number(p.downloadMbps) || 0);
  const ulValues = wanPoints.map((p) => Number(p.uploadMbps) || 0);
  const tpsValues = (codex.tpsHistory || []).map((p) => Number(p.tps) || 0);
  const dampedTps = useDampedNumber(codex.oneMinuteTps, { reduceMotion, paused });
  const latency = networkLatencyMetric(network);
  const clients = networkClientsMetric(network);
  const cpu = finiteMetric(codex.cpuPercent);
  const mem = finiteMetric(codex.memoryPercent);

  return (
    <section className="pulse-view">
      <div className="pulse-top-strip">
        <PulseMetric label="DOWNLOAD" value={formatMetric(network.downloadMbps)} unit="Mbps" tone="secondary" />
        <PulseMetric label="UPLOAD" value={formatMetric(network.uploadMbps)} unit="Mbps" tone="accent" />
        <PulseMetric label={displayScope === "fleet" ? "FLEET TPS" : "HOST TPS"} value={formatTps(dampedTps)} unit="t/s" tone="primary" />
        {displayScope === "fleet" ? (
          <PulseMetric label="LATENCY" value={latency.value} unit={latency.unit || "ms"} tone={latency.accent || "normal"} />
        ) : (
          <PulseMetric label="HOST RPM" value={codex.oneMinuteRequests || 0} unit="req/m" tone="primary" />
        )}
      </div>

      <div className="pulse-scope-area">
        <div className="pulse-legend-float">
          <span className="legend-chip secondary"><i />DL</span>
          <span className="legend-chip accent"><i />UL</span>
          <span className="legend-chip primary"><i />TPS</span>
          <span className="legend-source">{displayScope === "fleet" ? networkSourceLabel(network, "fleet") : (selected?.machineName || "HOST")}</span>
        </div>
        <OscilloscopeCanvas
          primaryValues={dlValues}
          secondaryValues={ulValues}
          overlayValues={tpsValues}
          primaryColor={palette.secondary}
          secondaryColor={palette.accent}
          overlayColor={palette.primary}
          gridColor={palette.grid}
          bgColor={palette.bg}
          mutedColor={palette.muted}
          textColor={palette.text}
          unit="Mbps"
          emptyLabel={displayScope === "fleet" ? "Waiting for WAN & Compute samples" : "Waiting for Host samples"}
          lastArrivalAt={lastArrivalAt}
          paused={paused}
          reduceMotion={reduceMotion}
        />
      </div>

      <div className="pulse-bottom-strip">
        <PulseFact label="5M TPS" value={formatTps(codex.fiveMinuteTps)} />
        <PulseFact label="CACHE" value={`${codex.cachePercent || 0}%`} tone="primary" />
        <PulseFact
          label="CPU / MEM"
          value={`${cpu === null ? "—" : Math.round(cpu)}/${mem === null ? "—" : Math.round(mem)}%`}
          tone={cpu !== null && cpu >= 88 ? "danger" : cpu !== null && cpu >= 75 ? "warn" : "normal"}
        />
        {displayScope === "fleet" ? (
          <PulseFact label="CLIENTS" value={clients.value} />
        ) : (
          <PulseFact label="SESSIONS" value={codex.activeSessions ? `×${codex.activeSessions}` : 0} />
        )}
        <button type="button" className="pulse-nodes-btn" onClick={onAllMachines}>
          <span>{status.machines.length} NODES</span>
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="pulse-desktop-rail">
        <div className="rail-head">
          <span>NODES ({status.machines.length})</span>
          <button type="button" onClick={onAllMachines}>ALL <ChevronRight size={14} /></button>
        </div>
        <div className="rail-list">
          {status.machines.slice(0, 6).map((m) => (
            <button key={m.machineId} type="button" onClick={() => onMachine(m.machineId)}>
              <i className={`dot ${m.pet?.state === "waiting" ? "stale" : m.status}`} />
              <span className="rail-name">{m.machineName}</span>
              <strong>{m.pet?.state === "waiting" ? "WAIT" : formatTps(effectiveHostTps(m))}</strong>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function PulseMetric({ label, value, unit, tone = "normal" }) {
  return (
    <div className={`pulse-metric tone-${tone}`}>
      <span>{label}</span>
      <div>
        <strong>{value}</strong>
        {unit ? <small>{unit}</small> : null}
      </div>
    </div>
  );
}

function PulseFact({ label, value, tone = "normal" }) {
  return (
    <div className={`pulse-fact tone-${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MachinesView({
  status,
  fleet,
  machines,
  selected,
  displayScope,
  onSelect,
  onFocus,
  theme = "obsidian",
  palette,
  reduceMotion,
  paused,
  lastArrivalAt,
}) {
  const ordered = useMemo(() => [...machines].sort((left, right) => {
    const rank = { live: 0, stale: 1, error: 2 };
    const diff = (rank[left.status] ?? 3) - (rank[right.status] ?? 3);
    return diff || effectiveHostTps(right) - effectiveHostTps(left);
  }), [machines]);

  if (!ordered.length) return <section className="machines-view"><EmptyState /></section>;

  const focusMachine = selected || ordered[0];
  const hideTabs = ordered.length <= 1;

  return (
    <section className={`machines-view scope-${displayScope} ${hideTabs ? "single-host" : ""}`}>
      <aside className="machines-directory">
        <div className="directory-head">
          <span>NODES · {ordered.length}</span>
          <strong>{ordered.filter(isMachineWorking).length} WORKING</strong>
        </div>
        <div className="directory-list">
          {ordered.map((machine) => {
            const Icon = machineIcon(machine.platform);
            const cpu = finiteMetric(machine.cpuPercent);
            const mem = finiteMetric(machine.memoryPercent);
            const isSelected = focusMachine?.machineId === machine.machineId;
            const working = isMachineWorking(machine);
            const isWaiting = machine.status === "live" && machine.pet?.state === "waiting";
            const hostTps = effectiveHostTps(machine);
            const hostSess = effectiveHostSessions(machine);
            const harnessKeys = machine.harnesses ? Object.keys(machine.harnesses).slice(0, 3) : [];
            return (
              <button
                type="button"
                key={machine.machineId}
                className={`directory-row ${isSelected ? "selected" : ""} ${working ? "is-working" : ""} ${isWaiting ? "is-waiting" : ""} status-${machine.status}`}
                onClick={() => (displayScope === "fleet" ? onFocus(machine.machineId) : onSelect(machine.machineId))}
              >
                <Icon size={18} className="row-icon" />
                <div className="row-id">
                  <strong>{machine.machineName}</strong>
                  <span>
                    {machine.platform}
                    {" · "}
                    {hostSess > 0 ? `×${hostSess}` : "idle"}
                    {" · "}
                    {machine.oneMinute?.requests || 0} rpm
                  </span>
                </div>
                <div className="row-harnesses">
                  {isWaiting ? <span className="row-wait-tag">WAIT</span> : null}
                  {harnessKeys.slice(0, isWaiting ? 2 : 3).map((k) => {
                    const meta = harnessPresentation(k, theme);
                    return (
                      <span className="row-harness-tag" key={k} style={{ "--harness-color": meta.color }}>
                        <i />
                        {meta.short}
                      </span>
                    );
                  })}
                </div>
                <div className="row-bars">
                  <div className={`row-bar-item ${cpu !== null && cpu >= 88 ? "hot" : ""}`}>
                    <span>CPU {cpu === null ? "—" : `${Math.round(cpu)}%`}</span>
                    <i><b style={{ width: `${cpu === null ? 0 : Math.max(4, Math.min(100, cpu))}%` }} /></i>
                  </div>
                  <div className={`row-bar-item ${mem !== null && mem >= 85 ? "warn" : ""}`}>
                    <span>MEM {mem === null ? "—" : `${Math.round(mem)}%`}</span>
                    <i><b style={{ width: `${mem === null ? 0 : Math.max(4, Math.min(100, mem))}%` }} /></i>
                  </div>
                </div>
                <MiniSparkline
                  values={(machine.tpsHistory || []).map((p) => Number(p.tps) || 0)}
                  color={isWaiting ? palette.warn : working ? palette.primary : palette.muted}
                />
                <div className="row-tps">
                  <strong>{formatTps(hostTps)}</strong>
                  <small>TPS</small>
                </div>
                <ChevronRight size={15} className="row-arrow" />
              </button>
            );
          })}
        </div>
        <div className="directory-footer">
          <div><span>FLEET TPS</span><strong>{formatTps(fleet.oneMinuteTps)}</strong></div>
          <div><span>RPM</span><strong>{fleet.oneMinuteRequests || 0}</strong></div>
          <div><span>CACHE</span><strong>{fleet.cachePercent || 0}%</strong></div>
          <div><span>TODAY</span><strong>{status.daily ? formatCompact(status.daily.totalTokens) : "—"}</strong></div>
        </div>
      </aside>

      <div className="machine-inspector">
        {!hideTabs ? (
          <div className="host-tabs" role="tablist" aria-label="Select host">
            {ordered.map((m) => (
              <button
                key={m.machineId}
                type="button"
                role="tab"
                aria-selected={focusMachine?.machineId === m.machineId}
                className={focusMachine?.machineId === m.machineId ? "selected" : ""}
                onClick={() => onSelect(m.machineId)}
              >
                <i className={`dot ${m.pet?.state === "waiting" ? "stale" : m.status}`} />
                <span>{m.machineName}</span>
              </button>
            ))}
          </div>
        ) : null}

        {focusMachine ? (
          <MachineInspectorBody
            machine={focusMachine}
            theme={theme}
            palette={palette}
            reduceMotion={reduceMotion}
            paused={paused}
            lastArrivalAt={lastArrivalAt}
          />
        ) : <EmptyState />}
      </div>
    </section>
  );
}

function MachineInspectorBody({ machine, theme = "obsidian", palette, reduceMotion, paused, lastArrivalAt }) {
  const Icon = machineIcon(machine.platform);
  const activity = machineActivity(machine);
  const hostTps = effectiveHostTps(machine);
  const cpu = finiteMetric(machine.cpuPercent);
  const mem = finiteMetric(machine.memoryPercent);
  const tpsValues = (machine.tpsHistory || []).map((p) => Number(p.tps) || 0);

  return (
    <div className="inspector-body">
      <div className="inspector-header">
        <div className="inspector-title">
          <Icon size={20} />
          <div>
            <h2>{machine.machineName}</h2>
            <span>{machine.platform} · {activity.detail}</span>
          </div>
        </div>
        <div className="inspector-badges">
          <HarnessPills harnesses={machine.harnesses} theme={theme} />
          <StatusLabel status={machine.status} age={machine.ageSeconds} compact />
        </div>
      </div>

      <div className="inspector-kpis">
        <PulseMetric label="1M TPS" value={formatTps(hostTps)} tone={activity.active ? "primary" : "normal"} />
        <PulseMetric label="5M TPS" value={formatTps(machine.fiveMinutes?.tps)} />
        <PulseMetric label="RPM" value={machine.oneMinute?.requests || 0} tone="secondary" />
        <PulseMetric label="CPU / MEM" value={`${cpu === null ? "—" : Math.round(cpu)}% / ${mem === null ? "—" : Math.round(mem)}%`} tone={cpu !== null && cpu >= 88 ? "danger" : "normal"} />
      </div>

      <div className="inspector-tokens">
        <TokenBar label="INPUT" value={machine.oneMinute?.inputTokens || 0} max={machine.oneMinute?.inputTokens || 1} color="secondary" />
        <TokenBar label="CACHED" value={machine.oneMinute?.cachedInputTokens || 0} max={machine.oneMinute?.inputTokens || 1} color="primary" />
        <TokenBar label="OUTPUT" value={machine.oneMinute?.outputTokens || 0} max={machine.oneMinute?.inputTokens || 1} color="accent" />
        <TokenBar label="REASON" value={machine.oneMinute?.reasoningOutputTokens || 0} max={machine.oneMinute?.inputTokens || 1} color="warn" />
      </div>

      <div className="inspector-chart">
        <OscilloscopeCanvas
          primaryValues={tpsValues}
          primaryColor={palette.primary}
          gridColor={palette.grid}
          bgColor={palette.bg}
          mutedColor={palette.muted}
          textColor={palette.text}
          unit="TPS"
          emptyLabel="NO RECENT TPS SAMPLES"
          lastArrivalAt={lastArrivalAt}
          paused={paused}
          reduceMotion={reduceMotion}
        />
      </div>
    </div>
  );
}

function PetView({
  status,
  machines,
  selected,
  fleet,
  petActs,
  displayScope,
  followMode,
  pinnedMachineId,
  pinnedMachineName,
  pinnedMachineOffline,
  onFollowMode,
  onSelect,
  onSelectHost,
  theme = "obsidian",
  palette,
  reduceMotion,
  paused,
}) {
  const timeZone = status.site?.timeZone || "Asia/Shanghai";
  if (displayScope === "fleet") {
    return (
      <FleetPetView
        status={status}
        machines={machines}
        fleet={fleet}
        petActs={petActs}
        timeZone={timeZone}
        theme={theme}
        reduceMotion={reduceMotion}
        paused={paused}
        onSelectHost={onSelectHost}
      />
    );
  }
  return (
    <HostPetView
      machines={machines}
      selected={selected}
      petAct={selected ? petActs?.get(selected.machineId) : null}
      timeZone={timeZone}
      followMode={followMode}
      pinnedMachineId={pinnedMachineId}
      pinnedMachineName={pinnedMachineName}
      pinnedMachineOffline={pinnedMachineOffline}
      onFollowMode={onFollowMode}
      onSelect={onSelect}
      theme={theme}
      palette={palette}
      reduceMotion={reduceMotion}
      paused={paused}
    />
  );
}

function MiniSparkline({ values = [], color = "#38d891" }) {
  const pts = values.slice(-18);
  const w = 36;
  const h = 18;
  if (pts.length < 2) {
    return (
      <svg className="row-sparkline is-empty" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <line x1="2" y1={h - 3} x2={w - 2} y2={h - 3} stroke={color} strokeOpacity="0.3" strokeWidth="1.2" />
      </svg>
    );
  }
  const max = Math.max(1, ...pts);
  const min = Math.min(...pts);
  const floor = min > max * 0.45 ? Math.max(0, min - Math.max(5, (max - min) * 0.35)) : 0;
  const span = Math.max(1, max - floor);
  const coords = pts.map((v, i) => {
    const x = 1 + (i / (pts.length - 1)) * (w - 2);
    const y = 2 + (1 - Math.max(0, Math.min(1, (v - floor) / span))) * (h - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg className="row-sparkline" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords.join(" ")}
      />
    </svg>
  );
}

function PetPedestalCanvas({
  theme = "obsidian",
  stateId,
  effectiveAct = "chill",
  activity,
  localHour,
  tps = 0,
  sessions = 0,
  cpu = null,
  memory = null,
  cachePercent = 0,
  inputTps = 0,
  outputTps = 0,
  reasonTps = 0,
  palette,
  reduceMotion,
  paused,
}) {
  const canvasRef = useRef(null);
  const snapshot = {
    theme,
    stateId,
    effectiveAct,
    activity,
    localHour,
    tps,
    sessions,
    cpu,
    memory,
    cachePercent,
    inputTps,
    outputTps,
    reasonTps,
    palette,
  };
  const stateRef = useRef(snapshot);
  const startedAtRef = useRef(null);
  const sizeRef = useRef({ width: 0, height: 0 });
  const repaintNowRef = useRef(null);
  const smoothActRef = useRef(Number(activity) || 0);
  stateRef.current = snapshot;

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return undefined;
    const context = canvas.getContext("2d");
    if (!context) return undefined;

    if (startedAtRef.current === null) {
      startedAtRef.current = performance.now();
    }
    const startedAt = startedAtRef.current;
    let lastSmoothAt = startedAt;

    const repaintOnce = (now = performance.now(), snap = false) => {
      const { width, height } = sizeRef.current;
      if (width <= 1 || height <= 1) return;
      const dt = Math.max(0, Math.min(250, now - lastSmoothAt));
      lastSmoothAt = now;
      const rawAct = Number(stateRef.current.activity) || 0;
      const k = snap || dt <= 0 ? 1 : (1 - Math.exp(-dt / 220));
      smoothActRef.current = lerpScalar(smoothActRef.current, rawAct, k);
      paintPetPedestal(
        context,
        width,
        height,
        now - startedAt,
        { ...stateRef.current, activity: smoothActRef.current },
        stateRef.current.palette,
      );
    };
    repaintNowRef.current = repaintOnce;

    const resize = (repaint = false) => {
      const bounds = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const nextCssW = Math.max(1, Math.round(bounds.width));
      const nextCssH = Math.max(1, Math.round(bounds.height));
      const nextBufW = Math.max(1, Math.round(nextCssW * dpr));
      const nextBufH = Math.max(1, Math.round(nextCssH * dpr));
      const prev = sizeRef.current;
      const changed = canvas.width !== nextBufW || canvas.height !== nextBufH || prev.width !== nextCssW || prev.height !== nextCssH;
      if (!changed) return;
      sizeRef.current = { width: nextCssW, height: nextCssH };
      canvas.width = nextBufW;
      canvas.height = nextBufH;
      context.setTransform(nextBufW / nextCssW, 0, 0, nextBufH / nextCssH, 0, 0);
      if (repaint) repaintOnce(performance.now(), true);
    };
    resize(true);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => resize(true)) : null;
    observer?.observe(host);

    return () => {
      repaintNowRef.current = null;
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    if (paused) {
      repaintNowRef.current?.(performance.now(), true);
      return undefined;
    }
    let frameId = null;
    let lastPaintAt = -Infinity;
    const paint = (timestamp) => {
      const budget = reduceMotion ? 120 : 36;
      if (timestamp - lastPaintAt >= budget || lastPaintAt === -Infinity) {
        lastPaintAt = timestamp;
        repaintNowRef.current?.(timestamp, reduceMotion);
      }
      frameId = requestAnimationFrame(paint);
    };
    frameId = requestAnimationFrame(paint);
    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
    };
  }, [paused, reduceMotion]);

  useEffect(() => {
    if (paused) repaintNowRef.current?.(performance.now(), true);
  }, [paused, theme, stateId, effectiveAct, activity, localHour, tps, sessions, cpu, memory, cachePercent, palette]);

  return <canvas ref={canvasRef} className="pet-pedestal-canvas" aria-hidden="true" />;
}

function FleetPetView({ status, machines, fleet, petActs, timeZone, theme = "obsidian", reduceMotion, paused, onSelectHost }) {
  const localHour = currentHourInZone(timeZone);
  const dampedFleetTps = useDampedNumber(fleet.oneMinuteTps, { reduceMotion, paused });
  const featured = useMemo(() => [...machines]
    .sort((left, right) => {
      const leftWait = left.status === "live" && left.pet?.state === "waiting" ? -1 : 0;
      const rightWait = right.status === "live" && right.pet?.state === "waiting" ? -1 : 0;
      if (leftWait !== rightWait) return leftWait - rightWait;
      const statusRank = { live: 0, stale: 1, error: 2 };
      const difference = (statusRank[left.status] ?? 3) - (statusRank[right.status] ?? 3);
      return difference || effectiveHostTps(right) - effectiveHostTps(left);
    })
    .slice(0, 6), [machines]);
  const overflow = Math.max(0, machines.length - featured.length);
  const colsClass = featured.length >= 5 ? "cols-3" : "cols-2";
  const showSummaryCard = featured.length === 3 || featured.length === 5;

  return (
    <section className="pet-view fleet-pet-view">
      <div className="pet-stage fleet-pet-stage">
        <div className={`fleet-pet-grid ${colsClass} count-${featured.length}`}>
          {featured.map((machine) => {
            const { pet, spriteUrl } = resolveDisplayPet(machine);
            const puppet = resolvePetPuppetPresentation(pet);
            const resolved = petActs?.get(machine.machineId) || resolveEffectivePetAct(machine, null, { localHour });
            const energyPct = resolved.act === "waiting"
              ? 100
              : Math.min(100, Math.round(Math.sqrt(resolved.tps / 16_000) * 100));
            const harnessColors = machine.harnesses && typeof machine.harnesses === "object"
              ? Object.entries(machine.harnesses)
                .filter(([, m]) => (Number(m?.tps) || 0) > 0 || (Number(m?.activeSessions) || 0) > 0)
                .slice(0, 3)
                .map(([k]) => harnessPresentation(k, theme))
              : [];
            const petTitle = pet?.displayName ? compactHostLabel(pet.displayName, 11) : null;
            return (
              <button
                type="button"
                className={`fleet-pet-node ${machine.status} act-${resolved.act}`}
                key={machine.machineId}
                onClick={() => onSelectHost?.(machine.machineId)}
                title={`Inspect ${machine.machineName}${pet?.displayName ? ` (${pet.displayName})` : ""}`}
              >
                {pet && puppet.enabled ? (
                  <PetPuppetStage
                    key={`puppet:${petSpriteKey(machine, pet)}`}
                    pet={pet}
                    rigUrl={puppet.rigUrl}
                    atlasUrl={puppet.atlasUrl}
                    effectiveAct={resolved.act}
                    timelineState={resolved.timelineState}
                    workMode={resolved.workMode}
                    machineName={machine.machineName}
                    tps={resolved.tps}
                    sessions={resolved.sessions}
                    harnessCount={resolved.harnessCount}
                    cpu={resolved.cpu}
                    memory={resolved.memory}
                    reasonPercent={resolved.reasonPercent}
                    compactPatrol
                    reduceMotion={reduceMotion}
                    paused={paused}
                    interactive={false}
                    stateLabel={resolved.label}
                    renderFallback={() => (spriteUrl ? (
                      <PetSprite
                        key={petSpriteKey(machine, pet)}
                        pet={pet}
                        effectiveAct={resolved.act}
                        timelineState={resolved.timelineState}
                        machineName={machine.machineName}
                        spriteUrl={spriteUrl}
                        tps={resolved.tps}
                        allowPatrol
                        compactPatrol
                        paused={paused}
                        interactive={false}
                      />
                    ) : null)}
                  />
                ) : pet && spriteUrl ? (
                  <PetSprite
                    key={petSpriteKey(machine, pet)}
                    pet={pet}
                    effectiveAct={resolved.act}
                    timelineState={resolved.timelineState}
                    machineName={machine.machineName}
                    spriteUrl={spriteUrl}
                    tps={resolved.tps}
                    allowPatrol
                    compactPatrol
                    paused={paused}
                    interactive={false}
                  />
                ) : (
                  <div className="fleet-pet-machine" aria-hidden="true">
                    {pet ? <Bird /> : <Monitor />}
                  </div>
                )}
                <div className="fleet-pet-meta">
                  <div className="fleet-pet-title-row">
                    <strong>{machine.machineName}</strong>
                    {harnessColors.length > 0 ? (
                      <span className="fleet-pet-dots" aria-hidden="true">
                        {harnessColors.map((h) => (
                          <i key={h.short} style={{ background: h.color }} title={h.label} />
                        ))}
                      </span>
                    ) : null}
                  </div>
                  <span>{formatTps(resolved.tps)} t/s · {pet && !spriteUrl ? "SYNCING" : resolved.label}</span>
                  <small>
                    {petTitle ? `${petTitle} · ` : ""}
                    {resolved.sessions > 0 ? `×${resolved.sessions}` : "idle"}
                    {" · "}
                    {machine.oneMinute?.requests || 0} rpm
                  </small>
                  <i className="fleet-pet-energy" aria-hidden="true">
                    <b style={{ width: `${Math.max(resolved.sessions > 0 ? 14 : 4, energyPct)}%` }} />
                  </i>
                </div>
              </button>
            );
          })}
          {showSummaryCard ? (
            <div className="fleet-pet-node fleet-pet-summary-card">
              <div className="fleet-pet-summary-head">
                <Sparkles size={14} />
                <span>ARENA · TODAY</span>
              </div>
              <div className="fleet-pet-summary-grid">
                <div><span>BURN</span><strong>{status.daily ? formatCompact(status.daily.totalTokens) : "—"}</strong></div>
                <div><span>PEAK</span><strong>{status.daily ? formatTps(status.daily.peakOneMinuteTps) : "—"}</strong></div>
                <div><span>CACHE</span><strong>{fleet.cachePercent || 0}%</strong></div>
                <div><span>STREAK</span><strong>{status.daily ? formatDuration(status.daily.currentStreakSeconds) : "0s"}</strong></div>
              </div>
            </div>
          ) : null}
        </div>
        {overflow ? <div className="fleet-pet-overflow">+{overflow} NODES</div> : null}
      </div>
      <div className="pet-metrics fleet-pet-metrics">
        <div className="pet-primary-metric">
          <span>FLEET · 1 MINUTE</span>
          <div><strong>{formatTps(dampedFleetTps)}</strong><small>TPS</small></div>
        </div>
        <div className="pet-secondary-metrics">
          <PetTokenStat label="ACTIVE" value={fleet.activeSessions ? `×${fleet.activeSessions}` : 0} detail={`${fleet.oneMinuteRequests || 0} RPM`} />
          <PetTokenStat label="WORKING" value={fleet.workingMachineCount || 0} detail={`${fleet.liveMachineCount || 0} LIVE`} />
          <PetTokenStat label="CPU / MEM" value={`${fleet.cpuPercent === null ? "—" : Math.round(fleet.cpuPercent)}%`} detail={`MEM ${fleet.memoryPercent === null ? "—" : Math.round(fleet.memoryPercent)}%`} barPercent={fleet.cpuPercent} />
        </div>
        <div className="pet-host-status"><StatusLabel status={fleet.status} compact /><span>FLEET COMPANIONS</span></div>
      </div>
    </section>
  );
}

function HostPetView({
  machines,
  selected,
  petAct,
  timeZone,
  followMode,
  pinnedMachineId,
  pinnedMachineName,
  pinnedMachineOffline,
  onFollowMode,
  onSelect,
  theme = "obsidian",
  palette,
  reduceMotion,
  paused,
}) {
  useMinuteClock();
  const localHour = currentHourInZone(timeZone);
  const resolvedAct = selected
    ? (petAct || resolveEffectivePetAct(selected, null, { localHour }))
    : null;
  const hostTps = resolvedAct ? resolvedAct.tps : 0;
  const dampedTps = useDampedNumber(hostTps, { reduceMotion, paused });

  if (!selected) return <section className="pet-view"><EmptyState /></section>;
  const { pet, spriteUrl } = resolveDisplayPet(selected);
  const puppet = resolvePetPuppetPresentation(pet);
  const petState = pet?.state || "idle";
  const effectiveAct = resolvedAct?.act || petState;
  const load = machineLoadPresentation({ ...selected, oneMinute: { ...selected.oneMinute, tps: hostTps } });
  const cpu = finiteMetric(selected.cpuPercent);
  const mem = finiteMetric(selected.memoryPercent);
  const outputTok = selected.oneMinute?.outputTokens || 0;
  const reasonTok = selected.oneMinute?.reasoningOutputTokens || 0;
  const reasonPercent = outputTok > 0 ? Math.min(100, Math.round((reasonTok / outputTok) * 100)) : 0;
  const hostSessions = resolvedAct?.sessions ?? effectiveHostSessions(selected);
  const bubble = resolvePetStatusBubble({
    petState,
    effectiveAct,
    tps: hostTps,
    cpu,
    cachePercent: selected.cachePercent || 0,
    reasonPercent,
    localHour,
  });

  return (
    <section className={`pet-view pet-state-${effectiveAct} ${pet ? "" : "pet-unconfigured"}`}>
      <div className="pet-stage">
        <PetPedestalCanvas
          theme={theme}
          stateId={load.state.id}
          effectiveAct={effectiveAct}
          activity={load.sceneProfile?.activity || 0}
          localHour={localHour}
          tps={hostTps}
          sessions={hostSessions}
          cpu={cpu}
          memory={mem}
          cachePercent={selected.cachePercent || 0}
          inputTps={(selected.oneMinute?.inputTokens || 0) / 60}
          outputTps={outputTok / 60}
          reasonTps={reasonTok / 60}
          palette={palette}
          reduceMotion={reduceMotion}
          paused={paused}
        />

        {pet && (puppet.enabled || spriteUrl) ? (
          <>
            <PetStatusBubble bubble={bubble} />
            {puppet.enabled ? (
              <PetPuppetStage
                key={`puppet:${petSpriteKey(selected, pet)}`}
                pet={pet}
                rigUrl={puppet.rigUrl}
                atlasUrl={puppet.atlasUrl}
                effectiveAct={effectiveAct}
                timelineState={resolvedAct?.timelineState}
                workMode={resolvedAct?.workMode}
                machineName={selected.machineName}
                tps={hostTps}
                sessions={hostSessions}
                harnessCount={resolvedAct?.harnessCount ?? 0}
                cpu={cpu}
                memory={mem}
                reasonPercent={reasonPercent}
                reduceMotion={reduceMotion}
                paused={paused}
                stateLabel={resolvedAct?.label || PET_STATE_LABELS[effectiveAct] || effectiveAct.toUpperCase()}
                renderFallback={() => (spriteUrl ? (
                  <PetSprite
                    key={petSpriteKey(selected, pet)}
                    pet={pet}
                    effectiveAct={effectiveAct}
                    timelineState={resolvedAct?.timelineState}
                    machineName={selected.machineName}
                    spriteUrl={spriteUrl}
                    tps={hostTps}
                    allowPatrol
                    paused={paused}
                  />
                ) : null)}
              />
            ) : (
              <PetSprite
                key={petSpriteKey(selected, pet)}
                pet={pet}
                effectiveAct={effectiveAct}
                timelineState={resolvedAct?.timelineState}
                machineName={selected.machineName}
                spriteUrl={spriteUrl}
                tps={hostTps}
                allowPatrol
                paused={paused}
              />
            )}
            <div className="pet-identity">
              <strong>{pet.displayName}</strong>
              <span>{resolvedAct?.label || PET_STATE_LABELS[effectiveAct] || effectiveAct.toUpperCase()}</span>
            </div>
            <div className="pet-stage-harnesses">
              <HarnessPills harnesses={selected.harnesses} theme={theme} />
            </div>
          </>
        ) : pet ? (
          <div className="pet-empty">
            <Bird size={48} />
            <strong>Syncing {pet.displayName || "pet"}</strong>
            <span>{selected.machineName}</span>
          </div>
        ) : (
          <div className="pet-empty">
            <Bird size={48} />
            <strong>No pet configured</strong>
            <span>{selected.machineName}</span>
          </div>
        )}
      </div>

      <div className="pet-metrics">
        <div className="pet-primary-metric">
          <span>1 MINUTE</span>
          <div><strong>{formatTps(dampedTps)}</strong><small>TPS</small></div>
        </div>
        <div className="pet-secondary-metrics">
          <PetTokenStat
            label="INPUT"
            value={formatTps(selected.oneMinute.inputTokens / 60)}
            unit="t/s"
            detail={`CACHE ${selected.cachePercent || 0}%`}
            barPercent={selected.cachePercent || 0}
          />
          <PetTokenStat
            label="OUTPUT"
            value={formatTps(selected.oneMinute.outputTokens / 60)}
            unit="t/s"
            detail={`REASON ${formatTps(selected.oneMinute.reasoningOutputTokens / 60)}`}
            barPercent={reasonPercent}
          />
          <PetTokenStat
            label="SESS / RPM"
            value={hostSessions > 0 ? `×${hostSessions}` : "0"}
            unit={`/ ${selected.oneMinute?.requests || 0}`}
            detail={`CPU ${cpu === null ? "—" : Math.round(cpu)}% · MEM ${mem === null ? "—" : Math.round(mem)}%`}
            barPercent={cpu}
          />
        </div>
        <div className={`pet-host-status ${machines.length > 1 ? "has-machine-picker" : ""}`}>
          <PetMachineControl
            machines={machines}
            selected={selected}
            followMode={followMode}
            pinnedMachineId={pinnedMachineId}
            pinnedMachineName={pinnedMachineName}
            pinnedMachineOffline={pinnedMachineOffline}
            onFollowMode={onFollowMode}
            onSelect={onSelect}
          />
          <StatusLabel status={selected.status} age={selected.ageSeconds} />
        </div>
      </div>
    </section>
  );
}

function PetStatusBubble({ bubble }) {
  if (!bubble) return null;
  const Icon = bubble.icon === "alert"
    ? AlertTriangle
    : bubble.icon === "flame"
      ? Flame
      : bubble.icon === "eye"
        ? Eye
        : bubble.icon === "clock"
          ? Clock3
          : bubble.icon === "zap"
            ? Zap
            : bubble.icon === "sparkles"
              ? Sparkles
              : bubble.icon === "shield"
                ? ShieldCheck
                : bubble.icon === "moon"
                  ? Moon
                  : bubble.icon === "sun"
                    ? Sun
                    : Activity;
  return (
    <div className={`pet-status-bubble tone-${bubble.tone || "primary"}`}>
      <Icon size={12} />
      <span>{bubble.label}</span>
    </div>
  );
}

function ChronoView({ status, fleet, codex, displayScope, selected, theme = "obsidian", isKioskUa, paused }) {
  const now = useAlignedSecondClock(paused);
  const shift = isKioskUa && !paused ? burnInShiftOffset(now.valueOf()) : { x: 0, y: 0 };
  const daily = status.daily;
  const activeTps = displayScope === "fleet" ? fleet.oneMinuteTps : (selected ? effectiveHostTps(selected) : 0);
  const working = activeTps > 0.05 || (codex.activeSessions || 0) > 0;
  const timeZone = status.site?.timeZone || "Asia/Shanghai";
  const peakClock = formatPeakClock(daily?.peakAt, timeZone);

  const [hh, mm, rawSec] = formatHmsInZone(now, timeZone).split(":");
  const hourInt = (Number.parseInt(hh, 10) || 0) % 24;
  const hm = `${String(hourInt).padStart(2, "0")}:${mm}`;
  const sec = String(rawSec || "00").padStart(2, "0");
  const dateLabel = formatDateInZone(now, timeZone);

  return (
    <section className={`chrono-view theme-${theme} ${working ? "is-working" : "is-standby"}`}>
      <div
        className="chrono-stage"
        style={{ transform: `translate3d(${shift.x}px, ${shift.y}px, 0)` }}
      >
        <div className="chrono-topline">
          <span>{dateLabel}</span>
          <span className={`chrono-state ${working ? "active" : ""}`}>
            <i />
            {working
              ? `${formatTps(activeTps)} TPS · ×${codex.activeSessions || 0}`
              : `${fleet.liveMachineCount || 0}/${fleet.machineCount || 0} STANDBY`}
          </span>
        </div>

        <div className="chrono-clock" aria-label={`Current time ${hm}:${sec}`}>
          {theme === "nothing" ? (
            <DotMatrixClock hm={hm} sec={sec} />
          ) : (
            <>
              <span className="chrono-hm">{hm}</span>
              <span className="chrono-sec">:{sec}</span>
            </>
          )}
        </div>

        <ChronoDayStrip hourlyTokens={daily?.hourlyTokens} currentHour={hourInt} />

        <div className="chrono-arena">
          <ArenaTile
            icon={Flame}
            label="TODAY BURN"
            value={daily ? formatCompact(daily.totalTokens) : "—"}
            unit={daily?.activeSeconds > 0 ? `TOK · ${formatDuration(daily.activeSeconds)}` : "TOK"}
            tone="primary"
          />
          <ArenaTile
            icon={Gauge}
            label="PEAK TPS"
            value={daily ? formatTps(daily.peakOneMinuteTps) : "—"}
            unit={peakClock ? `t/s @ ${peakClock}` : "t/s"}
            tone="secondary"
          />
          <ArenaTile icon={Sparkles} label="CACHE SAVED" value={daily ? `${daily.cacheSavingsPercent}%` : `${fleet.cachePercent || 0}%`} tone="accent" />
          <ArenaTile icon={Clock3} label="STREAK" value={daily ? formatDuration(daily.currentStreakSeconds) : "0s"} unit={daily && daily.longestStreakSeconds ? `BEST ${formatDuration(daily.longestStreakSeconds)}` : ""} tone="warn" />
        </div>
      </div>
    </section>
  );
}

function DotMatrixClock({ hm, sec }) {
  const layout = useMemo(() => {
    const chars = [...hm];
    const cell = 7.5;
    const gapChar = 10;
    let cursorX = 0;
    const dots = [];
    for (let idx = 0; idx < chars.length; idx += 1) {
      const ch = chars[idx];
      const glyph = DOT_FONT_5X7[ch] || DOT_FONT_5X7["0"];
      const cols = glyph[0].length;
      for (let r = 0; r < 7; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const lit = glyph[r][c] === "1";
          dots.push({
            key: `${idx}-${r}-${c}`,
            cx: cursorX + c * cell + cell * 0.5,
            cy: r * cell + cell * 0.5,
            r: lit ? cell * 0.38 : cell * 0.16,
            lit,
            accent: ch === ":",
          });
        }
      }
      cursorX += cols * cell + gapChar;
    }
    return {
      dots,
      totalW: Math.max(10, cursorX - gapChar),
      totalH: 7 * cell,
    };
  }, [hm]);

  return (
    <div className="dot-matrix-clock">
      <svg className="dot-matrix-svg" viewBox={`0 0 ${layout.totalW} ${layout.totalH}`} aria-hidden="true">
        {layout.dots.map((d) => (
          <circle
            key={d.key}
            cx={d.cx}
            cy={d.cy}
            r={d.r}
            className={d.lit ? (d.accent ? "dot-accent" : "dot-lit") : "dot-dim"}
          />
        ))}
      </svg>
      <span className="chrono-sec">:{sec}</span>
    </div>
  );
}

function ChronoDayStrip({ hourlyTokens, currentHour }) {
  const buckets = useMemo(() => buildHourlyStripBuckets(hourlyTokens, currentHour), [hourlyTokens, currentHour]);
  return (
    <div className="chrono-day-strip" aria-label="24 hour activity heatmap">
      <div className="day-strip-bars">
        {buckets.map((bucket) => (
          <div
            key={bucket.hour}
            className={`day-bar ${bucket.tokens > 0 ? "has-data" : ""} ${bucket.isCurrent ? "is-current" : ""} ${bucket.isPeak ? "is-peak" : ""}`}
            title={`${String(bucket.hour).padStart(2, "0")}:00 · ${formatCompact(bucket.tokens)} tok`}
          >
            {bucket.isPeak ? <b className="peak-dot" aria-hidden="true" /> : null}
            <i style={{ height: `${Math.max(8, Math.round(bucket.level * 100))}%` }} />
          </div>
        ))}
      </div>
      <div className="day-strip-axis" aria-hidden="true">
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>23</span>
      </div>
    </div>
  );
}

function ArenaTile({ icon: Icon, label, value, unit = "", tone = "primary" }) {
  return (
    <div className={`arena-tile tone-${tone}`}>
      <div className="arena-tile-head">
        <Icon size={12} />
        <span>{label}</span>
      </div>
      <div className="arena-tile-val">
        <strong>{value}</strong>
        {unit ? <small>{unit}</small> : null}
      </div>
    </div>
  );
}

const VIEW_ICON_MAP = Object.freeze({
  vibe: Flame,
  pet: Bird,
  matrix: Terminal,
  pulse: Activity,
  machines: Monitor,
  chrono: Clock3,
});

function FloatingCapsule({
  open,
  view,
  setView,
  liveCliCount = 0,
  displayScope,
  onDisplayScope,
  vibeSkin,
  onCycleSkin,
  theme,
  onCycleTheme,
  surfaceMode,
  onToggleSurface,
  autoDirector,
  onToggleAutoDirector,
  onOpenHud,
  audioEnabled,
  onToggleAudio,
  isKioskUa,
}) {
  const navItems = VIEWS.map((id) => [id, VIEW_ICON_MAP[id] || Terminal]);

  return (
    <nav className={`floating-capsule ${open ? "is-open" : ""}`} aria-label="Desk cockpit controls">
      <div className="capsule-views">
        {navItems.map(([id, Icon]) => (
          <button
            key={id}
            type="button"
            className={view === id ? "active" : ""}
            aria-label={VIEW_LABELS[id]}
            aria-current={view === id ? "page" : undefined}
            onClick={() => setView(id)}
          >
            <Icon size={18} />
            {id === "matrix" && liveCliCount > 0 && view !== "matrix" ? (
              <i className="nav-cli-dot" aria-hidden="true" />
            ) : null}
          </button>
        ))}
      </div>
      <span className="capsule-sep" />
      <div className="capsule-actions">
        <button
          type="button"
          className="capsule-pill-btn"
          onClick={() => onDisplayScope(displayScope === "fleet" ? "host" : "fleet")}
          title="Toggle Fleet / Host scope"
        >
          {displayScope.toUpperCase()}
        </button>
        {view === "vibe" ? (
          <button type="button" className="capsule-pill-btn accent" onClick={onCycleSkin} title="Cycle Vibe skin">
            {VIBE_SKIN_LABELS[vibeSkin]}
          </button>
        ) : null}
        <button
          type="button"
          className="capsule-icon-btn"
          onClick={onToggleSurface}
          title={surfaceMode === "porcelain" ? "Obsidian Dark (L)" : "Porcelain Daylight (L)"}
        >
          {surfaceMode === "porcelain" ? <Moon size={15} /> : <Sun size={15} />}
        </button>
        <button type="button" className="capsule-icon-btn" onClick={onCycleTheme} title={`Theme: ${THEMES[theme].label}`}>
          <Palette size={15} />
        </button>
        <button
          type="button"
          className={`capsule-pill-btn capsule-auto-btn ${autoDirector ? "is-on" : ""}`}
          aria-pressed={autoDirector}
          onClick={onToggleAutoDirector}
          title="Optional Auto-Standby (Chrono on prolonged idle, wakes back to your pinned screen)"
        >
          AUTO
        </button>
        {!isKioskUa ? (
          <button
            type="button"
            className={`capsule-icon-btn ${audioEnabled ? "is-on" : ""}`}
            aria-pressed={audioEnabled}
            onClick={onToggleAudio}
            title="Toggle telemetry audio"
          >
            {audioEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
        ) : null}
        <button type="button" className="capsule-icon-btn" onClick={onOpenHud} title="Geek HUD">
          <SlidersHorizontal size={15} />
        </button>
      </div>
    </nav>
  );
}

function BottomNav({
  view,
  setView,
  liveCliCount = 0,
  status,
  connection,
  transport,
  vibeSkin,
  onCycleSkin,
  autoDirector,
  onToggleAutoDirector,
  audioEnabled,
  onToggleAudio,
  isKioskUa,
}) {
  const items = VIEWS.map((id) => [id, VIEW_ICON_MAP[id] || Terminal]);
  const displayStatus = connection === "live" ? status.overallStatus : "stale";

  return (
    <nav className="bottom-nav">
      <div className="nav-tabs">
        {items.map(([id, Icon]) => (
          <button
            key={id}
            type="button"
            aria-label={VIEW_LABELS[id]}
            aria-current={view === id ? "page" : undefined}
            className={view === id ? "active" : ""}
            onClick={() => setView(id)}
          >
            <Icon size={20} />
            <span>{VIEW_LABELS[id]}</span>
            {id === "matrix" && liveCliCount > 0 && view !== "matrix" ? (
              <i className="nav-cli-dot" aria-hidden="true" />
            ) : null}
          </button>
        ))}
      </div>
      <div className="nav-utilities">
        {view === "vibe" ? (
          <button type="button" className="util-pill" onClick={onCycleSkin} title="Cycle Vibe stage skin">
            <Sparkles size={13} />
            <span>{VIBE_SKIN_LABELS[vibeSkin]}</span>
          </button>
        ) : null}
        <button
          type="button"
          className={`util-pill ${autoDirector ? "is-on" : ""}`}
          aria-pressed={autoDirector}
          onClick={onToggleAutoDirector}
          title="Optional Auto-Standby (Chrono on prolonged idle, wakes back to your pinned screen)"
        >
          <AudioLines size={13} />
          <span>AUTO</span>
        </button>
        {!isKioskUa ? (
          <button
            type="button"
            className={`util-icon ${audioEnabled ? "is-on" : ""}`}
            onClick={onToggleAudio}
            aria-label={audioEnabled ? "Mute telemetry sound" : "Enable telemetry sound"}
          >
            {audioEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
        ) : null}
        <div className="freshness">
          <StatusLabel status={displayStatus} compact />
          <span className="transport-mini">{transport.toUpperCase()}</span>
        </div>
      </div>
    </nav>
  );
}

function GeekHudDialog({
  dialogRef,
  open,
  onClose,
  status,
  connection,
  transport,
  rttMs,
  uiRevision,
  theme,
  onTheme,
  surfaceMode,
  onToggleSurface,
  standbyClean,
  onToggleStandbyClean,
  vibeSkin,
  onVibeSkin,
  immersive,
  onImmersive,
  autoDirector,
  onAutoDirector,
  liveCliEnabled,
  onLiveCliEnabled,
  showcaseCycle,
  onShowcaseCycle,
  motionPaused,
  onMotionPaused,
  isKioskUa,
  displayScope,
  onDisplayScope,
}) {
  const outsidePress = useRef(false);

  const onCancel = (event) => {
    event.preventDefault();
    onClose();
  };

  const isOutside = (event) => {
    const el = dialogRef.current;
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    return event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      className="geek-hud-dialog"
      aria-labelledby="hud-title"
      onCancel={onCancel}
      onClose={onClose}
      onPointerDown={(e) => { outsidePress.current = isOutside(e); }}
      onPointerUp={(e) => { if (outsidePress.current && isOutside(e)) onClose(); }}
    >
      {open ? (
        <div className="hud-shell">
          <header className="hud-header">
            <div>
              <h2 id="hud-title">COCKPIT HUD · DIAGNOSTICS</h2>
              <span>{status.provider?.productName || FLEET_GATEWAY_NAME} · v{status.serverVersion || "—"}</span>
            </div>
            <button type="button" className="hud-close-btn" onClick={onClose} aria-label="Close HUD" autoFocus>
              <X size={16} />
            </button>
          </header>

          <div className="hud-grid">
            <div className="hud-section">
              <h3>COLOR PALETTE</h3>
              <div className="hud-chips">
                {THEME_ORDER.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={theme === id ? "active" : ""}
                    onClick={() => onTheme(id)}
                  >
                    {THEMES[id].label}
                  </button>
                ))}
              </div>
            </div>

            <div className="hud-section">
              <h3>VIBE STAGE SKIN</h3>
              <div className="hud-chips hud-skin-chips">
                {VIBE_SKINS.map((skin) => (
                  <button
                    key={skin}
                    type="button"
                    className={vibeSkin === skin ? "active" : ""}
                    onClick={() => onVibeSkin(skin)}
                  >
                    {VIBE_SKIN_LABELS[skin]}
                  </button>
                ))}
              </div>
            </div>

            <div className="hud-section">
              <h3>DESK CONTROLS</h3>
              <div className="hud-toggles">
                <button type="button" className={surfaceMode === "porcelain" ? "active" : ""} onClick={onToggleSurface}>
                  SURFACE: {surfaceMode === "porcelain" ? "PORCELAIN" : "OBSIDIAN"}
                </button>
                <button type="button" className={standbyClean ? "active" : ""} onClick={onToggleStandbyClean}>
                  PURE STANDBY: {standbyClean ? "ON" : "OFF"}
                </button>
                <button type="button" className={displayScope === "fleet" ? "active" : ""} onClick={() => onDisplayScope(displayScope === "fleet" ? "host" : "fleet")}>
                  SCOPE: {displayScope.toUpperCase()}
                </button>
                <button type="button" className={immersive ? "active" : ""} onClick={() => onImmersive(!immersive)}>
                  IMMERSIVE: {immersive ? "ON" : "OFF"}
                </button>
                <button type="button" className={autoDirector ? "active" : ""} onClick={() => onAutoDirector(!autoDirector)}>
                  AUTO-STANDBY: {autoDirector ? "ON" : "OFF"}
                </button>
                <button type="button" className={liveCliEnabled ? "active" : ""} onClick={() => onLiveCliEnabled(!liveCliEnabled)}>
                  LIVE CLI: {liveCliEnabled ? "ON" : "OFF"}
                </button>
                <button type="button" className={showcaseCycle ? "active" : ""} onClick={() => onShowcaseCycle(!showcaseCycle)}>
                  SHOWCASE: {showcaseCycle ? "ON" : "OFF"}
                </button>
                <button type="button" className={motionPaused ? "active" : ""} onClick={() => onMotionPaused(!motionPaused)}>
                  {motionPaused ? <Play size={12} /> : <Pause size={12} />}
                  {motionPaused ? "RESUME MOTION" : "PAUSE MOTION"}
                </button>
              </div>
            </div>

            <div className="hud-section hud-telemetry">
              <h3>RUNTIME LINK</h3>
              <dl>
                <div><dt>TRANSPORT</dt><dd>{transport.toUpperCase()} · {connection.toUpperCase()}</dd></div>
                <div><dt>LATENCY</dt><dd>{rttMs === null ? "PUSH" : `${rttMs} ms`}</dd></div>
                <div><dt>NODES</dt><dd>{status.fleet?.liveMachineCount || 0} / {status.fleet?.machineCount || 0} LIVE</dd></div>
                <div><dt>KIOSK UA</dt><dd>{isKioskUa ? "HTC KIOSK" : "BROWSER"}</dd></div>
                <div><dt>UI REV</dt><dd>{uiRevision ? uiRevision.slice(0, 10) : "LOCAL"}</dd></div>
              </dl>
            </div>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

function PetTokenStat({ label, value, unit, detail, barPercent = null }) {
  const clamped = barPercent === null || !Number.isFinite(Number(barPercent))
    ? null
    : Math.max(2, Math.min(100, Number(barPercent)));
  return (
    <div className="pet-token-stat">
      <div className="pet-token-label">
        <span>{label}</span>
        {detail ? <small>{detail}</small> : null}
        {clamped !== null ? (
          <span className="pet-stat-bar" aria-hidden="true">
            <i style={{ width: `${clamped}%` }} />
          </span>
        ) : null}
      </div>
      <div className="pet-token-value">
        <strong>{value}</strong>
        {unit ? <small>{unit}</small> : null}
      </div>
    </div>
  );
}

function PetMachineControl({
  machines,
  selected,
  followMode,
  pinnedMachineId = null,
  pinnedMachineName = "",
  pinnedMachineOffline = false,
  onFollowMode,
  onSelect,
  ariaLabel = "Pet host",
}) {
  if (!pinnedMachineOffline && machines.length <= 1) {
    return (
      <div className="pet-machine-label">
        <i className={selected.status} />
        <strong>{selected.machineName}</strong>
      </div>
    );
  }
  const pinned = followMode === "fixed";
  const selectValue = pinnedMachineOffline && pinnedMachineId ? pinnedMachineId : selected.machineId;
  const offlineLabel = pinnedMachineName || pinnedMachineId;
  const modeClass = pinned
    ? (pinnedMachineOffline ? "is-pinned is-offline" : "is-pinned")
    : "is-auto";
  return (
    <div className={`pet-machine-control ${modeClass}`}>
      <button
        type="button"
        className={modeClass}
        aria-pressed={pinned}
        onClick={() => onFollowMode(pinned ? "auto" : "fixed")}
        aria-label={pinned ? "Pinned to selected machine; click to auto follow" : "Auto-following active machine; click to pin"}
        title={pinned ? "Pinned (click for Auto follow)" : "Auto follow (click to Pin current machine)"}
      >
        {pinned ? (
          <>
            <Pin size={13} />
            <span>PIN</span>
          </>
        ) : (
          <>
            <Radio size={13} />
            <span>AUTO</span>
          </>
        )}
      </button>
      <label>
        <select
          aria-label={ariaLabel}
          value={selectValue}
          onChange={(event) => onSelect(event.target.value)}
        >
          {pinnedMachineOffline && pinnedMachineId ? (
            <option key={pinnedMachineId} value={pinnedMachineId}>
              {`${offlineLabel} (OFFLINE)`}
            </option>
          ) : null}
          {machines.map((machine) => (
            <option key={machine.machineId} value={machine.machineId}>
              {machine.machineName}
            </option>
          ))}
        </select>
        <ChevronDown size={15} />
      </label>
    </div>
  );
}

const SPRITE_STABILIZER_CACHE = new Map();

function loadSpriteCellStabilizer(spriteUrl, rows) {
  if (!spriteUrl || typeof document === "undefined") return Promise.resolve(null);
  const key = `${spriteUrl}|${rows}`;
  const cached = SPRITE_STABILIZER_CACHE.get(key);
  if (cached) return cached;

  const promise = new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    if (/^https?:\/\//i.test(spriteUrl)) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => {
      try {
        const cols = 8;
        const cw = 24;
        const ch = 26;
        const canvas = document.createElement("canvas");
        canvas.width = cols * cw;
        canvas.height = rows * ch;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const cells = [];
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            let bottomY = -1;
            let sumX = 0;
            let countLower = 0;
            let coreWidthSum = 0;
            let coreRows = 0;
            const x0 = c * cw;
            const y0 = r * ch;
            const lowerStart = Math.floor(ch * 0.45);
            const torsoY0 = Math.floor(ch * 0.52);
            const torsoY1 = Math.floor(ch * 0.78);
            for (let ly = 0; ly < ch; ly += 1) {
              let rowMinX = cw;
              let rowMaxX = -1;
              for (let lx = 0; lx < cw; lx += 1) {
                const a = data[((y0 + ly) * canvas.width + (x0 + lx)) * 4 + 3];
                if (a > 36) {
                  if (ly > bottomY) bottomY = ly;
                  if (ly >= lowerStart) {
                    sumX += lx;
                    countLower += 1;
                  }
                  if (lx < rowMinX) rowMinX = lx;
                  if (lx > rowMaxX) rowMaxX = lx;
                }
              }
              if (ly >= torsoY0 && ly <= torsoY1 && rowMaxX >= rowMinX) {
                coreWidthSum += (rowMaxX - rowMinX + 1);
                coreRows += 1;
              }
            }
            const valid = bottomY >= 0 && countLower > 8 && coreRows > 0;
            cells.push({
              bottomY,
              centerX: countLower > 0 ? sumX / countLower : cw * 0.5,
              coreWidth: coreRows > 0 ? coreWidthSum / coreRows : 0,
              valid,
            });
          }
        }
        resolve(computeSpriteCellStabilization(cells, { cols, cellWidth: cw, cellHeight: ch }));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = spriteUrl;
  });

  SPRITE_STABILIZER_CACHE.set(key, promise);
  return promise;
}

function PetSprite({
  pet,
  effectiveAct = null,
  timelineState = null,
  machineName,
  spriteUrl,
  tps = 0,
  allowPatrol = false,
  compactPatrol = false,
  paused = false,
  interactive = true,
}) {
  const rootRef = useRef(null);
  const actorRef = useRef(null);
  const shadowRef = useRef(null);
  const ghostRef = useRef(null);
  const prevFrameRef = useRef(null);
  const currFrameRef = useRef(null);
  const tpsRef = useRef(tps);
  const petRef = useRef(pet);
  const maxPatrolRef = useRef(compactPatrol ? 8 : 34);
  const spriteBoxRef = useRef({ width: 192, height: 208 });
  const stabilizerRef = useRef(null);
  const startedAtRef = useRef(null);
  const prevMotionFamilyRef = useRef(null);
  const jumpTimerRef = useRef(null);
  const poseRef = useRef(null);
  const [transientState, setTransientState] = useState(null);
  tpsRef.current = tps;
  petRef.current = pet;

  const prefersReducedMotion = usePrefersReducedMotion();
  const petState = pet.state || "idle";
  const petVersion = pet.spriteVersionNumber;
  const petHash = pet.assetHash;
  const spriteRows = Number(petVersion) === 2 ? 11 : 9;
  const resolvedState = transientState || normalizePetTimelineState(timelineState || effectiveAct || petState);
  const animCompatState = resolvedState === "turbo"
    ? "running"
    : resolvedState === "sleep" || resolvedState === "standby"
      ? "idle"
      : resolvedState;
  const animation = petAnimationForState(animCompatState);
  const spriteGrid = petSpriteGrid({ spriteVersionNumber: petVersion });
  const reduceMotion = paused || shouldReducePetMotion(navigator.userAgent, prefersReducedMotion);

  useEffect(() => () => {
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
  }, []);

  // Measure per-cell foot baseline & torso width once per custom spritesheet (fail-open)
  useEffect(() => {
    let cancelled = false;
    stabilizerRef.current = null;
    loadSpriteCellStabilizer(spriteUrl, spriteRows).then((table) => {
      if (!cancelled) stabilizerRef.current = table;
    });
    return () => {
      cancelled = true;
    };
  }, [spriteRows, spriteUrl]);

  // Measure real stage & sprite CSS widths so wide patrol never clips on 640x360 Kiosk or wide Desktop
  useEffect(() => {
    const rootEl = rootRef.current;
    const stageEl = rootEl?.parentElement;
    if (!rootEl) return undefined;
    const measure = () => {
      const spriteRect = rootEl.getBoundingClientRect();
      if (spriteRect.width > 8 && spriteRect.height > 8) {
        spriteBoxRef.current = { width: spriteRect.width, height: spriteRect.height };
      }
      if (!allowPatrol) return;
      if (compactPatrol) {
        maxPatrolRef.current = 7.5;
        return;
      }
      if (stageEl) {
        const stageW = stageEl.getBoundingClientRect().width;
        maxPatrolRef.current = computeSafePatrolRadius(stageW, spriteRect.width);
      }
    };
    measure();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(measure);
    if (stageEl) observer.observe(stageEl);
    observer.observe(rootEl);
    return () => observer.disconnect();
  }, [allowPatrol, compactPatrol]);

  useEffect(() => {
    const currEl = currFrameRef.current;
    const prevEl = prevFrameRef.current;
    const ghostEl = ghostRef.current;
    const actorEl = actorRef.current;
    const shadowEl = shadowRef.current;
    if (!currEl || !prevEl || !actorEl || !shadowEl) return undefined;

    const grid = petSpriteGrid({ spriteVersionNumber: petVersion });
    const timeline = buildNaturalPetTimeline(resolvedState, petVersion, reduceMotion);
    const motionFamily = resolvedState === "running" || resolvedState === "turbo" ? "patrol" : resolvedState;
    if (startedAtRef.current === null || prevMotionFamilyRef.current !== motionFamily) {
      startedAtRef.current = window.performance.now();
      prevMotionFamilyRef.current = motionFamily;
    }
    const startedAt = startedAtRef.current;

    let animationFrame = null;
    let lastTs = window.performance.now();
    let lastCurrPos = "";
    let lastPrevPos = "";

    const paintFrame = (timestamp) => {
      const dt = Math.max(0, Math.min(80, timestamp - lastTs));
      lastTs = timestamp;

      const motion = sampleNaturalPetMotion(timeline, timestamp - startedAt, {
        state: resolvedState,
        tps: tpsRef.current,
        pet: petRef.current,
        allowPatrol,
        maxPatrolPx: allowPatrol ? maxPatrolRef.current : 14,
        reduceMotion,
      });

      const currPos = `${grid.columnPosition(motion.currentFrame.columnIndex)} ${grid.rowPosition(motion.currentFrame.rowIndex)}`;
      if (currPos !== lastCurrPos) {
        currEl.style.backgroundPosition = currPos;
        if (ghostEl) ghostEl.style.backgroundPosition = currPos;
        lastCurrPos = currPos;
      }
      const prevPos = `${grid.columnPosition(motion.previousFrame.columnIndex)} ${grid.rowPosition(motion.previousFrame.rowIndex)}`;
      const showMorph = motion.crossfadeAlpha < 0.992 && prevPos !== currPos;
      if (showMorph) {
        if (prevPos !== lastPrevPos) {
          prevEl.style.backgroundPosition = prevPos;
          lastPrevPos = prevPos;
        }
        const prevOpacity = motion.crossfadeAlpha < 0.5 ? 1 : Math.max(0, 1 - (motion.crossfadeAlpha - 0.5) * 2);
        prevEl.style.opacity = prevOpacity.toFixed(3);
        currEl.style.opacity = motion.crossfadeAlpha.toFixed(3);
      } else {
        if (prevEl.style.opacity !== "0") prevEl.style.opacity = "0";
        if (currEl.style.opacity !== "1") currEl.style.opacity = "1";
      }

      if (ghostEl) {
        if (!compactPatrol && motion.ghostAlpha > 0.01) {
          ghostEl.style.opacity = motion.ghostAlpha.toFixed(3);
          ghostEl.style.transform = `translate3d(${motion.ghostOffsetX.toFixed(1)}px, 0, 0)`;
        } else if (ghostEl.style.opacity !== "0") {
          ghostEl.style.opacity = "0";
        }
      }

      const stabTable = stabilizerRef.current;
      const stabIdx = motion.currentFrame.rowIndex * 8 + motion.currentFrame.columnIndex;
      const stab = stabTable && stabTable[stabIdx] ? stabTable[stabIdx] : null;
      const dirSign = motion.flipX ? -1 : 1;
      const stabDx = stab ? dirSign * (stab.dxPct / 100) * spriteBoxRef.current.width : 0;
      const stabDy = stab ? (stab.dyPct / 100) * spriteBoxRef.current.height : 0;
      const stabScale = stab ? stab.scale : 1;

      const targetX = motion.translateX + stabDx;
      const targetY = (compactPatrol ? Math.max(-7.5, Math.min(2, motion.translateY * 0.55)) : motion.translateY) + stabDy;
      const targetRot = motion.rotateDeg;
      const targetSx = motion.scaleX * stabScale;
      const targetSy = motion.scaleY * stabScale;
      const targetShadow = motion.shadowScale;

      // Continuous exponential pose smoothing eliminates single-frame snaps across state switches
      if (!poseRef.current || reduceMotion) {
        poseRef.current = {
          x: targetX,
          y: targetY,
          rot: targetRot,
          sx: targetSx,
          sy: targetSy,
          shadow: targetShadow,
        };
      } else {
        const kPos = 1 - Math.exp(-dt / 68);
        const kPose = 1 - Math.exp(-dt / 42);
        const p = poseRef.current;
        p.x = lerpScalar(p.x, targetX, kPos);
        p.y = lerpScalar(p.y, targetY, kPose);
        p.rot = lerpScalar(p.rot, targetRot, kPose);
        p.sx = lerpScalar(p.sx, targetSx, kPose);
        p.sy = lerpScalar(p.sy, targetSy, kPose);
        p.shadow = lerpScalar(p.shadow, targetShadow, kPose);
      }

      const p = poseRef.current;
      actorEl.style.transform = `translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0) rotate(${p.rot.toFixed(2)}deg) scale(${(dirSign * p.sx).toFixed(4)}, ${p.sy.toFixed(4)})`;
      shadowEl.style.transform = `translate3d(${(p.x * 0.85).toFixed(2)}px, 0, 0) scale(${p.shadow.toFixed(3)}, 1)`;

      if (!reduceMotion && !paused) {
        animationFrame = window.requestAnimationFrame(paintFrame);
      }
    };

    paintFrame(window.performance.now());
    return () => {
      if (animationFrame !== null) window.cancelAnimationFrame(animationFrame);
    };
  }, [resolvedState, petHash, petVersion, reduceMotion, paused, allowPatrol, compactPatrol]);

  const onPointerEnter = (event) => {
    if (event.pointerType === "mouse") setTransientState("jumping");
  };
  const onPointerLeave = (event) => {
    if (event.pointerType === "mouse") setTransientState(null);
  };
  const onTapPet = () => {
    setTransientState("jumping");
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = setTimeout(() => setTransientState(null), 1500);
  };

  const spriteContent = (
    <>
      <span ref={shadowRef} className="pet-ground-shadow" aria-hidden="true" />
      <span ref={actorRef} className="pet-sprite-actor" aria-hidden="true">
        <span
          ref={ghostRef}
          className="pet-sprite-frame pet-sprite-ghost"
          style={{
            backgroundImage: `url(${spriteUrl})`,
            backgroundSize: spriteGrid.backgroundSize,
            opacity: 0,
          }}
        />
        <span
          ref={prevFrameRef}
          className="pet-sprite-frame pet-sprite-prev"
          style={{
            backgroundImage: `url(${spriteUrl})`,
            backgroundSize: spriteGrid.backgroundSize,
            opacity: 0,
          }}
        />
        <span
          ref={currFrameRef}
          className="pet-sprite-frame"
          style={{
            backgroundImage: `url(${spriteUrl})`,
            backgroundSize: spriteGrid.backgroundSize,
            opacity: 1,
          }}
        />
      </span>
    </>
  );

  const badgeState = effectiveAct || petState;
  if (!interactive) {
    return (
      <div ref={rootRef} className={`pet-sprite ${badgeState}`} data-pet-animation={animation.name} aria-hidden="true">
        {spriteContent}
      </div>
    );
  }

  return (
    <button
      ref={rootRef}
      type="button"
      className={`pet-sprite ${badgeState}`}
      aria-label={`${pet.displayName} on ${machineName}, ${PET_STATE_LABELS[badgeState] || badgeState}`}
      data-pet-animation={animation.name}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onClick={onTapPet}
    >
      {spriteContent}
    </button>
  );
}

function TokenBar({ label, value, max, color }) {
  const percent = max ? Math.max(3, Math.min(100, (value / max) * 100)) : 3;
  return (
    <div className="token-bar">
      <div><span>{label}</span><strong>{formatCompact(value)}</strong></div>
      <i><b className={color} style={{ width: `${percent}%` }} /></i>
    </div>
  );
}

function FullscreenButton() {
  if (navigator.userAgent.includes("AmbientOpsKiosk/")) return null;
  const enter = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    } catch { /* ignore */ }
  };
  return <button className="icon-button" onClick={enter} title="Fullscreen"><Maximize2 size={16} /></button>;
}

function StatusLabel({ status = "error", compact = false, age }) {
  const label = status === "live" ? "LIVE" : status === "stale" ? "STALE" : status === "unavailable" ? "N/A" : "ERROR";
  return (
    <span className={`status-label ${status} ${compact ? "compact" : ""}`}>
      <i /> <span>{label}</span>{age && status !== "live" ? <small>{formatDuration(age)}</small> : null}
    </span>
  );
}

function EmptyState() {
  return <div className="empty-state"><WifiOff size={34} /><strong>No agents</strong><span>Waiting for machine snapshots</span></div>;
}

function EinkDisplay({ status, connection }) {
  const now = useMinuteClock();
  const fleet = fleetForStatus(status);
  const attention = findAttentionMachine(status.machines);
  const waitingMachine = attention?.kind === "waiting" ? attention.machine : null;
  const activeHarnessCodes = fleet.harnesses && typeof fleet.harnesses === "object"
    ? Object.entries(fleet.harnesses)
      .filter(([, m]) => (Number(m?.tps) || 0) > 0 || (Number(m?.activeSessions) || 0) > 0)
      .sort((a, b) => (Number(b[1]?.tps) || 0) - (Number(a[1]?.tps) || 0))
      .slice(0, 4)
      .map(([k]) => harnessPresentation(k).short)
      .join(" · ")
    : "";

  return (
    <main className="eink-display">
      <header>
        <div>
          <h1>OPL FLEET COCKPIT</h1>
          <time>{formatTime(now, status.site?.timeZone)}</time>
        </div>
        <div className="eink-header-badges">
          {waitingMachine ? (
            <span className="eink-wait-badge">NEEDS INPUT · {waitingMachine.machineName.toUpperCase()}</span>
          ) : null}
          <StatusLabel status={connection === "live" ? status.overallStatus : "stale"} />
        </div>
      </header>
      <section className="eink-network">
        <h2>INTERNET</h2>
        <div className="metric"><span className="metric-label">DOWNLOAD</span><div><strong>{formatMetric(status.network.downloadMbps)}</strong><span>Mbps</span></div></div>
        <div className="metric"><span className="metric-label">UPLOAD</span><div><strong>{formatMetric(status.network.uploadMbps)}</strong><span>Mbps</span></div></div>
      </section>
      <section className="eink-codex">
        <div>
          <h2>FLEET COMPUTE</h2>
          {activeHarnessCodes ? <p className="eink-harnesses">{activeHarnessCodes}</p> : null}
        </div>
        <div className="metric"><span className="metric-label">1 MINUTE</span><div><strong>{formatTps(fleet.oneMinuteTps)}</strong><span>TPS</span></div></div>
        <div className="metric">
          <span className="metric-label">{status.daily ? `ACTIVE · TODAY ${formatCompact(status.daily.totalTokens)}` : "ACTIVE"}</span>
          <div><strong>{fleet.activeSessions}</strong><span>SESSIONS</span></div>
        </div>
      </section>
      <footer>
        <span>{fleet.liveMachineCount || status.machines.length}/{status.machines.length} NODES LIVE</span>
        <span>UPDATED {formatAge(status.generatedAt, true).toUpperCase()}</span>
      </footer>
    </main>
  );
}

function useDampedNumber(targetValue, { reduceMotion = false, paused = false } = {}) {
  const target = Number.isFinite(Number(targetValue)) ? Number(targetValue) : 0;
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    if (reduceMotion || paused || Math.abs(target - currentRef.current) < 0.35) {
      currentRef.current = target;
      setDisplay(target);
      return undefined;
    }

    let rafId = null;
    let lastTs = performance.now();
    const step = (timestamp) => {
      const dt = Math.max(8, Math.min(80, timestamp - lastTs));
      lastTs = timestamp;
      const delta = target - currentRef.current;
      if (Math.abs(delta) < 0.35) {
        currentRef.current = target;
        setDisplay(target);
        return;
      }
      const alpha = 1 - Math.exp(-dt / 95);
      currentRef.current += delta * alpha;
      setDisplay(currentRef.current);
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [paused, reduceMotion, target]);

  return display;
}

function useMinuteClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer = null;
    const schedule = () => {
      const current = new Date();
      setNow(current);
      const msToNextMinute = Math.max(500, 60_000 - (current.getSeconds() * 1000 + current.getMilliseconds()) + 40);
      timer = setTimeout(schedule, msToNextMinute);
    };
    schedule();
    const onVisible = () => {
      if (document.visibilityState === "visible") setNow(new Date());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return now;
}

function useAlignedSecondClock(paused = false) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (paused) return undefined;
    let timer = null;
    const tick = () => {
      const current = new Date();
      setNow(current);
      const delay = Math.max(80, 1000 - current.getMilliseconds() + 12);
      timer = setTimeout(tick, delay);
    };
    tick();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [paused]);
  return now;
}

function useDocumentVisible() {
  const [visible, setVisible] = useState(
    () => typeof document === "undefined" || document.visibilityState !== "hidden",
  );
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const onChange = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}

function usePrefersReducedMotion() {
  const query = "(prefers-reduced-motion: reduce)";
  const [preferred, setPreferred] = useState(
    () => typeof matchMedia === "function" && matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof matchMedia !== "function") return undefined;
    const mediaQuery = matchMedia(query);
    const onChange = (event) => setPreferred(event.matches);
    mediaQuery.addEventListener("change", onChange);
    return () => mediaQuery.removeEventListener("change", onChange);
  }, []);
  return preferred;
}

function useIsCompactDesk() {
  const query = "(max-width: 900px) and (max-height: 500px) and (orientation: landscape)";
  const [compact, setCompact] = useState(
    () => typeof matchMedia === "function" && matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof matchMedia !== "function") return undefined;
    const mediaQuery = matchMedia(query);
    const onChange = (event) => setCompact(event.matches);
    mediaQuery.addEventListener("change", onChange);
    return () => mediaQuery.removeEventListener("change", onChange);
  }, []);
  return compact;
}

function fleetVisualNodes(machines) {
  const ordered = [...machines].sort((left, right) => {
    const statusRank = { live: 0, stale: 1, error: 2 };
    const statusDifference = (statusRank[left.status] ?? 3) - (statusRank[right.status] ?? 3);
    if (statusDifference) return statusDifference;
    return String(left.machineName || left.machineId || "").localeCompare(String(right.machineName || right.machineId || ""));
  });
  if (ordered.length <= 6) return ordered.map(fleetNodeFromMachine);
  const groups = Array.from({ length: 6 }, () => []);
  ordered.forEach((machine, index) => groups[index % groups.length].push(machine));
  return groups.map((group, index) => {
    const tps = group.reduce((total, machine) => total + effectiveHostTps(machine), 0);
    const sessions = group.reduce((total, machine) => total + effectiveHostSessions(machine), 0);
    const cpu = averageReported(group.map((machine) => machine.cpuPercent));
    const hasWaiting = group.some((machine) => machine.status === "live" && machine.pet?.state === "waiting");
    return {
      id: `group-${index}`,
      name: `${group.length} nodes`,
      status: group.some((machine) => machine.status === "live") ? "live" : group.some((machine) => machine.status === "stale") ? "stale" : "error",
      petState: hasWaiting ? "waiting" : "idle",
      ...fleetMachineVisual({ tps, sessions, cpu }),
    };
  });
}

function fleetNodeFromMachine(machine) {
  const tps = effectiveHostTps(machine);
  const sessions = effectiveHostSessions(machine);
  return {
    id: machine.machineId,
    machineId: machine.machineId,
    name: machine.machineName,
    status: machine.status,
    petState: machine.pet?.state || "idle",
    harnesses: machine.harnesses || null,
    ...fleetMachineVisual({
      ...machine,
      oneMinute: { ...machine.oneMinute, tps },
      activeSessions: sessions,
    }),
  };
}

function averageReported(values) {
  const reported = values.map(finiteMetric).filter((value) => value !== null);
  return reported.length ? reported.reduce((sum, value) => sum + value, 0) / reported.length : null;
}

function finiteMetric(value) {
  return value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
}

function mergeStatusHistory(previous, next) {
  const previousMachines = new Map((previous?.machines || []).map((machine) => [machine.machineId, machine]));
  const machines = (next.machines || []).map((machine) => {
    const prior = previousMachines.get(machine.machineId);
    const sample = { at: machine.generatedAt, tps: effectiveHostTps(machine) };
    const sourceHistory = mergeHistorySamples(prior?.tpsHistory, machine.tpsHistory);
    return { ...machine, tpsHistory: appendHistorySample(sourceHistory, sample) };
  });
  const incomingFleet = fleetForStatus(next);
  const previousFleet = fleetForStatus(previous || {});
  const fleetSourceHistory = mergeHistorySamples(previousFleet.tpsHistory, incomingFleet.tpsHistory);
  const fleetHistory = appendHistorySample(fleetSourceHistory, {
    at: next.generatedAt,
    tps: Number(incomingFleet.oneMinuteTps || 0),
  });
  const fleet = { ...incomingFleet, tpsHistory: fleetHistory };
  return {
    ...next,
    fleet,
    codex: { ...next.codex, tpsHistory: fleetHistory },
    machines,
  };
}

function fleetForStatus(status = {}) {
  const source = status.fleet || status.codex || {};
  const machines = status.machines || [];
  return {
    status: source.status || status.codex?.status || "error",
    oneMinuteTps: Number(source.oneMinuteTps ?? status.codex?.oneMinuteTps) || 0,
    fiveMinuteTps: Number(source.fiveMinuteTps ?? status.codex?.fiveMinuteTps) || 0,
    oneMinuteRequests: Number(source.oneMinuteRequests ?? status.codex?.oneMinuteRequests) || 0,
    oneMinuteInputTokens: Number(source.oneMinuteInputTokens ?? status.codex?.oneMinuteInputTokens) || 0,
    oneMinuteCachedInputTokens: Number(source.oneMinuteCachedInputTokens ?? status.codex?.oneMinuteCachedInputTokens) || 0,
    oneMinuteOutputTokens: Number(source.oneMinuteOutputTokens ?? status.codex?.oneMinuteOutputTokens) || 0,
    oneMinuteReasoningOutputTokens: Number(source.oneMinuteReasoningOutputTokens ?? status.codex?.oneMinuteReasoningOutputTokens) || 0,
    cachePercent: Number(source.cachePercent ?? status.codex?.cachePercent) || 0,
    activeSessions: Number(source.activeSessions ?? status.codex?.activeSessions) || 0,
    cpuPercent: finiteMetric(source.cpuPercent ?? status.codex?.cpuPercent),
    cpuReportedMachineCount: Number(source.cpuReportedMachineCount ?? status.codex?.cpuReportedMachineCount) || 0,
    memoryPercent: finiteMetric(source.memoryPercent ?? status.codex?.memoryPercent),
    memoryReportedMachineCount: Number(source.memoryReportedMachineCount ?? status.codex?.memoryReportedMachineCount) || 0,
    machineCount: Number(source.machineCount ?? status.codex?.machineCount) || machines.length,
    liveMachineCount: Number(source.liveMachineCount ?? status.codex?.liveMachineCount) || 0,
    staleMachineCount: Number(source.staleMachineCount ?? status.codex?.staleMachineCount) || 0,
    workingMachineCount: Number(source.workingMachineCount) || machines.filter((m) => m.status === "live" && (effectiveHostTps(m) > 0 || effectiveHostSessions(m) > 0)).length,
    harnesses: source.harnesses || status.codex?.harnesses || null,
    tpsHistory: Array.isArray(source.tpsHistory) ? source.tpsHistory : [],
    loadVisualState: source.loadVisualState || null,
  };
}

function codexForDisplay(status, displayScope, machine) {
  if (displayScope === "fleet") return fleetForStatus(status);
  if (!machine) return EMPTY_STATUS.codex;
  return {
    status: machine.status,
    oneMinuteTps: effectiveHostTps(machine),
    fiveMinuteTps: Number(machine.fiveMinutes?.tps) || 0,
    oneMinuteRequests: Number(machine.oneMinute?.requests) || 0,
    cachePercent: Number(machine.cachePercent) || 0,
    activeSessions: effectiveHostSessions(machine),
    cpuPercent: finiteMetric(machine.cpuPercent),
    memoryPercent: finiteMetric(machine.memoryPercent),
    harnesses: machine.harnesses || null,
    tpsHistory: machine.tpsHistory || [],
  };
}

function networkForDisplay(status, displayScope, machine) {
  if (displayScope === "fleet") return status.network || EMPTY_STATUS.network;
  if (status.provider?.scope === "machine" && status.network?.source === "host") return status.network;
  return machine?.network || {
    status: "unavailable",
    source: "host",
    downloadMbps: null,
    uploadMbps: null,
    history: [],
  };
}

function trafficData(points, allowSampleData) {
  if (points.length > 1) return points;
  if (!allowSampleData) return [];
  return Array.from({ length: 48 }, (_, index) => ({
    downloadMbps: 700 + Math.sin(index / 5) * 80,
    uploadMbps: 115 + Math.cos(index / 7) * 16,
  }));
}

function networkUnavailableLabel(network) {
  return !network.source || network.source === "unconfigured" || network.status === "error" || network.status === "unavailable" ? "N/A" : "WAIT";
}

function networkSourceLabel(network, displayScope) {
  if (displayScope === "host") return network.source === "host" ? "HOST NET" : "UNAVAILABLE";
  return network.source === "unifi"
    ? "UNIFI GW"
    : network.source === "unifi-snmp-v3"
      ? "SNMPv3"
      : network.source === "demo" ? "DEMO WAN" : "UNCONFIGURED";
}

function networkClientsMetric(network) {
  if (network.clients !== null && network.clients !== undefined && Number.isFinite(Number(network.clients))) {
    return { value: Math.max(0, Math.round(Number(network.clients))) };
  }
  return { value: networkUnavailableLabel(network) };
}

function networkLatencyMetric(network) {
  if (network.latencyMs === null || network.latencyMs === undefined || !Number.isFinite(Number(network.latencyMs))) {
    return { value: networkUnavailableLabel(network), unit: "", accent: "" };
  }
  const value = Math.max(0, Number(network.latencyMs));
  const accent = value < 30 ? "primary" : value < 80 ? "warn" : "danger";
  return { value: value.toFixed(1), unit: "ms", accent };
}

function machineActivity(machine) {
  if (machine?.status === "error") return { active: false, label: "OFFLINE", detail: machine.platform };
  if (machine?.status === "stale") return { active: false, label: "IDLE", detail: "STALE TELEMETRY" };
  if (machine?.pet?.state === "waiting") return { active: true, label: "NEEDS INPUT", detail: "AWAITING APPROVAL" };
  const currentTps = effectiveHostTps(machine);
  if (currentTps > 0.005) return { active: true, label: "WORKING", detail: "LIVE WORKLOAD" };
  if (effectiveHostSessions(machine) > 0) return { active: false, label: "STANDBY", detail: `×${effectiveHostSessions(machine)} STANDBY` };
  if (Number(machine.fiveMinutes?.tps || 0) > 0.005) return { active: false, label: "IDLE", detail: "ACTIVE <5M" };
  return { active: false, label: "IDLE", detail: "STANDBY" };
}

function isMachineWorking(machine) {
  return machine?.status === "live" && machineActivity(machine).active;
}

function currentHourInZone(timeZone = "Asia/Shanghai") {
  try {
    const fmt = getCachedDateTimeFormatter(HOUR_FORMATTERS, timeZone, "en-GB", { hour: "2-digit", hour12: false });
    const n = Number.parseInt(fmt.format(new Date()), 10);
    return Number.isFinite(n) ? ((n % 24) + 24) % 24 : new Date().getHours();
  } catch {
    return new Date().getHours();
  }
}

function formatHmsInZone(date, timeZone = "Asia/Shanghai") {
  try {
    const fmt = getCachedDateTimeFormatter(TIME_HMS_FORMATTERS, timeZone, "en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    return fmt.format(date);
  } catch {
    return date.toISOString().slice(11, 19);
  }
}

function formatDateInZone(date, timeZone = "Asia/Shanghai") {
  try {
    const fmt = getCachedDateTimeFormatter(DATE_FORMATTERS, timeZone, "en-CA", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      weekday: "short",
    });
    return fmt.format(date).toUpperCase();
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function machineIcon(platform = "") {
  const lower = platform.toLowerCase();
  if (lower.includes("server") || lower.includes("linux")) return Server;
  if (lower.includes("windows")) return Monitor;
  return Laptop;
}

function compactHostLabel(name, maxLen = 12) {
  const s = String(name || "HOST").trim();
  return s.length <= maxLen ? s : `${s.slice(0, maxLen - 1)}…`;
}

function formatMetric(value) {
  return value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))
    ? METRIC_NUM_FMT.format(Number(value))
    : "N/A";
}

function formatTps(value) {
  const n = Number(value || 0);
  return n >= 100 ? TPS_INT_FMT.format(n) : TPS_DEC_FMT.format(n);
}

function formatCompact(value) {
  return COMPACT_NUM_FMT.format(value || 0);
}

function formatTime(date, timeZone = "Asia/Shanghai") {
  try {
    const fmt = getCachedDateTimeFormatter(TIME_HM_FORMATTERS, timeZone, "en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return fmt.format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

function formatAge(value, short = false) {
  if (!value) return "never";
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value).valueOf()) / 1000));
  if (seconds < 5) return short ? "now" : "Just now";
  return `${formatDuration(seconds)} ago`;
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.round(s / 60)}m`;
  return `${(s / 3600).toFixed(1).replace(/\.0$/, "")}h`;
}
