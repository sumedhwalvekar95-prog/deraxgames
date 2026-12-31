import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import type { LoadedAssets } from './assets';
import type { PlanetDefinition } from './planetsData';
import { PLANET_DEFS } from './planetsData';
import { createSoftGlowTexture } from './planetTextures';

export interface CrystalNode {
  mesh: THREE.Group;
  position: THREE.Vector3;
  collected: boolean;
}

interface FloatingAnomaly {
  group: THREE.Group;
  center: THREE.Vector3;
  radius: number;
  speed: number;
  angle: number;
  baseY: number;
}

/**
 * Dynamic Explorable 3D World Surface supporting all 4 external Narrative Locations + bonus worlds:
 * - Location 2: EARTH — THE SILENT WORLD (overgrown forests, ocean, empty skyscrapers, damaged research relay)
 * - Location 3: THE FORGOTTEN STATION (orbital deck above nebula clouds, locked research lab, puzzles)
 * - Location 4: THE MEMORY WORLD (impossible horizon of fused civilizations, floating arches, holographic echoes)
 * - Location 5: THE ARCHIVE (ancient sanctuary beyond space, concentric golden rings, Archive Core Final Choice Altar)
 * - Plus bonus worlds: Kepler-9b, Mars (Ares IV), Cryos-7, Pyros-V.
 */
export class PlanetWorld {
  public readonly group = new THREE.Group();
  public readonly crystals: CrystalNode[] = [];
  public readonly shipPos = new THREE.Vector3(0, 0, -10);
  public readonly spawnPos = new THREE.Vector3(0, 0, 3.2);
  public readonly storyTerminalPos = new THREE.Vector3(16, 0, 12);
  public readonly puzzleNodePos = new THREE.Vector3(-15, 0, 18);
  public readonly worldRadius = 96;
  public activePlanet: PlanetDefinition = PLANET_DEFS[0];

  private noise2D: (x: number, y: number) => number;
  private skyMat: THREE.ShaderMaterial;
  private skyRing: THREE.Mesh;
  private terrainGeo: THREE.PlaneGeometry;
  private terrainMat: THREE.MeshStandardMaterial;
  private terrainMesh: THREE.Mesh;
  private landedShip: THREE.Group;
  private padRing: THREE.Mesh;
  private featureGroup = new THREE.Group();
  private terminalGroup = new THREE.Group();
  private terminalBeacon!: THREE.Mesh;
  private puzzleGroup = new THREE.Group();
  private puzzleBeacon!: THREE.Mesh;
  private archiveRings: THREE.Mesh[] = [];
  private weatherPoints: THREE.Points;
  private weatherPos: Float32Array;
  private weatherMat: THREE.PointsMaterial;
  private anomalies: FloatingAnomaly[] = [];
  private liquidPlane: THREE.Mesh;
  private liquidMat: THREE.MeshStandardMaterial;
  private assets: LoadedAssets;

  constructor(assets: LoadedAssets) {
    this.assets = assets;
    this.group.name = 'PlanetSurface';

    let seed = 4219;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    this.noise2D = createNoise2D(rand);

    // 1. Atmospheric Gradient Sky Dome
    const skyGeo = new THREE.SphereGeometry(280, 32, 20);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#142e52') },
        uHorizon: { value: new THREE.Color('#6b98b8') },
        uGround: { value: new THREE.Color('#24362c') },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, -1.0, 1.0);
          vec3 col = h >= 0.0
            ? mix(uHorizon, uZenith, pow(max(h, 0.0001), 0.55))
            : mix(uHorizon, uGround, pow(max(-h, 0.0001), 0.45));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.group.add(new THREE.Mesh(skyGeo, this.skyMat));

    this.skyRing = new THREE.Mesh(
      new THREE.TorusGeometry(210, 7.5, 8, 64),
      new THREE.MeshBasicMaterial({ color: 0x7fd8f0, transparent: true, opacity: 0.34, depthWrite: false }),
    );
    this.skyRing.position.set(0, -45, -60);
    this.skyRing.rotation.set(0.45, 0.25, 0.38);
    this.group.add(this.skyRing);

