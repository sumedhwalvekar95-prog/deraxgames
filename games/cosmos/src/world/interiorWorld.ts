import * as THREE from 'three';
import type { LoadedAssets } from './assets';
import type { ShipSystemsState } from '../types';
import { createConsoleScreenTexture } from './planetTextures';
import { applySuitCustomization } from '../systems/suitCustomization';

export interface InteriorInteractable {
  id: 'helm' | 'upgrades' | 'suit' | 'airlock' | 'bridge_log' | 'cameras' | 'medbay' | 'vault' | 'reactor_puzzle';
  label: string;
  position: THREE.Vector3;
  radius: number;
}

/**
 * Location 1: THE RESEARCH VESSEL (Vanguard-IX) — Walkable 3-room interior:
 * 1) Cryogenic Chamber & Command Bridge (Cryo-Pod 01 "ARCHIVE MEMORY RESTORED: 01", panoramic viewport,
 *    Pilot Helm, Security Camera Terminal with future-echo anomalies, Voice Echo Data Pad)
 * 2) Midship Research Lab & Engineering Bay (Sparking Warp Reactor Core + Harmonic Stabilization Puzzle,
 *    Engineering/Crafting Terminal, Medbay/Galley, EVA Suit Customizer)
 * 3) Rear Airlock & Sealed Memory Vault (Pressurized Airlock Hatch, Encrypted Archive Vault)
 */
export class InteriorWorld {
  public readonly group = new THREE.Group();
  public readonly interactables: InteriorInteractable[] = [];
  public readonly bounds = { minX: -5.2, maxX: 5.2, minZ: -6.2, maxZ: 15.2 };
  public readonly spawnPos = new THREE.Vector3(0, 0, 0.8);

  private holoGlobe: THREE.Mesh;
  private holoRing: THREE.Mesh;
  private reactorCore: THREE.Mesh;
  private reactorRing1: THREE.Mesh;
  private reactorRing2: THREE.Mesh;
  private suitDisplay: THREE.Group;
  private helmBeacon: THREE.Mesh;
  private logBeacon: THREE.Mesh;
  private camBeacon: THREE.Mesh;
  private vaultDoorMat: THREE.MeshStandardMaterial;
  private airlockStatusMat: THREE.MeshStandardMaterial;
  private overheadLightMats: THREE.MeshStandardMaterial[] = [];
  private emergencyBeaconMats: THREE.MeshStandardMaterial[] = [];
  private sparkPoints: THREE.Points;
  private sparkPositions: Float32Array;
  private sparkVels: Float32Array;
  private sparkOriginA = new THREE.Vector3(-3.9, 2.2, 7.0);
  private sparkOriginB = new THREE.Vector3(-2.6, 1.3, -5.0);
  private systemsHealthy = false;

