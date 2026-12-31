import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import { setTouchControls } from '@pillowfort/web-kit/platform';

import type {
  GameMode,
  GameSettings,
  GameStateSnapshot,
  RecordsData,
  SaveData,
  ScreenState,
  ZombieType,
} from './types';
import {
  clearRunSave,
  hookAutoSave,
  loadRecords,
  loadRunSave,
  loadSettings,
  persistRecords,
  persistRunSave,
  persistSettings,
} from './storage';
import { SoundEngine } from './audio';
import { warmupShaders } from './shaderWarmup';
import { buildCityWorld, type CityWorld } from './world';
import { createDefaultWeaponRuntime, WEAPON_LIST, WeaponSystem } from './weapons';
import { ZombieManager } from './zombies';
import { GameUI } from './ui';
import { MultiplayerClient, type MatchStartedPayload } from './net';
import { RemotePlayerManager } from './remotePlayers';

// Enable BVH-accelerated raycasting globally
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const STORY_MISSIONS = [
  {
    kicker: 'STORY OP 01 / 04',
    title: 'Reach Military Outpost & secure the safehouse',
    x: -34,
    z: -34,
    killsNeeded: 4,
  },
  {
    kicker: 'STORY OP 02 / 04',
    title: 'Clear infected around St. Jude Hospital',
    x: 28,
    z: -26,
    killsNeeded: 7,
  },
  {
    kicker: 'STORY OP 03 / 04',
    title: 'Purge the Metro Tunnel breach',
    x: 32,
    z: 32,
    killsNeeded: 8,
  },
  {
    kicker: 'FINAL OP 04 / 04',
    title: 'Eliminate the Apex Behemoth in Central Plaza',
    x: 0,
    z: -6,
    killsNeeded: 1,
  },
];

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 220);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  // Post-processing composer (single pipeline for all renderers, half-res bloom)
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, Math.floor(window.innerWidth * 0.5)), Math.max(1, Math.floor(window.innerHeight * 0.5))),
    0.30,
    0.44,
    0.86
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());

  // Persistent data & Audio
  const [settings, records, initialSave] = await Promise.all([
    loadSettings(),
    loadRecords(),
    loadRunSave(),
  ]);
  let currentSettings: GameSettings = { ...settings };
  let currentRecords: RecordsData = { ...records };
  let savedRun: SaveData | null = initialSave;

  const sound = new SoundEngine();
  sound.setVolume(currentSettings.volume);

  // Game State
  let screen: ScreenState = 'title';
  let mode: GameMode = 'survival';
  let score = 0;
  let wave = 1;
  let kills = 0;
  let headshots = 0;
  let storyStage = 0;
  let storyStageKills = 0;
  let storyStageReached = false;
  let wavePendingSpawns = 0;
  let spawnTimer = 0;
  let waveClearDelay = 0;

  // Player Physics State
  const playerPos = new THREE.Vector3(0, 1.72, 12);
  let playerVelY = 0;
  let playerYaw = 0;
  let playerPitch = 0;
  let playerHp = 100;
  let playerStamina = 100;
  let isGrounded = true;
  let isCrouching = false;
  let footstepTimer = 0;
  let screenShake = 0;
  let menuCamAngle = 0;
  let audioUnlocked = false;

  // Input state
  const keys = new Set<string>();
  let mouseDown = false;
  let dragLookActive = false;
  let lastDragX = 0;
  let lastDragY = 0;
  let pointerLocked = false;

  let world!: CityWorld;
  const weapons = new WeaponSystem(scene, camera);
  const zombies = new ZombieManager(scene);
  const remotePlayers = new RemotePlayerManager(scene);
  let isMultiplayer = false;
  let playerDowned = false;
  let playerDead = false;
  let playerBleedout = 30;
  let playerReviveProgress = 0;
  let mpPendingSpawns = 0;

  const mp = new MultiplayerClient({
    onStatusChange: (status, detail) => {
      ui.setMultiplayerStatus(status, detail);
    },
    onRoomState: (state) => {
      ui.renderMultiplayerRoom(state, mp.getPlayerId());
      if (isMultiplayer && state) {
        remotePlayers.syncRoster(state.players, mp.getPlayerId());
      } else if (!state && isMultiplayer) {
        remotePlayers.clearAll();
      }
    },
    onMatchStarted: (payload) => {
      startMultiplayerMatch(payload);
    },
    onRemotePoses: (peers) => {
      if (isMultiplayer) {
        remotePlayers.applyPoses(peers);
      }
    },
    onZombiesSnapshot: (snap) => {
      if (!isMultiplayer || screen !== 'playing') return;
      wave = snap.wave;
      mpPendingSpawns = snap.pendingSpawns;
      score = snap.teamScore;
      zombies.syncFromServer(snap.zombies);
    },
    onSquadUpdate: (payload) => {
      if (!isMultiplayer) return;
      wave = payload.wave;
      score = payload.teamScore;
      const myId = mp.getPlayerId();
      remotePlayers.syncSquadMembers(payload.members, myId);
      const me = payload.members.find((m) => m.id === myId);
      if (me) {
        playerHp = me.hp;
        playerDowned = me.downed;
        playerDead = me.dead;
        playerBleedout = me.bleedout;
        playerReviveProgress = me.reviveProgress;
        kills = me.kills;
        headshots = me.headshots;
      }
      ui.updateTeamPanel(screen === 'playing', payload.members, myId);
    },
    onPlayerHealth: (ev) => {
      if (!isMultiplayer) return;
      const myId = mp.getPlayerId();
      if (ev.playerId === myId) {
        const wasDowned = playerDowned;
        playerHp = ev.hp;
        playerDowned = ev.downed;
        playerDead = ev.dead;
        playerBleedout = ev.bleedout;
        if (ev.damage > 0) {
          ui.flashDamage(ev.damage);
          screenShake = Math.min(0.35, screenShake + (ev.isBossSlam ? 0.28 : 0.14));
          sound.play('player_hurt', 0.9, 0.08);
        }
        if (ev.downed && !wasDowned) {
          mouseDown = false;
          weapons.isAds = false;
          ui.pushKillfeed('YOU ARE DOWNED — WAIT FOR TEAMMATE REVIVE', true);
        }
      } else if (ev.downed && ev.damage > 0) {
        ui.pushKillfeed(`${ev.username.toUpperCase()} IS DOWNED! HOLD [E] NEARBY TO REVIVE`, true);
      }
    },
    onZombieKilled: (ev) => {
      if (!isMultiplayer) return;
      score = ev.teamScore;
      const label = ev.zombieType.toUpperCase();
      const who = ev.killerId === mp.getPlayerId() ? 'YOU' : ev.killerName.toUpperCase();
      ui.pushKillfeed(
        ev.isHeadshot ? `${who} HEADSHOT ${label} +${ev.points}` : `${who} ELIMINATED ${label} +${ev.points}`,
        ev.isHeadshot
      );
    },
    onRemoteFire: (ev) => {
      if (!isMultiplayer || screen !== 'playing') return;
      remotePlayers.triggerFire(ev.playerId);
      const orig = new THREE.Vector3(ev.origin.x, ev.origin.y, ev.origin.z);
      const hit = new THREE.Vector3(ev.hitPoint.x, ev.hitPoint.y, ev.hitPoint.z);
      if (ev.weapon !== 'knife') {
        weapons.spawnTracer(orig, hit);
      }
      const dist = orig.distanceTo(playerPos);
      const spec = WEAPON_LIST.find((w) => w.id === ev.weapon);
      if (spec) sound.playSpatial(spec.sfx, dist);
    },
    onRemoteGrenade: (ev) => {
      if (!isMultiplayer || screen !== 'playing') return;
      const pos = new THREE.Vector3(ev.x, ev.y, ev.z);
      weapons.spawnRemoteExplosion(pos);
      sound.playSpatial('grenade_explode', pos.distanceTo(playerPos));
    },
    onRemoteReload: (playerId) => {
      if (!isMultiplayer) return;
      remotePlayers.triggerReload(playerId);
    },
    onPlayerRevived: (ev) => {
      if (!isMultiplayer) return;
      if (ev.targetId === mp.getPlayerId()) {
        playerDowned = false;
        playerDead = false;
        playerHp = ev.hp;
        playerBleedout = 30;
        playerReviveProgress = 0;
        sound.play('pickup', 0.9);
        ui.pushKillfeed(`REVIVED BY ${ev.reviverName.toUpperCase()} (+${ev.hp} HP)`, false);
      } else {
        sound.play('pickup', 0.65);
        ui.pushKillfeed(`${ev.reviverName.toUpperCase()} REVIVED ${ev.targetName.toUpperCase()}`, false);
      }
    },
    onWaveStarted: (ev) => {
      if (!isMultiplayer) return;
      wave = ev.wave;
      score = ev.teamScore;
      playerDowned = false;
      playerDead = false;
      weapons.refillAllAmmo();
      sound.play('pickup', 0.85);
      ui.pushKillfeed(`WAVE ${ev.wave} INCOMING · SQUAD RESUPPLIED!`, false);
    },
    onMatchOver: (payload) => {
      if (!isMultiplayer) return;
      screen = 'gameover';
      mouseDown = false;
      weapons.isAds = false;
      weapons.rig.visible = false;
      keys.clear();
      if (document.pointerLockElement) document.exitPointerLock?.();
      configureTouchControls(false);
      ui.updateTeamPanel(false, [], null);
      ui.updateReviveBanner({ visible: false });
      ui.showMultiplayerResults(payload, mp.getPlayerId());
    },
    onReturnedToLobby: () => {
      screen = 'title';
      isMultiplayer = false;
      playerDowned = false;
      playerDead = false;
      weapons.rig.visible = false;
      remotePlayers.clearAll();
      spawnMenuZombies();
      ui.hideMultiplayerResults();
      ui.showMainMenu();
      ui.openMultiplayerModal();
      ui.renderMultiplayerRoom(mp.getRoomState(), mp.getPlayerId());
    },
    onPlayerLeft: (payload) => {
      remotePlayers.removePeer(payload.playerId);
      const verb = payload.reason === 'disconnected' ? 'disconnected' : 'left the squad';
      const hostNote = payload.newHostName ? ` · New host: ${payload.newHostName}` : '';
      const notice = `${payload.username} ${verb}${hostNote}`;
      ui.setMultiplayerNotice(notice, true);
      if (screen === 'playing') {
        ui.pushKillfeed(notice.toUpperCase(), false);
      }
    },
    onError: (message) => {
      ui.setMultiplayerNotice(message, false);
      if (screen === 'playing') {
        ui.pushKillfeed(message.toUpperCase(), true);
      }
    },
  });

  const ui = new GameUI(
    {
      onStartGame: (selectedMode) => startNewGame(selectedMode),
      onContinueGame: () => continueSavedGame(),
      onResume: () => resumeGame(),
      onPause: () => pauseGame(),
      onRestart: () => startNewGame(mode),
      onReturnMenu: () => returnToMenu(),
      onSettingsChanged: (s) => applySettings(s),
      onUiClick: () => {
        ensureAudioUnlock();
        sound.play('ui_click', 0.65, 0.04);
      },
      onMpCreateRoom: (serverUrl, username, mpMode) => {
        mp.createRoom(serverUrl, username, mpMode);
      },
      onMpJoinRoom: (serverUrl, code, username) => {
        mp.joinRoom(serverUrl, code, username);
      },
      onMpToggleReady: () => {
        mp.toggleReady();
      },
      onMpStartMatch: () => {
        mp.startMatch();
      },
      onMpLeaveRoom: () => {
        ui.setMultiplayerNotice(null);
        mp.leaveRoom();
        remotePlayers.clearAll();
        isMultiplayer = false;
      },
      onMpCloseLobby: () => {
        if (!mp.isInMatch() && mp.getRoomState()) {
          mp.leaveRoom();
        }
      },
      onMpReturnLobby: () => {
        mp.sendReturnToLobby();
      },
    },
    currentSettings
  );

  ui.setLoadingProgress(25, 'Building Quarantine City...');
  const loader = new GLTFLoader();

  // Preload audio in background so title screen becomes interactive immediately
  void sound.preload();

  // Load city, weapons, and zombies in parallel
  const [builtWorld] = await Promise.all([
    buildCityWorld(scene, renderer, loader),
    weapons.loadModels(loader),
    zombies.loadModels(loader),
  ]);
  world = builtWorld;
  remotePlayers.setWeaponTemplates(weapons.getWeaponMeshes());
  world.setWeather(currentSettings.weather);
  bloomPass.enabled = currentSettings.bloom;

  ui.setLoadingProgress(75, 'Warming Up WebGL2 Shaders...');

  // Spawn ambient menu zombies on the boulevard so shaders warm up & title screen is alive
  spawnMenuZombies();

  await warmupShaders({
    renderer,
    scene,
    camera,
    composer,
    textures: world.textures,
  });

  ui.setLoadingProgress(100, 'Ready');
  weapons.rig.visible = false;
  ui.updateMenuRecords(currentRecords, savedRun);
  ui.showMainMenu();
  ui.finishLoading();

  function ensureAudioUnlock(): void {
    if (!audioUnlocked) {
      audioUnlocked = true;
      sound.unlockAndStartBgm(currentSettings.weather === 'storm');
    }
  }

  function applySettings(s: GameSettings): void {
    currentSettings = { ...s };
    sound.setVolume(s.volume);
    sound.setRainActive(s.weather === 'storm');
    if (world) world.setWeather(s.weather);
    bloomPass.enabled = s.bloom;
    void persistSettings(currentSettings);
  }

  function spawnMenuZombies(): void {
    zombies.clearAll();
    const spots: Array<[ZombieType, number, number]> = [
      ['walker', 1.5, -10],
      ['walker', 5.2, -13],
      ['runner', -1.8, -14],
      ['tank', 3.4, -17],
      ['boss', 6.5, -21],
      ['walker', -3.5, -19],
    ];
    for (const [t, x, z] of spots) {
      zombies.spawn(t, x, z, 1.0, false);
    }
  }

  function buildSaveSnapshot(): SaveData | null {
    if (screen !== 'playing' && screen !== 'paused') return null;
    if (playerHp <= 0) return null;
    return {
      mode,
      wave,
      score,
      kills,
      headshots,
      hp: Math.round(playerHp),
      grenades: weapons.grenades,
      storyStage,
      playerX: Math.round(playerPos.x * 10) / 10,
      playerZ: Math.round(playerPos.z * 10) / 10,
      weapons: structuredClone(weapons.runtime),
    };
  }

  hookAutoSave(() => buildSaveSnapshot());

  function configureTouchControls(active: boolean): void {
    if (!active) {
      setTouchControls(null);
      return;
    }
    setTouchControls({
      dpad: 'wasd',
      a: { label: 'FIRE', key: 'KeyJ' },
      b: { label: 'RELOAD', key: 'KeyR' },
      x: { label: 'WEAP', key: 'KeyQ' },
      y: { label: 'GREN', key: 'KeyG' },
      look: (dx: number, dy: number) => {
        if (screen !== 'playing') return;
        const sens = 0.004 * currentSettings.sensitivity;
        playerYaw -= dx * sens;
        playerPitch = Math.max(-1.42, Math.min(1.42, playerPitch - dy * sens));
      },
    });
  }

  function startMultiplayerMatch(payload: MatchStartedPayload): void {
    isMultiplayer = true;
    const myId = mp.getPlayerId();
    const mySpawn = (myId && payload.spawns[myId]) || { x: 0, z: 12, yaw: 0 };
    startNewGame(payload.mode, mySpawn, true);
    remotePlayers.syncRoster(payload.players, myId, payload.spawns);
    mp.sendPose(
      {
        x: playerPos.x,
        y: playerPos.y,
        z: playerPos.z,
        yaw: playerYaw,
        pitch: playerPitch,
        crouch: isCrouching,
        sprint: false,
        weapon: weapons.activeId,
        hp: playerHp,
        downed: false,
      },
      true
    );
    ui.pushKillfeed(`SQUAD DEPLOYED · ROOM ${payload.code}`, false);
  }

  function startNewGame(
    selectedMode: GameMode,
    spawnOverride?: { x: number; z: number; yaw: number },
    multiplayer = false
  ): void {
    ensureAudioUnlock();
    if (!multiplayer) {
      isMultiplayer = false;
      remotePlayers.clearAll();
      if (mp.getRoomState()) {
        mp.leaveRoom();
      }
    }
    mode = selectedMode;
    screen = 'playing';
    score = 0;
    wave = 1;
    kills = 0;
    headshots = 0;
    storyStage = 0;
    storyStageKills = 0;
    storyStageReached = false;
    playerHp = 100;
    playerStamina = 100;
    playerDowned = false;
    playerDead = false;
    playerBleedout = 30;
    playerReviveProgress = 0;
    mpPendingSpawns = 0;
    playerPos.set(spawnOverride ? spawnOverride.x : 0, 1.72, spawnOverride ? spawnOverride.z : 12);
    playerVelY = 0;
    playerYaw = spawnOverride ? spawnOverride.yaw : 0;
    playerPitch = 0;
    isCrouching = false;

    weapons.runtime = createDefaultWeaponRuntime();
    weapons.grenades = 3;
    weapons.isReloading = false;
    weapons.isAds = false;
    weapons.rig.visible = true;
    weapons.switchWeapon('rifle');

    zombies.clearAll();
    if (!multiplayer) {
      void clearRunSave();
      savedRun = null;
      beginWaveOrMission();
      ui.updateTeamPanel(false, [], null);
      ui.updateReviveBanner({ visible: false });
    }

    ui.showPlaying();
    configureTouchControls(true);
    requestLock();
  }

  function continueSavedGame(): void {
    if (!savedRun) return;
    ensureAudioUnlock();
    isMultiplayer = false;
    remotePlayers.clearAll();
    mode = savedRun.mode;
    screen = 'playing';
    wave = savedRun.wave;
    score = savedRun.score;
    kills = savedRun.kills;
    headshots = savedRun.headshots;
    playerHp = Math.max(20, savedRun.hp);
    playerStamina = 100;
    storyStage = Math.max(0, Math.min(STORY_MISSIONS.length - 1, savedRun.storyStage || 0));
    storyStageKills = 0;
    storyStageReached = false;
    playerPos.set(savedRun.playerX || 0, 1.72, savedRun.playerZ || 12);
    playerVelY = 0;
    playerYaw = 0;
    playerPitch = 0;

    weapons.runtime = savedRun.weapons ? structuredClone(savedRun.weapons) : createDefaultWeaponRuntime();
    weapons.grenades = Number.isFinite(savedRun.grenades) ? savedRun.grenades : 3;
    weapons.isReloading = false;
    weapons.isAds = false;
    weapons.rig.visible = true;
    weapons.switchWeapon('rifle');

    zombies.clearAll();
    beginWaveOrMission();
    ui.showPlaying();
    configureTouchControls(true);
    requestLock();
  }

  function pauseGame(): void {
    if (screen !== 'playing') return;
    screen = 'paused';
    mouseDown = false;
    weapons.isAds = false;
    keys.clear();
    if (document.pointerLockElement) document.exitPointerLock?.();
    configureTouchControls(false);
    if (!isMultiplayer) {
      const snap = buildSaveSnapshot();
      if (snap) {
        savedRun = snap;
        void persistRunSave(snap);
      }
    }
    ui.showPaused();
  }

  function resumeGame(): void {
    if (screen !== 'paused') return;
    screen = 'playing';
    ui.showPlaying();
    configureTouchControls(true);
    requestLock();
  }

  function returnToMenu(): void {
    if (!isMultiplayer) {
      const snap = buildSaveSnapshot();
      if (snap) {
        savedRun = snap;
        void persistRunSave(snap);
      }
    } else {
      mp.leaveRoom();
      remotePlayers.clearAll();
      isMultiplayer = false;
    }
    screen = 'title';
    mouseDown = false;
    weapons.isAds = false;
    weapons.rig.visible = false;
    keys.clear();
    if (document.pointerLockElement) document.exitPointerLock?.();
    configureTouchControls(false);
    spawnMenuZombies();
    ui.updateMenuRecords(currentRecords, savedRun);
    ui.showMainMenu();
  }

  function triggerGameOver(victory: boolean): void {
    if (isMultiplayer) {
      mp.sendPose(
        {
          x: playerPos.x,
          y: playerPos.y,
          z: playerPos.z,
          yaw: playerYaw,
          pitch: playerPitch,
          crouch: true,
          sprint: false,
          weapon: weapons.activeId,
          hp: 0,
          downed: !victory,
        },
        true
      );
    }
    screen = 'gameover';
    mouseDown = false;
    weapons.isAds = false;
    weapons.rig.visible = false;
    keys.clear();
    if (document.pointerLockElement) document.exitPointerLock?.();
    configureTouchControls(false);

    if (score > currentRecords.bestScore || wave > currentRecords.maxWave) {
      currentRecords = {
        bestScore: Math.max(currentRecords.bestScore, score),
        maxWave: Math.max(currentRecords.maxWave, wave),
      };
      void persistRecords(currentRecords);
    }
    if (!isMultiplayer) {
      void clearRunSave();
      savedRun = null;
    }
    ui.showGameOver(victory, mode, score, wave, kills, headshots);
  }

  function requestLock(): void {
    try {
      canvas.requestPointerLock?.();
    } catch {
      // Fallback drag-look still works
    }
  }

  function pickSpawnPointNear(targetX: number, targetZ: number, minDist = 18, maxDist = 36): { x: number; z: number } {
    for (let attempt = 0; attempt < 16; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const r = minDist + Math.random() * (maxDist - minDist);
      const sx = targetX + Math.cos(ang) * r;
      const sz = targetZ + Math.sin(ang) * r;
      if (Math.abs(sx) < 58 && Math.abs(sz) < 58) {
        const res = world.resolveCircleCollision(sx, sz, 0.9);
        if (Math.hypot(res.x - playerPos.x, res.z - playerPos.z) > 13) {
          return res;
        }
      }
    }
    return { x: 0, z: -38 };
  }

  function spawnOneZombieForWave(): void {
    const pt = pickSpawnPointNear(playerPos.x, playerPos.z, 20, 42);
    const hpMult = 1 + (wave - 1) * 0.14;
    let type: ZombieType = 'walker';
    const roll = Math.random();
    if (mode === 'horde') {
      if (wave >= 2 && roll < 0.16) type = 'tank';
      else if (roll < 0.50) type = 'runner';
      else if (roll < 0.65) type = 'crawler';
    } else {
      if (wave >= 3 && roll < 0.12) type = 'tank';
      else if (wave >= 2 && roll < 0.36) type = 'runner';
      else if (roll < 0.52) type = 'crawler';
    }
    zombies.spawn(type, pt.x, pt.z, hpMult, true);
  }

  function beginWaveOrMission(): void {
    if (mode === 'story') {
      const m = STORY_MISSIONS[storyStage];
      storyStageKills = 0;
      storyStageReached = false;
      wave = storyStage + 1;
      wavePendingSpawns = 0;

      if (storyStage === 3) {
        // Boss fight!
        const pt = pickSpawnPointNear(m.x, m.z, 10, 18);
        zombies.spawn('boss', pt.x, pt.z, 1.0, true);
        zombies.spawn('runner', pt.x + 5, pt.z, 1.0, true);
        zombies.spawn('walker', pt.x - 5, pt.z, 1.0, true);
        sound.play('zombie_roar', 0.95);
        ui.pushKillfeed('WARNING: APEX BEHEMOTH DETECTED', true);
      } else {
        const count = m.killsNeeded + 2;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          const r = 4 + Math.random() * 7;
          const res = world.resolveCircleCollision(m.x + Math.cos(ang) * r, m.z + Math.sin(ang) * r, 0.8);
          const type: ZombieType =
            storyStage === 2 && i === 0
              ? 'tank'
              : i % 3 === 0
              ? 'runner'
              : i % 4 === 1
              ? 'crawler'
              : 'walker';
          zombies.spawn(type, res.x, res.z, 1.0 + storyStage * 0.15, false);
        }
      }
      return;
    }

    // Survival or Horde wave setup
    const baseCount = mode === 'horde' ? 9 + wave * 5 : 5 + wave * 3;
    wavePendingSpawns = Math.min(40, baseCount);
    spawnTimer = 0.4;
    // Boss spawns every 3rd wave in Horde, every 4th wave in Survival
    const bossInterval = mode === 'horde' ? 3 : 4;
    if (wave % bossInterval === 0) {
      const pt = pickSpawnPointNear(playerPos.x, playerPos.z, 24, 38);
      zombies.spawn('boss', pt.x, pt.z, 1 + (wave - bossInterval) * 0.12, true);
      sound.play('zombie_roar', 0.95);
      ui.pushKillfeed(`WAVE ${wave}: APEX BEHEMOTH SPAWNED`, true);
    }
  }

  const raycaster = new THREE.Raycaster();
  const shootDir = new THREE.Vector3();
  const muzzleOrigin = new THREE.Vector3();

  function fireActiveWeapon(): void {
    if (screen !== 'playing') return;
    if (isMultiplayer && (playerDowned || playerDead)) return;
    if (weapons.fireCooldown > 0 || weapons.isReloading) return;

    const spec = weapons.getSpec();
    const rt = weapons.getRuntime();

    if (!spec.isMelee && rt.mag <= 0) {
      sound.play('empty_click', 0.7);
      weapons.fireCooldown = 0.25;
      if (rt.reserve > 0) {
        if (weapons.startReload()) {
          sound.play('reload', 0.8);
          if (isMultiplayer) mp.sendReload();
        }
      }
      return;
    }

    if (!spec.isMelee) {
      rt.mag--;
    }
    weapons.fireCooldown = 1 / spec.fireRate;
    weapons.triggerFireEffects(camera);
    sound.play(spec.sfx, 0.9, 0.06);

    // Alert nearby zombies to gunshot sound!
    if (!isMultiplayer) {
      zombies.alertWithinRadius(playerPos, spec.noiseRadius);
    }

    // Camera recoil kick
    playerPitch = Math.min(1.42, playerPitch + spec.recoilPitch * (isCrouching ? 0.65 : 1.0));
    playerYaw += (Math.random() - 0.5) * spec.recoilPitch * 0.35;
    screenShake = Math.min(0.18, screenShake + spec.recoilPitch * 0.8);

    // Muzzle world origin for tracers
    muzzleOrigin.set(0.16, -0.1, -0.5).applyMatrix4(camera.matrixWorld);
    const zombieRoots = zombies.getRaycastTargets();
    const spreadBase = weapons.isAds ? spec.adsSpread : spec.spread * (isCrouching ? 0.68 : 1.0);
    const dmgMult = weapons.getDamageMultiplier();

    let anyHit = false;
    let anyHeadshot = false;
    const netHits: Array<{ zombieId: number; isHead: boolean }> = [];
    let lastEndPoint = camera.position.clone().addScaledVector(
      new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion),
      Math.min(50, spec.range)
    );

    for (let p = 0; p < spec.pellets; p++) {
      shootDir.set(
        (Math.random() - 0.5) * spreadBase * 2,
        (Math.random() - 0.5) * spreadBase * 2,
        -1
      ).normalize().applyQuaternion(camera.quaternion);

      raycaster.set(camera.position, shootDir);
      raycaster.far = spec.range;

      // Check world geometry distance first so bullets cannot shoot through solid walls
      const worldHits = raycaster.intersectObjects(world.raycastMeshes, true);
      const wallDist = worldHits.length > 0 ? worldHits[0].distance : spec.range;

      const zHits = raycaster.intersectObjects(zombieRoots, true);
      if (zHits.length > 0 && zHits[0].distance < wallDist) {
        const hit = zHits[0];
        const zId = hit.object.userData.zombieId as number | undefined;
        const isHead = Boolean(hit.object.userData.isHead);
        if (zId) {
          anyHit = true;
          if (isHead) anyHeadshot = true;
          lastEndPoint = hit.point.clone();
          weapons.spawnImpact(hit.point, 'blood');
          if (!spec.isMelee) weapons.spawnTracer(muzzleOrigin, hit.point);

          if (isMultiplayer) {
            zombies.markNetworkHit(zId);
            netHits.push({ zombieId: zId, isHead });
          } else {
            const dmg = spec.damage * dmgMult * (isHead ? spec.headshotMult : 1.0);
            const res = zombies.damageZombie(zId, dmg);
            if (res.killed && res.zombie) {
              onZombieKilled(res.zombie.type, res.zombie.scoreValue, isHead);
            }
          }
        }
      } else if (worldHits.length > 0) {
        const wHit = worldHits[0];
        lastEndPoint = wHit.point.clone();
        const surf = wHit.object.userData.surface === 'metal' ? 'metal' : 'concrete';
        const hitNormal = wHit.face
          ? wHit.face.normal.clone().transformDirection(wHit.object.matrixWorld)
          : undefined;
        weapons.spawnImpact(wHit.point, surf, hitNormal);
        if (!spec.isMelee) weapons.spawnTracer(muzzleOrigin, wHit.point);
      } else if (!spec.isMelee) {
        const farPt = camera.position.clone().addScaledVector(shootDir, Math.min(50, spec.range));
        lastEndPoint = farPt;
        weapons.spawnTracer(muzzleOrigin, farPt);
      }
    }

    if (isMultiplayer) {
      mp.sendWeaponFire(spec.id, rt.upgradeLevel, muzzleOrigin, lastEndPoint, netHits);
    }

    if (anyHit) {
      ui.flashHitmarker(anyHeadshot);
      sound.play(anyHeadshot ? 'headshot_ding' : 'hit_flesh', 0.85, 0.05);
    }

    // Auto-reload when magazine empties
    if (!spec.isMelee && rt.mag === 0 && rt.reserve > 0) {
      if (weapons.startReload()) {
        sound.play('reload', 0.78);
        if (isMultiplayer) mp.sendReload();
      }
    }
  }

  function onZombieKilled(type: ZombieType, baseScore: number, isHeadshot: boolean): void {
    kills++;
    if (isHeadshot) headshots++;
    const pts = isHeadshot ? Math.round(baseScore * 1.5) : baseScore;
    score += pts;
    const label = type.toUpperCase();
    ui.pushKillfeed(
      isHeadshot ? `HEADSHOT ${label} +${pts}` : `ELIMINATED ${label} +${pts}`,
      isHeadshot
    );

    if (mode === 'story') {
      storyStageKills++;
      const m = STORY_MISSIONS[storyStage];
      if (storyStage === 3 && type === 'boss') {
        triggerGameOver(true);
        return;
      }
      if (storyStage < 3 && storyStageReached && storyStageKills >= m.killsNeeded) {
        advanceStoryStage();
      }
    }
  }

  function advanceStoryStage(): void {
    storyStage++;
    score += 500;
    sound.play('pickup', 0.9);
    ui.pushKillfeed(`MISSION COMPLETE! +500`, false);
    if (storyStage >= STORY_MISSIONS.length) {
      triggerGameOver(true);
      return;
    }
    beginWaveOrMission();
  }

  function handleGrenadeExplosion(pos: THREE.Vector3): void {
    sound.play('grenade_explode', 0.98, 0.04);
    screenShake = Math.min(0.32, screenShake + 0.22);

    if (isMultiplayer) {
      mp.sendGrenadeExplode(pos.x, pos.y, pos.z);
      return;
    }

    zombies.alertWithinRadius(pos, 65);
    const blastRadius = 9.5;
    for (const z of [...zombies.zombies]) {
      if (z.dead) continue;
      const d = z.root.position.distanceTo(pos);
      if (d <= blastRadius) {
        const dmg = (1 - d / blastRadius) * 320 + 80;
        const res = zombies.damageZombie(z.id, dmg);
        if (res.killed && res.zombie) {
          onZombieKilled(res.zombie.type, res.zombie.scoreValue, false);
        }
      }
    }
  }

  function getObjectiveInfo(): { kicker: string; text: string; pos: { x: number; z: number } | null } {
    if (mode === 'story') {
      const m = STORY_MISSIONS[Math.min(storyStage, STORY_MISSIONS.length - 1)];
      if (storyStage === 3) {
        const boss = zombies.getActiveBoss();
        return {
          kicker: m.kicker,
          text: m.title,
          pos: boss ? { x: boss.root.position.x, z: boss.root.position.z } : { x: m.x, z: m.z },
        };
      }
      const dist = Math.round(Math.hypot(playerPos.x - m.x, playerPos.z - m.z));
      const rem = Math.max(0, m.killsNeeded - storyStageKills);
      const status = !storyStageReached ? ` (${dist}m away)` : ` (${rem} hostiles left)`;
      return {
        kicker: m.kicker,
        text: `${m.title}${status}`,
        pos: { x: m.x, z: m.z },
      };
    }
    const boss = zombies.getActiveBoss();
    if (boss) {
      return {
        kicker: `WAVE ${wave} · BOSS ALERT`,
        text: 'Eliminate the Apex Behemoth!',
        pos: { x: boss.root.position.x, z: boss.root.position.z },
      };
    }
    return {
      kicker: mode === 'horde' ? 'HORDE RUSH' : 'SURVIVAL',
      text: `Survive Wave ${wave} · Scavenge glowing supply crates`,
      pos: { x: -34, z: -34 },
    };
  }

  // =========================================================================
  // SIMULATION STEP (Deterministic — also callable via window.game.sim(s))
  // =========================================================================
  function stepSimulation(dt: number): void {
    if (screen === 'title') {
      menuCamAngle += dt * 0.14;
      const camX = -2.0 + Math.sin(menuCamAngle) * 5.5;
      const camZ = -2.5 + Math.cos(menuCamAngle) * 3.5;
      camera.position.set(camX, 2.35, camZ);
      camera.lookAt(3.0, 1.45, -16);
      world.update(dt, camera.position);
      zombies.update(dt, camera.position, world, true, {
        onPlayerHit: () => {},
        onZombieSound: () => {},
      });
      return;
    }

    if (screen !== 'playing') return;

    // Poll Hardware Gamepad if connected
    let gpMoveX = 0;
    let gpMoveZ = 0;
    let gpFire = false;
    const pads = navigator.getGamepads?.();
    if (pads) {
      for (const pad of pads) {
        if (!pad) continue;
        if (Math.abs(pad.axes[0] || 0) > 0.18) gpMoveX = pad.axes[0];
        if (Math.abs(pad.axes[1] || 0) > 0.18) gpMoveZ = pad.axes[1];
        if (Math.abs(pad.axes[2] || 0) > 0.18) playerYaw -= pad.axes[2] * dt * 2.4 * currentSettings.sensitivity;
        if (Math.abs(pad.axes[3] || 0) > 0.18) {
          playerPitch = Math.max(-1.42, Math.min(1.42, playerPitch - pad.axes[3] * dt * 1.9 * currentSettings.sensitivity));
        }
        if (pad.buttons[7]?.pressed || pad.buttons[0]?.pressed) gpFire = true;
        break;
      }
    }

    // Keyboard look fallback (ArrowLeft / ArrowRight)
    if (keys.has('ArrowLeft')) playerYaw += dt * 2.1;
    if (keys.has('ArrowRight')) playerYaw -= dt * 2.1;

    const isDownedLocal = isMultiplayer && (playerDowned || playerDead);

    // Movement vector (locked while downed in multiplayer)
    let inputForward = 0;
    let inputRight = 0;
    if (!isDownedLocal) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) inputForward += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) inputForward -= 1;
      if (keys.has('KeyD')) inputRight += 1;
      if (keys.has('KeyA')) inputRight -= 1;
      inputForward -= gpMoveZ;
      inputRight += gpMoveX;
    }

    const len = Math.hypot(inputForward, inputRight);
    if (len > 1) {
      inputForward /= len;
      inputRight /= len;
    }

    isCrouching = isDownedLocal || keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight');
    const wantsSprint = !isDownedLocal && (keys.has('ShiftLeft') || keys.has('ShiftRight')) && inputForward > 0.2 && !isCrouching && !weapons.isAds;
    const isSprinting = wantsSprint && playerStamina > 2;

    if (isSprinting && len > 0.1) {
      playerStamina = Math.max(0, playerStamina - dt * 24);
      if (!isMultiplayer) zombies.alertWithinRadius(playerPos, 18);
    } else {
      playerStamina = Math.min(100, playerStamina + dt * 16);
    }

    const moveSpeed = isCrouching ? 3.2 : isSprinting ? 8.8 : weapons.isAds ? 3.8 : 5.6;
    const fwdX = -Math.sin(playerYaw);
    const fwdZ = -Math.cos(playerYaw);
    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);

    const nextX = playerPos.x + (fwdX * inputForward + rightX * inputRight) * moveSpeed * dt;
    const nextZ = playerPos.z + (fwdZ * inputForward + rightZ * inputRight) * moveSpeed * dt;
    const resolved = world.resolveCircleCollision(nextX, nextZ, 0.52);
    playerPos.x = resolved.x;
    playerPos.z = resolved.z;

    // Jump & Gravity
    const targetEyeY = isDownedLocal ? 0.88 : isCrouching ? 1.08 : 1.72;
    if (!isDownedLocal && keys.has('Space') && isGrounded && !isCrouching) {
      playerVelY = 6.4;
      isGrounded = false;
    }
    if (!isGrounded) {
      playerVelY -= 17.5 * dt;
      playerPos.y += playerVelY * dt;
      if (playerPos.y <= targetEyeY) {
        playerPos.y = targetEyeY;
        playerVelY = 0;
        isGrounded = true;
      }
    } else {
      playerPos.y = THREE.MathUtils.lerp(playerPos.y, targetEyeY, Math.min(1, dt * 14));
    }

    // Footstep audio
    const isMoving = len > 0.15 && isGrounded && !isDownedLocal;
    if (isMoving) {
      footstepTimer -= dt * (isSprinting ? 1.55 : isCrouching ? 0.65 : 1.0);
      if (footstepTimer <= 0) {
        sound.play('footstep', isCrouching ? 0.25 : 0.45, 0.12);
        footstepTimer = 0.44;
      }
    }

    // Camera transform + subtle trauma shake
    screenShake = Math.max(0, screenShake - dt * 1.4);
    const shakeX = (Math.random() - 0.5) * screenShake * 0.22;
    const shakeY = (Math.random() - 0.5) * screenShake * 0.22;
    camera.position.set(playerPos.x + shakeX, playerPos.y + shakeY, playerPos.z);
    camera.rotation.set(playerPitch, playerYaw, isDownedLocal ? 0.18 : 0);

    // Firing (auto weapons or touch fire button KeyJ)
    if (!isDownedLocal && (mouseDown || gpFire || keys.has('KeyJ')) && (weapons.getSpec().auto || weapons.fireCooldown <= 0)) {
      if (weapons.getSpec().auto || keys.has('KeyJ') || gpFire) {
        fireActiveWeapon();
      }
    }

    // Update world, pickups, weapons, and zombies
    world.update(dt, playerPos);
    weapons.rig.visible = !isDownedLocal;
    weapons.update(dt, isMoving, isSprinting, camera, (boomPos) => handleGrenadeExplosion(boomPos));

    // Check supply crate pickups (only when alive & standing)
    if (!isDownedLocal) {
      for (const pk of world.pickups) {
        if (!pk.active) continue;
        if (Math.hypot(playerPos.x - pk.x, playerPos.z - pk.z) < 2.1) {
          pk.active = false;
          pk.respawnTimer = 28;
          sound.play('pickup', 0.85);
          if (pk.type === 'health') {
            playerHp = Math.min(100, playerHp + 45);
            if (isMultiplayer) mp.sendHeal(45);
            ui.pushKillfeed('MEDKIT COLLECTED +45 HP', false);
          } else if (pk.type === 'ammo') {
            weapons.refillAllAmmo();
            ui.pushKillfeed('AMMO & FRAG RESUPPLY', false);
          } else {
            const lvl = weapons.upgradeActiveWeapon();
            ui.pushKillfeed(`${weapons.getSpec().name.toUpperCase()} UPGRADED MK.${lvl}`, false);
          }
        }
      }
    }

    if (isMultiplayer) {
      // Server-authoritative zombie sync + remote player interpolation + revival
      zombies.updateNetworked(dt);
      remotePlayers.update(dt);

      if (isDownedLocal) {
        mp.sendReviveTarget(null);
        if (playerDead) {
          ui.updateReviveBanner({
            visible: true,
            isDownedSelf: true,
            label: 'KIA · WAITING FOR NEXT WAVE OR SQUAD EXTRACTION',
            progress01: 0,
          });
        } else if (playerReviveProgress > 0.02) {
          ui.updateReviveBanner({
            visible: true,
            isDownedSelf: false,
            label: `BEING REVIVED... ${Math.round(playerReviveProgress * 100)}%`,
            progress01: playerReviveProgress,
          });
        } else {
          ui.updateReviveBanner({
            visible: true,
            isDownedSelf: true,
            label: `YOU ARE DOWNED · BLEEDOUT ${Math.ceil(playerBleedout)}s · WAIT FOR TEAMMATE`,
            progress01: playerBleedout / 30,
          });
        }
      } else {
        const downedPeer = remotePlayers.getNearestDownedPeer(playerPos.x, playerPos.z, 3.2);
        if (downedPeer) {
          const holdingE = keys.has('KeyE');
          mp.sendReviveTarget(holdingE ? downedPeer.id : null);
          ui.updateReviveBanner({
            visible: true,
            isDownedSelf: false,
            label: holdingE
              ? `REVIVING ${downedPeer.username.toUpperCase()}... ${Math.round(downedPeer.reviveProgress * 100)}%`
              : `HOLD [E] TO REVIVE ${downedPeer.username.toUpperCase()} (${Math.ceil(downedPeer.bleedout)}s)`,
            progress01: downedPeer.reviveProgress,
          });
        } else {
          mp.sendReviveTarget(null);
          ui.updateReviveBanner({ visible: false });
        }
      }

      mp.sendPose({
        x: playerPos.x,
        y: playerPos.y,
        z: playerPos.z,
        yaw: playerYaw,
        pitch: playerPitch,
        crouch: isCrouching,
        sprint: isSprinting,
        weapon: weapons.activeId,
        hp: playerHp,
        downed: playerDowned,
      });
    } else {
      // Single-player Story proximity check
      if (mode === 'story' && storyStage < 3) {
        const m = STORY_MISSIONS[storyStage];
        if (!storyStageReached && Math.hypot(playerPos.x - m.x, playerPos.z - m.z) < 13) {
          storyStageReached = true;
          zombies.alertWithinRadius(playerPos, 35);
          ui.pushKillfeed(`REACHED ${m.kicker} — CLEAR AREA`, false);
          if (storyStageKills >= m.killsNeeded) {
            advanceStoryStage();
          }
        }
      }

      // Single-player Wave spawning director (Survival & Horde)
      if (mode !== 'story') {
        if (wavePendingSpawns > 0) {
          spawnTimer -= dt;
          const maxActive = mode === 'horde' ? 22 : 16;
          if (spawnTimer <= 0 && zombies.getAliveCount() < maxActive) {
            spawnOneZombieForWave();
            wavePendingSpawns--;
            spawnTimer = mode === 'horde' ? 0.65 : 1.15;
          }
        } else if (zombies.getAliveCount() === 0) {
          waveClearDelay += dt;
          if (waveClearDelay >= 2.4) {
            waveClearDelay = 0;
            wave++;
            score += 250 * wave;
            playerHp = Math.min(100, playerHp + 20);
            weapons.refillAllAmmo();
            sound.play('pickup', 0.85);
            ui.pushKillfeed(`WAVE ${wave} INCOMING!`, false);
            beginWaveOrMission();
            const snap = buildSaveSnapshot();
            if (snap) void persistRunSave(snap);
          }
        }
      }

      // Single-player Zombies AI
      zombies.update(dt, playerPos, world, false, {
        onPlayerHit: (dmg, isBossSlam) => {
          if (screen !== 'playing') return;
          playerHp = Math.max(0, playerHp - dmg);
          ui.flashDamage(dmg);
          screenShake = Math.min(0.35, screenShake + (isBossSlam ? 0.28 : 0.14));
          sound.play('player_hurt', 0.9, 0.08);
          if (playerHp <= 0) {
            triggerGameOver(false);
          }
        },
        onZombieSound: (key, dist) => {
          sound.playSpatial(key, dist);
        },
      });
    }

    // Update HUD & Prompt
    const obj = getObjectiveInfo();
    ui.setPrompt(
      !pointerLocked && !window.matchMedia('(pointer: coarse)').matches
        ? 'Click viewport to lock mouse aim · [ESC] Pause'
        : null
    );
    ui.updateHud(dt, {
      hp: playerHp,
      stamina: playerStamina,
      crouching: isCrouching,
      sprinting: isSprinting,
      grenades: weapons.grenades,
      kills,
      wave,
      hostiles: zombies.getAliveCount() + (isMultiplayer ? mpPendingSpawns : wavePendingSpawns),
      score,
      envLabel: world.getEnvLabel(),
      objectiveKicker: isMultiplayer ? `CO-OP WAVE ${wave}` : obj.kicker,
      objectiveText: isMultiplayer ? 'Hold the quarantine sector · Hold [E] to revive downed squadmates' : obj.text,
      weapon: weapons.getSpec(),
      mag: weapons.getRuntime().mag,
      reserve: weapons.getRuntime().reserve,
      upgradeLevel: weapons.getRuntime().upgradeLevel,
      isReloading: weapons.isReloading,
      isScoped: weapons.isSniperScoped(),
      boss: zombies.getActiveBoss(),
      playerX: playerPos.x,
      playerZ: playerPos.z,
      playerYaw,
      zombies: zombies.zombies,
      pickups: world.pickups,
      landmarks: world.landmarks,
      objectivePos: obj.pos,
      remotePeers: isMultiplayer ? remotePlayers.getMinimapPeers() : [],
    });

    syncWindowState();
  }

  // =========================================================================
  // INPUT LISTENERS
  // =========================================================================
  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === canvas;
  });

  window.addEventListener('mousemove', (e) => {
    if (screen !== 'playing') return;
    if (pointerLocked) {
      const sens = 0.0022 * currentSettings.sensitivity;
      playerYaw -= e.movementX * sens;
      playerPitch = Math.max(-1.42, Math.min(1.42, playerPitch - e.movementY * sens));
    } else if (dragLookActive) {
      const dx = e.clientX - lastDragX;
      const dy = e.clientY - lastDragY;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
      const sens = 0.004 * currentSettings.sensitivity;
      playerYaw -= dx * sens;
      playerPitch = Math.max(-1.42, Math.min(1.42, playerPitch - dy * sens));
    }
  });

  canvas.addEventListener('mousedown', (e) => {
    if (screen !== 'playing') return;
    ensureAudioUnlock();
    if (!pointerLocked) {
      requestLock();
      dragLookActive = true;
      lastDragX = e.clientX;
      lastDragY = e.clientY;
    }
    if (isMultiplayer && (playerDowned || playerDead)) return;
    if (e.button === 0) {
      mouseDown = true;
      fireActiveWeapon();
    } else if (e.button === 2) {
      weapons.isAds = true;
    }
  });

  window.addEventListener('mouseup', (e) => {
    dragLookActive = false;
    if (e.button === 0) mouseDown = false;
    if (e.button === 2) weapons.isAds = false;
  });

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.addEventListener('wheel', (e) => {
    if (screen !== 'playing') return;
    if (isMultiplayer && (playerDowned || playerDead)) return;
    const cur = weapons.getSpec().slot;
    weapons.switchSlot(cur + (e.deltaY > 0 ? 1 : -1));
  });

  window.addEventListener('keydown', (e) => {
    const tag = (document.activeElement?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
      return;
    }
    keys.add(e.code);
    if (e.code === 'Escape') {
      if (screen === 'playing') pauseGame();
      else if (screen === 'paused') resumeGame();
      return;
    }
    if (screen !== 'playing') return;
    if (isMultiplayer && (playerDowned || playerDead)) return;

    if (e.code === 'KeyR') {
      if (weapons.startReload()) {
        sound.play('reload', 0.8);
        if (isMultiplayer) mp.sendReload();
      }
    } else if (e.code === 'KeyG') {
      const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const orig = camera.position.clone().addScaledVector(dir, 0.7);
      if (weapons.throwGrenade(orig, dir)) {
        sound.play('knife_swing', 0.7);
      }
    } else if (e.code === 'KeyV' || e.code === 'KeyF') {
      weapons.switchWeapon('knife');
      fireActiveWeapon();
    } else if (e.code === 'KeyQ') {
      weapons.switchSlot(weapons.getSpec().slot + 1);
    } else if (e.code.startsWith('Digit')) {
      const n = Number(e.code.replace('Digit', ''));
      if (n >= 1 && n <= WEAPON_LIST.length) {
        weapons.switchSlot(n - 1);
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
  });

  // Resize & WebGL context recovery
  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
    bloomPass.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
  };
  window.addEventListener('resize', onResize);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'playing') {
      pauseGame();
    }
  });

  // =========================================================================
  // WINDOW.GAME DETERMINISTIC PLAYTEST HANDLE
  // =========================================================================
  const stateSnapshot: GameStateSnapshot = {
    screen: 'title',
    mode: 'survival',
    score: 0,
    lives: 1,
    wave: 1,
    kills: 0,
    headshots: 0,
    hostiles: 0,
    storyStage: 0,
    objective: 'Survive the infected horde',
    player: {
      x: 0,
      y: 1.72,
      z: 12,
      hp: 100,
      stamina: 100,
      weapon: 'rifle',
      ammo: 30,
      reserve: 180,
      grenades: 3,
    },
  };

  function syncWindowState(): void {
    stateSnapshot.screen = screen;
    stateSnapshot.mode = mode;
    stateSnapshot.score = score;
    stateSnapshot.lives = playerHp > 0 ? 1 : 0;
    stateSnapshot.wave = wave;
    stateSnapshot.kills = kills;
    stateSnapshot.headshots = headshots;
    stateSnapshot.hostiles = zombies.getAliveCount() + wavePendingSpawns;
    stateSnapshot.storyStage = storyStage;
    stateSnapshot.objective = getObjectiveInfo().text;
    stateSnapshot.player.x = Math.round(playerPos.x * 100) / 100;
    stateSnapshot.player.y = Math.round(playerPos.y * 100) / 100;
    stateSnapshot.player.z = Math.round(playerPos.z * 100) / 100;
    stateSnapshot.player.hp = Math.round(playerHp);
    stateSnapshot.player.stamina = Math.round(playerStamina);
    stateSnapshot.player.weapon = weapons.activeId;
    stateSnapshot.player.ammo = weapons.getRuntime().mag;
    stateSnapshot.player.reserve = weapons.getRuntime().reserve;
    stateSnapshot.player.grenades = weapons.grenades;
  }

  window.game = {
    state: stateSnapshot,
    sim(seconds: number) {
      const steps = Math.max(1, Math.round(seconds * 60));
      const dt = seconds / steps;
      for (let i = 0; i < steps; i++) {
        stepSimulation(Math.min(dt, 0.05));
      }
      syncWindowState();
    },
    pause() {
      pauseGame();
      syncWindowState();
    },
    resume() {
      resumeGame();
      syncWindowState();
    },
    start(m?: GameMode) {
      startNewGame(m ?? mode);
      syncWindowState();
    },
    teleportToObjective() {
      const obj = getObjectiveInfo();
      if (obj.pos) {
        const res = world.resolveCircleCollision(obj.pos.x, obj.pos.z + 5, 0.6);
        playerPos.x = res.x;
        playerPos.z = res.z;
        syncWindowState();
      }
    },
  };

  // =========================================================================
  // MAIN RENDER LOOP (THREE.Timer)
  // =========================================================================
  const timer = new THREE.Timer();
  function animate(now: number): void {
    requestAnimationFrame(animate);
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.05);
    stepSimulation(dt);
    composer.render();
  }
  requestAnimationFrame(animate);
}

void bootstrap();
