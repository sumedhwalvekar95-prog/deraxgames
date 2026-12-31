import type { GameMode, WeaponId, ZombieType } from './types';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface PlayerPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  sprint: boolean;
  weapon: WeaponId;
  hp: number;
  downed: boolean;
}

export interface RoomPlayerInfo {
  id: string;
  username: string;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  slotIndex: number;
}

export interface RoomStatePayload {
  code: string;
  mode: GameMode;
  started: boolean;
  maxPlayers: number;
  minPlayers: number;
  players: RoomPlayerInfo[];
}

export interface MatchStartedPayload {
  code: string;
  mode: GameMode;
  spawns: Record<string, { x: number; z: number; yaw: number }>;
  players: RoomPlayerInfo[];
}

export interface RemotePoseEntry {
  id: string;
  username: string;
  pose: PlayerPose;
}

export interface PlayerLeftPayload {
  playerId: string;
  username: string;
  reason: 'left' | 'disconnected';
  newHostId: string | null;
  newHostName: string | null;
}

export interface NetZombieState {
  id: number;
  type: ZombieType;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  attacking: boolean;
  dead: boolean;
}

export interface ZombiesSnapshotPayload {
  wave: number;
  pendingSpawns: number;
  teamScore: number;
  zombies: NetZombieState[];
}

export interface SquadMemberState {
  id: string;
  username: string;
  slotIndex: number;
  hp: number;
  downed: boolean;
  dead: boolean;
  bleedout: number;
  reviveProgress: number; // 0..1
  kills: number;
  headshots: number;
  revives: number;
  score: number;
}

export interface SquadUpdatePayload {
  wave: number;
  teamScore: number;
  members: SquadMemberState[];
}

export interface PlayerHealthPayload {
  playerId: string;
  username: string;
  hp: number;
  downed: boolean;
  dead: boolean;
  bleedout: number;
  damage: number;
  attackerType: ZombieType;
  isBossSlam: boolean;
}

export interface ZombieKilledPayload {
  zombieId: number;
  zombieType: ZombieType;
  killerId: string;
  killerName: string;
  isHeadshot: boolean;
  points: number;
  teamScore: number;
}

export interface RemoteFirePayload {
  playerId: string;
  weapon: WeaponId;
  origin: { x: number; y: number; z: number };
  hitPoint: { x: number; y: number; z: number };
}

export interface RemoteGrenadePayload {
  playerId: string;
  x: number;
  y: number;
  z: number;
}

export interface PlayerRevivedPayload {
  targetId: string;
  targetName: string;
  reviverId: string;
  reviverName: string;
  hp: number;
}

export interface WaveStartedPayload {
  wave: number;
  teamScore: number;
}

export interface MatchOverPayload {
  code: string;
  mode: GameMode;
  wave: number;
  survivalSeconds: number;
  totalKills: number;
  teamScore: number;
  players: SquadMemberState[];
}

export interface NetCallbacks {
  onStatusChange: (status: ConnectionStatus, detail?: string) => void;
  onRoomState: (state: RoomStatePayload | null) => void;
  onMatchStarted: (payload: MatchStartedPayload) => void;
  onRemotePoses: (peers: RemotePoseEntry[]) => void;
  onPlayerLeft: (payload: PlayerLeftPayload) => void;
  onZombiesSnapshot: (payload: ZombiesSnapshotPayload) => void;
  onSquadUpdate: (payload: SquadUpdatePayload) => void;
  onPlayerHealth: (payload: PlayerHealthPayload) => void;
  onZombieKilled: (payload: ZombieKilledPayload) => void;
  onRemoteFire: (payload: RemoteFirePayload) => void;
  onRemoteGrenade: (payload: RemoteGrenadePayload) => void;
  onRemoteReload: (playerId: string) => void;
  onPlayerRevived: (payload: PlayerRevivedPayload) => void;
  onWaveStarted: (payload: WaveStartedPayload) => void;
  onMatchOver: (payload: MatchOverPayload) => void;
  onReturnedToLobby: () => void;
  onError: (message: string) => void;
}

