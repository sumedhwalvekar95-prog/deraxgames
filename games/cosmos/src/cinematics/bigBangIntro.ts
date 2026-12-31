import * as THREE from 'three';
import { createSoftGlowTexture, generatePlanetTextures } from '../world/planetTextures';
import type { SfxKey } from '../systems/audio';

export interface BigBangUpdateResult {
  done: boolean;
  stageLabel: string;
  caption: string;
  showTitleCard: boolean;
  titleAlpha: number;
  flashAlpha: number;
  blackoutAlpha: number;
  cryoOverlayText: string | null;
  revealSpaceWorld: boolean;
  triggerVoice?: SfxKey;
  triggerHeartbeat?: boolean;
  triggerAlarm?: boolean;
}

/**
 * Extended 6-Stage Story-Driven Big Bang Opening Cinematic (~66 seconds, skippable anytime):
 * Stage 1 (0-10s): Nothingness — pitch black, heartbeat, tiny light, "Before everything... there was a memory."
 * Stage 2 (10-22s): The Big Bang — blinding flash, plasma energy waves, shockwave rings, 4,800 cosmic particles.
 * Stage 3 (22-33s): Creation of the Universe — spiral galaxies, nebulae, black hole, proto-planets, title reveal.
 * Stage 4 (33-43s): The Birth of Humanity — rotating Earth globe, oceans/clouds, civilization & orbital rings.
 * Stage 5 (43-55s): The Archive — gigantic ancient megastructure, cosmic collapse, scientist line, cut to black.
 * Stage 6 (55-66s): The Rebirth — second Big Bang pulse, golden signal to Vanguard-IX, "ARCHIVE MEMORY RESTORED: 01".
 */
export class BigBangIntro {
  public readonly group = new THREE.Group();
  public readonly totalDuration = 66.0;

  private singularityCore: THREE.Mesh;
  private singularityHalo: THREE.Mesh;
  private energySphere: THREE.Mesh;
  private energyMat: THREE.ShaderMaterial;
  private shockwaves: THREE.Mesh[] = [];
  private cosmicParticles: THREE.Points;
  private particleBasePos: Float32Array;
  private particleDirs: Float32Array;
  private particleSpeeds: Float32Array;
  private galaxyA: THREE.Points;
  private galaxyB: THREE.Points;
  private nebulaPlanes: THREE.Mesh[] = [];
  private blackHoleGroup: THREE.Group;
  private earthGroup: THREE.Group;
  private earthClouds: THREE.Mesh;
  private earthOrbitRing: THREE.Mesh;
  private archiveGroup: THREE.Group;
  private archiveRings: THREE.Mesh[] = [];
  private signalBeam: THREE.Mesh;

  // One-shot audio trigger guards
  private firedVoice1 = false;
  private firedVoice5 = false;
  private firedVoice6 = false;
  private firedAlarm = false;
  private lastHeartbeatBucket = -1;

