import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'node:crypto';

export type GameMode = 'survival' | 'story' | 'horde';
export type WeaponId = 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'knife';
export type ZombieType = 'walker' | 'runner' | 'crawler' | 'tank' | 'boss';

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

export interface SquadMemberState {
  id: string;
  username: string;
  slotIndex: number;
  hp: number;
  downed: boolean;
  dead: boolean;
  bleedout: number;
  reviveProgress: number;
  kills: number;
  headshots: number;
  revives: number;
  score: number;
}

interface WorldAABB {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface ServerZombie {
  id: number;
  type: ZombieType;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  attackRange: number;
  attackCooldown: number;
  attackAnimTimer: number;
  scoreValue: number;
  radius: number;
  flankAngle: number;
  bossSlamCooldown: number;
  dead: boolean;
  deathTimer: number;
}

interface PlayerSession {
  id: string;
  username: string;
  ws: WebSocket;
  roomCode: string | null;
  isHost: boolean;
  ready: boolean;
  connected: boolean;
  slotIndex: number;
  pose: PlayerPose | null;
  poseDirty: boolean;
  isAlive: boolean;

  // Authoritative combat & survival state
  hp: number;
  downed: boolean;
  dead: boolean;
  bleedout: number;
  reviveProgress: number;
  revivingTargetId: string | null;
  kills: number;
  headshots: number;
  revives: number;
  score: number;
}

interface Room {
  code: string;
  mode: GameMode;
  started: boolean;
  matchOver: boolean;
  matchStartTime: number;
  players: Map<string, PlayerSession>;
  createdAt: number;

