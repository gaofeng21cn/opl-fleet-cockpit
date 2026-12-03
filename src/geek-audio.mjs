export class GeekAudioEngine {
  constructor() {
    this.context = null;
    this.enabled = false;
    this.lastPulseAt = 0;
    this.lastWaitingAt = 0;
    this.lastDoneAt = 0;
    this.lastPeakAt = 0;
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
    if (!this.enabled) return false;
    const nowMs = Date.now();
    if (nowMs - this.lastPulseAt < 280) return false;
    this.lastPulseAt = nowMs;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") return false;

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
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Warm two-note fifth interval (C5 -> G5) when an agent enters `waiting` for approval.
   */
  triggerWaitingChime() {
    if (!this.enabled) return false;
    const nowMs = Date.now();
    if (nowMs - this.lastWaitingAt < 8_000) return false;
    this.lastWaitingAt = nowMs;
    return this.playNoteSequence([
      { freq: 523.25, offset: 0, duration: 0.095, peakGain: 0.026, wave: "sine" },
      { freq: 783.99, offset: 0.085, duration: 0.13, peakGain: 0.028, wave: "sine" },
    ]);
  }

  /**
   * Crisp rising micro-arpeggio when a heavy workload finishes cleanly.
   */
  triggerDoneChord() {
    if (!this.enabled) return false;
    const nowMs = Date.now();
    if (nowMs - this.lastDoneAt < 4_500) return false;
    this.lastDoneAt = nowMs;
    return this.playNoteSequence([
      { freq: 523.25, offset: 0, duration: 0.065, peakGain: 0.02, wave: "triangle" },
      { freq: 659.25, offset: 0.055, duration: 0.065, peakGain: 0.022, wave: "triangle" },
      { freq: 783.99, offset: 0.11, duration: 0.11, peakGain: 0.024, wave: "triangle" },
    ]);
  }

  /**
   * Subtle crystal ping when daily peak 1-minute TPS sets a new record.
   */
  triggerPeakChime() {
    if (!this.enabled) return false;
    const nowMs = Date.now();
    if (nowMs - this.lastPeakAt < 10_000) return false;
    this.lastPeakAt = nowMs;
    return this.playNoteSequence([
      { freq: 880, offset: 0, duration: 0.055, peakGain: 0.018, wave: "sine" },
      { freq: 1318.51, offset: 0.048, duration: 0.095, peakGain: 0.02, wave: "sine" },
    ]);
  }

  playNoteSequence(notes) {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running") return false;
    try {
      const base = ctx.currentTime;
      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = base + note.offset;
        const end = start + note.duration;
        osc.type = note.wave || "sine";
        osc.frequency.setValueAtTime(note.freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(note.peakGain || 0.02, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(end + 0.005);
      }
      return true;
    } catch {
      return false;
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
