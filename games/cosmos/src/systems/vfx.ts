import * as THREE from 'three';
import { createSoftGlowTexture } from '../world/planetTextures';

export interface Projectile {
  active: boolean;
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  fromPlayer: boolean;
  isMissile: boolean;
  damage: number;
}

interface Explosion {
  active: boolean;
  core: THREE.Mesh;
  ring: THREE.Mesh;
  age: number;
  duration: number;
  scale: number;
}

interface Spark {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  color: THREE.Color;
}

/**
 * Smooth volumetric 3D plasma ribbon trail (replaces flat pixelated square thruster trails!).
 */
class RibbonTrail {
  public readonly mesh: THREE.Mesh;
  private readonly maxSegs = 28;
  private points: THREE.Vector3[] = [];
  private upDirs: THREE.Vector3[] = [];
  private positions: Float32Array;
  private uvs: Float32Array;
  private mat: THREE.ShaderMaterial;
  private width: number;

  constructor(width = 0.65) {
    this.width = width;
    for (let i = 0; i < this.maxSegs; i++) {
      this.points.push(new THREE.Vector3(0, -99999, 0));
      this.upDirs.push(new THREE.Vector3(0, 1, 0));
    }

    this.positions = new Float32Array(this.maxSegs * 2 * 3);
    this.uvs = new Float32Array(this.maxSegs * 2 * 2);
    const indices: number[] = [];
    for (let i = 0; i < this.maxSegs; i++) {
      const t = i / (this.maxSegs - 1);
      this.uvs[i * 4] = t;
      this.uvs[i * 4 + 1] = 0;
      this.uvs[i * 4 + 2] = t;
      this.uvs[i * 4 + 3] = 1;
      if (i < this.maxSegs - 1) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uvs, 2));
    geo.setIndex(indices);

    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColorCore: { value: new THREE.Color('#c8f6ff') },
        uColorTail: { value: new THREE.Color('#1d9cff') },
        uOpacity: { value: 0.85 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColorCore;
        uniform vec3 uColorTail;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float edge = 1.0 - abs(vUv.y - 0.5) * 2.0;
          float softEdge = pow(clamp(edge, 0.0, 1.0), 1.6);
          float along = pow(1.0 - vUv.x, 1.65);
          vec3 col = mix(uColorCore, uColorTail, smoothstep(0.0, 0.7, vUv.x));
          gl_FragColor = vec4(col * 1.4, softEdge * along * uOpacity);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
  }

  reset(origin?: THREE.Vector3): void {
    const p = origin ?? new THREE.Vector3(0, -99999, 0);
    for (let i = 0; i < this.maxSegs; i++) {
      this.points[i].copy(p);
    }
    this.rebuild(0);
  }

  push(origin: THREE.Vector3, upAxis: THREE.Vector3, activeOpacity: number, boosting: boolean): void {
    // Shift history back
    for (let i = this.maxSegs - 1; i > 0; i--) {
      this.points[i].copy(this.points[i - 1]);
      this.upDirs[i].copy(this.upDirs[i - 1]);
    }
    this.points[0].copy(origin);
    this.upDirs[0].copy(upAxis);

    this.mat.uniforms.uColorCore.value.set(boosting ? '#fff4c4' : '#d2f8ff');
    this.mat.uniforms.uColorTail.value.set(boosting ? '#ff8826' : '#1ea4ff');
    this.mat.uniforms.uOpacity.value = activeOpacity;
    this.rebuild(boosting ? 1.35 : 1.0);
  }

  private rebuild(widthMult: number): void {
    for (let i = 0; i < this.maxSegs; i++) {
      const t = i / (this.maxSegs - 1);
      const halfW = this.width * widthMult * (1 - t * 0.85);
      const p = this.points[i];
      const u = this.upDirs[i];
      const idx = i * 6;
      this.positions[idx] = p.x + u.x * halfW;
      this.positions[idx + 1] = p.y + u.y * halfW;
      this.positions[idx + 2] = p.z + u.z * halfW;
      this.positions[idx + 3] = p.x - u.x * halfW;
      this.positions[idx + 4] = p.y - u.y * halfW;
      this.positions[idx + 5] = p.z - u.z * halfW;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
  }
}

export class VfxSystem {
  public readonly group = new THREE.Group();
  public readonly projectiles: Projectile[] = [];
  private explosions: Explosion[] = [];
  private sparks: Spark[] = [];
  private sparkGeo: THREE.BufferGeometry;
  private sparkPositions: Float32Array;
  private sparkColors: Float32Array;
  private sparkPoints: THREE.Points;
  private readonly maxSparks = 280;

