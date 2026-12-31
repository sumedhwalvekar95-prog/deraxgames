export type ScreenState = 'title' | 'playing' | 'paused' | 'gameover';
export type GameMode = 'survival' | 'story' | 'horde';
export type WeatherMode = 'storm' | 'ash' | 'night';

export type WeaponId = 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'knife';
export type ZombieType = 'walker' | 'runner' | 'crawler' | 'tank' | 'boss';

export interface WeaponSpec {
  id: WeaponId;
  slot: number;
  name: string;
  meshName: string;
  damage: number;
  headshotMult: number;
  fireRate: number; // shots per second
  magSize: number;
  maxReserve: number;
  reloadTime: number;
  spread: number;
  adsSpread: number;
  recoilPitch: number;
  recoilKick: number;
  pellets: number;
  range: number;
  auto: boolean;
  adsFov: number;
  sfx: string;
  noiseRadius: number;
  isMelee?: boolean;
  isScoped?: boolean;
}

export interface WeaponRuntime {
  mag: number;
  reserve: number;
  upgradeLevel: number;
}

export interface WorldCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  label?: string;
}

export interface LandmarkZone {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  color: string;
}

export interface PickupItem {
  id: number;
  type: 'ammo' | 'health' | 'upgrade';
  x: number;
  z: number;
  active: boolean;
  respawnTimer: number;
}

export interface GameSettings {
  sensitivity: number;
  volume: number;
  weather: WeatherMode;
  bloom: boolean;
}

export interface SaveData {
  mode: GameMode;
  wave: number;
  score: number;
  kills: number;
  headshots: number;
  hp: number;
  grenades: number;
  storyStage: number;
  playerX: number;
  playerZ: number;
  weapons: Record<WeaponId, WeaponRuntime>;
}

export interface RecordsData {
  bestScore: number;
  maxWave: number;
}

export interface GameStateSnapshot {
  screen: ScreenState;
  mode: GameMode;
  score: number;
  lives: number;
  wave: number;
  kills: number;
  headshots: number;
  hostiles: number;
  storyStage: number;
  objective: string;
  player: {
    x: number;
    y: number;
    z: number;
    hp: number;
    stamina: number;
    weapon: WeaponId;
    ammo: number;
    reserve: number;
    grenades: number;
  };
}

export interface GameHandle {
  state: GameStateSnapshot;
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  start(mode?: GameMode): void;
  teleportToObjective(): void;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
