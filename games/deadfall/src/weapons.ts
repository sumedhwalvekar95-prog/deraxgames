import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { WeaponId, WeaponRuntime, WeaponSpec } from './types';

export type ImpactSurface = 'blood' | 'metal' | 'concrete';

export const WEAPON_LIST: WeaponSpec[] = [
  {
    id: 'pistol',
    slot: 0,
    name: 'M9 Tactical',
    meshName: 'Weapon_Pistol',
    damage: 32,
    headshotMult: 2.5,
    fireRate: 5.5,
    magSize: 15,
    maxReserve: 120,
    reloadTime: 1.25,
    spread: 0.018,
    adsSpread: 0.005,
    recoilPitch: 0.024,
    recoilKick: 0.06,
    pellets: 1,
    range: 75,
    auto: false,
    adsFov: 60,
    sfx: 'pistol_fire',
    noiseRadius: 34,
  },
  {
    id: 'smg',
    slot: 1,
    name: 'MP-7 Compact',
    meshName: 'Weapon_SMG',
    damage: 22,
    headshotMult: 2.2,
    fireRate: 11.5,
    magSize: 32,
    maxReserve: 224,
    reloadTime: 1.55,
    spread: 0.028,
    adsSpread: 0.011,
    recoilPitch: 0.015,
    recoilKick: 0.045,
    pellets: 1,
    range: 65,
    auto: true,
    adsFov: 56,
    sfx: 'smg_fire',
    noiseRadius: 38,
  },
  {
    id: 'rifle',
    slot: 2,
    name: 'M4A1-X Rifle',
    meshName: 'Weapon_Rifle',
    damage: 36,
    headshotMult: 2.5,
    fireRate: 8.5,
    magSize: 30,
    maxReserve: 180,
    reloadTime: 1.85,
    spread: 0.020,
    adsSpread: 0.006,
    recoilPitch: 0.021,
    recoilKick: 0.065,
    pellets: 1,
    range: 95,
    auto: true,
    adsFov: 50,
    sfx: 'rifle_fire',
    noiseRadius: 48,
  },
  {
    id: 'shotgun',
    slot: 3,
    name: 'M870 Combat',
    meshName: 'Weapon_Shotgun',
    damage: 20,
    headshotMult: 1.8,
    fireRate: 1.25,
    magSize: 6,
    maxReserve: 42,
    reloadTime: 2.2,
    spread: 0.068,
    adsSpread: 0.045,
    recoilPitch: 0.065,
    recoilKick: 0.14,
    pellets: 8,
    range: 32,
    auto: false,
    adsFov: 58,
    sfx: 'shotgun_fire',
    noiseRadius: 56,
  },
  {
    id: 'sniper',
    slot: 4,
    name: 'M24 Marksman',
    meshName: 'Weapon_Sniper',
    damage: 115,
    headshotMult: 3.0,
    fireRate: 0.85,
    magSize: 5,
    maxReserve: 30,
    reloadTime: 2.5,
    spread: 0.04,
    adsSpread: 0.001,
    recoilPitch: 0.075,
    recoilKick: 0.16,
    pellets: 1,
    range: 140,
    auto: false,
    adsFov: 24,
    sfx: 'sniper_fire',
    noiseRadius: 68,
    isScoped: true,
  },
  {
    id: 'knife',
    slot: 5,
    name: 'Combat Knife',
    meshName: 'Weapon_Knife',
    damage: 78,
    headshotMult: 1.5,
    fireRate: 2.2,
    magSize: 1,
    maxReserve: 0,
    reloadTime: 0.1,
    spread: 0,
    adsSpread: 0,
    recoilPitch: 0.01,
    recoilKick: 0.18,
    pellets: 1,
    range: 3.1,
    auto: false,
    adsFov: 70,
    sfx: 'knife_swing',
    noiseRadius: 6,
    isMelee: true,
  },
];

export const WEAPON_MAP: Record<WeaponId, WeaponSpec> = Object.fromEntries(
  WEAPON_LIST.map((w) => [w.id, w])
) as Record<WeaponId, WeaponSpec>;

