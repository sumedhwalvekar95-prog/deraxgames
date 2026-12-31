import * as THREE from 'three';
import type { GameMode, PlanetId } from '../types';

export interface HorrorEventCallbacks {
  onRadioTransmission: (index: number) => void;
  onPowerOutage: (active: boolean) => void;
  onMetallicSound: () => void;
  onEntityManifest: (locationLabel: string) => void;
  onSuddenSilence: (durationSec: number) => void;
}

/**
 * Psychological Space Horror & Mysterious Entity controller:
 * - Gradual atmospheric suspense: flickering lights, brief power brownouts, sudden silence, distant metallic clangs.
 * - Unknown 3D presence ("The Entity"): tall obsidian silhouette with subtle shifting aura & faint eyes
 *   that appears outside the bridge window, in distant corridors, or in planetary mist, vanishing when approached.
 */
export class HorrorSystem {
  public readonly entityMesh: THREE.Group;
  public entityVisible = false;
  public entityLocation: 'viewport' | 'corridor' | 'planet' | 'none' = 'none';
  public powerOutageTimer = 0;
  public lightFlickerFactor = 1.0;
  public horrorGlitchIntensity = 0;
  public camAnomalyActive = false;

  private entityAuraMat: THREE.MeshBasicMaterial;
  private entityEyeMat: THREE.MeshBasicMaterial;
  private entityTimer = 0;
  private nextTransmissionTimer = 18;
  private nextHorrorBeatTimer = 24;
  private transmissionIdx = 0;
  private camAnomalyTimer = 0;

