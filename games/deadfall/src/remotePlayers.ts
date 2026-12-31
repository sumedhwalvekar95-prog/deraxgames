import * as THREE from 'three';
import type { WeaponId } from './types';
import type { PlayerPose, RemotePoseEntry, RoomPlayerInfo, SquadMemberState } from './net';
import { WEAPON_LIST } from './weapons';

const SQUAD_ACCENTS = [0x38bdf8, 0x22c55e, 0xf59e0b, 0xa78bfa];

interface RemoteSurvivor {
  id: string;
  username: string;
  slotIndex: number;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  upperPivot: THREE.Group;
  headPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  weaponMount: THREE.Group;
  muzzleFlash: THREE.Mesh;
  weaponMeshes: Map<WeaponId, THREE.Object3D>;
  activeWeapon: WeaponId;

  // Name & status floating sprite
  tagSprite: THREE.Sprite;
  tagCanvas: HTMLCanvasElement;
  tagTexture: THREE.CanvasTexture;
  lastTagKey: string;

  // Interpolation & VFX state
  currentPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  currentYaw: number;
  targetYaw: number;
  currentPitch: number;
  targetPitch: number;
  crouchBlend: number;
  targetCrouch: boolean;
  targetSprint: boolean;
  hp: number;
  downed: boolean;
  dead: boolean;
  bleedout: number;
  reviveProgress: number;
  walkPhase: number;
  muzzleTimer: number;
  reloadTimer: number;
}

export interface MinimapPeer {
  x: number;
  z: number;
  yaw: number;
  downed: boolean;
  color: string;
}

export interface DownedPeerInfo {
  id: string;
  username: string;
  distance: number;
  bleedout: number;
  reviveProgress: number;
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

export class RemotePlayerManager {
  private peers = new Map<string, RemoteSurvivor>();
  private weaponTemplates = new Map<WeaponId, THREE.Object3D>();