  constructor(assets: LoadedAssets) {
    this.group.name = 'ShipInterior';

    const hullMat = new THREE.MeshStandardMaterial({
      map: assets.hullTex,
      roughness: 0.42,
      metalness: 0.72,
      color: new THREE.Color(0x8899ae),
    });

    const darkDeckMat = new THREE.MeshStandardMaterial({
      map: assets.hullTex,
      roughness: 0.56,
      metalness: 0.62,
      color: new THREE.Color(0x232b36),
    });

    const trimMetal = new THREE.MeshStandardMaterial({
      color: 0x556375,
      roughness: 0.28,
      metalness: 0.88,
    });

    const cyanEmissive = new THREE.MeshStandardMaterial({
      color: 0x26d2ff,
      emissive: 0x26d2ff,
      emissiveIntensity: 1.4,
      roughness: 0.18,
    });

    const amberEmissive = new THREE.MeshStandardMaterial({
      color: 0xffaa32,
      emissive: 0xffaa32,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });

    this.airlockStatusMat = new THREE.MeshStandardMaterial({
      color: 0xffaa32,
      emissive: 0xffaa32,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });

    this.vaultDoorMat = new THREE.MeshStandardMaterial({
      color: 0xff3b4e,
      emissive: 0xff2838,
      emissiveIntensity: 1.5,
      roughness: 0.25,
    });

    const navScreenTex = createConsoleScreenTexture('VANGUARD-IX // YEAR 2499 // HELM', '#38d0ff');
    const engScreenTex = createConsoleScreenTexture('DAMAGE CONTROL // ENGINEERING', '#ffb240');
    const suitScreenTex = createConsoleScreenTexture('EVA ARMORY // SUIT CUSTOMIZER', '#38f29c');
    const camScreenTex = createConsoleScreenTexture('CCTV SECURITY // 4 FEEDS ONLINE', '#ff4a5e');

    const makeScreenMat = (tex: THREE.Texture) =>
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.92,
        roughness: 0.15,
      });

    const navScreenMat = makeScreenMat(navScreenTex);
    const engScreenMat = makeScreenMat(engScreenTex);
    const suitScreenMat = makeScreenMat(suitScreenTex);
    const camScreenMat = makeScreenMat(camScreenTex);

    // ===== CONTINUOUS 3-ROOM DECK FLOOR & CEILING (z: -7.5 to 16.5) =====
    const floor = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.4, 24.4), darkDeckMat);
    floor.position.set(0, -0.2, 4.5);
    floor.receiveShadow = true;
    this.group.add(floor);

    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.4, 24.4), darkDeckMat);
    ceiling.position.set(0, 4.4, 4.5);
    this.group.add(ceiling);

    // Side & Rear Bulkhead Walls
    const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.5, 24.4), hullMat);
    wallL.position.set(-6.0, 2.15, 4.5);
    const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.5, 24.4), hullMat);
    wallR.position.set(6.0, 2.15, 4.5);
    const wallBack = new THREE.Mesh(new THREE.BoxGeometry(12.2, 4.5, 0.4), hullMat);
    wallBack.position.set(0, 2.15, 16.5);
    this.group.add(wallL, wallR, wallBack);

    // Deck guide strips connecting Bridge -> Engineering -> Airlock
    for (const sx of [-1.25, 1.25]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 20.5), cyanEmissive);
      strip.position.set(sx, 0.014, 4.4);
      this.group.add(strip);
    }

    // Structural ribs, flickering overhead light bars & emergency red warning beacons
    for (let z = -5.5; z <= 15.0; z += 3.0) {
      const ribL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.3, 0.52), hullMat);
      ribL.position.set(-5.7, 2.15, z);
      const ribR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.3, 0.52), hullMat);
      ribR.position.set(5.7, 2.15, z);
      const arch = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.36, 0.52), trimMetal);
      arch.position.set(0, 4.08, z);

      const barMat = new THREE.MeshStandardMaterial({
        color: z > 2 && z < 10 ? 0xff8832 : 0x26d2ff,
        emissive: z > 2 && z < 10 ? 0xff6622 : 0x26d2ff,
        emissiveIntensity: 1.2,
        roughness: 0.2,
      });
      this.overheadLightMats.push(barMat);
      const lightBar = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.07, 0.22), barMat);
      lightBar.position.set(0, 3.88, z);

      // Emergency red wall warning lights
      const emMat = new THREE.MeshStandardMaterial({
        color: 0xff2233,
        emissive: 0xff1828,
        emissiveIntensity: 1.8,
        roughness: 0.2,
      });
      this.emergencyBeaconMats.push(emMat);
      const emL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.16), emMat);
      emL.position.set(-5.42, 3.2, z);
      const emR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.16), emMat);
      emR.position.set(5.42, 3.2, z);

      this.group.add(ribL, ribR, arch, lightBar, emL, emR);
    }

    // Room Divider Bulkhead Archways (Bridge <-> Engineering at z=2.8, Engineering <-> Airlock at z=11.0)
    for (const bz of [2.8, 11.0]) {
      const leftWall = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.3, 0.48), hullMat);
      leftWall.position.set(-4.0, 2.15, bz);
      const rightWall = new THREE.Mesh(new THREE.BoxGeometry(3.8, 4.3, 0.48), hullMat);
      rightWall.position.set(4.0, 2.15, bz);
      const header = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.15, 0.52), trimMetal);
      header.position.set(0, 3.72, bz);
      const doorStrip = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.08, 0.56), cyanEmissive);
      doorStrip.position.set(0, 3.15, bz);
      this.group.add(leftWall, rightWall, header, doorStrip);
    }

    // ===== ROOM 1: FORWARD COMMAND BRIDGE / COCKPIT (z: -7.5 to 2.8) =====
    const frontLower = new THREE.Mesh(new THREE.BoxGeometry(12.2, 1.15, 0.45), hullMat);
    frontLower.position.set(0, 0.57, -7.2);
    const frontUpper = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.72, 0.45), hullMat);
    frontUpper.position.set(0, 3.95, -7.2);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x72d8ff,
      transparent: true,
      opacity: 0.12,
      roughness: 0.06,
      metalness: 0.15,
      clearcoat: 1.0,
    });
    const viewportGlass = new THREE.Mesh(new THREE.PlaneGeometry(11.4, 2.65), glassMat);
    viewportGlass.position.set(0, 2.38, -7.1);
    this.group.add(frontLower, frontUpper, viewportGlass);

    for (const mx of [-3.4, 3.4]) {
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.65, 0.25), trimMetal);
      mullion.position.set(mx, 2.38, -7.1);
      this.group.add(mullion);
    }

    // Pilot Helm Console
    const helmDesk = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.02, 1.35), darkDeckMat);
    helmDesk.position.set(0, 0.51, -5.65);
    const mainScreen = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.9), navScreenMat);
    mainScreen.position.set(0, 1.24, -5.75);
    mainScreen.rotation.x = -0.35;
    this.group.add(helmDesk, mainScreen);

    for (const side of [-1, 1]) {
      const sideConsole = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 1.0), darkDeckMat);
      sideConsole.position.set(side * 2.65, 0.48, -5.2);
      sideConsole.rotation.y = -side * 0.42;
      const sideScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.62), side === -1 ? camScreenMat : navScreenMat);
      sideScreen.position.set(side * 2.58, 1.15, -5.25);
      sideScreen.rotation.y = -side * 0.42;
      sideScreen.rotation.x = -0.32;
      this.group.add(sideConsole, sideScreen);
    }
    for (let bi = -5; bi <= 5; bi++) {
      const btn = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.04, 0.08),
        bi % 3 === 0 ? amberEmissive : cyanEmissive,
      );
      btn.position.set(bi * 0.24, 1.04, -5.18);
      this.group.add(btn);
    }

    // Captain's Command Chair
    const seatBase = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 0.35, 16), trimMetal);
    seatBase.position.set(0, 0.18, -4.0);
    const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.22, 0.92), darkDeckMat);
    seatCushion.position.set(0, 0.46, -4.0);
    const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.28, 0.20), darkDeckMat);
    seatBack.position.set(0, 1.08, -3.58);
    this.helmBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.18), cyanEmissive);
    this.helmBeacon.position.set(0, 2.25, -4.5);
    this.group.add(seatBase, seatCushion, seatBack, this.helmBeacon);

    // Opened Emergency Cryosleep Pod 01 (Bridge Left Rear — where player just woke up after 200 years!)
    const cryoPod = new THREE.Group();
    const cryoBase = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.65, 2.4), trimMetal);
    cryoBase.position.set(0, 0.32, 0);
    const cryoInner = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.18, 2.0),
      new THREE.MeshStandardMaterial({ color: 0x6ce8ff, emissive: 0x28b8ff, emissiveIntensity: 1.4 }),
    );
    cryoInner.position.set(0, 0.66, 0);
    const cryoGlassLid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 2.1, 14, 1, true, 0, Math.PI),
      new THREE.MeshPhysicalMaterial({ color: 0x9ceeff, transparent: true, opacity: 0.35, roughness: 0.12 }),
    );
    cryoGlassLid.rotation.x = Math.PI / 2;
    cryoGlassLid.rotation.z = -0.75; // Hinged open
    cryoGlassLid.position.set(-0.48, 1.15, 0);
    cryoPod.add(cryoBase, cryoInner, cryoGlassLid);
    cryoPod.position.set(-4.35, 0, 0.4);
    this.group.add(cryoPod);

    // Security Camera Console (Bridge Left Front)
    const camDesk = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.9, 1.9), darkDeckMat);
    camDesk.position.set(-5.15, 0.95, -2.5);
    const camDisplay = new THREE.Mesh(new THREE.PlaneGeometry(1.55, 0.88), camScreenMat);
    camDisplay.position.set(-4.58, 1.42, -2.5);
    camDisplay.rotation.y = Math.PI / 2;
    this.camBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), this.vaultDoorMat);
    this.camBeacon.position.set(-4.4, 2.25, -2.5);
    this.group.add(camDesk, camDisplay, this.camBeacon);

    // Holographic Planetary Tactical Table & Commander Vance's Abandoned Data Log (Bridge Right)
    const holoPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.25, 0.92, 18), darkDeckMat);
    holoPedestal.position.set(3.2, 0.46, -1.6);
    const holoMat = new THREE.MeshBasicMaterial({
      color: 0x38d8ff,
      wireframe: true,
      transparent: true,
      opacity: 0.58,
    });
    this.holoGlobe = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 14), holoMat);
    this.holoGlobe.position.set(3.2, 1.62, -1.6);
    this.holoRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.025, 8, 36),
      new THREE.MeshBasicMaterial({ color: 0xffb240, transparent: true, opacity: 0.72 }),
    );
    this.holoRing.position.set(3.2, 1.62, -1.6);
    this.holoRing.rotation.x = Math.PI * 0.42;

    // Abandoned Data Pad on Tactical Table (Audio Log #1)
    const dataPad = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.48), amberEmissive);
    dataPad.position.set(2.65, 0.95, -1.15);
    dataPad.rotation.y = 0.4;
    this.logBeacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.14), amberEmissive);
    this.logBeacon.position.set(2.65, 1.45, -1.15);
    this.group.add(holoPedestal, this.holoGlobe, this.holoRing, dataPad, this.logBeacon);

    // ===== ROOM 2: MIDSHIP ENGINEERING & SUIT BAY (z: 2.8 to 11.0) =====
    const reactorBase = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.35, 0.55, 20), trimMetal);
    reactorBase.position.set(-3.9, 0.28, 7.0);
    const reactorTop = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.1, 0.55, 20), trimMetal);
    reactorTop.position.set(-3.9, 3.85, 7.0);
    this.reactorCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 3.1, 20),
      new THREE.MeshStandardMaterial({
        color: 0xff5a28,
        emissive: 0xff3b18,
        emissiveIntensity: 2.2,
        roughness: 0.1,
      }),
    );
    this.reactorCore.position.set(-3.9, 2.05, 7.0);
    this.reactorRing1 = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.09, 10, 28), trimMetal);
    this.reactorRing1.position.set(-3.9, 1.65, 7.0);
    this.reactorRing2 = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.09, 10, 28), trimMetal);
    this.reactorRing2.position.set(-3.9, 2.45, 7.0);
    this.group.add(reactorBase, reactorTop, this.reactorCore, this.reactorRing1, this.reactorRing2);

    // Engineering Repair & Upgrade Terminal (Left Wall)
    const upgTerm = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.25, 2.2), darkDeckMat);
    upgTerm.position.set(-5.25, 1.12, 4.7);
    const upgScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 0.98), engScreenMat);
    upgScreen.position.set(-4.78, 1.58, 4.7);
    upgScreen.rotation.y = Math.PI / 2;
    this.group.add(upgTerm, upgScreen);

    // Medbay & Galley Survival Dispenser (Left Rear of Engineering)
    const medUnit = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.1, 1.5), hullMat);
    medUnit.position.set(-5.25, 1.05, 9.3);
    const medCross = new THREE.Mesh(
      new THREE.BoxGeometry(0.12, 0.52, 0.52),
      new THREE.MeshStandardMaterial({ color: 0x38f29c, emissive: 0x24d884, emissiveIntensity: 1.8 }),
    );
    medCross.position.set(-4.8, 1.55, 9.3);
    this.group.add(medUnit, medCross);

    // Astronaut Suit Customization Locker & Display Stand (Right Wall)
    const suitPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.98, 0.25, 20), trimMetal);
    suitPedestal.position.set(4.1, 0.12, 6.8);
    const suitConsole = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.1, 1.9), darkDeckMat);
    suitConsole.position.set(5.28, 1.05, 6.8);
    const suitScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 0.92), suitScreenMat);
    suitScreen.position.set(4.85, 1.52, 6.8);
    suitScreen.rotation.y = -Math.PI / 2;
    this.suitDisplay = assets.astronaut.clone(true);
    applySuitCustomization(this.suitDisplay, { design: 'ares', visor: 'sapphire', ledColor: '#38f29c' });
    this.suitDisplay.position.set(4.1, 0.25, 6.8);
    this.suitDisplay.rotation.y = -Math.PI / 2;
    this.group.add(suitPedestal, suitConsole, suitScreen, this.suitDisplay);

    // ===== ROOM 3: REAR AIRLOCK & LOCKED CAPTAIN'S VAULT (z: 11.0 to 16.5) =====
    const hatchFrame = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.28, 12, 32), trimMetal);
    hatchFrame.position.set(0, 1.65, 16.25);
    const hatchDoor = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.48, 0.24, 24), darkDeckMat);
    hatchDoor.rotation.x = Math.PI / 2;
    hatchDoor.position.set(0, 1.65, 16.32);
    const airlockBeacon = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 0.2), this.airlockStatusMat);
    airlockBeacon.position.set(0, 3.35, 16.15);
    this.group.add(hatchFrame, hatchDoor, airlockBeacon);

    // Locked Hidden Area: Captain's Security Vault (Right Wall of Cargo/Airlock Bay)
    const vaultFrame = new THREE.Mesh(new THREE.BoxGeometry(0.6, 2.5, 2.1), trimMetal);
    vaultFrame.position.set(5.45, 1.25, 13.6);
    const vaultIndicator = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 1.4), this.vaultDoorMat);
    vaultIndicator.position.set(5.12, 2.3, 13.6);
    this.group.add(vaultFrame, vaultIndicator);

    // Cargo crates on Left side
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.05, 1.55), hullMat);
    crate1.position.set(-4.5, 0.52, 13.6);
    const crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.78, 1.05), darkDeckMat);
    crate2.position.set(-4.4, 1.44, 13.8);
    this.group.add(crate1, crate2);

    // ===== ELECTRICAL DAMAGE SPARKS (Active when ship systems are damaged) =====
    const sCount = 36;
    this.sparkPositions = new Float32Array(sCount * 3);
    this.sparkVels = new Float32Array(sCount * 3);
    for (let i = 0; i < sCount; i++) {
      const orig = i % 2 === 0 ? this.sparkOriginA : this.sparkOriginB;
      this.sparkPositions[i * 3] = orig.x;
      this.sparkPositions[i * 3 + 1] = orig.y;
      this.sparkPositions[i * 3 + 2] = orig.z;
      this.sparkVels[i * 3] = (Math.random() - 0.5) * 2.2;
      this.sparkVels[i * 3 + 1] = Math.random() * 2.4;
      this.sparkVels[i * 3 + 2] = (Math.random() - 0.5) * 2.2;
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPositions, 3));
    this.sparkPoints = new THREE.Points(
      sGeo,
      new THREE.PointsMaterial({
        color: 0xffb848,
        size: 0.14,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.group.add(this.sparkPoints);

    // Register all interactables across the 3 rooms
    this.interactables.push(
      { id: 'helm', label: '[E] TAKE HELM & LAUNCH INTO SPACE', position: new THREE.Vector3(0, 1.0, -4.1), radius: 3.1 },
      { id: 'bridge_log', label: '[E] PLAY VOICE ECHO // MEMORY 01', position: new THREE.Vector3(2.8, 1.1, -1.4), radius: 2.7 },
      { id: 'cameras', label: '[E] ACCESS SECURITY CAMERAS (CCTV)', position: new THREE.Vector3(-4.2, 1.1, -2.5), radius: 2.8 },
      { id: 'upgrades', label: '[E] ENGINEERING, REPAIRS & CRAFTING', position: new THREE.Vector3(-4.2, 1.2, 4.7), radius: 2.7 },
      { id: 'reactor_puzzle', label: '[E] STABILIZE WARP REACTOR (PUZZLE)', position: new THREE.Vector3(-2.6, 1.2, 7.0), radius: 2.6 },
      { id: 'medbay', label: '[E] MEDBAY & RATION DISPENSER', position: new THREE.Vector3(-4.2, 1.2, 9.3), radius: 2.6 },
      { id: 'suit', label: '[E] CUSTOMIZE ASTRONAUT SUIT', position: new THREE.Vector3(3.8, 1.2, 6.8), radius: 2.9 },
      { id: 'vault', label: '[E] SEALED MEMORY VAULT (ENCRYPTED)', position: new THREE.Vector3(4.3, 1.2, 13.6), radius: 2.7 },
      { id: 'airlock', label: '[E] AIRLOCK (LAND TO EXIT)', position: new THREE.Vector3(0, 1.2, 14.8), radius: 3.0 },
    );
  }

  setLandedStatus(landed: boolean): void {
    const col = landed ? 0x38f29c : 0xffaa32;
    this.airlockStatusMat.color.setHex(col);
    this.airlockStatusMat.emissive.setHex(col);
  }

  syncSystemsState(systems: ShipSystemsState, flickerFactor: number, outageActive: boolean, elapsed: number): void {
    const repairedCount =
      (systems.power ? 1 : 0) +
      (systems.lifeSupport ? 1 : 0) +
      (systems.comms ? 1 : 0) +
      (systems.engines ? 1 : 0);
    this.systemsHealthy = repairedCount >= 3;

    // Vault door light
    const vaultCol = systems.vaultUnlocked ? 0x38f29c : 0xff2838;
    this.vaultDoorMat.color.setHex(vaultCol);
    this.vaultDoorMat.emissive.setHex(vaultCol);

    // Reactor color shifts from unstable orange-red to crisp cyan once Power is repaired
    const rMat = this.reactorCore.material as THREE.MeshStandardMaterial;
    if (systems.power) {
      rMat.color.setHex(0x38e0ff);
      rMat.emissive.setHex(0x28c8ff);
    } else {
      rMat.color.setHex(0xff5a28);
      rMat.emissive.setHex(0xff3214);
    }

    // Overhead light intensity responds to power status & horror flickers
    const baseEmissive = outageActive ? 0.08 : (systems.power ? 1.45 : 0.65) * flickerFactor;
    for (const m of this.overheadLightMats) {
      m.emissiveIntensity = baseEmissive;
    }

    // Emergency red warning lights pulse strongly when ship is damaged or in power outage
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * (outageActive ? 9.0 : 4.2));
    const emIntensity = outageActive ? 2.6 * pulse : this.systemsHealthy ? 0.15 : 1.75 * pulse;
    for (const em of this.emergencyBeaconMats) {
      em.emissiveIntensity = emIntensity;
    }

    this.sparkPoints.visible = !systems.power || !systems.engines;
  }

  update(dt: number, elapsed: number): void {
    this.holoGlobe.rotation.y += dt * 0.65;
    this.holoGlobe.position.y = 1.62 + Math.sin(elapsed * 2.2) * 0.08;
    this.holoRing.rotation.z -= dt * 0.5;
    this.helmBeacon.rotation.y += dt * 1.5;
    this.helmBeacon.position.y = 2.25 + Math.sin(elapsed * 3.0) * 0.10;
    this.logBeacon.rotation.y -= dt * 1.8;
    this.logBeacon.position.y = 1.45 + Math.sin(elapsed * 3.4) * 0.07;
    this.camBeacon.rotation.y += dt * 1.6;

    // Animate Engineering Warp Core
    this.reactorRing1.rotation.x = Math.sin(elapsed * 1.2) * 0.45;
    this.reactorRing1.rotation.y += dt * 1.1;
    this.reactorRing2.rotation.x = Math.cos(elapsed * 1.1) * 0.45;
    this.reactorRing2.rotation.y -= dt * 1.3;
    const pulse = 1.9 + Math.sin(elapsed * 4.5) * 0.55;
    (this.reactorCore.material as THREE.MeshStandardMaterial).emissiveIntensity = pulse;

    // Animate electrical sparks
    if (this.sparkPoints.visible) {
      for (let i = 0; i < this.sparkVels.length / 3; i++) {
        this.sparkVels[i * 3 + 1] -= 6.5 * dt;
        this.sparkPositions[i * 3] += this.sparkVels[i * 3] * dt;
        this.sparkPositions[i * 3 + 1] += this.sparkVels[i * 3 + 1] * dt;
        this.sparkPositions[i * 3 + 2] += this.sparkVels[i * 3 + 2] * dt;
        if (this.sparkPositions[i * 3 + 1] < 0.08) {
          const orig = i % 2 === 0 ? this.sparkOriginA : this.sparkOriginB;
          this.sparkPositions[i * 3] = orig.x + (Math.random() - 0.5) * 0.35;
          this.sparkPositions[i * 3 + 1] = orig.y + (Math.random() - 0.5) * 0.35;
          this.sparkPositions[i * 3 + 2] = orig.z + (Math.random() - 0.5) * 0.35;
          this.sparkVels[i * 3] = (Math.random() - 0.5) * 2.4;
          this.sparkVels[i * 3 + 1] = 0.8 + Math.random() * 2.0;
          this.sparkVels[i * 3 + 2] = (Math.random() - 0.5) * 2.4;
        }
      }
      this.sparkPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
}
