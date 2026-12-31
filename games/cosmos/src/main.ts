import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadState, saveState, registerAutoSave } from '@pillowfort/web-kit/platform';

import type {
  CameraPerspective,
  EndingId,
  GameMode,
  GraphicsPreset,
  GraphicsSettings,
  InventoryState,
  MissionProgress,
  PlanetId,
  PlayerStats,
  PuzzleId,
  SavePayload,
  ShipSystemKey,
  SuitCustomization,
  SuitDesignId,
  UpgradeLevels,
} from './types';
import { warmupShaders } from './shaderWarmup';
import { CosmosAudio } from './systems/audio';
import { VfxSystem } from './systems/vfx';
import {
  GRAPHICS_PRESETS,
  createDefaultGraphicsSettings,
  getBloomParams,
  getEffectsDensity,
  getEnvironmentIntensity,
  getFogScale,
  getShadowMapSize,
} from './systems/graphicsSettings';
import { DEFAULT_SUIT_CUSTOMIZATION, applySuitCustomization } from './systems/suitCustomization';
import { HorrorSystem } from './systems/horrorSystem';
import {
  MYSTERIOUS_VOICE_TRANSMISSIONS,
  PLANET_LOG_MAP,
  PUZZLE_DEFS,
  getAudioLogById,
} from './systems/storySystem';
import { BigBangIntro } from './cinematics/bigBangIntro';
import { loadAllAssets, type LoadedAssets } from './world/assets';
import { SpaceWorld } from './world/spaceWorld';
import { InteriorWorld } from './world/interiorWorld';
import { PlanetWorld } from './world/planetWorld';
import { getPlanetDef } from './world/planetsData';
import { HudController } from './ui/hud';

const DEFAULT_SAVE: SavePayload = {
  schemaVersion: 4,
  highScore: 0,
  ore: 5,
  crystals: 0,
  upgrades: { hull: 0, scanner: 0, thrusters: 0, oxygen: 0 },
};

class ProjectCosmosGame {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private timer = new THREE.Timer();

  private audio = new CosmosAudio();
  private vfx = new VfxSystem();
  private horror = new HorrorSystem();
  private bigBang = new BigBangIntro();
  private hud: HudController;

  private assets!: LoadedAssets;
  private spaceWorld!: SpaceWorld;
  private interiorWorld!: InteriorWorld;
  private planetWorld!: PlanetWorld;
  private playerAvatar!: THREE.Group;

  // Constant light rig (never added/removed or visibility-toggled mid-game)
  private hemiLight!: THREE.HemisphereLight;
  private sunLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private bridgeLight1!: THREE.PointLight;
  private bridgeLight2!: THREE.PointLight;

  // Game state
  private mode: GameMode = 'title';
  private perspective: CameraPerspective = 'first';
  private activePlanetId: PlanetId = 'earth';
  private paused = false;
  private elapsed = 0;
  private cinematicTime = 0;
  private landingTime = 0;
  private landingTargetId: PlanetId = 'earth';
  private shipLanded = false;
  private activeInteractId: string | null = null;
  private lastSuitDamageBucket = 0;

  private graphicsSettings: GraphicsSettings = createDefaultGraphicsSettings();
  private suitConfig: SuitCustomization = { ...DEFAULT_SUIT_CUSTOMIZATION };

  private stats: PlayerStats = {
    hp: 86,
    maxHp: 100,
    o2: 94,
    maxO2: 100,
    fuel: 90,
    maxFuel: 100,
    suitDurability: 88,
    maxSuitDurability: 100,
    energy: 68,
    maxEnergy: 100,
    food: 88,
    water: 86,
    injured: false,
    ore: 5,
    crystals: 0,
    score: 0,
    highScore: 0,
    upgrades: { hull: 0, scanner: 0, thrusters: 0, oxygen: 0 },
    systems: {
      power: false,
      lifeSupport: false,
      comms: false,
      engines: false,
      vaultUnlocked: false,
    },
    inventory: {
      medkits: 1,
      o2Canisters: 1,
      suitPatches: 1,
      rations: 2,
      powerCells: 1,
    },
  };

  private missions: MissionProgress = {
    tookHelm: false,
    minedOreCount: 0,
    minedOreGoal: 6,
    landedOnPlanet: false,
    crystalsHarvested: 0,
    crystalsGoal: 4,
    planetsVisited: [],
    systemsRepaired: 0,
    logsDiscovered: [],
    puzzlesSolved: [],
    entityEncounters: 0,
    truthUncovered: false,
    endingReached: null,
  };

  // On-foot player physics
  private playerPos = new THREE.Vector3(0, 0, 0.8);
  private playerVel = new THREE.Vector3();
  private playerYaw = 0;
  private playerPitch = 0;
  private playerGrounded = true;
  private walkCycle = 0;
  private stepTimer = 0;

  // Spaceflight physics (pure exploration & scientific scanning — zero combat!)
  private shipVel = new THREE.Vector3();
  private shipPitchVel = 0;
  private shipYawVel = 0;
  private scanCooldown = 0;

  // Input state
  private keys = new Set<string>();
  private pointerLocked = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private draggingLook = false;

  private shakeAmp = 0;

