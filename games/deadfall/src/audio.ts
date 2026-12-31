import { createAudio, type AudioManager } from '@pillowfort/web-kit/audio';

export class SoundEngine {
  public readonly manager: AudioManager;
  private rainNode: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private loaded = false;
  private masterVol = 0.8;

  constructor() {
    this.manager = createAudio({
      bgmVolume: 0.42,
      sfxVolume: 0.78,
      muteStorageKey: 'deadfall_muted_v1',
      defaultSfxMinGapMs: 30,
    });
  }

  public async preload(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    await this.manager.load({
      bgm: 'assets/audio/bgm_apocalypse.mp3',
      pistol_fire: 'assets/audio/pistol_fire.wav',
      smg_fire: 'assets/audio/smg_fire.wav',
      rifle_fire: 'assets/audio/rifle_fire.wav',
      shotgun_fire: 'assets/audio/shotgun_fire.wav',
      sniper_fire: 'assets/audio/sniper_fire.wav',
      reload: 'assets/audio/reload.wav',
      empty_click: 'assets/audio/empty_click.wav',
      knife_swing: 'assets/audio/knife_swing.wav',
      grenade_explode: 'assets/audio/grenade_explode.wav',
      headshot_ding: 'assets/audio/headshot_ding.wav',
      hit_flesh: 'assets/audio/hit_flesh.wav',
      player_hurt: 'assets/audio/player_hurt.wav',
      pickup: 'assets/audio/pickup.wav',
      zombie_groan: 'assets/audio/zombie_groan.wav',
      zombie_roar: 'assets/audio/zombie_roar.wav',
      footstep: 'assets/audio/footstep.wav',
      ui_click: 'assets/audio/ui_click.wav',
    });
  }

  public unlockAndStartBgm(weatherIsRain: boolean): void {
    this.manager.unlock();
    this.manager.playBgm('bgm', { loop: true, volume: 0.45 * this.masterVol, fadeMs: 900 });
    this.startRainAmbience(weatherIsRain);
  }

  public setVolume(vol: number): void {
    this.masterVol = Math.max(0, Math.min(1, vol));
    this.manager.setBgmVolume(0.45 * this.masterVol);
    this.manager.setSfxVolume(0.85 * this.masterVol);
    if (this.rainGain && this.manager.context) {
      this.rainGain.gain.setTargetAtTime(
        this.rainGain.gain.value > 0.001 ? 0.14 * this.masterVol : 0,
        this.manager.context.currentTime,
        0.1
      );
    }
  }

  public setRainActive(active: boolean): void {
    if (!this.rainGain || !this.manager.context) return;
    this.rainGain.gain.setTargetAtTime(
      active ? 0.14 * this.masterVol : 0.0,
      this.manager.context.currentTime,
      0.25
    );
  }

  private startRainAmbience(active: boolean): void {
    const ctx = this.manager.context;
    const bus = this.manager.bgmGain;
    if (!ctx || !bus || this.rainNode) return;

    const length = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.06 * white) / 1.06;
      data[i] = last * 2.4;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1150;
    filter.Q.value = 0.65;

    const gain = ctx.createGain();
    gain.gain.value = active ? 0.14 * this.masterVol : 0.0;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    src.start();

    this.rainNode = src;
    this.rainGain = gain;
  }

  public play(key: string, volume = 0.9, jitter = 0.06): void {
    this.manager.playSfx(key, { volume, jitter });
  }

  public playSpatial(key: string, dist: number, maxDist = 42, baseVol = 0.85): void {
    if (dist > maxDist) return;
    const atten = Math.max(0.08, 1 - dist / maxDist);
    this.manager.playSfx(key, { volume: baseVol * atten * atten, jitter: 0.1 });
  }
}
