import * as THREE from 'three';
import type { LoadedAssets } from './assets';
import type { PlanetId } from '../types';
import { PLANET_DEFS, type PlanetDefinition } from './planetsData';
import { createSoftGlowTexture, generatePlanetTextures } from './planetTextures';

export interface AsteroidEntity {
  mesh: THREE.Mesh;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  rotSpeed: THREE.Vector3;
  oreValue: number;
}

export interface SpacePlanetInstance {
  def: PlanetDefinition;
  group: THREE.Group;
  mesh: THREE.Mesh;
  clouds?: THREE.Mesh;
  rings?: THREE.Mesh;
  moons: Array<{ mesh: THREE.Mesh; dist: number; speed: number; angle: number; incl: number }>;
}

export class SpaceWorld {
  public readonly group = new THREE.Group();
  public readonly playerShip: THREE.Group;
  public readonly planets: SpacePlanetInstance[] = [];
  public readonly planetPos: THREE.Vector3;
  public readonly planetRadius: number;
  public readonly stationPos = new THREE.Vector3(195, 22, -145);
  public readonly wormholePos = new THREE.Vector3(-250, 75, -310);
  public readonly blackHolePos = new THREE.Vector3(560, 120, -420);
  public readonly sunPos = new THREE.Vector3(920, 420, 380);
  public readonly asteroids: AsteroidEntity[] = [];