// Per-weapon ADS sight alignment offsets (aligns open reflex / iron sight dot to screen center)
const ADS_OFFSETS: Record<WeaponId, [number, number, number]> = {
  pistol: [0, -0.071, -0.25],
  smg: [0, -0.118, -0.24],
  rifle: [0, -0.116, -0.25],
  shotgun: [0, -0.082, -0.28],
  sniper: [0, -0.112, -0.24],
  knife: [0.22, -0.20, -0.38],
};

// Muzzle tip positions in rig-local space
const MUZZLE_Z: Record<WeaponId, number> = {
  pistol: -0.24,
  smg: -0.46,
  rifle: -0.75,
  shotgun: -0.72,
  sniper: -0.92,
  knife: -0.3,
};

export function createDefaultWeaponRuntime(): Record<WeaponId, WeaponRuntime> {
  const rec = {} as Record<WeaponId, WeaponRuntime>;
  for (const w of WEAPON_LIST) {
    rec[w.id] = { mag: w.magSize, reserve: w.maxReserve, upgradeLevel: 1 };
  }
  return rec;
}

interface TracerItem {
  mesh: THREE.Mesh;
  life: number;
}

interface ActiveGrenade {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  fuse: number;
  trailTimer: number;
}

interface ImpactParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  growRate: number;
  isShell?: boolean;
}

interface ExplosionEffect {
  fireball: THREE.Mesh;
  shockwave: THREE.Mesh;
  life: number;
  maxLife: number;
}

export class WeaponSystem {
  public readonly rig = new THREE.Group();
  public activeId: WeaponId = 'rifle';
  public runtime: Record<WeaponId, WeaponRuntime> = createDefaultWeaponRuntime();
  public grenades = 3;
  public isReloading = false;
  public reloadTimer = 0;
  public isAds = false;
  public fireCooldown = 0;

  private weaponMeshes = new Map<WeaponId, THREE.Object3D>();
  private grenadeTemplate: THREE.Object3D | null = null;
  private muzzleFlashGroup: THREE.Group;
  private muzzleLight: THREE.PointLight;
  private explosionLight: THREE.PointLight;
  private muzzleTimer = 0;
  private explosionLightTimer = 0;

  private recoilOffset = 0;
  private recoilRoll = 0;
  private equipTimer = 0;
  private meleeSwingTimer = 0;
  private bobPhase = 0;
  private adsBlend = 0;

  private tracers: TracerItem[] = [];
  private activeGrenades: ActiveGrenade[] = [];
  private particles: ImpactParticle[] = [];
  private particlePool: THREE.Mesh[] = [];
  private shellPool: THREE.Mesh[] = [];
  private explosions: ExplosionEffect[] = [];

  private tracerMat: THREE.MeshBasicMaterial;
  private bloodMat: THREE.MeshBasicMaterial;
  private sparkMat: THREE.MeshBasicMaterial;
  private dustMat: THREE.MeshBasicMaterial;
  private smokeMat: THREE.MeshBasicMaterial;
  private emberMat: THREE.MeshBasicMaterial;
  private shellMat: THREE.MeshStandardMaterial;
  private fireballGeo: THREE.SphereGeometry;
  private shockwaveGeo: THREE.RingGeometry;
  private scene: THREE.Scene;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.rig.name = 'WeaponRig';
    camera.add(this.rig);

    // Multi-plane dynamic star muzzle flash
    this.muzzleFlashGroup = new THREE.Group();
    const flashCanvas = document.createElement('canvas');
    flashCanvas.width = 64;
    flashCanvas.height = 64;
    const fctx = flashCanvas.getContext('2d')!;
    const fg = fctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    fg.addColorStop(0, 'rgba(255,255,240,1)');
    fg.addColorStop(0.28, 'rgba(255,215,110,0.95)');
    fg.addColorStop(0.65, 'rgba(255,120,30,0.45)');
    fg.addColorStop(1, 'rgba(255,80,10,0)');
    fctx.fillStyle = fg;
    fctx.fillRect(0, 0, 64, 64);
    const flashTex = new THREE.CanvasTexture(flashCanvas);