  // Authoritative wave & zombie state
  wave: number;
  wavePendingSpawns: number;
  spawnTimer: number;
  waveClearDelay: number;
  nextZombieId: number;
  zombies: ServerZombie[];
  teamScore: number;
  squadBroadcastTick: number;
}

const PORT = process.env.PORT ? Number(process.env.PORT) : 8080;
const MAX_PLAYERS = 4;
const MIN_PLAYERS_TO_START = 2;
const SIM_TICK_MS = 50; // 20 Hz simulation & snapshot relay
const SIM_DT = SIM_TICK_MS / 1000;
const ARENA_LIMIT = 61;
const BLEEDOUT_DURATION = 30.0;
const REVIVE_DURATION = 3.0;
const REVIVE_RANGE = 3.6;
const REVIVE_RESTORE_HP = 50;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Distinct spawn points around Central Plaza so 2-4 players never overlap on spawn
const SPAWN_SLOTS: Array<{ x: number; z: number; yaw: number }> = [
  { x: 0, z: 12, yaw: 0 },
  { x: -3.2, z: 13.5, yaw: -0.15 },
  { x: 3.2, z: 13.5, yaw: 0.15 },
  { x: 0, z: 15.5, yaw: 0 },
];

// Mirrors ZOMBIE_CONFIGS in src/zombies.ts
const ZOMBIE_CONFIGS: Record<
  ZombieType,
  { hp: number; speed: number; damage: number; attackRange: number; score: number; radius: number }
> = {
  walker: { hp: 90, speed: 3.1, damage: 14, attackRange: 1.9, score: 100, radius: 0.55 },
  runner: { hp: 65, speed: 5.7, damage: 12, attackRange: 1.85, score: 140, radius: 0.5 },
  crawler: { hp: 58, speed: 2.35, damage: 10, attackRange: 1.65, score: 120, radius: 0.55 },
  tank: { hp: 320, speed: 2.35, damage: 28, attackRange: 2.35, score: 300, radius: 0.78 },
  boss: { hp: 1100, speed: 3.3, damage: 38, attackRange: 3.2, score: 1000, radius: 1.0 },
};

// Mirrors WEAPON_LIST in src/weapons.ts for server-side damage validation
const WEAPON_STATS: Record<WeaponId, { damage: number; headshotMult: number; maxHitsPerShot: number }> = {
  pistol: { damage: 32, headshotMult: 2.5, maxHitsPerShot: 1 },
  smg: { damage: 22, headshotMult: 2.2, maxHitsPerShot: 1 },
  rifle: { damage: 36, headshotMult: 2.5, maxHitsPerShot: 1 },
  shotgun: { damage: 20, headshotMult: 1.8, maxHitsPerShot: 8 },
  sniper: { damage: 115, headshotMult: 3.0, maxHitsPerShot: 1 },
  knife: { damage: 78, headshotMult: 1.5, maxHitsPerShot: 1 },
};

// Mirrors city AABB colliders in src/world.ts
function buildCityColliders(): WorldAABB[] {
  const list: WorldAABB[] = [];
  const box = (w: number, dLen: number, x: number, z: number) => {
    list.push({
      minX: x - w * 0.5,
      maxX: x + w * 0.5,
      minZ: z - dLen * 0.5,
      maxZ: z + dLen * 0.5,
    });
  };

  // Perimeter skyscrapers
  const perim: Array<[number, number, number, number]> = [
    [-48, -68, 22, 14], [-22, -70, 20, 14], [0, -72, 18, 12], [22, -70, 22, 14], [48, -68, 22, 14],
    [-48, 68, 22, 14], [-22, 70, 22, 14], [0, 72, 18, 12], [22, 70, 22, 14], [48, 68, 22, 14],
    [-70, -44, 14, 24], [-70, -16, 14, 22], [-70, 16, 14, 24], [-70, 44, 14, 24],
    [70, -44, 14, 24], [70, -16, 14, 22], [70, 16, 14, 24], [70, 44, 14, 24],
  ];
  for (const [bx, bz, bw, bd] of perim) box(bw, bd, bx, bz);

  // Military Outpost
  box(24, 1.2, -34, -46);
  box(1.2, 24, -46, -34);
  box(8, 1.2, -41, -22);
  box(8, 1.2, -26, -22);
  box(1.2, 8, -22, -41);
  box(4.2, 4.2, -42, -42);
  box(8, 5.5, -31, -41);

  // St. Jude Hospital
  box(20, 14, 42, -34);
  box(0.9, 0.9, 27, -23);
  box(0.9, 0.9, 27, -29);

  // Metro Shopping Mall
  box(24, 16, -40, 38);
  box(10, 4, -26, 34);

  // Underground Tunnel Entrance
  box(12, 1.4, 34, 24);
  box(12, 1.4, 34, 40);
  box(1.4, 16, 40.5, 32);

  // Mid-city barricades
  const barriers: Array<[number, number]> = [
    [-6.5, -14], [6.5, -18], [-14, 4], [14, -4],
    [4, 22], [-16, -26], [20, 12], [-18, 18],
  ];
  for (const [bx, bz] of barriers) {
    list.push({ minX: bx - 1.7, maxX: bx + 1.7, minZ: bz - 1.2, maxZ: bz + 1.2 });
  }

  // Abandoned cars & police cruisers
  const cars: Array<[number, number]> = [
    [-8.5, 6], [9.2, -8], [-10.5, -24], [11.0, 16],
    [-24, 6], [22, -16], [8.5, -42], [-12, 38],
  ];
  for (const [cx, cz] of cars) {
    list.push({ minX: cx - 1.9, maxX: cx + 1.9, minZ: cz - 1.9, maxZ: cz + 1.9 });
  }

  // Military trucks
  const trucks: Array<[number, number]> = [[-33, -31], [20, -28]];
  for (const [tx, tz] of trucks) {
    list.push({ minX: tx - 2.6, maxX: tx + 2.6, minZ: tz - 2.6, maxZ: tz + 2.6 });
  }

  return list;
}

const CITY_COLLIDERS = buildCityColliders();

function resolveCircleCollision(x: number, z: number, radius: number): { x: number; z: number } {
  let rx = Math.max(-ARENA_LIMIT, Math.min(ARENA_LIMIT, x));
  let rz = Math.max(-ARENA_LIMIT, Math.min(ARENA_LIMIT, z));

  for (let pass = 0; pass < 2; pass++) {
    for (const c of CITY_COLLIDERS) {
      const closestX = Math.max(c.minX, Math.min(rx, c.maxX));
      const closestZ = Math.max(c.minZ, Math.min(rz, c.maxZ));
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          rx += (dx / dist) * push;
          rz += (dz / dist) * push;
        } else {
          const dLeft = Math.abs(rx - c.minX);
          const dRight = Math.abs(c.maxX - rx);
          const dTop = Math.abs(rz - c.minZ);
          const dBot = Math.abs(c.maxZ - rz);
          const m = Math.min(dLeft, dRight, dTop, dBot);
          if (m === dLeft) rx = c.minX - radius;
          else if (m === dRight) rx = c.maxX + radius;
          else if (m === dTop) rz = c.minZ - radius;
          else rz = c.maxZ + radius;
        }
      }
    }
  }
  return { x: rx, z: rz };
}

const rooms = new Map<string, Room>();
const sessions = new Map<WebSocket, PlayerSession>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 64; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function sanitizeUsername(raw: unknown): string {
  if (typeof raw !== 'string') return 'OPERATOR';
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9 _-]/g, '').slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'OPERATOR';
}

function sanitizeMode(raw: unknown): GameMode {
  if (raw === 'story' || raw === 'horde' || raw === 'survival') return raw;
  return 'survival';
}

function sanitizeWeapon(raw: unknown): WeaponId {
  if (
    raw === 'pistol' ||
    raw === 'smg' ||
    raw === 'rifle' ||
    raw === 'shotgun' ||
    raw === 'sniper' ||
    raw === 'knife'
  ) {
    return raw;
  }
  return 'rifle';
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: Room, payload: unknown, excludeId?: string): void {
  for (const player of room.players.values()) {
    if (excludeId && player.id === excludeId) continue;
    sendJson(player.ws, payload);
  }
}

function serializeRoomState(room: Room) {
  const players: RoomPlayerInfo[] = Array.from(room.players.values())
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((p) => ({
      id: p.id,
      username: p.username,
      isHost: p.isHost,
      ready: p.ready,
      connected: p.connected,
      slotIndex: p.slotIndex,
    }));

  return {
    type: 'room_state',
    code: room.code,
    mode: room.mode,
    started: room.started,
    maxPlayers: MAX_PLAYERS,
    minPlayers: MIN_PLAYERS_TO_START,
    players,
  };
}