const DEFAULT_SERVER_URL = 'ws://localhost:8080';
const STORAGE_URL_KEY = 'deadfall_mp_server_url';
const STORAGE_USER_KEY = 'deadfall_mp_username';
const POSE_SEND_INTERVAL_MS = 50; // ~20 Hz

export function loadSavedServerUrl(): string {
  try {
    const val = localStorage.getItem(STORAGE_URL_KEY);
    if (val && val.trim().length > 0) return val.trim();
  } catch {
    // Ignore storage errors in restricted iframes
  }
  return DEFAULT_SERVER_URL;
}

export function saveServerUrl(url: string): void {
  try {
    localStorage.setItem(STORAGE_URL_KEY, url.trim());
  } catch {
    // Ignore
  }
}

export function loadSavedUsername(): string {
  try {
    const val = localStorage.getItem(STORAGE_USER_KEY);
    if (val && val.trim().length > 0) return val.trim();
  } catch {
    // Ignore
  }
  const suffix = String(Math.floor(10 + Math.random() * 90));
  return `OPERATOR-${suffix}`;
}

export function saveUsername(name: string): void {
  try {
    localStorage.setItem(STORAGE_USER_KEY, name.trim());
  } catch {
    // Ignore
  }
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private status: ConnectionStatus = 'disconnected';
  private serverUrl = loadSavedServerUrl();
  private playerId: string | null = null;
  private roomState: RoomStatePayload | null = null;
  private pendingAction: (() => void) | null = null;
  private connectTimeout: number | null = null;
  private lastPoseSentAt = 0;
  private lastReviveSentTarget: string | null = null;

  constructor(private callbacks: NetCallbacks) {}

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public getPlayerId(): string | null {
    return this.playerId;
  }

  public getRoomState(): RoomStatePayload | null {
    return this.roomState;
  }

  public isInMatch(): boolean {
    return Boolean(this.roomState?.started && this.status === 'connected');
  }

  public isHost(): boolean {
    if (!this.roomState || !this.playerId) return false;
    return this.roomState.players.some((p) => p.id === this.playerId && p.isHost);
  }

  public isLocalReady(): boolean {
    if (!this.roomState || !this.playerId) return false;
    return this.roomState.players.some((p) => p.id === this.playerId && p.ready);
  }

  private setStatus(next: ConnectionStatus, detail?: string): void {
    this.status = next;
    this.callbacks.onStatusChange(next, detail);
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeout !== null) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
  }

  private sendRaw(payload: unknown): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  public connect(url: string, onOpenAction?: () => void): void {
    const trimmed = url.trim() || DEFAULT_SERVER_URL;
    if (!trimmed.startsWith('ws://') && !trimmed.startsWith('wss://')) {
      this.setStatus('error', 'Server URL must start with ws:// or wss://');
      this.callbacks.onError('Server URL must start with ws:// or wss://');
      return;
    }

    saveServerUrl(trimmed);

    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.serverUrl === trimmed) {
      if (onOpenAction) onOpenAction();
      return;
    }

    this.disconnect(false);
    this.serverUrl = trimmed;
    this.pendingAction = onOpenAction ?? null;
    this.setStatus('connecting', `Connecting to ${trimmed}...`);

    let socket: WebSocket;
    try {
      socket = new WebSocket(trimmed);
    } catch {
      this.setStatus('error', `Invalid WebSocket URL: ${trimmed}`);
      this.callbacks.onError(`Could not open WebSocket to ${trimmed}.`);
      this.pendingAction = null;
      return;
    }

    this.ws = socket;
    this.connectTimeout = window.setTimeout(() => {
      if (this.ws === socket && socket.readyState !== WebSocket.OPEN) {
        socket.close();
        this.ws = null;
        this.pendingAction = null;
        this.setStatus('error', 'Connection timed out');
        this.callbacks.onError(`Connection timed out (${trimmed}). Ensure the multiplayer server is running.`);
      }
    }, 5000);

    socket.addEventListener('open', () => {
      if (this.ws !== socket) return;
      this.clearConnectTimeout();
      this.setStatus('connected', `Connected to ${trimmed}`);
      const action = this.pendingAction;
      this.pendingAction = null;
      if (action) action();
    });

    socket.addEventListener('message', (ev) => {
      if (this.ws !== socket) return;
      this.handleMessage(String(ev.data));
    });

    socket.addEventListener('error', () => {
      if (this.ws !== socket) return;
      this.clearConnectTimeout();
      this.pendingAction = null;
      this.setStatus('error', `Connection failed`);
      this.callbacks.onError(`Unable to connect to ${trimmed}. Start the server with "cd server && npm start".`);
    });

    socket.addEventListener('close', () => {
      if (this.ws !== socket) return;
      this.clearConnectTimeout();
      this.ws = null;
      this.pendingAction = null;
      const wasInRoom = this.roomState !== null;
      this.roomState = null;
      this.playerId = null;
      this.lastReviveSentTarget = null;
      this.callbacks.onRoomState(null);
      if (this.status !== 'error') {
        this.setStatus('disconnected', wasInRoom ? 'Disconnected from server' : 'Disconnected');
      }
      if (wasInRoom) {
        this.callbacks.onError('Connection to multiplayer server was lost.');
      }
    });
  }

  public disconnect(notifyStatus = true): void {
    this.clearConnectTimeout();
    this.pendingAction = null;
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // Ignore close errors
      }
    }
    this.roomState = null;
    this.playerId = null;
    this.lastReviveSentTarget = null;
    this.callbacks.onRoomState(null);
    if (notifyStatus) {
      this.setStatus('disconnected', 'Disconnected');
    }
  }

  public createRoom(serverUrl: string, username: string, mode: GameMode): void {
    const cleanName = username.trim() || 'OPERATOR';
    saveUsername(cleanName);
    this.connect(serverUrl, () => {
      this.sendRaw({ type: 'create_room', username: cleanName, mode });
    });
  }

  public joinRoom(serverUrl: string, code: string, username: string): void {
    const cleanCode = code.trim().toUpperCase();
    if (cleanCode.length !== 6) {
      this.callbacks.onError('Enter a valid 6-character room code.');
      return;
    }
    const cleanName = username.trim() || 'OPERATOR';
    saveUsername(cleanName);
    this.connect(serverUrl, () => {
      this.sendRaw({ type: 'join_room', code: cleanCode, username: cleanName });
    });
  }

  public toggleReady(): void {
    this.sendRaw({ type: 'toggle_ready' });
  }

  public startMatch(): void {
    this.sendRaw({ type: 'start_match' });
  }

  public leaveRoom(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw({ type: 'leave_room' });
    }
    this.roomState = null;
    this.lastReviveSentTarget = null;
    this.callbacks.onRoomState(null);
  }

  public sendReturnToLobby(): void {
    this.sendRaw({ type: 'return_to_lobby' });
  }

  public sendPose(pose: PlayerPose, force = false): void {
    if (!this.isInMatch()) return;
    const now = performance.now();
    if (!force && now - this.lastPoseSentAt < POSE_SEND_INTERVAL_MS) return;
    this.lastPoseSentAt = now;
    this.sendRaw({
      type: 'player_pose',
      pose: {
        x: Math.round(pose.x * 1000) / 1000,
        y: Math.round(pose.y * 1000) / 1000,
        z: Math.round(pose.z * 1000) / 1000,
        yaw: Math.round(pose.yaw * 1000) / 1000,
        pitch: Math.round(pose.pitch * 1000) / 1000,
        crouch: pose.crouch,
        sprint: pose.sprint,
        weapon: pose.weapon,
        hp: Math.round(pose.hp),
        downed: pose.downed,
      },
    });
  }

  public sendWeaponFire(
    weapon: WeaponId,
    upgradeLevel: number,
    origin: { x: number; y: number; z: number },
    hitPoint: { x: number; y: number; z: number },
    hits: Array<{ zombieId: number; isHead: boolean }>
  ): void {
    if (!this.isInMatch()) return;
    this.sendRaw({
      type: 'weapon_fire',
      weapon,
      upgradeLevel,
      origin: {
        x: Math.round(origin.x * 100) / 100,
        y: Math.round(origin.y * 100) / 100,
        z: Math.round(origin.z * 100) / 100,
      },
      hitPoint: {
        x: Math.round(hitPoint.x * 100) / 100,
        y: Math.round(hitPoint.y * 100) / 100,
        z: Math.round(hitPoint.z * 100) / 100,
      },
      hits,
    });
  }

  public sendGrenadeExplode(x: number, y: number, z: number): void {
    if (!this.isInMatch()) return;
    this.sendRaw({
      type: 'grenade_explode',
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      z: Math.round(z * 100) / 100,
    });
  }

  public sendReload(): void {
    if (!this.isInMatch()) return;
    this.sendRaw({ type: 'player_reload' });
  }

  public sendHeal(amount: number): void {
    if (!this.isInMatch()) return;
    this.sendRaw({ type: 'player_heal', amount });
  }

  public sendReviveTarget(targetId: string | null): void {
    if (!this.isInMatch()) return;
    if (this.lastReviveSentTarget === targetId) return;
    this.lastReviveSentTarget = targetId;
    this.sendRaw({ type: 'revive_action', targetId });
  }

  private handleMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'welcome':
        if (typeof msg.playerId === 'string') {
          this.playerId = msg.playerId;
        }
        break;

      case 'room_joined':
        if (typeof msg.playerId === 'string') {
          this.playerId = msg.playerId;
        }
        break;

      case 'room_state': {
        const state: RoomStatePayload = {
          code: String(msg.code ?? ''),
          mode: (msg.mode === 'story' || msg.mode === 'horde' ? msg.mode : 'survival') as GameMode,
          started: Boolean(msg.started),
          maxPlayers: Number(msg.maxPlayers ?? 4),
          minPlayers: Number(msg.minPlayers ?? 2),
          players: Array.isArray(msg.players) ? (msg.players as RoomPlayerInfo[]) : [],
        };
        this.roomState = state;
        this.callbacks.onRoomState(state);
        break;
      }

      case 'room_left':
        this.roomState = null;
        this.lastReviveSentTarget = null;
        this.callbacks.onRoomState(null);
        break;

      case 'match_started': {
        this.lastReviveSentTarget = null;
        const payload: MatchStartedPayload = {
          code: String(msg.code ?? ''),
          mode: (msg.mode === 'story' || msg.mode === 'horde' ? msg.mode : 'survival') as GameMode,
          spawns: (msg.spawns ?? {}) as Record<string, { x: number; z: number; yaw: number }>,
          players: Array.isArray(msg.players) ? (msg.players as RoomPlayerInfo[]) : [],
        };
        this.callbacks.onMatchStarted(payload);
        break;
      }

      case 'poses_update': {
        if (Array.isArray(msg.peers)) {
          this.callbacks.onRemotePoses(msg.peers as RemotePoseEntry[]);
        }
        break;
      }

      case 'zombies_snapshot': {
        this.callbacks.onZombiesSnapshot({
          wave: Number(msg.wave ?? 1),
          pendingSpawns: Number(msg.pendingSpawns ?? 0),
          teamScore: Number(msg.teamScore ?? 0),
          zombies: Array.isArray(msg.zombies) ? (msg.zombies as NetZombieState[]) : [],
        });
        break;
      }

      case 'squad_update': {
        this.callbacks.onSquadUpdate({
          wave: Number(msg.wave ?? 1),
          teamScore: Number(msg.teamScore ?? 0),
          members: Array.isArray(msg.members) ? (msg.members as SquadMemberState[]) : [],
        });
        break;
      }

      case 'player_health': {
        this.callbacks.onPlayerHealth({
          playerId: String(msg.playerId ?? ''),
          username: String(msg.username ?? 'OPERATOR'),
          hp: Number(msg.hp ?? 0),
          downed: Boolean(msg.downed),
          dead: Boolean(msg.dead),
          bleedout: Number(msg.bleedout ?? 0),
          damage: Number(msg.damage ?? 0),
          attackerType: (msg.attackerType ?? 'walker') as ZombieType,
          isBossSlam: Boolean(msg.isBossSlam),
        });
        break;
      }

      case 'zombie_killed': {
        this.callbacks.onZombieKilled({
          zombieId: Number(msg.zombieId ?? 0),
          zombieType: (msg.zombieType ?? 'walker') as ZombieType,
          killerId: String(msg.killerId ?? ''),
          killerName: String(msg.killerName ?? 'OPERATOR'),
          isHeadshot: Boolean(msg.isHeadshot),
          points: Number(msg.points ?? 0),
          teamScore: Number(msg.teamScore ?? 0),
        });
        break;
      }

      case 'remote_fire': {
        if (msg.origin && msg.hitPoint) {
          this.callbacks.onRemoteFire({
            playerId: String(msg.playerId ?? ''),
            weapon: (msg.weapon ?? 'rifle') as WeaponId,
            origin: msg.origin as { x: number; y: number; z: number },
            hitPoint: msg.hitPoint as { x: number; y: number; z: number },
          });
        }
        break;
      }

      case 'remote_grenade': {
        this.callbacks.onRemoteGrenade({
          playerId: String(msg.playerId ?? ''),
          x: Number(msg.x ?? 0),
          y: Number(msg.y ?? 0),
          z: Number(msg.z ?? 0),
        });
        break;
      }

      case 'remote_reload': {
        this.callbacks.onRemoteReload(String(msg.playerId ?? ''));
        break;
      }

      case 'player_revived': {
        this.callbacks.onPlayerRevived({
          targetId: String(msg.targetId ?? ''),
          targetName: String(msg.targetName ?? 'OPERATOR'),
          reviverId: String(msg.reviverId ?? ''),
          reviverName: String(msg.reviverName ?? 'OPERATOR'),
          hp: Number(msg.hp ?? 50),
        });
        break;
      }

      case 'wave_started': {
        this.callbacks.onWaveStarted({
          wave: Number(msg.wave ?? 1),
          teamScore: Number(msg.teamScore ?? 0),
        });
        break;
      }

      case 'match_over': {
        this.callbacks.onMatchOver({
          code: String(msg.code ?? ''),
          mode: (msg.mode === 'story' || msg.mode === 'horde' ? msg.mode : 'survival') as GameMode,
          wave: Number(msg.wave ?? 1),
          survivalSeconds: Number(msg.survivalSeconds ?? 0),
          totalKills: Number(msg.totalKills ?? 0),
          teamScore: Number(msg.teamScore ?? 0),
          players: Array.isArray(msg.players) ? (msg.players as SquadMemberState[]) : [],
        });
        break;
      }

      case 'returned_to_lobby': {
        this.lastReviveSentTarget = null;
        this.callbacks.onReturnedToLobby();
        break;
      }

      case 'player_left': {
        const payload: PlayerLeftPayload = {
          playerId: String(msg.playerId ?? ''),
          username: String(msg.username ?? 'OPERATOR'),
          reason: msg.reason === 'disconnected' ? 'disconnected' : 'left',
          newHostId: typeof msg.newHostId === 'string' ? msg.newHostId : null,
          newHostName: typeof msg.newHostName === 'string' ? msg.newHostName : null,
        };
        this.callbacks.onPlayerLeft(payload);
        break;
      }

      case 'error': {
        const text = typeof msg.message === 'string' ? msg.message : 'Server error';
        this.callbacks.onError(text);
        break;
      }
    }
  }
}
