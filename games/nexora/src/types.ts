export type HeroId = 'volt' | 'phantom' | 'titan' | 'nova' | 'pyro' | 'frost';
export type GameMode = 'deathmatch' | 'survival' | 'training';
export type ScreenState = 'title' | 'heroes' | 'collection' | 'mode' | 'multiplayer' | 'playing' | 'paused' | 'gameover';

export type MpCategory = 'pvp' | 'coop';
export type PvpFormat = '1v1' | '2v2' | '3v3' | 'ffa';
export type CoopFormat = 'solo' | 'coop2' | 'coop3' | 'coop4';
export type MpFormat = PvpFormat | CoopFormat;
export type TeamId = 'blue' | 'red' | 'ffa' | 'coop';

export interface WeaponConfig {
  id: string;
  name: string;
  damage: number;
  fireRate: number; // shots per second
  magSize: number;
  reloadTime: number;
  spread: number;
  adsSpread: number;
  burstCount?: number;
  burstInterval?: number;
  range: number;
  tracerColor: number;
  sfxKey: string;
  recoilPitch: number;
  automatic: boolean;
}

export interface AbilityConfig {
  id: string;
  name: string;
  shortName: string;
  key: 'Q' | 'E' | 'F';
  cooldown: number; // 0 for ultimate (uses charge 0..100)
  description: string;
  iconSvg: string;
}

export interface HeroConfig {
  id: HeroId;
  name: string;
  title: string;
  accentHex: string;
  accentColor: number;
  maxHp: number;
  moveSpeed: number;
  jumpSpeed: number;
  modelPath: string;
  primaryWeapon: WeaponConfig;
  ability1: AbilityConfig;
  ability2: AbilityConfig;
  ultimate: AbilityConfig;
}

export interface GameSettings {
  sensitivity: number;
  bgmVolume: number;
  sfxVolume: number;
  invertY: boolean;
}

export interface PersistentSave {
  schemaVersion: number;
  bestScore: number;
  bestWave: number;
  selectedHero: HeroId;
  selectedMode: GameMode;
  callsign?: string;
  settings: GameSettings;
}

export interface HudSnapshot {
  heroId: HeroId;
  mode: GameMode;
  isMultiplayer?: boolean;
  isCoop?: boolean;
  mpCategory?: MpCategory;
  mpFormat?: MpFormat;
  team?: TeamId;
  blueScore?: number;
  redScore?: number;
  teamScore?: number;
  remotePlayerCount?: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  ammo: number;
  magSize: number;
  reloading: boolean;
  weaponSlot: 1 | 2;
  weaponName: string;
  ab1Cd: number;
  ab1Max: number;
  ab2Cd: number;
  ab2Max: number;
  ultCharge: number; // 0..100
  kills: number;
  deaths: number;
  score: number;
  timeRemaining: number;
  wave: number;
  enemiesRemaining: number;
  targetKills: number;
  statuses: string[];
  instantCooldowns: boolean;
  countdown?: number;
  downed?: boolean;
  bleedoutTimer?: number;
  revivePrompt?: string | null;
  reviveProgress?: number; // 0..1
  bossName?: string | null;
  bossHp?: number;
  bossMaxHp?: number;
  objectiveText?: string | null;
}

export interface GameHandle {
  state: {
    screen: ScreenState;
    score: number;
    lives: number;
    kills: number;
    deaths: number;
    wave: number;
    hero: HeroId;
    mode: GameMode;
    player: { x: number; y: number; z: number; hp: number; maxHp: number; ammo: number; ultCharge: number };
    enemiesAlive: number;
    multiplayer: {
      endpoint: string;
      status: string;
      roomId: string | null;
      roomName: string | null;
      sessionId: string | null;
      inMatch: boolean;
      playerCount: number;
      errorMessage: string | null;
      category: MpCategory;
      format: MpFormat;
      team: TeamId;
      canRetry: boolean;
    };
  };
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  startMatch(mode?: GameMode, hero?: HeroId): void;
  selectHero(hero: HeroId): void;
  selectMode(mode: GameMode): void;
  triggerAbility(slot: 1 | 2 | 3): void;
  fireShot(): void;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