function serializeSquadState(room: Room): SquadMemberState[] {
  return Array.from(room.players.values())
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .map((p) => ({
      id: p.id,
      username: p.username,
      slotIndex: p.slotIndex,
      hp: Math.round(p.hp),
      downed: p.downed,
      dead: p.dead,
      bleedout: Math.round(p.bleedout * 10) / 10,
      reviveProgress: Math.round((p.reviveProgress / REVIVE_DURATION) * 100) / 100,
      kills: p.kills,
      headshots: p.headshots,
      revives: p.revives,
      score: p.score,
    }));
}

function broadcastRoomState(room: Room): void {
  broadcastRoom(room, serializeRoomState(room));
}

function broadcastSquadUpdate(room: Room): void {
  broadcastRoom(room, {
    type: 'squad_update',
    wave: room.wave,
    teamScore: room.teamScore,
    members: serializeSquadState(room),
  });
}

function allocateSlotIndex(room: Room): number {
  const used = new Set(Array.from(room.players.values()).map((p) => p.slotIndex));
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (!used.has(i)) return i;
  }
  return room.players.size;
}

// =========================================================================
// AUTHORITATIVE ZOMBIE WAVE DIRECTOR & COMBAT HELPERS
// =========================================================================
function getAliveTargets(room: Room): PlayerSession[] {
  const out: PlayerSession[] = [];
  for (const p of room.players.values()) {
    if (!p.downed && !p.dead && p.pose) {
      out.push(p);
    }
  }
  return out;
}

function pickSpawnPoint(room: Room): { x: number; z: number } {
  const targets = getAliveTargets(room);
  const anchor = targets.length > 0
    ? targets[Math.floor(Math.random() * targets.length)].pose!
    : { x: 0, z: 12 };

  for (let attempt = 0; attempt < 18; attempt++) {
    const ang = Math.random() * Math.PI * 2;
    const r = 20 + Math.random() * 20;
    const sx = anchor.x + Math.cos(ang) * r;
    const sz = anchor.z + Math.sin(ang) * r;
    if (Math.abs(sx) < 57 && Math.abs(sz) < 57) {
      const res = resolveCircleCollision(sx, sz, 0.9);
      let tooClose = false;
      for (const p of room.players.values()) {
        if (p.pose && Math.hypot(res.x - p.pose.x, res.z - p.pose.z) < 12) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) return res;
    }
  }
  return { x: 0, z: -36 };
}

function spawnZombie(room: Room, type: ZombieType, x: number, z: number, hpMult: number): ServerZombie {
  const cfg = ZOMBIE_CONFIGS[type];
  const maxHp = Math.round(cfg.hp * hpMult);
  const zmb: ServerZombie = {
    id: room.nextZombieId++,
    type,
    x,
    z,
    yaw: 0,
    hp: maxHp,
    maxHp,
    speed: cfg.speed * (0.94 + Math.random() * 0.14),
    damage: cfg.damage,
    attackRange: cfg.attackRange,
    attackCooldown: 0,
    attackAnimTimer: 0,
    scoreValue: cfg.score,
    radius: cfg.radius,
    flankAngle: (Math.random() - 0.5) * 1.15,
    bossSlamCooldown: 5.5,
    dead: false,
    deathTimer: 0,
  };
  room.zombies.push(zmb);
  return zmb;
}

function beginServerWave(room: Room): void {
  const playerScale = 1 + Math.max(0, room.players.size - 1) * 0.35;
  const baseCount = room.mode === 'horde' ? 9 + room.wave * 5 : 6 + room.wave * 3;
  room.wavePendingSpawns = Math.min(48, Math.round(baseCount * playerScale));
  room.spawnTimer = 0.5;
  room.waveClearDelay = 0;

  const bossInterval = room.mode === 'horde' ? 3 : 4;
  if (room.wave % bossInterval === 0) {
    const pt = pickSpawnPoint(room);
    const hpMult = 1 + (room.wave - bossInterval) * 0.14;
    spawnZombie(room, 'boss', pt.x, pt.z, hpMult);
  }
}

function spawnOneWaveZombie(room: Room): void {
  const pt = pickSpawnPoint(room);
  const hpMult = 1 + (room.wave - 1) * 0.14;
  let type: ZombieType = 'walker';
  const roll = Math.random();
  if (room.mode === 'horde') {
    if (room.wave >= 2 && roll < 0.16) type = 'tank';
    else if (roll < 0.5) type = 'runner';
    else if (roll < 0.65) type = 'crawler';
  } else {
    if (room.wave >= 3 && roll < 0.12) type = 'tank';
    else if (room.wave >= 2 && roll < 0.36) type = 'runner';
    else if (roll < 0.52) type = 'crawler';
  }
  spawnZombie(room, type, pt.x, pt.z, hpMult);
}