  // Shared survivor materials
  private armorMat = new THREE.MeshStandardMaterial({ color: 0x27313d, roughness: 0.72, metalness: 0.28 });
  private clothMat = new THREE.MeshStandardMaterial({ color: 0x39443c, roughness: 0.88, metalness: 0.05 });
  private bootMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.85, metalness: 0.12 });
  private skinMat = new THREE.MeshStandardMaterial({ color: 0xbfa08a, roughness: 0.75, metalness: 0.02 });
  private helmetMat = new THREE.MeshStandardMaterial({ color: 0x1e262f, roughness: 0.55, metalness: 0.35 });
  private muzzleMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private muzzleGeo = new THREE.SphereGeometry(0.11, 8, 6);
  private shadowMat: THREE.MeshBasicMaterial;
  private shadowGeo: THREE.PlaneGeometry;

  constructor(private scene: THREE.Scene) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.shadowGeo = new THREE.PlaneGeometry(1.15, 1.15);
    this.shadowGeo.rotateX(-Math.PI / 2);
  }

  public setWeaponTemplates(templates: Map<WeaponId, THREE.Object3D>): void {
    this.weaponTemplates.clear();
    for (const [id, mesh] of templates.entries()) {
      this.weaponTemplates.set(id, mesh.clone(true));
    }
  }

  public syncRoster(
    players: RoomPlayerInfo[],
    localPlayerId: string | null,
    spawns?: Record<string, { x: number; z: number; yaw: number }>
  ): void {
    const activeIds = new Set<string>();
    for (const p of players) {
      if (p.id === localPlayerId) continue;
      activeIds.add(p.id);
      if (!this.peers.has(p.id)) {
        const sp = spawns?.[p.id] ?? { x: 0, z: 12, yaw: 0 };
        this.spawnPeer(p.id, p.username, p.slotIndex, sp.x, sp.z, sp.yaw);
      } else {
        const peer = this.peers.get(p.id)!;
        if (peer.username !== p.username) {
          peer.username = p.username;
          this.redrawTag(peer);
        }
      }
    }

    for (const id of [...this.peers.keys()]) {
      if (!activeIds.has(id)) {
        this.removePeer(id);
      }
    }
  }

  public syncSquadMembers(members: SquadMemberState[], localPlayerId: string | null): void {
    for (const m of members) {
      if (m.id === localPlayerId) continue;
      const peer = this.peers.get(m.id);
      if (!peer) continue;
      peer.hp = m.hp;
      peer.downed = m.downed;
      peer.dead = m.dead;
      peer.bleedout = m.bleedout;
      peer.reviveProgress = m.reviveProgress;
      this.redrawTag(peer);
    }
  }

  public applyPoses(entries: RemotePoseEntry[]): void {
    for (const entry of entries) {
      let peer = this.peers.get(entry.id);
      if (!peer) {
        peer = this.spawnPeer(
          entry.id,
          entry.username,
          this.peers.size + 1,
          entry.pose.x,
          entry.pose.z,
          entry.pose.yaw
        );
      }
      this.applySinglePose(peer, entry.username, entry.pose);
    }
  }

  public triggerFire(playerId: string): void {
    const peer = this.peers.get(playerId);
    if (!peer) return;
    peer.muzzleTimer = 0.065;
    peer.muzzleFlash.visible = true;
    peer.muzzleFlash.scale.setScalar(0.85 + Math.random() * 0.45);
  }

  public triggerReload(playerId: string): void {
    const peer = this.peers.get(playerId);
    if (!peer) return;
    peer.reloadTimer = 1.35;
  }

  public getNearestDownedPeer(x: number, z: number, maxDist = 3.2): DownedPeerInfo | null {
    let best: DownedPeerInfo | null = null;
    for (const peer of this.peers.values()) {
      if (!peer.downed || peer.dead) continue;
      const d = Math.hypot(peer.currentPos.x - x, peer.currentPos.z - z);
      if (d <= maxDist && (!best || d < best.distance)) {
        best = {
          id: peer.id,
          username: peer.username,
          distance: d,
          bleedout: peer.bleedout,
          reviveProgress: peer.reviveProgress,
        };
      }
    }
    return best;
  }

  private applySinglePose(peer: RemoteSurvivor, username: string, pose: PlayerPose): void {
    peer.username = username;
    const groundY = Math.max(0, pose.y - (pose.crouch ? 1.08 : 1.72));
    peer.targetPos.set(pose.x, groundY, pose.z);
    peer.targetYaw = pose.yaw;
    peer.targetPitch = pose.pitch;
    peer.targetCrouch = pose.crouch;
    peer.targetSprint = pose.sprint;
    peer.hp = pose.hp;
    peer.downed = pose.downed || pose.hp <= 0;

    if (peer.activeWeapon !== pose.weapon) {
      peer.activeWeapon = pose.weapon;
      for (const [wid, mesh] of peer.weaponMeshes.entries()) {
        mesh.visible = wid === pose.weapon;
      }
    }

    this.redrawTag(peer);
  }

  private spawnPeer(id: string, username: string, slotIndex: number, x: number, z: number, yaw: number): RemoteSurvivor {
    const accentHex = SQUAD_ACCENTS[slotIndex % SQUAD_ACCENTS.length];
    const visorMat = new THREE.MeshStandardMaterial({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.75,
      roughness: 0.2,
      metalness: 0.6,
    });

    const root = new THREE.Group();
    root.name = `RemoteSurvivor_${id}`;
    root.position.set(x, 0, z);
    root.rotation.y = yaw;

    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadow.position.y = 0.02;
    root.add(shadow);

    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    const legGeo = new THREE.BoxGeometry(0.18, 0.78, 0.2);
    const bootGeo = new THREE.BoxGeometry(0.2, 0.16, 0.28);

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.14, 0.86, 0);
    const leftLeg = new THREE.Mesh(legGeo, this.clothMat);
    leftLeg.position.y = -0.39;
    leftLeg.castShadow = true;
    const leftBoot = new THREE.Mesh(bootGeo, this.bootMat);
    leftBoot.position.set(0, -0.78, -0.04);
    leftBoot.castShadow = true;
    leftLegPivot.add(leftLeg, leftBoot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.14, 0.86, 0);
    const rightLeg = new THREE.Mesh(legGeo, this.clothMat);
    rightLeg.position.y = -0.39;
    rightLeg.castShadow = true;
    const rightBoot = new THREE.Mesh(bootGeo, this.bootMat);
    rightBoot.position.set(0, -0.78, -0.04);
    rightBoot.castShadow = true;
    rightLegPivot.add(rightLeg, rightBoot);

    bodyPivot.add(leftLegPivot, rightLegPivot);

    const upperPivot = new THREE.Group();
    upperPivot.position.set(0, 0.88, 0);
    bodyPivot.add(upperPivot);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.26), this.clothMat);
    torso.position.y = 0.29;
    torso.castShadow = true;
    upperPivot.add(torso);

    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.44, 0.31), this.armorMat);
    vest.position.y = 0.32;
    vest.castShadow = true;
    upperPivot.add(vest);

    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.16), this.armorMat);
    pack.position.set(0, 0.32, 0.21);
    pack.castShadow = true;
    upperPivot.add(pack);

    const patchGeo = new THREE.BoxGeometry(0.06, 0.08, 0.14);
    const patchL = new THREE.Mesh(patchGeo, visorMat);
    patchL.position.set(-0.27, 0.46, 0);
    const patchR = new THREE.Mesh(patchGeo, visorMat);
    patchR.position.set(0.27, 0.46, 0);
    upperPivot.add(patchL, patchR);

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.62, 0);
    upperPivot.add(headPivot);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.25, 0.24), this.skinMat);
    head.position.y = 0.13;
    head.castShadow = true;
    headPivot.add(head);

    const helmet = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.18, 0.3), this.helmetMat);
    helmet.position.set(0, 0.21, 0.01);
    helmet.castShadow = true;
    headPivot.add(helmet);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.075, 0.05), visorMat);
    visor.position.set(0, 0.14, -0.125);
    headPivot.add(visor);

    const armGeo = new THREE.BoxGeometry(0.14, 0.52, 0.15);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.31, 0.5, 0);
    const leftArm = new THREE.Mesh(armGeo, this.clothMat);
    leftArm.position.set(0, -0.22, -0.08);
    leftArm.rotation.x = 0.72;
    leftArm.castShadow = true;
    leftArmPivot.add(leftArm);
    upperPivot.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.31, 0.5, 0);
    const rightArm = new THREE.Mesh(armGeo, this.clothMat);
    rightArm.position.set(0, -0.22, -0.08);
    rightArm.rotation.x = 0.92;
    rightArm.castShadow = true;
    rightArmPivot.add(rightArm);
    upperPivot.add(rightArmPivot);

    const weaponMount = new THREE.Group();
    weaponMount.position.set(-0.08, -0.18, -0.34);
    rightArmPivot.add(weaponMount);

    // Muzzle flash sphere at weapon barrel tip
    const muzzleFlash = new THREE.Mesh(this.muzzleGeo, this.muzzleMat);
    muzzleFlash.position.set(0, 0.04, -0.68);
    muzzleFlash.visible = false;
    weaponMount.add(muzzleFlash);

    const weaponMeshes = new Map<WeaponId, THREE.Object3D>();
    for (const spec of WEAPON_LIST) {
      const tpl = this.weaponTemplates.get(spec.id);
      let mesh: THREE.Object3D;
      if (tpl) {
        mesh = tpl.clone(true);
        mesh.scale.setScalar(1.05);
      } else {
        const len = spec.isMelee ? 0.32 : spec.id === 'sniper' ? 0.95 : spec.id === 'pistol' ? 0.28 : 0.68;
        mesh = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, len), this.helmetMat);
        mesh.position.z = -len * 0.35;
      }
      mesh.visible = spec.id === 'rifle';
      weaponMount.add(mesh);
      weaponMeshes.set(spec.id, mesh);
    }

    const tagCanvas = document.createElement('canvas');
    tagCanvas.width = 256;
    tagCanvas.height = 72;
    const tagTexture = new THREE.CanvasTexture(tagCanvas);
    tagTexture.colorSpace = THREE.SRGBColorSpace;
    const tagMat = new THREE.SpriteMaterial({
      map: tagTexture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const tagSprite = new THREE.Sprite(tagMat);
    tagSprite.scale.set(1.5, 0.42, 1);
    tagSprite.position.set(0, 2.22, 0);
    root.add(tagSprite);

    this.scene.add(root);

    const survivor: RemoteSurvivor = {
      id,
      username,
      slotIndex,
      root,
      bodyPivot,
      upperPivot,
      headPivot,
      leftLegPivot,
      rightLegPivot,
      leftArmPivot,
      rightArmPivot,
      weaponMount,
      muzzleFlash,
      weaponMeshes,
      activeWeapon: 'rifle',
      tagSprite,
      tagCanvas,
      tagTexture,
      lastTagKey: '',
      currentPos: new THREE.Vector3(x, 0, z),
      targetPos: new THREE.Vector3(x, 0, z),
      currentYaw: yaw,
      targetYaw: yaw,
      currentPitch: 0,
      targetPitch: 0,
      crouchBlend: 0,
      targetCrouch: false,
      targetSprint: false,
      hp: 100,
      downed: false,
      dead: false,
      bleedout: 30,
      reviveProgress: 0,
      walkPhase: 0,
      muzzleTimer: 0,
      reloadTimer: 0,
    };

    this.redrawTag(survivor);
    this.peers.set(id, survivor);
    return survivor;
  }

  private redrawTag(peer: RemoteSurvivor): void {
    const statusLabel = peer.dead
      ? 'KIA'
      : peer.downed
      ? peer.reviveProgress > 0.02
        ? `REV ${Math.round(peer.reviveProgress * 100)}%`
        : `DOWN ${Math.ceil(peer.bleedout)}s`
      : peer.targetCrouch
      ? 'CROUCH'
      : peer.targetSprint
      ? 'SPRINT'
      : 'ACTIVE';
    const key = `${peer.username}|${peer.hp}|${statusLabel}`;
    if (key === peer.lastTagKey) return;
    peer.lastTagKey = key;

    const ctx = peer.tagCanvas.getContext('2d')!;
    const w = peer.tagCanvas.width;
    const h = peer.tagCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = peer.downed ? 'rgba(69, 10, 10, 0.88)' : 'rgba(8, 13, 20, 0.82)';
    ctx.fillRect(6, 4, w - 12, h - 8);

    const accentColor = `#${SQUAD_ACCENTS[peer.slotIndex % SQUAD_ACCENTS.length].toString(16).padStart(6, '0')}`;
    ctx.strokeStyle = peer.downed ? '#ef4444' : accentColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 4, w - 12, h - 8);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px ChakraPetch, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(peer.username.toUpperCase().slice(0, 13), 16, 25);

    ctx.fillStyle = peer.downed ? '#fca5a5' : '#94a3b8';
    ctx.font = 'bold 13px SpaceMono, monospace';
    ctx.textAlign = 'right';
    ctx.fillText(statusLabel, w - 16, 25);

    const barX = 16;
    const barY = 44;
    const barW = w - 32;
    const barH = 11;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(barX, barY, barW, barH);

    if (peer.downed && !peer.dead) {
      const pct = peer.reviveProgress > 0.02 ? peer.reviveProgress : Math.max(0, Math.min(1, peer.bleedout / 30));
      ctx.fillStyle = peer.reviveProgress > 0.02 ? '#38bdf8' : '#ef4444';
      ctx.fillRect(barX, barY, Math.round(barW * pct), barH);
    } else {
      const pct = Math.max(0, Math.min(1, peer.hp / 100));
      ctx.fillStyle = peer.hp < 30 ? '#ef4444' : peer.hp < 60 ? '#f59e0b' : '#22c55e';
      ctx.fillRect(barX, barY, Math.round(barW * pct), barH);
    }

    peer.tagTexture.needsUpdate = true;
  }

  public removePeer(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.scene.remove(peer.root);
    peer.tagTexture.dispose();
    (peer.tagSprite.material as THREE.SpriteMaterial).dispose();
    this.peers.delete(id);
  }

  public clearAll(): void {
    for (const id of [...this.peers.keys()]) {
      this.removePeer(id);
    }
  }

  public update(dt: number): void {
    const posAlpha = 1 - Math.exp(-14 * dt);
    const rotAlpha = 1 - Math.exp(-16 * dt);

    for (const peer of this.peers.values()) {
      const prevX = peer.currentPos.x;
      const prevZ = peer.currentPos.z;

      peer.currentPos.lerp(peer.targetPos, posAlpha);
      peer.currentYaw = lerpAngle(peer.currentYaw, peer.targetYaw, rotAlpha);
      peer.currentPitch = THREE.MathUtils.lerp(peer.currentPitch, peer.targetPitch, rotAlpha);

      // Decay remote muzzle flash & reload animation
      if (peer.muzzleTimer > 0) {
        peer.muzzleTimer -= dt;
        if (peer.muzzleTimer <= 0) {
          peer.muzzleFlash.visible = false;
        }
      }
      if (peer.reloadTimer > 0) {
        peer.reloadTimer = Math.max(0, peer.reloadTimer - dt);
      }

      const moveDist = Math.hypot(peer.currentPos.x - prevX, peer.currentPos.z - prevZ);
      const speed = dt > 0.0001 ? moveDist / dt : 0;

      const targetCrouchVal = peer.downed ? 1.0 : peer.targetCrouch ? 0.55 : 0;
      peer.crouchBlend = THREE.MathUtils.lerp(peer.crouchBlend, targetCrouchVal, Math.min(1, dt * 10));

      peer.root.position.copy(peer.currentPos);
      peer.root.rotation.y = peer.currentYaw;

      if (peer.downed) {
        peer.bodyPivot.position.y = -0.58;
        peer.bodyPivot.rotation.x = 0.65;
        peer.leftLegPivot.rotation.x = -1.0;
        peer.rightLegPivot.rotation.x = -0.8;
        peer.tagSprite.position.y = 1.52;
      } else {
        peer.bodyPivot.position.y = -peer.crouchBlend * 0.42;
        peer.bodyPivot.rotation.x = peer.crouchBlend * 0.22;

        if (speed > 0.25) {
          peer.walkPhase += dt * Math.min(14, speed * 1.9);
          const swing = Math.sin(peer.walkPhase) * Math.min(0.68, speed * 0.11);
          peer.leftLegPivot.rotation.x = swing;
          peer.rightLegPivot.rotation.x = -swing;
          peer.bodyPivot.position.y += Math.abs(Math.cos(peer.walkPhase)) * 0.035;
        } else {
          peer.leftLegPivot.rotation.x = THREE.MathUtils.lerp(peer.leftLegPivot.rotation.x, 0, dt * 10);
          peer.rightLegPivot.rotation.x = THREE.MathUtils.lerp(peer.rightLegPivot.rotation.x, 0, dt * 10);
        }

        const clampedPitch = THREE.MathUtils.clamp(peer.currentPitch, -0.85, 0.85);
        const reloadDip = peer.reloadTimer > 0 ? Math.sin((peer.reloadTimer / 1.35) * Math.PI) * 0.65 : 0;
        peer.headPivot.rotation.x = clampedPitch * 0.7;
        peer.rightArmPivot.rotation.x = clampedPitch * 0.8 - reloadDip * 0.45;
        peer.leftArmPivot.rotation.x = clampedPitch * 0.5 - reloadDip;
        peer.weaponMount.rotation.z = reloadDip * 0.5;
        peer.tagSprite.position.y = 2.22 - peer.crouchBlend * 0.35;
      }
    }
  }

  public getPeerCount(): number {
    return this.peers.size;
  }

  public getMinimapPeers(): MinimapPeer[] {
    const list: MinimapPeer[] = [];
    for (const peer of this.peers.values()) {
      list.push({
        x: peer.currentPos.x,
        z: peer.currentPos.z,
        yaw: peer.currentYaw,
        downed: peer.downed,
        color: `#${SQUAD_ACCENTS[peer.slotIndex % SQUAD_ACCENTS.length].toString(16).padStart(6, '0')}`,
      });
    }
    return list;
  }
}
