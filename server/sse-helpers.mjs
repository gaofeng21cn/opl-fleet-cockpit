export const SSE_HIGH_WATER_BYTES = 64 * 1024;
export const SSE_MAX_BACKPRESSURE_BYTES = 512 * 1024;

/**
 * Broadcasts an SSE frame to connected subscribers, dropping slow/stalled
 * connections over the max backpressure cap and skipping frames over high-water.
 */
export function writeSseClients(clients, payload) {
  let wrote = 0;
  for (const client of [...clients]) {
    if (client.writableEnded || client.destroyed) {
      clients.delete(client);
      continue;
    }
    const pendingBytes = Number(client.writableLength) || 0;
    if (pendingBytes > SSE_MAX_BACKPRESSURE_BYTES) {
      clients.delete(client);
      client.destroy?.();
      continue;
    }
    if (pendingBytes > SSE_HIGH_WATER_BYTES) {
      continue;
    }
    try {
      client.write(payload);
      wrote += 1;
    } catch {
      clients.delete(client);
      client.destroy?.();
    }
  }
  return wrote;
}

/**
 * Returns true when an SSE heartbeat ping is needed because no broadcast or
 * heartbeat activity has occurred near the heartbeat interval.
 */
export function shouldSendSseHeartbeat(nowMs, lastActivityAtMs, heartbeatMs = 15_000) {
  const thresholdMs = Math.max(1000, heartbeatMs - 1000);
  return nowMs - (Number(lastActivityAtMs) || 0) >= thresholdMs;
}

/**
 * Computes the next upstream poll delay, backing off to idle frequency when zero
 * browser SSE subscribers are connected, and applying bounded equal jitter on
 * consecutive upstream errors to avoid synchronized retry storms.
 */
export function computeSourcePollDelayMs({
  baseIntervalMs,
  clientCount,
  consecutiveErrors = 0,
  idleMinIntervalMs = 5000,
  jitterRatio = 0.25,
  random = Math.random,
}) {
  if (consecutiveErrors > 0) {
    const cappedDelayMs = Math.min(
      15_000,
      Math.max(1000, baseIntervalMs) * (2 ** Math.min(consecutiveErrors - 1, 4)),
    );
    const ratio = Math.min(1, Math.max(0, Number(jitterRatio) || 0));
    if (ratio === 0) return cappedDelayMs;
    const sample = Math.min(1, Math.max(0, Number(random()) || 0));
    return Math.max(250, Math.round(cappedDelayMs * (1 - ratio + ratio * sample)));
  }
  return clientCount > 0
    ? baseIntervalMs
    : Math.max(baseIntervalMs, idleMinIntervalMs);
}

/**
 * Creates a self-healing periodic upstream source poll scheduler that tracks
 * consecutive error count, applies jittered backoff, and falls back to a safe
 * timer if delay calculation ever throws.
 */
export function createSourcePollScheduler({
  baseIntervalMs,
  getClientCount = () => 0,
  getConsecutiveErrors = () => 0,
  poll,
  onError = () => {},
  isShuttingDown = () => false,
  fallbackDelayMs = 5000,
  jitterRatio = 0.25,
  random = Math.random,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let timer = null;

  function nextDelayMs() {
    try {
      return computeSourcePollDelayMs({
        baseIntervalMs,
        clientCount: getClientCount(),
        consecutiveErrors: getConsecutiveErrors(),
        jitterRatio,
        random,
      });
    } catch (error) {
      onError(error);
      return fallbackDelayMs;
    }
  }

  function schedule(delayMs = nextDelayMs()) {
    if (isShuttingDown() || timer) return;
    const safeDelay = Number.isFinite(delayMs) ? Math.max(0, delayMs) : fallbackDelayMs;
    timer = setTimer(run, safeDelay);
    timer?.unref?.();
  }

  function run() {
    timer = null;
    if (isShuttingDown()) return;
    Promise.resolve()
      .then(() => poll())
      .catch((error) => {
        onError(error);
      })
      .finally(() => {
        try {
          schedule();
        } catch (error) {
          onError(error);
          schedule(fallbackDelayMs);
        }
      });
  }

  function wakeImmediate() {
    if (isShuttingDown()) return;
    if (timer) {
      clearTimer(timer);
      timer = null;
    }
    schedule(0);
  }

  function cancel() {
    if (!timer) return;
    clearTimer(timer);
    timer = null;
  }

  return {
    run,
    schedule,
    wakeImmediate,
    cancel,
    get hasPendingTimer() {
      return timer !== null;
    },
  };
}