function applyZombieDamage(
  room: Room,
  zombieId: number,
  dmg: number,
  attacker: PlayerSession,
  isHeadshot: boolean
): void {
  const z = room.zombies.find((item) => item.id === zombieId);
  if (!z || z.dead) return;
  z.hp -= dmg;
  if (z.hp <= 0) {
    z.hp = 0;
    z.dead = true;
    z.deathTimer = 2.6;
    const pts = isHeadshot ? Math.round(z.scoreValue * 1.5) : z.scoreValue;
    attacker.kills += 1;
    if (isHeadshot) attacker.headshots += 1;
    attacker.score += pts;
    room.teamScore += pts;

    broadcastRoom(room, {
      type: 'zombie_killed',
      zombieId: z.id,
      zombieType: z.type,
      killerId: attacker.id,
      killerName: attacker.username,
      isHeadshot,
      points: pts,
      teamScore: room.teamScore,
    });
  }
}

function applyPlayerDamage(
  room: Room,
  target: PlayerSession,
  dmg: number,
  attackerType: ZombieType,
  isBossSlam: boolean
): void {
  if (target.downed || target.dead) return;
  target.hp = Math.max(0, target.hp - dmg);

  if (target.hp <= 0) {
    target.hp = 0;
    target.downed = true;
    target.bleedout = BLEEDOUT_DURATION;
    target.reviveProgress = 0;
    target.revivingTargetId = null;
    if (target.pose) {
      target.pose.hp = 0;
      target.pose.downed = true;
      target.poseDirty = true;
    }
  } else if (target.pose) {
    target.pose.hp = Math.round(target.hp);
    target.poseDirty = true;
  }

  broadcastRoom(room, {
    type: 'player_health',
    playerId: target.id,
    username: target.username,
    hp: Math.round(target.hp),
    downed: target.downed,
    dead: target.dead,
    bleedout: Math.round(target.bleedout * 10) / 10,
    damage: dmg,
    attackerType,
    isBossSlam,
  });

  broadcastSquadUpdate(room);
  checkMatchOver(room);
}

function checkMatchOver(room: Room): void {
  if (!room.started || room.matchOver || room.players.size === 0) return;
  const anyStanding = Array.from(room.players.values()).some((p) => !p.downed && !p.dead);
  if (anyStanding) return;

  room.matchOver = true;
  const survivalSeconds = Math.max(1, Math.round((Date.now() - room.matchStartTime) / 1000));
  const members = serializeSquadState(room);
  const totalKills = members.reduce((acc, m) => acc + m.kills, 0);

  broadcastRoom(room, {
    type: 'match_over',
    code: room.code,
    mode: room.mode,
    wave: room.wave,
    survivalSeconds,
    totalKills,
    teamScore: room.teamScore,
    players: members,
  });
  console.log(`[room ${room.code}] match over at wave ${room.wave} (${totalKills} team kills, ${survivalSeconds}s)`);
}