  constructor() {
    this.group.name = 'BigBangIntro';
    const glowTex = createSoftGlowTexture(64);

    // 1. Singularity point of light (Stage 1)
    this.singularityCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 24, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
    );
    this.singularityHalo = new THREE.Mesh(
      new THREE.SphereGeometry(1.7, 24, 20),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: { value: 0 }, uIntensity: { value: 1.0 } },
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
          uniform float uIntensity;
          varying vec3 vNormal;
          varying vec3 vView;
          void main() {
            float d = max(dot(vNormal, vView), 0.0);
            float glow = pow(d, 2.4) * (0.85 + 0.25 * sin(uTime * 6.5));
            vec3 col = mix(vec3(0.45, 0.78, 1.0), vec3(1.0, 0.94, 0.78), glow);
            gl_FragColor = vec4(col * uIntensity, glow);
          }
        `,
      }),
    );
    this.group.add(this.singularityCore, this.singularityHalo);

    // 2. Expanding Big Bang Energy Sphere (Stage 2 & Stage 6 Rebirth)
    this.energyMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
      },
      vertexShader: `
        varying vec3 vPos;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vPos = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vView = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        varying vec3 vPos;
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vec3 p = normalize(vPos);
          float w1 = sin(p.x * 9.0 + uTime * 3.2) * cos(p.y * 8.0 - uTime * 2.5) * sin(p.z * 10.0 + uTime * 3.8);
          float w2 = sin(p.x * 19.0 - uTime * 4.5) * sin(p.z * 17.0 + uTime * 4.2);
          float plasma = 0.5 + 0.35 * w1 + 0.15 * w2;
          float rim = pow(1.0 - abs(dot(vNormal, vView)), 1.6);
          vec3 gold = vec3(1.0, 0.72, 0.24);
          vec3 blue = vec3(0.28, 0.76, 1.0);
          vec3 orange = vec3(1.0, 0.45, 0.14);
          vec3 white = vec3(1.0, 0.98, 0.94);
          vec3 col = mix(gold, blue, clamp(plasma, 0.0, 1.0));
          col = mix(col, orange, clamp(w2 * 0.5 + 0.5, 0.0, 1.0) * 0.35);
          col = mix(col, white, clamp(rim * 0.85 + plasma * 0.3, 0.0, 1.0));
          gl_FragColor = vec4(col * 1.45, uOpacity * (0.45 + 0.55 * rim));
        }
      `,
    });
    this.energySphere = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 32), this.energyMat);
    this.energySphere.visible = false;
    this.group.add(this.energySphere);

    // 3. Triple Expanding Shockwave Rings
    const ringColors = [0xffffff, 0x48c8ff, 0xffa838];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: ringColors[i],
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.84, 1.0, 64), mat);
      ring.rotation.set(i * 0.55 + 0.3, i * 0.8, i * 0.4);
      ring.visible = false;
      this.group.add(ring);
      this.shockwaves.push(ring);
    }

    // 4. Massive Expanding Cosmic Particle Cloud (4,800 particles)
    const count = 4800;
    this.particleBasePos = new Float32Array(count * 3);
    this.particleDirs = new Float32Array(count * 3);
    this.particleSpeeds = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const palette = [
      new THREE.Color('#ffffff'),
      new THREE.Color('#78d8ff'),
      new THREE.Color('#ffbd58'),
      new THREE.Color('#ff7238'),
      new THREE.Color('#c288ff'),
      new THREE.Color('#ffe8a8'),
    ];
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const diskBias = Math.random() < 0.45 ? 0.32 : 1.0;
      const dx = Math.sin(phi) * Math.cos(theta);
      const dy = Math.cos(phi) * diskBias;
      const dz = Math.sin(phi) * Math.sin(theta);
      const len = Math.hypot(dx, dy, dz) || 1;
      this.particleDirs[i * 3] = dx / len;
      this.particleDirs[i * 3 + 1] = dy / len;
      this.particleDirs[i * 3 + 2] = dz / len;
      this.particleSpeeds[i] = 16 + Math.pow(Math.random(), 1.6) * 155;

      const c = palette[i % palette.length];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.particleBasePos, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.cosmicParticles = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({
        size: 3.3,
        map: glowTex,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.cosmicParticles.frustumCulled = false;
    this.group.add(this.cosmicParticles);

    // 5. Spiral Galaxies & Nebulae (Stage 3)
    this.galaxyA = this.buildSpiralGalaxy(2200, 145, glowTex, '#ffe29c', '#4cb8ff', '#a868ff');
    this.galaxyA.position.set(-72, 18, -195);
    this.galaxyA.rotation.set(0.55, 0.2, 0.35);
    this.galaxyB = this.buildSpiralGalaxy(1600, 115, glowTex, '#ffd488', '#ff6e9c', '#58b8ff');
    this.galaxyB.position.set(92, -22, -265);
    this.galaxyB.rotation.set(-0.48, 0.4, -0.25);
    this.group.add(this.galaxyA, this.galaxyB);

    const nebColors = ['#2e8bff', '#b848ff', '#ff7c38', '#28e0c8'];
    const nebPositions: Array<[number, number, number]> = [
      [-60, 22, -135],
      [70, -16, -155],
      [-25, -35, -220],
      [42, 42, -240],
    ];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: glowTex,
        color: new THREE.Color(nebColors[i]),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(145, 145), mat);
      plane.position.set(...nebPositions[i]);
      this.group.add(plane);
      this.nebulaPlanes.push(plane);
    }

    // Black Hole silhouette with golden photon ring (Stage 3)
    this.blackHoleGroup = new THREE.Group();
    this.blackHoleGroup.position.set(36, 12, -175);
    const bhCore = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 18), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    const bhRing = new THREE.Mesh(
      new THREE.RingGeometry(10.5, 22, 56),
      new THREE.MeshBasicMaterial({
        color: 0xffb448,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    bhRing.rotation.x = Math.PI * 0.36;
    this.blackHoleGroup.add(bhCore, bhRing);
    this.blackHoleGroup.visible = false;
    this.group.add(this.blackHoleGroup);

    // 6. Birth of Humanity: Earth Globe + Clouds + Orbital Civilization Ring (Stage 4)
    this.earthGroup = new THREE.Group();
    this.earthGroup.position.set(0, 0, -240);
    const earthTex = generatePlanetTextures('earth', 512);
    const earthMesh = new THREE.Mesh(
      new THREE.SphereGeometry(24, 42, 30),
      new THREE.MeshStandardMaterial({
        map: earthTex.albedo,
        bumpMap: earthTex.bump,
        bumpScale: 0.8,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: earthTex.emissive ?? null,
        emissiveIntensity: 1.4,
        roughness: 0.65,
        metalness: 0.08,
      }),
    );
    this.earthClouds = new THREE.Mesh(
      new THREE.SphereGeometry(24.5, 36, 24),
      new THREE.MeshStandardMaterial({
        map: earthTex.clouds ?? null,
        transparent: true,
        opacity: 0.68,
        roughness: 0.9,
        depthWrite: false,
      }),
    );
    const earthAtmo = new THREE.Mesh(
      new THREE.SphereGeometry(26.2, 32, 22),
      new THREE.MeshBasicMaterial({
        color: 0x4cb8ff,
        transparent: true,
        opacity: 0.24,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.earthOrbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(32, 0.28, 10, 64),
      new THREE.MeshBasicMaterial({ color: 0x70e4ff, transparent: true, opacity: 0.65 }),
    );
    this.earthOrbitRing.rotation.x = Math.PI * 0.42;
    this.earthGroup.add(earthMesh, this.earthClouds, earthAtmo, this.earthOrbitRing);
    this.earthGroup.visible = false;
    this.group.add(this.earthGroup);

    // 7. THE ARCHIVE Megastructure (Stage 5)
    this.archiveGroup = new THREE.Group();
    this.archiveGroup.position.set(0, 0, -320);
    const archCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(16, 0),
      new THREE.MeshStandardMaterial({
        color: 0x161428,
        emissive: 0xffb840,
        emissiveIntensity: 0.9,
        metalness: 0.88,
        roughness: 0.2,
      }),
    );
    this.archiveGroup.add(archCore);
    const archRadii = [26, 38, 52];
    const archCols = [0xffd468, 0x48d0ff, 0xffa042];
    for (let i = 0; i < 3; i++) {
      const rMesh = new THREE.Mesh(
        new THREE.TorusGeometry(archRadii[i], 0.95 - i * 0.15, 12, 64),
        new THREE.MeshBasicMaterial({
          color: archCols[i],
          transparent: true,
          opacity: 0.86,
        }),
      );
      rMesh.rotation.set(i * 0.65, i * 0.9, i * 0.4);
      this.archiveGroup.add(rMesh);
      this.archiveRings.push(rMesh);
    }
    this.archiveGroup.visible = false;
    this.group.add(this.archiveGroup);

    // 8. Golden Memory Signal Beam (Stage 6 Rebirth)
    const beamGeo = new THREE.CylinderGeometry(0.4, 2.2, 260, 14, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    this.signalBeam = new THREE.Mesh(
      beamGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffd468,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.signalBeam.visible = false;
    this.group.add(this.signalBeam);

    this.group.visible = false;
  }

  private buildSpiralGalaxy(
    count: number,
    radius: number,
    tex: THREE.Texture,
    coreHex: string,
    armHex1: string,
    armHex2: string,
  ): THREE.Points {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const cCore = new THREE.Color(coreHex);
    const cArm1 = new THREE.Color(armHex1);
    const cArm2 = new THREE.Color(armHex2);
    const arms = 4;

    for (let i = 0; i < count; i++) {
      const rNorm = Math.pow(Math.random(), 1.55);
      const r = rNorm * radius;
      const arm = i % arms;
      const spiralAngle = (arm / arms) * Math.PI * 2 + rNorm * 4.8;
      const scatter = (Math.random() - 0.5) * (0.45 + rNorm * 0.9);
      const ang = spiralAngle + scatter;
      pos[i * 3] = Math.cos(ang) * r;
      pos[i * 3 + 1] = (Math.random() - 0.5) * radius * 0.08 * (1 - rNorm * 0.6);
      pos[i * 3 + 2] = Math.sin(ang) * r;

      const c = cCore.clone().lerp(i % 2 === 0 ? cArm1 : cArm2, Math.min(1, rNorm * 1.35));
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 3.2,
        map: tex,
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
  }

  reset(): void {
    this.group.visible = true;
    this.singularityCore.visible = true;
    this.singularityHalo.visible = true;
    this.energySphere.visible = false;
    this.blackHoleGroup.visible = false;
    this.earthGroup.visible = false;
    this.archiveGroup.visible = false;
    this.signalBeam.visible = false;
    for (const r of this.shockwaves) r.visible = false;
    (this.cosmicParticles.material as THREE.PointsMaterial).opacity = 0;
    (this.galaxyA.material as THREE.PointsMaterial).opacity = 0;
    (this.galaxyB.material as THREE.PointsMaterial).opacity = 0;
    for (const n of this.nebulaPlanes) (n.material as THREE.MeshBasicMaterial).opacity = 0;

    this.firedVoice1 = false;
    this.firedVoice5 = false;
    this.firedVoice6 = false;
    this.firedAlarm = false;
    this.lastHeartbeatBucket = -1;
  }

  update(t: number, camera: THREE.PerspectiveCamera, ship: THREE.Object3D): BigBangUpdateResult {
    this.energyMat.uniforms.uTime.value = t;
    (this.singularityHalo.material as THREE.ShaderMaterial).uniforms.uTime.value = t;

    let stageLabel = 'STAGE 1 // NOTHINGNESS';
    let caption = '';
    let showTitleCard = false;
    let titleAlpha = 0;
    let flashAlpha = 0;
    let blackoutAlpha = 0;
    let cryoOverlayText: string | null = null;
    let revealSpaceWorld = false;
    let triggerVoice: SfxKey | undefined;
    let triggerHeartbeat = false;
    let triggerAlarm = false;

    if (t < 10.0) {
      // ===== STAGE 1: NOTHINGNESS (0s .. 10s) =====
      stageLabel = 'STAGE I // NOTHINGNESS';
      const p = t / 10.0;
      const ease = p * p;

      // Heartbeat pulse every 1.7 seconds in the dark void
      const hbBucket = Math.floor(t / 1.7);
      if (hbBucket !== this.lastHeartbeatBucket && t < 9.0) {
        this.lastHeartbeatBucket = hbBucket;
        triggerHeartbeat = true;
      }
      if (!this.firedVoice1 && t >= 2.2) {
        this.firedVoice1 = true;
        triggerVoice = 'voice_bb_stage1';
      }

      this.singularityCore.visible = t > 1.4;
      this.singularityHalo.visible = t > 1.4;
      const appear = THREE.MathUtils.clamp((t - 1.4) / 3.5, 0, 1);
      const pulse = 0.25 + appear * 0.8 + ease * 2.1 + Math.sin(t * 7) * 0.08;
      this.singularityCore.scale.setScalar(0.12 + appear * 0.35 + ease * 0.95);
      this.singularityHalo.scale.setScalar(pulse * 1.45);
      (this.singularityHalo.material as THREE.ShaderMaterial).uniforms.uIntensity.value = appear * (0.7 + ease * 2.4);

      camera.position.set(Math.sin(t * 0.3) * 1.2, Math.cos(t * 0.25) * 0.6, THREE.MathUtils.lerp(85, 11, ease));
      camera.lookAt(0, 0, 0);

      caption = t < 2.2
        ? '...complete darkness. Only a faint heartbeat echoes in the void.'
        : '"Before everything... there was a memory."';
    } else if (t < 22.0) {
      // ===== STAGE 2: THE BIG BANG (10s .. 22s) =====
      stageLabel = 'STAGE II // THE BIG BANG';
      const bt = t - 10.0; // 0 .. 12
      const p = bt / 12.0;
      this.singularityCore.visible = false;
      this.singularityHalo.visible = false;

      flashAlpha = Math.max(0, 1 - bt / 0.85) * 0.92;

      this.energySphere.visible = true;
      const rad = 2.0 + Math.pow(bt, 1.25) * 18.0;
      this.energySphere.scale.setScalar(rad);
      this.energySphere.rotation.y = bt * 0.35;
      this.energyMat.uniforms.uOpacity.value = Math.max(0, 1 - Math.pow(p, 1.1)) * 0.52;

      for (let i = 0; i < this.shockwaves.length; i++) {
        const sw = this.shockwaves[i];
        sw.visible = true;
        const sRad = 4.0 + Math.pow(bt + i * 0.3, 1.32) * 24.0;
        sw.scale.setScalar(sRad);
        sw.rotation.z += 0.008;
        (sw.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - p) * 0.48);
      }

      const posAttr = this.cosmicParticles.geometry.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      for (let i = 0; i < this.particleSpeeds.length; i++) {
        const d = Math.pow(bt, 0.82) * this.particleSpeeds[i] * 0.85;
        arr[i * 3] = this.particleDirs[i * 3] * d;
        arr[i * 3 + 1] = this.particleDirs[i * 3 + 1] * d;
        arr[i * 3 + 2] = this.particleDirs[i * 3 + 2] * d;
      }
      posAttr.needsUpdate = true;
      (this.cosmicParticles.material as THREE.PointsMaterial).opacity = Math.min(0.76, bt * 0.65);

      camera.position.set(
        Math.sin(bt * 0.45) * 8,
        Math.cos(bt * 0.38) * 5,
        THREE.MathUtils.lerp(18, 108, Math.min(1, bt / 4.8)),
      );
      camera.lookAt(0, 0, -40);
      caption = bt < 5.0
        ? 'An ocean of white, gold, and blue energy erupts across nothingness...'
        : 'Matter and light expand outward, carrying the imprint of what came before.';
    } else if (t < 33.0) {
      // ===== STAGE 3: CREATION OF THE UNIVERSE (22s .. 33s) =====
      stageLabel = 'STAGE III // CREATION OF THE UNIVERSE';
      const gt = t - 22.0; // 0 .. 11
      const p = gt / 11.0;
      this.energySphere.visible = false;
      for (const sw of this.shockwaves) sw.visible = false;
      this.blackHoleGroup.visible = true;

      (this.cosmicParticles.material as THREE.PointsMaterial).opacity = 0.72 * (1 - p * 0.25);

      const galAlpha = Math.sin(Math.min(1, p * 1.15) * Math.PI * 0.5) * (1 - Math.max(0, (p - 0.84) * 6.25));
      (this.galaxyA.material as THREE.PointsMaterial).opacity = Math.max(0, galAlpha * 0.92);
      (this.galaxyB.material as THREE.PointsMaterial).opacity = Math.max(0, galAlpha * 0.86);
      this.galaxyA.rotation.y += 0.0032;
      this.galaxyB.rotation.y -= 0.0028;
      this.blackHoleGroup.rotation.z += 0.006;

      for (const neb of this.nebulaPlanes) {
        (neb.material as THREE.MeshBasicMaterial).opacity = Math.max(0, galAlpha * 0.30);
        neb.lookAt(camera.position);
      }

      camera.position.set(
        THREE.MathUtils.lerp(8, -18, p),
        THREE.MathUtils.lerp(5, 12, p),
        THREE.MathUtils.lerp(105, -90, p),
      );
      camera.lookAt(0, 0, -220);

      showTitleCard = gt > 1.8 && gt < 8.5;
      titleAlpha = showTitleCard ? Math.min(1, (gt - 1.8) / 1.4) * Math.min(1, (8.5 - gt) / 1.4) : 0;
      caption = 'Galaxies, nebulae, black holes, and newborn worlds ignite across the dark.';
    } else if (t < 43.0) {
      // ===== STAGE 4: THE BIRTH OF HUMANITY (33s .. 43s) =====
      stageLabel = 'STAGE IV // THE BIRTH OF HUMANITY';
      const et = t - 33.0; // 0 .. 10
      const p = et / 10.0;
      this.blackHoleGroup.visible = false;
      this.earthGroup.visible = true;
      (this.galaxyA.material as THREE.PointsMaterial).opacity = 0.25 * (1 - p);
      (this.galaxyB.material as THREE.PointsMaterial).opacity = 0.25 * (1 - p);

      this.earthGroup.rotation.y = et * 0.14;
      this.earthClouds.rotation.y = et * 0.19;
      this.earthOrbitRing.scale.setScalar(0.8 + Math.min(1, et / 5.0) * 0.25);
      (this.earthOrbitRing.material as THREE.MeshBasicMaterial).opacity = Math.min(0.75, Math.max(0, (et - 3.5) / 3.0) * 0.75);

      camera.position.set(
        THREE.MathUtils.lerp(-24, 16, p),
        THREE.MathUtils.lerp(14, 6, p),
        THREE.MathUtils.lerp(-145, -182, p),
      );
      camera.lookAt(this.earthGroup.position);

      caption = et < 4.5
        ? 'On a pale blue world, oceans calm, forests rise, and life opens its eyes.'
        : 'Humanity builds cities, science, and starships—reaching beyond the stars.';
    } else if (t < 55.0) {
      // ===== STAGE 5: THE ARCHIVE & COLLAPSE (43s .. 55s) =====
      stageLabel = 'STAGE V // THE ARCHIVE';
      const at = t - 43.0; // 0 .. 12
      const p = at / 12.0;
      this.earthGroup.visible = false;
      this.archiveGroup.visible = true;

      for (let i = 0; i < this.archiveRings.length; i++) {
        this.archiveRings[i].rotation.x += 0.008 * (i + 1) * (at > 5.0 ? 2.4 : 1.0);
        this.archiveRings[i].rotation.y -= 0.006 * (3 - i);
      }

      if (!this.firedVoice5 && at >= 4.2) {
        this.firedVoice5 = true;
        triggerVoice = 'voice_bb_stage5';
      }

      // Cosmic collapse tremor & implosion during second half of Stage 5
      const collapse = THREE.MathUtils.clamp((at - 5.5) / 5.5, 0, 1);
      const shake = collapse * 1.4;
      camera.position.set(
        Math.sin(at * 19) * shake + THREE.MathUtils.lerp(24, 0, p),
        Math.cos(at * 23) * shake + THREE.MathUtils.lerp(12, 4, p),
        THREE.MathUtils.lerp(-215, -262, p),
      );
      camera.lookAt(this.archiveGroup.position);

      // Cut to total darkness at end of Stage 5
      blackoutAlpha = THREE.MathUtils.clamp((at - 10.2) / 1.3, 0, 1);
      caption = at < 4.2
        ? 'They discovered the universe remembers—and built THE ARCHIVE before the end.'
        : '"We couldn\'t save the universe. We could only save what it remembers."';
    } else {
      // ===== STAGE 6: THE REBIRTH (55s .. 66s) =====
      stageLabel = 'STAGE VI // THE REBIRTH';
      const rt = t - 55.0; // 0 .. 11
      const p = Math.min(1, rt / 11.0);
      this.archiveGroup.visible = false;

      if (!this.firedVoice6 && rt >= 3.8) {
        this.firedVoice6 = true;
        triggerVoice = 'voice_bb_stage6';
      }
      if (!this.firedAlarm && rt >= 9.6) {
        this.firedAlarm = true;
        triggerAlarm = true;
      }

      // Brief rebirth flash
      flashAlpha = Math.max(0, 1 - rt / 0.75) * 0.75;

      // Golden Memory Signal traveling through space to Vanguard-IX
      revealSpaceWorld = rt > 1.2;
      this.signalBeam.visible = rt > 0.6 && rt < 6.8;
      if (this.signalBeam.visible) {
        (this.signalBeam.material as THREE.MeshBasicMaterial).opacity =
          Math.sin(Math.min(1, (rt - 0.6) / 6.2) * Math.PI) * 0.72;
        this.signalBeam.position.set(0, 6, THREE.MathUtils.lerp(-180, 42, Math.min(1, rt / 5.5)));
      }

      const ease = 1 - Math.pow(1 - Math.min(1, rt / 8.5), 3);
      ship.position.set(0, 6, 42);
      ship.rotation.set(0, 0, (1 - ease) * 0.14);

      camera.position.set(
        THREE.MathUtils.lerp(28, 1.8, ease),
        THREE.MathUtils.lerp(18, 7.8, ease),
        THREE.MathUtils.lerp(95, 50, ease),
      );
      camera.lookAt(ship.position);

      if (rt >= 4.2 && rt < 9.4) {
        cryoOverlayText = 'ARCHIVE MEMORY RESTORED: 01';
      }
      blackoutAlpha = rt >= 9.4 ? THREE.MathUtils.clamp((rt - 9.4) / 0.8, 0, 1) : 0;

      caption = rt < 3.8
        ? 'A new Big Bang ignites. A golden signal crosses galaxies toward an abandoned vessel...'
        : '"If you\'re hearing this... the universe has begun again."';
    }

    return {
      done: t >= this.totalDuration,
      stageLabel,
      caption,
      showTitleCard,
      titleAlpha,
      flashAlpha,
      blackoutAlpha,
      cryoOverlayText,
      revealSpaceWorld,
      triggerVoice,
      triggerHeartbeat,
      triggerAlarm,
    };
  }
}
