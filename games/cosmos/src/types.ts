export type GameMode =
  | 'title'
  | 'cinematic'
  | 'ship_interior'
  | 'space_flight'
  | 'landing_sequence'
  | 'planet_surface'
  | 'ending'
  | 'gameover';

export type CameraPerspective = 'first' | 'third';

export type PlanetId =
  | 'earth'
  | 'station'
  | 'memory'
  | 'archive'
  | 'ringed'
  | 'mars'
  | 'ice'
  | 'lava';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra' | 'cinematic';

export interface GraphicsSettings {
  preset: GraphicsPreset;
  textureQuality: 'low' | 'medium' | 'high' | 'ultra';
  shadows: 'off' | 'low' | 'medium' | 'high';
  reflections: 'low' | 'medium' | 'high';
  bloom: 'off' | 'subtle' | 'high' | 'cinematic';
  aoFog: 'off' | 'low' | 'high' | 'cinematic';
  effects: 'low' | 'medium' | 'high' | 'ultra';
  antialias: boolean;
  drawDistance: number;
  resolutionScale: number;
}

export type SuitDesignId = 'vanguard' | 'ares' | 'obsidian' | 'solaris' | 'cryo';
export type VisorStyleId = 'clear' | 'sapphire' | 'gold';

export interface SuitCustomization {
  design: SuitDesignId;
  visor: VisorStyleId;
  ledColor: string;
}

export interface UpgradeLevels {
  hull: number;
  scanner: number;
  thrusters: number;
  oxygen: number;
}

export type ShipSystemKey = 'power' | 'lifeSupport' | 'comms' | 'engines';

export interface ShipSystemsState {
  power: boolean;
  lifeSupport: boolean;
  comms: boolean;
  engines: boolean;
  vaultUnlocked: boolean;
}

export interface InventoryState {
  medkits: number;
  o2Canisters: number;
  suitPatches: number;
  rations: number;
  powerCells: number;
}

export type VoiceAudioKey =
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

export interface AudioLogEntry {
  id: string;
  title: string;
  speaker: string;
  timestamp: string;
  location: string;
  transcript: string;
  audioKey?: VoiceAudioKey;
  clueSummary: string;
  isPhoto?: boolean;
  photoPalette?: [string, string, string];
  photoCaption?: string;
}

export type PuzzleId = 'vessel_power' | 'earth_relay' | 'station_lab' | 'memory_resonance';

export type EndingId = 'preserve' | 'break' | 'final_memory';

export interface MissionProgress {
  tookHelm: boolean;
  minedOreCount: number;
  minedOreGoal: number;
  landedOnPlanet: boolean;
  crystalsHarvested: number;
  crystalsGoal: number;
  planetsVisited: PlanetId[];
  systemsRepaired: number;
  logsDiscovered: string[];
  puzzlesSolved: PuzzleId[];
  entityEncounters: number;
  truthUncovered: boolean;
  endingReached: EndingId | null;
}

export interface PlayerStats {
  hp: number;
  maxHp: number;
  o2: number;
  maxO2: number;
  fuel: number;
  maxFuel: number;
  suitDurability: number;
  maxSuitDurability: number;
  energy: number;
  maxEnergy: number;
  food: number;
  water: number;
  injured: boolean;
  ore: number;
  crystals: number;
  score: number;
  highScore: number;
  upgrades: UpgradeLevels;
  systems: ShipSystemsState;
  inventory: InventoryState;
}

export interface SavePayload {
  schemaVersion: number;
  highScore: number;
  ore: number;
  crystals: number;
  upgrades: UpgradeLevels;
  suit?: SuitCustomization;
  graphics?: GraphicsSettings;
  systems?: ShipSystemsState;
  inventory?: InventoryState;
  logsDiscovered?: string[];
  puzzlesSolved?: PuzzleId[];
  truthUncovered?: boolean;
  endingReached?: EndingId | null;
}

export interface GameHandle {
  state: {
    screen: 'title' | 'playing' | 'gameover';
    mode: GameMode;
    perspective: CameraPerspective;
    activePlanet: PlanetId;
    score: number;
    lives: number;
    hp: number;
    o2: number;
    fuel: number;
    suitDurability: number;
    energy: number;
    food: number;
    water: number;
    injured: boolean;
    ore: number;
    crystals: number;
    missions: MissionProgress;
    systems: ShipSystemsState;
    inventory: InventoryState;
    graphicsPreset: GraphicsPreset;
    suitDesign: SuitDesignId;
    player: { x: number; y: number; z: number };
    ship: { x: number; y: number; z: number; speed: number };
  };
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  skipCinematic(): void;
  enterSpaceFlight(): void;
  landOnPlanet(planetId?: PlanetId): void;
  warpToPlanet(planetId: PlanetId): void;
  returnToBridge(): void;
  setGraphicsPreset(preset: GraphicsPreset): void;
  setSuitDesign(design: SuitDesignId): void;
  openSecurityCams(): void;
  openLogsArchive(): void;
  repairShipSystem(key: ShipSystemKey): void;
  openPuzzle(puzzleId: PuzzleId): void;
  openArchiveChoice(): void;
  triggerEnding(endingId: EndingId): void;
}

declare global {
  interface Window {
    game?: GameHandle;
  }
}
