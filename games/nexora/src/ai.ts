import * as THREE from 'three';
import type { HeroId } from './types';
import { HEROES } from './heroes';
import type { ArenaWorld } from './arena';
import type { CharacterRig } from './heroMesh';
import type { VfxSystem } from './vfx';

export type AIState = 'patrol' | 'pursue' | 'strafe' | 'cover' | 'training_idle' | 'training_move';

export interface EnemyUnit {
  id: number;
  name: string;
  heroId: HeroId | 'training_bot';
  isTrainingBot: boolean;
  isBoss: boolean;
  bossTitle: string | null;
  rig: CharacterRig;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  state: AIState;
  stateTimer: number;
  fireCooldown: number;
  specialCooldown: number;
  strafeDir: number;
  disruptTimer: number;
  freezeTimer: number;
  targetPoint: THREE.Vector3;
  homePos: THREE.Vector3;
  moveRange: number;
  movePhase: number;
  accentColor: number;
  moveSpeed: number;
  damage: number;
  fireInterval: number;
}

export interface AITarget {
  pos: THREE.Vector3;
  alive: boolean;
  invisible: boolean;
}

const tmpDir = new THREE.Vector3();
const tmpEye = new THREE.Vector3();
const tmpTargetEye = new THREE.Vector3();
const tmpMuzzle = new THREE.Vector3();

export function createEnemyUnit(
  id: number,
  heroId: HeroId | 'training_bot',
  rig: CharacterRig,
  spawnPos: THREE.Vector3,
  difficultyScale: number,
  isTrainingBot: boolean,
  trainingMoving = false,
  trainingRange = 0,
  bossTitle: string | null = null
): EnemyUnit {
  const isBot = isTrainingBot || heroId === 'training_bot';
  const isBoss = Boolean(bossTitle) && !isBot;
  const cfg = isBot ? null : HEROES[heroId as HeroId];
  const baseHp = isBot ? 150 : Math.round((cfg!.maxHp * 0.72) * difficultyScale);
  const maxHp = isBoss ? Math.round(baseHp * 3.4) : baseHp;
  const accentColor = isBot ? 0xff6b2b : cfg!.accentColor;

  rig.root.position.copy(spawnPos);
  rig.root.scale.setScalar(isBoss ? 1.42 : 1.0);
  rig.setHpRatio(1);

  return {
    id,
    name: isBot
      ? trainingMoving
        ? `STRF-BOT ${id}`
        : `TRG-BOT ${id}`
      : isBoss
        ? bossTitle!
        : `AI ${cfg!.name}`,
    heroId,
    isTrainingBot: isBot,
    isBoss,
    bossTitle,
    rig,
    pos: spawnPos.clone(),
    vel: new THREE.Vector3(),
    yaw: 0,
    hp: maxHp,
    maxHp,
    alive: true,
    respawnTimer: 0,
    state: isBot ? (trainingMoving ? 'training_move' : 'training_idle') : 'patrol',
    stateTimer: 1.5 + Math.random() * 2,
    fireCooldown: 1.0 + Math.random() * 0.8,
    specialCooldown: isBoss ? 4.2 : 99,
    strafeDir: Math.random() < 0.5 ? -1 : 1,
    disruptTimer: 0,
    freezeTimer: 0,
    targetPoint: spawnPos.clone(),
    homePos: spawnPos.clone(),
    moveRange: trainingRange,
    movePhase: Math.random() * Math.PI * 2,
    accentColor,
    moveSpeed: isBot
      ? 4.2
      : (cfg!.moveSpeed * (isBoss ? 0.56 : 0.68)) * Math.min(1.25, 0.92 + difficultyScale * 0.08),
    damage: isBot ? 0 : Math.round((isBoss ? 15 : 10) * difficultyScale),
    fireInterval: isBot ? 99 : Math.max(0.36, (isBoss ? 0.82 : 1.05) / difficultyScale),
  };
}

