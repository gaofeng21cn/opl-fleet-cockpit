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
 * browser SSE subscribers are connected.
 */
export function computeSourcePollDelayMs({
  baseIntervalMs,
  clientCount,
  consecutiveErrors = 0,
  idleMinIntervalMs = 5000,
}) {
  if (consecutiveErrors > 0) {
    return Math.min(15_000, Math.max(1000, baseIntervalMs) * (2 ** Math.min(consecutiveErrors - 1, 4)));
  }
  return clientCount > 0
    ? baseIntervalMs
    : Math.max(baseIntervalMs, idleMinIntervalMs);
}
