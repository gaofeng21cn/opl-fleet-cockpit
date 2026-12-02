export class GeekAudioEngine {
  constructor() {
    this.context = null;
    this.enabled = false;
    this.lastPulseAt = 0;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) {
      this.close();
      return;
    }
    this.ensureContext();
  }

  ensureContext() {
    if (this.context || typeof globalThis.window === "undefined") return this.context;
    const AudioCtx = globalThis.window.AudioContext || globalThis.window.webkitAudioContext;
    if (typeof AudioCtx !== "function") return null;
    try {
      this.context = new AudioCtx();
      if (this.context.state === "suspended") {
        this.context.resume?.().catch(() => {});
      }
    } catch {
      this.context = null;
    }
    return this.context;
  }

  triggerDataPulse(intensity = 0.25) {
    if (!this.enabled) return;
    const nowMs = Date.now();
    if (nowMs - this.lastPulseAt < 280) return;
    this.lastPulseAt = nowMs;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const clamped = Math.max(0, Math.min(1, Number(intensity) || 0));
      osc.type = "triangle";
      osc.frequency.setValueAtTime(420 + clamped * 340, now);
      osc.frequency.exponentialRampToValueAtTime(260 + clamped * 120, now + 0.045);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.018 + clamped * 0.016, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    } catch {
      // Ignore WebAudio transient errors on restricted browsers.
    }
  }

  close() {
    if (!this.context) return;
    try {
      this.context.close?.().catch(() => {});
    } catch { /* ignore */ }
    this.context = null;
  }
}
