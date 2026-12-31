import { createAudio, type AudioManager } from '@pillowfort/web-kit/audio';

const TRACKS: Record<string, string> = {
  bgm_arena: 'assets/audio/bgm_arena.mp3',
  shoot_volt: 'assets/audio/shoot_volt.wav',
  shoot_phantom: 'assets/audio/shoot_phantom.wav',
  shoot_titan: 'assets/audio/shoot_titan.wav',
  shoot_nova: 'assets/audio/shoot_nova.wav',
  shoot_pyro: 'assets/audio/shoot_pyro.wav',
  shoot_pistol: 'assets/audio/shoot_pistol.wav',
  reload: 'assets/audio/reload.wav',
  hitmarker: 'assets/audio/hitmarker.wav',
  kill_confirm: 'assets/audio/kill_confirm.wav',
  ability_dash: 'assets/audio/ability_dash.wav',
  ability_shock: 'assets/audio/ability_shock.wav',
  ability_cloak: 'assets/audio/ability_cloak.wav',
  ability_shield: 'assets/audio/ability_shield.wav',
  ability_heal: 'assets/audio/ability_heal.wav',
  ability_ult: 'assets/audio/ability_ult.wav',
  ability_flame_dash: 'assets/audio/ability_flame_dash.wav',
  ability_fireball: 'assets/audio/ability_fireball.wav',
  ability_fireball_hit: 'assets/audio/ability_fireball_hit.wav',
  ability_inferno: 'assets/audio/ability_inferno.wav',
  shoot_frost: 'assets/audio/shoot_frost.wav',
  ability_ice_barrier: 'assets/audio/ability_ice_barrier.wav',
  ability_frost_nova: 'assets/audio/ability_frost_nova.wav',
  ability_blizzard: 'assets/audio/ability_blizzard.wav',
  revive_complete: 'assets/audio/revive_complete.wav',
  hurt: 'assets/audio/hurt.wav',
  ui_click: 'assets/audio/ui_click.wav',
};

export class NexoraAudio {
  public readonly manager: AudioManager;
  private loaded = false;
  private bgmStarted = false;

  constructor(bgmVolume = 0.45, sfxVolume = 0.75) {
    this.manager = createAudio({
      bgmVolume,
      sfxVolume,
      muteStorageKey: 'nexora_muted',
      defaultSfxMinGapMs: 32,
    });
  }

  async init(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    await this.manager.load(TRACKS);
  }

  unlockAndStartBgm(): void {
    this.manager.unlock();
    if (!this.bgmStarted) {
      this.bgmStarted = true;
      this.manager.playBgm('bgm_arena', { loop: true, volume: 0.65, fadeMs: 600 });
    }
  }

  playSfx(key: string, volume = 0.85, jitter = 0.08): void {
    this.manager.playSfx(key, { volume, jitter });
  }

  setBgmVolume(v: number): void {
    this.manager.setBgmVolume(v);
  }

  setSfxVolume(v: number): void {
    this.manager.setSfxVolume(v);
  }

  toggleMute(): boolean {
    this.manager.toggleMute();
    return this.manager.isMuted();
  }

  isMuted(): boolean {
    return this.manager.isMuted();
  }

  dispose(): void {
    this.manager.dispose();
  }
}
