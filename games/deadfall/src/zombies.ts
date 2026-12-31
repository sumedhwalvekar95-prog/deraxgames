import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { ZombieType } from './types';
import type { CityWorld } from './world';

export interface ZombieEntity {
  id: number;
  type: ZombieType;
  root: THREE.Object3D;
  torso: THREE.Object3D | null;
  head: THREE.Object3D | null;
  armL: THREE.Object3D | null;
  forearmL: THREE.Object3D | null;
  armR: THREE.Object3D | null;
  forearmR: THREE.Object3D | null;
  legL: THREE.Object3D | null;
  shinL: THREE.Object3D | null;
  legR: THREE.Object3D | null;
  shinR: THREE.Object3D | null;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  attackRange: number;
  attackCooldown: number;
  attackAnimTimer: number;
  scoreValue: number;
  radius: number;
  alerted: boolean;
  flankAngle: number;
  animPhase: number;
  hitFlash: number;
  dead: boolean;
  deathTimer: number;
  deathDir: number; // -1 backward, 1 forward/side collapse
  roarCooldown: number;
  bossSlamCooldown: number;
  netTargetX?: number;
  netTargetZ?: number;
  netTargetYaw?: number;
}

interface ZombieConfig {
  hp: number;
  speed: number;
  damage: number;
  attackRange: number;
  score: number;
  radius: number;
  scale: number;
  modelKey: ZombieType;
}

const ZOMBIE_CONFIGS: Record<ZombieType, ZombieConfig> = {
  walker: { hp: 90, speed: 3.1, damage: 14, attackRange: 1.9, score: 100, radius: 0.55, scale: 1.0, modelKey: 'walker' },
  runner: { hp: 65, speed: 5.7, damage: 12, attackRange: 1.85, score: 140, radius: 0.50, scale: 0.98, modelKey: 'runner' },
  crawler: { hp: 58, speed: 2.35, damage: 10, attackRange: 1.65, score: 120, radius: 0.55, scale: 1.0, modelKey: 'crawler' },
  tank: { hp: 320, speed: 2.35, damage: 28, attackRange: 2.35, score: 300, radius: 0.78, scale: 1.08, modelKey: 'tank' },
  boss: { hp: 1100, speed: 3.3, damage: 38, attackRange: 3.2, score: 1000, radius: 1.0, scale: 1.15, modelKey: 'boss' },
};

