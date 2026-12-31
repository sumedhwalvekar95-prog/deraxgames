import * as THREE from 'three';

interface TracerItem {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface RingItem {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
}

interface SparkItem {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export interface ProjectileOrb {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  owner: 'player' | 'enemy';
  damage: number;
  splashRadius: number;
  color: number;
  life: number;
  active: boolean;
  isFireball: boolean;
  isCryo: boolean;
}

export interface FireZone {
  group: THREE.Group;
  disc: THREE.Mesh;
  ring: THREE.Mesh;
  pillars: THREE.Mesh[];
  pos: THREE.Vector3;
  radius: number;
  dps: number;
  life: number;
  maxLife: number;
  tickTimer: number;
  emberTimer: number;
  isInferno: boolean;
  kind: 'fire' | 'blizzard';
  active: boolean;
}

export interface IceBarrier {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  yaw: number;
  life: number;
  maxLife: number;
  active: boolean;
}

export class VfxSystem {
  public readonly group = new THREE.Group();
  private tracers: TracerItem[] = [];
  private rings: RingItem[] = [];
  private sparks: SparkItem[] = [];
  public readonly orbs: ProjectileOrb[] = [];
  public readonly fireZones: FireZone[] = [];
  public readonly iceBarriers: IceBarrier[] = [];
  private muzzleFlash: THREE.Mesh;
  private muzzleLife = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = 'NexoraVFX';
    scene.add(this.group);

    // Pooled tracers
    const tracerGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.0, 6);
    tracerGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 32; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(tracerGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.tracers.push({ mesh, life: 0, maxLife: 0.08 });
    }