    // 2. Dynamic Procedural Terrain Mesh
    this.terrainGeo = new THREE.PlaneGeometry(220, 220, 96, 96);
    this.terrainGeo.rotateX(-Math.PI / 2);
    this.terrainMat = new THREE.MeshStandardMaterial({
      map: assets.terrainTex,
      roughness: 0.82,
      metalness: 0.08,
      color: new THREE.Color(0xc8dce8),
    });
    this.terrainMesh = new THREE.Mesh(this.terrainGeo, this.terrainMat);
    this.terrainMesh.receiveShadow = true;
    this.group.add(this.terrainMesh);

    // 3. Liquid / Ocean / Lava / Frozen Sea / Nebula Cloud Plane
    this.liquidMat = new THREE.MeshStandardMaterial({
      color: 0x1668a8,
      roughness: 0.14,
      metalness: 0.35,
      transparent: true,
      opacity: 0.88,
    });
    this.liquidPlane = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), this.liquidMat);
    this.liquidPlane.rotation.x = -Math.PI / 2;
    this.liquidPlane.position.y = -2.2;
    this.liquidPlane.visible = false;
    this.group.add(this.liquidPlane);

    // 4. Parked Vanguard-IX Spacecraft & Landing Pad Beacon
    this.landedShip = assets.explorerShip.clone(true);
    this.landedShip.rotation.y = Math.PI;
    this.group.add(this.landedShip);

    this.padRing = new THREE.Mesh(
      new THREE.RingGeometry(8.5, 9.2, 36),
      new THREE.MeshBasicMaterial({ color: 0x38d0ff, side: THREE.DoubleSide, transparent: true, opacity: 0.6 }),
    );
    this.padRing.rotation.x = -Math.PI / 2;
    this.group.add(this.padRing);

    // 5. Unique Location Landmarks Container
    this.group.add(this.featureGroup);

    // 5b. Interactive Story Terminal / Memory Recording Beacon
    const termBase = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 1.95, 0.85),
      new THREE.MeshStandardMaterial({ map: assets.hullTex, color: 0x3b4858, roughness: 0.42, metalness: 0.72 }),
    );
    termBase.position.y = 0.97;
    const termScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.88, 0.54),
      new THREE.MeshStandardMaterial({ color: 0xffb240, emissive: 0xff8c18, emissiveIntensity: 1.8 }),
    );
    termScreen.position.set(0, 1.38, 0.44);
    const termPole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x627080, metalness: 0.8 }),
    );
    termPole.position.set(0.35, 2.2, -0.2);
    this.terminalBeacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.32),
      new THREE.MeshBasicMaterial({ color: 0xffb840 }),
    );
    this.terminalBeacon.position.set(0.35, 3.55, -0.2);
    this.terminalGroup.add(termBase, termScreen, termPole, this.terminalBeacon);
    this.group.add(this.terminalGroup);

    // 5c. Interactive Environmental Puzzle / Archive Core Altar Console
    const puzPedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 1.55, 1.35, 8),
      new THREE.MeshStandardMaterial({ map: assets.hullTex, color: 0x2a3448, roughness: 0.35, metalness: 0.82 }),
    );
    puzPedestal.position.y = 0.68;
    const puzRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.05, 0.09, 10, 32),
      new THREE.MeshStandardMaterial({ color: 0x38d8ff, emissive: 0x28b8ff, emissiveIntensity: 1.9 }),
    );
    puzRing.rotation.x = Math.PI / 2;
    puzRing.position.y = 1.42;
    this.puzzleBeacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55),
      new THREE.MeshStandardMaterial({
        color: 0xffd468,
        emissive: 0xffb838,
        emissiveIntensity: 2.0,
        roughness: 0.15,
        metalness: 0.6,
      }),
    );
    this.puzzleBeacon.position.y = 2.45;
    this.puzzleGroup.add(puzPedestal, puzRing, this.puzzleBeacon);
    this.group.add(this.puzzleGroup);

    // 6. Atmospheric Weather / Light Mote Particles
    const wCount = 420;
    this.weatherPos = new Float32Array(wCount * 3);
    for (let i = 0; i < wCount; i++) {
      this.weatherPos[i * 3] = (Math.random() - 0.5) * 140;
      this.weatherPos[i * 3 + 1] = Math.random() * 34;
      this.weatherPos[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.BufferAttribute(this.weatherPos, 3));
    this.weatherMat = new THREE.PointsMaterial({
      size: 1.2,
      map: createSoftGlowTexture(32),
      color: 0xffffff,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.weatherPoints = new THREE.Points(wGeo, this.weatherMat);
    this.weatherPoints.frustumCulled = false;
    this.group.add(this.weatherPoints);

    // 7. 10 Collectible Memory Shards / Exotic Crystals
    const crystalCoords: Array<[number, number]> = [
      [14, 16], [-18, 22], [26, -8], [-28, -14],
      [8, 36], [-14, 42], [38, 24], [-40, 28],
      [44, -22], [-36, -34],
    ];
    for (const [cx, cz] of crystalCoords) {
      const cModel = assets.mineralCrystal.clone(true);
      cModel.scale.setScalar(1.35);
      cModel.rotation.y = rand() * Math.PI * 2;
      this.group.add(cModel);
      this.crystals.push({
        mesh: cModel,
        position: new THREE.Vector3(cx, 0, cz),
        collected: false,
      });
    }

    this.configureForPlanet(PLANET_DEFS[0]);
  }

  configureForPlanet(def: PlanetDefinition): void {
    this.activePlanet = def;

    this.skyMat.uniforms.uZenith.value.set(def.skyZenith);
    this.skyMat.uniforms.uHorizon.value.set(def.skyHorizon);
    this.skyMat.uniforms.uGround.value.set(def.skyGround);
    this.skyRing.visible = def.hasRings;
    if (def.hasRings && def.ringColors) {
      (this.skyRing.material as THREE.MeshBasicMaterial).color.set(def.ringColors[0]);
    }

    this.terrainMat.color.set(def.terrainTint);
    this.terrainMat.roughness = def.terrainRoughness;
    this.terrainMat.metalness = def.terrainMetalness;
    this.terrainMesh.visible = def.featureType !== 'station';

    const posAttr = this.terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      posAttr.setY(i, this.getTerrainHeight(x, z));
    }
    posAttr.needsUpdate = true;
    this.terrainGeo.computeVertexNormals();

    this.shipPos.y = this.getTerrainHeight(this.shipPos.x, this.shipPos.z);
    this.landedShip.position.copy(this.shipPos);
    this.padRing.position.set(this.shipPos.x, this.shipPos.y + 0.08, this.shipPos.z);
    this.spawnPos.y = this.getTerrainHeight(this.spawnPos.x, this.spawnPos.z);

    this.storyTerminalPos.set(15, this.getTerrainHeight(15, 11), 11);
    this.terminalGroup.position.copy(this.storyTerminalPos);
    this.terminalGroup.lookAt(this.spawnPos.x, this.storyTerminalPos.y, this.spawnPos.z);

    // Position the Puzzle Console / Archive Core Altar prominently
    const showPuzzle = def.isStoryLocation === true;
    this.puzzleGroup.visible = showPuzzle;
    if (def.featureType === 'archive') {
      this.puzzleNodePos.set(0, this.getTerrainHeight(0, 28), 28);
    } else {
      this.puzzleNodePos.set(-14, this.getTerrainHeight(-14, 16), 16);
    }
    this.puzzleGroup.position.copy(this.puzzleNodePos);

    for (const c of this.crystals) {
      const cy = this.getTerrainHeight(c.position.x, c.position.z);
      c.position.y = cy + 0.8;
      c.mesh.position.set(c.position.x, cy, c.position.z);
      c.collected = false;
      c.mesh.visible = def.featureType !== 'archive';
    }

    // Configure liquid / ocean / magma / ice sea / nebula cloud plane
    this.liquidPlane.visible = false;
    this.liquidMat.emissive.setHex(0x000000);
    this.liquidMat.emissiveIntensity = 0;
    if (def.featureType === 'earth') {
      this.liquidPlane.visible = true;
      this.liquidPlane.position.y = -2.1;
      this.liquidMat.color.set('#146ab8');
      this.liquidMat.roughness = 0.12;
      this.liquidMat.opacity = 0.86;
    } else if (def.featureType === 'station') {
      this.liquidPlane.visible = true;
      this.liquidPlane.position.y = -8.5;
      this.liquidMat.color.set('#d89448');
      this.liquidMat.emissive.set('#6a3a18');
      this.liquidMat.emissiveIntensity = 0.55;
      this.liquidMat.roughness = 0.85;
      this.liquidMat.opacity = 0.94;
    } else if (def.featureType === 'memory') {
      this.liquidPlane.visible = true;
      this.liquidPlane.position.y = -2.5;
      this.liquidMat.color.set('#3d2274');
      this.liquidMat.emissive.set('#6a34b8');
      this.liquidMat.emissiveIntensity = 0.72;
      this.liquidMat.roughness = 0.14;
      this.liquidMat.opacity = 0.84;
    } else if (def.featureType === 'ice') {
      this.liquidPlane.visible = true;
      this.liquidPlane.position.y = -2.4;
      this.liquidMat.color.set('#68c8ee');
      this.liquidMat.roughness = 0.08;
      this.liquidMat.opacity = 0.92;
    } else if (def.featureType === 'lava') {
      this.liquidPlane.visible = true;
      this.liquidPlane.position.y = -1.6;
      this.liquidMat.color.set('#ff5510');
      this.liquidMat.emissive.set('#ff4a08');
      this.liquidMat.emissiveIntensity = 2.2;
      this.liquidMat.roughness = 0.25;
      this.liquidMat.opacity = 0.96;
    }

    const weatherColors: Record<PlanetDefinition['featureType'], { col: string; size: number; op: number }> = {
      earth: { col: '#fff4d8', size: 0.75, op: 0.30 },
      station: { col: '#82d8ff', size: 1.15, op: 0.45 },
      memory: { col: '#ffd478', size: 1.35, op: 0.74 },
      archive: { col: '#ffd468', size: 1.45, op: 0.78 },
      mars: { col: '#e88854', size: 1.5, op: 0.55 },
      ice: { col: '#e4f8ff', size: 1.1, op: 0.78 },
      lava: { col: '#ff7828', size: 1.35, op: 0.85 },
      ringed: { col: '#70e0ff', size: 0.95, op: 0.42 },
    };
    const wc = weatherColors[def.featureType];
    this.weatherMat.color.set(wc.col);
    this.weatherMat.size = wc.size;
    this.weatherMat.opacity = wc.op;

    this.rebuildFeatures(def);
  }

  private rebuildFeatures(def: PlanetDefinition): void {
    while (this.featureGroup.children.length > 0) {
      this.featureGroup.remove(this.featureGroup.children[0]);
    }
    this.anomalies = [];
    this.archiveRings = [];

    const addProp = (mesh: THREE.Object3D, x: number, z: number, yOffset = 0) => {
      const y = this.getTerrainHeight(x, z) + yOffset;
      mesh.position.set(x, y, z);
      this.featureGroup.add(mesh);
    };

    const redBeaconMat = new THREE.MeshBasicMaterial({ color: 0xff364c });
    const goldEmissive = new THREE.MeshStandardMaterial({
      color: 0xffd468,
      emissive: 0xffb838,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    });
    const cyanEmissive = new THREE.MeshStandardMaterial({
      color: 0x38d8ff,
      emissive: 0x26c4ff,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    const ruinMat = new THREE.MeshStandardMaterial({
      map: this.assets.hullTex,
      color: 0x5c6876,
      roughness: 0.68,
      metalness: 0.54,
    });

    if (def.featureType === 'earth') {
      // LOCATION 2: EARTH — THE SILENT WORLD
      // Overgrown pine forests + silent abandoned skyscraper avenue + damaged research facility dish
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4c3522, roughness: 0.9 });
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x246438, roughness: 0.84 });
      const treeCoords = [
        [-22, 14], [-30, 26], [24, 22], [35, 10], [-18, -26], [28, -24],
        [-42, -6], [46, -10], [12, 48], [-26, 44], [34, 38], [-48, 22], [4, 28], [-10, 32],
      ];
      for (const [tx, tz] of treeCoords) {
        if (this.getTerrainHeight(tx, tz) < -1.5) continue;
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.46, 3.4, 8), trunkMat);
        trunk.position.y = 1.7;
        const crown1 = new THREE.Mesh(new THREE.ConeGeometry(2.3, 4.6, 8), leafMat);
        crown1.position.y = 4.6;
        const crown2 = new THREE.Mesh(new THREE.ConeGeometry(1.7, 3.6, 8), leafMat);
        crown2.position.y = 6.7;
        tree.add(trunk, crown1, crown2);
        addProp(tree, tx, tz);
      }
      // Silent Skyscrapers lining an empty avenue
      const glassMat = new THREE.MeshStandardMaterial({ color: 0x3b5870, roughness: 0.18, metalness: 0.78 });
      for (const [rx, rz, h, tilt] of [
        [-26, 34, 26, 0.04],
        [28, 32, 32, -0.03],
        [-36, -24, 19, 0.08],
        [22, -32, 24, -0.05],
        [-14, 52, 29, 0.02],
        [18, 56, 22, -0.04],
      ]) {
        const tower = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(5.6, h, 5.6), ruinMat);
        body.position.y = h * 0.5;
        const glassBand = new THREE.Mesh(new THREE.BoxGeometry(5.75, h * 0.7, 4.2), glassMat);
        glassBand.position.y = h * 0.52;
        const bcn = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), redBeaconMat);
        bcn.position.y = h + 0.55;
        tower.add(body, glassBand, bcn);
        tower.rotation.z = tilt;
        addProp(tower, rx, rz, -0.8);
      }
      // Damaged Research Facility & Tilted Satellite Dish near the Earth Relay Puzzle
      const dishGroup = new THREE.Group();
      const dishBase = new THREE.Mesh(new THREE.BoxGeometry(6.2, 3.2, 4.8), ruinMat);
      dishBase.position.y = 1.6;
      const dishBowl = new THREE.Mesh(
        new THREE.SphereGeometry(2.8, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.45),
        new THREE.MeshStandardMaterial({ color: 0xd0dae4, roughness: 0.35, metalness: 0.65, side: THREE.DoubleSide }),
      );
      dishBowl.position.set(0, 4.6, 0);
      dishBowl.rotation.x = 0.65;
      dishGroup.add(dishBase, dishBowl);
      addProp(dishGroup, -20, 22, -0.3);
    } else if (def.featureType === 'station') {
      // LOCATION 3: THE FORGOTTEN STATION (Aether-IX Orbital Research Deck)
      const deckMat = new THREE.MeshStandardMaterial({
        map: this.assets.hullTex,
        color: 0x9aa9bc,
        roughness: 0.36,
        metalness: 0.78,
      });
      const deck = new THREE.Mesh(new THREE.CylinderGeometry(42, 36, 2.2, 28), deckMat);
      deck.position.set(0, -1.1, 0);
      deck.receiveShadow = true;
      this.featureGroup.add(deck);

      // Perimeter safety pylons & glowing cyan orbital strips
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(1.1, 5.8, 1.1), deckMat);
        pylon.position.set(Math.cos(a) * 38, 2.4, Math.sin(a) * 38);
        const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), i % 2 === 0 ? redBeaconMat : cyanEmissive);
        strobe.position.set(Math.cos(a) * 38, 5.5, Math.sin(a) * 38);
        this.featureGroup.add(pylon, strobe);
      }

      // Locked Research Laboratory Modules & Observation Dome
      const labHull = new THREE.Mesh(new THREE.BoxGeometry(12, 5.2, 8.5), deckMat);
      labHull.position.set(-16, 2.6, 22);
      const labStrip = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.25, 8.7), cyanEmissive);
      labStrip.position.set(-16, 4.4, 22);
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(6.2, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
        new THREE.MeshPhysicalMaterial({ color: 0x56b8ff, transparent: true, opacity: 0.28, roughness: 0.08, clearcoat: 1.0 }),
      );
      dome.position.set(18, 0, 22);
      const domeBase = new THREE.Mesh(new THREE.CylinderGeometry(6.4, 6.8, 0.8, 24), deckMat);
      domeBase.position.set(18, 0.4, 22);
      this.featureGroup.add(labHull, labStrip, dome, domeBase);
      this.spawnFloatingAnomalies(3, 0x38d8ff, 0xffb240);
    } else if (def.featureType === 'memory') {
      // LOCATION 4: THE MEMORY WORLD (Impossible Fragments of Past Universes)
      // Golden memory trees + ancient stone arches + tilted skyscraper fragments + floating holographic echoes
      const barkMat = new THREE.MeshStandardMaterial({ color: 0x261d38, roughness: 0.72 });
      const goldLeafMat = new THREE.MeshStandardMaterial({
        color: 0xffd278,
        emissive: 0xffa838,
        emissiveIntensity: 1.35,
        roughness: 0.3,
      });
      for (const [tx, tz, s] of [[-20, 18, 1.2], [24, 22, 1.35], [-34, 34, 1.25], [32, -22, 1.15], [14, 46, 1.4]]) {
        const tree = new THREE.Group();
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * s, 0.95 * s, 8.5 * s, 10), barkMat);
        trunk.position.y = 4.2 * s;
        const canopy = new THREE.Mesh(new THREE.SphereGeometry(3.8 * s, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), goldLeafMat);
        canopy.position.y = 8.0 * s;
        tree.add(trunk, canopy);
        addProp(tree, tx, tz, -0.4);
      }

      // Impossible floating stone arches & tilted city fragments
      const archMat = new THREE.MeshStandardMaterial({ color: 0x42365e, roughness: 0.45, metalness: 0.55 });
      for (const [ax, az, rot] of [[0, 36, 0], [-28, 8, 0.7], [28, 10, -0.6]]) {
        const arch = new THREE.Mesh(new THREE.TorusGeometry(8.5, 1.1, 10, 28, Math.PI), archMat);
        arch.rotation.y = rot;
        addProp(arch, ax, az, 3.5);
      }
      // Tilted ghostly skyscraper rising out of the memory sea
      const ghostTower = new THREE.Mesh(new THREE.BoxGeometry(6.5, 28, 6.5), ruinMat);
      ghostTower.rotation.set(0.24, 0.4, -0.28);
      addProp(ghostTower, -26, 44, 8);
      this.spawnFloatingAnomalies(5, 0xc884ff, 0xffd268);
    } else if (def.featureType === 'archive') {
      // LOCATION 5: THE ARCHIVE (Gigantic Ancient Structure Beyond Normal Space)
      const obsidianMat = new THREE.MeshStandardMaterial({ color: 0x161428, roughness: 0.24, metalness: 0.85 });
      // Grand circular obsidian sanctuary floor around the Archive Core
      const plaza = new THREE.Mesh(new THREE.CylinderGeometry(46, 48, 1.2, 36), obsidianMat);
      plaza.position.set(0, -0.6, 18);
      plaza.receiveShadow = true;
      this.featureGroup.add(plaza);

      // 12 Towering Ancient Monolith Pillars lined with golden memory conduits
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const px = Math.cos(a) * 34;
        const pz = 28 + Math.sin(a) * 34;
        const pillar = new THREE.Group();
        const col = new THREE.Mesh(new THREE.BoxGeometry(2.6, 28, 2.6), obsidianMat);
        col.position.y = 14;
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.4, 24, 2.72), i % 2 === 0 ? goldEmissive : cyanEmissive);
        strip.position.y = 14;
        pillar.add(col, strip);
        pillar.position.set(px, 0, pz);
        pillar.lookAt(0, 0, 28);
        this.featureGroup.add(pillar);
      }

      // 3 Colossal Concentric Rotating Golden Rings arching overhead above the Archive Core
      const ringConfigs: Array<{ r: number; tube: number; mat: THREE.Material }> = [
        { r: 18, tube: 0.55, mat: goldEmissive },
        { r: 28, tube: 0.45, mat: cyanEmissive },
        { r: 38, tube: 0.65, mat: goldEmissive },
      ];
      for (let i = 0; i < ringConfigs.length; i++) {
        const rc = ringConfigs[i];
        const ring = new THREE.Mesh(new THREE.TorusGeometry(rc.r, rc.tube, 12, 72), rc.mat);
        ring.position.set(0, 24, 28);
        ring.rotation.set(i * 0.55, i * 0.85, i * 0.35);
        this.featureGroup.add(ring);
        this.archiveRings.push(ring);
      }

      // Floating holographic memory core sphere above the Final Choice Altar
      const holoCore = new THREE.Mesh(
        new THREE.IcosahedronGeometry(3.4, 1),
        new THREE.MeshBasicMaterial({ color: 0xffd468, wireframe: true, transparent: true, opacity: 0.68 }),
      );
      holoCore.position.set(0, 9.5, 28);
      this.featureGroup.add(holoCore);
      this.archiveRings.push(holoCore);
    } else if (def.featureType === 'mars') {
      const domeMat = new THREE.MeshStandardMaterial({ color: 0xb8c0ca, roughness: 0.44, metalness: 0.55 });
      for (const [bx, bz] of [[24, 18], [-26, 28], [16, -32]]) {
        const base = new THREE.Group();
        const dome = new THREE.Mesh(new THREE.SphereGeometry(4.2, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), domeMat);
        const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), redBeaconMat);
        strobe.position.set(0, 4.35, 0);
        base.add(dome, strobe);
        addProp(base, bx, bz, -0.3);
      }
    } else if (def.featureType === 'ice') {
      const iceMat = new THREE.MeshPhysicalMaterial({
        color: 0x8ee6ff,
        roughness: 0.12,
        metalness: 0.1,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.86,
      });
      for (const [gx, gz, h] of [[-24, 18, 14], [28, 20, 18], [-34, -22, 16], [36, -18, 15]]) {
        const spire = new THREE.Mesh(new THREE.ConeGeometry(3.8, h, 6), iceMat);
        addProp(spire, gx, gz, h * 0.38);
      }
    } else if (def.featureType === 'lava') {
      const basaltMat = new THREE.MeshStandardMaterial({ color: 0x221c1e, roughness: 0.78, metalness: 0.32 });
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xff5a14 });
      for (const [vx, vz, h] of [[-22, 20, 13], [26, 24, 16], [-32, -20, 12], [38, -16, 15]]) {
        const col = new THREE.Group();
        const rock = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 3.2, h, 6), basaltMat);
        rock.position.y = h * 0.45;
        const vent = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.4, 8), glowMat);
        vent.position.y = h * 0.92;
        col.add(rock, vent);
        addProp(col, vx, vz, -0.5);
      }
    } else if (def.featureType === 'ringed') {
      for (const [wx, wz, rot] of [[24, 22, 0.4], [-26, 26, -0.5], [18, -28, 0.9]]) {
        const wreck = new THREE.Group();
        const slab = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.6, 3.8), ruinMat);
        slab.rotation.set(0.2, rot, 0.18);
        const bcn = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 8), redBeaconMat);
        bcn.position.set(0, 2.2, 0);
        wreck.add(slab, bcn);
        addProp(wreck, wx, wz, 0.6);
      }
    }
  }

  private spawnFloatingAnomalies(count: number, bodyHex: number, glowHex: number): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: bodyHex, emissive: bodyHex, emissiveIntensity: 0.6, roughness: 0.25, metalness: 0.5 });
    const glowMat = new THREE.MeshBasicMaterial({ color: glowHex, wireframe: true, transparent: true, opacity: 0.7 });
    for (let i = 0; i < count; i++) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), bodyMat);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.06, 8, 24), glowMat);
      g.add(core, halo);
      this.featureGroup.add(g);

      const angle = (i / count) * Math.PI * 2;
      this.anomalies.push({
        group: g,
        center: new THREE.Vector3(Math.cos(angle) * 24, 0, Math.sin(angle) * 24 + 18),
        radius: 10 + i * 3,
        speed: 0.32 + i * 0.08,
        angle,
        baseY: 4.5 + i * 1.3,
      });
    }
  }

  getTerrainHeight(x: number, z: number): number {
    if (this.activePlanet?.featureType === 'station' || this.activePlanet?.featureType === 'archive') {
      return 0;
    }
    const dx = x - 0;
    const dz = z + 6;
    const distFromPad = Math.hypot(dx, dz);
    const padFlatten = THREE.MathUtils.smoothstep(distFromPad, 12, 28);
    const hs = this.activePlanet?.heightScale ?? 1.0;

    const h1 = this.noise2D(x * 0.018, z * 0.018) * 9.5 * hs;
    const h2 = this.noise2D(x * 0.055 + 11, z * 0.055 - 7) * 2.8 * hs;
    const h3 = this.noise2D(x * 0.14, z * 0.14) * 0.6 * hs;

    const edgeDist = Math.hypot(x, z);
    const rim = Math.max(0, edgeDist - 78) * 0.45;
    return (h1 + h2 + h3) * padFlatten + rim;
  }

  resetCrystals(): void {
    for (const c of this.crystals) {
      c.collected = false;
      c.mesh.visible = this.activePlanet?.featureType !== 'archive';
    }
  }

  update(dt: number, elapsed: number): void {
    this.skyRing.rotation.z += dt * 0.01;
    if (this.terminalBeacon) {
      this.terminalBeacon.rotation.y += dt * 1.8;
      this.terminalBeacon.position.y = 3.55 + Math.sin(elapsed * 3.2) * 0.14;
    }
    if (this.puzzleBeacon && this.puzzleGroup.visible) {
      this.puzzleBeacon.rotation.y -= dt * 1.4;
      this.puzzleBeacon.rotation.x += dt * 0.7;
      this.puzzleBeacon.position.y = 2.45 + Math.sin(elapsed * 2.6) * 0.18;
    }
    for (let i = 0; i < this.archiveRings.length; i++) {
      const r = this.archiveRings[i];
      r.rotation.x += dt * (0.12 + i * 0.04);
      r.rotation.y -= dt * (0.15 + i * 0.05);
    }

    for (const c of this.crystals) {
      if (c.collected || !c.mesh.visible) continue;
      c.mesh.rotation.y += dt * 0.55;
      c.mesh.position.y = this.getTerrainHeight(c.position.x, c.position.z) + Math.sin(elapsed * 2.5 + c.position.x) * 0.06;
    }

    for (const an of this.anomalies) {
      an.angle += dt * an.speed;
      const nx = an.center.x + Math.cos(an.angle) * an.radius;
      const nz = an.center.z + Math.sin(an.angle) * an.radius;
      const ny = this.getTerrainHeight(nx, nz) + an.baseY + Math.sin(elapsed * 2.2 + an.angle) * 1.1;
      an.group.position.set(nx, ny, nz);
      an.group.rotation.y += dt * 1.1;
      an.group.rotation.z = Math.sin(elapsed * 3.0 + an.angle) * 0.25;
    }

    const isRising =
      this.activePlanet.featureType === 'lava' ||
      this.activePlanet.featureType === 'memory' ||
      this.activePlanet.featureType === 'archive';
    const windX = this.activePlanet.featureType === 'mars' || this.activePlanet.featureType === 'station' ? 9 : 2.2;
    for (let i = 0; i < this.weatherPos.length; i += 3) {
      this.weatherPos[i] += windX * dt;
      this.weatherPos[i + 1] += (isRising ? 2.1 : -2.6) * dt;
      if (this.weatherPos[i] > 70) this.weatherPos[i] -= 140;
      if (this.weatherPos[i + 1] < 0) this.weatherPos[i + 1] = 34;
      if (this.weatherPos[i + 1] > 34) this.weatherPos[i + 1] = 0.5;
    }
    this.weatherPoints.geometry.attributes.position.needsUpdate = true;
  }
}