    const flashMat = new THREE.MeshBasicMaterial({
      map: flashTex,
      color: 0xffdf99,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const planeA = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), flashMat);
    const planeB = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.14), flashMat);
    planeB.rotation.y = Math.PI * 0.5;
    planeB.position.z = -0.07;
    const planeC = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.14), flashMat);
    planeC.rotation.x = Math.PI * 0.5;
    planeC.position.z = -0.07;
    this.muzzleFlashGroup.add(planeA, planeB, planeC);
    this.muzzleFlashGroup.visible = false;
    this.rig.add(this.muzzleFlashGroup);

    // Pooled dynamic point lights (always visible = true, toggled via intensity = 0!)
    this.muzzleLight = new THREE.PointLight(0xffb55a, 0, 16, 2);
    this.muzzleLight.position.set(0.18, -0.08, -0.75);
    camera.add(this.muzzleLight);

    this.explosionLight = new THREE.PointLight(0xff6b2b, 0, 34, 1.8);
    scene.add(this.explosionLight);

    this.tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffe9a8,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.bloodMat = new THREE.MeshBasicMaterial({ color: 0xa81212 });
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffd86b,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustMat = new THREE.MeshBasicMaterial({
      color: 0x8c929b,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.smokeMat = new THREE.MeshBasicMaterial({
      color: 0x26292e,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    this.emberMat = new THREE.MeshBasicMaterial({
      color: 0xff7722,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.shellMat = new THREE.MeshStandardMaterial({
      color: 0xd9b152,
      roughness: 0.25,
      metalness: 0.92,
    });

    this.fireballGeo = new THREE.SphereGeometry(1.0, 14, 12);
    this.shockwaveGeo = new THREE.RingGeometry(0.65, 1.0, 24);
    this.shockwaveGeo.rotateX(-Math.PI / 2);

    // Pre-allocate impact/smoke/debris particle pool
    const pGeo = new THREE.DodecahedronGeometry(0.055, 0);
    for (let i = 0; i < 96; i++) {
      const m = new THREE.Mesh(pGeo, this.sparkMat);
      m.visible = false;
      scene.add(m);
      this.particlePool.push(m);
    }

    // Pre-allocate ejecting brass shell casings pool
    const sGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.026, 6);
    sGeo.rotateZ(Math.PI / 2);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(sGeo, this.shellMat);
      m.visible = false;
      scene.add(m);
      this.shellPool.push(m);
    }
  }

  public async loadModels(loader: GLTFLoader): Promise<void> {
    const gltf = await loader.loadAsync('assets/models/weapons.glb');
    for (const spec of WEAPON_LIST) {
      const node = gltf.scene.getObjectByName(spec.meshName);
      if (node) {
        const clone = node.clone(true);
        // Boost environment reflections on metallic viewmodels so guns read clearly in storm lighting
        clone.traverse((c) => {
          if ((c as THREE.Mesh).isMesh) {
            const mat = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
            if (mat && typeof mat.envMapIntensity === 'number') {
              mat.envMapIntensity = 1.65;
            }
          }
        });
        clone.visible = spec.id === this.activeId;
        this.rig.add(clone);
        this.weaponMeshes.set(spec.id, clone);
      }
    }
    const gNode = gltf.scene.getObjectByName('Weapon_Grenade');
    if (gNode) {
      this.grenadeTemplate = gNode.clone(true);
    }
  }

  public getSpec(): WeaponSpec {
    return WEAPON_MAP[this.activeId];
  }

  public getRuntime(): WeaponRuntime {
    return this.runtime[this.activeId];
  }

  public getDamageMultiplier(): number {
    return 1 + (this.runtime[this.activeId].upgradeLevel - 1) * 0.28;
  }

  public switchWeapon(id: WeaponId): void {
    if (this.activeId === id) return;
    this.isReloading = false;
    this.reloadTimer = 0;
    this.equipTimer = 0.24;
    this.activeId = id;
    for (const [wid, mesh] of this.weaponMeshes) {
      mesh.visible = wid === id;
    }
  }

  public switchSlot(slot: number): void {
    const idx = ((slot % WEAPON_LIST.length) + WEAPON_LIST.length) % WEAPON_LIST.length;
    this.switchWeapon(WEAPON_LIST[idx].id);
  }

  public getWeaponMeshes(): Map<WeaponId, THREE.Object3D> {
    return this.weaponMeshes;
  }

  public startReload(): boolean {
    const spec = this.getSpec();
    const rt = this.getRuntime();
    if (spec.isMelee || this.isReloading || rt.mag >= spec.magSize || rt.reserve <= 0) {
      return false;
    }
    this.isReloading = true;
    this.reloadTimer = spec.reloadTime;
    return true;
  }

  public refillAllAmmo(): void {
    for (const w of WEAPON_LIST) {
      if (w.isMelee) continue;
      const rt = this.runtime[w.id];
      rt.reserve = Math.min(w.maxReserve, rt.reserve + Math.ceil(w.magSize * 2));
    }
    this.grenades = Math.min(5, this.grenades + 1);
  }

  public upgradeActiveWeapon(): number {
    const rt = this.getRuntime();
    rt.upgradeLevel = Math.min(4, rt.upgradeLevel + 1);
    const spec = this.getSpec();
    if (!spec.isMelee) {
      rt.mag = spec.magSize;
      rt.reserve = spec.maxReserve;
    }
    return rt.upgradeLevel;
  }

  public triggerFireEffects(camera?: THREE.PerspectiveCamera): void {
    const spec = this.getSpec();
    this.recoilOffset = Math.min(0.22, this.recoilOffset + spec.recoilKick);
    this.recoilRoll = (Math.random() - 0.5) * 0.14;
    if (spec.isMelee) {
      this.meleeSwingTimer = 0.22;
      return;
    }
    this.muzzleTimer = 0.055;
    this.muzzleFlashGroup.visible = true;
    this.muzzleFlashGroup.position.set(0, 0.055, MUZZLE_Z[this.activeId]);
    this.muzzleFlashGroup.rotation.z = Math.random() * Math.PI * 2;
    const sc = this.activeId === 'shotgun' || this.activeId === 'sniper' ? 1.45 : 0.95 + Math.random() * 0.35;
    this.muzzleFlashGroup.scale.setScalar(sc);
    this.muzzleLight.intensity = 14;

    // Eject brass shell casing from right ejection port
    if (camera) {
      const shell = this.shellPool.find((s) => !s.visible);
      if (shell) {
        const portWorld = new THREE.Vector3(0.18, -0.10, -0.35).applyMatrix4(camera.matrixWorld);
        const rightDir = new THREE.Vector3(1, 0.55, 0.15).applyQuaternion(camera.quaternion);
        shell.position.copy(portWorld);
        shell.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        shell.scale.setScalar(1.0);
        shell.visible = true;
        this.particles.push({
          mesh: shell,
          vel: rightDir.multiplyScalar(2.4 + Math.random() * 1.1),
          life: 0.65,
          maxLife: 0.65,
          gravity: 11,
          growRate: 0,
          isShell: true,
        });
      }
    }
  }

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const dist = start.distanceTo(end);
    if (dist < 0.6) return;
    const geo = new THREE.BoxGeometry(0.018, 0.018, Math.min(dist, 26));
    const mesh = new THREE.Mesh(geo, this.tracerMat);
    mesh.position.copy(start).lerp(end, 0.5);
    mesh.lookAt(end);
    this.scene.add(mesh);
    this.tracers.push({ mesh, life: 0.05 });
  }

  public spawnImpact(pos: THREE.Vector3, surface: ImpactSurface | boolean, normal?: THREE.Vector3): void {
    const surf: ImpactSurface =
      typeof surface === 'boolean' ? (surface ? 'blood' : 'concrete') : surface;
    const count = surf === 'blood' ? 10 : surf === 'metal' ? 8 : 7;
    const mat = surf === 'blood' ? this.bloodMat : surf === 'metal' ? this.sparkMat : this.dustMat;

    for (let i = 0; i < count; i++) {
      const m = this.particlePool.find((p) => !p.visible);
      if (!m) break;
      m.material = mat;
      m.position.copy(pos);
      const baseScale = surf === 'concrete' ? 1.5 : surf === 'blood' ? 1.15 : 0.85;
      m.scale.setScalar(baseScale * (0.65 + Math.random() * 0.7));
      m.visible = true;

      const vx = (Math.random() - 0.5) * (surf === 'metal' ? 7.5 : 4.8);
      const vy = (surf === 'concrete' ? 1.0 : 1.5) + Math.random() * 3.4;
      const vz = (Math.random() - 0.5) * (surf === 'metal' ? 7.5 : 4.8);
      const vel = new THREE.Vector3(vx, vy, vz);
      if (normal) vel.addScaledVector(normal, surf === 'metal' ? 3.2 : 1.6);

      const maxLife = surf === 'concrete' ? 0.36 + Math.random() * 0.22 : 0.24 + Math.random() * 0.18;
      this.particles.push({
        mesh: m,
        vel,
        life: maxLife,
        maxLife,
        gravity: surf === 'concrete' ? 3.5 : 13.5,
        growRate: surf === 'concrete' ? 2.6 : 0,
      });
    }
  }

  public spawnExplosion(pos: THREE.Vector3): void {
    this.explosionLight.position.set(pos.x, pos.y + 1.8, pos.z);
    this.explosionLight.intensity = 52;
    this.explosionLightTimer = 0.52;

    // 1. Expanding incandescent fireball core
    const fbMat = new THREE.MeshBasicMaterial({
      color: 0xffaa33,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const fireball = new THREE.Mesh(this.fireballGeo, fbMat);
    fireball.position.set(pos.x, pos.y + 0.5, pos.z);
    fireball.scale.setScalar(0.4);
    this.scene.add(fireball);

    // 2. Ground shockwave ring
    const swMat = new THREE.MeshBasicMaterial({
      color: 0xffcc77,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shockwave = new THREE.Mesh(this.shockwaveGeo, swMat);
    shockwave.position.set(pos.x, 0.08, pos.z);
    shockwave.scale.setScalar(0.5);
    this.scene.add(shockwave);

    this.explosions.push({ fireball, shockwave, life: 0.58, maxLife: 0.58 });

    // 3. Rising dark smoke plumes
    for (let i = 0; i < 10; i++) {
      const m = this.particlePool.find((p) => !p.visible);
      if (!m) break;
      m.material = this.smokeMat;
      m.position.set(pos.x + (Math.random() - 0.5) * 1.4, pos.y + 0.4, pos.z + (Math.random() - 0.5) * 1.4);
      m.scale.setScalar(5.0 + Math.random() * 3.5);
      m.visible = true;
      const maxLife = 0.75 + Math.random() * 0.45;
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 3.2, 2.8 + Math.random() * 3.2, (Math.random() - 0.5) * 3.2),
        life: maxLife,
        maxLife,
        gravity: -1.2, // smoke rises!
        growRate: 3.5,
      });
    }

    // 4. Flying glowing embers & debris chunks
    for (let i = 0; i < 16; i++) {
      const m = this.particlePool.find((p) => !p.visible);
      if (!m) break;
      m.material = i % 3 === 0 ? this.sparkMat : this.emberMat;
      m.position.set(pos.x, pos.y + 0.3, pos.z);
      m.scale.setScalar(1.4 + Math.random() * 1.2);
      m.visible = true;
      const ang = Math.random() * Math.PI * 2;
      const spd = 4.5 + Math.random() * 8.5;
      const maxLife = 0.45 + Math.random() * 0.35;
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 4.5 + Math.random() * 6.5, Math.sin(ang) * spd),
        life: maxLife,
        maxLife,
        gravity: 16,
        growRate: 0,
      });
    }
  }

  public throwGrenade(origin: THREE.Vector3, dir: THREE.Vector3): boolean {
    if (this.grenades <= 0) return false;
    this.grenades--;
    const mesh = this.grenadeTemplate
      ? this.grenadeTemplate.clone(true)
      : new THREE.Mesh(
          new THREE.SphereGeometry(0.08, 8, 8),
          new THREE.MeshStandardMaterial({ color: 0x3b4d32 })
        );
    mesh.position.copy(origin);
    mesh.scale.setScalar(1.35);
    this.scene.add(mesh);
    const vel = dir.clone().multiplyScalar(17).add(new THREE.Vector3(0, 4.5, 0));
    this.activeGrenades.push({ mesh, vel, fuse: 2.0, trailTimer: 0 });
    return true;
  }

  public update(
    dt: number,
    isMoving: boolean,
    isSprinting: boolean,
    camera: THREE.PerspectiveCamera,
    onGrenadeExplode: (pos: THREE.Vector3) => void
  ): void {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.equipTimer = Math.max(0, this.equipTimer - dt);

    // Reload timer
    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const spec = this.getSpec();
        const rt = this.getRuntime();
        const needed = spec.magSize - rt.mag;
        const take = Math.min(needed, rt.reserve);
        rt.mag += take;
        rt.reserve -= take;
        this.isReloading = false;
      }
    }

    // Muzzle flash & explosion light decay
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) {
        this.muzzleFlashGroup.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
    if (this.explosionLightTimer > 0) {
      this.explosionLightTimer -= dt;
      this.explosionLight.intensity = Math.max(0, (this.explosionLightTimer / 0.52) * 52);
    }

    // ADS FOV + clean sight alignment interpolation
    const spec = this.getSpec();
    const wantAds = this.isAds && !this.isReloading && !isSprinting && !spec.isMelee;
    this.adsBlend += ((wantAds ? 1 : 0) - this.adsBlend) * Math.min(1, dt * 15);
    const targetFov = THREE.MathUtils.lerp(72, spec.adsFov, this.adsBlend);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = targetFov;
      camera.updateProjectionMatrix();
    }

    const activeMesh = this.weaponMeshes.get(this.activeId);
    if (activeMesh) {
      activeMesh.visible = !(spec.isScoped && this.adsBlend > 0.72);
    }

    // Smooth spring recoil recovery & walking bob
    this.recoilOffset = Math.max(0, this.recoilOffset - dt * 1.15);
    this.recoilRoll = THREE.MathUtils.lerp(this.recoilRoll, 0, Math.min(1, dt * 14));
    if (isMoving) {
      this.bobPhase += dt * (isSprinting ? 13 : 8.5);
    }
    const bobAmp = isMoving ? (1 - this.adsBlend * 0.85) * (isSprinting ? 0.017 : 0.0095) : 0.0018;
    const bobX = Math.cos(this.bobPhase) * bobAmp;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * bobAmp;

    const hipX = 0.22;
    const hipY = -0.20;
    const hipZ = -0.38;
    const [adsX, adsY, adsZ] = ADS_OFFSETS[this.activeId];

    let posX = THREE.MathUtils.lerp(hipX, adsX, this.adsBlend) + bobX;
    let posY = THREE.MathUtils.lerp(hipY, adsY, this.adsBlend) - bobY;
    let posZ = THREE.MathUtils.lerp(hipZ, adsZ, this.adsBlend) + this.recoilOffset;
    let rotX = this.recoilOffset * 1.35;
    let rotY = 0;
    let rotZ = this.recoilRoll;

    // Equip raise curve
    if (this.equipTimer > 0) {
      const ep = this.equipTimer / 0.24;
      posY -= ep * 0.16;
      rotX -= ep * 0.45;
    }

    // Multi-stage tactical reload animation
    if (this.isReloading) {
      const total = Math.max(0.2, spec.reloadTime);
      const prog = 1 - Math.max(0, this.reloadTimer) / total;
      const dip = Math.sin(prog * Math.PI);
      const slap = prog > 0.72 ? Math.sin(((prog - 0.72) / 0.28) * Math.PI) * 0.04 : 0;
      posY -= dip * 0.14 - slap;
      rotX -= dip * 0.48;
      rotY += dip * 0.36;
      rotZ -= dip * 0.42;
    } else if (isSprinting && !wantAds) {
      rotY += 0.38;
      rotX -= 0.14;
      rotZ += 0.12;
      posY -= 0.04;
    }

    if (this.meleeSwingTimer > 0) {
      this.meleeSwingTimer -= dt;
      const p = 1 - this.meleeSwingTimer / 0.22;
      const swing = Math.sin(p * Math.PI);
      posX -= swing * 0.28;
      posZ -= swing * 0.18;
      rotY += swing * 1.15;
      rotX -= swing * 0.48;
    }

    this.rig.position.set(posX, posY, posZ);
    this.rig.rotation.set(rotX, rotY, rotZ);

    // Update Tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      this.tracers[i].life -= dt;
      if (this.tracers[i].life <= 0) {
        this.scene.remove(this.tracers[i].mesh);
        this.tracers[i].mesh.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }

    // Update Impact / Smoke / Shell Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.isShell) {
        p.mesh.rotation.x += dt * 16;
        p.mesh.rotation.y += dt * 12;
        if (p.mesh.position.y < 0.03) {
          p.mesh.position.y = 0.03;
          p.vel.y = Math.abs(p.vel.y) * 0.35;
          p.vel.x *= 0.65;
          p.vel.z *= 0.65;
        }
      } else if (p.growRate > 0) {
        p.mesh.scale.addScalar(p.growRate * dt);
      }
      if (p.life <= 0 || (!p.isShell && p.mesh.position.y < 0.01)) {
        p.mesh.visible = false;
        this.particles.splice(i, 1);
      }
    }

    // Update Multi-Layered Explosions
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const ex = this.explosions[i];
      ex.life -= dt;
      const prog = 1 - Math.max(0, ex.life) / ex.maxLife;
      ex.fireball.scale.setScalar(0.5 + prog * 4.4);
      const fbMat = ex.fireball.material as THREE.MeshBasicMaterial;
      fbMat.opacity = Math.max(0, (1 - prog) * 0.92);
      fbMat.color.setHex(prog < 0.25 ? 0xfff0b3 : prog < 0.6 ? 0xff7722 : 0xcc3311);

      ex.shockwave.scale.setScalar(0.6 + prog * 11.5);
      const swMat = ex.shockwave.material as THREE.MeshBasicMaterial;
      swMat.opacity = Math.max(0, (1 - prog) * 0.78);

      if (ex.life <= 0) {
        this.scene.remove(ex.fireball);
        this.scene.remove(ex.shockwave);
        fbMat.dispose();
        swMat.dispose();
        this.explosions.splice(i, 1);
      }
    }

    // Update Active Grenades with smoke arc trail
    for (let i = this.activeGrenades.length - 1; i >= 0; i--) {
      const g = this.activeGrenades[i];
      g.fuse -= dt;
      g.trailTimer -= dt;
      g.vel.y -= 18 * dt;
      g.mesh.position.addScaledVector(g.vel, dt);
      g.mesh.rotation.x += dt * 7;
      g.mesh.rotation.z += dt * 5;

      if (g.trailTimer <= 0) {
        g.trailTimer = 0.045;
        const sm = this.particlePool.find((p) => !p.visible);
        if (sm) {
          sm.material = this.dustMat;
          sm.position.copy(g.mesh.position);
          sm.scale.setScalar(1.1);
          sm.visible = true;
          this.particles.push({
            mesh: sm,
            vel: new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.5, (Math.random() - 0.5) * 0.4),
            life: 0.28,
            maxLife: 0.28,
            gravity: -0.4,
            growRate: 1.8,
          });
        }
      }

      if (g.mesh.position.y < 0.12) {
        g.mesh.position.y = 0.12;
        g.vel.y = Math.abs(g.vel.y) * 0.42;
        g.vel.x *= 0.72;
        g.vel.z *= 0.72;
      }
      if (g.fuse <= 0) {
        const pos = g.mesh.position.clone();
        this.scene.remove(g.mesh);
        this.activeGrenades.splice(i, 1);
        this.spawnExplosion(pos);
        onGrenadeExplode(pos);
      }
    }
  }

  public spawnRemoteExplosion(pos: THREE.Vector3): void {
    this.spawnExplosion(pos);
  }

  public isSniperScoped(): boolean {
    return Boolean(this.getSpec().isScoped && this.adsBlend > 0.72);
  }
}
