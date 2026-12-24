/**
 * Procedural Web Audio synthesizer for UrbanFlow.
 * Generates ambient city traffic hum, realistic two-tone ambulance sirens,
 * roadblock mechanical clicks, and preemption chimes 100% client-side.
 */
class TrafficSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;

  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenTimer: number | null = null;
  private sirenHigh = true;

  private enabled = true;
  private unlocked = false;
  private lastSignalTickMs = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(next ? 0.55 : 0, now, 0.06);
    if (!next) {
      this.stopSiren();
    }
  }

  /**
   * Must be called inside or after a user gesture to unlock AudioContext cleanly.
   */
  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.55 : 0;
      this.masterGain.connect(this.ctx.destination);
      this.setupAmbientNoise();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.unlocked = true;
  }

  private setupAmbientNoise(): void {
    if (!this.ctx || !this.masterGain) return;
    // Create a 2-second looping warm brown/pink noise buffer for subtle street ambience
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.03 * white) / 1.03;
      lastOut = data[i];
      data[i] *= 2.2;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.0;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start();

    this.ambientFilter = filter;
    this.ambientGain = gain;
  }

  public updateTrafficState(
    isPlaying: boolean,
    activeVehicles: number,
    activeEvCount: number
  ): void {
    if (!this.unlocked || !this.ctx || !this.ambientGain || !this.ambientFilter) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!this.enabled || !isPlaying) {
      this.ambientGain.gain.setTargetAtTime(0, now, 0.12);
      this.stopSiren();
      return;
    }

    const density = Math.min(1, activeVehicles / 160);
    // Gentle, non-fatiguing street hum
    const targetAmb = 0.025 + density * 0.065;
    this.ambientGain.gain.setTargetAtTime(targetAmb, now, 0.25);
    this.ambientFilter.frequency.setTargetAtTime(
      210 + density * 240,
      now,
      0.25
    );

    if (activeEvCount > 0) {
      this.startSiren();
    } else {
      this.stopSiren();
    }
  }

  private startSiren(): void {
    if (!this.enabled || !this.ctx || !this.masterGain || this.sirenOsc) return;

    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 660;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.value = 0.045;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start();

    this.sirenOsc = osc;
    this.sirenGain = gain;
    this.sirenHigh = true;

    this.sirenTimer = window.setInterval(() => {
      if (!this.ctx || !this.sirenOsc) return;
      this.sirenHigh = !this.sirenHigh;
      const targetFreq = this.sirenHigh ? 780 : 585;
      this.sirenOsc.frequency.setTargetAtTime(
        targetFreq,
        this.ctx.currentTime,
        0.045
      );
    }, 380);
  }

  public stopSiren(): void {
    if (this.sirenTimer !== null) {
      window.clearInterval(this.sirenTimer);
      this.sirenTimer = null;
    }
    if (this.sirenOsc && this.ctx && this.sirenGain) {
      const now = this.ctx.currentTime;
      const osc = this.sirenOsc;
      const g = this.sirenGain;
      g.gain.setTargetAtTime(0, now, 0.04);
      window.setTimeout(() => {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // ignore already stopped
        }
      }, 120);
    }
    this.sirenOsc = null;
    this.sirenGain = null;
  }

  public playRoadToggle(closed: boolean): void {
    if (!this.enabled || !this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = closed ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(closed ? 220 : 440, now);
    osc.frequency.exponentialRampToValueAtTime(closed ? 110 : 660, now + 0.14);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playErrorBeep(): void {
    if (!this.enabled || !this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.setValueAtTime(150, now + 0.08);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playEmergencyDispatch(): void {
    if (!this.enabled || !this.unlocked || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.09, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.18);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.2);
    });
  }

  public playSignalRelayClick(): void {
    if (!this.enabled || !this.unlocked || !this.ctx || !this.masterGain) return;
    const nowMs = performance.now();
    if (nowMs - this.lastSignalTickMs < 650) return;
    this.lastSignalTickMs = nowMs;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.025);
    gain.gain.setValueAtTime(0.025, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.035);
  }
}

export const soundEngine = new TrafficSoundEngine();
