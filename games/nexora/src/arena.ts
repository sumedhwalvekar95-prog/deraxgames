import * as THREE from 'three';

export interface BoxCollider {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  isWalkableTop?: boolean;
}

export interface RampSurface {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  startCoord: number;
  endCoord: number;
  startY: number;
  endY: number;
}

export interface CoverSpot {
  pos: THREE.Vector3;
  normal: THREE.Vector3;
}

export class ArenaWorld {
  public readonly group = new THREE.Group();
  public readonly colliders: BoxCollider[] = [];
  public readonly ramps: RampSurface[] = [];
  public readonly coverSpots: CoverSpot[] = [];
  public readonly playerSpawns: THREE.Vector3[] = [];
  public readonly enemySpawns: THREE.Vector3[] = [];
  public readonly patrolPoints: THREE.Vector3[] = [];
  public readonly trainingSpawns: Array<{ pos: THREE.Vector3; moving: boolean; range: number }> = [];
  public readonly arenaHalfSize = 36;
  public readonly textures: THREE.Texture[] = [];
  private readonly rayMeshes: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene) {
    this.group.name = 'NexoraArena';
    scene.add(this.group);
    this.buildSkyDome(scene);
    this.buildArenaGeometry();
    this.setupSpawnsAndWaypoints();
  }

  private buildSkyDome(scene: THREE.Scene): void {
    const skyGeo = new THREE.SphereGeometry(220, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color('#09132a') },
        uHorizon: { value: new THREE.Color('#1d3b66') },
        uGround: { value: new THREE.Color('#0a1020') },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(mat3(modelMatrix) * position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        varying vec3 vWorldDir;
        void main() {
          float h = clamp(vWorldDir.y, -1.0, 1.0);
          vec3 col = h >= 0.0
            ? mix(uHorizon, uZenith, pow(max(h, 1e-4), 0.52))
            : mix(uHorizon, uGround, pow(max(-h, 1e-4), 0.45));
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const skyMesh = new THREE.Mesh(skyGeo, skyMat);
    skyMesh.frustumCulled = false;
    scene.add(skyMesh);
    scene.fog = new THREE.FogExp2('#162949', 0.0085);
  }

  private buildArenaGeometry(): void {
    const texLoader = new THREE.TextureLoader();
    const floorTex = texLoader.load('assets/textures/arena_floor.png');
    floorTex.colorSpace = THREE.SRGBColorSpace;
    floorTex.wrapS = THREE.RepeatWrapping;
    floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(16, 16);
    floorTex.anisotropy = 4;

    const wallTex = texLoader.load('assets/textures/arena_wall.png');
    wallTex.colorSpace = THREE.SRGBColorSpace;
    wallTex.wrapS = THREE.RepeatWrapping;
    wallTex.wrapT = THREE.RepeatWrapping;
    wallTex.repeat.set(3, 1.5);
    wallTex.anisotropy = 4;

    this.textures.push(floorTex, wallTex);

    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.48,
      metalness: 0.35,
    });
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      roughness: 0.55,
      metalness: 0.3,
    });
    const coverMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      color: new THREE.Color('#9ab0c9'),
      roughness: 0.42,
      metalness: 0.45,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      color: new THREE.Color('#b4cce0'),
      roughness: 0.38,
      metalness: 0.48,
    });
    const neonCyan = new THREE.MeshStandardMaterial({
      color: 0x00e5ff,
      emissive: 0x00d8ff,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    const neonMagenta = new THREE.MeshStandardMaterial({
      color: 0xd946ef,
      emissive: 0xc026d3,
      emissiveIntensity: 1.7,
      roughness: 0.2,
    });
    const neonAmber = new THREE.MeshStandardMaterial({
      color: 0xff8c2b,
      emissive: 0xff7b29,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    const bldgMat = new THREE.MeshStandardMaterial({
      color: 0x131d32,
      roughness: 0.65,
      metalness: 0.35,
    });

    // Main Arena Floor
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(76, 76), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    this.rayMeshes.push(floor);

    // Center Tactical Ring Accent
    const ring = new THREE.Mesh(new THREE.RingGeometry(6.2, 6.6, 48), neonCyan);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    this.group.add(ring);

    // Glowing floor lane guides
    const laneStrips: Array<[number, number, number, number, THREE.Material]> = [
      [0, -18, 0.3, 18, neonCyan],
      [0, 18, 0.3, 18, neonMagenta],
      [-18, 0, 18, 0.3, neonCyan],
      [18, 0, 18, 0.3, neonMagenta],
    ];
    for (const [x, z, w, d, mat] of laneStrips) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(x, 0.02, z);
      this.group.add(strip);
    }

    // Perimeter Arena Walls
    const hs = this.arenaHalfSize;
    this.addSolidBox(0, 3.0, -hs - 1, hs * 2 + 4, 6.0, 2, wallMat, neonCyan);
    this.addSolidBox(0, 3.0, hs + 1, hs * 2 + 4, 6.0, 2, wallMat, neonMagenta);
    this.addSolidBox(-hs - 1, 3.0, 0, 2, 6.0, hs * 2 + 4, wallMat, neonCyan);
    this.addSolidBox(hs + 1, 3.0, 0, 2, 6.0, hs * 2 + 4, wallMat, neonMagenta);

    // Central Octagonal Energy Spire (landmark with clear sightlines around it)
    this.addSolidBox(0, 1.8, 0, 3.2, 3.6, 3.2, coverMat, neonCyan, true);
    const spireBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.65, 5.2, 8), neonCyan);
    spireBeacon.position.set(0, 5.6, 0);
    this.group.add(spireBeacon);

    // Four Mid-Court Tactical Cover Barriers (waist/chest high & full-height mix)
    const midCovers: Array<[number, number, number, number, number, THREE.Material]> = [
      [-9, -7, 4.4, 1.9, 1.3, neonCyan],
      [9, -7, 4.4, 1.9, 1.3, neonCyan],
      [-9, 7, 4.4, 1.9, 1.3, neonMagenta],
      [9, 7, 4.4, 1.9, 1.3, neonMagenta],
      // Flanking high pillars
      [-15, 0, 2.6, 4.6, 2.6, neonAmber],
      [15, 0, 2.6, 4.6, 2.6, neonAmber],
      [-7.5, -16, 4.2, 2.0, 1.4, neonCyan],
      [7.5, -16, 4.2, 2.0, 1.4, neonCyan],
      [-7.5, 16, 4.2, 2.0, 1.4, neonMagenta],
      [7.5, 16, 4.2, 2.0, 1.4, neonMagenta],
      // Corner tactical bunkers
      [-22, -18, 4.0, 2.6, 2.0, neonCyan],
      [22, -18, 4.0, 2.6, 2.0, neonCyan],
      [-22, 18, 4.0, 2.6, 2.0, neonMagenta],
      [22, 18, 4.0, 2.6, 2.0, neonMagenta],
    ];
    for (const [x, z, w, h, d, trim] of midCovers) {
      this.addSolidBox(x, h * 0.5, z, w, h, d, coverMat, trim, true);
      // Register cover spots on front/back of each barrier for AI
      this.coverSpots.push({
        pos: new THREE.Vector3(x, 0, z + d * 0.5 + 1.15),
        normal: new THREE.Vector3(0, 0, 1),
      });
      this.coverSpots.push({
        pos: new THREE.Vector3(x, 0, z - d * 0.5 - 1.15),
        normal: new THREE.Vector3(0, 0, -1),
      });
    }

    // Two Elevated Side Platforms (West & East) with Walkable Ramps
    // West platform: x in [-29, -21], z in [-8, 8], top y = 2.6
    this.addSolidBox(-25, 1.3, 0, 8, 2.6, 16, deckMat, neonCyan, true);
    this.addRamp(-25, 0, 8, 15, 2.6, 0.0, 'z', deckMat, neonCyan);
    this.addRamp(-25, 0, -8, -15, 2.6, 0.0, 'z', deckMat, neonCyan);
    // Low cover parapet on West platform
    this.addSolidBox(-21.6, 3.35, 0, 0.9, 1.5, 5.5, coverMat, neonCyan, true);

    // East platform: x in [21, 29], z in [-8, 8], top y = 2.6
    this.addSolidBox(25, 1.3, 0, 8, 2.6, 16, deckMat, neonMagenta, true);
    this.addRamp(25, 0, 8, 15, 2.6, 0.0, 'z', deckMat, neonMagenta);
    this.addRamp(25, 0, -8, -15, 2.6, 0.0, 'z', deckMat, neonMagenta);
    // Low cover parapet on East platform
    this.addSolidBox(21.6, 3.35, 0, 0.9, 1.5, 5.5, coverMat, neonMagenta, true);

    // Overhead Sci-Fi Neon Sky-Arches (non-colliding high architecture for silhouette & atmosphere)
    for (const zPos of [-22, 0, 22]) {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(74, 1.2, 1.4), bldgMat);
      arch.position.set(0, 14.5, zPos);
      this.group.add(arch);
      const archGlow = new THREE.Mesh(
        new THREE.BoxGeometry(68, 0.25, 1.5),
        zPos === 0 ? neonAmber : zPos < 0 ? neonCyan : neonMagenta
      );
      archGlow.position.set(0, 13.85, zPos);
      this.group.add(archGlow);
    }

    // Surrounding Neon-Lit Sci-Fi City Buildings (background skyline)
    const skyline: Array<[number, number, number, number, number, THREE.Material]> = [
      [-52, -48, 16, 44, 16, neonCyan],
      [-24, -56, 18, 56, 14, neonMagenta],
      [8, -58, 20, 48, 16, neonCyan],
      [42, -52, 16, 62, 16, neonAmber],
      [-56, -12, 14, 52, 18, neonMagenta],
      [-56, 26, 16, 46, 16, neonCyan],
      [56, -14, 16, 54, 18, neonCyan],
      [56, 24, 14, 42, 16, neonMagenta],
      [-46, 54, 18, 50, 16, neonAmber],
      [-10, 58, 20, 60, 16, neonCyan],
      [28, 56, 16, 48, 16, neonMagenta],
    ];
    for (const [x, z, w, h, d, trim] of skyline) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bldgMat);
      b.position.set(x, h * 0.5 - 2, z);
      this.group.add(b);
      // Glowing vertical neon strips on building facades
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.7, d + 0.3), trim);
      strip.position.set(x, h * 0.72, z);
      this.group.add(strip);
      const strip2 = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.45, d + 0.3), trim);
      strip2.position.set(x, h * 0.44, z);
      this.group.add(strip2);
    }
  }

  private addSolidBox(
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    trimMat?: THREE.Material,
    walkableTop = false
  ): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(cx, cy, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.rayMeshes.push(mesh);

    if (trimMat) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.14, d + 0.08), trimMat);
      trim.position.set(cx, cy + h * 0.5 - 0.12, cz);
      this.group.add(trim);
    }

    this.colliders.push({
      minX: cx - w * 0.5,
      maxX: cx + w * 0.5,
      minY: cy - h * 0.5,
      maxY: cy + h * 0.5,
      minZ: cz - d * 0.5,
      maxZ: cz + d * 0.5,
      isWalkableTop: walkableTop,
    });
  }

  private addRamp(
    cx: number,
    _cy: number,
    startZ: number,
    endZ: number,
    startY: number,
    endY: number,
    axis: 'z',
    mat: THREE.Material,
    trimMat: THREE.Material
  ): void {
    const width = 5.4;
    const dz = endZ - startZ;
    const dy = endY - startY;
    const len = Math.hypot(dz, dy);
    const angle = Math.atan2(dy, Math.abs(dz));
    const midZ = (startZ + endZ) * 0.5;
    const midY = (startY + endY) * 0.5;

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.35, len), mat);
    mesh.position.set(cx, midY - 0.16, midZ);
    mesh.rotation.x = dz > 0 ? -angle : angle;
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    this.group.add(mesh);
    this.rayMeshes.push(mesh);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.1, len), trimMat);
    rail.position.set(cx, midY + 0.03, midZ);
    rail.rotation.x = mesh.rotation.x;
    this.group.add(rail);

    this.ramps.push({
      minX: cx - width * 0.5,
      maxX: cx + width * 0.5,
      minZ: Math.min(startZ, endZ),
      maxZ: Math.max(startZ, endZ),
      axis,
      startCoord: startZ,
      endCoord: endZ,
      startY,
      endY,
    });
  }

  private setupSpawnsAndWaypoints(): void {
    // Player spawn with clear opening sightline down central lane toward center spire
    this.playerSpawns.push(
      new THREE.Vector3(0, 0, 26),
      new THREE.Vector3(-16, 0, 26),
      new THREE.Vector3(16, 0, 26),
      new THREE.Vector3(0, 0, -26)
    );

    this.enemySpawns.push(
      new THREE.Vector3(0, 0, -24),
      new THREE.Vector3(-18, 0, -22),
      new THREE.Vector3(18, 0, -22),
      new THREE.Vector3(-25, 2.6, 0),
      new THREE.Vector3(25, 2.6, 0),
      new THREE.Vector3(-18, 0, 12),
      new THREE.Vector3(18, 0, 12)
    );

    this.patrolPoints.push(
      new THREE.Vector3(-10, 0, -14),
      new THREE.Vector3(10, 0, -14),
      new THREE.Vector3(-10, 0, 12),
      new THREE.Vector3(10, 0, 12),
      new THREE.Vector3(-25, 2.6, 0),
      new THREE.Vector3(25, 2.6, 0),
      new THREE.Vector3(0, 0, -10),
      new THREE.Vector3(0, 0, 10)
    );

    // Training bots: 3 stationary + 3 strafing
    this.trainingSpawns.push(
      { pos: new THREE.Vector3(-6, 0, 10), moving: false, range: 0 },
      { pos: new THREE.Vector3(0, 0, 8), moving: false, range: 0 },
      { pos: new THREE.Vector3(6, 0, 10), moving: false, range: 0 },
      { pos: new THREE.Vector3(-12, 0, 2), moving: true, range: 5 },
      { pos: new THREE.Vector3(12, 0, 2), moving: true, range: 5 },
      { pos: new THREE.Vector3(0, 0, -10), moving: true, range: 7 }
    );
  }

  /** Sample walkable floor/ramp/platform height at (x, z) for an actor currently at curY. */
  public getGroundHeight(x: number, z: number, curY: number): number {
    let h = 0;

    // Check ramps
    for (const r of this.ramps) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        const coord = r.axis === 'z' ? z : x;
        const t = THREE.MathUtils.clamp((coord - r.startCoord) / (r.endCoord - r.startCoord), 0, 1);
        const ry = r.startY + (r.endY - r.startY) * t;
        if (ry <= curY + 0.9 && ry > h) {
          h = ry;
        }
      }
    }

    // Check walkable box tops
    for (const b of this.colliders) {
      if (b.isWalkableTop && x >= b.minX - 0.35 && x <= b.maxX + 0.35 && z >= b.minZ - 0.35 && z <= b.maxZ + 0.35) {
        if (curY >= b.maxY - 0.55 && b.maxY > h) {
          h = b.maxY;
        }
      }
    }

    return h;
  }

  /** Resolve horizontal cylinder collision against arena bounds & AABB obstacles. */
  public resolveHorizontalCollision(pos: THREE.Vector3, radius: number, height: number): void {
    const limit = this.arenaHalfSize - radius;
    pos.x = THREE.MathUtils.clamp(pos.x, -limit, limit);
    pos.z = THREE.MathUtils.clamp(pos.z, -limit, limit);

    const feetY = pos.y + 0.45;
    const headY = pos.y + height;

    for (const b of this.colliders) {
      // Skip if cleanly above or below collider
      if (feetY >= b.maxY || headY <= b.minY) continue;

      const closestX = THREE.MathUtils.clamp(pos.x, b.minX, b.maxX);
      const closestZ = THREE.MathUtils.clamp(pos.z, b.minZ, b.maxZ);
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          // Inside box: push out along nearest edge
          const penLeft = Math.abs(pos.x - b.minX);
          const penRight = Math.abs(b.maxX - pos.x);
          const penBack = Math.abs(pos.z - b.minZ);
          const penFront = Math.abs(b.maxZ - pos.z);
          const minPen = Math.min(penLeft, penRight, penBack, penFront);
          if (minPen === penLeft) pos.x = b.minX - radius;
          else if (minPen === penRight) pos.x = b.maxX + radius;
          else if (minPen === penBack) pos.z = b.minZ - radius;
          else pos.z = b.maxZ + radius;
        }
      }
    }
  }

  /** Fast analytical ray vs arena AABBs + ground plane for hitscan weapons, camera pull-in, and AI LOS. */
  public raycastObstacles(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number | null {
    let bestT = maxDist;
    let hit = false;

    // Ground plane y = 0
    if (dir.y < -1e-5 && origin.y > 0) {
      const tFloor = -origin.y / dir.y;
      if (tFloor > 0 && tFloor < bestT) {
        bestT = tFloor;
        hit = true;
      }
    }

    const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : 1e9;
    const invY = Math.abs(dir.y) > 1e-6 ? 1 / dir.y : 1e9;
    const invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : 1e9;

    for (const b of this.colliders) {
      const tx1 = (b.minX - origin.x) * invX;
      const tx2 = (b.maxX - origin.x) * invX;
      let tmin = Math.min(tx1, tx2);
      let tmax = Math.max(tx1, tx2);

      const ty1 = (b.minY - origin.y) * invY;
      const ty2 = (b.maxY - origin.y) * invY;
      tmin = Math.max(tmin, Math.min(ty1, ty2));
      tmax = Math.min(tmax, Math.max(ty1, ty2));

      const tz1 = (b.minZ - origin.z) * invZ;
      const tz2 = (b.maxZ - origin.z) * invZ;
      tmin = Math.max(tmin, Math.min(tz1, tz2));
      tmax = Math.min(tmax, Math.max(tz1, tz2));

      if (tmax >= Math.max(0, tmin) && tmin < bestT && tmin > 0) {
        bestT = tmin;
        hit = true;
      }
    }

    return hit ? bestT : null;
  }

  public hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const diff = new THREE.Vector3().subVectors(to, from);
    const dist = diff.length();
    if (dist < 0.05) return true;
    diff.divideScalar(dist);
    const hitDist = this.raycastObstacles(from, diff, dist - 0.15);
    return hitDist === null;
  }
}
