import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadState, saveState, setTouchControls } from '@pillowfort/web-kit/platform';
import { HEROES, SIDEARM_WEAPON } from './heroes';
import { ArenaWorld } from './arena';
import { ModelLibrary, type CharacterRig } from './heroMesh';
import { VfxSystem } from './vfx';
import { NexoraAudio } from './audio';
import { NexoraUI } from './ui';
import { createEnemyUnit, updateEnemyAI, type EnemyUnit } from './ai';
import { warmupShaders } from './shaderWarmup';
import {
  getFormatLabel,
  isTeamFormat,
  MultiplayerManager,
  type MatchEndPayload,
  type MatchStartPayload,
  type RemoteAbilityEvent,
  type RemoteShootEvent,
} from './multiplayer';
import {
  createRemotePlayerView,
  disposeRemotePlayerView,
  updateRemotePlayerView,
  type RemotePlayerState,
  type RemotePlayerView,
} from './remotePlayer';
import type {
  GameHandle,
  GameMode,
  GameSettings,
  HeroId,
  MpCategory,
  MpFormat,
  PersistentSave,
  ScreenState,
  TeamId,
  WeaponConfig,
} from './types';

const DEFAULT_SAVE: PersistentSave = {
  schemaVersion: 1,
  bestScore: 0,
  bestWave: 0,
  selectedHero: 'volt',
  selectedMode: 'deathmatch',
  settings: {
    sensitivity: 1.0,
    bgmVolume: 0.45,
    sfxVolume: 0.75,
    invertY: false,
  },
};

const DEATHMATCH_TARGET_KILLS = 15;
const DEATHMATCH_TIME_SEC = 180;
const BOSS_ROSTER: Array<{ hero: HeroId; title: string }> = [
  { hero: 'titan', title: 'OMEGA TITAN' },
  { hero: 'pyro', title: 'INFERNO OVERLORD' },
  { hero: 'frost', title: 'CRYOGENIC PRIME' },
  { hero: 'phantom', title: 'VOID REAPER' },
];

export class NexoraGame {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private timer = new THREE.Timer();

  private arena: ArenaWorld;
  private models = new ModelLibrary();
  private vfx: VfxSystem;
  private audio: NexoraAudio;
  private ui: NexoraUI;
  private multiplayer: MultiplayerManager;
  private isMultiplayerMatch = false;
  private isCoopMatch = false;
  private mpCategory: MpCategory = 'pvp';
  private mpFormat: MpFormat = '2v2';
  private localTeam: TeamId = 'blue';
  private mpTargetKills = DEATHMATCH_TARGET_KILLS;
  private blueScore = 0;
  private redScore = 0;
  private teamScore = 0;
  private countdownTimer = 0;
  private autoReturnTimer = 0;
  private downed = false;
  private bleedoutTimer = 0;
  private reviveProgress = 0;
  private revivingTargetId: string | null = null;
  private soloSelfRevives = 1;
  private remotePlayers = new Map<string, RemotePlayerView>();

  private save: PersistentSave = structuredClone(DEFAULT_SAVE);
  private screen: ScreenState = 'title';
  private heroId: HeroId = 'volt';
  private mode: GameMode = 'deathmatch';

  // Showcase hero rig on title/character select
  private showcaseRig: CharacterRig | null = null;
  private showcaseAngle = 0;

  // Player state
  private playerRig: CharacterRig | null = null;
  private playerPos = new THREE.Vector3(0, 0, 26);
  private playerVel = new THREE.Vector3();
  private yaw = 0;
  private pitch = -0.08;
  private hp = 150;
  private maxHp = 150;
  private shield = 0;
  private maxShield = 120;
  private grounded = true;
  private weaponSlot: 1 | 2 = 1;
  private primaryAmmo = 30;
  private sidearmAmmo = SIDEARM_WEAPON.magSize;
  private fireCooldown = 0;
  private reloadTimer = 0;
  private burstRemaining = 0;
  private burstTimer = 0;
  private ab1Cd = 0;
  private ab2Cd = 0;
  private ultCharge = 0;

  // Status timers
  private dashTimer = 0;
  private dashDir = new THREE.Vector3();
  private isFlameDashing = false;
  private flameTrailAccum = 0;
  private infernoTimer = 0;
  private blizzardTimer = 0;
  private invisTimer = 0;
  private rageTimer = 0;
  private overchargeTimer = 0;
  private slamPending = false;
  private camShake = 0;
  private adsBlend = 0;
  private isFiring = false;
  private isAds = false;
  private instantCooldowns = false;

  // Match stats
  private kills = 0;
  private deaths = 0;
  private score = 0;
  private matchTimer = DEATHMATCH_TIME_SEC;
  private wave = 1;
  private waveDelayTimer = 0;
  private enemies: EnemyUnit[] = [];
  private nextEnemyId = 1;

  // Input state
  private keys = new Set<string>();
  private pointerLocked = false;
  private draggingLook = false;
  private lastPointerX = 0;
  private lastPointerY = 0;

  // Fixed-step accumulator
  private simAccum = 0;
  private rafId = 0;
  private disposed = false;