function stepRoomSimulation(room: Room, dt: number): void {
  if (!room.started || room.matchOver) return;

  // 1. Update downed bleedout & teammate revival channels
  const activeRevivers = new Map<string, PlayerSession>();
  for (const p of room.players.values()) {
    if (p.downed || p.dead || !p.revivingTargetId || !p.pose) continue;
    const target = room.players.get(p.revivingTargetId);
    if (!target || !target.downed || target.dead || !target.pose) {
      p.revivingTargetId = null;
      continue;
    }
    const dist = Math.hypot(p.pose.x - target.pose.x, p.pose.z - target.pose.z);
    if (dist <= REVIVE_RANGE) {
      activeRevivers.set(target.id, p);
    } else {
      p.revivingTargetId = null;
    }
  }

  for (const p of room.players.values()) {
    if (!p.downed || p.dead) continue;
    const reviver = activeRevivers.get(p.id);
    if (reviver) {
      p.reviveProgress += dt;
      if (p.reviveProgress >= REVIVE_DURATION) {
        p.downed = false;
        p.dead = false;
        p.hp = REVIVE_RESTORE_HP;
        p.bleedout = BLEEDOUT_DURATION;
        p.reviveProgress = 0;
        reviver.revivingTargetId = null;
        reviver.revives += 1;
        reviver.score += 150;
        room.teamScore += 150;
        if (p.pose) {
          p.pose.hp = REVIVE_RESTORE_HP;
          p.pose.downed = false;
          p.poseDirty = true;
        }
        broadcastRoom(room, {
          type: 'player_revived',
          targetId: p.id,
          targetName: p.username,
          reviverId: reviver.id,
          reviverName: reviver.username,
          hp: REVIVE_RESTORE_HP,
        });
        broadcastSquadUpdate(room);
      }
    } else {
      p.reviveProgress = Math.max(0, p.reviveProgress - dt * 0.75);
      p.bleedout = Math.max(0, p.bleedout - dt);
      if (p.bleedout <= 0) {
        p.dead = true;
        p.downed = true;
        broadcastRoom(room, {
          type: 'player_health',
          playerId: p.id,
          username: p.username,
          hp: 0,
          downed: true,
          dead: true,
          bleedout: 0,
          damage: 0,
          attackerType: 'walker',
          isBossSlam: false,
        });
        broadcastSquadUpdate(room);
        checkMatchOver(room);
      }
    }
  }

  if (room.matchOver) return;

  // 2. Wave spawning director
  let aliveZombies = 0;
  for (const z of room.zombies) if (!z.dead) aliveZombies++;

  if (room.wavePendingSpawns > 0) {
    room.spawnTimer -= dt;
    const maxActive = room.mode === 'horde' ? 24 : 18;
    if (room.spawnTimer <= 0 && aliveZombies < maxActive) {
      spawnOneWaveZombie(room);
      room.wavePendingSpawns--;
      room.spawnTimer = room.mode === 'horde' ? 0.6 : 1.05;
    }
  } else if (aliveZombies === 0) {
    room.waveClearDelay += dt;
    if (room.waveClearDelay >= 2.6) {
      room.waveClearDelay = 0;
      room.wave += 1;
      room.teamScore += 250 * room.wave;
      // Respawn/heal squad on new wave
      for (const p of room.players.values()) {
        if (p.dead || p.downed) {
          p.dead = false;
          p.downed = false;
          p.hp = 60;
          p.bleedout = BLEEDOUT_DURATION;
          p.reviveProgress = 0;
        } else {
          p.hp = Math.min(100, p.hp + 20);
        }
        if (p.pose) {
          p.pose.hp = Math.round(p.hp);
          p.pose.downed = false;
          p.poseDirty = true;
        }
      }
      beginServerWave(room);
      broadcastRoom(room, {
        type: 'wave_started',
        wave: room.wave,
        teamScore: room.teamScore,
      });
      broadcastSquadUpdate(room);
    }
  }

  // 3. Zombie AI & Attacks
  const aliveTargets = getAliveTargets(room);
  for (let i = room.zombies.length - 1; i >= 0; i--) {
    const z = room.zombies[i];
    if (z.dead) {
      z.deathTimer -= dt;
      if (z.deathTimer <= 0) {
        room.zombies.splice(i, 1);
      }
      continue;
    }

    z.attackCooldown = Math.max(0, z.attackCooldown - dt);
    z.attackAnimTimer = Math.max(0, z.attackAnimTimer - dt);

    if (aliveTargets.length === 0) continue;

    // Pick nearest alive, non-downed player
    let nearest = aliveTargets[0];
    let bestDist = Infinity;
    for (const t of aliveTargets) {
      const d = Math.hypot(t.pose!.x - z.x, t.pose!.z - z.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = t;
      }
    }

    const toX = nearest.pose!.x - z.x;
    const toZ = nearest.pose!.z - z.z;

    if (bestDist > z.attackRange * 0.88) {
      const baseAng = Math.atan2(toX, toZ);
      const flankWeight = bestDist > 5 && bestDist < 18 ? 0.38 : 0;
      const steerAng = baseAng + z.flankAngle * flankWeight;
      const dirX = Math.sin(steerAng);
      const dirZ = Math.cos(steerAng);

      // Separation from other alive zombies
      let sepX = 0;
      let sepZ = 0;
      for (let j = 0; j < room.zombies.length; j++) {
        if (i === j || room.zombies[j].dead) continue;
        const other = room.zombies[j];
        const ox = z.x - other.x;
        const oz = z.z - other.z;
        const minSep = z.radius + other.radius + 0.25;
        const d2 = ox * ox + oz * oz;
        if (d2 > 0.0001 && d2 < minSep * minSep) {
          const d = Math.sqrt(d2);
          sepX += (ox / d) * (minSep - d) * 2.2;
          sepZ += (oz / d) * (minSep - d) * 2.2;
        }
      }

      const resolved = resolveCircleCollision(
        z.x + (dirX * z.speed + sepX) * dt,
        z.z + (dirZ * z.speed + sepZ) * dt,
        z.radius
      );
      z.x = resolved.x;
      z.z = resolved.z;

      const targetYaw = Math.atan2(dirX, dirZ);
      let diff = targetYaw - z.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      z.yaw += diff * Math.min(1, dt * 8);
    } else {
      z.yaw = Math.atan2(toX, toZ);
      if (z.attackCooldown <= 0) {
        z.attackCooldown = z.type === 'runner' ? 0.75 : z.type === 'tank' ? 1.35 : 1.05;
        z.attackAnimTimer = 0.42;
        applyPlayerDamage(room, nearest, z.damage, z.type, false);
      }
    }

    if (z.type === 'boss') {
      z.bossSlamCooldown -= dt;
      if (z.bossSlamCooldown <= 0 && bestDist < 7.0) {
        z.bossSlamCooldown = 6.5;
        z.attackAnimTimer = 0.65;
        for (const t of aliveTargets) {
          if (Math.hypot(t.pose!.x - z.x, t.pose!.z - z.z) < 7.2) {
            applyPlayerDamage(room, t, 24, 'boss', true);
          }
        }
      }
    }
  }

  // 4. Broadcast zombie snapshot at ~20 Hz
  broadcastRoom(room, {
    type: 'zombies_snapshot',
    t: Date.now(),
    wave: room.wave,
    pendingSpawns: room.wavePendingSpawns,
    teamScore: room.teamScore,
    zombies: room.zombies.map((z) => ({
      id: z.id,
      type: z.type,
      x: Math.round(z.x * 100) / 100,
      z: Math.round(z.z * 100) / 100,
      yaw: Math.round(z.yaw * 100) / 100,
      hp: Math.round(z.hp),
      maxHp: z.maxHp,
      attacking: z.attackAnimTimer > 0,
      dead: z.dead,
    })),
  });

  // 5. Broadcast periodic squad update (every ~0.25s) so bleedout & revive progress bars stay smooth
  room.squadBroadcastTick += 1;
  if (room.squadBroadcastTick >= 5) {
    room.squadBroadcastTick = 0;
    broadcastSquadUpdate(room);
  }
}

