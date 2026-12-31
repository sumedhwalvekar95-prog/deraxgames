import { createAudio, type AudioManager } from '@pillowfort/web-kit/audio';

export type SfxKey =
  | 'pickup'
  | 'ui'
  | 'airlock'
  | 'footstep'
  | 'mission'
  | 'voice_distress'
  | 'voice_warning'
  | 'voice_entity'
  | 'voice_log_vance'
  | 'voice_bb_stage1'
  | 'voice_bb_stage5'
  | 'voice_bb_stage6'
  | 'voice_echo_1'
  | 'voice_echo_2'
  | 'voice_echo_3';

export class CosmosAudio {
  private mgr: AudioManager;
  private loaded = false;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private lastEngineGain = -1;
  private lastEngineFreq = -1;

  // Big Bang cinematic audio nodes
  private bbNodes: AudioNode[] = [];
  private bbMaster: GainNode | null = null;

  // Atmospheric re-entry roar nodes
  private reentryGain: GainNode | null = null;
  private reentryFilter: BiquadFilterNode | null = null;

  // Helmet breathing synthesis state
  private breathTimer = 0;
  private silenceTimer = 0;
  private activeBgmTrack: 'bgm' | 'horror_drone' | 'earth_ambient' = 'bgm';

  constructor() {
    this.mgr = createAudio({
      bgmVolume: 0.42,
      sfxVolume: 0.72,
      muteStorageKey: 'cosmos_muted',
      defaultSfxMinGapMs: 45,
    });
  }

  async preload(): Promise<void> {
    if (this.loaded) return;
    await this.mgr.load({
      bgm: 'assets/audio/cosmos_theme.mp3',
      horror_drone: 'assets/audio/horror_drone.mp3',
      earth_ambient: 'assets/audio/earth_ambient.mp3',
      pickup: 'assets/audio/pickup.wav',
      ui: 'assets/audio/ui_click.wav',
      airlock: 'assets/audio/airlock.wav',
      footstep: 'assets/audio/footstep.wav',
      mission: 'assets/audio/mission_complete.wav',
      voice_distress: 'assets/audio/voice_distress.mp3',
      voice_warning: 'assets/audio/voice_warning.mp3',
      voice_entity: 'assets/audio/voice_entity.mp3',
      voice_log_vance: 'assets/audio/voice_log_vance.mp3',
      voice_bb_stage1: 'assets/audio/voice_bb_stage1.mp3',
      voice_bb_stage5: 'assets/audio/voice_bb_stage5.mp3',
      voice_bb_stage6: 'assets/audio/voice_bb_stage6.mp3',
      voice_echo_1: 'assets/audio/voice_echo_1.mp3',
      voice_echo_2: 'assets/audio/voice_echo_2.mp3',
      voice_echo_3: 'assets/audio/voice_echo_3.mp3',
    });
    this.loaded = true;
  }

  unlockAndStart(): void {
    this.mgr.unlock();
    this.activeBgmTrack = 'bgm';
    this.mgr.playBgm('bgm', { loop: true, volume: 0.12, fadeMs: 1200 });
    this.ensureEngineSynth();
    this.ensureReentrySynth();
  }

  setAmbientMode(mode: 'space' | 'horror' | 'earth'): void {
    const target = mode === 'horror' ? 'horror_drone' : mode === 'earth' ? 'earth_ambient' : 'bgm';
    const vol = mode === 'horror' ? 0.44 : mode === 'earth' ? 0.50 : 0.40;
    if (this.activeBgmTrack === target) {
      this.mgr.setBgmVolume(vol);
      return;
    }
    this.activeBgmTrack = target;
    this.mgr.playBgm(target, { loop: true, volume: vol, fadeMs: 1800 });
  }

  /** Dramatic silence: ducks BGM for important discoveries or psychological beats */
  triggerSuddenSilence(durationSec = 4.5): void {
    this.silenceTimer = Math.max(this.silenceTimer, durationSec);
    this.mgr.setBgmVolume(0.02);
  }

  /** Tick adaptive audio (silence recovery & astronaut helmet breathing) */
  updateAdaptive(dt: number, inEvaSuit: boolean, stress01: number): void {
    if (this.silenceTimer > 0) {
      this.silenceTimer -= dt;
      if (this.silenceTimer <= 0) {
        this.mgr.setBgmVolume(this.activeBgmTrack === 'earth_ambient' ? 0.50 : 0.42);
      }
    }

    if (inEvaSuit) {
      const interval = Math.max(1.8, 3.6 - stress01 * 1.5);
      this.breathTimer -= dt;
      if (this.breathTimer <= 0) {
        this.breathTimer = interval;
        this.playHelmetBreath(0.045 + stress01 * 0.055);
      }
    }
  }

