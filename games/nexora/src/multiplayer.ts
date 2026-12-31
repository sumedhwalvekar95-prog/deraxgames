import { createColyseusClient, type ColyseusClientLike, type ColyseusRoomLike } from './colyseusSdk';
import { HEROES } from './heroes';
import type { RemotePlayerState } from './remotePlayer';
import type { HeroId, MpCategory, MpFormat, TeamId } from './types';

export const COLYSEUS_SERVER_URL = 'https://nexora-multiplayer-production.up.railway.app';
export const COLYSEUS_ROOM_NAME = 'my_room';
const MAX_RECONNECT_ATTEMPTS = 3;

export type MultiplayerStatus = 'idle' | 'connecting' | 'connected' | 'in_match' | 'reconnecting' | 'error';

export function getFormatMaxClients(format: MpFormat): number {
  switch (format) {
    case '1v1':
      return 2;
    case '2v2':
      return 4;
    case '3v3':
      return 6;
    case 'ffa':
      return 6;
    case 'solo':
      return 1;
    case 'coop2':
      return 2;
    case 'coop3':
      return 3;
    case 'coop4':
      return 4;
  }
}

export function isTeamFormat(format: MpFormat): boolean {
  return format === '1v1' || format === '2v2' || format === '3v3';
}

export function getFormatLabel(format: MpFormat): string {
  switch (format) {
    case '1v1':
      return '1v1 DUEL';
    case '2v2':
      return '2v2 TEAM';
    case '3v3':
      return '3v3 SQUAD';
    case 'ffa':
      return 'FREE FOR ALL';
    case 'solo':
      return 'SOLO CO-OP';
    case 'coop2':
      return '2P CO-OP';
    case 'coop3':
      return '3P CO-OP';
    case 'coop4':
      return '4P CO-OP';
  }
}

export interface LobbySnapshot {
  status: MultiplayerStatus;
  endpoint: string;
  roomId: string | null;
  roomName: string | null;
  sessionId: string | null;
  hostId: string | null;
  isHost: boolean;
  localReady: boolean;
  category: MpCategory;
  format: MpFormat;
  localTeam: TeamId;
  isPrivate: boolean;
  canRetry: boolean;
  maxClients: number;
  reconnectAttempt: number;
  reconnectMaxAttempts: number;
  errorMessage: string | null;
  players: RemotePlayerState[];
}

export interface RemoteShootEvent {
  sessionId: string;
  ox: number;
  oy: number;
  oz: number;
  hx: number;
  hy: number;
  hz: number;
  weaponSlot: 1 | 2;
  tracerColor: number;
  hero: HeroId;
}

export interface RemoteAbilityEvent {
  sessionId: string;
  hero: HeroId;
  slot: 1 | 2 | 3;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  tx?: number;
  ty?: number;
  tz?: number;
}

export interface RemoteDamageEvent {
  attackerId: string;
  targetId: string;
  amount: number;
  isCrit: boolean;
  hp?: number;
}

export interface RemoteKillEvent {
  killerId: string;
  killerName: string;
  victimId: string;
  victimName: string;
}

export interface RemoteReviveEvent {
  reviverId: string;
  reviverName: string;
  targetId: string;
}

export interface CoopSyncEvent {
  wave: number;
  teamScore: number;
}

export interface MatchStartPayload {
  category?: MpCategory;
  format?: MpFormat;
  timeRemaining?: number;
  targetKills?: number;
  spawnIndex?: number;
}

export interface MatchEndPayload {
  winnerId?: string;
  winnerName?: string;
  winnerTeam?: TeamId;
  victory?: boolean;
}

export interface MultiplayerCallbacks {
  onLobbyUpdate: (snapshot: LobbySnapshot) => void;
  onMatchStart: (payload: MatchStartPayload) => void;
  onMatchEnd: (payload: MatchEndPayload) => void;
  onRemotePlayersSync: (players: Map<string, RemotePlayerState>) => void;
  onRemoteShoot: (ev: RemoteShootEvent) => void;
  onRemoteAbility: (ev: RemoteAbilityEvent) => void;
  onIncomingDamage: (ev: RemoteDamageEvent) => void;
  onKillFeed: (ev: RemoteKillEvent) => void;
  onRemoteRevive?: (ev: RemoteReviveEvent) => void;
  onCoopSync?: (ev: CoopSyncEvent) => void;
  onDisconnected: (reason: string) => void;
  onReconnecting?: (attempt: number, maxAttempts: number) => void;
  onReconnected?: () => void;
  onRoomError?: (code: number, message: string) => void;
}

function asHeroId(v: unknown): HeroId {
  if (typeof v === 'string' && v in HEROES) return v as HeroId;
  return 'volt';
}

