import * as THREE from 'three';
import { HEROES } from './heroes';
import type { CharacterRig, ModelLibrary } from './heroMesh';
import type { HeroId, TeamId } from './types';

export interface RemotePlayerState {
  sessionId: string;
  name: string;
  hero: HeroId;
  team: TeamId;
  ready: boolean;
  isHost: boolean;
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
  kills: number;
  deaths: number;
  score: number;
  stealth: boolean;
}

export interface RemotePlayerView {
  sessionId: string;
  name: string;
  heroId: HeroId;
  team: TeamId;
  rig: CharacterRig;
  nameSprite: THREE.Sprite;
  nameTexture: THREE.CanvasTexture;
  reviveRing: THREE.Mesh;
  pos: THREE.Vector3;
  targetPos: THREE.Vector3;
  vel: THREE.Vector3;
  smoothedSpeed: number;
  yaw: number;
  targetYaw: number;
  pitch: number;
  targetPitch: number;
  grounded: boolean;
  hp: number;
  maxHp: number;
  shield: number;
  alive: boolean;
  downed: boolean;
  stealth: boolean;
  accentColor: number;
}

function getTeamBadgeHex(team: TeamId, heroAccent: string): string {
  if (team === 'blue') return '#38bdf8';
  if (team === 'red') return '#f87171';
  if (team === 'coop') return '#34d399';
  return heroAccent;
}

function createNameplateTexture(
  label: string,
  heroName: string,
  accentHex: string,
  team: TeamId
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 72;
  const ctx = canvas.getContext('2d')!;
  const borderHex = getTeamBadgeHex(team, accentHex);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(7, 12, 24, 0.84)';
  ctx.fillRect(6, 8, canvas.width - 12, canvas.height - 16);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 8, canvas.width - 12, canvas.height - 16);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 23px ChakraPetch, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label.slice(0, 14).toUpperCase(), canvas.width / 2, 27);

  ctx.fillStyle = borderHex;
  ctx.font = 'bold 15px ChakraPetch, sans-serif';
  const teamTag = team === 'blue' ? 'BLUE • ' : team === 'red' ? 'RED • ' : team === 'coop' ? 'ALLY • ' : '';
  ctx.fillText(`${teamTag}${heroName.toUpperCase()}`, canvas.width / 2, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const reviveRingGeo = new THREE.RingGeometry(1.15, 1.42, 28);
reviveRingGeo.rotateX(-Math.PI / 2);

export function createRemotePlayerView(
  models: ModelLibrary,
  scene: THREE.Scene,
  state: RemotePlayerState
): RemotePlayerView {
  const heroId: HeroId = HEROES[state.hero] ? state.hero : 'volt';
  const cfg = HEROES[heroId];
  const rig = models.createRig(heroId, true, cfg.accentColor);
  rig.root.position.set(state.x, state.y, state.z);
  rig.root.rotation.y = state.yaw;
  rig.setHpRatio(state.maxHp > 0 ? state.hp / state.maxHp : 1);

  const nameTexture = createNameplateTexture(state.name, cfg.name, cfg.accentHex, state.team);
  const nameMat = new THREE.SpriteMaterial({
    map: nameTexture,
    transparent: true,
    depthTest: false,
  });
  const nameSprite = new THREE.Sprite(nameMat);
  nameSprite.position.set(0, 2.58, 0);
  nameSprite.scale.set(1.75, 0.4, 1);
  rig.root.add(nameSprite);

  const reviveMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const reviveRing = new THREE.Mesh(reviveRingGeo, reviveMat);
  reviveRing.position.set(0, 0.08, 0);
  reviveRing.visible = false;
  rig.root.add(reviveRing);

  scene.add(rig.root);

  return {
    sessionId: state.sessionId,
    name: state.name,
    heroId,
    team: state.team,
    rig,
    nameSprite,
    nameTexture,
    reviveRing,
    pos: new THREE.Vector3(state.x, state.y, state.z),
    targetPos: new THREE.Vector3(state.x, state.y, state.z),
    vel: new THREE.Vector3(state.vx, state.vy, state.vz),
    smoothedSpeed: 0,
    yaw: state.yaw,
    targetYaw: state.yaw,
    pitch: state.pitch,
    targetPitch: state.pitch,
    grounded: state.grounded,
    hp: state.hp,
    maxHp: state.maxHp || cfg.maxHp,
    shield: state.shield,
    alive: state.alive,
    downed: state.downed,
    stealth: state.stealth,
    accentColor: cfg.accentColor,
  };
}

export function disposeRemotePlayerView(scene: THREE.Scene, view: RemotePlayerView): void {
  scene.remove(view.rig.root);
  view.nameTexture.dispose();
  (view.nameSprite.material as THREE.SpriteMaterial).dispose();
  (view.reviveRing.material as THREE.MeshBasicMaterial).dispose();
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function updateRemotePlayerView(
  view: RemotePlayerView,
  dt: number,
  camera: THREE.Camera
): void {
  const prevX = view.pos.x;
  const prevZ = view.pos.z;
  const posAlpha = Math.min(1, dt * 14);
  const distSq = view.pos.distanceToSquared(view.targetPos);
  let snapped = false;
  if (distSq > 64) {
    // Snap on respawn or Shadow Step teleport
    view.pos.copy(view.targetPos);
    snapped = true;
  } else {
    view.pos.lerp(view.targetPos, posAlpha);
  }

  view.yaw = lerpAngle(view.yaw, view.targetYaw, Math.min(1, dt * 16));
  view.pitch = THREE.MathUtils.lerp(view.pitch, view.targetPitch, Math.min(1, dt * 16));

  view.rig.root.position.copy(view.pos);
  view.rig.root.rotation.y = view.yaw;
  view.rig.setStealth(view.stealth);
  view.rig.setShieldVisible(view.shield > 0 && view.alive && !view.downed, Math.min(1, view.shield / 120));
  view.rig.setHpRatio(view.maxHp > 0 ? view.hp / view.maxHp : 0);

  if (view.rig.hpBarGroup) {
    view.rig.hpBarGroup.visible = (view.alive || view.downed) && !view.stealth;
    if (view.rig.hpBarGroup.visible) {
      view.rig.hpBarGroup.quaternion.copy(camera.quaternion);
    }
  }
  view.nameSprite.visible = (view.alive || view.downed) && !view.stealth;

  view.reviveRing.visible = view.downed;
  if (view.downed) {
    view.reviveRing.rotation.z += dt * 1.8;
    const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.1;
    view.reviveRing.scale.setScalar(pulse);
  }

  const explicitSpeed = Math.hypot(view.vel.x, view.vel.z);
  const derivedSpeed = !snapped && dt > 0.0001 ? Math.hypot(view.pos.x - prevX, view.pos.z - prevZ) / dt : 0;
  const targetSpeed = explicitSpeed > 0.05 ? explicitSpeed : derivedSpeed;
  view.smoothedSpeed = THREE.MathUtils.lerp(view.smoothedSpeed, targetSpeed, Math.min(1, dt * 12));
  view.rig.updateAnim(dt, view.smoothedSpeed, !view.grounded, !view.alive || view.downed, view.pitch);
}