function resetRoomToLobby(room: Room): void {
  room.started = false;
  room.matchOver = false;
  room.wave = 1;
  room.wavePendingSpawns = 0;
  room.zombies = [];
  room.teamScore = 0;
  for (const p of room.players.values()) {
    p.ready = p.isHost;
    p.hp = 100;
    p.downed = false;
    p.dead = false;
    p.bleedout = BLEEDOUT_DURATION;
    p.reviveProgress = 0;
    p.revivingTargetId = null;
    p.kills = 0;
    p.headshots = 0;
    p.revives = 0;
    p.score = 0;
  }
  broadcastRoom(room, { type: 'returned_to_lobby', code: room.code });
  broadcastRoomState(room);
}

function removePlayerFromRoom(session: PlayerSession, reason: 'left' | 'disconnected'): void {
  if (!session.roomCode) return;
  const code = session.roomCode;
  const room = rooms.get(code);
  session.roomCode = null;
  session.ready = false;
  session.pose = null;
  session.poseDirty = false;
  session.revivingTargetId = null;

  if (!room) return;
  const wasHost = session.isHost;
  session.isHost = false;
  room.players.delete(session.id);

  if (room.players.size === 0) {
    rooms.delete(code);
    console.log(`[room ${code}] deleted (empty)`);
    return;
  }

  let newHostId: string | null = null;
  let newHostName: string | null = null;
  if (wasHost) {
    const nextHost = Array.from(room.players.values()).sort((a, b) => a.slotIndex - b.slotIndex)[0];
    if (nextHost) {
      nextHost.isHost = true;
      newHostId = nextHost.id;
      newHostName = nextHost.username;
    }
  }

  broadcastRoom(room, {
    type: 'player_left',
    playerId: session.id,
    username: session.username,
    reason,
    newHostId,
    newHostName,
  });
  broadcastRoomState(room);
  if (room.started && !room.matchOver) {
    broadcastSquadUpdate(room);
    checkMatchOver(room);
  }
  console.log(`[room ${code}] ${session.username} ${reason} (${room.players.size}/${MAX_PLAYERS} remaining)`);
}