export class ZombieManager {
  public zombies: ZombieEntity[] = [];
  private templates: Record<ZombieType, THREE.Object3D | null> = {
    walker: null,
    runner: null,
    crawler: null,
    tank: null,
    boss: null,
  };
  private contactShadowMat: THREE.ShaderMaterial;
  private contactShadowGeo: THREE.PlaneGeometry;
  private nextId = 1;
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.contactShadowGeo = new THREE.PlaneGeometry(1.5, 1.5);
    this.contactShadowGeo.rotateX(-Math.PI / 2);
    this.contactShadowMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      uniforms: { uOpacity: { value: 0.56 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float d = length(vUv - 0.5) * 2.0;
          float alpha = (1.0 - smoothstep(0.15, 1.0, d)) * uOpacity;
          gl_FragColor = vec4(0.02, 0.03, 0.05, alpha);
        }
      `,
    });
  }

  public async loadModels(loader: GLTFLoader): Promise<void> {
    const [w, r, c, t, b] = await Promise.all([
      loader.loadAsync('assets/models/zombie_walker.glb'),
      loader.loadAsync('assets/models/zombie_runner.glb'),
      loader.loadAsync('assets/models/zombie_crawler.glb'),
      loader.loadAsync('assets/models/zombie_tank.glb'),
      loader.loadAsync('assets/models/zombie_boss.glb'),
    ]);
    const prep = (obj: THREE.Object3D) => {
      obj.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
    };
    prep(w.scene);
    prep(r.scene);
    prep(c.scene);
    prep(t.scene);
    prep(b.scene);
    this.templates.walker = w.scene;
    this.templates.runner = r.scene;
    this.templates.crawler = c.scene;
    this.templates.tank = t.scene;
    this.templates.boss = b.scene;
  }

  public clearAll(): void {
    for (const z of this.zombies) {
      this.scene.remove(z.root);
    }
    this.zombies = [];
  }

  public spawn(
    type: ZombieType,
    x: number,
    z: number,
    hpMult = 1.0,
    preAlerted = false,
    forcedId?: number
  ): ZombieEntity | null {
    const cfg = ZOMBIE_CONFIGS[type];
    const tpl = this.templates[cfg.modelKey];
    if (!tpl) return null;

    const root = new THREE.Group();
    const model = tpl.clone(true);
    model.scale.setScalar(cfg.scale);
    root.add(model);

    const id = forcedId !== undefined ? forcedId : this.nextId++;
    if (forcedId !== undefined && forcedId >= this.nextId) {
      this.nextId = forcedId + 1;
    }
    const torso = model.getObjectByName('Torso') ?? null;
    const head = model.getObjectByName('Head') ?? null;
    const armL = model.getObjectByName('ArmL') ?? null;
    const forearmL = model.getObjectByName('ForearmL') ?? null;
    const armR = model.getObjectByName('ArmR') ?? null;
    const forearmR = model.getObjectByName('ForearmR') ?? null;
    const legL = model.getObjectByName('LegL') ?? null;
    const shinL = model.getObjectByName('ShinL') ?? null;
    const legR = model.getObjectByName('LegR') ?? null;
    const shinR = model.getObjectByName('ShinR') ?? null;

    model.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.userData.zombieId = id;
        child.userData.isHead = false;
      }
    });
    if (head) {
      head.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.userData.zombieId = id;
          child.userData.isHead = true;
        }
      });
    }

    // Crawler low-profile dragging base pose
    if (type === 'crawler' && torso) {
      torso.rotation.x = Math.PI * 0.40;
      torso.position.y = 0.22;
    }

    // Grounded contact shadow decal
    const shadow = new THREE.Mesh(this.contactShadowGeo, this.contactShadowMat);
    shadow.position.y = 0.025;
    shadow.scale.setScalar(cfg.radius * 2.0);
    root.add(shadow);

    root.position.set(x, 0, z);
    this.scene.add(root);

    const maxHp = Math.round(cfg.hp * hpMult);
    const entity: ZombieEntity = {
      id,
      type,
      root,
      torso,
      head,
      armL,
      forearmL,
      armR,
      forearmR,
      legL,
      shinL,
      legR,
      shinR,
      hp: maxHp,
      maxHp,
      speed: cfg.speed * (0.94 + Math.random() * 0.14),
      damage: cfg.damage,
      attackRange: cfg.attackRange,
      attackCooldown: 0,
      attackAnimTimer: 0,
      scoreValue: cfg.score,
      radius: cfg.radius,
      alerted: preAlerted,
      flankAngle: (Math.random() - 0.5) * 1.15,
      animPhase: Math.random() * Math.PI * 2,
      hitFlash: 0,
      dead: false,
      deathTimer: 0,
      deathDir: Math.random() < 0.65 ? -1 : 1,
      roarCooldown: 2 + Math.random() * 6,
      bossSlamCooldown: 5.5,
    };
    this.zombies.push(entity);
    return entity;
  }

  public alertWithinRadius(origin: THREE.Vector3, radius: number): void {
    const rSq = radius * radius;
    for (const z of this.zombies) {
      if (z.dead || z.alerted) continue;
      const dx = z.root.position.x - origin.x;
      const dz = z.root.position.z - origin.z;
      if (dx * dx + dz * dz <= rSq) {
        z.alerted = true;
      }
    }
  }

  public getRaycastTargets(): THREE.Object3D[] {
    const arr: THREE.Object3D[] = [];
    for (const z of this.zombies) {
      if (!z.dead) arr.push(z.root);
    }
    return arr;
  }

  public getAliveCount(): number {
    let n = 0;
    for (const z of this.zombies) if (!z.dead) n++;
    return n;
  }

  public getActiveBoss(): ZombieEntity | null {
    for (const z of this.zombies) {
      if (!z.dead && z.type === 'boss') return z;
    }
    return null;
  }

  public damageZombie(
    id: number,
    amount: number
  ): { killed: boolean; zombie: ZombieEntity | null } {
    const z = this.zombies.find((item) => item.id === id);
    if (!z || z.dead) return { killed: false, zombie: null };
    z.hp -= amount;
    z.alerted = true;
    z.hitFlash = 0.18;
    if (z.hp <= 0) {
      z.hp = 0;
      z.dead = true;
      z.deathTimer = 2.6;
      return { killed: true, zombie: z };
    }
    return { killed: false, zombie: z };
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    world: CityWorld,
    isMenuDemo: boolean,
    callbacks: {
      onPlayerHit: (dmg: number, isBossSlam: boolean) => void;
      onZombieSound: (key: string, dist: number) => void;
    }
  ): void {
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];

      if (z.dead) {
        z.deathTimer -= dt;
        const k = Math.min(1, dt * 7.5);
        // Varied ragdoll-style collapse with natural limb splay
        const targetPitch = z.type === 'crawler' ? 0.15 : z.deathDir < 0 ? -Math.PI * 0.48 : Math.PI * 0.46;
        z.root.rotation.x = THREE.MathUtils.lerp(z.root.rotation.x, targetPitch, k);
        z.root.rotation.z = THREE.MathUtils.lerp(z.root.rotation.z, z.flankAngle * 0.35, k);
        z.root.position.y = THREE.MathUtils.lerp(z.root.position.y, 0.14, k);

        if (z.armL) {
          z.armL.rotation.x = THREE.MathUtils.lerp(z.armL.rotation.x, -0.35, k);
          z.armL.rotation.z = THREE.MathUtils.lerp(z.armL.rotation.z, 0.65, k);
        }
        if (z.armR) {
          z.armR.rotation.x = THREE.MathUtils.lerp(z.armR.rotation.x, -0.25, k);
          z.armR.rotation.z = THREE.MathUtils.lerp(z.armR.rotation.z, -0.72, k);
        }
        if (z.forearmL) z.forearmL.rotation.x = THREE.MathUtils.lerp(z.forearmL.rotation.x, -0.4, k);
        if (z.forearmR) z.forearmR.rotation.x = THREE.MathUtils.lerp(z.forearmR.rotation.x, -0.5, k);
        if (z.shinL) z.shinL.rotation.x = THREE.MathUtils.lerp(z.shinL.rotation.x, 0.55, k);
        if (z.shinR) z.shinR.rotation.x = THREE.MathUtils.lerp(z.shinR.rotation.x, 0.25, k);

        if (z.deathTimer <= 0) {
          this.scene.remove(z.root);
          this.zombies.splice(i, 1);
        }
        continue;
      }

      const pos = z.root.position;
      const toPlayerX = playerPos.x - pos.x;
      const toPlayerZ = playerPos.z - pos.z;
      const dist = Math.hypot(toPlayerX, toPlayerZ);

      if (!isMenuDemo && !z.alerted && dist < 28) {
        z.alerted = true;
      }

      z.roarCooldown -= dt;
      if (!isMenuDemo && z.roarCooldown <= 0 && dist < 34) {
        callbacks.onZombieSound(z.type === 'boss' ? 'zombie_roar' : 'zombie_groan', dist);
        z.roarCooldown = z.type === 'boss' ? 7 + Math.random() * 5 : 6 + Math.random() * 10;
      }

      z.attackCooldown = Math.max(0, z.attackCooldown - dt);
      z.attackAnimTimer = Math.max(0, z.attackAnimTimer - dt);

      let moveSpeed = 0;
      let dirX = 0;
      let dirZ = 0;

      if (isMenuDemo) {
        z.animPhase += dt * 3.0;
        const ang = z.flankAngle + Math.sin(z.animPhase * 0.12) * 0.8;
        dirX = Math.sin(ang);
        dirZ = Math.cos(ang);
        moveSpeed = z.speed * 0.35;
      } else if (z.alerted) {
        if (dist > z.attackRange * 0.88) {
          const baseAng = Math.atan2(toPlayerX, toPlayerZ);
          const flankWeight = dist > 5 && dist < 18 ? 0.42 : 0;
          const steerAng = baseAng + z.flankAngle * flankWeight;
          dirX = Math.sin(steerAng);
          dirZ = Math.cos(steerAng);
          moveSpeed = z.speed;
        } else if (z.attackCooldown <= 0) {
          callbacks.onPlayerHit(z.damage, false);
          z.attackCooldown = z.type === 'runner' ? 0.75 : z.type === 'tank' ? 1.35 : 1.05;
          z.attackAnimTimer = 0.42;
        }

        if (z.type === 'boss') {
          z.bossSlamCooldown -= dt;
          if (z.bossSlamCooldown <= 0 && dist < 7.0) {
            z.bossSlamCooldown = 6.5;
            z.attackAnimTimer = 0.65;
            callbacks.onZombieSound('zombie_roar', dist);
            callbacks.onPlayerHit(24, true);
          }
        }
      } else {
        const ang = z.flankAngle * 2.5 + Math.sin(z.animPhase * 0.15);
        dirX = Math.sin(ang);
        dirZ = Math.cos(ang);
        moveSpeed = z.speed * 0.25;
      }

      if (moveSpeed > 0.01) {
        let sepX = 0;
        let sepZ = 0;
        for (let j = 0; j < this.zombies.length; j++) {
          if (i === j || this.zombies[j].dead) continue;
          const other = this.zombies[j];
          const ox = pos.x - other.root.position.x;
          const oz = pos.z - other.root.position.z;
          const minSep = z.radius + other.radius + 0.25;
          const d2 = ox * ox + oz * oz;
          if (d2 > 0.0001 && d2 < minSep * minSep) {
            const d = Math.sqrt(d2);
            sepX += (ox / d) * (minSep - d) * 2.2;
            sepZ += (oz / d) * (minSep - d) * 2.2;
          }
        }

        const nx = pos.x + (dirX * moveSpeed + sepX) * dt;
        const nz = pos.z + (dirZ * moveSpeed + sepZ) * dt;
        const resolved = world.resolveCircleCollision(nx, nz, z.radius);
        pos.x = resolved.x;
        pos.z = resolved.z;

        const targetYaw = Math.atan2(dirX, dirZ);
        let diff = targetYaw - z.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        z.root.rotation.y += diff * Math.min(1, dt * 8);
      } else if (!isMenuDemo && dist > 0.01) {
        z.root.rotation.y = Math.atan2(toPlayerX, toPlayerZ);
      }

      // =====================================================================
      // ARTICULATED PROCEDURAL GAIT, LUNGE ATTACK & HIT-REACT ANIMATIONS
      // =====================================================================
      const gaitSpeed =
        z.type === 'runner' ? 12.2 : z.type === 'crawler' ? 7.5 : z.type === 'tank' ? 5.2 : 6.6;
      z.animPhase += dt * (moveSpeed > 0.1 ? gaitSpeed : 2.2);
      const s = Math.sin(z.animPhase);
      const c = Math.cos(z.animPhase);
      const isMoving = moveSpeed > 0.1;

      const attackSwing = z.attackAnimTimer > 0 ? Math.sin((z.attackAnimTimer / 0.45) * Math.PI) : 0;

      if (z.type === 'crawler') {
        // Ground-dragging crawler animation: alternating claw pulls + snarling head up
        if (z.torso) {
          z.torso.rotation.x = Math.PI * 0.42 + s * 0.05;
          z.torso.rotation.z = s * 0.16;
          z.torso.rotation.y = c * 0.14;
        }
        if (z.head) {
          z.head.rotation.x = -0.92 + Math.sin(z.animPhase * 0.7) * 0.12;
          z.head.rotation.y = -c * 0.15;
        }
        if (z.armL) {
          z.armL.rotation.x = -1.65 + s * 0.55 - attackSwing * 0.6;
          z.armL.rotation.z = 0.25;
        }
        if (z.armR) {
          z.armR.rotation.x = -1.65 - s * 0.55 - attackSwing * 0.6;
          z.armR.rotation.z = -0.25;
        }
        if (z.forearmL) z.forearmL.rotation.x = -0.55 - Math.max(0, -s) * 0.5;
        if (z.forearmR) z.forearmR.rotation.x = -0.55 - Math.max(0, s) * 0.5;
      } else {
        // Bipedal zombies (Walker, Runner, Tank, Boss) with natural knee & elbow bends
        const strideAmp = !isMoving ? 0.08 : z.type === 'runner' ? 0.85 : z.type === 'tank' ? 0.48 : 0.62;
        if (z.legL) z.legL.rotation.x = s * strideAmp;
        if (z.legR) z.legR.rotation.x = -s * strideAmp;
        // Realistic knee bend when leg swings backward/lifts
        if (z.shinL) z.shinL.rotation.x = isMoving ? Math.max(0.08, -c * 0.68) : 0.08;
        if (z.shinR) z.shinR.rotation.x = isMoving ? Math.max(0.08, c * 0.68) : 0.08;

        // Vertical gait bob
        const bob = isMoving ? Math.abs(c) * (z.type === 'runner' ? 0.08 : 0.045) : 0;
        z.root.position.y = bob;

        // Natural hunched zombie arms with bent elbows (no stiff straight sticks!)
        if (z.type === 'runner') {
          if (z.armL) {
            z.armL.rotation.x = -0.65 - s * 0.65 - attackSwing * 1.1;
            z.armL.rotation.z = 0.14;
          }
          if (z.armR) {
            z.armR.rotation.x = -0.65 + s * 0.65 - attackSwing * 1.1;
            z.armR.rotation.z = -0.14;
          }
          if (z.forearmL) z.forearmL.rotation.x = -1.05 + attackSwing * 0.4;
          if (z.forearmR) z.forearmR.rotation.x = -1.05 + attackSwing * 0.4;
        } else {
          // Walker, Tank, Boss: reaching/swaying crooked arms
          const reachBase = z.type === 'tank' ? -0.68 : -0.82;
          if (z.armL) {
            z.armL.rotation.x = reachBase + s * 0.24 - attackSwing * 1.15;
            z.armL.rotation.z = 0.12 + Math.sin(z.animPhase * 0.5) * 0.06;
          }
          if (z.armR) {
            z.armR.rotation.x = reachBase - s * 0.24 - attackSwing * 1.25;
            z.armR.rotation.z = -0.12 - Math.sin(z.animPhase * 0.5) * 0.06;
          }
          if (z.forearmL) z.forearmL.rotation.x = -0.62 - Math.abs(s) * 0.18 + attackSwing * 0.35;
          if (z.forearmR) z.forearmR.rotation.x = -0.58 - Math.abs(c) * 0.18 + attackSwing * 0.42;
        }

        // Torso hunch, limp sway & lunge
        if (z.torso) {
          const baseLean = z.type === 'runner' ? 0.34 : z.type === 'tank' ? 0.16 : 0.20;
          z.torso.rotation.x = baseLean + attackSwing * 0.32;
          z.torso.rotation.z = Math.sin(z.animPhase * 0.5) * (z.type === 'walker' ? 0.13 : 0.08);
          z.torso.rotation.y = s * 0.10;
        }

        // Unsettling head tilt/twitch
        if (z.head) {
          z.head.rotation.x = -0.12 - attackSwing * 0.18;
          z.head.rotation.z = Math.sin(z.animPhase * 0.37 + z.id) * 0.18;
        }
      }

      // Springy hit-react flinch when shot
      if (z.hitFlash > 0) {
        z.hitFlash = Math.max(0, z.hitFlash - dt);
        const f = z.hitFlash / 0.18;
        if (z.torso) z.torso.rotation.x -= f * 0.32;
        if (z.head) z.head.rotation.x -= f * 0.45;
      }
    }
  }

  public markNetworkHit(id: number): void {
    const z = this.zombies.find((item) => item.id === id);
    if (z && !z.dead) {
      z.hitFlash = 0.18;
    }
  }

  public syncFromServer(
    netList: Array<{
      id: number;
      type: ZombieType;
      x: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      attacking: boolean;
      dead: boolean;
    }>
  ): void {
    const seen = new Set<number>();
    for (const nz of netList) {
      seen.add(nz.id);
      let entity = this.zombies.find((item) => item.id === nz.id);
      if (!entity) {
        const spawned = this.spawn(nz.type, nz.x, nz.z, 1.0, true, nz.id);
        if (!spawned) continue;
        entity = spawned;
        entity.root.rotation.y = nz.yaw;
      }
      if (nz.hp < entity.hp && !nz.dead) {
        entity.hitFlash = 0.18;
      }
      entity.hp = nz.hp;
      entity.maxHp = nz.maxHp;
      entity.netTargetX = nz.x;
      entity.netTargetZ = nz.z;
      entity.netTargetYaw = nz.yaw;
      if (nz.attacking && entity.attackAnimTimer <= 0.05) {
        entity.attackAnimTimer = 0.42;
      }
      if (nz.dead && !entity.dead) {
        entity.dead = true;
        entity.deathTimer = 2.6;
      }
    }

    // Remove zombies no longer present on server
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      if (!seen.has(this.zombies[i].id)) {
        this.scene.remove(this.zombies[i].root);
        this.zombies.splice(i, 1);
      }
    }
  }

  public updateNetworked(dt: number): void {
    const posAlpha = 1 - Math.exp(-14 * dt);
    const rotAlpha = 1 - Math.exp(-14 * dt);

    for (const z of this.zombies) {
      if (z.dead) {
        const k = Math.min(1, dt * 7.5);
        const targetPitch = z.type === 'crawler' ? 0.15 : z.deathDir < 0 ? -Math.PI * 0.48 : Math.PI * 0.46;
        z.root.rotation.x = THREE.MathUtils.lerp(z.root.rotation.x, targetPitch, k);
        z.root.rotation.z = THREE.MathUtils.lerp(z.root.rotation.z, z.flankAngle * 0.35, k);
        z.root.position.y = THREE.MathUtils.lerp(z.root.position.y, 0.14, k);
        if (z.armL) {
          z.armL.rotation.x = THREE.MathUtils.lerp(z.armL.rotation.x, -0.35, k);
          z.armL.rotation.z = THREE.MathUtils.lerp(z.armL.rotation.z, 0.65, k);
        }
        if (z.armR) {
          z.armR.rotation.x = THREE.MathUtils.lerp(z.armR.rotation.x, -0.25, k);
          z.armR.rotation.z = THREE.MathUtils.lerp(z.armR.rotation.z, -0.72, k);
        }
        continue;
      }

      const prevX = z.root.position.x;
      const prevZ = z.root.position.z;
      if (z.netTargetX !== undefined && z.netTargetZ !== undefined) {
        z.root.position.x = THREE.MathUtils.lerp(z.root.position.x, z.netTargetX, posAlpha);
        z.root.position.z = THREE.MathUtils.lerp(z.root.position.z, z.netTargetZ, posAlpha);
      }
      if (z.netTargetYaw !== undefined) {
        let diff = z.netTargetYaw - z.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        z.root.rotation.y += diff * rotAlpha;
      }

      const moveDist = Math.hypot(z.root.position.x - prevX, z.root.position.z - prevZ);
      const isMoving = dt > 0.0001 && moveDist / dt > 0.35;
      z.attackAnimTimer = Math.max(0, z.attackAnimTimer - dt);

      const gaitSpeed =
        z.type === 'runner' ? 12.2 : z.type === 'crawler' ? 7.5 : z.type === 'tank' ? 5.2 : 6.6;
      z.animPhase += dt * (isMoving ? gaitSpeed : 2.2);
      const s = Math.sin(z.animPhase);
      const c = Math.cos(z.animPhase);
      const attackSwing = z.attackAnimTimer > 0 ? Math.sin((z.attackAnimTimer / 0.45) * Math.PI) : 0;

      if (z.type === 'crawler') {
        if (z.torso) {
          z.torso.rotation.x = Math.PI * 0.42 + s * 0.05;
          z.torso.rotation.z = s * 0.16;
          z.torso.rotation.y = c * 0.14;
        }
        if (z.head) {
          z.head.rotation.x = -0.92 + Math.sin(z.animPhase * 0.7) * 0.12;
          z.head.rotation.y = -c * 0.15;
        }
        if (z.armL) {
          z.armL.rotation.x = -1.65 + s * 0.55 - attackSwing * 0.6;
          z.armL.rotation.z = 0.25;
        }
        if (z.armR) {
          z.armR.rotation.x = -1.65 - s * 0.55 - attackSwing * 0.6;
          z.armR.rotation.z = -0.25;
        }
      } else {
        const strideAmp = !isMoving ? 0.08 : z.type === 'runner' ? 0.85 : z.type === 'tank' ? 0.48 : 0.62;
        if (z.legL) z.legL.rotation.x = s * strideAmp;
        if (z.legR) z.legR.rotation.x = -s * strideAmp;
        if (z.shinL) z.shinL.rotation.x = isMoving ? Math.max(0.08, -c * 0.68) : 0.08;
        if (z.shinR) z.shinR.rotation.x = isMoving ? Math.max(0.08, c * 0.68) : 0.08;
        z.root.position.y = isMoving ? Math.abs(c) * (z.type === 'runner' ? 0.08 : 0.045) : 0;

        const reachBase = z.type === 'runner' ? -0.65 : z.type === 'tank' ? -0.68 : -0.82;
        if (z.armL) z.armL.rotation.x = reachBase + s * 0.24 - attackSwing * 1.15;
        if (z.armR) z.armR.rotation.x = reachBase - s * 0.24 - attackSwing * 1.25;
        if (z.torso) {
          const baseLean = z.type === 'runner' ? 0.34 : z.type === 'tank' ? 0.16 : 0.2;
          z.torso.rotation.x = baseLean + attackSwing * 0.32;
          z.torso.rotation.z = Math.sin(z.animPhase * 0.5) * 0.1;
        }
        if (z.head) {
          z.head.rotation.x = -0.12 - attackSwing * 0.18;
          z.head.rotation.z = Math.sin(z.animPhase * 0.37 + z.id) * 0.18;
        }
      }

      if (z.hitFlash > 0) {
        z.hitFlash = Math.max(0, z.hitFlash - dt);
        const f = z.hitFlash / 0.18;
        if (z.torso) z.torso.rotation.x -= f * 0.32;
        if (z.head) z.head.rotation.x -= f * 0.45;
      }
    }
  }
}