export function updateEnemyAI(
  enemy: EnemyUnit,
  dt: number,
  playerPos: THREE.Vector3,
  playerAlive: boolean,
  playerInvisible: boolean,
  arena: ArenaWorld,
  vfx: VfxSystem,
  camera: THREE.Camera,
  allowRespawn: boolean,
  onEnemyShootSfx: (heroId: HeroId) => void,
  extraTargets?: AITarget[]
): void {
  // Billboard enemy HP bar toward camera
  if (enemy.rig.hpBarGroup) {
    enemy.rig.hpBarGroup.visible = enemy.alive;
    if (enemy.alive) {
      enemy.rig.hpBarGroup.quaternion.copy(camera.quaternion);
    }
  }

  if (!enemy.alive) {
    enemy.rig.updateAnim(dt, 0, false, true, 0);
    if (allowRespawn) {
      enemy.respawnTimer -= dt;
      if (enemy.respawnTimer <= 0) {
        enemy.alive = true;
        enemy.hp = enemy.maxHp;
        enemy.disruptTimer = 0;
        enemy.freezeTimer = 0;
        enemy.vel.set(0, 0, 0);
        if (enemy.isTrainingBot) {
          enemy.pos.copy(enemy.homePos);
        } else {
          const sp = arena.enemySpawns[Math.floor(Math.random() * arena.enemySpawns.length)];
          enemy.pos.copy(sp);
        }
        enemy.rig.root.position.copy(enemy.pos);
        enemy.rig.setHpRatio(1);
      }
    }
    return;
  }

  if (enemy.disruptTimer > 0) {
    enemy.disruptTimer = Math.max(0, enemy.disruptTimer - dt);
  }
  if (enemy.freezeTimer > 0) {
    enemy.freezeTimer = Math.max(0, enemy.freezeTimer - dt);
  }
  const speedMult = enemy.freezeTimer > 0 ? 0.25 : enemy.disruptTimer > 0 ? 0.35 : 1.0;

  // Pick nearest alive visible target (local player or Co-op teammates)
  let targetPos = playerPos;
  let targetAlive = playerAlive;
  let targetInvisible = playerInvisible;
  let bestDist = playerAlive && !playerInvisible ? enemy.pos.distanceTo(playerPos) : Infinity;

  if (extraTargets && extraTargets.length > 0) {
    for (const t of extraTargets) {
      if (!t.alive || t.invisible) continue;
      const d = enemy.pos.distanceTo(t.pos);
      if (d < bestDist) {
        bestDist = d;
        targetPos = t.pos;
        targetAlive = true;
        targetInvisible = false;
      }
    }
  }

  // Training bots
  if (enemy.isTrainingBot) {
    let horizSpeed = 0;
    if (enemy.state === 'training_move' && enemy.moveRange > 0) {
      enemy.movePhase += dt * 1.45 * speedMult;
      const targetX = enemy.homePos.x + Math.sin(enemy.movePhase) * enemy.moveRange;
      const dx = targetX - enemy.pos.x;
      enemy.pos.x += dx * Math.min(1, dt * 6);
      horizSpeed = Math.abs(dx) / Math.max(dt, 0.001);
    }
    // Face player
    enemy.yaw = Math.atan2(enemy.pos.x - targetPos.x, enemy.pos.z - targetPos.z);
    enemy.rig.root.position.copy(enemy.pos);
    enemy.rig.root.rotation.y = enemy.yaw;
    enemy.rig.updateAnim(dt, Math.min(horizSpeed, 6), false, false, 0);
    return;
  }

  // Combat AI
  enemy.stateTimer -= dt;
  enemy.fireCooldown -= dt * (enemy.freezeTimer > 0 ? 0.5 : 1.0);
  if (enemy.isBoss) {
    enemy.specialCooldown -= dt;
  }

  tmpEye.set(enemy.pos.x, enemy.pos.y + (enemy.isBoss ? 2.0 : 1.45), enemy.pos.z);
  tmpTargetEye.set(targetPos.x, targetPos.y + 1.35, targetPos.z);
  const distToPlayer = enemy.pos.distanceTo(targetPos);
  const canSeePlayer =
    targetAlive &&
    !targetInvisible &&
    distToPlayer < 48 &&
    arena.hasLineOfSight(tmpEye, tmpTargetEye);

  // State transitions
  if (!targetAlive || targetInvisible) {
    if (enemy.state !== 'patrol') {
      enemy.state = 'patrol';
      enemy.targetPoint.copy(arena.patrolPoints[Math.floor(Math.random() * arena.patrolPoints.length)]);
      enemy.stateTimer = 3.0;
    }
  } else if (!enemy.isBoss && enemy.hp < enemy.maxHp * 0.36 && enemy.state !== 'cover' && enemy.stateTimer <= 0.5) {
    // Seek cover when low HP (Bosses stand their ground!)
    enemy.state = 'cover';
    enemy.stateTimer = 2.6;
    let bestCover = arena.coverSpots[0];
    let bestScore = Infinity;
    for (const c of arena.coverSpots) {
      const dEnemy = c.pos.distanceTo(enemy.pos);
      const dPlayer = c.pos.distanceTo(targetPos);
      const score = dEnemy - Math.min(dPlayer, 18) * 0.5;
      if (score < bestScore) {
        bestScore = score;
        bestCover = c;
      }
    }
    if (bestCover) enemy.targetPoint.copy(bestCover.pos);
  } else if (canSeePlayer) {
    if (distToPlayer < 22) {
      if (enemy.state !== 'strafe') {
        enemy.state = 'strafe';
        enemy.strafeDir = Math.random() < 0.5 ? -1 : 1;
        enemy.stateTimer = 1.4 + Math.random() * 1.4;
      } else if (enemy.stateTimer <= 0) {
        enemy.strafeDir *= -1;
        enemy.stateTimer = 1.2 + Math.random() * 1.4;
      }
    } else {
      enemy.state = 'pursue';
    }
  } else {
    if (enemy.state === 'strafe' || enemy.state === 'cover') {
      if (enemy.stateTimer <= 0) {
        enemy.state = 'pursue';
      }
    } else if (enemy.state === 'patrol') {
      if (enemy.pos.distanceTo(enemy.targetPoint) < 2.2 || enemy.stateTimer <= 0) {
        enemy.targetPoint.copy(arena.patrolPoints[Math.floor(Math.random() * arena.patrolPoints.length)]);
        enemy.stateTimer = 3.5;
      }
      if (distToPlayer < 26 && targetAlive && !targetInvisible) {
        enemy.state = 'pursue';
      }
    }
  }

  // Movement vector
  let moveX = 0;
  let moveZ = 0;
  const spd = enemy.moveSpeed * speedMult;

  if (enemy.state === 'patrol' || enemy.state === 'cover') {
    tmpDir.subVectors(enemy.targetPoint, enemy.pos);
    tmpDir.y = 0;
    const len = tmpDir.length();
    if (len > 0.6) {
      tmpDir.divideScalar(len);
      moveX = tmpDir.x * spd;
      moveZ = tmpDir.z * spd;
    }
  } else if (enemy.state === 'pursue') {
    tmpDir.subVectors(targetPos, enemy.pos);
    tmpDir.y = 0;
    const len = tmpDir.length();
    if (len > 1.2) {
      tmpDir.divideScalar(len);
      moveX = tmpDir.x * spd;
      moveZ = tmpDir.z * spd;
    }
  } else if (enemy.state === 'strafe') {
    tmpDir.subVectors(targetPos, enemy.pos);
    tmpDir.y = 0;
    const len = Math.max(0.01, tmpDir.length());
    tmpDir.divideScalar(len);
    const perpX = -tmpDir.z * enemy.strafeDir;
    const perpZ = tmpDir.x * enemy.strafeDir;
    const radial = len < 9 ? -0.45 : len > 18 ? 0.55 : 0;
    moveX = (perpX * 0.85 + tmpDir.x * radial) * spd;
    moveZ = (perpZ * 0.85 + tmpDir.z * radial) * spd;
  }

  // Apply knockback decay + movement
  enemy.vel.x = THREE.MathUtils.lerp(enemy.vel.x, moveX, Math.min(1, dt * 7));
  enemy.vel.z = THREE.MathUtils.lerp(enemy.vel.z, moveZ, Math.min(1, dt * 7));
  enemy.vel.y -= 22 * dt;

  enemy.pos.x += enemy.vel.x * dt;
  enemy.pos.z += enemy.vel.z * dt;
  enemy.pos.y += enemy.vel.y * dt;

  arena.resolveHorizontalCollision(enemy.pos, enemy.isBoss ? 0.74 : 0.52, 1.85);
  const groundY = arena.getGroundHeight(enemy.pos.x, enemy.pos.z, enemy.pos.y);
  if (enemy.pos.y <= groundY) {
    enemy.pos.y = groundY;
    enemy.vel.y = 0;
  }

  // Facing direction (model faces -Z locally)
  const lookTargetX = canSeePlayer ? targetPos.x : enemy.pos.x + enemy.vel.x;
  const lookTargetZ = canSeePlayer ? targetPos.z : enemy.pos.z + enemy.vel.z;
  const dx = enemy.pos.x - lookTargetX;
  const dz = enemy.pos.z - lookTargetZ;
  if (dx * dx + dz * dz > 0.02) {
    const desiredYaw = Math.atan2(dx, dz);
    let diff = desiredYaw - enemy.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    enemy.yaw += diff * Math.min(1, dt * 10);
  }

  // Boss special fan-volley attack
  if (enemy.isBoss && canSeePlayer && enemy.specialCooldown <= 0 && enemy.disruptTimer <= 0) {
    enemy.specialCooldown = 5.0;
    enemy.rig.ultAnimTimer = 0.85;
    enemy.rig.getMuzzleWorldPos(tmpMuzzle);
    vfx.spawnRing(enemy.pos, enemy.accentColor, 0.8, 7.0, 0.5);
    tmpDir.subVectors(tmpTargetEye, tmpMuzzle).normalize();
    for (const spreadAngle of [-0.22, -0.11, 0, 0.11, 0.22]) {
      const v = tmpDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), spreadAngle).multiplyScalar(32);
      vfx.spawnOrb(tmpMuzzle, v, 'enemy', Math.round(enemy.damage * 1.15), 0, enemy.accentColor, 0.85);
    }
    if (enemy.heroId !== 'training_bot') {
      onEnemyShootSfx(enemy.heroId);
    }
  } else if (canSeePlayer && enemy.fireCooldown <= 0 && enemy.disruptTimer <= 0) {
    enemy.fireCooldown = enemy.fireInterval * (0.85 + Math.random() * 0.35);
    enemy.rig.recoil = 1.0;
    enemy.rig.getMuzzleWorldPos(tmpMuzzle);

    tmpDir.subVectors(tmpTargetEye, tmpMuzzle).normalize();
    tmpDir.x += (Math.random() - 0.5) * 0.08;
    tmpDir.y += (Math.random() - 0.5) * 0.05;
    tmpDir.z += (Math.random() - 0.5) * 0.08;
    tmpDir.normalize();

    const boltSpeed = 36;
    vfx.spawnOrb(
      tmpMuzzle,
      tmpDir.clone().multiplyScalar(boltSpeed),
      'enemy',
      enemy.damage,
      0,
      enemy.accentColor,
      enemy.isBoss ? 0.72 : 0.55
    );
    vfx.spawnSparks(tmpMuzzle, enemy.accentColor, 3, 4);
    if (enemy.heroId !== 'training_bot') {
      onEnemyShootSfx(enemy.heroId);
    }
  }

  enemy.rig.root.position.copy(enemy.pos);
  enemy.rig.root.rotation.y = enemy.yaw;
  const horizSpd = Math.hypot(enemy.vel.x, enemy.vel.z);
  enemy.rig.updateAnim(dt, horizSpd, enemy.pos.y > groundY + 0.15, false, 0);
}