function handleMessage(session: PlayerSession, rawData: string): void {
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(rawData) as Record<string, unknown>;
  } catch {
    sendJson(session.ws, { type: 'error', message: 'Invalid JSON payload.' });
    return;
  }

  const type = typeof msg.type === 'string' ? msg.type : '';

  switch (type) {
    case 'create_room': {
      if (session.roomCode) {
        removePlayerFromRoom(session, 'left');
      }
      session.username = sanitizeUsername(msg.username);
      const code = generateRoomCode();
      const mode = sanitizeMode(msg.mode);
      session.roomCode = code;
      session.isHost = true;
      session.ready = true;
      session.slotIndex = 0;
      session.pose = null;
      session.poseDirty = false;

      const room: Room = {
        code,
        mode,
        started: false,
        matchOver: false,
        matchStartTime: 0,
        players: new Map([[session.id, session]]),
        createdAt: Date.now(),
        wave: 1,
        wavePendingSpawns: 0,
        spawnTimer: 0,
        waveClearDelay: 0,
        nextZombieId: 1,
        zombies: [],
        teamScore: 0,
        squadBroadcastTick: 0,
      };
      rooms.set(code, room);

      sendJson(session.ws, {
        type: 'room_joined',
        playerId: session.id,
        code,
      });
      broadcastRoomState(room);
      console.log(`[room ${code}] created by ${session.username} (mode: ${mode})`);
      break;
    }

    case 'join_room': {
      if (session.roomCode) {
        removePlayerFromRoom(session, 'left');
      }
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
      const room = rooms.get(code);
      if (!room) {
        sendJson(session.ws, { type: 'error', message: `Room "${code || '???'}" not found.` });
        return;
      }
      if (room.started) {
        sendJson(session.ws, { type: 'error', message: `Room ${code} is already in progress.` });
        return;
      }
      if (room.players.size >= MAX_PLAYERS) {
        sendJson(session.ws, { type: 'error', message: `Room ${code} is full (${MAX_PLAYERS}/${MAX_PLAYERS}).` });
        return;
      }

      session.username = sanitizeUsername(msg.username);
      session.roomCode = code;
      session.isHost = false;
      session.ready = false;
      session.slotIndex = allocateSlotIndex(room);
      session.pose = null;
      session.poseDirty = false;
      room.players.set(session.id, session);

      sendJson(session.ws, {
        type: 'room_joined',
        playerId: session.id,
        code,
      });
      broadcastRoomState(room);
      console.log(`[room ${code}] ${session.username} joined (${room.players.size}/${MAX_PLAYERS})`);
      break;
    }

    case 'toggle_ready': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room || room.started) return;
      session.ready = !session.ready;
      broadcastRoomState(room);
      break;
    }

    case 'start_match': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room) return;
      if (!session.isHost) {
        sendJson(session.ws, { type: 'error', message: 'Only the room host can start the match.' });
        return;
      }
      if (room.started) return;
      if (room.players.size < MIN_PLAYERS_TO_START) {
        sendJson(session.ws, {
          type: 'error',
          message: `Need at least ${MIN_PLAYERS_TO_START} operators to deploy.`,
        });
        return;
      }
      const allReady = Array.from(room.players.values()).every((p) => p.ready);
      if (!allReady) {
        sendJson(session.ws, {
          type: 'error',
          message: 'All squad members must be READY before deployment.',
        });
        return;
      }

      room.started = true;
      room.matchOver = false;
      room.matchStartTime = Date.now();
      room.wave = 1;
      room.teamScore = 0;
      room.zombies = [];
      room.nextZombieId = 1;

      const spawns: Record<string, { x: number; z: number; yaw: number }> = {};
      for (const player of room.players.values()) {
        const slot = SPAWN_SLOTS[player.slotIndex % SPAWN_SLOTS.length];
        spawns[player.id] = { x: slot.x, z: slot.z, yaw: slot.yaw };
        player.hp = 100;
        player.downed = false;
        player.dead = false;
        player.bleedout = BLEEDOUT_DURATION;
        player.reviveProgress = 0;
        player.revivingTargetId = null;
        player.kills = 0;
        player.headshots = 0;
        player.revives = 0;
        player.score = 0;
        player.pose = {
          x: slot.x,
          y: 1.72,
          z: slot.z,
          yaw: slot.yaw,
          pitch: 0,
          crouch: false,
          sprint: false,
          weapon: 'rifle',
          hp: 100,
          downed: false,
        };
        player.poseDirty = true;
      }

      beginServerWave(room);

      broadcastRoom(room, {
        type: 'match_started',
        code: room.code,
        mode: room.mode,
        spawns,
        players: serializeRoomState(room).players,
      });
      broadcastRoomState(room);
      broadcastSquadUpdate(room);
      console.log(`[room ${room.code}] match started with ${room.players.size} players`);
      break;
    }

    case 'return_to_lobby': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room || !room.matchOver) return;
      resetRoomToLobby(room);
      break;
    }

    case 'leave_room': {
      removePlayerFromRoom(session, 'left');
      sendJson(session.ws, { type: 'room_left' });
      break;
    }

    case 'player_pose': {
      if (!session.roomCode) return;
      const room = rooms.get(session.roomCode);
      if (!room || !room.started || room.matchOver) return;
      const p = msg.pose as Partial<PlayerPose> | undefined;
      if (!p || typeof p.x !== 'number' || typeof p.y !== 'number' || typeof p.z !== 'number') {
        return;
      }
      // Server owns hp & downed; clients only update movement/aim/weapon
      session.pose = {
        x: session.downed && session.pose ? session.pose.x : p.x,
        y: session.downed ? 0.9 : p.y,
        z: session.downed && session.pose ? session.pose.z : p.z,
        yaw: typeof p.yaw === 'number' ? p.yaw : 0,
        pitch: typeof p.pitch === 'number' ? p.pitch : 0,
        crouch: session.downed ? true : Boolean(p.crouch),
        sprint: session.downed ? false : Boolean(p.sprint),
        weapon: sanitizeWeapon(p.weapon),
        hp: Math.round(session.hp),
        downed: session.downed,
      };
      session.poseDirty = true;
      break;
    }

    case 'weapon_fire': {
      if (!session.roomCode || session.downed || session.dead) return;
      const room = rooms.get(session.roomCode);
      if (!room || !room.started || room.matchOver) return;

      const weapon = sanitizeWeapon(msg.weapon);
      const spec = WEAPON_STATS[weapon];
      const upgradeLevel = Math.max(1, Math.min(4, Number(msg.upgradeLevel) || 1));
      const dmgMult = 1 + (upgradeLevel - 1) * 0.28;

      const origin = msg.origin as { x: number; y: number; z: number } | undefined;
      const hitPoint = msg.hitPoint as { x: number; y: number; z: number } | undefined;
      if (origin && hitPoint) {
        broadcastRoom(
          room,
          {
            type: 'remote_fire',
            playerId: session.id,
            weapon,
            origin,
            hitPoint,
          },
          session.id
        );
      }

      const hits = Array.isArray(msg.hits) ? msg.hits.slice(0, spec.maxHitsPerShot) : [];
      for (const h of hits) {
        const entry = h as { zombieId?: unknown; isHead?: unknown };
        const zId = Number(entry.zombieId);
        if (!Number.isFinite(zId)) continue;
        const isHead = Boolean(entry.isHead);
        const dmg = spec.damage * dmgMult * (isHead ? spec.headshotMult : 1.0);
        applyZombieDamage(room, zId, dmg, session, isHead);
      }
      break;
    }

    case 'grenade_explode': {
      if (!session.roomCode || session.downed || session.dead) return;
      const room = rooms.get(session.roomCode);
      if (!room || !room.started || room.matchOver) return;
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;

      const blastRadius = 9.5;
      for (const zmb of [...room.zombies]) {
        if (zmb.dead) continue;
        const d = Math.hypot(zmb.x - x, zmb.z - z);
        if (d <= blastRadius) {
          const dmg = (1 - d / blastRadius) * 320 + 80;
          applyZombieDamage(room, zmb.id, dmg, session, false);
        }
      }

      broadcastRoom(
        room,
        {
          type: 'remote_grenade',
          playerId: session.id,
          x,
          y,
          z,
        },
        session.id
      );
      break;
    }

    case 'player_reload': {
      if (!session.roomCode || session.downed || session.dead) return;
      const room = rooms.get(session.roomCode);
      if (!room || !room.started || room.matchOver) return;
      broadcastRoom(room, { type: 'remote_reload', playerId: session.id }, session.id);
      break;
    }

    case 'player_heal': {
      if (!session.roomCode || session.downed || session.dead) return;
      const room = rooms.get(session.roomCode);
      if (!room || !room.started || room.matchOver) return;
      const amount = Math.max(0, Math.min(50, Number(msg.amount) || 0));
      if (amount <= 0) return;
      session.hp = Math.min(100, session.hp + amount);
      if (session.pose) {
        session.pose.hp = Math.round(session.hp);
        session.poseDirty = true;
      }
      broadcastSquadUpdate(room);
      break;
    }

    case 'revive_action': {
      if (!session.roomCode || session.downed || session.dead) return;
      const room = rooms.get(session.roomCode);
      if (!room || !room.started || room.matchOver) return;
      session.revivingTargetId = typeof msg.targetId === 'string' && msg.targetId.length > 0 ? msg.targetId : null;
      break;
    }

    default:
      sendJson(session.ws, { type: 'error', message: `Unknown message type: ${type}` });
      break;
  }
}