  /** Gentle harmonic scientific scanner sonar pulse (replaces weapon sounds) */
  playScannerPulse(): void {
    if (!this.mgr.context || !this.mgr.sfxGain || this.mgr.isMuted()) return;
    try {
      const ctx = this.mgr.context;
      const now = ctx.currentTime;
      const freqs = [528, 792];
      for (let i = 0; i < freqs.length; i++) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freqs[i], now + i * 0.08);
        osc.frequency.exponentialRampToValueAtTime(freqs[i] * 1.25, now + 0.65 + i * 0.08);
        g.gain.setValueAtTime(0.001, now + i * 0.08);
        g.gain.linearRampToValueAtTime(0.11 / (i + 1), now + 0.06 + i * 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.72 + i * 0.08);
        osc.connect(g);
        g.connect(this.mgr.sfxGain);
        osc.start(now + i * 0.08);
        osc.stop(now + 0.78 + i * 0.08);
      }
    } catch {
      // ignore
    }
  }

  /** Single rhythmic heartbeat lub-dub pulse (used in Stage 1 Nothingness) */
  playHeartbeat(volume = 0.24): void {
    if (!this.mgr.context || !this.mgr.sfxGain || this.mgr.isMuted()) return;
    try {
      const ctx = this.mgr.context;
      const now = ctx.currentTime;
      const beats = [0, 0.24];
      for (let i = 0; i < beats.length; i++) {
        const t = now + beats[i];
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(i === 0 ? 64 : 52, t);
        osc.frequency.exponentialRampToValueAtTime(30, t + 0.18);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(i === 0 ? volume : volume * 0.72, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
        osc.connect(g);
        g.connect(this.mgr.sfxGain);
        osc.start(t);
        osc.stop(t + 0.25);
      }
    } catch {
      // ignore
    }
  }

  private playHelmetBreath(volume: number): void {
    if (!this.mgr.context || !this.mgr.sfxGain || this.mgr.isMuted()) return;
    try {
      const ctx = this.mgr.context;
      const now = ctx.currentTime;
      const dur = 1.15;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.6;
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.linearRampToValueAtTime(380, now + dur);
      filter.Q.value = 2.4;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.35);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.mgr.sfxGain);
      src.start(now);
      src.stop(now + dur + 0.05);
    } catch {
      // ignore
    }
  }

  /** Eerie distant metallic hull groan / clang */
  playMetallicClang(): void {
    if (!this.mgr.context || !this.mgr.sfxGain || this.mgr.isMuted()) return;
    try {
      const ctx = this.mgr.context;
      const now = ctx.currentTime;
      const freqs = [118, 173, 291];
      for (let i = 0; i < freqs.length; i++) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = i === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freqs[i] * (0.94 + Math.random() * 0.12), now);
        osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.72, now + 1.8);
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = freqs[i] * 1.6;
        f.Q.value = 6.0;
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.075 / (i + 1), now + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 1.9);
        osc.connect(f);
        f.connect(g);
        g.connect(this.mgr.sfxGain);
        osc.start(now);
        osc.stop(now + 2.0);
      }
    } catch {
      // ignore
    }
  }

  /** Brief radio static crackle burst */
  playRadioStatic(duration = 0.55): void {
    if (!this.mgr.context || !this.mgr.sfxGain || this.mgr.isMuted()) return;
    try {
      const ctx = this.mgr.context;
      const now = ctx.currentTime;
      const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1850;
      filter.Q.value = 1.6;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.mgr.sfxGain);
      src.start(now);
      src.stop(now + duration + 0.05);
    } catch {
      // ignore
    }
  }

  /** Emergency warning alarm pulse */
  playEmergencyAlarm(): void {
    if (!this.mgr.context || !this.mgr.sfxGain || this.mgr.isMuted()) return;
    try {
      const ctx = this.mgr.context;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.linearRampToValueAtTime(310, now + 0.55);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 900;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.11, now + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
      osc.connect(f);
      f.connect(g);
      g.connect(this.mgr.sfxGain);
      osc.start(now);
      osc.stop(now + 0.68);
    } catch {
      // ignore
    }
  }

  private ensureEngineSynth(): void {
    if (this.engineOsc || !this.mgr.context || !this.mgr.sfxGain) return;
    try {
      const ctx = this.mgr.context;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = 54;
      filter.type = 'lowpass';
      filter.frequency.value = 180;
      gain.gain.value = 0.0;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.mgr.sfxGain);
      osc.start();
      this.engineOsc = osc;
      this.engineFilter = filter;
      this.engineGain = gain;
    } catch {
      // AudioContext might still be suspended until gesture
    }
  }

  private ensureReentrySynth(): void {
    if (this.reentryGain || !this.mgr.context || !this.mgr.sfxGain) return;
    try {
      const ctx = this.mgr.context;
      const bufSize = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 260;
      filter.Q.value = 0.9;

      const gain = ctx.createGain();
      gain.gain.value = 0;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.mgr.sfxGain);
      src.start();

      this.reentryFilter = filter;
      this.reentryGain = gain;
    } catch {
      // Ignore if AudioContext unavailable
    }
  }

  /**
   * 6-Stage Extended Big Bang Orchestral WebAudio Score (~66 seconds):
   * 0-10s Nothingness (quiet tension + heartbeats driven by BigBangIntro)
   * 10-22s Big Bang detonation + orchestral major-9th swell
   * 22-33s Creation of Universe shimmering harmonic choir
   * 33-43s Birth of Humanity warm melodic chord
   * 43-55s The Archive & cosmic collapse rumble -> sudden dead silence
   * 55-66s The Rebirth golden signal pulse -> wake up alarm
   */
  playBigBangAudio(): void {
    this.stopBigBangAudio();
    this.mgr.setBgmVolume(0.02);
    if (!this.mgr.context || !this.mgr.sfxGain) return;
    try {
      const ctx = this.mgr.context;
      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.001, now);
      master.gain.linearRampToValueAtTime(0.35, now + 8.5);
      master.gain.setValueAtTime(0.55, now + 10.0);
      master.gain.linearRampToValueAtTime(0.36, now + 22.0);
      master.gain.setValueAtTime(0.34, now + 43.0);
      master.gain.linearRampToValueAtTime(0.45, now + 52.0);
      master.gain.exponentialRampToValueAtTime(0.001, now + 54.4);
      master.gain.setValueAtTime(0.001, now + 55.2);
      master.gain.linearRampToValueAtTime(0.36, now + 57.5);
      master.gain.exponentialRampToValueAtTime(0.001, now + 66.0);
      master.connect(this.mgr.sfxGain);
      this.bbMaster = master;

      // Sub-bass cosmic foundation drone
      const drone = ctx.createOscillator();
      drone.type = 'sine';
      drone.frequency.setValueAtTime(36, now);
      drone.frequency.exponentialRampToValueAtTime(72, now + 9.9);
      drone.frequency.exponentialRampToValueAtTime(36, now + 13.0);
      drone.frequency.setValueAtTime(41.2, now + 33.0);
      drone.frequency.exponentialRampToValueAtTime(28, now + 54.0);
      drone.frequency.setValueAtTime(49, now + 55.5);

      const droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.setValueAtTime(110, now);
      droneFilter.frequency.exponentialRampToValueAtTime(880, now + 10.2);
      droneFilter.frequency.exponentialRampToValueAtTime(240, now + 22.0);
      drone.connect(droneFilter);
      droneFilter.connect(master);
      drone.start(now);
      drone.stop(now + 66.2);
      this.bbNodes.push(drone, droneFilter);

      // Stage 2 Big Bang Detonation Noise Burst at t=10.0s
      const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 6, ctx.sampleRate);
      const nd = noiseBuf.getChannelData(0);
      for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'lowpass';
      noiseFilter.frequency.setValueAtTime(2600, now + 10.0);
      noiseFilter.frequency.exponentialRampToValueAtTime(140, now + 15.8);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.001, now + 9.95);
      noiseGain.gain.linearRampToValueAtTime(0.85, now + 10.08);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 15.9);
      noiseSrc.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(master);
      noiseSrc.start(now + 9.95);
      noiseSrc.stop(now + 16.0);
      this.bbNodes.push(noiseSrc, noiseFilter, noiseGain);

      // Orchestral Cosmic Swell (Stages 2–4: t=11s..44s)
      const chordFreqs = [130.81, 196.0, 261.63, 293.66, 329.63, 392.0];
      for (const f of chordFreqs) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, now + 11.0);
        osc.frequency.setValueAtTime(f * 1.122, now + 33.0); // Lift to warm key for Birth of Humanity
        g.gain.setValueAtTime(0.0001, now + 11.0);
        g.gain.linearRampToValueAtTime(0.065, now + 16.0);
        g.gain.setValueAtTime(0.055, now + 41.0);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 45.0);
        osc.connect(g);
        g.connect(master);
        osc.start(now + 11.0);
        osc.stop(now + 45.2);
        this.bbNodes.push(osc, g);
      }

      // Stage 6 Rebirth Crystalline Signal Harmonic (t=55.5s..65.5s)
      const rebirthFreqs = [261.63, 392.0, 523.25, 659.25];
      for (const f of rebirthFreqs) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + 55.5);
        g.gain.setValueAtTime(0.0001, now + 55.5);
        g.gain.linearRampToValueAtTime(0.06, now + 59.0);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 65.5);
        osc.connect(g);
        g.connect(master);
        osc.start(now + 55.5);
        osc.stop(now + 65.8);
        this.bbNodes.push(osc, g);
      }

      this.bbNodes.push(master);
    } catch {
      // Ignore if AudioContext suspended
    }
  }

  stopBigBangAudio(): void {
    if (this.bbMaster && this.mgr.context) {
      try {
        this.bbMaster.gain.cancelScheduledValues(this.mgr.context.currentTime);
        this.bbMaster.gain.setTargetAtTime(0.0001, this.mgr.context.currentTime, 0.08);
      } catch {
        // ignore
      }
    }
    this.bbMaster = null;
    this.bbNodes = [];
  }

  setReentryRoar(intensity01: number): void {
    if (!this.reentryGain || !this.reentryFilter || !this.mgr.context) return;
    const g = Math.max(0, Math.min(0.32, intensity01 * 0.32));
    this.reentryGain.gain.setTargetAtTime(g, this.mgr.context.currentTime, 0.08);
    this.reentryFilter.frequency.setTargetAtTime(180 + intensity01 * 720, this.mgr.context.currentTime, 0.08);
  }

  setEngineThrust(throttle01: number, boosting: boolean): void {
    if (!this.engineGain || !this.engineOsc || !this.engineFilter || !this.mgr.context) return;
    const targetGain = throttle01 <= 0.01 ? 0 : Math.min(0.16, 0.03 + throttle01 * 0.09 + (boosting ? 0.05 : 0));
    const targetFreq = 46 + throttle01 * 48 + (boosting ? 34 : 0);
    if (Math.abs(targetGain - this.lastEngineGain) > 0.005) {
      this.engineGain.gain.setTargetAtTime(targetGain, this.mgr.context.currentTime, 0.08);
      this.lastEngineGain = targetGain;
    }
    if (Math.abs(targetFreq - this.lastEngineFreq) > 1.5) {
      this.engineOsc.frequency.setTargetAtTime(targetFreq, this.mgr.context.currentTime, 0.08);
      this.engineFilter.frequency.setTargetAtTime(150 + targetFreq * 3.2, this.mgr.context.currentTime, 0.08);
      this.lastEngineFreq = targetFreq;
    }
  }

  play(key: SfxKey, volume = 0.75, jitter = 0.08): void {
    if (key.startsWith('voice_bb_')) {
      this.mgr.playSfx(key, { volume: Math.min(1, volume), jitter: 0.0, minGapMs: 500 });
    } else if (key.startsWith('voice_')) {
      this.playRadioStatic(0.32);
      this.mgr.playSfx(key, { volume: Math.min(1, volume), jitter: 0.01, minGapMs: 800 });
    } else {
      this.mgr.playSfx(key, { volume, jitter });
    }
  }

  toggleMute(): boolean {
    this.mgr.toggleMute();
    return this.mgr.isMuted();
  }

  isMuted(): boolean {
    return this.mgr.isMuted();
  }

  suspend(): void {
    if (this.mgr.context && this.mgr.context.state === 'running') {
      void this.mgr.context.suspend();
    }
  }

  resume(): void {
    if (this.mgr.context && this.mgr.context.state === 'suspended' && !this.mgr.isMuted()) {
      void this.mgr.context.resume();
    }
  }
}