  constructor() {
    this.entityMesh = new THREE.Group();
    this.entityMesh.name = 'MysteriousEntity';

    // Uncanny tall shadowy humanoid silhouette (never cartoonish — sleek dark obsidian & faint eerie rim)
    const voidMat = new THREE.MeshStandardMaterial({
      color: 0x050508,
      roughness: 0.92,
      metalness: 0.15,
      transparent: true,
      opacity: 0.92,
    });
    this.entityAuraMat = new THREE.MeshBasicMaterial({
      color: 0x5c28a8,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.BackSide,
    });
    this.entityEyeMat = new THREE.MeshBasicMaterial({
      color: 0xc8a4ff,
      transparent: true,
      opacity: 0.85,
    });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.36, 1.55, 14), voidMat);
    torso.position.y = 1.35;
    const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 10), voidMat);
    shoulders.scale.set(1.25, 0.65, 0.72);
    shoulders.position.y = 2.02;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), voidMat);
    head.scale.set(0.85, 1.18, 0.92);
    head.position.y = 2.48;

    // Subtle faint pale pinprick eyes
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), this.entityEyeMat);
    eyeL.position.set(-0.065, 2.5, 0.17);
    const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), this.entityEyeMat);
    eyeR.position.set(0.065, 2.5, 0.17);

    // Tall elongated shadowy limbs / shroud
    const lowerShroud = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 14), voidMat);
    lowerShroud.position.y = 0.55;
    const aura = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 2.8, 14), this.entityAuraMat);
    aura.position.y = 1.4;

    this.entityMesh.add(torso, shoulders, head, eyeL, eyeR, lowerShroud, aura);
    this.entityMesh.visible = false;
  }

  reset(): void {
    this.entityVisible = false;
    this.entityLocation = 'none';
    this.entityMesh.visible = false;
    this.powerOutageTimer = 0;
    this.lightFlickerFactor = 1.0;
    this.horrorGlitchIntensity = 0;
    this.nextTransmissionTimer = 16;
    this.nextHorrorBeatTimer = 22;
    this.transmissionIdx = 0;
  }

  update(
    dt: number,
    elapsed: number,
    mode: GameMode,
    activePlanet: PlanetId,
    playerPos: THREE.Vector3,
    powerRepaired: boolean,
    callbacks: HorrorEventCallbacks,
  ): void {
    const playing = mode === 'ship_interior' || mode === 'space_flight' || mode === 'planet_surface';
    if (!playing) {
      this.entityMesh.visible = false;
      this.horrorGlitchIntensity = 0;
      return;
    }

    // 1. Periodic camera anomaly (so CCTV feeds occasionally show eerie silhouettes/glitches)
    this.camAnomalyTimer -= dt;
    if (this.camAnomalyTimer <= 0) {
      this.camAnomalyActive = !this.camAnomalyActive;
      this.camAnomalyTimer = this.camAnomalyActive ? 4.5 + Math.random() * 4 : 9 + Math.random() * 10;
    }

    // 2. Flickering interior lights (stronger when power core is damaged)
    if (this.powerOutageTimer > 0) {
      this.powerOutageTimer -= dt;
      this.lightFlickerFactor = 0.08 + Math.random() * 0.14;
      if (this.powerOutageTimer <= 0) {
        callbacks.onPowerOutage(false);
      }
    } else if (mode === 'ship_interior') {
      const baseJitter = powerRepaired ? 0.04 : 0.28;
      const dip = Math.sin(elapsed * 17.3) * Math.sin(elapsed * 7.1) > 0.86 ? (powerRepaired ? 0.72 : 0.35) : 1.0;
      this.lightFlickerFactor = Math.max(0.25, dip - Math.random() * baseJitter * 0.4);
    } else {
      this.lightFlickerFactor = 1.0;
    }

    // 3. Periodic mysterious radio transmissions
    this.nextTransmissionTimer -= dt;
    if (this.nextTransmissionTimer <= 0) {
      this.nextTransmissionTimer = 38 + Math.random() * 24;
      callbacks.onRadioTransmission(this.transmissionIdx);
      this.transmissionIdx = (this.transmissionIdx + 1) % 4;
    }

    // 4. Atmospheric psychological horror beats (gradual, never spammy)
    this.nextHorrorBeatTimer -= dt;
    if (this.nextHorrorBeatTimer <= 0) {
      this.nextHorrorBeatTimer = 26 + Math.random() * 22;
      const roll = Math.random();

      if (mode === 'ship_interior') {
        if (roll < 0.36 && !this.entityVisible) {
          // Manifest Entity outside bridge viewport OR down rear corridor
          const outsideViewport = playerPos.z < 3.0;
          this.entityVisible = true;
          this.entityTimer = 6.5;
          if (outsideViewport) {
            this.entityLocation = 'viewport';
            this.entityMesh.position.set(2.2, 0.8, -9.8);
            this.entityMesh.rotation.y = 0;
            callbacks.onEntityManifest('BRIDGE VIEWPORT');
          } else {
            this.entityLocation = 'corridor';
            this.entityMesh.position.set(0, 0, 14.2);
            this.entityMesh.rotation.y = Math.PI;
            callbacks.onEntityManifest('REAR AIRLOCK CORRIDOR');
          }
          this.entityMesh.visible = true;
          callbacks.onSuddenSilence(4.5);
        } else if (roll < 0.68 && !powerRepaired) {
          // Unexpected brief power failure + sudden silence
          this.powerOutageTimer = 3.0;
          callbacks.onPowerOutage(true);
          callbacks.onSuddenSilence(3.5);
        } else {
          callbacks.onMetallicSound();
        }
      } else if (mode === 'planet_surface') {
        const eeriePlanet = activePlanet === 'archive' || activePlanet === 'memory' || activePlanet === 'station' || activePlanet === 'earth';
        if (eeriePlanet && roll < 0.55 && !this.entityVisible) {
          // Distant silhouette watching from the fog
          const angle = Math.random() * Math.PI * 2;
          const dist = 28 + Math.random() * 14;
          this.entityVisible = true;
          this.entityLocation = 'planet';
          this.entityTimer = 8.0;
          this.entityMesh.position.set(
            playerPos.x + Math.cos(angle) * dist,
            playerPos.y,
            playerPos.z + Math.sin(angle) * dist,
          );
          this.entityMesh.lookAt(playerPos.x, playerPos.y + 1.5, playerPos.z);
          this.entityMesh.visible = true;
          callbacks.onEntityManifest(activePlanet.toUpperCase());
          callbacks.onSuddenSilence(5.0);
        } else {
          callbacks.onMetallicSound();
        }
      } else {
        // Spaceflight: eerie hull groan
        callbacks.onMetallicSound();
      }
    }

    // 5. Update active Entity apparition
    if (this.entityVisible) {
      this.entityTimer -= dt;
      this.entityMesh.visible = mode === 'ship_interior' || mode === 'planet_surface';
      this.entityMesh.position.y += Math.sin(elapsed * 2.5) * dt * 0.12;
      this.entityAuraMat.opacity = 0.14 + Math.sin(elapsed * 5.0) * 0.08;
      this.entityEyeMat.opacity = 0.55 + Math.sin(elapsed * 8.0) * 0.35;

      const distToPlayer = this.entityMesh.position.distanceTo(playerPos);
      // Proximity glitch effect
      this.horrorGlitchIntensity = THREE.MathUtils.clamp(1.0 - distToPlayer / 28, 0.15, 0.75);

      // Vanish mysteriously if player gets too close or timer expires
      if (this.entityTimer <= 0 || (this.entityLocation !== 'viewport' && distToPlayer < 8.5)) {
        this.entityVisible = false;
        this.entityLocation = 'none';
        this.entityMesh.visible = false;
        this.horrorGlitchIntensity = 0;
      }
    } else {
      this.horrorGlitchIntensity = Math.max(0, this.horrorGlitchIntensity - dt * 1.5);
    }
  }
}