const wss = new WebSocketServer({ port: PORT });

wss.on('connection', (ws) => {
  const session: PlayerSession = {
    id: crypto.randomUUID().slice(0, 8),
    username: 'OPERATOR',
    ws,
    roomCode: null,
    isHost: false,
    ready: false,
    connected: true,
    slotIndex: 0,
    pose: null,
    poseDirty: false,
    isAlive: true,
    hp: 100,
    downed: false,
    dead: false,
    bleedout: BLEEDOUT_DURATION,
    reviveProgress: 0,
    revivingTargetId: null,
    kills: 0,
    headshots: 0,
    revives: 0,
    score: 0,
  };
  sessions.set(ws, session);

  sendJson(ws, {
    type: 'welcome',
    playerId: session.id,
    serverVersion: '3.0.0',
  });

  ws.on('pong', () => {
    session.isAlive = true;
  });

  ws.on('message', (data) => {
    handleMessage(session, data.toString());
  });

  ws.on('close', () => {
    session.connected = false;
    removePlayerFromRoom(session, 'disconnected');
    sessions.delete(ws);
  });

  ws.on('error', () => {
    session.connected = false;
    removePlayerFromRoom(session, 'disconnected');
    sessions.delete(ws);
  });
});

// ~20 Hz simulation + pose & zombie snapshot loop
const simLoopInterval = setInterval(() => {
  for (const room of rooms.values()) {
    if (!room.started || room.matchOver) continue;

    // Relay dirty player poses to peers
    if (room.players.size >= 2) {
      let anyDirty = false;
      for (const player of room.players.values()) {
        if (player.poseDirty) {
          anyDirty = true;
          break;
        }
      }
      if (anyDirty) {
        for (const recipient of room.players.values()) {
          if (recipient.ws.readyState !== WebSocket.OPEN) continue;
          const peers: Array<{ id: string; username: string; pose: PlayerPose }> = [];
          for (const other of room.players.values()) {
            if (other.id === recipient.id || !other.pose) continue;
            peers.push({
              id: other.id,
              username: other.username,
              pose: other.pose,
            });
          }
          if (peers.length > 0) {
            sendJson(recipient.ws, {
              type: 'poses_update',
              t: Date.now(),
              peers,
            });
          }
        }
        for (const player of room.players.values()) {
          player.poseDirty = false;
        }
      }
    }

    // Step authoritative wave director, zombie AI, bleedout & revives
    stepRoomSimulation(room, SIM_DT);
  }
}, SIM_TICK_MS);

// Heartbeat check every 25s to prune dead sockets
const heartbeatInterval = setInterval(() => {
  for (const [ws, session] of sessions.entries()) {
    if (!session.isAlive) {
      ws.terminate();
      continue;
    }
    session.isAlive = false;
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
    }
  }
}, 25_000);

wss.on('close', () => {
  clearInterval(simLoopInterval);
  clearInterval(heartbeatInterval);
});

console.log(`Deadfall Protocol WebSocket server (v3 Co-Op) listening on ws://localhost:${PORT}`);