  constructor() {
    this.canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x091a2c, 0.0001);

    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.15, 5200);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, window.innerWidth / 2), Math.max(1, window.innerHeight / 2)),
      0.36,
      0.45,
      0.85,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.hud = new HudController({
      onStart: () => this.startExpedition(),
      onSkipCinematic: () => this.skipActiveCinematic(),
      onToggleView: () => this.togglePerspective(),
      onToggleMute: () => this.audio.toggleMute(),
      onInteractClick: () => this.triggerInteract(),
      onBuyUpgrade: (k) => this.buyUpgrade(k),
      onRepairSystem: (k) => this.repairShipSystem(k),
      onCraftItem: (item) => this.craftItem(item),
      onUseItem: (item) => this.useItem(item),
      onPlayAudioLog: (key) => this.audio.play(key, 0.9),
      onWarpToPlanet: (id) => this.warpToPlanet(id),
      onUpdateSuit: (suit) => this.applySuitConfig(suit),
      onSelectGraphicsPreset: (preset) => this.applyGraphicsPreset(preset),
      onUpdateGraphics: (partial) => this.updateGraphicsSettings(partial),
      onPuzzleSolved: (pid) => this.handlePuzzleSolved(pid),
      onSelectEnding: (eid) => this.triggerEnding(eid),
      onReturnFromEnding: () => this.completePlanetTouchdown('archive'),
      onRestart: () => this.restartRun(),
      onLookDrag: (dx, dy) => this.applyLookDelta(dx, dy),
    });

    this.setupLights();
    this.bindEvents();
    this.registerGameHandle();
    void this.boot();
  }

  private setupLights(): void {
    this.hemiLight = new THREE.HemisphereLight(0x8ec8ff, 0x1c2436, 1.35);
    this.sunLight = new THREE.DirectionalLight(0xfff1dc, 2.7);
    this.sunLight.position.set(110, 120, 80);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 260;
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;

    this.rimLight = new THREE.DirectionalLight(0x38b8ff, 0.8);
    this.rimLight.position.set(-70, 35, -80);

    this.bridgeLight1 = new THREE.PointLight(0xff4a58, 0, 28, 1.4);
    this.bridgeLight1.position.set(0, 3.4, -2.5);
    this.bridgeLight2 = new THREE.PointLight(0xff9844, 0, 32, 1.3);
    this.bridgeLight2.position.set(0, 3.4, 7.2);

    this.scene.add(this.hemiLight, this.sunLight, this.rimLight, this.bridgeLight1, this.bridgeLight2);
  }

  private async boot(): Promise<void> {
    const [assets, saved] = await Promise.all([
      loadAllAssets(this.renderer),
      loadState<SavePayload>('cosmos_save_v1', DEFAULT_SAVE),
      this.audio.preload(),
    ]);

    this.assets = assets;
    this.hydrateSave(saved);

    this.scene.background = assets.skyboxTex;
    this.scene.environment = assets.envMap;

    this.spaceWorld = new SpaceWorld(assets);
    this.interiorWorld = new InteriorWorld(assets);
    this.planetWorld = new PlanetWorld(assets);
    this.playerAvatar = assets.astronaut.clone(true);
    applySuitCustomization(this.playerAvatar, this.suitConfig, 1 - this.stats.suitDurability / this.stats.maxSuitDurability);
    this.playerAvatar.visible = false;

    this.scene.add(
      this.bigBang.group,
      this.spaceWorld.group,
      this.interiorWorld.group,
      this.planetWorld.group,
      this.vfx.group,
      this.horror.entityMesh,
      this.playerAvatar,
    );

    this.interiorWorld.group.visible = false;
    this.planetWorld.group.visible = false;
    this.spaceWorld.group.visible = true;
    this.bigBang.group.visible = false;

    this.applyGraphicsToEngine();
    this.hud.syncGraphicsUI(this.graphicsSettings);
    this.hud.syncSuitState(this.suitConfig);

    await warmupShaders({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      composer: this.composer,
      textures: [assets.skyboxTex, assets.hullTex, assets.terrainTex, assets.asteroidTex],
    });

    registerAutoSave(() => ({ cosmos_save_v1: this.buildSavePayload() }), { intervalMs: 12000 });

    this.hud.setMode('title');
    this.hud.setReady();
    this.timer.reset();
    requestAnimationFrame((t) => this.loop(t));
  }

  private hydrateSave(raw: SavePayload | null): void {
    if (!raw || typeof raw !== 'object') return;
    this.stats.highScore = Number.isFinite(raw.highScore) ? raw.highScore : 0;
    if (raw.upgrades && typeof raw.upgrades === 'object') {
      const legacyUp = raw.upgrades as unknown as Record<string, unknown>;
      this.stats.upgrades = {
        hull: Math.min(4, Math.max(0, Number(legacyUp.hull) || 0)),
        scanner: Math.min(4, Math.max(0, Number(legacyUp.scanner ?? legacyUp.weapons) || 0)),
        thrusters: Math.min(4, Math.max(0, Number(legacyUp.thrusters) || 0)),
        oxygen: Math.min(4, Math.max(0, Number(legacyUp.oxygen) || 0)),
      };
      this.recalcCaps(false);
    }
    if (raw.suit) {
      this.suitConfig = { ...DEFAULT_SUIT_CUSTOMIZATION, ...raw.suit };
    }
    if (raw.graphics) {
      this.graphicsSettings = { ...this.graphicsSettings, ...raw.graphics };
    }
    if (Array.isArray(raw.logsDiscovered)) {
      this.missions.logsDiscovered = [...raw.logsDiscovered];
    }
    if (Array.isArray(raw.puzzlesSolved)) {
      this.missions.puzzlesSolved = [...raw.puzzlesSolved];
    }
    if (typeof raw.truthUncovered === 'boolean') {
      this.missions.truthUncovered = raw.truthUncovered;
    }
  }

  private buildSavePayload(): SavePayload {
    return {
      schemaVersion: 4,
      highScore: Math.max(this.stats.highScore, this.stats.score),
      ore: this.stats.ore,
      crystals: this.stats.crystals,
      upgrades: { ...this.stats.upgrades },
      suit: { ...this.suitConfig },
      graphics: { ...this.graphicsSettings },
      systems: { ...this.stats.systems },
      inventory: { ...this.stats.inventory },
      logsDiscovered: [...this.missions.logsDiscovered],
      puzzlesSolved: [...this.missions.puzzlesSolved],
      truthUncovered: this.missions.truthUncovered,
      endingReached: this.missions.endingReached,
    };
  }

  private applySuitConfig(suit: SuitCustomization): void {
    this.suitConfig = { ...suit };
    const dmgFrac = 1 - this.stats.suitDurability / this.stats.maxSuitDurability;
    if (this.playerAvatar) applySuitCustomization(this.playerAvatar, this.suitConfig, dmgFrac);
    this.audio.play('ui', 0.55);
    void saveState('cosmos_save_v1', this.buildSavePayload());
  }

  private applyGraphicsPreset(preset: GraphicsPreset): void {
    this.graphicsSettings = { ...GRAPHICS_PRESETS[preset] };
    this.applyGraphicsToEngine();
    this.hud.syncGraphicsUI(this.graphicsSettings);
    this.audio.play('ui', 0.55);
    void saveState('cosmos_save_v1', this.buildSavePayload());
  }

  private updateGraphicsSettings(partial: Partial<GraphicsSettings>): void {
    this.graphicsSettings = { ...this.graphicsSettings, ...partial };
    this.applyGraphicsToEngine();
    this.hud.syncGraphicsUI(this.graphicsSettings);
    void saveState('cosmos_save_v1', this.buildSavePayload());
  }

  private applyGraphicsToEngine(): void {
    const g = this.graphicsSettings;
    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(Math.min(2, Math.max(0.5, baseDpr * g.resolutionScale)));

    const shadowSz = getShadowMapSize(g.shadows);
    this.renderer.shadowMap.enabled = shadowSz > 0;
    this.sunLight.castShadow = shadowSz > 0;
    if (shadowSz > 0 && this.sunLight.shadow.mapSize.x !== shadowSz) {
      this.sunLight.shadow.mapSize.set(shadowSz, shadowSz);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }

    this.scene.environmentIntensity = getEnvironmentIntensity(g.reflections);

    const bloom = getBloomParams(g.bloom);
    this.bloomPass.enabled = bloom.enabled;
    this.bloomPass.strength = bloom.strength;
    this.bloomPass.radius = bloom.radius;
    this.bloomPass.threshold = bloom.threshold;

    this.camera.far = g.drawDistance;
    this.camera.updateProjectionMatrix();

    if (this.spaceWorld) {
      this.spaceWorld.setEffectsDensity(getEffectsDensity(g.effects));
    }
  }

  private recalcCaps(refill = false): void {
    this.stats.maxHp = 100 + this.stats.upgrades.hull * 35;
    this.stats.maxO2 = 100 + this.stats.upgrades.oxygen * 40;
    this.stats.maxFuel = 100 + this.stats.upgrades.thrusters * 25;
    this.stats.maxSuitDurability = 100 + this.stats.upgrades.hull * 20;
    if (refill) {
      this.stats.hp = this.stats.maxHp;
      this.stats.o2 = this.stats.maxO2;
      this.stats.fuel = this.stats.maxFuel;
      this.stats.suitDurability = this.stats.maxSuitDurability;
      this.stats.energy = this.stats.maxEnergy;
      this.stats.food = 100;
      this.stats.water = 100;
      this.stats.injured = false;
    }
  }

  private discoverAudioLog(logId: string, playVoice = true): void {
    const entry = getAudioLogById(logId);
    if (!entry) return;
    const isNew = !this.missions.logsDiscovered.includes(logId);
    if (isNew) {
      this.missions.logsDiscovered.push(logId);
      this.stats.score += 250;
      if (logId === 'log_memory_world') {
        this.missions.truthUncovered = true;
      }
      void saveState('cosmos_save_v1', this.buildSavePayload());
    }
    this.audio.triggerSuddenSilence(3.8);
    if (playVoice && entry.audioKey) {
      this.audio.play(entry.audioKey, 0.92);
    } else {
      this.audio.playRadioStatic(0.4);
    }
    this.hud.showComms(
      `${isNew ? 'MEMORY RECOVERED // ' : ''}${entry.speaker}`,
      `${entry.title}: ${entry.clueSummary} (Open ARCHIVE [L] to inspect)`,
      8.0,
      true,
    );
  }

  private handlePuzzleSolved(puzzleId: PuzzleId): void {
    const def = PUZZLE_DEFS[puzzleId];
    if (!def) return;
    if (!this.missions.puzzlesSolved.includes(puzzleId)) {
      this.missions.puzzlesSolved.push(puzzleId);
      this.stats.score += 350;
    }
    this.audio.play('mission', 0.9);
    this.audio.triggerSuddenSilence(3.0);

    if (puzzleId === 'vessel_power') {
      this.stats.systems.power = true;
      this.stats.systems.vaultUnlocked = true;
      this.stats.energy = this.stats.maxEnergy;
      this.missions.systemsRepaired = Math.max(1, this.missions.systemsRepaired + 1);
      this.discoverAudioLog('log_vessel_cryo', true);
    } else if (puzzleId === 'earth_relay') {
      this.discoverAudioLog('log_earth_ruins', true);
    } else if (puzzleId === 'station_lab') {
      this.discoverAudioLog('log_station_lab', true);
    } else if (puzzleId === 'memory_resonance') {
      this.missions.truthUncovered = true;
      this.discoverAudioLog('log_memory_world', true);
    }

    this.hud.showComms(`HARMONIC LOCK // ${def.location.toUpperCase()}`, def.rewardText, 7.0);
    void saveState('cosmos_save_v1', this.buildSavePayload());
  }

  private triggerEnding(endingId: EndingId): void {
    this.missions.endingReached = endingId;
    this.stats.score += 1000;
    this.mode = 'ending';
    this.audio.play('mission', 0.95);
    this.audio.setAmbientMode(endingId === 'break' ? 'space' : 'earth');
    this.hud.showEnding(endingId, this.stats.score, this.missions);
    void saveState('cosmos_save_v1', this.buildSavePayload());
  }

  private repairShipSystem(key: ShipSystemKey): void {
    if (this.stats.systems[key]) return;
    const costs: Record<ShipSystemKey, [number, number]> = {
      power: [3, 0],
      lifeSupport: [2, 0],
      comms: [3, 0],
      engines: [4, 1],
    };
    const [oreNeed, crysNeed] = costs[key];
    if (this.stats.ore < oreNeed || this.stats.crystals < crysNeed) return;

    this.stats.ore -= oreNeed;
    this.stats.crystals -= crysNeed;
    this.stats.systems[key] = true;
    this.missions.systemsRepaired =
      (this.stats.systems.power ? 1 : 0) +
      (this.stats.systems.lifeSupport ? 1 : 0) +
      (this.stats.systems.comms ? 1 : 0) +
      (this.stats.systems.engines ? 1 : 0);
    if (key === 'power') {
      this.stats.systems.vaultUnlocked = true;
      this.stats.energy = this.stats.maxEnergy;
      if (!this.missions.puzzlesSolved.includes('vessel_power')) {
        this.missions.puzzlesSolved.push('vessel_power');
      }
    }
    this.stats.score += 250;
    this.audio.play('mission', 0.85);
    this.hud.showComms(
      'RESEARCH VESSEL // SYSTEM RESTORED',
      `${key.toUpperCase()} online! ${key === 'power' ? 'Lighting stabilized and Sealed Memory Vault unlocked in Rear Bay.' : 'Vessel survivability improved.'}`,
      5.5,
    );
    void saveState('cosmos_save_v1', this.buildSavePayload());
  }

  private craftItem(item: keyof InventoryState): void {
    const costs: Record<keyof InventoryState, [number, number]> = {
      medkits: [2, 0],
      o2Canisters: [1, 0],
      suitPatches: [2, 0],
      rations: [1, 0],
      powerCells: [2, 1],
    };
    const [oreNeed, crysNeed] = costs[item];
    if (this.stats.ore < oreNeed || this.stats.crystals < crysNeed) return;
    this.stats.ore -= oreNeed;
    this.stats.crystals -= crysNeed;
    this.stats.inventory[item] += 1;
    this.audio.play('pickup', 0.75);
    void saveState('cosmos_save_v1', this.buildSavePayload());
  }

  private useItem(item: keyof InventoryState): void {
    if (this.stats.inventory[item] <= 0) return;
    this.stats.inventory[item] -= 1;
    if (item === 'medkits') {
      this.stats.hp = Math.min(this.stats.maxHp, this.stats.hp + 45);
      this.stats.injured = false;
    } else if (item === 'o2Canisters') {
      this.stats.o2 = Math.min(this.stats.maxO2, this.stats.o2 + 60);
    } else if (item === 'suitPatches') {
      this.stats.suitDurability = Math.min(this.stats.maxSuitDurability, this.stats.suitDurability + 55);
    } else if (item === 'rations') {
      this.stats.food = Math.min(100, this.stats.food + 50);
      this.stats.water = Math.min(100, this.stats.water + 50);
    } else if (item === 'powerCells') {
      this.stats.energy = Math.min(this.stats.maxEnergy, this.stats.energy + 50);
      this.stats.fuel = Math.min(this.stats.maxFuel, this.stats.fuel + 30);
    }
    this.audio.play('pickup', 0.8);
    void saveState('cosmos_save_v1', this.buildSavePayload());
  }

  private startExpedition(): void {
    this.audio.unlockAndStart();
    this.audio.play('ui', 0.65);
    this.audio.playBigBangAudio();

    this.mode = 'cinematic';
    this.cinematicTime = 0;
    this.bigBang.reset();
    this.spaceWorld.group.visible = false;
    this.interiorWorld.group.visible = false;
    this.planetWorld.group.visible = false;
    this.playerAvatar.visible = false;
    this.scene.background = new THREE.Color(0x000000);
    (this.scene.fog as THREE.FogExp2).density = 0.00005;
    this.hud.setMode('cinematic');
  }

  private skipActiveCinematic(): void {
    if (this.mode === 'cinematic') {
      this.audio.stopBigBangAudio();
      this.bigBang.group.visible = false;
      this.hud.setBigBangEffects(0, 0, 0, null);
      this.enterBridgeInterior();
    } else if (this.mode === 'landing_sequence') {
      this.completePlanetTouchdown(this.landingTargetId);
    }
  }

  private enterBridgeInterior(): void {
    this.mode = 'ship_interior';
    this.audio.stopBigBangAudio();
    this.audio.play('airlock', 0.7);
    this.audio.setAmbientMode('horror');
    this.audio.setEngineThrust(0, false);
    this.audio.setReentryRoar(0);

    this.bigBang.group.visible = false;
    this.spaceWorld.group.visible = true;
    this.spaceWorld.playerShip.visible = false;
    this.interiorWorld.group.visible = true;
    this.interiorWorld.setLandedStatus(this.shipLanded);
    this.planetWorld.group.visible = false;

    this.scene.background = this.assets.skyboxTex;
    (this.scene.fog as THREE.FogExp2).color.setHex(0x0a101a);
    (this.scene.fog as THREE.FogExp2).density = 0.012 * getFogScale(this.graphicsSettings.aoFog);
    this.hemiLight.color.set(0x6e8fb8);
    this.hemiLight.groundColor.set(0x161822);
    this.sunLight.color.set(0xffe0c8);

    this.playerPos.copy(this.interiorWorld.spawnPos);
    this.playerVel.set(0, 0, 0);
    this.playerYaw = 0;
    this.playerPitch = -0.04;
    this.playerAvatar.visible = this.perspective === 'third';

    this.hud.setMode('ship_interior', this.activePlanetId);
    const pName = getPlanetDef(this.activePlanetId).name;
    if (this.shipLanded) {
      this.hud.showComms(
        'RESEARCH VESSEL // SURFACE DOCKED',
        `Landed at ${pName}. Walk aft to the Rear Airlock [E] to step outside, or take the Helm to launch.`,
        6.0,
      );
    } else if (this.missions.logsDiscovered.length === 0) {
      this.audio.playEmergencyAlarm();
      this.hud.showComms(
        'ARCHIVE MEMORY RESTORED: 01 // RESEARCH VESSEL',
        'You awaken alone. No crew. Check the Voice Echo pad [E], stabilize the Warp Reactor in Engineering [E], or inspect Security Cams [K].',
        9.0,
        true,
      );
    } else {
      this.hud.showComms(
        'LOC 1 // RESEARCH VESSEL',
        'Vessel standing by. Open Star Map [M] to chart course to Earth, The Forgotten Station, The Memory World, or The Archive.',
        5.5,
      );
    }
  }

  private enterSpaceFlight(): void {
    this.mode = 'space_flight';
    this.shipLanded = false;
    this.audio.play('airlock', 0.75);
    this.audio.setAmbientMode('space');
    this.audio.setReentryRoar(0);

    this.bigBang.group.visible = false;
    this.spaceWorld.group.visible = true;
    this.spaceWorld.playerShip.visible = true;
    this.spaceWorld.setReentryEffect(0);
    this.interiorWorld.group.visible = false;
    this.planetWorld.group.visible = false;
    this.playerAvatar.visible = false;
    this.vfx.resetRibbons(this.spaceWorld.playerShip.position);

    this.scene.background = this.assets.skyboxTex;
    (this.scene.fog as THREE.FogExp2).density = 0.00008;
    this.hemiLight.color.set(0x8ec8ff);
    this.hemiLight.groundColor.set(0x1c2436);
    this.sunLight.color.set(0xfff1dc);
    this.bridgeLight1.intensity = 0;
    this.bridgeLight2.intensity = 0;

    this.shipVel.set(0, 0, 0);
    this.shipPitchVel = 0;
    this.shipYawVel = 0;
    this.stats.o2 = this.stats.maxO2;

    if (!this.missions.tookHelm) {
      this.missions.tookHelm = true;
      this.stats.score += 150;
      this.audio.play('mission', 0.8);
      this.hud.showComms(
        'DEEP SPACE // ARCHIVE SIGNAL DETECTED',
        'Open Star Map [M] to warp to Earth, The Forgotten Station, The Memory World, or The Archive. Press [F] to pulse Quantum Scanner.',
        7.0,
      );
      void saveState('cosmos_save_v1', this.buildSavePayload());
    }
    this.hud.setMode('space_flight', this.activePlanetId);
  }

  private warpToPlanet(planetId: PlanetId): void {
    this.activePlanetId = planetId;
    const pInst = this.spaceWorld.getPlanetById(planetId);
    if (this.mode !== 'space_flight') {
      this.enterSpaceFlight();
    }
    const approachDir = new THREE.Vector3(0.35, 0.18, 0.92).normalize();
    const orbitDist = pInst.def.radius + 90;
    this.spaceWorld.playerShip.position.copy(pInst.def.position).addScaledVector(approachDir, orbitDist);
    this.spaceWorld.playerShip.lookAt(pInst.def.position);
    this.shipVel.set(0, 0, 0);
    this.vfx.resetRibbons(this.spaceWorld.playerShip.position);
    this.audio.play('airlock', 0.8);
    this.hud.showComms(
      `WARP COMPLETE // ${pInst.def.name}`,
      `${pInst.def.description} Press [E] to descend and explore.`,
      6.0,
    );
  }

  private beginLandingSequence(planetId: PlanetId): void {
    this.landingTargetId = planetId;
    this.activePlanetId = planetId;
    this.mode = 'landing_sequence';
    this.landingTime = 0;

    this.spaceWorld.group.visible = true;
    this.spaceWorld.playerShip.visible = true;
    this.interiorWorld.group.visible = false;
    this.planetWorld.group.visible = false;
    this.playerAvatar.visible = false;

    const pDef = getPlanetDef(planetId);
    this.hud.setMode('landing_sequence', planetId);
    this.hud.setCinematicCaption(`APPROACHING ${pDef.name} // DESCENT TRAJECTORY LOCKED`, 'CINEMATIC TRANSITION');
    this.audio.play('airlock', 0.8);
  }

  private completePlanetTouchdown(planetId: PlanetId): void {
    const pDef = getPlanetDef(planetId);
    this.activePlanetId = planetId;
    this.mode = 'planet_surface';
    this.shipLanded = true;
    this.audio.play('airlock', 0.85);

    if (planetId === 'earth' || planetId === 'memory') {
      this.audio.setAmbientMode('earth');
    } else if (planetId === 'station') {
      this.audio.setAmbientMode('horror');
    } else {
      this.audio.setAmbientMode('space');
    }
    this.audio.setEngineThrust(0, false);
    this.audio.setReentryRoar(0);

    this.spaceWorld.group.visible = false;
    this.spaceWorld.setReentryEffect(0);
    this.interiorWorld.group.visible = false;
    this.planetWorld.configureForPlanet(pDef);
    this.planetWorld.group.visible = true;
    this.vfx.clearAll();

    this.scene.background = new THREE.Color(pDef.skyHorizon);
    (this.scene.fog as THREE.FogExp2).color.set(pDef.fogColor);
    (this.scene.fog as THREE.FogExp2).density = pDef.fogDensity * getFogScale(this.graphicsSettings.aoFog);
    this.hemiLight.color.set(pDef.hemiSky);
    this.hemiLight.groundColor.set(pDef.hemiGround);
    this.sunLight.color.set(pDef.sunTint);
    this.bridgeLight1.intensity = 0;
    this.bridgeLight2.intensity = 0;

    this.playerPos.copy(this.planetWorld.spawnPos);
    this.playerVel.set(0, 0, 0);
    this.playerYaw = Math.PI;
    this.playerPitch = -0.05;
    this.playerAvatar.visible = this.perspective === 'third';

    if (!this.missions.planetsVisited.includes(planetId)) {
      this.missions.planetsVisited.push(planetId);
      this.stats.score += 250;
    }
    if (!this.missions.landedOnPlanet) {
      this.missions.landedOnPlanet = true;
      this.stats.score += 300;
      this.audio.play('mission', 0.85);
      void saveState('cosmos_save_v1', this.buildSavePayload());
    }

    this.hud.setMode('planet_surface', planetId);
    if (planetId === 'earth') {
      this.hud.showComms(
        'LOC 2 // EARTH — THE SILENT WORLD',
        'Empty streets, overgrown forests, zero life signs. Locate the glowing Memory Terminal [E] and align the Research Facility Relay [E].',
        7.5,
      );
    } else if (planetId === 'station') {
      this.hud.showComms(
        'LOC 3 // THE FORGOTTEN STATION (AETHER-IX)',
        'Abandoned orbital deck. Override Lab 04\'s quantum lock [E] and recover the temporal anomaly log [E].',
        7.5,
        true,
      );
    } else if (planetId === 'memory') {
      this.hud.showComms(
        'LOC 4 // THE MEMORY WORLD',
        'Gravity distortion detected. Fragments of vanished universes surround you. Synchronize the Identity Echo pedestal [E] to learn who is speaking.',
        8.0,
        true,
      );
    } else if (planetId === 'archive') {
      this.hud.showComms(
        'LOC 5 // THE ARCHIVE',
        'You have stepped beyond normal space. Walk to the Archive Core Altar ahead [E] to make your final decision.',
        8.0,
      );
    } else {
      this.hud.showComms(
        `EVA EXPLORATION // ${pDef.name}`,
        'Locate the glowing Memory Beacon [E] or collect resonant crystals before returning to the Research Vessel.',
        6.0,
      );
    }
  }

  private restartRun(): void {
    this.audio.play('ui', 0.7);
    this.recalcCaps(true);
    this.stats.hp = 86;
    this.stats.o2 = 94;
    this.stats.suitDurability = 88;
    this.stats.energy = 68;
    this.stats.score = 0;
    this.stats.ore = 5;
    this.stats.crystals = 0;
    this.stats.systems = { power: false, lifeSupport: false, comms: false, engines: false, vaultUnlocked: false };
    this.stats.inventory = { medkits: 1, o2Canisters: 1, suitPatches: 1, rations: 2, powerCells: 1 };
    this.missions = {
      tookHelm: false,
      minedOreCount: 0,
      minedOreGoal: 6,
      landedOnPlanet: false,
      crystalsHarvested: 0,
      crystalsGoal: 4,
      planetsVisited: [],
      systemsRepaired: 0,
      logsDiscovered: [],
      puzzlesSolved: [],
      entityEncounters: 0,
      truthUncovered: false,
      endingReached: null,
    };
    this.shipLanded = false;
    this.horror.reset();
    this.spaceWorld.resetEntities();
    this.planetWorld.resetCrystals();
    this.vfx.clearAll();
    this.enterBridgeInterior();
  }

  private togglePerspective(): void {
    this.perspective = this.perspective === 'first' ? 'third' : 'first';
    this.audio.play('ui', 0.5);
    if (this.mode === 'ship_interior' || this.mode === 'planet_surface') {
      this.playerAvatar.visible = this.perspective === 'third';
    }
  }

  private buyUpgrade(key: keyof UpgradeLevels): void {
    const lvl = this.stats.upgrades[key];
    if (lvl >= 4) return;
    const baseCosts: Record<keyof UpgradeLevels, [number, number]> = {
      hull: [4, 0],
      scanner: [4, 1],
      thrusters: [4, 1],
      oxygen: [3, 1],
    };
    const oreNeed = baseCosts[key][0] + lvl * 2;
    const crysNeed = baseCosts[key][1] + Math.floor(lvl / 2);
    if (this.stats.ore < oreNeed || this.stats.crystals < crysNeed) return;

    this.stats.ore -= oreNeed;
    this.stats.crystals -= crysNeed;
    this.stats.upgrades[key] = lvl + 1;
    this.recalcCaps(true);
    this.stats.score += 120;
    this.audio.play('mission', 0.8);
    void saveState('cosmos_save_v1', this.buildSavePayload());
  }

  /** Non-violent scientific Quantum Scanner Pulse in spaceflight */
  private triggerScannerPulse(): void {
    if (this.scanCooldown > 0) return;
    this.scanCooldown = 0.85;
    this.audio.playScannerPulse();

    const ship = this.spaceWorld.playerShip;
    const scanRange = 85 + this.stats.upgrades.scanner * 28;
    let extracted = 0;

    for (const a of this.spaceWorld.asteroids) {
      if (!a.alive) continue;
      if (a.mesh.position.distanceTo(ship.position) <= scanRange) {
        a.alive = false;
        a.mesh.visible = false;
        const yieldAmt = a.oreValue + this.stats.upgrades.scanner;
        this.stats.ore += yieldAmt;
        this.missions.minedOreCount += yieldAmt;
        this.stats.fuel = Math.min(this.stats.maxFuel, this.stats.fuel + 16);
        this.stats.score += 120;
        extracted += yieldAmt;
        this.vfx.spawnExplosion(a.mesh.position, a.radius * 1.2, 0x38e8ff);
      }
    }

    if (extracted > 0) {
      this.audio.play('pickup', 0.75);
      this.hud.showComms('QUANTUM SCANNER // SAMPLE EXTRACTED', `Recovered +${extracted} Mineral Ore & refined thruster fuel from drifting asteroids.`, 4.2);
    } else {
      this.hud.showComms('QUANTUM SCANNER // DEEP SPACE PING', '38 Hz Archive harmonic detected. Open Star Map [M] to warp directly to any Narrative Location.', 3.8);
    }
  }

  private triggerInteract(): void {
    if (!this.activeInteractId) return;
    const id = this.activeInteractId;
    if (id === 'helm') {
      this.enterSpaceFlight();
    } else if (id === 'upgrades') {
      this.audio.play('ui', 0.65);
      this.hud.setUpgradesOpen(true);
    } else if (id === 'reactor_puzzle') {
      this.audio.play('ui', 0.65);
      this.hud.openPuzzle('vessel_power');
    } else if (id === 'cameras') {
      this.audio.playRadioStatic(0.3);
      this.hud.setCamerasOpen(true);
    } else if (id === 'bridge_log') {
      this.discoverAudioLog('log_vessel_cryo', true);
    } else if (id === 'medbay') {
      this.stats.hp = this.stats.maxHp;
      this.stats.injured = false;
      this.stats.food = 100;
      this.stats.water = 100;
      this.stats.suitDurability = this.stats.maxSuitDurability;
      this.audio.play('pickup', 0.8);
      this.hud.showComms('MEDBAY & GALLEY', 'Injuries treated, EVA suit resealed, and nutrition/hydration restored to 100%.', 4.5);
    } else if (id === 'vault') {
      if (this.stats.systems.vaultUnlocked || this.missions.logsDiscovered.length >= 2) {
        this.stats.systems.vaultUnlocked = true;
        if (!this.missions.logsDiscovered.includes('log_vessel_vault')) {
          this.stats.crystals += 2;
          this.stats.inventory.medkits += 1;
          this.stats.inventory.powerCells += 1;
        }
        this.discoverAudioLog('log_vessel_vault', true);
      } else {
        this.audio.play('ui', 0.5);
        this.hud.showComms('SEALED MEMORY VAULT // LOCKED', 'Stabilize the Warp Reactor [E] in Engineering (or recover 2 Memories) to unseal.', 5.0, true);
      }
    } else if (id === 'suit') {
      this.audio.play('ui', 0.65);
      this.hud.setSuitOpen(true);
    } else if (id === 'airlock') {
      if (this.shipLanded) {
        this.completePlanetTouchdown(this.activePlanetId);
      } else {
        this.audio.play('ui', 0.5);
        this.hud.showComms('AIRLOCK LOCKED', 'You are in orbit. Take the Helm [E] and land at a destination first.', 4.0);
      }
    } else if (id.startsWith('land_')) {
      const pid = id.replace('land_', '') as PlanetId;
      this.beginLandingSequence(pid);
    } else if (id === 'dock_station') {
      this.beginLandingSequence('station');
    } else if (id === 'board_ship') {
      this.stats.o2 = this.stats.maxO2;
      this.enterBridgeInterior();
    } else if (id === 'planet_terminal') {
      const logId = PLANET_LOG_MAP[this.activePlanetId];
      this.stats.ore += 2;
      this.discoverAudioLog(logId, true);
    } else if (id === 'planet_puzzle') {
      this.audio.play('ui', 0.65);
      if (this.activePlanetId === 'earth') this.hud.openPuzzle('earth_relay');
      else if (this.activePlanetId === 'station') this.hud.openPuzzle('station_lab');
      else if (this.activePlanetId === 'memory') this.hud.openPuzzle('memory_resonance');
      else if (this.activePlanetId === 'archive') this.hud.openArchiveChoice(this.missions);
    } else if (id.startsWith('crystal_')) {
      const idx = Number(id.replace('crystal_', ''));
      const node = this.planetWorld.crystals[idx];
      if (node && !node.collected) {
        node.collected = true;
        node.mesh.visible = false;
        this.stats.crystals += 1;
        this.missions.crystalsHarvested += 1;
        this.stats.score += 180;
        this.audio.play('pickup', 0.85);
        this.vfx.spawnExplosion(node.position, 2.2, 0x38f2ff);
        void saveState('cosmos_save_v1', this.buildSavePayload());
      }
    }
  }

  private applyLookDelta(dx: number, dy: number): void {
    const sens = 0.0024;
    if (this.mode === 'ship_interior' || this.mode === 'planet_surface') {
      this.playerYaw -= dx * sens;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * sens, -1.25, 1.25);
    } else if (this.mode === 'space_flight') {
      this.shipYawVel -= dx * 0.0032;
      this.shipPitchVel -= dy * 0.0032;
    }
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
      this.composer.setSize(w, h);
      this.bloomPass.setSize(Math.max(1, w / 2), Math.max(1, h / 2));
    });

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.paused = true;
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.paused = true;
        this.audio.suspend();
      } else {
        this.paused = false;
        this.timer.reset();
        this.audio.resume();
      }
    });

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if ((this.mode === 'cinematic' || this.mode === 'landing_sequence') && (e.code === 'Space' || e.code === 'Escape' || e.code === 'Enter')) {
        this.skipActiveCinematic();
        return;
      }
      if (this.mode === 'title' || this.mode === 'gameover' || this.mode === 'ending') return;

      if (e.code === 'Escape' && this.hud.anyModalOpen) {
        this.hud.closeAllModals();
        return;
      }
      if (e.code === 'KeyE') this.triggerInteract();
      if (e.code === 'KeyV') this.togglePerspective();
      if (e.code === 'KeyM') {
        this.audio.play('ui', 0.55);
        this.hud.toggleMap();
      }
      if (e.code === 'KeyU') {
        this.audio.play('ui', 0.55);
        this.hud.toggleUpgrades();
      }
      if (e.code === 'KeyK') {
        this.audio.playRadioStatic(0.25);
        this.hud.toggleCameras();
      }
      if (e.code === 'KeyL') {
        this.audio.play('ui', 0.55);
        this.hud.toggleLogs();
      }
      if (e.code === 'KeyC') {
        this.audio.play('ui', 0.55);
        this.hud.toggleSuit();
      }
      if (e.code === 'KeyG') {
        this.audio.play('ui', 0.55);
        this.hud.toggleGraphics();
      }
      if (e.code === 'KeyF' && this.mode === 'space_flight') {
        this.triggerScannerPulse();
      }
      if (e.code === 'KeyB' && this.mode === 'space_flight') {
        this.enterBridgeInterior();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.mode === 'title' || this.mode === 'gameover' || this.mode === 'ending' || this.hud.anyModalOpen) return;
      if (this.mode === 'cinematic' || this.mode === 'landing_sequence') {
        this.skipActiveCinematic();
        return;
      }
      if (e.button === 0) {
        if (this.mode === 'space_flight') this.triggerScannerPulse();
        this.draggingLook = true;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        if (!this.pointerLocked && this.canvas.requestPointerLock) {
          try {
            const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch {
            // Pointer lock may be blocked in sandboxed frames
          }
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.draggingLook = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.hud.anyModalOpen) return;
      if (this.pointerLocked) {
        this.applyLookDelta(e.movementX, e.movementY);
      } else if (this.draggingLook) {
        const dx = e.clientX - this.lastDragX;
        const dy = e.clientY - this.lastDragY;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        this.applyLookDelta(dx * 1.4, dy * 1.4);
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private pollGamepad(dt: number): void {
    const pads = navigator.getGamepads?.();
    if (!pads) return;
    const gp = pads[0];
    if (!gp) return;
    const dead = (v: number) => (Math.abs(v) > 0.18 ? v : 0);
    const rx = dead(gp.axes[2] ?? 0);
    const ry = dead(gp.axes[3] ?? 0);
    if (rx || ry) this.applyLookDelta(rx * dt * 650, ry * dt * 650);
    if (gp.buttons[0]?.pressed && this.mode === 'space_flight') this.triggerScannerPulse();
  }

  private updateSurvivalVitals(dt: number): void {
    this.stats.food = Math.max(0, this.stats.food - dt * 0.1);
    this.stats.water = Math.max(0, this.stats.water - dt * 0.13);
    if (this.stats.food <= 5 || this.stats.water <= 5) {
      this.stats.hp = Math.max(10, this.stats.hp - dt * 0.8);
    }

    const energyRegen = this.stats.systems.power ? 4.2 : 1.1;
    this.stats.energy = Math.min(this.stats.maxEnergy, this.stats.energy + energyRegen * dt);

    if (this.stats.hp < this.stats.maxHp * 0.4) {
      this.stats.injured = true;
    }

    const dmgBucket = Math.floor((1 - this.stats.suitDurability / this.stats.maxSuitDurability) * 5);
    if (dmgBucket !== this.lastSuitDamageBucket && this.playerAvatar) {
      this.lastSuitDamageBucket = dmgBucket;
      applySuitCustomization(this.playerAvatar, this.suitConfig, dmgBucket / 5);
    }
  }

  private stepSimulation(dt: number): void {
    this.elapsed += dt;
    this.scanCooldown = Math.max(0, this.scanCooldown - dt);
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 1.8);

    this.pollGamepad(dt);
    this.spaceWorld.updateAmbient(dt, this.camera.position);

    if (this.mode === 'title' || this.mode === 'ending') {
      const a = this.elapsed * 0.16;
      this.spaceWorld.playerShip.position.set(Math.sin(a) * 18, 6 + Math.sin(a * 1.7) * 2.5, 42);
      this.spaceWorld.playerShip.rotation.set(0.05, Math.sin(a) * 0.25, -Math.cos(a) * 0.12);
      this.spaceWorld.setThrusterIntensity(0.55, false);
      this.camera.position.set(17 + Math.sin(a * 0.6) * 6, 13, 66);
      this.camera.lookAt(0, -4, -140);
      return;
    }

    if (this.mode === 'cinematic') {
      this.cinematicTime += dt;
      const res = this.bigBang.update(this.cinematicTime, this.camera, this.spaceWorld.playerShip);
      this.hud.setCinematicCaption(res.caption, res.stageLabel);
      this.hud.setBigBangEffects(
        res.flashAlpha,
        res.showTitleCard ? res.titleAlpha : 0,
        res.blackoutAlpha,
        res.cryoOverlayText,
        res.stageLabel,
      );

      if (res.triggerHeartbeat) this.audio.playHeartbeat(0.24);
      if (res.triggerVoice) this.audio.play(res.triggerVoice, 0.95);
      if (res.triggerAlarm) this.audio.playEmergencyAlarm();

      if (res.revealSpaceWorld) {
        this.spaceWorld.group.visible = true;
        this.spaceWorld.playerShip.visible = true;
        this.spaceWorld.setThrusterIntensity(0.85, true);
        this.scene.background = this.assets.skyboxTex;
      } else {
        this.spaceWorld.group.visible = false;
        this.scene.background = new THREE.Color(0x000000);
      }

      if (res.done) {
        this.bigBang.group.visible = false;
        this.hud.setBigBangEffects(0, 0, 0, null);
        this.enterBridgeInterior();
      }
      return;
    }

    if (this.mode === 'landing_sequence') {
      this.updateLandingSequence(dt);
      return;
    }

    this.updateSurvivalVitals(dt);
    this.horror.update(
      dt,
      this.elapsed,
      this.mode,
      this.activePlanetId,
      this.playerPos,
      this.stats.systems.power,
      {
        onRadioTransmission: (idx) => {
          // Select mysterious voice lines that respect gradual story revelation
          const eligible = MYSTERIOUS_VOICE_TRANSMISSIONS.filter(
            (tx) => (tx.minLogs ?? 0) <= this.missions.logsDiscovered.length,
          );
          const tx = eligible[idx % eligible.length] ?? MYSTERIOUS_VOICE_TRANSMISSIONS[0];
          if (tx.audioKey) this.audio.play(tx.audioKey, 0.78);
          else this.audio.playRadioStatic(0.5);
          this.hud.showComms(tx.speaker, tx.text, 7.2, true);
        },
        onPowerOutage: (active) => {
          if (active) {
            this.audio.playEmergencyAlarm();
            this.hud.showComms('POWER FLUCTUATION', 'Reactor bus voltage dropped. Stabilize the Warp Reactor [E] in Engineering.', 4.5, true);
          }
        },
        onMetallicSound: () => {
          this.audio.playMetallicClang();
        },
        onEntityManifest: (loc) => {
          this.missions.entityEncounters += 1;
          this.audio.playRadioStatic(0.45);
          this.hud.showComms('MEMORY ECHO DETECTED', `Impossible silhouette observed near ${loc}...`, 5.0, true);
        },
        onSuddenSilence: (dur) => {
          this.audio.triggerSuddenSilence(dur);
        },
      },
    );

    const stress = Math.max(
      this.horror.horrorGlitchIntensity,
      1 - this.stats.o2 / this.stats.maxO2,
      this.stats.injured ? 0.6 : 0,
    );
    this.audio.updateAdaptive(dt, this.mode === 'planet_surface', stress);
    this.hud.setVisorEffects(this.stats.injured || this.stats.o2 < 25, this.horror.horrorGlitchIntensity);

    if (this.mode === 'ship_interior') {
      const outage = this.horror.powerOutageTimer > 0;
      const flicker = this.horror.lightFlickerFactor;
      if (this.stats.systems.power && !outage) {
        this.bridgeLight1.color.setHex(0x55d4ff);
        this.bridgeLight2.color.setHex(0xffb454);
        this.bridgeLight1.intensity = 16 * flicker;
        this.bridgeLight2.intensity = 14 * flicker;
      } else {
        this.bridgeLight1.color.setHex(outage ? 0xff1e2d : 0xff4c58);
        this.bridgeLight2.color.setHex(0xff8438);
        this.bridgeLight1.intensity = (outage ? 5.5 : 10.5) * flicker;
        this.bridgeLight2.intensity = (outage ? 4.5 : 9.0) * flicker;
      }
      this.interiorWorld.syncSystemsState(this.stats.systems, flicker, outage, this.elapsed);
      this.interiorWorld.update(dt, this.elapsed);
      this.updateOnFoot(dt, true);

      const regenMult = this.stats.systems.lifeSupport ? 2.0 : 1.0;
      this.stats.o2 = Math.min(this.stats.maxO2, this.stats.o2 + dt * 18 * regenMult);
      this.stats.hp = Math.min(this.stats.maxHp, this.stats.hp + dt * 3 * regenMult);
      this.hud.update(dt, this.stats, this.missions, this.playerVel.length(), this.spaceWorld, this.horror.camAnomalyActive);
      return;
    }

    if (this.mode === 'planet_surface') {
      this.planetWorld.update(dt, this.elapsed);
      this.updateOnFoot(dt, false);
      const pDef = this.planetWorld.activePlanet;
      if (pDef.suitHazardRate > 0) {
        this.stats.suitDurability = Math.max(0, this.stats.suitDurability - pDef.suitHazardRate * dt);
        if (this.stats.suitDurability <= 0) {
          this.stats.hp = Math.max(0, this.stats.hp - 5 * dt);
        }
      }
      if (pDef.breathable) {
        this.stats.o2 = Math.min(this.stats.maxO2, this.stats.o2 + dt * 22);
      } else {
        const leakMult = this.stats.suitDurability < 25 ? 1.5 : 1.0;
        this.stats.o2 = Math.max(0, this.stats.o2 - pDef.o2DrainRate * leakMult * dt);
        if (this.stats.o2 <= 0) {
          this.stats.hp = Math.max(0, this.stats.hp - 12 * dt);
          if (this.stats.hp <= 0) {
            this.hud.showGameOver(false, this.stats.score, `Oxygen depleted on ${pDef.name}.`);
            this.mode = 'gameover';
            return;
          }
        }
      }
      this.hud.update(dt, this.stats, this.missions, this.playerVel.length(), this.spaceWorld, this.horror.camAnomalyActive);
      return;
    }

    if (this.mode === 'space_flight') {
      this.updateSpaceFlight(dt);
      this.hud.update(dt, this.stats, this.missions, this.shipVel.length(), this.spaceWorld, this.horror.camAnomalyActive);
    }
  }

  private updateLandingSequence(dt: number): void {
    this.landingTime += dt;
    const dur = 3.8;
    const t = Math.min(1, this.landingTime / dur);
    const pInst = this.spaceWorld.getPlanetById(this.landingTargetId);
    const pDef = pInst.def;
    const ship = this.spaceWorld.playerShip;

    const approachDir = new THREE.Vector3(0.32, 0.22, 0.92).normalize();
    const startDist = pDef.radius + 92;
    const endDist = pDef.radius + 8;
    const curDist = THREE.MathUtils.lerp(startDist, endDist, t * t);
    ship.position.copy(pDef.position).addScaledVector(approachDir, curDist);
    ship.lookAt(pDef.position);

    const reentryHeat = Math.sin(t * Math.PI);
    this.spaceWorld.setReentryEffect(reentryHeat * 1.0, pDef.reentryColor);
    this.spaceWorld.setThrusterIntensity(0.4 + reentryHeat * 0.6, true);
    this.audio.setReentryRoar(reentryHeat);

    const back = approachDir.clone();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(ship.quaternion);
    if (reentryHeat > 0.2) {
      for (let i = 0; i < 2; i++) {
        const sPos = ship.position
          .clone()
          .addScaledVector(right, (Math.random() - 0.5) * 11)
          .addScaledVector(back, -2 + Math.random() * 4);
        this.vfx.spawnTrailParticle(sPos, back.clone().multiplyScalar(55), new THREE.Color(pDef.reentryColor).getHex());
      }
    }
    this.vfx.update(dt);

    const rumble = reentryHeat * 0.3;
    const camPos = ship.position
      .clone()
      .addScaledVector(approachDir, 22)
      .add(new THREE.Vector3(Math.sin(t * 24) * rumble + 4.5, 6.2 + Math.cos(t * 29) * rumble, 0));
    this.camera.position.copy(camPos);
    this.camera.lookAt(pDef.position);

    if (t < 0.4) {
      this.hud.setCinematicCaption(`DESCENDING TOWARD ${pDef.name}`, 'CINEMATIC TRANSITION');
    } else if (t < 0.8) {
      this.hud.setCinematicCaption(`ENTERING ${pDef.name} ATMOSPHERE`, 'CINEMATIC TRANSITION');
    } else {
      this.hud.setCinematicCaption(`TOUCHDOWN CONFIRMED // PREPARING EVA`, 'CINEMATIC TRANSITION');
    }

    if (this.landingTime >= dur) {
      this.completePlanetTouchdown(this.landingTargetId);
    }
  }

  private updateOnFoot(dt: number, inShip: boolean): void {
    if (this.hud.anyModalOpen) return;

    const sprint = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && !this.stats.injured;
    const injuryMult = this.stats.injured ? 0.78 : 1.0;
    const moveSpeed = (sprint ? 8.4 : 5.2) * injuryMult;

    if (this.keys.has('ArrowLeft')) this.playerYaw += dt * 2.1;
    if (this.keys.has('ArrowRight')) this.playerYaw -= dt * 2.1;

    const forward = new THREE.Vector3(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw));
    const right = new THREE.Vector3(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));
    const wish = new THREE.Vector3();
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) wish.add(forward);
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) wish.sub(forward);
    if (this.keys.has('KeyD')) wish.add(right);
    if (this.keys.has('KeyA')) wish.sub(right);

    const moving = wish.lengthSq() > 0.001;
    if (moving) {
      wish.normalize().multiplyScalar(moveSpeed);
      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, wish.x, Math.min(1, dt * 12));
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, wish.z, Math.min(1, dt * 12));
      this.walkCycle += dt * (sprint ? 12.5 : 8.2);
      this.stepTimer -= dt;
      if (this.playerGrounded && this.stepTimer <= 0) {
        this.stepTimer = sprint ? 0.29 : 0.44;
        this.audio.play('footstep', inShip ? 0.42 : 0.34, 0.14);
      }
    } else {
      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, 0, Math.min(1, dt * 10));
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, 0, Math.min(1, dt * 10));
    }

    const gravity = inShip ? 16.0 : this.planetWorld.activePlanet.gravity;
    if (this.keys.has('Space') && this.playerGrounded) {
      this.playerVel.y = inShip ? 5.6 : 7.8;
      this.playerGrounded = false;
    }

    this.playerVel.y -= gravity * dt;
    this.playerPos.addScaledVector(this.playerVel, dt);

    if (inShip) {
      const b = this.interiorWorld.bounds;
      this.playerPos.x = THREE.MathUtils.clamp(this.playerPos.x, b.minX, b.maxX);
      this.playerPos.z = THREE.MathUtils.clamp(this.playerPos.z, b.minZ, b.maxZ);
      for (const bz of [2.8, 11.0]) {
        if (Math.abs(this.playerPos.z - bz) < 0.52 && Math.abs(this.playerPos.x) > 1.85) {
          this.playerPos.z = bz + Math.sign(this.playerPos.z - bz || 1) * 0.52;
        }
      }
      if (this.playerPos.y <= 0) {
        this.playerPos.y = 0;
        this.playerVel.y = 0;
        this.playerGrounded = true;
      }
    } else {
      const dist = Math.hypot(this.playerPos.x, this.playerPos.z);
      if (dist > this.planetWorld.worldRadius) {
        const s = this.planetWorld.worldRadius / dist;
        this.playerPos.x *= s;
        this.playerPos.z *= s;
      }
      const groundY = this.planetWorld.getTerrainHeight(this.playerPos.x, this.playerPos.z);
      if (this.playerPos.y <= groundY) {
        this.playerPos.y = groundY;
        this.playerVel.y = 0;
        this.playerGrounded = true;
      }
    }

    this.animateAstronaut(moving, sprint);

    const eyeY = this.playerPos.y + 1.66;
    if (this.perspective === 'first') {
      const bob = this.playerGrounded && moving ? Math.sin(this.walkCycle * 2) * 0.035 : 0;
      this.camera.position.set(this.playerPos.x, eyeY + bob, this.playerPos.z);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.playerPitch, this.playerYaw, 0, 'YXZ'));
      this.camera.quaternion.copy(q);
    } else {
      const distBack = inShip ? 2.8 : 4.2;
      const offset = new THREE.Vector3(0.48, 0.52, distBack).applyEuler(
        new THREE.Euler(this.playerPitch * 0.55, this.playerYaw, 0, 'YXZ'),
      );
      const camPos = new THREE.Vector3(this.playerPos.x, eyeY, this.playerPos.z).add(offset);
      if (inShip) {
        camPos.x = THREE.MathUtils.clamp(camPos.x, -5.4, 5.4);
        camPos.z = THREE.MathUtils.clamp(camPos.z, -6.5, 15.8);
        camPos.y = THREE.MathUtils.clamp(camPos.y, 0.6, 3.85);
      } else {
        const g = this.planetWorld.getTerrainHeight(camPos.x, camPos.z);
        camPos.y = Math.max(g + 0.6, camPos.y);
      }
      this.camera.position.copy(camPos);
      const lookTarget = new THREE.Vector3(this.playerPos.x, eyeY - 0.1, this.playerPos.z).addScaledVector(forward, 5);
      this.camera.lookAt(lookTarget);
    }

    // Contextual interactables
    this.activeInteractId = null;
    let promptLabel: string | null = null;
    if (inShip) {
      let bestDist = Infinity;
      for (const it of this.interiorWorld.interactables) {
        const d = this.playerPos.distanceTo(it.position);
        if (d < it.radius && d < bestDist) {
          bestDist = d;
          this.activeInteractId = it.id;
          if (it.id === 'airlock' && this.shipLanded) {
            promptLabel = `[E] EXIT TO ${getPlanetDef(this.activePlanetId).name}`;
          } else if (it.id === 'vault' && this.stats.systems.vaultUnlocked) {
            promptLabel = '[E] OPEN SEALED MEMORY VAULT';
          } else {
            promptLabel = it.label;
          }
        }
      }
    } else {
      if (this.playerPos.distanceTo(this.planetWorld.shipPos) < 10.5) {
        this.activeInteractId = 'board_ship';
        promptLabel = '[E] BOARD RESEARCH VESSEL';
      } else if (this.planetWorld.activePlanet.isStoryLocation && this.playerPos.distanceTo(this.planetWorld.puzzleNodePos) < 6.0) {
        this.activeInteractId = 'planet_puzzle';
        if (this.activePlanetId === 'archive') {
          promptLabel = '[E] INTERFACE WITH THE ARCHIVE CORE (FINAL CHOICE)';
        } else if (this.activePlanetId === 'earth') {
          promptLabel = '[E] ALIGN EARTH RESEARCH RELAY (PUZZLE)';
        } else if (this.activePlanetId === 'station') {
          promptLabel = '[E] UNSEAL LAB 04 QUANTUM LOCK (PUZZLE)';
        } else {
          promptLabel = '[E] SYNCHRONIZE IDENTITY ECHO (PUZZLE)';
        }
      } else if (this.playerPos.distanceTo(this.planetWorld.storyTerminalPos) < 5.0) {
        this.activeInteractId = 'planet_terminal';
        promptLabel = '[E] RECOVER MEMORY RECORDING & PHOTOGRAPH';
      } else {
        let bestDist = 4.8;
        for (let i = 0; i < this.planetWorld.crystals.length; i++) {
          const c = this.planetWorld.crystals[i];
          if (c.collected || !c.mesh.visible) continue;
          const d = this.playerPos.distanceTo(c.position);
          if (d < bestDist) {
            bestDist = d;
            this.activeInteractId = `crystal_${i}`;
            promptLabel = '[E] COLLECT MEMORY SHARD';
          }
        }
      }
    }
    this.hud.setInteractPrompt(promptLabel);
  }

  private animateAstronaut(moving: boolean, sprint: boolean): void {
    this.playerAvatar.position.copy(this.playerPos);
    this.playerAvatar.rotation.y = this.playerYaw;

    const legL = this.playerAvatar.getObjectByName('LegL');
    const legR = this.playerAvatar.getObjectByName('LegR');
    const shinL = this.playerAvatar.getObjectByName('ShinL');
    const shinR = this.playerAvatar.getObjectByName('ShinR');
    const armL = this.playerAvatar.getObjectByName('ArmL');
    const armR = this.playerAvatar.getObjectByName('ArmR');
    const foreL = this.playerAvatar.getObjectByName('ForearmL');
    const foreR = this.playerAvatar.getObjectByName('ForearmR');
    const head = this.playerAvatar.getObjectByName('HeadPivot');

    if (!this.playerGrounded) {
      const floatS = Math.sin(this.elapsed * 3.5);
      this.playerAvatar.rotation.x = 0.08 + floatS * 0.05;
      if (legL) legL.rotation.x = -0.35 + floatS * 0.12;
      if (legR) legR.rotation.x = -0.22 - floatS * 0.12;
      if (shinL) shinL.rotation.x = 0.45;
      if (shinR) shinR.rotation.x = 0.35;
      if (armL) armL.rotation.x = -0.55 - floatS * 0.14;
      if (armR) armR.rotation.x = -0.45 + floatS * 0.14;
      if (foreL) foreL.rotation.x = -0.42;
      if (foreR) foreR.rotation.x = -0.38;
    } else if (moving) {
      const amp = sprint ? 0.72 : 0.48;
      const swing = Math.sin(this.walkCycle) * amp;
      const kneeL = Math.max(0, Math.cos(this.walkCycle)) * (sprint ? 0.85 : 0.52);
      const kneeR = Math.max(0, -Math.cos(this.walkCycle)) * (sprint ? 0.85 : 0.52);
      this.playerAvatar.rotation.x = sprint ? 0.12 : 0.04;
      if (legL) legL.rotation.x = swing;
      if (legR) legR.rotation.x = -swing;
      if (shinL) shinL.rotation.x = kneeL;
      if (shinR) shinR.rotation.x = kneeR;
      if (armL) armL.rotation.x = -swing * 0.78;
      if (armR) armR.rotation.x = swing * 0.78;
      if (foreL) foreL.rotation.x = sprint ? -0.75 : -0.32;
      if (foreR) foreR.rotation.x = sprint ? -0.75 : -0.32;
    } else {
      const breath = Math.sin(this.elapsed * 2.1);
      this.playerAvatar.rotation.x = 0;
      if (legL) legL.rotation.x = 0;
      if (legR) legR.rotation.x = 0;
      if (shinL) shinL.rotation.x = 0;
      if (shinR) shinR.rotation.x = 0;
      if (armL) armL.rotation.x = breath * 0.03;
      if (armR) armR.rotation.x = -breath * 0.03;
      if (foreL) foreL.rotation.x = -0.14;
      if (foreR) foreR.rotation.x = -0.14;
    }

    if (head) {
      head.rotation.x = THREE.MathUtils.clamp(-this.playerPitch * 0.45, -0.4, 0.4);
    }
  }

  private updateSpaceFlight(dt: number): void {
    const ship = this.spaceWorld.playerShip;
    let throttle01 = 0;
    let boosting = false;

    if (!this.hud.anyModalOpen) {
      if (this.keys.has('ArrowLeft')) this.shipYawVel += dt * 2.8;
      if (this.keys.has('ArrowRight')) this.shipYawVel -= dt * 2.8;
      if (this.keys.has('ArrowUp')) this.shipPitchVel += dt * 2.4;
      if (this.keys.has('ArrowDown')) this.shipPitchVel -= dt * 2.4;

      const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.shipYawVel * dt);
      const qPitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.shipPitchVel * dt);
      ship.quaternion.multiply(qYaw).multiply(qPitch).normalize();
      this.shipYawVel *= Math.exp(-dt * 6.0);
      this.shipPitchVel *= Math.exp(-dt * 6.0);

      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.quaternion);
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(ship.quaternion);
      boosting = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && this.stats.fuel > 1 && this.stats.energy > 3;
      const engineHealthMult = this.stats.systems.engines ? 1.0 : 0.85;
      const boostMult = boosting ? 2.0 + this.stats.upgrades.thrusters * 0.2 : 1.0;
      const accel = 62 * boostMult * engineHealthMult;

      if (this.keys.has('KeyW')) {
        this.shipVel.addScaledVector(forward, accel * dt);
        throttle01 = 1;
      }
      if (this.keys.has('KeyS')) {
        this.shipVel.addScaledVector(forward, -accel * 0.65 * dt);
        throttle01 = 0.4;
      }
      if (this.keys.has('KeyA')) this.shipVel.addScaledVector(right, -36 * dt);
      if (this.keys.has('KeyD')) this.shipVel.addScaledVector(right, 36 * dt);
      if (this.keys.has('Space')) {
        this.shipVel.multiplyScalar(Math.exp(-dt * 4.5));
      } else {
        this.shipVel.multiplyScalar(Math.exp(-dt * 1.15));
      }

      const maxSpeed = (boosting ? 150 : 78) * (1 + this.stats.upgrades.thrusters * 0.14) * engineHealthMult;
      if (this.shipVel.length() > maxSpeed) this.shipVel.setLength(maxSpeed);

      const fuelEff = Math.max(0.4, 1 - this.stats.upgrades.thrusters * 0.18);
      if (boosting && throttle01 > 0) {
        this.stats.fuel = Math.max(0, this.stats.fuel - 4.6 * fuelEff * dt);
        this.stats.energy = Math.max(0, this.stats.energy - 5.2 * dt);
      } else if (throttle01 > 0) {
        this.stats.fuel = Math.max(0, this.stats.fuel - 0.42 * fuelEff * dt);
      }

      this.spaceWorld.setThrusterIntensity(throttle01, boosting);
      this.audio.setEngineThrust(Math.min(1, this.shipVel.length() / 65), boosting);
    }

    ship.position.addScaledVector(this.shipVel, dt);
    this.vfx.updateShipRibbons(ship.position, ship.quaternion, throttle01, boosting);
    this.vfx.update(dt);

    let nearestPlanetId: PlanetId | null = null;
    let nearestPlanetName = '';
    let nearestSurfaceDist = Infinity;

    for (const pl of this.spaceWorld.planets) {
      const toShip = ship.position.clone().sub(pl.def.position);
      const dist = toShip.length();
      const surfDist = dist - pl.def.radius;
      if (surfDist < 14) {
        toShip.normalize().multiplyScalar(pl.def.radius + 14);
        ship.position.copy(pl.def.position).add(toShip);
        this.shipVel.multiplyScalar(0.3);
      }
      if (surfDist < 105 && surfDist < nearestSurfaceDist) {
        nearestSurfaceDist = surfDist;
        nearestPlanetId = pl.def.id;
        nearestPlanetName = pl.def.name;
      }
    }

    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(ship.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(ship.quaternion);
    const shake = this.shakeAmp > 0.01
      ? new THREE.Vector3((Math.random() - 0.5) * this.shakeAmp, (Math.random() - 0.5) * this.shakeAmp, 0)
      : new THREE.Vector3();

    if (this.perspective === 'first') {
      const camPos = ship.position.clone().addScaledVector(up, 3.35).addScaledVector(forward, 1.8).add(shake);
      this.camera.position.copy(camPos);
      this.camera.quaternion.copy(ship.quaternion);
    } else {
      const camPos = ship.position.clone().addScaledVector(forward, -23).addScaledVector(up, 7.0).add(shake);
      this.camera.position.lerp(camPos, Math.min(1, dt * 8));
      const lookAt = ship.position.clone().addScaledVector(forward, 42);
      this.camera.up.copy(up);
      this.camera.lookAt(lookAt);
    }

    this.activeInteractId = null;
    if (nearestPlanetId) {
      this.activeInteractId = `land_${nearestPlanetId}`;
      this.hud.setInteractPrompt(`[E] DESCEND & EXPLORE ${nearestPlanetName}`);
    } else if (ship.position.distanceTo(this.spaceWorld.stationPos) < 64) {
      this.activeInteractId = 'dock_station';
      this.hud.setInteractPrompt('[E] DOCK AT THE FORGOTTEN STATION (AETHER-IX)');
    } else {
      this.hud.setInteractPrompt(null);
    }
  }

  private loop(time: number): void {
    requestAnimationFrame((t) => this.loop(t));
    if (this.paused) return;
    this.timer.update(time);
    const dt = Math.min(this.timer.getDelta(), 0.05);
    this.stepSimulation(dt);
    this.composer.render();
  }

  private registerGameHandle(): void {
    const getScreen = (): 'title' | 'playing' | 'gameover' => {
      if (this.mode === 'title') return 'title';
      if (this.mode === 'gameover' || this.mode === 'ending') return 'gameover';
      return 'playing';
    };

    const gameRef = this;
    window.game = {
      state: {
        get screen() { return getScreen(); },
        get mode() { return gameRef.mode; },
        get perspective() { return gameRef.perspective; },
        get activePlanet() { return gameRef.activePlanetId; },
        get score() { return gameRef.stats.score; },
        get lives() { return gameRef.stats.hp > 0 ? 1 : 0; },
        get hp() { return Math.round(gameRef.stats.hp); },
        get o2() { return Math.round(gameRef.stats.o2); },
        get fuel() { return Math.round(gameRef.stats.fuel); },
        get suitDurability() { return Math.round(gameRef.stats.suitDurability); },
        get energy() { return Math.round(gameRef.stats.energy); },
        get food() { return Math.round(gameRef.stats.food); },
        get water() { return Math.round(gameRef.stats.water); },
        get injured() { return gameRef.stats.injured; },
        get ore() { return gameRef.stats.ore; },
        get crystals() { return gameRef.stats.crystals; },
        get missions() {
          return {
            ...gameRef.missions,
            planetsVisited: [...gameRef.missions.planetsVisited],
            logsDiscovered: [...gameRef.missions.logsDiscovered],
            puzzlesSolved: [...gameRef.missions.puzzlesSolved],
          };
        },
        get systems() { return { ...gameRef.stats.systems }; },
        get inventory() { return { ...gameRef.stats.inventory }; },
        get graphicsPreset() { return gameRef.graphicsSettings.preset; },
        get suitDesign() { return gameRef.suitConfig.design; },
        get player() {
          return {
            x: Math.round(gameRef.playerPos.x * 100) / 100,
            y: Math.round(gameRef.playerPos.y * 100) / 100,
            z: Math.round(gameRef.playerPos.z * 100) / 100,
          };
        },
        get ship() {
          const p = gameRef.spaceWorld?.playerShip.position ?? new THREE.Vector3();
          return {
            x: Math.round(p.x * 100) / 100,
            y: Math.round(p.y * 100) / 100,
            z: Math.round(p.z * 100) / 100,
            speed: Math.round(gameRef.shipVel.length() * 10) / 10,
          };
        },
      },
      sim: (seconds: number) => {
        const steps = Math.max(1, Math.round(seconds * 60));
        for (let i = 0; i < steps; i++) {
          this.stepSimulation(1 / 60);
        }
      },
      pause: () => { this.paused = true; },
      resume: () => { this.paused = false; this.timer.reset(); },
      skipCinematic: () => this.skipActiveCinematic(),
      enterSpaceFlight: () => this.enterSpaceFlight(),
      landOnPlanet: (planetId?: PlanetId) => this.completePlanetTouchdown(planetId ?? this.activePlanetId),
      warpToPlanet: (planetId: PlanetId) => this.warpToPlanet(planetId),
      returnToBridge: () => this.enterBridgeInterior(),
      setGraphicsPreset: (preset: GraphicsPreset) => this.applyGraphicsPreset(preset),
      setSuitDesign: (design: SuitDesignId) => this.applySuitConfig({ ...this.suitConfig, design }),
      openSecurityCams: () => this.hud.setCamerasOpen(true),
      openLogsArchive: () => this.hud.setLogsOpen(true),
      repairShipSystem: (key: ShipSystemKey) => this.repairShipSystem(key),
      openPuzzle: (puzzleId: PuzzleId) => this.hud.openPuzzle(puzzleId),
      openArchiveChoice: () => this.hud.openArchiveChoice(this.missions),
      triggerEnding: (endingId: EndingId) => this.triggerEnding(endingId),
    };
  }
}

new ProjectCosmosGame();