  // Scratch vectors
  private tmpVec1 = new THREE.Vector3();
  private tmpVec2 = new THREE.Vector3();
  private tmpVec3 = new THREE.Vector3();
  private tmpMuzzle = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.15, 320);

    // Balanced 3-point world lighting (constant light count for zero mid-game shader recompiles)
    const hemi = new THREE.HemisphereLight(0x8ec5ff, 0x1e293b, 1.45);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xeef6ff, 2.3);
    keyLight.position.set(22, 38, 18);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 110;
    const d = 38;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0008;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.75);
    rimLight.position.set(-24, 16, -26);
    this.scene.add(rimLight);

    // Selective bloom post-processing pipeline
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(window.innerWidth * 0.5), Math.floor(window.innerHeight * 0.5)),
      0.28,
      0.42,
      0.88
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.arena = new ArenaWorld(this.scene);
    this.vfx = new VfxSystem(this.scene);
    this.audio = new NexoraAudio(this.save.settings.bgmVolume, this.save.settings.sfxVolume);

    this.multiplayer = new MultiplayerManager({
      onLobbyUpdate: (snap) => {
        this.ui.updateMultiplayerLobby(snap);
        this.syncWindowState();
      },
      onMatchStart: (payload) => this.startMultiplayerMatch(payload),
      onMatchEnd: (payload) => this.handleMultiplayerMatchEnd(payload),
      onRemotePlayersSync: (players) => this.syncRemotePlayers(players),
      onRemoteShoot: (ev) => this.handleRemoteShoot(ev),
      onRemoteAbility: (ev) => this.handleRemoteAbility(ev),
      onIncomingDamage: (ev) => {
        if (this.isMultiplayerMatch && !this.isCoopMatch && this.screen === 'playing') {
          this.damagePlayer(ev.amount);
        }
      },
      onKillFeed: (ev) => {
        this.ui.addKillFeed(`${ev.killerName} eliminated ${ev.victimName}`);
        if (this.isMultiplayerMatch && !this.isCoopMatch) {
          const killer = this.multiplayer.getPlayers().get(ev.killerId);
          if (killer?.team === 'blue') this.blueScore++;
          else if (killer?.team === 'red') this.redScore++;
          if (ev.killerId === this.multiplayer.getSessionId()) {
            this.kills++;
            this.score += 150;
            this.addUltCharge(18);
            this.audio.playSfx('kill_confirm', 0.85, 0.03);
          }
        }
      },
      onRemoteRevive: (ev) => {
        if (this.isCoopMatch && ev.targetId === this.multiplayer.getSessionId() && this.downed) {
          this.downed = false;
          this.bleedoutTimer = 0;
          this.hp = Math.round(this.maxHp * 0.65);
          this.audio.playSfx('revive_complete', 0.9);
          this.vfx.spawnRing(this.playerPos, 0x34d399, 0.5, 4.5, 0.45);
          this.ui.showBanner(`REVIVED BY ${ev.reviverName.toUpperCase()}!`, 2.2);
        }
      },
      onCoopSync: (ev) => {
        if (this.isCoopMatch && ev.teamScore > this.teamScore) {
          this.teamScore = ev.teamScore;
        }
      },
      onDisconnected: () => {
        if (this.isMultiplayerMatch) {
          this.isMultiplayerMatch = false;
          this.isCoopMatch = false;
          this.clearRemotePlayers();
          this.setScreen('multiplayer');
        }
      },
      onReconnecting: (attempt, maxAttempts) => {
        if (this.isMultiplayerMatch && this.screen === 'playing') {
          this.ui.showBanner(`CONNECTION LOST — RECONNECTING (${attempt}/${maxAttempts})...`, 3.5);
        }
      },
      onReconnected: () => {
        if (this.isMultiplayerMatch && this.screen === 'playing') {
          this.ui.showBanner(`RECONNECTED TO ROOM ${this.multiplayer.getRoomId() || ''}`, 2.5);
        }
      },
      onRoomError: (_code, message) => {
        if (this.isMultiplayerMatch && this.screen === 'playing') {
          this.ui.showBanner(message.toUpperCase(), 3.0);
        }
      },
    });

    this.ui = new NexoraUI({
      onOpenHeroes: () => {
        this.audio.unlockAndStartBgm();
        this.setScreen('heroes');
      },
      onOpenCollection: () => {
        this.audio.unlockAndStartBgm();
        this.setScreen('collection');
      },
      onOpenMultiplayer: () => {
        this.audio.unlockAndStartBgm();
        this.ui.updateMultiplayerLobby(this.multiplayer.getSnapshot());
        this.setScreen('multiplayer');
      },
      onConfirmHero: () => {
        this.audio.unlockAndStartBgm();
        this.setScreen('mode');
      },
      onBackFromHeroes: () => this.setScreen('title'),
      onBackFromModes: () => this.setScreen('heroes'),
      onBackFromMultiplayer: () => {
        void this.multiplayer.leaveRoom();
        this.isMultiplayerMatch = false;
        this.isCoopMatch = false;
        this.clearRemotePlayers();
        this.setScreen('title');
      },
      onMpSetMode: (category, format) => {
        this.multiplayer.setMode(category, format);
      },
      onMpSelectTeam: (team) => {
        this.multiplayer.selectTeam(team);
      },
      onMpQuickMatch: (callsign) => {
        this.audio.unlockAndStartBgm();
        this.saveCallsign(callsign);
        if (this.multiplayer.getCategory() === 'coop' && this.multiplayer.getFormat() === 'solo') {
          this.startCoopSoloMatch();
        } else {
          void this.multiplayer.quickMatch(callsign, this.heroId);
        }
      },
      onMpCreateRoom: (callsign) => {
        this.audio.unlockAndStartBgm();
        this.saveCallsign(callsign);
        void this.multiplayer.createRoom(callsign, this.heroId, true);
      },
      onMpJoinRoom: (roomId, callsign) => {
        this.audio.unlockAndStartBgm();
        this.saveCallsign(callsign);
        void this.multiplayer.joinRoomById(roomId, callsign, this.heroId);
      },
      onMpRetry: () => {
        this.audio.unlockAndStartBgm();
        void this.multiplayer.retryLastConnection();
      },
      onMpToggleReady: () => {
        this.multiplayer.toggleReady();
      },
      onMpStartMatch: () => {
        this.multiplayer.requestStartMatch();
      },
      onMpCallsignChange: (callsign) => {
        this.saveCallsign(callsign);
        this.multiplayer.setLocalProfile(callsign, this.heroId);
      },
      onDeployArena: () => {
        this.audio.unlockAndStartBgm();
        this.startMatch(this.mode, this.heroId);
      },
      onSelectHero: (h) => this.selectHero(h),
      onSelectMode: (m) => this.selectMode(m),
      onSettingsChange: (s) => this.applySettings(s),
      onResume: () => this.resume(),
      onRestart: () => {
        this.autoReturnTimer = 0;
        if (this.isMultiplayerMatch || this.multiplayer.isConnected()) {
          this.isMultiplayerMatch = false;
          this.isCoopMatch = false;
          this.clearRemotePlayers();
          this.clearEnemies();
          this.multiplayer.finishMatchToLobby();
          this.setScreen('multiplayer');
        } else if (this.isCoopMatch) {
          this.startCoopSoloMatch();
        } else {
          this.startMatch(this.mode, this.heroId);
        }
      },
      onReturnMenu: () => this.returnToMenu(),
      onTogglePause: () => (this.screen === 'paused' ? this.resume() : this.pause()),
      onToggleMute: () => this.audio.toggleMute(),
      onToggleInstantCooldowns: () => {
        this.instantCooldowns = !this.instantCooldowns;
        if (this.instantCooldowns) {
          this.ab1Cd = 0;
          this.ab2Cd = 0;
          this.ultCharge = 100;
        }
      },
      onResetTrainingBots: () => this.spawnTrainingBots(),
      onUiClick: () => {
        this.audio.unlockAndStartBgm();
        this.audio.playSfx('ui_click', 0.65, 0.04);
      },
    });

    this.bindInputEvents();
    this.registerWindowHandle();
  }

  public async boot(): Promise<void> {
    this.ui.setLoadingStatus('Loading Operative Profiles...');
    try {
      const loaded = await loadState<Partial<PersistentSave>>('nexora_save', DEFAULT_SAVE);
      if (loaded && typeof loaded === 'object') {
        this.save = {
          ...structuredClone(DEFAULT_SAVE),
          ...loaded,
          settings: { ...DEFAULT_SAVE.settings, ...(loaded.settings || {}) },
        };
        if (HEROES[this.save.selectedHero]) this.heroId = this.save.selectedHero;
        if (['deathmatch', 'survival', 'training'].includes(this.save.selectedMode)) {
          this.mode = this.save.selectedMode;
        }
      }
    } catch {
      // Fallback to defaults
    }

    this.ui.syncSettings(this.save.settings);
    this.ui.syncMenuRecords(this.save.bestScore, this.save.bestWave);
    this.ui.setCallsign(this.save.callsign || 'OPERATIVE');
    this.audio.setBgmVolume(this.save.settings.bgmVolume);
    this.audio.setSfxVolume(this.save.settings.sfxVolume);

    this.ui.setLoadingStatus('Loading 3D Models & Audio...');
    await Promise.all([this.models.preloadAll(), this.audio.init()]);

    this.ui.setLoadingStatus('Rendering Hero Previews...');
    const portraits = this.models.renderHeroPortraits(this.renderer);
    this.ui.setHeroPortraits(portraits);
    this.ui.syncSelection(this.heroId, this.mode);
    this.ui.updateMultiplayerLobby(this.multiplayer.getSnapshot());

    this.rebuildShowcaseHero();

    this.ui.setLoadingStatus('Compiling Arena Shaders...');
    await warmupShaders({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      composer: this.composer,
      textures: this.arena.textures,
    });

    this.setScreen('title');
    this.ui.setReady();
    this.startLoop();
  }

  private saveCallsign(callsign: string): void {
    const cleaned = callsign.trim().slice(0, 14) || 'OPERATIVE';
    this.save.callsign = cleaned;
    void saveState('nexora_save', this.save);
  }

  private isMenuScreen(screen: ScreenState): boolean {
    return (
      screen === 'title' ||
      screen === 'heroes' ||
      screen === 'collection' ||
      screen === 'mode' ||
      screen === 'multiplayer'
    );
  }

  private rebuildShowcaseHero(): void {
    if (this.showcaseRig) {
      this.scene.remove(this.showcaseRig.root);
    }
    const cfg = HEROES[this.heroId];
    this.showcaseRig = this.models.createRig(this.heroId, false, cfg.accentColor);
    this.showcaseRig.root.position.set(1.8, 0, 21);
    this.showcaseRig.root.visible = this.isMenuScreen(this.screen);
    this.scene.add(this.showcaseRig.root);
  }

  public selectHero(hero: HeroId): void {
    if (!HEROES[hero]) return;
    this.heroId = hero;
    this.save.selectedHero = hero;
    this.ui.syncSelection(this.heroId, this.mode);
    this.rebuildShowcaseHero();
    this.multiplayer.setLocalProfile(this.save.callsign || 'OPERATIVE', hero);
    void saveState('nexora_save', this.save);
  }

  public selectMode(mode: GameMode): void {
    this.mode = mode;
    this.save.selectedMode = mode;
    this.ui.syncSelection(this.heroId, this.mode);
    void saveState('nexora_save', this.save);
  }

  private applySettings(s: GameSettings): void {
    this.save.settings = { ...s };
    this.audio.setBgmVolume(s.bgmVolume);
    this.audio.setSfxVolume(s.sfxVolume);
    void saveState('nexora_save', this.save);
  }

  private setScreen(screen: ScreenState): void {
    this.screen = screen;
    this.ui.setScreen(screen);

    const isMenu = this.isMenuScreen(screen);
    if (this.showcaseRig) this.showcaseRig.root.visible = isMenu;
    if (this.playerRig) this.playerRig.root.visible = !isMenu;

    if (screen === 'playing') {
      setTouchControls({
        dpad: 'wasd',
        a: { label: 'FIRE', key: 'KeyJ' },
        b: { label: 'JUMP', key: 'Space' },
        x: { label: 'AB 1', key: 'KeyQ' },
        y: { label: 'AB 2', key: 'KeyE' },
        look: (dx: number, dy: number) => this.applyLookDelta(dx * 2.2, dy * 2.2),
      });
    } else {
      setTouchControls(null);
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock?.();
      }
      this.isFiring = false;
      this.isAds = false;
    }
    this.syncWindowState();
  }

  public startMatch(mode: GameMode = this.mode, hero: HeroId = this.heroId): void {
    this.isMultiplayerMatch = false;
    this.isCoopMatch = false;
    this.autoReturnTimer = 0;
    this.countdownTimer = 0;
    this.downed = false;
    this.bleedoutTimer = 0;
    this.reviveProgress = 0;
    this.revivingTargetId = null;
    this.clearRemotePlayers();
    this.mode = mode;
    this.heroId = hero;
    this.ui.syncSelection(hero, mode);
    this.clearEnemies();
    this.vfx.clearOrbs();
    this.vfx.clearFireZones();

    // Build player rig
    if (this.playerRig) {
      this.scene.remove(this.playerRig.root);
    }
    const cfg = HEROES[hero];
    this.playerRig = this.models.createRig(hero, false, cfg.accentColor);
    this.scene.add(this.playerRig.root);

    // Spawn player with clear sightline down center lane
    this.playerPos.copy(this.arena.playerSpawns[0]);
    this.playerVel.set(0, 0, 0);
    this.yaw = 0; // Facing -Z toward arena center
    this.pitch = -0.04;
    this.maxHp = cfg.maxHp;
    this.hp = cfg.maxHp;
    this.shield = 0;
    this.weaponSlot = 1;
    this.primaryAmmo = cfg.primaryWeapon.magSize;
    this.sidearmAmmo = SIDEARM_WEAPON.magSize;
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.burstRemaining = 0;
    this.ab1Cd = 0;
    this.ab2Cd = 0;
    this.ultCharge = mode === 'training' ? 100 : 15;
    this.dashTimer = 0;
    this.isFlameDashing = false;
    this.flameTrailAccum = 0;
    this.infernoTimer = 0;
    this.blizzardTimer = 0;
    this.invisTimer = 0;
    this.rageTimer = 0;
    this.overchargeTimer = 0;
    this.slamPending = false;
    this.camShake = 0;

    this.kills = 0;
    this.deaths = 0;
    this.score = 0;
    this.teamScore = 0;
    this.blueScore = 0;
    this.redScore = 0;
    this.matchTimer = DEATHMATCH_TIME_SEC;
    this.wave = 1;
    this.waveDelayTimer = 0;

    if (mode === 'deathmatch') {
      this.spawnDeathmatchEnemies();
      this.ui.showBanner('ARENA DEATHMATCH — FIRST TO 15 KILLS', 2.6);
    } else if (mode === 'survival') {
      this.spawnSurvivalWave(1, false);
      this.ui.showBanner('SURVIVAL — WAVE 1', 2.4);
    } else {
      this.spawnTrainingBots();
      this.ui.showBanner('TRAINING RANGE — PRACTICE AIM & ABILITIES', 2.6);
    }

    this.setScreen('playing');
    this.updateCamera(0.016);
  }

  private startCoopSoloMatch(): void {
    this.startMatch('survival', this.heroId);
    this.isCoopMatch = true;
    this.isMultiplayerMatch = false;
    this.mpCategory = 'coop';
    this.mpFormat = 'solo';
    this.localTeam = 'coop';
    this.soloSelfRevives = 1;
    this.countdownTimer = 2.6;
    this.ui.showBanner('SOLO CO-OP ASSAULT — SURVIVE WAVES & DEFEAT BOSSES', 2.8);
  }

  private startMultiplayerMatch(payload: MatchStartPayload): void {
    this.isMultiplayerMatch = true;
    this.mpCategory = payload.category ?? this.multiplayer.getCategory();
    this.mpFormat = payload.format ?? this.multiplayer.getFormat();
    this.isCoopMatch = this.mpCategory === 'coop';
    this.localTeam = this.multiplayer.getLocalTeam();
    this.mode = this.isCoopMatch ? 'survival' : 'deathmatch';
    this.mpTargetKills = payload.targetKills || DEATHMATCH_TARGET_KILLS;
    this.autoReturnTimer = 0;
    this.countdownTimer = 3.0;
    this.downed = false;
    this.bleedoutTimer = 0;
    this.reviveProgress = 0;
    this.revivingTargetId = null;
    this.soloSelfRevives = 1;
    this.ui.syncSelection(this.heroId, this.mode);
    this.clearEnemies();
    this.clearRemotePlayers();
    this.vfx.clearOrbs();
    this.vfx.clearFireZones();

    if (this.playerRig) {
      this.scene.remove(this.playerRig.root);
    }
    const cfg = HEROES[this.heroId];
    this.playerRig = this.models.createRig(this.heroId, false, cfg.accentColor);
    this.scene.add(this.playerRig.root);

    let spawnIdx = (payload.spawnIndex ?? this.multiplayer.getLocalSpawnIndex()) % this.arena.playerSpawns.length;
    if (!this.isCoopMatch && isTeamFormat(this.mpFormat)) {
      spawnIdx = this.localTeam === 'red' ? 1 : 0;
    }
    this.playerPos.copy(this.arena.playerSpawns[spawnIdx % this.arena.playerSpawns.length]);
    this.playerVel.set(0, 0, 0);
    // Face arena center from spawn
    this.yaw = Math.atan2(this.playerPos.x, this.playerPos.z);
    this.pitch = -0.04;

    this.maxHp = cfg.maxHp;
    this.hp = cfg.maxHp;
    this.shield = 0;
    this.weaponSlot = 1;
    this.primaryAmmo = cfg.primaryWeapon.magSize;
    this.sidearmAmmo = SIDEARM_WEAPON.magSize;
    this.fireCooldown = 0;
    this.reloadTimer = 0;
    this.burstRemaining = 0;
    this.ab1Cd = 0;
    this.ab2Cd = 0;
    this.ultCharge = 15;
    this.dashTimer = 0;
    this.isFlameDashing = false;
    this.flameTrailAccum = 0;
    this.infernoTimer = 0;
    this.blizzardTimer = 0;
    this.invisTimer = 0;
    this.rageTimer = 0;
    this.overchargeTimer = 0;
    this.slamPending = false;
    this.camShake = 0;

    this.kills = 0;
    this.deaths = 0;
    this.score = 0;
    this.teamScore = 0;
    this.blueScore = 0;
    this.redScore = 0;
    this.wave = 1;
    this.waveDelayTimer = 0;
    this.matchTimer = payload.timeRemaining || DEATHMATCH_TIME_SEC;

    this.syncRemotePlayers(this.multiplayer.getPlayers());
    if (this.isCoopMatch) {
      this.spawnSurvivalWave(1, true);
      this.ui.showBanner(`CO-OP ${getFormatLabel(this.mpFormat)} — WAVE 1`, 2.6);
    } else {
      this.ui.showBanner(`PVP ${getFormatLabel(this.mpFormat)} — ROOM ${this.multiplayer.getRoomId() || ''}`, 2.6);
    }
    this.setScreen('playing');
    this.updateCamera(0.016);
  }

  private handleMultiplayerMatchEnd(payload: MatchEndPayload): void {
    if (!this.isMultiplayerMatch) return;
    const victory =
      typeof payload.victory === 'boolean'
        ? payload.victory
        : payload.winnerTeam
          ? payload.winnerTeam === this.localTeam
          : payload.winnerId
            ? payload.winnerId === this.multiplayer.getSessionId()
            : this.kills >= this.mpTargetKills;
    this.endMatch(victory);
  }

  private clearRemotePlayers(): void {
    this.remotePlayers.forEach((rp) => disposeRemotePlayerView(this.scene, rp));
    this.remotePlayers.clear();
  }

  private syncRemotePlayers(players: Map<string, RemotePlayerState>): void {
    const myId = this.multiplayer.getSessionId();
    if (!this.isMultiplayerMatch) return;

    // Remove disconnected remote players
    for (const [sid, view] of Array.from(this.remotePlayers.entries())) {
      if (!players.has(sid) || sid === myId) {
        disposeRemotePlayerView(this.scene, view);
        this.remotePlayers.delete(sid);
      }
    }

    // Add or update remote players
    players.forEach((p, sid) => {
      if (sid === myId) return;
      let view = this.remotePlayers.get(sid);
      if (!view || view.heroId !== p.hero || view.name !== p.name || view.team !== p.team) {
        if (view) disposeRemotePlayerView(this.scene, view);
        view = createRemotePlayerView(this.models, this.scene, p);
        this.remotePlayers.set(sid, view);
      }
      view.targetPos.set(p.x, p.y, p.z);
      view.vel.set(p.vx, p.vy, p.vz);
      view.targetYaw = p.yaw;
      view.targetPitch = p.pitch;
      view.grounded = p.grounded;
      view.hp = p.hp;
      view.maxHp = p.maxHp;
      view.shield = p.shield;
      view.alive = p.alive;
      view.downed = p.downed;
      view.stealth = p.stealth;
    });
  }

  private isFriendlyRemote(rp: RemotePlayerView): boolean {
    if (this.isCoopMatch) return true;
    if (isTeamFormat(this.mpFormat) && (this.localTeam === 'blue' || this.localTeam === 'red')) {
      return rp.team === this.localTeam;
    }
    return false;
  }

  private handleRemoteShoot(ev: RemoteShootEvent): void {
    if (!this.isMultiplayerMatch || this.screen !== 'playing') return;
    const rp = this.remotePlayers.get(ev.sessionId);
    const origin = new THREE.Vector3(ev.ox, ev.oy, ev.oz);
    if (rp) {
      rp.rig.recoil = 1.0;
      rp.rig.getMuzzleWorldPos(origin);
    }
    const hitPoint = new THREE.Vector3(ev.hx, ev.hy, ev.hz);
    this.vfx.spawnMuzzleFlash(origin, ev.tracerColor);
    this.vfx.spawnTracer(origin, hitPoint, ev.tracerColor, 0.085, ev.hero === 'titan' && ev.weaponSlot === 1 ? 2.1 : 1.0);
    this.vfx.spawnSparks(hitPoint, ev.tracerColor, 4, 5);
    const sfxKey = ev.weaponSlot === 2 ? SIDEARM_WEAPON.sfxKey : HEROES[ev.hero].primaryWeapon.sfxKey;
    this.audio.playSfx(sfxKey, 0.42, 0.08);
  }

  private handleRemoteAbility(ev: RemoteAbilityEvent): void {
    if (!this.isMultiplayerMatch || this.screen !== 'playing') return;
    const cfg = HEROES[ev.hero] || HEROES.volt;
    const pos = new THREE.Vector3(ev.x, ev.y, ev.z);
    const dir = new THREE.Vector3(ev.dx, ev.dy, ev.dz).normalize();
    const rp = this.remotePlayers.get(ev.sessionId);

    if (ev.slot === 1) {
      if (ev.hero === 'volt') {
        this.audio.playSfx('ability_dash', 0.55);
        this.vfx.spawnRing(pos, cfg.accentColor, 0.5, 3.0, 0.3);
      } else if (ev.hero === 'phantom') {
        this.audio.playSfx('ability_cloak', 0.5);
        this.vfx.spawnRing(pos, cfg.accentColor, 0.4, 2.8, 0.4);
      } else if (ev.hero === 'titan') {
        this.audio.playSfx('ability_shield', 0.55);
        this.vfx.spawnRing(pos, cfg.accentColor, 0.5, 3.2, 0.4);
      } else if (ev.hero === 'nova') {
        this.audio.playSfx('ability_heal', 0.55);
        this.vfx.spawnRing(pos, cfg.accentColor, 0.5, 6.5, 0.55);
      } else if (ev.hero === 'pyro') {
        this.audio.playSfx('ability_flame_dash', 0.6);
        this.vfx.spawnRing(pos, 0xff5500, 0.5, 3.4, 0.35);
        this.vfx.spawnFireZone(pos, 1.85, 0, 4.0, false, 'fire');
      } else if (ev.hero === 'frost') {
        this.audio.playSfx('ability_ice_barrier', 0.6);
        const barrierPos = pos.clone().addScaledVector(new THREE.Vector3(dir.x, 0, dir.z).normalize(), 2.5);
        this.vfx.spawnIceBarrier(barrierPos, rp?.yaw ?? 0, 6.5);
        this.vfx.spawnRing(pos, 0x38f2ff, 0.5, 3.6, 0.4);
      }
    } else if (ev.slot === 2) {
      if (ev.hero === 'volt') {
        this.audio.playSfx('ability_shock', 0.6);
        this.vfx.spawnRing(pos, cfg.accentColor, 0.6, 10.5, 0.45);
      } else if (ev.hero === 'phantom') {
        this.audio.playSfx('ability_cloak', 0.55);
        this.vfx.spawnRing(pos, cfg.accentColor, 0.3, 2.8, 0.35);
      } else if (ev.hero === 'titan') {
        this.audio.playSfx('ability_shock', 0.65);
        this.vfx.spawnRing(pos, cfg.accentColor, 0.8, 10.0, 0.5);
      } else if (ev.hero === 'nova') {
        const start = pos.clone().add(new THREE.Vector3(0, 1.45, 0)).addScaledVector(dir, 0.9);
        this.vfx.spawnOrb(start, dir.multiplyScalar(28), 'enemy', 0, 5.5, cfg.accentColor, 1.35, false, false);
        this.audio.playSfx('shoot_nova', 0.6);
      } else if (ev.hero === 'pyro') {
        const start = pos.clone().add(new THREE.Vector3(0, 1.45, 0)).addScaledVector(dir, 1.0);
        this.vfx.spawnOrb(start, dir.multiplyScalar(27), 'enemy', 0, 6.2, 0xff4500, 1.5, true, false);
        this.audio.playSfx('ability_fireball', 0.65);
      } else if (ev.hero === 'frost') {
        const start = pos.clone().add(new THREE.Vector3(0, 1.45, 0)).addScaledVector(dir, 1.0);
        this.vfx.spawnOrb(start, dir.multiplyScalar(28), 'enemy', 0, 6.2, 0x38f2ff, 1.45, false, true);
        this.audio.playSfx('ability_frost_nova', 0.65);
      }
    } else if (ev.slot === 3) {
      if (ev.hero === 'volt') {
        this.audio.playSfx('ability_ult', 0.65);
        this.vfx.spawnRing(pos, 0x00e5ff, 1.0, 18.0, 0.65);
      } else if (ev.hero === 'phantom') {
        this.audio.playSfx('ability_ult', 0.65);
        const start = pos.clone().add(new THREE.Vector3(0, 1.4, 0));
        this.vfx.spawnTracer(start, start.clone().addScaledVector(dir, 36), 0xd946ef, 0.4, 5.5);
      } else if (ev.hero === 'titan') {
        this.audio.playSfx('ability_ult', 0.65);
        this.vfx.spawnRing(pos, 0xff7b29, 0.6, 9.0, 0.55);
      } else if (ev.hero === 'nova') {
        this.audio.playSfx('ability_ult', 0.65);
        this.vfx.spawnRing(pos, 0x10f5a0, 0.6, 9.0, 0.55);
      } else if (ev.hero === 'pyro') {
        this.audio.playSfx('ability_inferno', 0.72);
        if (rp) rp.rig.ultAnimTimer = 1.15;
        const center = new THREE.Vector3(ev.tx ?? pos.x, ev.ty ?? pos.y, ev.tz ?? pos.z);
        this.vfx.spawnFireZone(center, 9.5, 0, 6.5, true, 'fire');
        this.vfx.spawnRing(center, 0xff3b00, 1.0, 11.5, 0.65);
      } else if (ev.hero === 'frost') {
        this.audio.playSfx('ability_blizzard', 0.72);
        if (rp) rp.rig.ultAnimTimer = 1.15;
        const center = new THREE.Vector3(ev.tx ?? pos.x, ev.ty ?? pos.y, ev.tz ?? pos.z);
        this.vfx.spawnFireZone(center, 9.5, 0, 6.5, true, 'blizzard');
        this.vfx.spawnRing(center, 0x38f2ff, 1.0, 11.5, 0.65);
      }
    }
  }

  private damageRemotePlayer(rp: RemotePlayerView, damage: number, hitPos: THREE.Vector3, isCrit: boolean): void {
    if (!rp.alive || this.isFriendlyRemote(rp)) return;
    rp.rig.hitFlash = 1.0;
    this.vfx.spawnSparks(hitPos, isCrit ? 0xfacc15 : rp.accentColor, isCrit ? 10 : 6, 7);
    this.audio.playSfx('hitmarker', isCrit ? 0.9 : 0.65, 0.05);
    this.ui.flashHitmarker(isCrit);
    this.addUltCharge(damage * 0.16);
    this.projectDamageNumber(hitPos, damage, isCrit ? 'crit' : 'normal');
    this.multiplayer.sendDamage(rp.sessionId, damage, isCrit);
  }

  private clearEnemies(): void {
    for (const e of this.enemies) {
      this.scene.remove(e.rig.root);
    }
    this.enemies = [];
  }

  private spawnDeathmatchEnemies(): void {
    const allHeroes: HeroId[] = ['volt', 'phantom', 'titan', 'nova', 'pyro', 'frost'];
    const pool = allHeroes.filter((h) => h !== this.heroId);
    for (let i = 0; i < 4; i++) {
      const hid = pool[i % pool.length];
      const sp = this.arena.enemySpawns[i % this.arena.enemySpawns.length];
      const rig = this.models.createRig(hid, true, HEROES[hid].accentColor);
      this.scene.add(rig.root);
      this.enemies.push(createEnemyUnit(this.nextEnemyId++, hid, rig, sp, 1.0, false));
    }
  }

  private spawnSurvivalWave(waveNum: number, withBosses = false): void {
    this.clearEnemies();
    const playerScale = this.isCoopMatch ? 1 + this.remotePlayers.size * 0.45 : 1.0;
    const isBossWave = withBosses && waveNum % 3 === 0;
    const count = Math.min(9, Math.round((2 + waveNum) * (this.isCoopMatch ? 1.15 : 1.0)));
    const diff = (0.85 + waveNum * 0.16) * Math.min(1.45, playerScale);
    const pool: HeroId[] = ['volt', 'phantom', 'titan', 'nova', 'pyro', 'frost'];

    if (isBossWave) {
      const bossEntry = BOSS_ROSTER[Math.floor((waveNum / 3 - 1) % BOSS_ROSTER.length)];
      const bossRig = this.models.createRig(bossEntry.hero, true, HEROES[bossEntry.hero].accentColor);
      this.scene.add(bossRig.root);
      const bossSpawn = this.arena.enemySpawns[0];
      this.enemies.push(
        createEnemyUnit(this.nextEnemyId++, bossEntry.hero, bossRig, bossSpawn, diff, false, false, 0, bossEntry.title)
      );
      this.ui.showBanner(`BOSS WAVE ${waveNum} — ${bossEntry.title} ARRIVES!`, 3.2);
    }

    const minionCount = isBossWave ? Math.max(2, Math.floor(count * 0.6)) : count;
    for (let i = 0; i < minionCount; i++) {
      const hid = pool[(waveNum + i) % pool.length];
      const sp = this.arena.enemySpawns[(i + (isBossWave ? 1 : 0)) % this.arena.enemySpawns.length];
      const rig = this.models.createRig(hid, true, HEROES[hid].accentColor);
      this.scene.add(rig.root);
      this.enemies.push(createEnemyUnit(this.nextEnemyId++, hid, rig, sp, diff, false));
    }
  }

  private spawnTrainingBots(): void {
    this.clearEnemies();
    for (const sp of this.arena.trainingSpawns) {
      const rig = this.models.createRig('training_bot', true, 0xff6b2b);
      this.scene.add(rig.root);
      this.enemies.push(
        createEnemyUnit(this.nextEnemyId++, 'training_bot', rig, sp.pos, 1.0, true, sp.moving, sp.range)
      );
    }
  }

  public pause(): void {
    if (this.screen === 'playing') {
      this.setScreen('paused');
    }
  }

  public resume(): void {
    if (this.screen === 'paused') {
      this.setScreen('playing');
    }
  }

  private returnToMenu(): void {
    this.autoReturnTimer = 0;
    if (this.isMultiplayerMatch || this.multiplayer.isConnected()) {
      void this.multiplayer.leaveRoom();
    }
    this.isMultiplayerMatch = false;
    this.isCoopMatch = false;
    this.clearRemotePlayers();
    this.clearEnemies();
    this.vfx.clearOrbs();
    this.vfx.clearFireZones();
    this.ui.syncMenuRecords(this.save.bestScore, this.save.bestWave);
    this.setScreen('title');
  }

  private endMatch(victory: boolean): void {
    if (this.score > this.save.bestScore) this.save.bestScore = this.score;
    if ((this.mode === 'survival' || this.isCoopMatch) && this.wave > this.save.bestWave) {
      this.save.bestWave = this.wave;
    }
    void saveState('nexora_save', this.save);
    this.ui.syncMenuRecords(this.save.bestScore, this.save.bestWave);

    let subtitle = '';
    if (this.isCoopMatch) {
      subtitle = `${getFormatLabel(this.mpFormat)} • Reached Wave ${this.wave} • Team Score ${this.teamScore}`;
    } else if (this.isMultiplayerMatch) {
      subtitle = isTeamFormat(this.mpFormat)
        ? `${getFormatLabel(this.mpFormat)} • BLUE ${this.blueScore} — ${this.redScore} RED`
        : `${getFormatLabel(this.mpFormat)} • Match Complete`;
    }

    const shouldAutoReturn = this.isMultiplayerMatch;
    if (shouldAutoReturn) {
      this.autoReturnTimer = 6.0;
    }
    this.ui.showResult(victory, this.kills, this.deaths, this.isCoopMatch ? this.teamScore : this.score, subtitle, shouldAutoReturn);
    this.setScreen('gameover');
  }

  private getCurrentWeapon(): WeaponConfig {
    return this.weaponSlot === 1 ? HEROES[this.heroId].primaryWeapon : SIDEARM_WEAPON;
  }

  private getCurrentAmmo(): number {
    return this.weaponSlot === 1 ? this.primaryAmmo : this.sidearmAmmo;
  }

  private setCurrentAmmo(v: number): void {
    if (this.weaponSlot === 1) this.primaryAmmo = v;
    else this.sidearmAmmo = v;
  }

  private switchWeapon(slot: 1 | 2): void {
    if (this.weaponSlot === slot) return;
    this.weaponSlot = slot;
    this.reloadTimer = 0;
    this.burstRemaining = 0;
    this.audio.playSfx('ui_click', 0.6, 0.05);
  }

  private startReload(): void {
    const w = this.getCurrentWeapon();
    if (this.reloadTimer > 0 || this.getCurrentAmmo() >= w.magSize) return;
    this.reloadTimer = w.reloadTime;
    this.burstRemaining = 0;
    this.audio.playSfx('reload', 0.78, 0.05);
  }

  public fireShot(): void {
    if (this.screen !== 'playing' || this.downed || this.countdownTimer > 0.5 || this.reloadTimer > 0 || this.fireCooldown > 0) return;
    const w = this.getCurrentWeapon();
    if (this.getCurrentAmmo() <= 0) {
      this.startReload();
      return;
    }

    const rateMult = this.overchargeTimer > 0 ? 1.45 : 1.0;
    this.fireCooldown = 1 / (w.fireRate * rateMult);

    if (w.burstCount && w.burstCount > 1) {
      this.burstRemaining = w.burstCount;
      this.burstTimer = 0;
      this.executeSingleBullet(w);
      this.burstRemaining--;
      this.burstTimer = w.burstInterval || 0.065;
    } else {
      this.executeSingleBullet(w);
    }
  }

  private executeSingleBullet(w: WeaponConfig): void {
    const ammo = this.getCurrentAmmo();
    if (ammo <= 0) {
      this.burstRemaining = 0;
      return;
    }
    this.setCurrentAmmo(ammo - 1);
    if (this.invisTimer > 0) {
      // Firing breaks stealth
      this.invisTimer = 0;
      this.playerRig?.setStealth(false);
    }

    this.audio.playSfx(w.sfxKey, 0.72, 0.07);
    if (this.playerRig) {
      this.playerRig.recoil = 1.0;
      this.playerRig.getMuzzleWorldPos(this.tmpMuzzle);
    } else {
      this.tmpMuzzle.copy(this.playerPos).add(new THREE.Vector3(0, 1.4, 0));
    }

    // Recoil kick
    this.pitch = THREE.MathUtils.clamp(this.pitch + w.recoilPitch * (this.isAds ? 0.55 : 1.0), -1.1, 1.05);
    this.camShake = Math.min(0.25, this.camShake + w.recoilPitch * 2.2);

    // Raycast from camera center with spread
    const spread = this.isAds ? w.adsSpread : w.spread;
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    dir.x += (Math.random() - 0.5) * spread;
    dir.y += (Math.random() - 0.5) * spread;
    dir.z += (Math.random() - 0.5) * spread;
    dir.normalize();

    const origin = this.camera.position.clone();
    const wallHit = this.arena.raycastObstacles(origin, dir, w.range);
    let maxDist = wallHit !== null ? wallHit : w.range;

    // Check enemy capsule/sphere hits (and hostile remote players in PvP multiplayer)
    let bestEnemy: EnemyUnit | null = null;
    let bestRemote: RemotePlayerView | null = null;
    let bestT = maxDist;
    let isCrit = false;

    for (const e of this.enemies) {
      if (!e.alive) continue;
      const scale = e.isBoss ? 1.42 : 1.0;
      const headT = this.intersectRaySphere(origin, dir, e.pos.x, e.pos.y + 1.62 * scale, e.pos.z, 0.34 * scale);
      if (headT !== null && headT < bestT) {
        bestT = headT;
        bestEnemy = e;
        bestRemote = null;
        isCrit = true;
      }
      const bodyT = this.intersectRaySphere(origin, dir, e.pos.x, e.pos.y + 1.02 * scale, e.pos.z, 0.56 * scale);
      if (bodyT !== null && bodyT < bestT) {
        bestT = bodyT;
        bestEnemy = e;
        bestRemote = null;
        isCrit = false;
      }
    }

    if (this.isMultiplayerMatch && !this.isCoopMatch) {
      this.remotePlayers.forEach((rp) => {
        if (!rp.alive || this.isFriendlyRemote(rp)) return;
        const headT = this.intersectRaySphere(origin, dir, rp.pos.x, rp.pos.y + 1.62, rp.pos.z, 0.36);
        if (headT !== null && headT < bestT) {
          bestT = headT;
          bestRemote = rp;
          bestEnemy = null;
          isCrit = true;
        }
        const bodyT = this.intersectRaySphere(origin, dir, rp.pos.x, rp.pos.y + 1.02, rp.pos.z, 0.58);
        if (bodyT !== null && bodyT < bestT) {
          bestT = bodyT;
          bestRemote = rp;
          bestEnemy = null;
          isCrit = false;
        }
      });
    }

    const hitPoint = origin.clone().addScaledVector(dir, bestT);
    this.vfx.spawnMuzzleFlash(this.tmpMuzzle, w.tracerColor);
    this.vfx.spawnTracer(this.tmpMuzzle, hitPoint, w.tracerColor, 0.08, this.heroId === 'titan' && this.weaponSlot === 1 ? 2.1 : 1.0);

    if (this.isMultiplayerMatch) {
      this.multiplayer.sendShoot({
        ox: this.tmpMuzzle.x,
        oy: this.tmpMuzzle.y,
        oz: this.tmpMuzzle.z,
        hx: hitPoint.x,
        hy: hitPoint.y,
        hz: hitPoint.z,
        weaponSlot: this.weaponSlot,
        tracerColor: w.tracerColor,
        hero: this.heroId,
      });
    }

    if (bestEnemy) {
      let dmg = w.damage * (isCrit ? 1.6 : 1.0);
      if (this.rageTimer > 0) dmg *= 1.45;
      if (this.overchargeTimer > 0) dmg *= 1.3;
      if (this.heroId === 'frost' && this.weaponSlot === 1) {
        bestEnemy.freezeTimer = Math.max(bestEnemy.freezeTimer, 0.85);
      }
      this.damageEnemy(bestEnemy, dmg, hitPoint, isCrit);
    } else if (bestRemote) {
      let dmg = w.damage * (isCrit ? 1.6 : 1.0);
      if (this.rageTimer > 0) dmg *= 1.45;
      if (this.overchargeTimer > 0) dmg *= 1.3;
      this.damageRemotePlayer(bestRemote, dmg, hitPoint, isCrit);
    } else if (wallHit !== null) {
      this.vfx.spawnSparks(hitPoint, w.tracerColor, 5, 6);
    }

    if (this.getCurrentAmmo() <= 0) {
      this.startReload();
    }
  }

  private intersectRaySphere(
    ro: THREE.Vector3,
    rd: THREE.Vector3,
    cx: number,
    cy: number,
    cz: number,
    r: number
  ): number | null {
    const ox = ro.x - cx;
    const oy = ro.y - cy;
    const oz = ro.z - cz;
    const b = ox * rd.x + oy * rd.y + oz * rd.z;
    const c = ox * ox + oy * oy + oz * oz - r * r;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    return t > 0.2 ? t : null;
  }

  private damageEnemy(enemy: EnemyUnit, damage: number, hitPos: THREE.Vector3, isCrit: boolean): void {
    if (!enemy.alive) return;
    enemy.hp -= damage;
    enemy.rig.hitFlash = 1.0;
    enemy.rig.setHpRatio(enemy.hp / enemy.maxHp);

    this.vfx.spawnSparks(hitPos, isCrit ? 0xfacc15 : enemy.accentColor, isCrit ? 10 : 6, 7);
    this.audio.playSfx('hitmarker', isCrit ? 0.9 : 0.65, 0.05);
    this.ui.flashHitmarker(isCrit);
    this.addUltCharge(damage * 0.16);
    this.projectDamageNumber(hitPos, damage, isCrit ? 'crit' : 'normal');

    if (enemy.hp <= 0) {
      enemy.alive = false;
      enemy.hp = 0;
      enemy.respawnTimer = enemy.isTrainingBot ? 3.2 : 4.2;
      this.kills++;
      const pts = enemy.isTrainingBot ? 50 : (enemy.isBoss ? 500 : 150) + (isCrit ? 50 : 0);
      this.score += pts;
      if (this.isCoopMatch) {
        this.teamScore += pts;
        this.multiplayer.sendCoopSync(this.wave, this.teamScore);
      }
      this.addUltCharge(enemy.isBoss ? 35 : 18);
      this.audio.playSfx('kill_confirm', 0.85, 0.03);
      this.vfx.spawnRing(enemy.pos, enemy.accentColor, 0.4, enemy.isBoss ? 6.5 : 3.2, 0.45);
      this.ui.addKillFeed(`${HEROES[this.heroId].name} eliminated ${enemy.name}`);

      if (this.mode === 'deathmatch' && !this.isMultiplayerMatch && this.kills >= DEATHMATCH_TARGET_KILLS) {
        this.endMatch(true);
      } else if (this.mode === 'survival' || this.isCoopMatch) {
        const aliveLeft = this.enemies.filter((e) => e.alive).length;
        if (aliveLeft === 0) {
          this.waveDelayTimer = 2.4;
          this.hp = Math.min(this.maxHp, this.hp + 55);
          if (this.isCoopMatch && this.wave % 3 === 0) {
            this.soloSelfRevives = Math.min(2, this.soloSelfRevives + 1);
            this.ui.showBanner(`BOSS WAVE ${this.wave} CLEARED! +55 HP`, 2.6);
          } else {
            this.ui.showBanner(`WAVE ${this.wave} CLEARED! +55 HP`, 2.2);
          }
        }
      }
    }
  }

  private addUltCharge(amount: number): void {
    this.ultCharge = Math.min(100, this.ultCharge + amount);
  }

  private projectDamageNumber(worldPos: THREE.Vector3, amount: number, kind: 'normal' | 'crit' | 'heal'): void {
    this.tmpVec3.copy(worldPos).project(this.camera);
    if (this.tmpVec3.z > 1) return;
    const x = (this.tmpVec3.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.tmpVec3.y * 0.5 + 0.5) * window.innerHeight;
    this.ui.spawnDamageNumber(x, y, amount, kind);
  }

  public triggerAbility(slot: 1 | 2 | 3): void {
    if (this.screen !== 'playing' || this.downed || this.countdownTimer > 0.5) return;
    const cfg = HEROES[this.heroId];
    const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    if (slot === 1) {
      if (this.ab1Cd > 0) return;
      this.ab1Cd = this.instantCooldowns ? 0.25 : cfg.ability1.cooldown;

      if (this.heroId === 'volt') {
        // Electric Dash
        this.dashTimer = 0.24;
        this.getMoveDirection(this.dashDir);
        if (this.dashDir.lengthSq() < 0.01) {
          this.dashDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        }
        this.dashDir.normalize();
        this.audio.playSfx('ability_dash', 0.9);
        this.vfx.spawnRing(this.playerPos, cfg.accentColor, 0.5, 3.0, 0.3);
        this.vfx.spawnSparks(this.playerPos.clone().add(new THREE.Vector3(0, 1, 0)), cfg.accentColor, 12, 9);
      } else if (this.heroId === 'phantom') {
        // Invisibility
        this.invisTimer = 4.5;
        this.playerRig?.setStealth(true);
        this.audio.playSfx('ability_cloak', 0.85);
        this.vfx.spawnRing(this.playerPos, cfg.accentColor, 0.4, 2.8, 0.4);
      } else if (this.heroId === 'titan') {
        // Energy Shield
        this.shield = this.maxShield;
        this.playerRig?.setShieldVisible(true, 1);
        this.audio.playSfx('ability_shield', 0.85);
        this.vfx.spawnRing(this.playerPos, cfg.accentColor, 0.5, 3.2, 0.4);
      } else if (this.heroId === 'nova') {
        // Healing Pulse
        const heal = 75;
        this.hp = Math.min(this.maxHp, this.hp + heal);
        this.audio.playSfx('ability_heal', 0.85);
        this.vfx.spawnRing(this.playerPos, cfg.accentColor, 0.5, 6.5, 0.55);
        this.projectDamageNumber(this.playerPos.clone().add(new THREE.Vector3(0, 1.8, 0)), heal, 'heal');
      } else if (this.heroId === 'pyro') {
        // Flame Dash: Dash forward while leaving a damaging fire trail
        this.dashTimer = 0.30;
        this.isFlameDashing = true;
        this.flameTrailAccum = 0;
        this.getMoveDirection(this.dashDir);
        if (this.dashDir.lengthSq() < 0.01) {
          this.dashDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        }
        this.dashDir.normalize();
        this.audio.playSfx('ability_flame_dash', 0.92);
        this.vfx.spawnRing(this.playerPos, 0xff5500, 0.5, 3.4, 0.35);
        this.vfx.spawnSparks(this.playerPos.clone().add(new THREE.Vector3(0, 0.9, 0)), 0xff6a00, 14, 9);
        this.vfx.spawnFireZone(this.playerPos, 1.85, 28, 4.5, false, 'fire');
      } else if (this.heroId === 'frost') {
        // Ice Barrier: Crystalline barrier ahead + 110 Cryo Shield
        this.shield = Math.max(this.shield, 110);
        this.playerRig?.setShieldVisible(true, this.shield / this.maxShield);
        const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        const barrierPos = this.playerPos.clone().addScaledVector(fwd, 2.5);
        barrierPos.y = this.arena.getGroundHeight(barrierPos.x, barrierPos.z, this.playerPos.y + 0.8);
        this.vfx.spawnIceBarrier(barrierPos, this.yaw, 6.5);
        this.vfx.spawnRing(this.playerPos, 0x38f2ff, 0.5, 3.8, 0.42);
        this.vfx.spawnSparks(barrierPos.clone().add(new THREE.Vector3(0, 1.1, 0)), 0x7dd3fc, 14, 7);
        this.audio.playSfx('ability_ice_barrier', 0.9);
      }
      if (this.isMultiplayerMatch) {
        this.multiplayer.sendAbility({
          hero: this.heroId,
          slot: 1,
          x: this.playerPos.x,
          y: this.playerPos.y,
          z: this.playerPos.z,
          dx: lookDir.x,
          dy: lookDir.y,
          dz: lookDir.z,
        });
      }
      return;
    }

    if (slot === 2) {
      if (this.ab2Cd > 0) return;
      this.ab2Cd = this.instantCooldowns ? 0.25 : cfg.ability2.cooldown;

      if (this.heroId === 'volt') {
        // Shockwave AoE
        this.audio.playSfx('ability_shock', 0.9);
        this.vfx.spawnRing(this.playerPos, cfg.accentColor, 0.6, 10.5, 0.45);
        this.camShake = 0.22;
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const dist = e.pos.distanceTo(this.playerPos);
          if (dist < 10.5) {
            const push = e.pos.clone().sub(this.playerPos).setY(0).normalize().multiplyScalar(14);
            e.vel.add(push);
            e.vel.y = 5.5;
            this.damageEnemy(e, 55, e.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), false);
          }
        }
        if (this.isMultiplayerMatch && !this.isCoopMatch) {
          this.remotePlayers.forEach((rp) => {
            if (rp.alive && !this.isFriendlyRemote(rp) && rp.pos.distanceTo(this.playerPos) < 10.5) {
              this.damageRemotePlayer(rp, 55, rp.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), false);
            }
          });
        }
      } else if (this.heroId === 'phantom') {
        // Shadow Step teleport
        const dir = lookDir.clone();
        dir.y = 0;
        if (dir.lengthSq() < 0.01) dir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        dir.normalize();
        const origin = this.playerPos.clone().add(new THREE.Vector3(0, 1.1, 0));
        const wall = this.arena.raycastObstacles(origin, dir, 14);
        const dist = wall !== null ? Math.max(0.5, wall - 0.8) : 14;
        this.vfx.spawnRing(this.playerPos, cfg.accentColor, 0.3, 2.6, 0.35);
        this.playerPos.addScaledVector(dir, dist);
        this.arena.resolveHorizontalCollision(this.playerPos, 0.55, 1.85);
        this.playerPos.y = this.arena.getGroundHeight(this.playerPos.x, this.playerPos.z, this.playerPos.y + 1.2);
        this.audio.playSfx('ability_cloak', 0.9);
        this.vfx.spawnRing(this.playerPos, cfg.accentColor, 0.3, 3.0, 0.35);
      } else if (this.heroId === 'titan') {
        // Ground Slam leap
        this.playerVel.y = 10.5;
        this.grounded = false;
        this.slamPending = true;
        this.audio.playSfx('ability_dash', 0.8);
      } else if (this.heroId === 'nova') {
        // Energy Orb explosive projectile
        const dir = lookDir.clone();
        const start = this.playerPos.clone().add(new THREE.Vector3(0, 1.45, 0)).addScaledVector(dir, 0.9);
        this.vfx.spawnOrb(start, dir.multiplyScalar(28), 'player', 75, 5.5, cfg.accentColor, 1.35, false, false);
        this.audio.playSfx('shoot_nova', 0.95);
      } else if (this.heroId === 'pyro') {
        // Fireball: Explosive molten projectile
        const dir = lookDir.clone();
        const start = this.playerPos.clone().add(new THREE.Vector3(0, 1.45, 0)).addScaledVector(dir, 1.0);
        this.vfx.spawnOrb(start, dir.multiplyScalar(27), 'player', 85, 6.2, 0xff4500, 1.5, true, false);
        this.vfx.spawnSparks(start, 0xffaa00, 10, 6);
        this.audio.playSfx('ability_fireball', 0.95);
      } else if (this.heroId === 'frost') {
        // Frost Nova: Explosive freezing cryo orb
        const dir = lookDir.clone();
        const start = this.playerPos.clone().add(new THREE.Vector3(0, 1.45, 0)).addScaledVector(dir, 1.0);
        this.vfx.spawnOrb(start, dir.multiplyScalar(28), 'player', 70, 6.2, 0x38f2ff, 1.45, false, true);
        this.vfx.spawnSparks(start, 0xe0f2fe, 10, 6);
        this.audio.playSfx('ability_frost_nova', 0.95);
      }
      if (this.isMultiplayerMatch && this.heroId !== 'titan') {
        this.multiplayer.sendAbility({
          hero: this.heroId,
          slot: 2,
          x: this.playerPos.x,
          y: this.playerPos.y,
          z: this.playerPos.z,
          dx: lookDir.x,
          dy: lookDir.y,
          dz: lookDir.z,
        });
      }
      return;
    }

    if (slot === 3) {
      if (this.ultCharge < 100) return;
      this.ultCharge = this.instantCooldowns ? 100 : 0;
      if (this.heroId !== 'pyro' && this.heroId !== 'frost') {
        this.audio.playSfx('ability_ult', 0.95);
      }
      this.camShake = 0.32;
      let targetCenter: THREE.Vector3 | undefined;

      if (this.heroId === 'volt') {
        // EMP Storm
        this.ui.showBanner('EMP STORM UNLEASHED!', 2.0);
        this.vfx.spawnRing(this.playerPos, 0x00e5ff, 1.0, 18.0, 0.65);
        this.vfx.spawnRing(this.playerPos, 0x38bdf8, 0.6, 14.0, 0.5);
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (e.pos.distanceTo(this.playerPos) < 18) {
            e.disruptTimer = 4.5;
            this.damageEnemy(e, 95, e.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), true);
          }
        }
        if (this.isMultiplayerMatch && !this.isCoopMatch) {
          this.remotePlayers.forEach((rp) => {
            if (rp.alive && !this.isFriendlyRemote(rp) && rp.pos.distanceTo(this.playerPos) < 18) {
              this.damageRemotePlayer(rp, 95, rp.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), true);
            }
          });
        }
      } else if (this.heroId === 'phantom') {
        // Shadow Execution piercing beam
        this.ui.showBanner('SHADOW EXECUTION!', 1.8);
        const dir = lookDir.clone();
        const start = this.playerPos.clone().add(new THREE.Vector3(0, 1.4, 0));
        const end = start.clone().addScaledVector(dir, 36);
        this.vfx.spawnTracer(start, end, 0xd946ef, 0.4, 5.5);
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const toE = e.pos.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(start);
          const proj = toE.dot(dir);
          if (proj > 0 && proj < 36) {
            const perpDist = toE.sub(dir.clone().multiplyScalar(proj)).length();
            if (perpDist < 2.8) {
              this.damageEnemy(e, 140, e.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), true);
            }
          }
        }
        if (this.isMultiplayerMatch && !this.isCoopMatch) {
          this.remotePlayers.forEach((rp) => {
            if (!rp.alive || this.isFriendlyRemote(rp)) return;
            const toR = rp.pos.clone().add(new THREE.Vector3(0, 1.1, 0)).sub(start);
            const proj = toR.dot(dir);
            if (proj > 0 && proj < 36) {
              const perpDist = toR.sub(dir.clone().multiplyScalar(proj)).length();
              if (perpDist < 2.8) {
                this.damageRemotePlayer(rp, 140, rp.pos.clone().add(new THREE.Vector3(0, 1.2, 0)), true);
              }
            }
          });
        }
      } else if (this.heroId === 'titan') {
        // Titan Rage
        this.ui.showBanner('TITAN RAGE ACTIVATED!', 2.0);
        this.rageTimer = 8.0;
        this.shield = Math.max(this.shield, 90);
        this.primaryAmmo = cfg.primaryWeapon.magSize;
        this.playerRig?.setShieldVisible(true, 1);
        this.vfx.spawnRing(this.playerPos, 0xff7b29, 0.6, 9.0, 0.55);
      } else if (this.heroId === 'nova') {
        // Overcharge
        this.ui.showBanner('OVERCHARGE ONLINE!', 2.0);
        this.overchargeTimer = 8.0;
        this.hp = Math.min(this.maxHp, this.hp + 50);
        this.vfx.spawnRing(this.playerPos, 0x10f5a0, 0.6, 9.0, 0.55);
      } else if (this.heroId === 'pyro') {
        // INFERNO: Massive firestorm zone
        this.ui.showBanner('INFERNO FIRESTORM UNLEASHED!', 2.4);
        this.audio.playSfx('ability_inferno', 0.98);
        this.camShake = 0.42;
        this.infernoTimer = 6.5;
        if (this.playerRig) {
          this.playerRig.ultAnimTimer = 1.15;
        }
        const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        const origin = this.playerPos.clone().add(new THREE.Vector3(0, 1.1, 0));
        const wall = this.arena.raycastObstacles(origin, fwd, 6.0);
        const dist = wall !== null ? Math.max(0, wall - 1.5) : 5.0;
        const center = this.playerPos.clone().addScaledVector(fwd, dist);
        center.y = this.arena.getGroundHeight(center.x, center.z, this.playerPos.y + 1.0);
        targetCenter = center;

        this.vfx.spawnFireZone(center, 9.5, 48, 6.5, true, 'fire');
        this.vfx.spawnRing(center, 0xff3b00, 1.0, 11.5, 0.65);
        this.vfx.spawnRing(center, 0xffcc00, 0.5, 9.5, 0.5);
        this.vfx.spawnSparks(center.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xff6600, 22, 11);
      } else if (this.heroId === 'frost') {
        // ABSOLUTE ZERO: Massive Blizzard storm zone that damages & freezes enemies
        this.ui.showBanner('ABSOLUTE ZERO BLIZZARD!', 2.4);
        this.audio.playSfx('ability_blizzard', 0.98);
        this.camShake = 0.38;
        this.blizzardTimer = 6.5;
        if (this.playerRig) {
          this.playerRig.ultAnimTimer = 1.15;
        }
        const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        const origin = this.playerPos.clone().add(new THREE.Vector3(0, 1.1, 0));
        const wall = this.arena.raycastObstacles(origin, fwd, 6.0);
        const dist = wall !== null ? Math.max(0, wall - 1.5) : 5.0;
        const center = this.playerPos.clone().addScaledVector(fwd, dist);
        center.y = this.arena.getGroundHeight(center.x, center.z, this.playerPos.y + 1.0);
        targetCenter = center;

        this.vfx.spawnFireZone(center, 9.5, 42, 6.5, true, 'blizzard');
        this.vfx.spawnRing(center, 0x38f2ff, 1.0, 11.5, 0.65);
        this.vfx.spawnRing(center, 0xe0f2fe, 0.5, 9.5, 0.5);
        this.vfx.spawnSparks(center.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x7dd3fc, 22, 11);
      }

      if (this.isMultiplayerMatch) {
        this.multiplayer.sendAbility({
          hero: this.heroId,
          slot: 3,
          x: this.playerPos.x,
          y: this.playerPos.y,
          z: this.playerPos.z,
          dx: lookDir.x,
          dy: lookDir.y,
          dz: lookDir.z,
          tx: targetCenter?.x,
          ty: targetCenter?.y,
          tz: targetCenter?.z,
        });
      }
    }
  }

  private getMoveDirection(out: THREE.Vector3): THREE.Vector3 {
    let f = 0;
    let r = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) r += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) r -= 1;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    // Forward is (-sinY, 0, -cosY), Right is (cosY, 0, -sinY)
    out.set(-sinY * f + cosY * r, 0, -cosY * f - sinY * r);
    if (out.lengthSq() > 1e-4) out.normalize();
    return out;
  }

  private damagePlayer(amount: number): void {
    if (this.screen !== 'playing' || this.downed || this.countdownTimer > 0.5) return;
    let dmg = amount;
    if (this.rageTimer > 0) dmg *= 0.5;

    if (this.shield > 0) {
      const absorbed = Math.min(this.shield, dmg);
      this.shield -= absorbed;
      dmg -= absorbed;
      this.playerRig?.setShieldVisible(this.shield > 0, this.shield / this.maxShield);
    }

    if (dmg > 0) {
      this.hp -= dmg;
      this.audio.playSfx('hurt', 0.78);
      this.ui.flashDamage();
      this.camShake = Math.min(0.28, this.camShake + 0.14);
    }

    if (this.hp <= 0) {
      this.deaths++;
      if (this.isCoopMatch) {
        // Check for alive Co-op teammates to revive us, or Solo Emergency Self-Revive
        let hasAliveTeammate = false;
        this.remotePlayers.forEach((rp) => {
          if (rp.alive && !rp.downed) hasAliveTeammate = true;
        });
        if (hasAliveTeammate) {
          this.downed = true;
          this.bleedoutTimer = 20.0;
          this.hp = 1;
          this.ui.showBanner('DOWNED! WAIT FOR A TEAMMATE TO REVIVE YOU', 3.0);
          return;
        }
        if (this.soloSelfRevives > 0) {
          this.soloSelfRevives--;
          this.hp = Math.round(this.maxHp * 0.65);
          this.shield = 60;
          this.audio.playSfx('revive_complete', 0.9);
          this.vfx.spawnRing(this.playerPos, 0x34d399, 0.6, 5.5, 0.5);
          this.ui.showBanner('EMERGENCY REVIVE DRONE ACTIVATED!', 2.4);
          return;
        }
        this.hp = 0;
        this.endMatch(false);
      } else if (this.mode === 'survival' && !this.isMultiplayerMatch) {
        this.hp = 0;
        this.endMatch(false);
      } else {
        // Respawn in Deathmatch / Training / PvP Multiplayer
        const sp = this.arena.playerSpawns[Math.floor(Math.random() * this.arena.playerSpawns.length)];
        this.playerPos.copy(sp);
        this.playerVel.set(0, 0, 0);
        this.hp = this.maxHp;
        this.shield = 0;
        this.ui.showBanner('RESPAWNED IN ARENA', 1.6);
        if (this.isMultiplayerMatch) {
          this.multiplayer.sendRespawn(sp.x, sp.y, sp.z, this.maxHp);
        }
      }
    }
  }

  public sim(seconds: number): void {
    const step = 1 / 60;
    let remaining = Math.max(0, seconds);
    while (remaining > 1e-6) {
      const dt = Math.min(step, remaining);
      this.stepSimulation(dt);
      remaining -= dt;
    }
    this.syncWindowState();
  }

  private stepSimulation(dt: number): void {
    // Auto-return to multiplayer lobby after Victory/Defeat
    if (this.screen === 'gameover' && this.autoReturnTimer > 0) {
      this.autoReturnTimer = Math.max(0, this.autoReturnTimer - dt);
      this.ui.updateAutoReturnCountdown(this.autoReturnTimer);
      if (this.autoReturnTimer <= 0) {
        this.isMultiplayerMatch = false;
        this.isCoopMatch = false;
        this.clearRemotePlayers();
        this.clearEnemies();
        this.multiplayer.finishMatchToLobby();
        this.setScreen('multiplayer');
      }
      return;
    }

    // Menu showcase rotation
    if (this.isMenuScreen(this.screen)) {
      this.showcaseAngle += dt * 0.42;
      if (this.showcaseRig) {
        // Model faces -Z locally, so Math.PI faces +Z toward the showcase camera
        this.showcaseRig.root.rotation.y = Math.PI + Math.sin(this.showcaseAngle) * 0.55;
        this.showcaseRig.updateAnim(dt, 0, false, false, 0);
      }
      this.camera.position.set(
        0.5 + Math.sin(this.showcaseAngle * 0.35) * 0.7,
        1.78,
        24.8
      );
      this.camera.lookAt(0.95, 1.12, 20.5);
      this.vfx.update(dt);
      return;
    }

    if (this.screen !== 'playing') return;

    const cfg = HEROES[this.heroId];

    // Match start countdown
    if (this.countdownTimer > 0) {
      this.countdownTimer = Math.max(0, this.countdownTimer - dt);
    }

    // Passive ult charge
    this.addUltCharge(dt * 1.8);

    // Cooldowns & status timers
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.ab1Cd = Math.max(0, this.ab1Cd - dt);
    this.ab2Cd = Math.max(0, this.ab2Cd - dt);
    if (this.invisTimer > 0) {
      this.invisTimer = Math.max(0, this.invisTimer - dt);
      if (this.invisTimer <= 0) this.playerRig?.setStealth(false);
    }
    if (this.rageTimer > 0) this.rageTimer = Math.max(0, this.rageTimer - dt);
    if (this.overchargeTimer > 0) this.overchargeTimer = Math.max(0, this.overchargeTimer - dt);
    if (this.infernoTimer > 0) this.infernoTimer = Math.max(0, this.infernoTimer - dt);
    if (this.blizzardTimer > 0) this.blizzardTimer = Math.max(0, this.blizzardTimer - dt);

    // Downed bleedout in Co-op
    if (this.downed) {
      this.bleedoutTimer -= dt;
      let anyTeammateStanding = false;
      this.remotePlayers.forEach((rp) => {
        if (rp.alive && !rp.downed) anyTeammateStanding = true;
      });
      if (this.bleedoutTimer <= 0 || !anyTeammateStanding) {
        this.downed = false;
        this.hp = 0;
        this.endMatch(false);
        return;
      }
    }

    // Reload
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.playerRig) this.playerRig.reloadTilt = 1.0;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        this.setCurrentAmmo(this.getCurrentWeapon().magSize);
        if (this.playerRig) this.playerRig.reloadTilt = 0;
      }
    } else if (this.playerRig) {
      this.playerRig.reloadTilt = 0;
    }

    // Burst fire queue (Nova)
    if (this.burstRemaining > 0 && !this.downed && this.countdownTimer <= 0.5) {
      this.burstTimer -= dt;
      if (this.burstTimer <= 0) {
        const w = this.getCurrentWeapon();
        this.executeSingleBullet(w);
        this.burstRemaining--;
        this.burstTimer = w.burstInterval || 0.065;
      }
    }

    // Continuous fire (mouse held or touch fire key)
    if (!this.downed && this.countdownTimer <= 0.5 && (this.isFiring || this.keys.has('KeyJ'))) {
      const w = this.getCurrentWeapon();
      if (w.automatic || this.fireCooldown <= 0) {
        this.fireShot();
      }
    }

    // Player movement
    let moveSpeed = cfg.moveSpeed;
    if (this.invisTimer > 0) moveSpeed *= 1.25;
    if (this.overchargeTimer > 0) moveSpeed *= 1.35;
    if (this.isAds) moveSpeed *= 0.72;
    if (this.downed) moveSpeed *= 0.22;

    if (this.countdownTimer > 0.5) {
      this.playerVel.x = 0;
      this.playerVel.z = 0;
    } else if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.playerVel.x = this.dashDir.x * 26;
      this.playerVel.z = this.dashDir.z * 26;
      if (this.isFlameDashing) {
        this.flameTrailAccum += dt;
        if (this.flameTrailAccum >= 0.06) {
          this.flameTrailAccum = 0;
          const trailPos = this.playerPos.clone();
          trailPos.y = this.arena.getGroundHeight(trailPos.x, trailPos.z, trailPos.y + 0.5);
          this.vfx.spawnFireZone(trailPos, 1.85, 28, 4.5, false, 'fire');
          this.vfx.spawnSparks(trailPos.clone().add(new THREE.Vector3(0, 0.5, 0)), 0xff5500, 4, 5);
        }
      }
      if (this.dashTimer <= 0) {
        this.isFlameDashing = false;
      }
    } else {
      this.getMoveDirection(this.tmpVec1);
      const accel = this.grounded ? 14 : 6;
      this.playerVel.x = THREE.MathUtils.lerp(this.playerVel.x, this.tmpVec1.x * moveSpeed, Math.min(1, dt * accel));
      this.playerVel.z = THREE.MathUtils.lerp(this.playerVel.z, this.tmpVec1.z * moveSpeed, Math.min(1, dt * accel));
    }

    // Jump
    if (!this.downed && this.countdownTimer <= 0.5 && this.keys.has('Space') && this.grounded) {
      this.playerVel.y = cfg.jumpSpeed;
      this.grounded = false;
    }

    // Gravity
    this.playerVel.y -= 22 * dt;
    this.playerPos.addScaledVector(this.playerVel, dt);

    // Arena collisions
    this.arena.resolveHorizontalCollision(this.playerPos, 0.55, 1.85);
    const groundY = this.arena.getGroundHeight(this.playerPos.x, this.playerPos.z, this.playerPos.y);
    if (this.playerPos.y <= groundY) {
      this.playerPos.y = groundY;
      this.playerVel.y = 0;
      if (!this.grounded && this.slamPending) {
        // Execute Titan Ground Slam impact!
        this.slamPending = false;
        this.audio.playSfx('ability_shock', 0.95);
        this.vfx.spawnRing(this.playerPos, cfg.accentColor, 0.8, 10.0, 0.5);
        this.camShake = 0.3;
        for (const e of this.enemies) {
          if (!e.alive) continue;
          if (e.pos.distanceTo(this.playerPos) < 10.0) {
            e.vel.y = 7.0;
            this.damageEnemy(e, 70, e.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), false);
          }
        }
        if (this.isMultiplayerMatch && !this.isCoopMatch) {
          this.multiplayer.sendAbility({
            hero: this.heroId,
            slot: 2,
            x: this.playerPos.x,
            y: this.playerPos.y,
            z: this.playerPos.z,
            dx: 0,
            dy: -1,
            dz: 0,
          });
          this.remotePlayers.forEach((rp) => {
            if (rp.alive && !this.isFriendlyRemote(rp) && rp.pos.distanceTo(this.playerPos) < 10.0) {
              this.damageRemotePlayer(rp, 70, rp.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), false);
            }
          });
        }
      }
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Update player rig
    if (this.playerRig) {
      this.playerRig.root.position.copy(this.playerPos);
      this.playerRig.root.rotation.y = this.yaw;
      const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
      this.playerRig.updateAnim(dt, horizSpeed, !this.grounded, this.downed, this.pitch);
    }

    // Update projectile orbs (Nova Energy Orb, Pyro Fireball, Frost Nova, Enemy shots)
    for (const orb of this.vfx.orbs) {
      if (!orb.active) continue;
      orb.life -= dt;
      if (orb.life <= 0) {
        orb.active = false;
        orb.isFireball = false;
        orb.isCryo = false;
        orb.mesh.visible = false;
        continue;
      }

      if (orb.isFireball && Math.random() < 0.65) {
        this.vfx.spawnSparks(orb.pos, Math.random() < 0.5 ? 0xff5500 : 0xffcc22, 2, 3.8);
      } else if (orb.isCryo && Math.random() < 0.65) {
        this.vfx.spawnSparks(orb.pos, Math.random() < 0.5 ? 0x38f2ff : 0xe0f2fe, 2, 3.6);
      }

      const stepDist = orb.vel.length() * dt;
      this.tmpVec2.copy(orb.vel).normalize();
      const hitWall = this.arena.raycastObstacles(orb.pos, this.tmpVec2, stepDist + 0.25);

      let exploded = hitWall !== null;
      if (!exploded && orb.owner === 'enemy' && this.vfx.blocksPointByIceBarrier(orb.pos)) {
        this.vfx.spawnSparks(orb.pos, 0x7dd3fc, 6, 5);
        exploded = true;
      }
      if (!exploded && orb.owner === 'enemy') {
        const dPlayer = orb.pos.distanceTo(this.tmpVec1.set(this.playerPos.x, this.playerPos.y + 1.1, this.playerPos.z));
        if (dPlayer < 0.72) {
          if (orb.damage > 0) this.damagePlayer(orb.damage);
          exploded = true;
        }
      } else if (!exploded && orb.owner === 'player') {
        for (const e of this.enemies) {
          if (!e.alive) continue;
          const dE = orb.pos.distanceTo(this.tmpVec1.set(e.pos.x, e.pos.y + 1.1, e.pos.z));
          if (dE < (e.isBoss ? 1.35 : 0.95)) {
            exploded = true;
            break;
          }
        }
        if (!exploded && this.isMultiplayerMatch && !this.isCoopMatch) {
          this.remotePlayers.forEach((rp) => {
            if (exploded || !rp.alive || this.isFriendlyRemote(rp)) return;
            const dR = orb.pos.distanceTo(this.tmpVec1.set(rp.pos.x, rp.pos.y + 1.1, rp.pos.z));
            if (dR < 0.95) exploded = true;
          });
        }
      }

      if (exploded) {
        if (orb.splashRadius > 0 && orb.owner === 'player') {
          if (orb.isFireball) {
            this.audio.playSfx('ability_fireball_hit', 0.92);
            this.camShake = Math.max(this.camShake, 0.22);
            this.vfx.spawnRing(orb.pos, 0xff3b00, 0.6, orb.splashRadius, 0.45);
            this.vfx.spawnRing(orb.pos, 0xffcc00, 0.4, orb.splashRadius * 0.75, 0.35);
            this.vfx.spawnSparks(orb.pos, 0xff6600, 18, 10);
            const scorchPos = orb.pos.clone();
            scorchPos.y = this.arena.getGroundHeight(scorchPos.x, scorchPos.z, scorchPos.y + 1.0);
            this.vfx.spawnFireZone(scorchPos, 2.5, 22, 3.0, false, 'fire');
          } else if (orb.isCryo) {
            this.audio.playSfx('ability_frost_nova', 0.9);
            this.camShake = Math.max(this.camShake, 0.18);
            this.vfx.spawnRing(orb.pos, 0x38f2ff, 0.6, orb.splashRadius, 0.48);
            this.vfx.spawnRing(orb.pos, 0xe0f2fe, 0.4, orb.splashRadius * 0.72, 0.36);
            this.vfx.spawnSparks(orb.pos, 0x7dd3fc, 20, 9.5);
          } else {
            this.audio.playSfx('ability_shock', 0.85);
            this.vfx.spawnRing(orb.pos, orb.color, 0.5, orb.splashRadius, 0.4);
            this.vfx.spawnSparks(orb.pos, orb.color, 14, 9);
          }
          for (const e of this.enemies) {
            if (!e.alive) continue;
            if (e.pos.distanceTo(orb.pos) < orb.splashRadius) {
              if (orb.isCryo) {
                e.freezeTimer = Math.max(e.freezeTimer, 3.5);
              }
              this.damageEnemy(e, orb.damage, e.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), false);
            }
          }
          if (this.isMultiplayerMatch && !this.isCoopMatch) {
            this.remotePlayers.forEach((rp) => {
              if (rp.alive && !this.isFriendlyRemote(rp) && rp.pos.distanceTo(orb.pos) < orb.splashRadius) {
                this.damageRemotePlayer(rp, orb.damage, rp.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), false);
              }
            });
          }
        } else {
          this.vfx.spawnSparks(orb.pos, orb.color, 5, 5);
        }
        orb.active = false;
        orb.isFireball = false;
        orb.isCryo = false;
        orb.mesh.visible = false;
      } else {
        orb.pos.addScaledVector(orb.vel, dt);
        orb.mesh.position.copy(orb.pos);
      }
    }

    // Update persistent Elemental Zones (Pyro Fire/Inferno + Frost Blizzard)
    for (const z of this.vfx.fireZones) {
      if (!z.active) continue;
      z.tickTimer -= dt;
      if (z.tickTimer <= 0) {
        const tickInterval = 0.35;
        z.tickTimer = tickInterval;
        const tickDmg = z.dps * tickInterval;
        if (tickDmg > 0) {
          for (const e of this.enemies) {
            if (!e.alive) continue;
            const dx = e.pos.x - z.pos.x;
            const dz = e.pos.z - z.pos.z;
            const dy = Math.abs(e.pos.y - z.pos.y);
            if (dx * dx + dz * dz <= z.radius * z.radius && dy < 3.2) {
              if (z.kind === 'blizzard') {
                e.freezeTimer = Math.max(e.freezeTimer, 2.0);
              }
              this.damageEnemy(e, tickDmg, e.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), false);
            }
          }
          if (this.isMultiplayerMatch && !this.isCoopMatch) {
            this.remotePlayers.forEach((rp) => {
              if (!rp.alive || this.isFriendlyRemote(rp)) return;
              const dx = rp.pos.x - z.pos.x;
              const dz = rp.pos.z - z.pos.z;
              const dy = Math.abs(rp.pos.y - z.pos.y);
              if (dx * dx + dz * dz <= z.radius * z.radius && dy < 3.2) {
                this.damageRemotePlayer(rp, tickDmg, rp.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), false);
              }
            });
          }
        }
      }
    }

    // Co-op teammate Revive mechanic (approach downed ally and hold [V] or stand within 2.3m)
    let revivePrompt: string | null = null;
    if (this.isCoopMatch && !this.downed) {
      let nearestDowned: RemotePlayerView | null = null;
      let bestRevDist = 3.6;
      this.remotePlayers.forEach((rp) => {
        if (!rp.downed) return;
        const d = rp.pos.distanceTo(this.playerPos);
        if (d < bestRevDist) {
          bestRevDist = d;
          nearestDowned = rp;
        }
      });
      if (nearestDowned) {
        const target = nearestDowned as RemotePlayerView;
        const activelyReviving = this.keys.has('KeyV') || bestRevDist < 2.3;
        if (this.revivingTargetId !== target.sessionId) {
          this.revivingTargetId = target.sessionId;
          this.reviveProgress = 0;
        }
        if (activelyReviving) {
          this.reviveProgress = Math.min(1, this.reviveProgress + dt / 2.2);
          revivePrompt = `REVIVING ${target.name.toUpperCase()}... ${Math.round(this.reviveProgress * 100)}%`;
          if (this.reviveProgress >= 1) {
            this.multiplayer.sendRevive(target.sessionId);
            target.downed = false;
            target.alive = true;
            this.reviveProgress = 0;
            this.revivingTargetId = null;
            this.teamScore += 100;
            this.audio.playSfx('revive_complete', 0.9);
            this.vfx.spawnRing(target.pos, 0x34d399, 0.5, 4.5, 0.45);
            this.ui.showBanner(`REVIVED ${target.name.toUpperCase()}! +100 TEAM SCORE`, 2.0);
          }
        } else {
          this.reviveProgress = Math.max(0, this.reviveProgress - dt * 0.5);
          revivePrompt = `HOLD [V] TO REVIVE ${target.name.toUpperCase()}`;
        }
      } else {
        this.revivingTargetId = null;
        this.reviveProgress = 0;
      }
    }

    // Update remote players (multiplayer) and/or AI enemies (single-player & Co-op)
    if (this.isMultiplayerMatch) {
      this.remotePlayers.forEach((rp) => updateRemotePlayerView(rp, dt, this.camera));
      this.multiplayer.sendPlayerTransform({
        x: this.playerPos.x,
        y: this.playerPos.y,
        z: this.playerPos.z,
        vx: this.playerVel.x,
        vy: this.playerVel.y,
        vz: this.playerVel.z,
        yaw: this.yaw,
        pitch: this.pitch,
        grounded: this.grounded,
        hp: Math.ceil(this.hp),
        maxHp: this.maxHp,
        shield: Math.ceil(this.shield),
        alive: this.hp > 0 && !this.downed,
        downed: this.downed,
        team: this.localTeam,
        hero: this.heroId,
        weaponSlot: this.weaponSlot,
        stealth: this.invisTimer > 0,
        kills: this.kills,
        deaths: this.deaths,
        score: this.score,
      });
    }

    if (!this.isMultiplayerMatch || this.isCoopMatch) {
      const allowRespawn = !this.isCoopMatch && (this.mode === 'deathmatch' || this.mode === 'training');
      const extraTargets = this.isCoopMatch
        ? Array.from(this.remotePlayers.values()).map((rp) => ({
            pos: rp.pos,
            alive: rp.alive && !rp.downed,
            invisible: rp.stealth,
          }))
        : undefined;
      for (const e of this.enemies) {
        updateEnemyAI(
          e,
          dt,
          this.playerPos,
          this.hp > 0 && !this.downed,
          this.invisTimer > 0,
          this.arena,
          this.vfx,
          this.camera,
          allowRespawn,
          (hid) => this.audio.playSfx(HEROES[hid].primaryWeapon.sfxKey, 0.32, 0.1),
          extraTargets
        );
      }
    }

    // Mode timers
    if (this.mode === 'deathmatch' && !this.isCoopMatch) {
      if (this.countdownTimer <= 0) {
        this.matchTimer = Math.max(0, this.matchTimer - dt);
      }
      if (this.matchTimer <= 0) {
        const won =
          this.isMultiplayerMatch && isTeamFormat(this.mpFormat)
            ? this.localTeam === 'red'
              ? this.redScore >= this.blueScore
              : this.blueScore >= this.redScore
            : this.kills >= (this.isMultiplayerMatch ? 1 : 8);
        this.endMatch(won);
      }
    } else if ((this.mode === 'survival' || this.isCoopMatch) && this.waveDelayTimer > 0) {
      this.waveDelayTimer -= dt;
      if (this.waveDelayTimer <= 0) {
        this.wave++;
        this.spawnSurvivalWave(this.wave, this.isCoopMatch);
        if (!this.isCoopMatch || this.wave % 3 !== 0) {
          this.ui.showBanner(`${this.isCoopMatch ? 'CO-OP' : 'SURVIVAL'} — WAVE ${this.wave}`, 2.2);
        }
      }
    }

    this.vfx.update(dt);
    this.updateCamera(dt);

    // Update HUD
    const statuses: string[] = [];
    if (this.invisTimer > 0) statuses.push(`CLOAKED ${this.invisTimer.toFixed(1)}s`);
    if (this.rageTimer > 0) statuses.push(`TITAN RAGE ${this.rageTimer.toFixed(1)}s`);
    if (this.overchargeTimer > 0) statuses.push(`OVERCHARGE ${this.overchargeTimer.toFixed(1)}s`);
    if (this.infernoTimer > 0) statuses.push(`INFERNO ${this.infernoTimer.toFixed(1)}s`);
    if (this.blizzardTimer > 0) statuses.push(`BLIZZARD ${this.blizzardTimer.toFixed(1)}s`);
    if (this.shield > 0) statuses.push(`SHIELD ${Math.ceil(this.shield)}`);
    if (this.isCoopMatch && this.mpFormat === 'solo' && this.soloSelfRevives > 0) {
      statuses.push(`REVIVE DRONE x${this.soloSelfRevives}`);
    }

    const activeBoss = this.enemies.find((e) => e.isBoss && e.alive);
    let objectiveText: string | null = null;
    if (this.isCoopMatch) {
      objectiveText = activeBoss
        ? `OBJECTIVE: DEFEAT ${activeBoss.bossTitle} • WAVE ${this.wave}`
        : `OBJECTIVE: SURVIVE WAVE ${this.wave} • NEXT BOSS WAVE ${Math.ceil(this.wave / 3) * 3}`;
    } else if (this.isMultiplayerMatch && isTeamFormat(this.mpFormat)) {
      objectiveText = `${getFormatLabel(this.mpFormat)} • YOU ARE ON ${this.localTeam.toUpperCase()} TEAM`;
    }

    this.ui.updateHud(
      {
        heroId: this.heroId,
        mode: this.mode,
        isMultiplayer: this.isMultiplayerMatch,
        isCoop: this.isCoopMatch,
        mpCategory: this.mpCategory,
        mpFormat: this.mpFormat,
        team: this.localTeam,
        blueScore: this.blueScore,
        redScore: this.redScore,
        teamScore: this.teamScore,
        remotePlayerCount: this.remotePlayers.size,
        hp: this.hp,
        maxHp: this.maxHp,
        shield: this.shield,
        maxShield: this.maxShield,
        ammo: this.getCurrentAmmo(),
        magSize: this.getCurrentWeapon().magSize,
        reloading: this.reloadTimer > 0,
        weaponSlot: this.weaponSlot,
        weaponName: this.getCurrentWeapon().name,
        ab1Cd: this.ab1Cd,
        ab1Max: cfg.ability1.cooldown,
        ab2Cd: this.ab2Cd,
        ab2Max: cfg.ability2.cooldown,
        ultCharge: this.ultCharge,
        kills: this.kills,
        deaths: this.deaths,
        score: this.score,
        timeRemaining: this.matchTimer,
        wave: this.wave,
        enemiesRemaining:
          this.isMultiplayerMatch && !this.isCoopMatch
            ? this.remotePlayers.size
            : this.enemies.filter((e) => e.alive).length,
        targetKills: this.isMultiplayerMatch ? this.mpTargetKills : DEATHMATCH_TARGET_KILLS,
        statuses,
        instantCooldowns: this.instantCooldowns,
        countdown: this.countdownTimer,
        downed: this.downed,
        bleedoutTimer: this.bleedoutTimer,
        revivePrompt,
        reviveProgress: this.reviveProgress,
        bossName: activeBoss?.bossTitle ?? null,
        bossHp: activeBoss?.hp ?? 0,
        bossMaxHp: activeBoss?.maxHp ?? 0,
        objectiveText,
      },
      dt
    );
  }

  private updateCamera(dt: number): void {
    this.adsBlend = THREE.MathUtils.lerp(this.adsBlend, this.isAds ? 1 : 0, Math.min(1, dt * 14));
    const targetFov = THREE.MathUtils.lerp(66, 46, this.adsBlend);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // Over-the-shoulder pivot at player head/shoulder
    const pivot = this.tmpVec1.set(this.playerPos.x, this.playerPos.y + 1.62, this.playerPos.z);
    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    const quat = new THREE.Quaternion().setFromEuler(euler);

    const shoulderRight = THREE.MathUtils.lerp(0.85, 0.58, this.adsBlend);
    const camDist = THREE.MathUtils.lerp(4.1, 2.35, this.adsBlend);
    const offset = new THREE.Vector3(shoulderRight, 0.32, camDist).applyQuaternion(quat);

    // Wall pull-in so camera never clips behind arena walls
    const dir = offset.clone().normalize();
    const hit = this.arena.raycastObstacles(pivot, dir, offset.length());
    const safeLen = hit !== null ? Math.max(0.65, hit - 0.35) : offset.length();

    this.camera.position.copy(pivot).addScaledVector(dir, safeLen);
    if (this.camShake > 0) {
      this.camShake = Math.max(0, this.camShake - dt * 1.4);
      this.camera.position.x += (Math.random() - 0.5) * this.camShake;
      this.camera.position.y += (Math.random() - 0.5) * this.camShake;
    }

    const lookTarget = pivot.clone().add(new THREE.Vector3(0, 0, -24).applyQuaternion(quat));
    this.camera.lookAt(lookTarget);
  }

  private applyLookDelta(dx: number, dy: number): void {
    const sens = 0.0023 * this.save.settings.sensitivity;
    const inv = this.save.settings.invertY ? -1 : 1;
    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens * inv, -1.08, 1.02);
  }

  private bindInputEvents(): void {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.screen === 'playing') this.pause();
        else if (this.screen === 'paused') this.resume();
        return;
      }
      if (this.screen !== 'playing') return;

      this.keys.add(e.code);
      if (e.code === 'KeyR') this.startReload();
      if (e.code === 'Digit1') this.switchWeapon(1);
      if (e.code === 'Digit2') this.switchWeapon(2);
      if (e.code === 'KeyQ') this.triggerAbility(1);
      if (e.code === 'KeyE') this.triggerAbility(2);
      if (e.code === 'KeyF') this.triggerAbility(3);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.screen !== 'playing') return;
      this.audio.unlockAndStartBgm();
      if (e.button === 0) {
        if (!this.pointerLocked && !window.matchMedia('(pointer: coarse)').matches) {
          this.canvas.requestPointerLock?.();
        }
        this.isFiring = true;
        this.fireShot();
        this.draggingLook = true;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      } else if (e.button === 2) {
        this.isAds = true;
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.isFiring = false;
        this.draggingLook = false;
      } else if (e.button === 2) {
        this.isAds = false;
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (this.screen !== 'playing') return;
      if (this.pointerLocked) {
        this.applyLookDelta(e.movementX, e.movementY);
      } else if (this.draggingLook) {
        this.applyLookDelta(e.clientX - this.lastPointerX, e.clientY - this.lastPointerY);
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
      }
    });

    window.addEventListener('wheel', (e) => {
      if (this.screen !== 'playing') return;
      this.switchWeapon(this.weaponSlot === 1 ? 2 : 1);
      e.preventDefault();
    }, { passive: false });

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });

    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.screen === 'playing') {
        this.pause();
      }
    });
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.rafId);
    });
  }

  private handleResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(Math.floor(w * 0.5), Math.floor(h * 0.5));
  };

  private startLoop(): void {
    const tick = (time: number) => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      this.timer.update(time);
      const rawDt = Math.min(this.timer.getDelta(), 0.05);

      const step = 1 / 60;
      this.simAccum += rawDt;
      while (this.simAccum >= step) {
        this.stepSimulation(step);
        this.simAccum -= step;
      }
      this.syncWindowState();
      this.composer.render();
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private syncWindowState(): void {
    if (!window.game) return;
    window.game.state.screen = this.screen;
    window.game.state.score = this.isCoopMatch ? this.teamScore : this.score;
    window.game.state.lives = Math.max(0, Math.ceil(this.hp));
    window.game.state.kills = this.kills;
    window.game.state.deaths = this.deaths;
    window.game.state.wave = this.wave;
    window.game.state.hero = this.heroId;
    window.game.state.mode = this.mode;
    window.game.state.player.x = Math.round(this.playerPos.x * 100) / 100;
    window.game.state.player.y = Math.round(this.playerPos.y * 100) / 100;
    window.game.state.player.z = Math.round(this.playerPos.z * 100) / 100;
    window.game.state.player.hp = Math.ceil(this.hp);
    window.game.state.player.maxHp = this.maxHp;
    window.game.state.player.ammo = this.getCurrentAmmo();
    window.game.state.player.ultCharge = Math.floor(this.ultCharge);
    window.game.state.enemiesAlive =
      this.isMultiplayerMatch && !this.isCoopMatch
        ? this.remotePlayers.size
        : this.enemies.filter((e) => e.alive).length;
    const mpSnap = this.multiplayer.getSnapshot();
    window.game.state.multiplayer.endpoint = mpSnap.endpoint;
    window.game.state.multiplayer.status = mpSnap.status;
    window.game.state.multiplayer.roomId = mpSnap.roomId;
    window.game.state.multiplayer.roomName = mpSnap.roomName;
    window.game.state.multiplayer.sessionId = mpSnap.sessionId;
    window.game.state.multiplayer.inMatch = this.isMultiplayerMatch;
    window.game.state.multiplayer.playerCount = mpSnap.players.length;
    window.game.state.multiplayer.errorMessage = mpSnap.errorMessage;
    window.game.state.multiplayer.category = mpSnap.category;
    window.game.state.multiplayer.format = mpSnap.format;
    window.game.state.multiplayer.team = mpSnap.localTeam;
    window.game.state.multiplayer.canRetry = mpSnap.canRetry;
  }

  private registerWindowHandle(): void {
    const handle: GameHandle = {
      state: {
        screen: this.screen,
        score: 0,
        lives: 150,
        kills: 0,
        deaths: 0,
        wave: 1,
        hero: this.heroId,
        mode: this.mode,
        player: { x: 0, y: 0, z: 26, hp: 150, maxHp: 150, ammo: 30, ultCharge: 0 },
        enemiesAlive: 0,
        multiplayer: {
          endpoint: this.multiplayer.endpoint,
          status: 'idle',
          roomId: null,
          roomName: null,
          sessionId: null,
          inMatch: false,
          playerCount: 0,
          errorMessage: null,
          category: 'pvp',
          format: '2v2',
          team: 'blue',
          canRetry: false,
        },
      },
      sim: (seconds: number) => this.sim(seconds),
      pause: () => this.pause(),
      resume: () => this.resume(),
      startMatch: (m, h) => this.startMatch(m, h),
      selectHero: (h) => this.selectHero(h),
      selectMode: (m) => this.selectMode(m),
      triggerAbility: (slot) => this.triggerAbility(slot),
      fireShot: () => this.fireShot(),
    };
    window.game = handle;
  }
}