function asTeamId(v: unknown, fallback: TeamId): TeamId {
  if (v === 'blue' || v === 'red' || v === 'ffa' || v === 'coop') return v;
  return fallback;
}

function asCategory(v: unknown, fallback: MpCategory): MpCategory {
  if (v === 'pvp' || v === 'coop') return v;
  return fallback;
}

function asFormat(v: unknown, fallback: MpFormat): MpFormat {
  if (
    v === '1v1' ||
    v === '2v2' ||
    v === '3v3' ||
    v === 'ffa' ||
    v === 'solo' ||
    v === 'coop2' ||
    v === 'coop3' ||
    v === 'coop4'
  ) {
    return v;
  }
  return fallback;
}

function asNum(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asStr(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim().length > 0 ? v : fallback;
}

interface LastConnectAction {
  method: 'joinOrCreate' | 'create' | 'joinById';
  roomNameOrId: string;
  name: string;
  hero: HeroId;
  isPrivate: boolean;
}

export class MultiplayerManager {
  public readonly endpoint: string;
  private client: ColyseusClientLike;
  private room: ColyseusRoomLike | null = null;
  private cb: MultiplayerCallbacks;

  private status: MultiplayerStatus = 'idle';
  private errorMessage: string | null = null;
  private localName = 'OPERATIVE';
  private localHero: HeroId = 'volt';
  private localReady = false;
  private category: MpCategory = 'pvp';
  private format: MpFormat = '2v2';
  private localTeam: TeamId = 'blue';
  private isPrivate = false;
  private hostId: string | null = null;
  private maxClients = 4;
  private matchStarted = false;
  private manualLeave = false;
  private lastReconnectionToken: string | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private lastAction: LastConnectAction | null = null;

  private players = new Map<string, RemotePlayerState>();
  private lastMoveSendTime = 0;

  constructor(callbacks: MultiplayerCallbacks, endpoint = COLYSEUS_SERVER_URL) {
    this.endpoint = endpoint;
    this.cb = callbacks;
    this.client = createColyseusClient(endpoint);
  }

  public isConnected(): boolean {
    return this.room !== null && (this.status === 'connected' || this.status === 'in_match');
  }

  public isInMatch(): boolean {
    return this.room !== null && this.matchStarted;
  }

  public getSessionId(): string | null {
    return this.room?.sessionId ?? null;
  }

  public getRoomId(): string | null {
    return this.room?.roomId ?? null;
  }

  public getCategory(): MpCategory {
    return this.category;
  }

  public getFormat(): MpFormat {
    return this.format;
  }

  public getLocalTeam(): TeamId {
    return this.localTeam;
  }

  public getPlayers(): Map<string, RemotePlayerState> {
    return this.players;
  }

  public getLocalSpawnIndex(): number {
    if (!this.room) return 0;
    const ids = Array.from(this.players.keys()).sort();
    const idx = ids.indexOf(this.room.sessionId);
    return idx >= 0 ? idx : 0;
  }

  public setMode(category: MpCategory, format: MpFormat): void {
    this.category = category;
    this.format = format;
    this.maxClients = getFormatMaxClients(format);
    if (category === 'coop') {
      this.localTeam = 'coop';
    } else if (format === 'ffa') {
      this.localTeam = 'ffa';
    } else if (this.localTeam !== 'blue' && this.localTeam !== 'red') {
      this.localTeam = 'blue';
    }
    if (this.room) {
      const me = this.players.get(this.room.sessionId);
      if (me) me.team = this.localTeam;
      this.room.send('set_mode', {
        category: this.category,
        format: this.format,
        maxClients: this.maxClients,
      });
      this.room.send('select_team', { team: this.localTeam });
    }
    this.emitLobby();
  }

  public selectTeam(team: 'blue' | 'red'): void {
    if (!isTeamFormat(this.format)) return;
    this.localTeam = team;
    if (this.room) {
      const me = this.players.get(this.room.sessionId);
      if (me) me.team = team;
      this.room.send('select_team', { team });
    }
    this.emitLobby();
  }

  public setLocalProfile(name: string, hero: HeroId): void {
    const cleaned = name.trim().slice(0, 14) || 'OPERATIVE';
    this.localName = cleaned;
    this.localHero = hero;
    if (this.room) {
      this.room.send('select_hero', { hero, name: cleaned, team: this.localTeam });
      this.room.send('hero', { hero, name: cleaned, team: this.localTeam });
      const local = this.players.get(this.room.sessionId);
      if (local) {
        local.hero = hero;
        local.name = cleaned;
        this.emitLobby();
      }
    }
  }

  public getSnapshot(): LobbySnapshot {
    const sessionId = this.room?.sessionId ?? null;
    const list = Array.from(this.players.values());
    const resolvedHost = this.hostId || list[0]?.sessionId || sessionId;
    return {
      status: this.status,
      endpoint: this.endpoint,
      roomId: this.room?.roomId ?? null,
      roomName: this.room?.name ?? null,
      sessionId,
      hostId: resolvedHost,
      isHost: Boolean(sessionId && resolvedHost === sessionId),
      localReady: this.localReady,
      category: this.category,
      format: this.format,
      localTeam: this.localTeam,
      isPrivate: this.isPrivate,
      canRetry: Boolean(this.lastAction) && this.status === 'error',
      maxClients: this.maxClients,
      reconnectAttempt: this.reconnectAttempt,
      reconnectMaxAttempts: MAX_RECONNECT_ATTEMPTS,
      errorMessage: this.errorMessage,
      players: list.map((p) => ({
        ...p,
        isHost: p.sessionId === resolvedHost,
      })),
    };
  }

  public async quickMatch(name: string, hero: HeroId): Promise<void> {
    await this.connectToRoom('joinOrCreate', COLYSEUS_ROOM_NAME, name, hero, false);
  }

  public async createRoom(name: string, hero: HeroId, isPrivate = true): Promise<void> {
    await this.connectToRoom('create', COLYSEUS_ROOM_NAME, name, hero, isPrivate);
  }

  public async joinRoomById(roomId: string, name: string, hero: HeroId): Promise<void> {
    const trimmed = roomId.trim();
    if (!trimmed) {
      this.status = 'error';
      this.errorMessage = 'Please enter a valid Room ID or code.';
      this.emitLobby();
      return;
    }
    await this.connectToRoom('joinById', trimmed, name, hero, false);
  }

  public async retryLastConnection(): Promise<void> {
    if (!this.lastAction) {
      await this.quickMatch(this.localName, this.localHero);
      return;
    }
    const act = this.lastAction;
    await this.connectToRoom(act.method, act.roomNameOrId, act.name, act.hero, act.isPrivate);
  }

  private async connectToRoom(
    method: 'joinOrCreate' | 'create' | 'joinById',
    roomNameOrId: string,
    name: string,
    hero: HeroId,
    isPrivate: boolean
  ): Promise<void> {
    this.cancelReconnect();
    await this.leaveRoom(false);
    this.localName = name.trim().slice(0, 14) || 'OPERATIVE';
    this.localHero = hero;
    this.localReady = false;
    this.isPrivate = isPrivate;
    this.matchStarted = false;
    this.status = 'connecting';
    this.errorMessage = null;
    this.lastAction = { method, roomNameOrId, name: this.localName, hero, isPrivate };
    this.emitLobby();

    const options = {
      name: this.localName,
      hero: this.localHero,
      category: this.category,
      format: this.format,
      mode: this.category === 'coop' ? 'coop' : this.format,
      team: this.localTeam,
      private: isPrivate,
      maxClients: this.maxClients,
    };

    try {
      const room =
        method === 'create'
          ? await this.client.create(roomNameOrId, options)
          : method === 'joinById'
            ? await this.client.joinById(roomNameOrId, options)
            : await this.client.joinOrCreate(roomNameOrId, options);
      this.attachRoom(room, false);
    } catch (err) {
      this.status = 'error';
      this.errorMessage = this.formatError(err);
      this.emitLobby();
    }
  }

  private formatError(err: unknown): string {
    const raw = err instanceof Error ? err.message : String(err || 'Unknown connection error');
    const lower = raw.toLowerCase();
    if (lower.includes('timed out') || lower.includes('aborterror')) {
      return `Connection timed out reaching ${this.endpoint}. The Colyseus server may be offline or unreachable.`;
    }
    if (raw.includes('Failed to fetch') || raw.includes('NetworkError')) {
      return `Unable to reach ${this.endpoint}. Check network, CORS, or server availability.`;
    }
    if (lower.includes('no handler') || lower.includes('4212')) {
      return `Room "${COLYSEUS_ROOM_NAME}" is not defined on ${this.endpoint}. Verify the server defines "${COLYSEUS_ROOM_NAME}".`;
    }
    if (lower.includes('4214') || (lower.includes('room') && lower.includes('not found'))) {
      return 'Room code not found or already closed.';
    }
    if (lower.includes('4215') || lower.includes('locked')) {
      return 'Room is full or match is already in progress.';
    }
    return raw;
  }

  private cancelReconnect(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
  }

  private attachRoom(room: ColyseusRoomLike, restoreInMatch: boolean): void {
    this.cancelReconnect();
    this.manualLeave = false;
    this.room = room;
    this.lastReconnectionToken = room.reconnectionToken || null;
    this.matchStarted = restoreInMatch;
    this.status = restoreInMatch ? 'in_match' : 'connected';
    this.errorMessage = null;
    this.players.clear();

    // Seed local player immediately so lobby shows you right away even before first state patch
    const cfg = HEROES[this.localHero];
    this.players.set(room.sessionId, {
      sessionId: room.sessionId,
      name: this.localName,
      hero: this.localHero,
      team: this.localTeam,
      ready: false,
      isHost: false,
      x: 0,
      y: 0,
      z: 26,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      pitch: 0,
      grounded: true,
      hp: cfg.maxHp,
      maxHp: cfg.maxHp,
      shield: 0,
      alive: true,
      downed: false,
      kills: 0,
      deaths: 0,
      score: 0,
      stealth: false,
    });
    // The server's synchronized hostId is authoritative; a joining client is not automatically the host.
    this.hostId = null;

    // Subscribe to Colyseus Schema / full state updates
    room.onStateChange((state) => {
      this.ingestRoomState(state as Record<string, unknown>);
    });

    // Subscribe to common Colyseus ROOM_DATA messages
    room.onMessage('lobby_state', (msg) => {
      if (msg && typeof msg === 'object') this.ingestRoomState(msg as Record<string, unknown>);
    });
    room.onMessage('state', (msg) => {
      if (msg && typeof msg === 'object') this.ingestRoomState(msg as Record<string, unknown>);
    });
    room.onMessage('players', (msg) => {
      if (msg && typeof msg === 'object') {
        this.ingestRoomState({ players: msg });
      }
    });

    const handleMoveMsg = (msg: unknown) => {
      if (!msg || typeof msg !== 'object') return;
      const m = msg as Record<string, unknown>;
      const sid = asStr(m.sessionId ?? m.id ?? m.playerId, '');
      if (!sid || sid === room.sessionId) return;
      const existing = this.players.get(sid);
      const hero = asHeroId(m.hero ?? existing?.hero);
      const maxHp = asNum(m.maxHp, existing?.maxHp ?? HEROES[hero].maxHp);
      const fallbackTeam: TeamId =
        this.category === 'coop' ? 'coop' : this.format === 'ffa' ? 'ffa' : existing?.team ?? 'red';
      const updated: RemotePlayerState = {
        sessionId: sid,
        name: asStr(m.name, existing?.name ?? `PLAYER ${sid.slice(0, 4)}`),
        hero,
        team: asTeamId(m.team, fallbackTeam),
        ready: asBool(m.ready, existing?.ready ?? true),
        isHost: sid === this.hostId,
        x: asNum(m.x, existing?.x ?? 0),
        y: asNum(m.y, existing?.y ?? 0),
        z: asNum(m.z, existing?.z ?? 0),
        vx: asNum(m.vx, existing?.vx ?? 0),
        vy: asNum(m.vy, existing?.vy ?? 0),
        vz: asNum(m.vz, existing?.vz ?? 0),
        yaw: asNum(m.yaw, existing?.yaw ?? 0),
        pitch: asNum(m.pitch, existing?.pitch ?? 0),
        grounded: asBool(m.grounded, existing?.grounded ?? true),
        hp: asNum(m.hp, existing?.hp ?? maxHp),
        maxHp,
        shield: asNum(m.shield, existing?.shield ?? 0),
        alive: asBool(m.alive, (existing?.hp ?? maxHp) > 0),
        downed: asBool(m.downed, existing?.downed ?? false),
        kills: asNum(m.kills, existing?.kills ?? 0),
        deaths: asNum(m.deaths, existing?.deaths ?? 0),
        score: asNum(m.score, existing?.score ?? 0),
        stealth: asBool(m.stealth, existing?.stealth ?? false),
      };
      this.players.set(sid, updated);
      this.cb.onRemotePlayersSync(this.players);
    };
    room.onMessage('move', handleMoveMsg);
    room.onMessage('player_move', handleMoveMsg);

    const handleShootMsg = (msg: unknown) => {
      if (!msg || typeof msg !== 'object') return;
      const m = msg as Record<string, unknown>;
      const sid = asStr(m.sessionId ?? m.id ?? m.shooterId, '');
      if (!sid || sid === room.sessionId) return;
      const hero = asHeroId(m.hero ?? this.players.get(sid)?.hero);
      this.cb.onRemoteShoot({
        sessionId: sid,
        ox: asNum(m.ox, 0),
        oy: asNum(m.oy, 1.4),
        oz: asNum(m.oz, 0),
        hx: asNum(m.hx, 0),
        hy: asNum(m.hy, 1.4),
        hz: asNum(m.hz, -10),
        weaponSlot: m.weaponSlot === 2 ? 2 : 1,
        tracerColor: asNum(m.tracerColor, HEROES[hero].primaryWeapon.tracerColor),
        hero,
      });
    };
    room.onMessage('shoot', handleShootMsg);
    room.onMessage('fire', handleShootMsg);

    room.onMessage('ability', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      const m = msg as Record<string, unknown>;
      const sid = asStr(m.sessionId ?? m.id, '');
      if (!sid || sid === room.sessionId) return;
      const slot = m.slot === 2 ? 2 : m.slot === 3 ? 3 : 1;
      this.cb.onRemoteAbility({
        sessionId: sid,
        hero: asHeroId(m.hero ?? this.players.get(sid)?.hero),
        slot,
        x: asNum(m.x, 0),
        y: asNum(m.y, 0),
        z: asNum(m.z, 0),
        dx: asNum(m.dx, 0),
        dy: asNum(m.dy, 0),
        dz: asNum(m.dz, -1),
        tx: typeof m.tx === 'number' ? m.tx : undefined,
        ty: typeof m.ty === 'number' ? m.ty : undefined,
        tz: typeof m.tz === 'number' ? m.tz : undefined,
      });
    });

    const handleDamageMsg = (msg: unknown) => {
      if (!msg || typeof msg !== 'object') return;
      const m = msg as Record<string, unknown>;
      const targetId = asStr(m.targetId ?? m.victimId ?? m.to, '');
      const attackerId = asStr(m.attackerId ?? m.shooterId ?? m.from, '');
      const amount = asNum(m.amount ?? m.damage, 0);
      if (!targetId || amount <= 0) return;
      if (targetId === room.sessionId) {
        this.cb.onIncomingDamage({
          attackerId,
          targetId,
          amount,
          isCrit: asBool(m.isCrit, false),
          hp: typeof m.hp === 'number' ? m.hp : undefined,
        });
      }
    };
    room.onMessage('damage', handleDamageMsg);
    room.onMessage('hit', handleDamageMsg);

    room.onMessage('kill', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      const m = msg as Record<string, unknown>;
      const killerId = asStr(m.killerId ?? m.attackerId, '');
      const victimId = asStr(m.victimId ?? m.targetId, '');
      const killerName = asStr(m.killerName, this.players.get(killerId)?.name ?? 'OPERATIVE');
      const victimName = asStr(m.victimName, this.players.get(victimId)?.name ?? 'OPERATIVE');
      this.cb.onKillFeed({ killerId, killerName, victimId, victimName });
    });

    room.onMessage('revive', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      const m = msg as Record<string, unknown>;
      const targetId = asStr(m.targetId, '');
      const reviverId = asStr(m.reviverId, '');
      if (!targetId) return;
      const reviverName = asStr(m.reviverName, this.players.get(reviverId)?.name ?? 'ALLY');
      this.cb.onRemoteRevive?.({ reviverId, reviverName, targetId });
    });

    room.onMessage('coop_sync', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      const m = msg as Record<string, unknown>;
      this.cb.onCoopSync?.({
        wave: asNum(m.wave, 1),
        teamScore: asNum(m.teamScore, 0),
      });
    });

    const handleStartMsg = (msg: unknown) => {
      const m = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
      const category = asCategory(m.category, this.category);
      const format = asFormat(m.format, this.format);
      this.category = category;
      this.format = format;
      this.triggerMatchStart({
        category,
        format,
        timeRemaining: typeof m.timeRemaining === 'number' ? m.timeRemaining : undefined,
        targetKills: typeof m.targetKills === 'number' ? m.targetKills : undefined,
        spawnIndex: typeof m.spawnIndex === 'number' ? m.spawnIndex : this.getLocalSpawnIndex(),
      });
    };
    room.onMessage('match_start', handleStartMsg);
    room.onMessage('start_match', handleStartMsg);

    const handleEndMsg = (msg: unknown) => {
      const m = (msg && typeof msg === 'object' ? msg : {}) as Record<string, unknown>;
      this.matchStarted = false;
      this.status = 'connected';
      const winnerId = typeof m.winnerId === 'string' ? m.winnerId : undefined;
      const winnerTeam = m.winnerTeam ? asTeamId(m.winnerTeam, 'blue') : undefined;
      this.cb.onMatchEnd({
        winnerId,
        winnerName: typeof m.winnerName === 'string' ? m.winnerName : undefined,
        winnerTeam,
        victory:
          typeof m.victory === 'boolean'
            ? m.victory
            : winnerTeam
              ? winnerTeam === this.localTeam
              : winnerId === room.sessionId,
      });
      this.emitLobby();
    };
    room.onMessage('match_end', handleEndMsg);
    room.onMessage('game_over', handleEndMsg);

    room.onMessage('player_leave', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      const sid = asStr((msg as Record<string, unknown>).sessionId ?? (msg as Record<string, unknown>).id, '');
      if (sid && this.players.delete(sid)) {
        this.cb.onRemotePlayersSync(this.players);
        this.emitLobby();
      }
    });

    room.onError((code, message) => {
      const msg = `Room error (${code}): ${message || 'Connection issue'}`;
      this.errorMessage = msg;
      this.cb.onRoomError?.(code, msg);
      this.emitLobby();
    });

    room.onLeave((code) => {
      if (this.room !== room) return;
      const wasInMatch = this.matchStarted;
      const wasManual = this.manualLeave || code === 1000;
      const token = this.lastReconnectionToken || room.reconnectionToken || null;
      this.room = null;

      if (wasManual) {
        this.matchStarted = false;
        this.localReady = false;
        this.players.clear();
        this.hostId = null;
        this.lastReconnectionToken = null;
        this.status = 'idle';
        this.errorMessage = null;
        this.cb.onRemotePlayersSync(this.players);
        this.emitLobby();
        if (wasInMatch) {
          this.cb.onDisconnected('Left multiplayer match.');
        }
        return;
      }

      // Unexpected disconnect — attempt automatic reconnection if server provided a token
      if (token && typeof this.client.reconnect === 'function') {
        this.scheduleReconnect(token, wasInMatch, code, 1);
      } else {
        this.finalizeDisconnect(wasInMatch, `Disconnected from room (code ${code}).`);
      }
    });

    // Ingest any initial state already present on the room
    if (room.state && typeof room.state === 'object' && Object.keys(room.state).length > 0) {
      this.ingestRoomState(room.state as Record<string, unknown>);
    }

    // Announce our profile right after join
    room.send('select_hero', { hero: this.localHero, name: this.localName });
    this.emitLobby();
  }

  private scheduleReconnect(token: string, wasInMatch: boolean, closeCode: number, attempt: number): void {
    this.cancelReconnect();
    this.reconnectAttempt = attempt;
    this.status = 'reconnecting';
    this.errorMessage = `Connection lost (code ${closeCode}). Reconnecting (${attempt}/${MAX_RECONNECT_ATTEMPTS})...`;
    this.cb.onReconnecting?.(attempt, MAX_RECONNECT_ATTEMPTS);
    this.emitLobby();

    const delayMs = attempt * 1200;
    this.reconnectTimer = window.setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.manualLeave) return;
      try {
        const reconnectedRoom = await this.client.reconnect(token);
        if (this.manualLeave) {
          void reconnectedRoom.leave(true);
          return;
        }
        this.attachRoom(reconnectedRoom, wasInMatch);
        this.cb.onReconnected?.();
      } catch (err) {
        if (this.manualLeave) return;
        if (attempt < MAX_RECONNECT_ATTEMPTS) {
          this.scheduleReconnect(token, wasInMatch, closeCode, attempt + 1);
        } else {
          const reason = this.formatError(err);
          this.finalizeDisconnect(
            wasInMatch,
            `Disconnected (code ${closeCode}). Reconnection failed after ${MAX_RECONNECT_ATTEMPTS} attempts: ${reason}`
          );
        }
      }
    }, delayMs);
  }

  private finalizeDisconnect(wasInMatch: boolean, reason: string): void {
    this.cancelReconnect();
    this.room = null;
    this.matchStarted = false;
    this.localReady = false;
    this.players.clear();
    this.hostId = null;
    this.lastReconnectionToken = null;
    this.status = 'error';
    this.errorMessage = reason;
    this.cb.onRemotePlayersSync(this.players);
    this.emitLobby();
    if (wasInMatch) {
      this.cb.onDisconnected(reason);
    }
  }

  private ingestRoomState(state: Record<string, unknown>): void {
    if (!this.room || !state || typeof state !== 'object') return;

    if (typeof state.maxClients === 'number' && state.maxClients > 0) {
      this.maxClients = state.maxClients;
    }
    if (typeof state.category === 'string') {
      this.category = asCategory(state.category, this.category);
    }
    if (typeof state.format === 'string') {
      this.format = asFormat(state.format, this.format);
    }
    if (typeof state.hostId === 'string' && state.hostId) {
      this.hostId = state.hostId;
    } else if (typeof state.hostSessionId === 'string' && state.hostSessionId) {
      this.hostId = state.hostSessionId;
    }

    const rawPlayers = state.players;
    if (rawPlayers) {
      const next = new Map<string, RemotePlayerState>();
      const entries: Array<[string, Record<string, unknown>]> = [];

      if (rawPlayers instanceof Map || (typeof rawPlayers === 'object' && !Array.isArray(rawPlayers) && typeof (rawPlayers as { forEach?: unknown }).forEach === 'function')) {
        (rawPlayers as Map<unknown, unknown>).forEach((val, key) => {
          if (val && typeof val === 'object') entries.push([String(key), val as Record<string, unknown>]);
        });
      } else if (Array.isArray(rawPlayers)) {
        for (const item of rawPlayers) {
          if (item && typeof item === 'object') {
            const obj = item as Record<string, unknown>;
            const sid = asStr(obj.sessionId ?? obj.id, '');
            if (sid) entries.push([sid, obj]);
          }
        }
      } else if (typeof rawPlayers === 'object') {
        for (const [k, v] of Object.entries(rawPlayers as Record<string, unknown>)) {
          if (v && typeof v === 'object') entries.push([k, v as Record<string, unknown>]);
        }
      }

      if (entries.length > 0) {
        for (const [sid, p] of entries) {
          const prev = this.players.get(sid);
          const hero = asHeroId(p.hero ?? p.heroId ?? prev?.hero);
          const cfg = HEROES[hero];
          const maxHp = asNum(p.maxHp ?? p.maxHealth, prev?.maxHp ?? cfg.maxHp);
          const hp = asNum(p.hp ?? p.health, prev?.hp ?? maxHp);
          const defaultTeam: TeamId =
            this.category === 'coop'
              ? 'coop'
              : this.format === 'ffa'
                ? 'ffa'
                : prev?.team ?? (sid === this.room.sessionId ? this.localTeam : 'red');
          next.set(sid, {
            sessionId: sid,
            name: asStr(
              p.name ?? p.playerName ?? p.username,
              prev?.name ?? (sid === this.room.sessionId ? this.localName : `PLAYER ${sid.slice(0, 4)}`)
            ),
            hero,
            team: asTeamId(p.team, defaultTeam),
            ready: asBool(p.ready ?? p.isReady, prev?.ready ?? false),
            isHost: asBool(p.isHost, sid === this.hostId),
            x: asNum(p.x, prev?.x ?? 0),
            y: asNum(p.y, prev?.y ?? 0),
            z: asNum(p.z, prev?.z ?? 0),
            vx: asNum(p.vx, prev?.vx ?? 0),
            vy: asNum(p.vy, prev?.vy ?? 0),
            vz: asNum(p.vz, prev?.vz ?? 0),
            yaw: asNum(p.yaw ?? p.rotY ?? p.rotationY ?? p.rotation, prev?.yaw ?? 0),
            pitch: asNum(p.pitch ?? p.rotX ?? p.rotationX, prev?.pitch ?? 0),
            grounded: asBool(p.grounded, prev?.grounded ?? true),
            hp,
            maxHp,
            shield: asNum(p.shield, prev?.shield ?? 0),
            alive: asBool(p.alive, hp > 0),
            downed: asBool(p.downed, prev?.downed ?? false),
            kills: asNum(p.kills, prev?.kills ?? 0),
            deaths: asNum(p.deaths, prev?.deaths ?? 0),
            score: asNum(p.score, prev?.score ?? 0),
            stealth: asBool(p.stealth ?? p.invisible, prev?.stealth ?? false),
          });
        }
        this.players = next;
        if (!this.hostId || !this.players.has(this.hostId)) {
          const explicitHost = Array.from(this.players.values()).find((p) => p.isHost);
          this.hostId = explicitHost?.sessionId || entries[0][0];
        }
        const me = this.players.get(this.room.sessionId);
        if (me) {
          this.localReady = me.ready;
          this.localTeam = me.team;
        }
        this.cb.onRemotePlayersSync(this.players);
      }
    }

    const phase = String(state.phase ?? state.status ?? state.matchState ?? '').toLowerCase();
    if ((phase === 'playing' || phase === 'in_progress' || phase === 'started') && !this.matchStarted) {
      this.triggerMatchStart({
        category: this.category,
        format: this.format,
        timeRemaining: typeof state.timeRemaining === 'number' ? state.timeRemaining : undefined,
        targetKills: typeof state.targetKills === 'number' ? state.targetKills : undefined,
        spawnIndex: this.getLocalSpawnIndex(),
      });
    } else if ((phase === 'finished' || phase === 'gameover' || phase === 'ended') && this.matchStarted) {
      this.matchStarted = false;
      this.status = 'connected';
      const winnerId = typeof state.winnerId === 'string' ? state.winnerId : undefined;
      this.cb.onMatchEnd({
        winnerId,
        victory: winnerId ? winnerId === this.room.sessionId : undefined,
      });
    }

    this.emitLobby();
  }

  private triggerMatchStart(payload: MatchStartPayload): void {
    if (this.matchStarted) return;
    this.matchStarted = true;
    this.status = 'in_match';
    this.emitLobby();
    this.cb.onMatchStart(payload);
  }

  public toggleReady(): void {
    if (!this.room) return;
    this.localReady = !this.localReady;
    const me = this.players.get(this.room.sessionId);
    if (me) me.ready = this.localReady;
    this.room.send('ready', {
      ready: this.localReady,
      hero: this.localHero,
      name: this.localName,
      team: this.localTeam,
    });
    this.emitLobby();
  }

  public requestStartMatch(): void {
    if (!this.room) return;
    const snap = this.getSnapshot();
    if (!snap.isHost) return;
    this.room.send('start_match', {
      category: this.category,
      format: this.format,
      mode: this.category === 'coop' ? 'coop' : this.format,
    });
    // If server doesn't send an immediate match_start broadcast (e.g. relay room), start cleanly after short tick
    window.setTimeout(() => {
      if (this.room && !this.matchStarted) {
        this.triggerMatchStart({
          category: this.category,
          format: this.format,
          spawnIndex: this.getLocalSpawnIndex(),
        });
      }
    }, 350);
  }

  public finishMatchToLobby(): void {
    this.matchStarted = false;
    this.localReady = false;
    if (this.room) {
      this.status = 'connected';
      const me = this.players.get(this.room.sessionId);
      if (me) me.ready = false;
    } else {
      this.status = 'idle';
    }
    this.emitLobby();
  }

  public sendPlayerTransform(data: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    yaw: number;
    pitch: number;
    grounded: boolean;
    hp: number;
    maxHp: number;
    shield: number;
    alive: boolean;
    downed: boolean;
    team: TeamId;
    hero: HeroId;
    weaponSlot: 1 | 2;
    stealth: boolean;
    kills: number;
    deaths: number;
    score: number;
  }): void {
    if (!this.room || !this.matchStarted) return;
    const now = performance.now();
    if (now - this.lastMoveSendTime < 50) return; // 20 Hz tick
    this.lastMoveSendTime = now;
    this.room.send('move', {
      sessionId: this.room.sessionId,
      name: this.localName,
      ...data,
    });
  }

  public sendShoot(ev: Omit<RemoteShootEvent, 'sessionId'>): void {
    if (!this.room || !this.matchStarted) return;
    this.room.send('shoot', {
      sessionId: this.room.sessionId,
      ...ev,
    });
  }

  public sendAbility(ev: Omit<RemoteAbilityEvent, 'sessionId'>): void {
    if (!this.room || !this.matchStarted) return;
    this.room.send('ability', {
      sessionId: this.room.sessionId,
      ...ev,
    });
  }

  public sendDamage(targetId: string, amount: number, isCrit: boolean): void {
    if (!this.room || !this.matchStarted) return;
    this.room.send('damage', {
      attackerId: this.room.sessionId,
      targetId,
      amount: Math.round(amount),
      isCrit,
    });
  }

  public sendRevive(targetId: string): void {
    if (!this.room || !this.matchStarted) return;
    this.room.send('revive', {
      reviverId: this.room.sessionId,
      reviverName: this.localName,
      targetId,
    });
  }

  public sendCoopSync(wave: number, teamScore: number): void {
    if (!this.room || !this.matchStarted) return;
    this.room.send('coop_sync', { wave, teamScore });
  }

  public sendRespawn(x: number, y: number, z: number, hp: number): void {
    if (!this.room || !this.matchStarted) return;
    this.room.send('respawn', {
      sessionId: this.room.sessionId,
      x,
      y,
      z,
      hp,
    });
  }

  public async leaveRoom(notifyIdle = true): Promise<void> {
    this.manualLeave = true;
    this.cancelReconnect();
    const active = this.room;
    this.room = null;
    this.lastReconnectionToken = null;
    this.matchStarted = false;
    this.localReady = false;
    this.players.clear();
    this.hostId = null;
    if (active) {
      try {
        await active.leave(true);
      } catch {
        // ignore close errors
      }
    }
    this.cb.onRemotePlayersSync(this.players);
    if (notifyIdle) {
      this.status = 'idle';
      this.errorMessage = null;
      this.emitLobby();
    }
  }

  private emitLobby(): void {
    this.cb.onLobbyUpdate(this.getSnapshot());
  }
}