    // Pooled expanding rings (Shockwave, EMP, Ground Slam, Healing Pulse, Explosions)
    const ringGeo = new THREE.RingGeometry(0.75, 1.0, 28);
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, life: 0, maxLife: 0.5, startScale: 0.5, endScale: 8 });
    }

    // Pooled impact sparks & flame embers
    const sparkGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    for (let i = 0; i < 96; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfff0a0,
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.sparks.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 0.3 });
    }

    // Pooled energy orbs (Nova Energy Orb, Pyro Fireball, Enemy plasma shots)
    const orbGeo = new THREE.SphereGeometry(0.24, 12, 10);
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x10f5a0,
        emissive: 0x10f5a0,
        emissiveIntensity: 2.2,
        roughness: 0.2,
      });
      const mesh = new THREE.Mesh(orbGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.orbs.push({
        mesh,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        owner: 'enemy',
        damage: 14,
        splashRadius: 0,
        color: 0xff4d6d,
        life: 0,
        active: false,
        isFireball: false,
        isCryo: false,
      });
    }

    // Pooled persistent Elemental Zones (Pyro Flame Dash / INFERNO + Frost ABSOLUTE ZERO Blizzard)
    const discGeo = new THREE.CircleGeometry(1.0, 28);
    discGeo.rotateX(-Math.PI / 2);
    const zoneRingGeo = new THREE.RingGeometry(0.86, 1.0, 32);
    zoneRingGeo.rotateX(-Math.PI / 2);
    const pillarGeo = new THREE.ConeGeometry(0.28, 1.0, 7);
    pillarGeo.translate(0, 0.5, 0);

    for (let i = 0; i < 14; i++) {
      const zGroup = new THREE.Group();
      zGroup.visible = false;

      const discMat = new THREE.MeshBasicMaterial({
        color: 0xff3b00,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.position.y = 0.04;
      zGroup.add(disc);

      const zRingMat = new THREE.MeshBasicMaterial({
        color: 0xffaa00,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const zRing = new THREE.Mesh(zoneRingGeo, zRingMat);
      zRing.position.y = 0.06;
      zGroup.add(zRing);

      const pillars: THREE.Mesh[] = [];
      for (let p = 0; p < 8; p++) {
        const pMat = new THREE.MeshBasicMaterial({
          color: p % 2 === 0 ? 0xff4d00 : 0xffbb22,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        });
        const pm = new THREE.Mesh(pillarGeo, pMat);
        const ang = (p / 8) * Math.PI * 2;
        const rFrac = p % 2 === 0 ? 0.72 : 0.42;
        pm.position.set(Math.cos(ang) * rFrac, 0.02, Math.sin(ang) * rFrac);
        pm.userData.baseAngle = ang;
        pm.userData.rFrac = rFrac;
        zGroup.add(pm);
        pillars.push(pm);
      }

      this.group.add(zGroup);
      this.fireZones.push({
        group: zGroup,
        disc,
        ring: zRing,
        pillars,
        pos: new THREE.Vector3(),
        radius: 1.8,
        dps: 26,
        life: 0,
        maxLife: 4.0,
        tickTimer: 0,
        emberTimer: 0,
        isInferno: false,
        kind: 'fire',
        active: false,
      });
    }

    // Pooled Frost Ice Barriers (translucent crystalline shield walls)
    const barrierGeo = new THREE.BoxGeometry(3.4, 2.35, 0.34);
    for (let i = 0; i < 6; i++) {
      const bMat = new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x38f2ff,
        emissiveIntensity: 0.9,
        roughness: 0.12,
        metalness: 0.25,
        transparent: true,
        opacity: 0.62,
      });
      const bMesh = new THREE.Mesh(barrierGeo, bMat);
      bMesh.visible = false;
      this.group.add(bMesh);
      this.iceBarriers.push({
        mesh: bMesh,
        pos: new THREE.Vector3(),
        yaw: 0,
        life: 0,
        maxLife: 6.0,
        active: false,
      });
    }

    // Player muzzle flash
    this.muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 })
    );
    this.muzzleFlash.visible = false;
    this.group.add(this.muzzleFlash);
  }

  public spawnTracer(from: THREE.Vector3, to: THREE.Vector3, color: number, duration = 0.085, thickness = 1.0): void {
    const item = this.tracers.find((t) => t.life <= 0) || this.tracers[0];
    const dist = Math.max(0.2, from.distanceTo(to));
    item.mesh.position.copy(from).add(to).multiplyScalar(0.5);
    item.mesh.lookAt(to);
    item.mesh.scale.set(thickness, thickness, dist);
    const mat = item.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = 0.92;
    item.mesh.visible = true;
    item.life = duration;
    item.maxLife = duration;
  }

  public spawnMuzzleFlash(pos: THREE.Vector3, color: number): void {
    this.muzzleFlash.position.copy(pos);
    this.muzzleFlash.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    (this.muzzleFlash.material as THREE.MeshBasicMaterial).color.setHex(color);
    this.muzzleFlash.visible = true;
    this.muzzleLife = 0.055;
  }

  public spawnRing(pos: THREE.Vector3, color: number, startScale: number, endScale: number, duration = 0.45): void {
    const item = this.rings.find((r) => r.life <= 0) || this.rings[0];
    item.mesh.position.set(pos.x, pos.y + 0.12, pos.z);
    item.mesh.scale.setScalar(startScale);
    const mat = item.mesh.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = 0.9;
    item.mesh.visible = true;
    item.life = duration;
    item.maxLife = duration;
    item.startScale = startScale;
    item.endScale = endScale;
  }

  public spawnSparks(pos: THREE.Vector3, color: number, count = 8, speed = 7.5): void {
    let spawned = 0;
    for (const s of this.sparks) {
      if (s.life > 0) continue;
      s.mesh.position.copy(pos);
      s.vel.set(
        (Math.random() - 0.5) * 2 * speed,
        (Math.random() * 0.9 + 0.25) * speed,
        (Math.random() - 0.5) * 2 * speed
      );
      const mat = s.mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(color);
      mat.opacity = 1.0;
      s.mesh.visible = true;
      s.life = 0.25 + Math.random() * 0.22;
      s.maxLife = s.life;
      if (++spawned >= count) break;
    }
  }

  public spawnOrb(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    owner: 'player' | 'enemy',
    damage: number,
    splashRadius: number,
    color: number,
    scale = 1.0,
    isFireball = false,
    isCryo = false
  ): void {
    const orb = this.orbs.find((o) => !o.active);
    if (!orb) return;
    orb.pos.copy(pos);
    orb.vel.copy(vel);
    orb.owner = owner;
    orb.damage = damage;
    orb.splashRadius = splashRadius;
    orb.color = color;
    orb.life = 4.0;
    orb.active = true;
    orb.isFireball = isFireball;
    orb.isCryo = isCryo;
    orb.mesh.position.copy(pos);
    orb.mesh.scale.setScalar(scale);
    const mat = orb.mesh.material as THREE.MeshStandardMaterial;
    mat.color.setHex(color);
    mat.emissive.setHex(color);
    orb.mesh.visible = true;
  }

  public spawnFireZone(
    pos: THREE.Vector3,
    radius: number,
    dps: number,
    duration: number,
    isInferno = false,
    kind: 'fire' | 'blizzard' = 'fire'
  ): void {
    const zone = this.fireZones.find((z) => !z.active) || this.fireZones[0];
    zone.pos.copy(pos);
    zone.radius = radius;
    zone.dps = dps;
    zone.life = duration;
    zone.maxLife = duration;
    zone.tickTimer = 0.05;
    zone.emberTimer = 0;
    zone.isInferno = isInferno;
    zone.kind = kind;
    zone.active = true;

    zone.group.position.copy(pos);
    zone.group.scale.set(radius, isInferno ? 3.2 : 1.05, radius);
    zone.group.visible = true;
    if (kind === 'blizzard') {
      (zone.disc.material as THREE.MeshBasicMaterial).color.setHex(0x38bdf8);
      (zone.ring.material as THREE.MeshBasicMaterial).color.setHex(0xe0f2fe);
      for (let i = 0; i < zone.pillars.length; i++) {
        (zone.pillars[i].material as THREE.MeshBasicMaterial).color.setHex(i % 2 === 0 ? 0x38f2ff : 0xe0f2fe);
      }
    } else {
      (zone.disc.material as THREE.MeshBasicMaterial).color.setHex(isInferno ? 0xff2a00 : 0xff4500);
      (zone.ring.material as THREE.MeshBasicMaterial).color.setHex(isInferno ? 0xffcc00 : 0xff8800);
      for (let i = 0; i < zone.pillars.length; i++) {
        (zone.pillars[i].material as THREE.MeshBasicMaterial).color.setHex(i % 2 === 0 ? 0xff4d00 : 0xffbb22);
      }
    }
  }

  public spawnIceBarrier(pos: THREE.Vector3, yaw: number, duration = 6.5): void {
    const b = this.iceBarriers.find((x) => !x.active) || this.iceBarriers[0];
    b.pos.copy(pos);
    b.yaw = yaw;
    b.life = duration;
    b.maxLife = duration;
    b.active = true;
    b.mesh.position.set(pos.x, pos.y + 1.18, pos.z);
    b.mesh.rotation.y = yaw;
    (b.mesh.material as THREE.MeshStandardMaterial).opacity = 0.65;
    b.mesh.visible = true;
  }

  public blocksPointByIceBarrier(point: THREE.Vector3): boolean {
    for (const b of this.iceBarriers) {
      if (!b.active) continue;
      if (point.y < b.pos.y || point.y > b.pos.y + 2.5) continue;
      const dx = point.x - b.pos.x;
      const dz = point.z - b.pos.z;
      const cos = Math.cos(-b.yaw);
      const sin = Math.sin(-b.yaw);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lx) < 1.85 && Math.abs(lz) < 0.45) {
        return true;
      }
    }
    return false;
  }

  public clearOrbs(): void {
    for (const o of this.orbs) {
      o.active = false;
      o.isFireball = false;
      o.isCryo = false;
      o.mesh.visible = false;
    }
  }

  public clearFireZones(): void {
    for (const z of this.fireZones) {
      z.active = false;
      z.life = 0;
      z.group.visible = false;
    }
    for (const b of this.iceBarriers) {
      b.active = false;
      b.life = 0;
      b.mesh.visible = false;
    }
  }

  public update(dt: number): void {
    if (this.muzzleLife > 0) {
      this.muzzleLife -= dt;
      if (this.muzzleLife <= 0) this.muzzleFlash.visible = false;
    }

    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.mesh.visible = false;
      } else {
        (t.mesh.material as THREE.MeshBasicMaterial).opacity = t.life / t.maxLife;
      }
    }

    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.visible = false;
      } else {
        const p = 1 - r.life / r.maxLife;
        r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.startScale, r.endScale, p));
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.9;
      }
    }

    for (const s of this.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
      } else {
        s.vel.y -= 18 * dt;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += dt * 8;
        s.mesh.rotation.y += dt * 6;
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = s.life / s.maxLife;
      }
    }

    for (const b of this.iceBarriers) {
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.active = false;
        b.mesh.visible = false;
      } else {
        const fade = Math.min(1, b.life / 0.8);
        (b.mesh.material as THREE.MeshStandardMaterial).opacity = 0.62 * fade;
      }
    }

    for (const z of this.fireZones) {
      if (!z.active) continue;
      z.life -= dt;
      if (z.life <= 0) {
        z.active = false;
        z.group.visible = false;
        continue;
      }
      const fade = Math.min(1, z.life / 0.85);
      const t = z.maxLife - z.life;
      z.group.rotation.y += dt * (z.isInferno ? 1.85 : 0.7);
      (z.disc.material as THREE.MeshBasicMaterial).opacity = (0.34 + 0.1 * Math.sin(t * 9)) * fade;
      (z.ring.material as THREE.MeshBasicMaterial).opacity = (0.72 + 0.2 * Math.cos(t * 11)) * fade;
      const pillarXZ = (z.isInferno ? 1.55 : 0.85) / Math.max(1.0, z.radius);
      for (let i = 0; i < z.pillars.length; i++) {
        const p = z.pillars[i];
        const flick = 0.6 + 0.48 * Math.sin(t * 14 + i * 1.4);
        p.scale.set(pillarXZ, flick, pillarXZ);
        (p.material as THREE.MeshBasicMaterial).opacity = 0.72 * fade;
      }

      z.emberTimer -= dt;
      if (z.emberTimer <= 0) {
        z.emberTimer = z.isInferno ? 0.08 : 0.22;
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.random() * z.radius * 0.85;
        const ep = new THREE.Vector3(
          z.pos.x + Math.cos(ang) * dist,
          z.pos.y + 0.25,
          z.pos.z + Math.sin(ang) * dist
        );
        const col =
          z.kind === 'blizzard'
            ? Math.random() < 0.5
              ? 0x38f2ff
              : 0xe0f2fe
            : Math.random() < 0.5
              ? 0xff5500
              : 0xffcc22;
        this.spawnSparks(ep, col, z.isInferno ? 3 : 1, z.isInferno ? 6.5 : 3.5);
      }
    }
  }
}