  // Smoke/battle-damage particles
  private smokeParticles: Spark[] = [];
  private smokeGeo: THREE.BufferGeometry;
  private smokePositions: Float32Array;
  private smokeColors: Float32Array;
  private smokePoints: THREE.Points;
  private readonly maxSmoke = 120;

  // Smooth volumetric ribbon trails for Vanguard-IX twin main engines (crossed H+V ribbons per engine!)
  private ribbons: RibbonTrail[] = [];

  private playerLaserMat: THREE.MeshBasicMaterial;
  private missileMat: THREE.MeshBasicMaterial;
  private enemyLaserMat: THREE.MeshBasicMaterial;

  constructor() {
    this.group.name = 'VfxGroup';
    const softGlowTex = createSoftGlowTexture(64);

    const laserGeo = new THREE.CylinderGeometry(0.11, 0.11, 4.2, 8);
    laserGeo.rotateX(Math.PI / 2);

    const missileGeo = new THREE.ConeGeometry(0.28, 2.4, 8);
    missileGeo.rotateX(Math.PI / 2);

    this.playerLaserMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 0.95, 1.0) });
    this.missileMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.72, 0.2) });
    this.enemyLaserMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.22, 0.28) });

    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(laserGeo, this.playerLaserMat);
      m.visible = false;
      this.group.add(m);
      this.projectiles.push({
        active: false, mesh: m, vel: new THREE.Vector3(), life: 0, maxLife: 1.8,
        fromPlayer: true, isMissile: false, damage: 24,
      });
    }
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(missileGeo, this.missileMat);
      m.visible = false;
      this.group.add(m);
      this.projectiles.push({
        active: false, mesh: m, vel: new THREE.Vector3(), life: 0, maxLife: 3.5,
        fromPlayer: true, isMissile: true, damage: 75,
      });
    }
    for (let i = 0; i < 32; i++) {
      const m = new THREE.Mesh(laserGeo, this.enemyLaserMat);
      m.visible = false;
      this.group.add(m);
      this.projectiles.push({
        active: false, mesh: m, vel: new THREE.Vector3(), life: 0, maxLife: 2.2,
        fromPlayer: false, isMissile: false, damage: 8,
      });
    }

    // Pool explosions (12)
    const expGeo = new THREE.SphereGeometry(1.0, 18, 14);
    const ringGeo = new THREE.RingGeometry(0.75, 1.0, 32);
    for (let i = 0; i < 12; i++) {
      const coreMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.0, 0.58, 0.18),
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const ringMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.4, 0.88, 1.0),
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const core = new THREE.Mesh(expGeo, coreMat);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      core.visible = false;
      ring.visible = false;
      this.group.add(core, ring);
      this.explosions.push({ active: false, core, ring, age: 0, duration: 0.75, scale: 6 });
    }

    // Soft-glow spark & plasma particle pool (ZERO flat squares!)
    this.sparkPositions = new Float32Array(this.maxSparks * 3);
    this.sparkColors = new Float32Array(this.maxSparks * 3);
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks.push({
        active: false,
        pos: new THREE.Vector3(0, -99999, 0),
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.5,
        color: new THREE.Color(0x38d0ff),
      });
      this.sparkPositions[i * 3 + 1] = -99999;
    }
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparkGeo.setAttribute('color', new THREE.BufferAttribute(this.sparkColors, 3));
    const sparkMat = new THREE.PointsMaterial({
      size: 2.2,
      map: softGlowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.group.add(this.sparkPoints);

    // Battle-damage smoke particle pool
    this.smokePositions = new Float32Array(this.maxSmoke * 3);
    this.smokeColors = new Float32Array(this.maxSmoke * 3);
    for (let i = 0; i < this.maxSmoke; i++) {
      this.smokeParticles.push({
        active: false,
        pos: new THREE.Vector3(0, -99999, 0),
        vel: new THREE.Vector3(),
        age: 0,
        life: 1.0,
        color: new THREE.Color(0x3a3e44),
      });
      this.smokePositions[i * 3 + 1] = -99999;
    }
    this.smokeGeo = new THREE.BufferGeometry();
    this.smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePositions, 3));
    this.smokeGeo.setAttribute('color', new THREE.BufferAttribute(this.smokeColors, 3));
    this.smokePoints = new THREE.Points(
      this.smokeGeo,
      new THREE.PointsMaterial({
        size: 4.5,
        map: softGlowTex,
        vertexColors: true,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    this.smokePoints.frustumCulled = false;
    this.group.add(this.smokePoints);

    // 4 crossed ribbons (2 per main ion engine: horizontal + vertical cross-section)
    for (let i = 0; i < 4; i++) {
      const r = new RibbonTrail(0.58);
      this.group.add(r.mesh);
      this.ribbons.push(r);
    }
  }

  updateShipRibbons(
    shipPos: THREE.Vector3,
    shipQuat: THREE.Quaternion,
    throttle01: number,
    boosting: boolean,
  ): void {
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(shipQuat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(shipQuat);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(shipQuat);
    const opacity = Math.min(0.95, 0.25 + throttle01 * 0.55 + (boosting ? 0.35 : 0));

    const leftNozzle = shipPos.clone().addScaledVector(forward, -6.5).addScaledVector(right, -2.55).addScaledVector(up, 1.5);
    const rightNozzle = shipPos.clone().addScaledVector(forward, -6.5).addScaledVector(right, 2.55).addScaledVector(up, 1.5);

    this.ribbons[0].push(leftNozzle, up, opacity, boosting);
    this.ribbons[1].push(leftNozzle, right, opacity, boosting);
    this.ribbons[2].push(rightNozzle, up, opacity, boosting);
    this.ribbons[3].push(rightNozzle, right, opacity, boosting);
  }

  resetRibbons(origin?: THREE.Vector3): void {
    for (const r of this.ribbons) r.reset(origin);
  }

  spawnProjectile(
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    speed: number,
    fromPlayer: boolean,
    isMissile: boolean,
    damage: number,
  ): void {
    const slot = this.projectiles.find(
      (p) => !p.active && p.fromPlayer === fromPlayer && p.isMissile === isMissile,
    );
    if (!slot) return;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = isMissile ? 3.4 : fromPlayer ? 1.8 : 2.2;
    slot.damage = damage;
    slot.mesh.position.copy(pos);
    slot.vel.copy(dir).normalize().multiplyScalar(speed);
    slot.mesh.lookAt(pos.clone().add(dir));
    slot.mesh.visible = true;
  }

  spawnExplosion(pos: THREE.Vector3, scale = 6, colorHex = 0xff8a2b): void {
    const slot = this.explosions.find((e) => !e.active);
    if (slot) {
      slot.active = true;
      slot.age = 0;
      slot.duration = 0.78;
      slot.scale = scale;
      slot.core.position.copy(pos);
      slot.ring.position.copy(pos);
      slot.ring.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      (slot.core.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
      slot.core.scale.setScalar(0.5);
      slot.ring.scale.setScalar(0.5);
      slot.core.visible = true;
      slot.ring.visible = true;
    }

    let spawned = 0;
    const c = new THREE.Color(colorHex);
    for (let i = 0; i < this.maxSparks && spawned < 28; i++) {
      const s = this.sparks[i];
      if (s.active) continue;
      s.active = true;
      s.age = 0;
      s.life = 0.45 + Math.random() * 0.6;
      s.pos.copy(pos);
      s.vel.set(
        (Math.random() - 0.5) * scale * 5.8,
        (Math.random() - 0.5) * scale * 5.8,
        (Math.random() - 0.5) * scale * 5.8,
      );
      s.color.copy(c);
      spawned++;
    }
  }

  spawnTrailParticle(pos: THREE.Vector3, vel: THREE.Vector3, colorHex = 0x38d0ff): void {
    for (let i = 0; i < this.maxSparks; i++) {
      const s = this.sparks[i];
      if (s.active) continue;
      s.active = true;
      s.age = 0;
      s.life = 0.28 + Math.random() * 0.22;
      s.pos.copy(pos);
      s.vel.copy(vel);
      s.color.setHex(colorHex);
      break;
    }
  }

  spawnDamageSmoke(pos: THREE.Vector3, vel: THREE.Vector3, isFire = false): void {
    for (let i = 0; i < this.maxSmoke; i++) {
      const s = this.smokeParticles[i];
      if (s.active) continue;
      s.active = true;
      s.age = 0;
      s.life = 0.7 + Math.random() * 0.5;
      s.pos.copy(pos);
      s.vel.copy(vel);
      s.color.setHex(isFire ? 0xff7a28 : 0x424852);
      break;
    }
  }

  clearAll(): void {
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const e of this.explosions) {
      e.active = false;
      e.core.visible = false;
      e.ring.visible = false;
    }
    for (let i = 0; i < this.maxSparks; i++) {
      this.sparks[i].active = false;
      this.sparkPositions[i * 3 + 1] = -99999;
    }
    for (let i = 0; i < this.maxSmoke; i++) {
      this.smokeParticles[i].active = false;
      this.smokePositions[i * 3 + 1] = -99999;
    }
    this.sparkGeo.attributes.position.needsUpdate = true;
    this.smokeGeo.attributes.position.needsUpdate = true;
    this.resetRibbons();
  }

  update(dt: number, homingTarget?: THREE.Vector3 | null): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      if (p.isMissile && homingTarget) {
        const toTarget = homingTarget.clone().sub(p.mesh.position).normalize();
        const speed = p.vel.length();
        p.vel.normalize().lerp(toTarget, Math.min(1, dt * 4.2)).normalize().multiplyScalar(speed);
        p.mesh.lookAt(p.mesh.position.clone().add(p.vel));
      }
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.isMissile && Math.random() < 0.7) {
        this.spawnTrailParticle(p.mesh.position, new THREE.Vector3(), 0xffb240);
      }
    }

    for (const e of this.explosions) {
      if (!e.active) continue;
      e.age += dt;
      const t = e.age / e.duration;
      if (t >= 1) {
        e.active = false;
        e.core.visible = false;
        e.ring.visible = false;
        continue;
      }
      const easeOut = 1 - Math.pow(1 - t, 3);
      e.core.scale.setScalar(e.scale * (0.25 + easeOut * 0.95));
      e.ring.scale.setScalar(e.scale * (0.4 + easeOut * 2.2));
      (e.core.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      (e.ring.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.78;
    }

    let dirty = false;
    for (let i = 0; i < this.maxSparks; i++) {
      const s = this.sparks[i];
      if (!s.active) continue;
      dirty = true;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        this.sparkPositions[i * 3 + 1] = -99999;
        continue;
      }
      s.pos.addScaledVector(s.vel, dt);
      const fade = 1 - s.age / s.life;
      this.sparkPositions[i * 3] = s.pos.x;
      this.sparkPositions[i * 3 + 1] = s.pos.y;
      this.sparkPositions[i * 3 + 2] = s.pos.z;
      this.sparkColors[i * 3] = s.color.r * fade;
      this.sparkColors[i * 3 + 1] = s.color.g * fade;
      this.sparkColors[i * 3 + 2] = s.color.b * fade;
    }
    if (dirty) {
      this.sparkGeo.attributes.position.needsUpdate = true;
      this.sparkGeo.attributes.color.needsUpdate = true;
    }

    let smokeDirty = false;
    for (let i = 0; i < this.maxSmoke; i++) {
      const s = this.smokeParticles[i];
      if (!s.active) continue;
      smokeDirty = true;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        this.smokePositions[i * 3 + 1] = -99999;
        continue;
      }
      s.pos.addScaledVector(s.vel, dt);
      const fade = 1 - s.age / s.life;
      this.smokePositions[i * 3] = s.pos.x;
      this.smokePositions[i * 3 + 1] = s.pos.y;
      this.smokePositions[i * 3 + 2] = s.pos.z;
      this.smokeColors[i * 3] = s.color.r * fade;
      this.smokeColors[i * 3 + 1] = s.color.g * fade;
      this.smokeColors[i * 3 + 2] = s.color.b * fade;
    }
    if (smokeDirty) {
      this.smokeGeo.attributes.position.needsUpdate = true;
      this.smokeGeo.attributes.color.needsUpdate = true;
    }
  }
}