  private stationModel: THREE.Group;
  private stationRing: THREE.Object3D | null = null;
  private wormholeMat: THREE.ShaderMaterial;
  private wormholeMesh: THREE.Mesh;
  private accretionMat: THREE.ShaderMaterial;
  private accretionMesh: THREE.Mesh;
  private sunCoronaMat: THREE.ShaderMaterial;
  private solarFlares: THREE.Mesh[] = [];
  private galaxies: THREE.Points[] = [];
  private nebulaPlanes: THREE.Mesh[] = [];
  private dustPoints: THREE.Points;
  private dustPositions: Float32Array;
  private thrusterPlumes: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial; isMain: boolean }> = [];
  private reentryShell: THREE.Mesh;
  private reentryMat: THREE.ShaderMaterial;
  private starLayers: THREE.Points[] = [];

  constructor(assets: LoadedAssets) {
    this.group.name = 'SpaceWorld';
    const glowTex = createSoftGlowTexture(64);

    // 1. Multi-Brightness Spectral 3D Starfields (3,200 crisp soft stars)
    const layerConfigs = [
      { count: 1600, size: 2.2, minR: 1200, maxR: 2600, opacity: 0.85 },
      { count: 1100, size: 4.0, minR: 1100, maxR: 2400, opacity: 0.95 },
      { count: 500, size: 6.5, minR: 1000, maxR: 2200, opacity: 1.0 },
    ];
    const spectralPalette = [
      new THREE.Color('#b8dcff'), // O/B blue-white
      new THREE.Color('#eef6ff'), // A white
      new THREE.Color('#fff4d6'), // G yellow-white
      new THREE.Color('#ffd29c'), // K orange
      new THREE.Color('#ffaa78'), // M warm red-orange
      new THREE.Color('#ffffff'),
    ];
    for (const cfg of layerConfigs) {
      const pos = new Float32Array(cfg.count * 3);
      const col = new Float32Array(cfg.count * 3);
      for (let i = 0; i < cfg.count; i++) {
        const r = cfg.minR + Math.random() * (cfg.maxR - cfg.minR);
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
        pos[i * 3 + 2] = r * Math.cos(phi);
        const c = spectralPalette[i % spectralPalette.length];
        const b = 0.65 + Math.random() * 0.35;
        col[i * 3] = c.r * b;
        col[i * 3 + 1] = c.g * b;
        col[i * 3 + 2] = c.b * b;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          size: cfg.size,
          map: glowTex,
          vertexColors: true,
          transparent: true,
          opacity: cfg.opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.group.add(pts);
      this.starLayers.push(pts);
    }

    // 2. Massive 3D Distant Spiral Galaxies (2)
    this.galaxies.push(
      this.createSpiralGalaxy(new THREE.Vector3(-1250, 480, -1450), 420, glowTex, '#ffe4a4', '#4ec4ff', '#b268ff', new THREE.Euler(0.65, 0.25, 0.42)),
      this.createSpiralGalaxy(new THREE.Vector3(1150, -320, -1650), 360, glowTex, '#ffd48c', '#ff70a6', '#5ec8ff', new THREE.Euler(-0.55, 0.4, -0.32)),
    );
    for (const g of this.galaxies) this.group.add(g);

    // 3. Volumetric Deep-Space Nebulae
    const nebDefs: Array<{ pos: [number, number, number]; scale: number; col: string; op: number }> = [
      { pos: [-780, 260, -1100], scale: 620, col: '#2278e8', op: 0.16 },
      { pos: [680, -140, -1200], scale: 580, col: '#a438d8', op: 0.15 },
      { pos: [-180, -280, -1350], scale: 640, col: '#18b8a8', op: 0.14 },
      { pos: [260, 380, -980], scale: 520, col: '#e86832', op: 0.13 },
    ];
    for (const nd of nebDefs) {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(nd.scale, nd.scale),
        new THREE.MeshBasicMaterial({
          map: glowTex,
          color: new THREE.Color(nd.col),
          transparent: true,
          opacity: nd.op,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      m.position.set(...nd.pos);
      this.group.add(m);
      this.nebulaPlanes.push(m);
    }

    // 4. Blazing System Star with Animated Solar Flares
    const sunGroup = new THREE.Group();
    sunGroup.position.copy(this.sunPos);
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(95, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff4d8 }),
    );
    this.sunCoronaMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          float rim = pow(clamp(0.75 - dot(vNormal, vView), 0.0, 1.0), 2.0);
          float pulse = 0.85 + 0.15 * sin(uTime * 2.5);
          vec3 col = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.92, 0.65), rim);
          gl_FragColor = vec4(col * 1.6 * pulse, rim * 0.95);
        }
      `,
    });
    const sunCorona = new THREE.Mesh(new THREE.SphereGeometry(132, 32, 24), this.sunCoronaMat);
    sunGroup.add(sunCore, sunCorona);

    // Looping Solar Flare Prominence Arcs
    const flareMat = new THREE.MeshBasicMaterial({
      color: 0xff8c28,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (let i = 0; i < 3; i++) {
      const flare = new THREE.Mesh(new THREE.TorusGeometry(42 + i * 8, 3.2, 10, 32, Math.PI), flareMat);
      flare.position.set(Math.cos(i * 2.1) * 76, Math.sin(i * 2.1) * 76, 0);
      flare.rotation.set(i * 0.8, i * 1.1, i * 2.1 - Math.PI / 2);
      sunGroup.add(flare);
      this.solarFlares.push(flare);
    }
    this.group.add(sunGroup);

    // 5. All 8 Massive Explorable Planets with Equirectangular PBR Maps & Rayleigh Atmospheres
    for (const def of PLANET_DEFS) {
      const pInst = this.buildPlanetInstance(def);
      this.planets.push(pInst);
      this.group.add(pInst.group);
    }
    this.planetPos = this.planets[0].def.position.clone();
    this.planetRadius = this.planets[0].def.radius;

    // 6. Supermassive Black Hole with Glowing Relativistic Accretion Disk & Photon Ring
    const bhGroup = new THREE.Group();
    bhGroup.position.copy(this.blackHolePos);
    const bhHorizon = new THREE.Mesh(
      new THREE.SphereGeometry(34, 32, 24),
      new THREE.MeshBasicMaterial({ color: 0x000000 }),
    );
    const photonRing = new THREE.Mesh(
      new THREE.RingGeometry(34.5, 40.5, 64),
      new THREE.MeshBasicMaterial({
        color: 0xffe0a0,
        transparent: true,
        opacity: 0.88,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.accretionMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vPos;
        void main() {
          vUv = uv;
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vPos;
        void main() {
          float r = length(vPos.xz);
          float t = clamp((r - 40.0) / 88.0, 0.0, 1.0);
          float ang = atan(vPos.z, vPos.x);
          float swirl = 0.55 + 0.45 * sin(ang * 5.0 - uTime * 2.2 + t * 14.0);
          float edge = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.65, 1.0, t));
          vec3 innerCol = vec3(1.0, 0.94, 0.78);
          vec3 outerCol = vec3(0.95, 0.32, 0.06);
          vec3 col = mix(innerCol, outerCol, pow(t, 0.75)) * (0.7 + 0.6 * swirl);
          gl_FragColor = vec4(col * 1.45, edge * (0.45 + 0.55 * swirl));
        }
      `,
    });
    const accGeo = new THREE.RingGeometry(40, 128, 72);
    accGeo.rotateX(-Math.PI / 2);
    this.accretionMesh = new THREE.Mesh(accGeo, this.accretionMat);
    this.accretionMesh.rotation.set(0.32, 0.1, -0.22);
    bhGroup.add(bhHorizon, photonRing, this.accretionMesh);
    this.group.add(bhGroup);

    // 7. Wormhole with Relativistic Light-Distortion Shader
    const whGroup = new THREE.Group();
    whGroup.position.copy(this.wormholePos);
    this.wormholeMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          float a = atan(p.y, p.x);
          float spiral = sin(a * 6.0 - r * 12.0 + uTime * 3.2) * 0.5 + 0.5;
          float ring = smoothstep(0.98, 0.55, r) * smoothstep(0.18, 0.42, r);
          float core = smoothstep(0.32, 0.0, r);
          vec3 col = mix(vec3(0.28, 0.72, 1.0), vec3(0.75, 0.35, 1.0), spiral);
          col = mix(col, vec3(0.95, 0.98, 1.0), core * 0.75);
          float alpha = clamp(ring * (0.55 + 0.45 * spiral) + core * 0.6, 0.0, 1.0);
          gl_FragColor = vec4(col * 1.4, alpha);
        }
      `,
    });
    this.wormholeMesh = new THREE.Mesh(new THREE.PlaneGeometry(78, 78), this.wormholeMat);
    whGroup.add(this.wormholeMesh);
    this.group.add(whGroup);

    // 8. Abandoned Aether Space Station (GLB) + Drifting Colony Wreckage & Distress Beacons
    this.stationModel = assets.spaceStation.clone(true);
    this.stationModel.position.copy(this.stationPos);
    this.stationModel.scale.setScalar(1.45);
    this.stationRing = this.stationModel.getObjectByName('HabitatRing') ?? null;
    this.group.add(this.stationModel);

    // Floating derelict debris & red emergency distress beacons near Aether Station & Earth orbit
    const debrisMat = new THREE.MeshStandardMaterial({
      map: assets.hullTex,
      color: 0x525d6b,
      roughness: 0.72,
      metalness: 0.65,
    });
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2e44 });
    const wreckCoords: Array<[number, number, number]> = [
      [145, 18, -110],
      [165, 34, -170],
      [-540, 62, -160],
      [-590, 32, -260],
      [-80, 12, -230],
    ];
    for (let i = 0; i < wreckCoords.length; i++) {
      const wg = new THREE.Group();
      const hullPiece = new THREE.Mesh(new THREE.BoxGeometry(10 + (i % 3) * 4, 2.8, 4.5), debrisMat);
      hullPiece.rotation.set(i * 0.5, i * 0.9, i * 0.3);
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 11, 8), debrisMat);
      strut.rotation.z = Math.PI * 0.35;
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.65, 10, 8), beaconMat);
      beacon.position.set(0, 2.2, 0);
      wg.add(hullPiece, strut, beacon);
      wg.position.set(...wreckCoords[i]);
      this.group.add(wg);
    }

    // 9. Dense Mineable Asteroid Field (36 craggy mineral asteroids)
    const astBaseGeo = new THREE.DodecahedronGeometry(1, 1);
    const posAttr = astBaseGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const vz = posAttr.getZ(i);
      const n = 0.80 + 0.36 * Math.sin(vx * 4.3 + vy * 3.1) * Math.cos(vz * 5.2);
      posAttr.setXYZ(i, vx * n, vy * n, vz * n);
    }
    astBaseGeo.computeVertexNormals();
    const astMat = new THREE.MeshStandardMaterial({
      map: assets.asteroidTex,
      roughness: 0.85,
      metalness: 0.22,
      emissive: new THREE.Color(0x0c3848),
      emissiveIntensity: 0.5,
    });
    for (let i = 0; i < 36; i++) {
      const angle = (i / 36) * Math.PI * 2 * 0.78 - 1.2;
      const dist = 110 + (i % 5) * 28 + Math.sin(i * 2.7) * 16;
      const x = -130 + Math.cos(angle) * dist * 0.68;
      const y = Math.sin(i * 1.9) * 34 + 8;
      const z = -95 + Math.sin(angle) * dist * 0.58;
      const radius = 4.2 + (i % 4) * 2.2;
      const mesh = new THREE.Mesh(astBaseGeo, astMat);
      mesh.position.set(x, y, z);
      mesh.scale.set(radius * 1.12, radius * 0.86, radius);
      mesh.rotation.set(i * 0.7, i * 1.1, i * 0.4);
      this.group.add(mesh);
      this.asteroids.push({
        mesh,
        radius,
        hp: Math.round(radius * 12),
        maxHp: Math.round(radius * 12),
        alive: true,
        rotSpeed: new THREE.Vector3((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.25),
        oreValue: 2 + Math.floor(radius * 0.5),
      });
    }

    // 10. Local Cosmic Dust Motes (streaming around ship during spaceflight for sense of motion)
    const dustCount = 260;
    this.dustPositions = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      this.dustPositions[i * 3] = (Math.random() - 0.5) * 240;
      this.dustPositions[i * 3 + 1] = (Math.random() - 0.5) * 160;
      this.dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 240;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPositions, 3));
    this.dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        size: 0.95,
        map: glowTex,
        color: 0xaadfff,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.dustPoints.frustumCulled = false;
    this.group.add(this.dustPoints);

    // 12. Upgraded Player Spacecraft: Vanguard-IX + 4 Volumetric Shader Ion Plumes + Re-Entry Heat Shield!
    this.playerShip = assets.explorerShip.clone(true);
    this.playerShip.position.set(0, 6, 42);

    const plumeConfigs = [
      { x: -2.55, y: 1.5, z: 8.6, rad: 0.62, len: 4.8, main: true },
      { x: 2.55, y: 1.5, z: 8.6, rad: 0.62, len: 4.8, main: true },
      { x: -4.65, y: 1.48, z: 7.4, rad: 0.38, len: 3.4, main: false },
      { x: 4.65, y: 1.48, z: 7.4, rad: 0.38, len: 3.4, main: false },
    ];
    for (const pc of plumeConfigs) {
      const geo = new THREE.ConeGeometry(pc.rad, pc.len, 18, 1, true);
      geo.rotateX(Math.PI / 2);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uBoost: { value: 0 },
          uOpacity: { value: 0.8 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform float uBoost;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float along = vUv.y;
            float flicker = 0.88 + 0.12 * sin(uTime * 36.0 + along * 14.0);
            vec3 normalCore = mix(vec3(0.18, 0.72, 1.0), vec3(0.95, 0.99, 1.0), pow(along, 1.4));
            vec3 boostCore = mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.96, 0.78), pow(along, 1.3));
            vec3 col = mix(normalCore, boostCore, uBoost);
            float alpha = pow(along, 1.25) * uOpacity * flicker;
            gl_FragColor = vec4(col * 1.65, alpha);
          }
        `,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pc.x, pc.y, pc.z);
      this.playerShip.add(mesh);
      this.thrusterPlumes.push({ mesh, mat, isMain: pc.main });
    }

    // Re-Entry Atmospheric Plasma Bow-Shock Shell around Vanguard-IX nose
    this.reentryMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uColor: { value: new THREE.Color('#ff8230') },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          float rim = pow(1.0 - abs(dot(vNormal, vView)), 1.4);
          float streak = 0.65 + 0.35 * sin(vUv.y * 28.0 - uTime * 22.0 + vUv.x * 12.0);
          float fade = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.75, 1.0, vUv.y));
          vec3 col = mix(uColor, vec3(1.0, 0.96, 0.85), rim * 0.7);
          gl_FragColor = vec4(col * 1.8, fade * (0.4 + 0.6 * rim) * streak * uIntensity);
        }
      `,
    });
    const reGeo = new THREE.SphereGeometry(8.5, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.58);
    reGeo.rotateX(-Math.PI / 2);
    reGeo.scale(1.05, 0.52, 1.35);
    this.reentryShell = new THREE.Mesh(reGeo, this.reentryMat);
    this.reentryShell.position.set(0, 1.6, -2.5);
    this.reentryShell.visible = false;
    this.playerShip.add(this.reentryShell);

    this.group.add(this.playerShip);
  }

  private buildPlanetInstance(def: PlanetDefinition): SpacePlanetInstance {
    const pGroup = new THREE.Group();
    pGroup.position.copy(def.position);

    const texSet = generatePlanetTextures(def.id, 512);
    const mat = new THREE.MeshStandardMaterial({
      map: texSet.albedo,
      bumpMap: texSet.bump,
      bumpScale: def.id === 'station' ? 0.4 : 2.2,
      roughness: def.id === 'ice' ? 0.32 : def.id === 'earth' ? 0.62 : 0.82,
      metalness: def.id === 'ice' ? 0.18 : def.id === 'archive' ? 0.38 : 0.08,
      emissive: texSet.emissive ? new THREE.Color(0xffffff) : new THREE.Color(0x000000),
      emissiveMap: texSet.emissive ?? null,
      emissiveIntensity: def.id === 'lava' ? 1.8 : def.id === 'archive' ? 1.55 : 0.9,
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(def.radius, 48, 36), mat);
    pGroup.add(mesh);

    // Optional volumetric cloud shell
    let clouds: THREE.Mesh | undefined;
    if (def.hasClouds && texSet.clouds) {
      const cMat = new THREE.MeshStandardMaterial({
        map: texSet.clouds,
        color: new THREE.Color(def.cloudTint ?? '#ffffff'),
        transparent: true,
        opacity: def.id === 'station' ? 0.38 : 0.72,
        roughness: 0.9,
        depthWrite: false,
      });
      clouds = new THREE.Mesh(new THREE.SphereGeometry(def.radius * 1.016, 40, 28), cMat);
      pGroup.add(clouds);
    }

    // Rayleigh / Mie Fresnel Atmospheric Scattering Shell
    const atmoMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColorInner: { value: new THREE.Color(def.atmosphereInner) },
        uColorOuter: { value: new THREE.Color(def.atmosphereOuter) },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColorInner;
        uniform vec3 uColorOuter;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(clamp(0.72 - dot(vNormal, vViewDir), 0.0, 1.0), 2.5);
          vec3 col = mix(uColorOuter, uColorInner, rim);
          gl_FragColor = vec4(col, rim * 1.15);
        }
      `,
    });
    const atmoShell = new THREE.Mesh(new THREE.SphereGeometry(def.radius * def.atmosphereScale, 40, 28), atmoMat);
    pGroup.add(atmoShell);

    // Optional Multi-Band Ice & Rock Ring System
    let rings: THREE.Mesh | undefined;
    if (def.hasRings) {
      const innerR = def.radius * 1.32;
      const outerR = def.radius * 2.18;
      const ringGeo = new THREE.RingGeometry(innerR, outerR, 84);
      ringGeo.rotateX(-Math.PI / 2);
      const rc1 = new THREE.Color(def.ringColors?.[0] ?? '#6bc8e8');
      const rc2 = new THREE.Color(def.ringColors?.[1] ?? '#e6b878');
      const ringMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uInner: { value: innerR },
          uOuter: { value: outerR },
          uCol1: { value: rc1 },
          uCol2: { value: rc2 },
        },
        vertexShader: `
          varying vec3 vLocalPos;
          void main() {
            vLocalPos = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uInner;
          uniform float uOuter;
          uniform vec3 uCol1;
          uniform vec3 uCol2;
          varying vec3 vLocalPos;
          void main() {
            float r = length(vLocalPos.xz);
            float t = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);
            float gap = smoothstep(0.42, 0.45, t) * (1.0 - smoothstep(0.48, 0.51, t));
            float band = 0.55 + 0.45 * sin(t * 42.0) * cos(t * 13.0);
            float edgeFade = smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.86, 1.0, t));
            vec3 col = mix(uCol1, uCol2, t);
            float alpha = edgeFade * (0.28 + 0.46 * band) * (1.0 - gap * 0.82);
            gl_FragColor = vec4(col * (0.72 + 0.38 * band), alpha);
          }
        `,
      });
      rings = new THREE.Mesh(ringGeo, ringMat);
      rings.rotation.set(0.32, 0.15, 0.24);
      pGroup.add(rings);
    }

    // Orbiting Moons
    const moons: SpacePlanetInstance['moons'] = [];
    for (let m = 0; m < def.moonsCount; m++) {
      const mRad = 9 + m * 4.5;
      const mDist = def.radius * (1.75 + m * 0.48);
      const moonMesh = new THREE.Mesh(
        new THREE.SphereGeometry(mRad, 18, 14),
        new THREE.MeshStandardMaterial({
          color: m % 2 === 0 ? 0xaab4c0 : 0xc4b098,
          roughness: 0.88,
          metalness: 0.08,
        }),
      );
      const angle = m * 2.1 + def.radius * 0.1;
      const incl = (m - 0.5) * 0.25;
      moonMesh.position.set(Math.cos(angle) * mDist, Math.sin(angle) * mDist * incl, Math.sin(angle) * mDist);
      pGroup.add(moonMesh);
      moons.push({ mesh: moonMesh, dist: mDist, speed: 0.09 / (1 + m * 0.45), angle, incl });
    }

    return { def, group: pGroup, mesh, clouds, rings, moons };
  }

  private createSpiralGalaxy(
    pos: THREE.Vector3,
    radius: number,
    tex: THREE.Texture,
    coreHex: string,
    armHex1: string,
    armHex2: string,
    rot: THREE.Euler,
  ): THREE.Points {
    const count = 1400;
    const pArr = new Float32Array(count * 3);
    const cArr = new Float32Array(count * 3);
    const cCore = new THREE.Color(coreHex);
    const c1 = new THREE.Color(armHex1);
    const c2 = new THREE.Color(armHex2);
    for (let i = 0; i < count; i++) {
      const rn = Math.pow(Math.random(), 1.5);
      const r = rn * radius;
      const arm = i % 4;
      const ang = (arm / 4) * Math.PI * 2 + rn * 4.6 + (Math.random() - 0.5) * (0.45 + rn * 0.8);
      pArr[i * 3] = Math.cos(ang) * r;
      pArr[i * 3 + 1] = (Math.random() - 0.5) * radius * 0.07 * (1 - rn * 0.6);
      pArr[i * 3 + 2] = Math.sin(ang) * r;
      const col = cCore.clone().lerp(i % 2 === 0 ? c1 : c2, Math.min(1, rn * 1.35));
      cArr[i * 3] = col.r;
      cArr[i * 3 + 1] = col.g;
      cArr[i * 3 + 2] = col.b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 8.5,
        map: tex,
        vertexColors: true,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    pts.position.copy(pos);
    pts.rotation.copy(rot);
    return pts;
  }

  getPlanetById(id: PlanetId): SpacePlanetInstance {
    return this.planets.find((p) => p.def.id === id) ?? this.planets[0];
  }

  setEffectsDensity(density: number): void {
    for (let i = 0; i < this.starLayers.length; i++) {
      this.starLayers[i].visible = i === 0 || density >= 0.6;
    }
    for (const n of this.nebulaPlanes) n.visible = density >= 0.5;
    this.dustPoints.visible = density >= 0.5;
  }

  setReentryEffect(intensity01: number, colorHex?: string): void {
    this.reentryShell.visible = intensity01 > 0.02;
    this.reentryMat.uniforms.uIntensity.value = intensity01;
    if (colorHex) this.reentryMat.uniforms.uColor.value.set(colorHex);
  }

  setThrusterIntensity(throttle01: number, boosting: boolean): void {
    const scaleZ = 0.35 + throttle01 * 1.3 + (boosting ? 1.2 : 0);
    const scaleXY = 0.72 + throttle01 * 0.42 + (boosting ? 0.38 : 0);
    for (const p of this.thrusterPlumes) {
      p.mesh.scale.set(scaleXY, scaleXY, scaleZ);
      p.mat.uniforms.uBoost.value = boosting ? 1.0 : 0.0;
      p.mat.uniforms.uOpacity.value = Math.min(1.0, 0.35 + throttle01 * 0.55 + (boosting ? 0.25 : 0));
    }
  }

  resetEntities(): void {
    for (const a of this.asteroids) {
      a.alive = true;
      a.hp = a.maxHp;
      a.mesh.visible = true;
    }
    this.playerShip.position.set(0, 6, 42);
    this.playerShip.quaternion.identity();
    this.setReentryEffect(0);
  }

  updateAmbient(dt: number, cameraPos?: THREE.Vector3): void {
    const timeInc = dt;
    this.wormholeMat.uniforms.uTime.value += timeInc;
    this.accretionMat.uniforms.uTime.value += timeInc;
    this.sunCoronaMat.uniforms.uTime.value += timeInc;
    this.reentryMat.uniforms.uTime.value += timeInc;

    for (const p of this.thrusterPlumes) {
      p.mat.uniforms.uTime.value += timeInc;
    }

    if (cameraPos) {
      this.wormholeMesh.lookAt(cameraPos);
      for (const n of this.nebulaPlanes) n.lookAt(cameraPos);
    }

    for (const pl of this.planets) {
      pl.mesh.rotation.y += dt * (pl.def.id === 'station' ? 0.022 : 0.014);
      if (pl.clouds) pl.clouds.rotation.y += dt * 0.021;
      if (pl.rings) pl.rings.rotation.z += dt * 0.006;
      for (const m of pl.moons) {
        m.angle += dt * m.speed;
        m.mesh.position.set(
          Math.cos(m.angle) * m.dist,
          Math.sin(m.angle) * m.dist * m.incl,
          Math.sin(m.angle) * m.dist,
        );
      }
    }

    for (const g of this.galaxies) g.rotation.y += dt * 0.004;
    for (let i = 0; i < this.solarFlares.length; i++) {
      this.solarFlares[i].rotation.z += dt * (0.04 + i * 0.015);
    }

    if (this.stationRing) {
      this.stationRing.rotation.y += dt * 0.16;
    }
    for (const a of this.asteroids) {
      if (!a.alive) continue;
      a.mesh.rotation.x += a.rotSpeed.x * dt;
      a.mesh.rotation.y += a.rotSpeed.y * dt;
      a.mesh.rotation.z += a.rotSpeed.z * dt;
    }

    // Wrap cosmic dust around player ship for continuous sense of speed
    const sp = this.playerShip.position;
    let dustDirty = false;
    for (let i = 0; i < this.dustPositions.length; i += 3) {
      let dx = this.dustPositions[i] - sp.x;
      let dy = this.dustPositions[i + 1] - sp.y;
      let dz = this.dustPositions[i + 2] - sp.z;
      if (Math.abs(dx) > 120) { this.dustPositions[i] -= Math.sign(dx) * 240; dustDirty = true; }
      if (Math.abs(dy) > 80) { this.dustPositions[i + 1] -= Math.sign(dy) * 160; dustDirty = true; }
      if (Math.abs(dz) > 120) { this.dustPositions[i + 2] -= Math.sign(dz) * 240; dustDirty = true; }
    }
    if (dustDirty) {
      this.dustPoints.geometry.attributes.position.needsUpdate = true;
    }
  }
}
