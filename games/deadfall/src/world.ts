import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { LandmarkZone, PickupItem, WeatherMode, WorldCollider } from './types';

export interface CityWorld {
  group: THREE.Group;
  colliders: WorldCollider[];
  raycastMeshes: THREE.Object3D[];
  landmarks: LandmarkZone[];
  pickups: PickupItem[];
  pickupMeshes: Map<number, THREE.Object3D>;
  sunLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  fog: THREE.FogExp2;
  dayTime: number; // 0..24 hours
  weather: WeatherMode;
  rainPoints: THREE.Object3D;
  textures: THREE.Texture[];
  update(dt: number, playerPos: THREE.Vector3): void;
  setWeather(weather: WeatherMode): void;
  resolveCircleCollision(x: number, z: number, radius: number, playerY?: number): { x: number; z: number };
  getEnvLabel(): string;
}

const ARENA_HALF = 66;

export async function buildCityWorld(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  loader: GLTFLoader
): Promise<CityWorld> {
  const group = new THREE.Group();
  group.name = 'CityWorld';
  scene.add(group);

  const colliders: WorldCollider[] = [];
  const raycastMeshes: THREE.Object3D[] = [];
  const textures: THREE.Texture[] = [];

  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const texLoader = new THREE.TextureLoader();

  const loadTileTex = (url: string, rx: number, ry: number, isLinear = false): THREE.Texture => {
    const t = texLoader.load(url);
    t.colorSpace = isLinear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = maxAniso;
    textures.push(t);
    return t;
  };

  // High-resolution PBR Texture Sets (Albedo + Normal + Roughness)
  const asphaltTex = loadTileTex('assets/textures/wet_asphalt.png', 24, 24);
  const asphaltNorm = loadTileTex('assets/textures/wet_asphalt_normal.data.png', 24, 24, true);
  const asphaltRough = loadTileTex('assets/textures/wet_asphalt_roughness.data.png', 24, 24, true);

  const sidewalkTex = loadTileTex('assets/textures/sidewalk_paving.png', 12, 12);

  const facadeDarkTex = loadTileTex('assets/textures/building_facade_dark.png', 2, 4);
  const facadeDarkNorm = loadTileTex('assets/textures/building_facade_dark_normal.data.png', 2, 4, true);
  const facadeDarkRough = loadTileTex('assets/textures/building_facade_dark_roughness.data.png', 2, 4, true);

  const facadeBrickTex = loadTileTex('assets/textures/building_facade_brick.png', 2, 3);
  const facadeBrickNorm = loadTileTex('assets/textures/building_facade_brick_normal.data.png', 2, 3, true);
  const facadeBrickRough = loadTileTex('assets/textures/building_facade_brick_roughness.data.png', 2, 3, true);

  const hospitalTex = loadTileTex('assets/textures/hospital_facade.png', 3, 2);
  const hospitalNorm = loadTileTex('assets/textures/hospital_facade_normal.data.png', 3, 2, true);
  const hospitalRough = loadTileTex('assets/textures/hospital_facade_roughness.data.png', 3, 2, true);

  const concreteWideTex = loadTileTex('assets/textures/concrete_wall.png', 6, 3);
  const rustTex = loadTileTex('assets/textures/rusted_metal.png', 2, 2);

  // Equirectangular apocalyptic skybox + PMREM environment for crisp wet & metallic reflections
  const skyTex = await texLoader.loadAsync('assets/textures/sky_apocalypse.png');
  skyTex.mapping = THREE.EquirectangularReflectionMapping;
  skyTex.colorSpace = THREE.SRGBColorSpace;
  scene.background = skyTex;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromEquirectangular(skyTex);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();
  textures.push(skyTex);

  // Layered Exponential Fog (horizon-matched, always attached)
  const fog = new THREE.FogExp2(0x1b2432, 0.0138);
  scene.fog = fog;

  // Exposure-safe 3-point + atmospheric light rig (constant light count -> zero runtime recompiles)
  const hemiLight = new THREE.HemisphereLight(0x9cb8dc, 0x453e38, 1.55);
  scene.add(hemiLight);

  const isMobile = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const shadowRes = isMobile ? 1024 : 2048;

  const sunLight = new THREE.DirectionalLight(0xffd7b0, 2.5);
  sunLight.position.set(28, 42, 20);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 125;
  const d = 44;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.02;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const rimLight = new THREE.DirectionalLight(0x7ca6d8, 0.88);
  rimLight.position.set(-32, 26, -28);
  scene.add(rimLight);

  // 2 Pooled Atmospheric PointLights (warm plaza fire/lamp + pulsing police emergency beacon)
  // Together with WeaponSystem's muzzleLight + explosionLight, total PointLights = 4.
  const firePointLight = new THREE.PointLight(0xff8c38, 12, 22, 1.8);
  firePointLight.position.set(-7.5, 1.8, -11.5);
  scene.add(firePointLight);

  const beaconPointLight = new THREE.PointLight(0xff2438, 14, 24, 1.8);
  beaconPointLight.position.set(9.2, 2.2, -8.0);
  scene.add(beaconPointLight);

  // Shared PBR Materials with Normal & Roughness maps
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    normalMap: asphaltNorm,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: asphaltRough,
    roughness: 0.42, // rain-slick puddles catch bright sky & streetlight reflections
    metalness: 0.16,
    envMapIntensity: 1.45,
  });

  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    color: 0xa6acb5,
    roughness: 0.78,
    metalness: 0.06,
    envMapIntensity: 0.8,
  });

  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x7d838d,
    roughness: 0.84,
    metalness: 0.05,
  });

  const buildingConcreteMat = new THREE.MeshStandardMaterial({
    map: facadeDarkTex,
    normalMap: facadeDarkNorm,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: facadeDarkRough,
    color: 0xbac4d0,
    roughness: 0.78,
    metalness: 0.12,
    envMapIntensity: 0.9,
  });

  const buildingBrickMat = new THREE.MeshStandardMaterial({
    map: facadeBrickTex,
    normalMap: facadeBrickNorm,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: facadeBrickRough,
    color: 0xc2b2a8,
    roughness: 0.84,
    metalness: 0.08,
    envMapIntensity: 0.8,
  });

  const darkConcreteMat = new THREE.MeshStandardMaterial({
    map: concreteWideTex,
    color: 0x6f7784,
    roughness: 0.88,
    metalness: 0.08,
  });

  const hospitalMat = new THREE.MeshStandardMaterial({
    map: hospitalTex,
    normalMap: hospitalNorm,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: hospitalRough,
    color: 0xdce2e8,
    roughness: 0.76,
    metalness: 0.08,
    envMapIntensity: 0.85,
  });

  const rustMat = new THREE.MeshStandardMaterial({
    map: rustTex,
    color: 0xa89b8e,
    roughness: 0.68,
    metalness: 0.48,
    envMapIntensity: 1.0,
  });

  const hazardBarricadeCanvas = document.createElement('canvas');
  hazardBarricadeCanvas.width = 256;
  hazardBarricadeCanvas.height = 128;
  const hctx = hazardBarricadeCanvas.getContext('2d')!;
  hctx.fillStyle = '#6c727a';
  hctx.fillRect(0, 0, 256, 128);
  // Concrete noise specks
  for (let i = 0; i < 400; i++) {
    hctx.fillStyle = i % 2 === 0 ? 'rgba(30,34,40,0.22)' : 'rgba(200,206,214,0.16)';
    hctx.fillRect(Math.random() * 256, Math.random() * 128, 3, 3);
  }
  // Yellow/black diagonal hazard stripe across upper edge
  hctx.fillStyle = '#d49a2a';
  hctx.fillRect(0, 14, 256, 28);
  hctx.fillStyle = '#1b1d20';
  for (let x = -32; x < 288; x += 36) {
    hctx.beginPath();
    hctx.moveTo(x, 14);
    hctx.lineTo(x + 18, 14);
    hctx.lineTo(x + 4, 42);
    hctx.lineTo(x - 14, 42);
    hctx.closePath();
    hctx.fill();
  }
  const hazardTex = new THREE.CanvasTexture(hazardBarricadeCanvas);
  hazardTex.colorSpace = THREE.SRGBColorSpace;
  textures.push(hazardTex);

  const barricadeMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.85,
    metalness: 0.08,
  });

  const roadLineMat = new THREE.MeshStandardMaterial({
    color: 0xd9a84e,
    roughness: 0.55,
    metalness: 0.05,
  });
  const crosswalkMat = new THREE.MeshStandardMaterial({
    color: 0xc2c8d0,
    roughness: 0.62,
    metalness: 0.04,
  });
  const redEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0xff3636,
    emissive: 0xff2222,
    emissiveIntensity: 2.1,
    roughness: 0.3,
  });
  const greenEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 2.1,
    roughness: 0.3,
  });
  const amberEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0xffbe55,
    emissive: 0xff9b26,
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });
  const warmWindowMat = new THREE.MeshStandardMaterial({
    color: 0xffcf88,
    emissive: 0xffa84c,
    emissiveIntensity: 0.95,
    roughness: 0.3,
  });
  const lampPostMat = new THREE.MeshStandardMaterial({
    color: 0x353c45,
    roughness: 0.48,
    metalness: 0.78,
  });
  const metalGrateMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f36,
    roughness: 0.52,
    metalness: 0.82,
  });

  // Ground Plane (150 x 150) — wet rain-slick asphalt
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(150, 150), asphaltMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.userData.surface = 'concrete';
  group.add(ground);
  raycastMeshes.push(ground);

  // Dashed double-yellow boulevard center lines & white crosswalks
  const lineGeoNS = new THREE.PlaneGeometry(0.18, 3.6);
  const lineGeoEW = new THREE.PlaneGeometry(3.6, 0.18);
  for (let z = -56; z <= 56; z += 7.2) {
    if (Math.abs(z) < 10) continue;
    for (const offset of [-0.18, 0.18]) {
      const m = new THREE.Mesh(lineGeoNS, roadLineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(offset, 0.015, z);
      group.add(m);
    }
  }
  for (let x = -56; x <= 56; x += 7.2) {
    if (Math.abs(x) < 10) continue;
    for (const offset of [-0.18, 0.18]) {
      const m = new THREE.Mesh(lineGeoEW, roadLineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.015, offset);
      group.add(m);
    }
  }

  // Zebra crosswalk stripes around central intersection
  const stripeGeoNS = new THREE.PlaneGeometry(0.75, 2.8);
  const stripeGeoEW = new THREE.PlaneGeometry(2.8, 0.75);
  for (let s = -7.5; s <= 7.5; s += 1.65) {
    for (const zPos of [-10.2, 10.2]) {
      const st = new THREE.Mesh(stripeGeoNS, crosswalkMat);
      st.rotation.x = -Math.PI / 2;
      st.position.set(s, 0.016, zPos);
      group.add(st);
    }
    for (const xPos of [-10.2, 10.2]) {
      const st = new THREE.Mesh(stripeGeoEW, crosswalkMat);
      st.rotation.x = -Math.PI / 2;
      st.position.set(xPos, 0.016, s);
      group.add(st);
    }
  }

  // Storm drain grates along avenue curbs
  const grateGeo = new THREE.PlaneGeometry(1.1, 0.65);
  for (const [gx, gz] of [
    [-9.4, -18],
    [9.4, -18],
    [-9.4, 14],
    [9.4, 14],
  ]) {
    const g = new THREE.Mesh(grateGeo, metalGrateMat);
    g.rotation.x = -Math.PI / 2;
    g.position.set(gx, 0.018, gz);
    group.add(g);
  }

  // Helper to add solid architectural box + collider
  const addBox = (
    w: number,
    h: number,
    dLen: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    solid = true,
    castShadow = true,
    label?: string,
    surface: 'concrete' | 'metal' = 'concrete'
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, dLen), mat);
    mesh.position.set(x, y + h * 0.5, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.userData.surface = surface;
    group.add(mesh);
    raycastMeshes.push(mesh);
    if (solid) {
      colliders.push({
        minX: x - w * 0.5,
        maxX: x + w * 0.5,
        minY: y,
        maxY: y + h,
        minZ: z - dLen * 0.5,
        maxZ: z + dLen * 0.5,
        label,
      });
    }
    return mesh;
  };

  // Raised Sidewalks + Concrete Curbs in the 4 city quadrants
  const quadrants: Array<[number, number]> = [
    [-33, -33],
    [33, -33],
    [-33, 33],
    [33, 33],
  ];
  for (const [qx, qz] of quadrants) {
    addBox(46, 0.18, 46, qx, 0, qz, sidewalkMat, false, false);
    // Crisp concrete curb borders facing the avenues
    const sx = qx < 0 ? 1 : -1;
    const sz = qz < 0 ? 1 : -1;
    addBox(0.45, 0.21, 46.2, qx + sx * 23, 0, qz, curbMat, false, false);
    addBox(46.2, 0.21, 0.45, qx, 0, qz + sz * 23, curbMat, false, false);
  }

  // Perimeter Ruined Skyscrapers with rich architectural details (cornices, HVAC, fire escapes, antennas, lit windows)
  const perimeterSpecs: Array<[number, number, number, number, number, boolean]> = [
    // North skyline
    [-48, -68, 22, 34, 14, false],
    [-22, -70, 20, 44, 14, true],
    [0, -72, 18, 28, 12, false],
    [22, -70, 22, 48, 14, false],
    [48, -68, 22, 38, 14, true],
    // South skyline
    [-48, 68, 22, 32, 14, true],
    [-22, 70, 22, 40, 14, false],
    [0, 72, 18, 24, 12, true],
    [22, 70, 22, 42, 14, false],
    [48, 68, 22, 30, 14, true],
    // West skyline
    [-70, -44, 14, 42, 24, false],
    [-70, -16, 14, 30, 22, true],
    [-70, 16, 14, 38, 24, false],
    [-70, 44, 14, 34, 24, true],
    // East skyline
    [70, -44, 14, 46, 24, true],
    [70, -16, 14, 32, 22, false],
    [70, 16, 14, 40, 24, true],
    [70, 44, 14, 30, 24, false],
  ];

  const antennaBeacons: THREE.Mesh[] = [];
  for (let i = 0; i < perimeterSpecs.length; i++) {
    const [bx, bz, bw, bh, bd, useBrick] = perimeterSpecs[i];
    const bMat = useBrick ? buildingBrickMat : buildingConcreteMat;
    addBox(bw, bh, bd, bx, 0, bz, bMat, true, false);
    // Concrete roof cornice parapet
    addBox(bw + 0.7, 1.1, bd + 0.7, bx, bh - 0.3, bz, darkConcreteMat, false, false);
    // Mid-height architectural ledge
    addBox(bw + 0.5, 0.55, bd + 0.5, bx, Math.min(12, bh * 0.4), bz, darkConcreteMat, false, false);
    // Rooftop HVAC / mechanical penthouse
    addBox(bw * 0.42, 3.4, bd * 0.42, bx + bw * 0.14, bh + 0.6, bz - bd * 0.1, darkConcreteMat, false, false);
    // Water tower or radio mast on taller towers
    if (bh >= 38) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 8.5, 6), lampPostMat);
      mast.position.set(bx - bw * 0.2, bh + 5.0, bz);
      group.add(mast);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), redEmissiveMat);
      beacon.position.set(bx - bw * 0.2, bh + 9.4, bz);
      group.add(beacon);
      antennaBeacons.push(beacon);
    }
    // Sparse dimly-lit survivor / emergency windows on inner face for depth & readability
    if (i % 2 === 0) {
      const innerZ = bz < -50 ? bz + bd * 0.5 + 0.08 : bz > 50 ? bz - bd * 0.5 - 0.08 : bz;
      const innerX = bx < -50 ? bx + bw * 0.5 + 0.08 : bx > 50 ? bx - bw * 0.5 - 0.08 : bx;
      const isNS = Math.abs(bz) > 50;
      const wMesh = new THREE.Mesh(
        new THREE.BoxGeometry(isNS ? 2.2 : 0.12, 1.8, isNS ? 0.12 : 2.2),
        warmWindowMat
      );
      wMesh.position.set(
        isNS ? bx + ((i % 3) - 1) * 4.5 : innerX,
        8 + (i % 4) * 5.5,
        isNS ? innerZ : bz + ((i % 3) - 1) * 4.5
      );
      group.add(wMesh);
    }
  }

  // =========================================================================
  // LANDMARK 1: MILITARY OUTPOST / SAFEHOUSE (North-West Sector: x=-34, z=-34)
  // =========================================================================
  addBox(24, 3.2, 1.2, -34, 0, -46, darkConcreteMat, true, true, 'OutpostWall');
  addBox(1.2, 3.2, 24, -46, 0, -34, darkConcreteMat, true, true, 'OutpostWall');
  addBox(8, 2.4, 1.2, -41, 0, -22, darkConcreteMat, true, true, 'OutpostWall');
  addBox(8, 2.4, 1.2, -26, 0, -22, darkConcreteMat, true, true, 'OutpostWall');
  addBox(1.2, 2.4, 8, -22, 0, -41, darkConcreteMat, true, true, 'OutpostWall');
  // Watchtower in NW corner
  addBox(4.2, 8.5, 4.2, -42, 0, -42, rustMat, true, true, 'Watchtower', 'metal');
  addBox(5.4, 0.55, 5.4, -42, 8.5, -42, darkConcreteMat, false, false);
  // Watchtower corner guard posts + roof
  for (const [dx, dz] of [[-2.3, -2.3], [2.3, -2.3], [-2.3, 2.3], [2.3, 2.3]]) {
    addBox(0.28, 2.4, 0.28, -42 + dx, 9.0, -42 + dz, lampPostMat, false, false, undefined, 'metal');
  }
  addBox(5.6, 0.3, 5.6, -42, 11.4, -42, rustMat, false, false, undefined, 'metal');
  // Glowing green Safehouse beacon
  addBox(0.85, 0.85, 0.85, -42, 11.8, -42, greenEmissiveMat, false, false);
  // Tactical Command Bunker with roof vents
  addBox(8, 3.6, 5.5, -31, 0, -41, rustMat, true, true, 'Bunker', 'metal');
  addBox(8.4, 0.4, 5.9, -31, 3.6, -41, darkConcreteMat, false, false);

  // =========================================================================
  // LANDMARK 2: ST. JUDE ABANDONED HOSPITAL (East Sector: x=36, z=-28)
  // =========================================================================
  addBox(20, 14.5, 14, 42, 0, -34, hospitalMat, true, true, 'HospitalMain');
  // Architectural roof parapet, cornice & rooftop HVAC/helipad structure
  addBox(20.8, 0.9, 14.8, 42, 14.3, -34, darkConcreteMat, false, false);
  addBox(20.5, 0.45, 14.5, 42, 5.0, -34, darkConcreteMat, false, false);
  addBox(5.5, 2.6, 4.5, 45, 15.2, -36, rustMat, false, false, undefined, 'metal');
  // Emergency Portico overhang (walkable underneath!)
  addBox(12, 0.85, 7.2, 32, 4.2, -26, hospitalMat, false, true);
  addBox(12.2, 0.25, 0.35, 32, 4.8, -22.4, redEmissiveMat, false, false);
  addBox(0.9, 4.2, 0.9, 27, 0, -23, darkConcreteMat, true, true);
  addBox(0.9, 4.2, 0.9, 27, 0, -29, darkConcreteMat, true, true);
  // Illuminated Red Hospital Cross on front facade
  addBox(0.4, 3.6, 1.05, 31.8, 7.5, -34, redEmissiveMat, false, false);
  addBox(0.4, 1.05, 3.6, 31.8, 8.78, -34, redEmissiveMat, false, false);
  // Fire escape balcony on Hospital side
  addBox(4.2, 0.22, 1.8, 36, 7.2, -26.2, lampPostMat, false, false, undefined, 'metal');
  addBox(4.2, 0.22, 1.8, 36, 10.6, -26.2, lampPostMat, false, false, undefined, 'metal');

  // =========================================================================
  // LANDMARK 3: METRO SHOPPING MALL (South-West Sector: x=-36, z=34)
  // =========================================================================
  addBox(24, 11.5, 16, -40, 0, 38, buildingBrickMat, true, true, 'Mall');
  addBox(24.6, 0.85, 16.6, -40, 11.3, 38, darkConcreteMat, false, false);
  addBox(10, 4.8, 4, -26, 0, 34, darkConcreteMat, true, true, 'MallWing');
  // Amber neon marquee strip + broken awning overhang
  addBox(14.5, 0.65, 0.35, -38, 6.8, 29.8, amberEmissiveMat, false, false);
  addBox(16, 0.35, 2.4, -38, 4.6, 28.9, rustMat, false, false, undefined, 'metal');

  // =========================================================================
  // LANDMARK 4: DARK UNDERGROUND TUNNEL ENTRANCE (South-East Sector: x=34, z=32)
  // =========================================================================
  addBox(12, 5.2, 1.4, 34, 0, 24, darkConcreteMat, true, true, 'TunnelWall');
  addBox(12, 5.2, 1.4, 34, 0, 40, darkConcreteMat, true, true, 'TunnelWall');
  addBox(12, 1.0, 17.4, 34, 4.8, 32, darkConcreteMat, false, true);
  addBox(1.4, 5.2, 16, 40.5, 0, 32, darkConcreteMat, true, true, 'TunnelBack');
  // Portal hazard trim + dim red emergency strips inside tunnel
  addBox(0.5, 0.8, 17.6, 28.1, 4.9, 32, barricadeMat, false, false);
  addBox(8, 0.25, 0.25, 34, 4.4, 25.2, redEmissiveMat, false, false);
  addBox(8, 0.25, 0.25, 34, 4.4, 38.8, redEmissiveMat, false, false);

  // Mid-city cover barricades (Hazard-striped Jersey concrete barriers)
  const barrierPositions: Array<[number, number, number]> = [
    [-6.5, -14, 0],
    [6.5, -18, 0.2],
    [-14, 4, Math.PI * 0.5],
    [14, -4, Math.PI * 0.5],
    [4, 22, -0.15],
    [-16, -26, 0.4],
    [20, 12, -0.35],
    [-18, 18, 0.25],
  ];
  for (const [bx, bz, rot] of barrierPositions) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.15, 0.85), barricadeMat);
    b.position.set(bx, 0.575, bz);
    b.rotation.y = rot;
    b.castShadow = true;
    b.receiveShadow = true;
    b.userData.surface = 'concrete';
    group.add(b);
    raycastMeshes.push(b);
    colliders.push({
      minX: bx - 1.7,
      maxX: bx + 1.7,
      minY: 0,
      maxY: 1.2,
      minZ: bz - 1.2,
      maxZ: bz + 1.2,
      label: 'Barricade',
    });
  }

  // Contact shadow decal material for grounded vehicles & props
  const vehicleShadowGeo = new THREE.PlaneGeometry(3.4, 5.8);
  vehicleShadowGeo.rotateX(-Math.PI / 2);
  const vehicleShadowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    uniforms: { uOpacity: { value: 0.58 } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        float alpha = (1.0 - smoothstep(0.25, 1.0, d)) * uOpacity;
        gl_FragColor = vec4(0.02, 0.025, 0.04, alpha);
      }
    `,
  });

  // Load sculpted Blender .glb vehicles & supply crates in parallel
  const [carGltf, policeGltf, truckGltf, crateGltf] = await Promise.all([
    loader.loadAsync('assets/models/abandoned_car.glb'),
    loader.loadAsync('assets/models/police_car.glb'),
    loader.loadAsync('assets/models/military_truck.glb'),
    loader.loadAsync('assets/models/supply_crate.glb'),
  ]);

  const prepGltf = (root: THREE.Object3D, surface: 'metal' | 'concrete' = 'metal') => {
    root.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = true;
        c.receiveShadow = true;
        c.userData.surface = surface;
      }
    });
  };
  prepGltf(carGltf.scene, 'metal');
  prepGltf(policeGltf.scene, 'metal');
  prepGltf(truckGltf.scene, 'metal');
  prepGltf(crateGltf.scene, 'metal');

  // Place Abandoned Cars & Wrecked Police Cruisers along ruined streets (spawn sightline clear!)
  const carPlacements: Array<[number, number, number, boolean]> = [
    [-8.5, 6, 0.35, false],
    [9.2, -8, -0.45, true], // Wrecked police cruiser with pulsing emergency beacon!
    [-10.5, -24, 1.25, false],
    [11.0, 16, 0.8, false],
    [-24, 6, 1.55, false],
    [22, -16, -1.3, true], // Police cruiser near hospital
    [8.5, -42, 0.2, false],
    [-12, 38, -0.6, false],
  ];
  for (const [cx, cz, ry, isPolice] of carPlacements) {
    const car = (isPolice ? policeGltf.scene : carGltf.scene).clone(true);
    car.position.set(cx, 0, cz);
    car.rotation.y = ry;
    group.add(car);
    raycastMeshes.push(car);

    const sh = new THREE.Mesh(vehicleShadowGeo, vehicleShadowMat);
    sh.position.set(cx, 0.02, cz);
    sh.rotation.y = ry;
    group.add(sh);

    colliders.push({
      minX: cx - 1.9,
      maxX: cx + 1.9,
      minY: 0,
      maxY: 1.6,
      minZ: cz - 1.9,
      maxZ: cz + 1.9,
      label: isPolice ? 'PoliceCar' : 'AbandonedCar',
    });
  }

  // Place Military Trucks at Outpost & Hospital Checkpoints
  const truckPlacements: Array<[number, number, number]> = [
    [-33, -31, 0.45],
    [20, -28, -0.8],
  ];
  for (const [tx, tz, ry] of truckPlacements) {
    const truck = truckGltf.scene.clone(true);
    truck.position.set(tx, 0, tz);
    truck.rotation.y = ry;
    group.add(truck);
    raycastMeshes.push(truck);

    const sh = new THREE.Mesh(vehicleShadowGeo, vehicleShadowMat);
    sh.position.set(tx, 0.02, tz);
    sh.rotation.y = ry;
    sh.scale.set(1.35, 1, 1.35);
    group.add(sh);

    colliders.push({
      minX: tx - 2.6,
      maxX: tx + 2.6,
      minY: 0,
      maxY: 2.9,
      minZ: tz - 2.6,
      maxZ: tz + 2.6,
      label: 'MilitaryTruck',
    });
  }

  // Street Debris: Rusted Oil Barrels (some burning!) & Rubble Piles
  const barrelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.98, 12);
  const fireFlames: THREE.Mesh[] = [];
  const fireMat = new THREE.MeshBasicMaterial({
    color: 0xff8c2b,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const flameGeo = new THREE.ConeGeometry(0.28, 0.72, 6);

  const barrelSpots: Array<[number, number, boolean]> = [
    [-7.5, -11.5, true], // Burning barrel near central barricade
    [8.2, -16.5, false],
    [-12.2, 2.5, false],
    [12.5, -2.0, false],
    [-23.5, -23.5, true], // Burning barrel at Outpost entrance
    [25.5, -21.5, false],
  ];
  for (const [bx, bz, burning] of barrelSpots) {
    const barrel = new THREE.Mesh(barrelGeo, rustMat);
    barrel.position.set(bx, 0.49, bz);
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    barrel.userData.surface = 'metal';
    group.add(barrel);
    raycastMeshes.push(barrel);
    if (burning) {
      const f1 = new THREE.Mesh(flameGeo, fireMat);
      f1.position.set(bx, 1.24, bz);
      group.add(f1);
      fireFlames.push(f1);
    }
  }

  // Concrete rubble chunks along sidewalk edges (non-blocking visual enrichment)
  const rubbleGeo = new THREE.DodecahedronGeometry(0.32, 0);
  const rubbleCoords: Array<[number, number, number]> = [
    [-10.2, -12, 1.1], [-10.8, -12.6, 0.7], [10.4, -20, 1.0], [10.9, -20.5, 0.6],
    [-11.0, 12, 0.9], [10.6, 8, 1.2], [-20, -10.4, 0.85], [18, 10.6, 1.0],
    [-10.5, -34, 1.15], [10.5, 28, 0.9],
  ];
  for (const [rx, rz, sc] of rubbleCoords) {
    const r = new THREE.Mesh(rubbleGeo, darkConcreteMat);
    r.position.set(rx, 0.16 * sc, rz);
    r.scale.set(sc * 1.25, sc * 0.65, sc);
    r.rotation.set(rx, rz, rx + rz);
    r.receiveShadow = true;
    group.add(r);
  }

  // Streetlights with emissive bulbs + soft Fresnel-faded volumetric light cones
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 6.8, 8);
  const armGeo = new THREE.BoxGeometry(1.85, 0.14, 0.14);
  const bulbGeo = new THREE.BoxGeometry(0.58, 0.18, 0.34);
  const coneGeo = new THREE.ConeGeometry(2.5, 6.2, 16, 1, true);
  const lampConeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xffb55a) },
      uOpacity: { value: 0.11 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        float edgeFade = pow(abs(dot(vNormalV, vViewDir)), 1.7);
        float vertFade = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        float alpha = edgeFade * vertFade * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const flickeringBulbs: THREE.Mesh[] = [];
  const lampCoords: Array<[number, number, number]> = [
    [-11, -30, 1],
    [11, -30, -1],
    [-11, -6, 1],
    [11, -6, -1],
    [-11, 22, 1],
    [11, 22, -1],
  ];
  for (const [lx, lz, dir] of lampCoords) {
    const pole = new THREE.Mesh(poleGeo, lampPostMat);
    pole.position.set(lx, 3.4, lz);
    group.add(pole);
    const arm = new THREE.Mesh(armGeo, lampPostMat);
    arm.position.set(lx + dir * 0.85, 6.7, lz);
    group.add(arm);
    const bulb = new THREE.Mesh(bulbGeo, amberEmissiveMat);
    bulb.position.set(lx + dir * 1.55, 6.56, lz);
    group.add(bulb);
    flickeringBulbs.push(bulb);

    const cone = new THREE.Mesh(coneGeo, lampConeMat);
    cone.position.set(lx + dir * 1.55, 3.45, lz);
    group.add(cone);
  }

  // Interactive Supply Crates (Ammo, Health, Weapon Upgrades)
  const pickups: PickupItem[] = [
    { id: 1, type: 'ammo', x: -34, z: -28, active: true, respawnTimer: 0 },
    { id: 2, type: 'health', x: 26, z: -26, active: true, respawnTimer: 0 },
    { id: 3, type: 'upgrade', x: -25, z: 26, active: true, respawnTimer: 0 },
    { id: 4, type: 'ammo', x: 31, z: 32, active: true, respawnTimer: 0 },
    { id: 5, type: 'health', x: -3, z: -12, active: true, respawnTimer: 0 },
    { id: 6, type: 'ammo', x: 4, z: 16, active: true, respawnTimer: 0 },
  ];
  const pickupMeshes = new Map<number, THREE.Object3D>();
  for (const p of pickups) {
    const holder = new THREE.Group();
    const crate = crateGltf.scene.clone(true);
    holder.add(crate);
    const beaconColor =
      p.type === 'health' ? 0x22c55e : p.type === 'upgrade' ? 0x38bdf8 : 0xf59e0b;
    const beaconMat = new THREE.MeshStandardMaterial({
      color: beaconColor,
      emissive: beaconColor,
      emissiveIntensity: 2.2,
      roughness: 0.25,
    });
    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), beaconMat);
    beacon.position.y = 1.15;
    beacon.name = 'Beacon';
    holder.add(beacon);

    holder.position.set(p.x, 0, p.z);
    group.add(holder);
    pickupMeshes.set(p.id, holder);
  }

  // Landmarks for Minimap & Story Mode Objectives
  const landmarks: LandmarkZone[] = [
    { id: 'outpost', name: 'Military Outpost', x: -34, z: -34, radius: 11, color: '#22c55e' },
    { id: 'hospital', name: 'St. Jude Hospital', x: 28, z: -26, radius: 11, color: '#ef4444' },
    { id: 'tunnel', name: 'Metro Tunnel', x: 32, z: 32, radius: 10, color: '#f59e0b' },
    { id: 'mall', name: 'Metro Mall', x: -28, z: 28, radius: 11, color: '#38bdf8' },
  ];

  // =========================================================================
  // UPGRADED RAIN SYSTEM: Angled Thin Rain Streaks (LineSegments) + Ground Splash Ripples
  // =========================================================================
  const RAIN_COUNT = isMobile ? 1100 : 1900;
  const rainPositions = new Float32Array(RAIN_COUNT * 2 * 3);
  const rainSeeds = new Float32Array(RAIN_COUNT * 3); // x, y, z
  for (let i = 0; i < RAIN_COUNT; i++) {
    const rx = (Math.random() - 0.5) * 58;
    const ry = Math.random() * 24;
    const rz = (Math.random() - 0.5) * 58;
    rainSeeds[i * 3] = rx;
    rainSeeds[i * 3 + 1] = ry;
    rainSeeds[i * 3 + 2] = rz;
    const vIdx = i * 6;
    rainPositions[vIdx] = rx;
    rainPositions[vIdx + 1] = ry;
    rainPositions[vIdx + 2] = rz;
    rainPositions[vIdx + 3] = rx - 0.14;
    rainPositions[vIdx + 4] = ry - 0.85;
    rainPositions[vIdx + 5] = rz;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xc2ddf5,
    transparent: true,
    opacity: 0.30,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  scene.add(rainLines);

  // Subtle Ground Rain Splash Ripples on wet asphalt (pooled rings)
  const SPLASH_COUNT = isMobile ? 24 : 40;
  const splashGeo = new THREE.RingGeometry(0.085, 0.105, 14);
  splashGeo.rotateX(-Math.PI / 2);
  const splashMat = new THREE.MeshBasicMaterial({
    color: 0x9ec8ea,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const splashes: Array<{ mesh: THREE.Mesh; life: number; maxLife: number }> = [];
  for (let i = 0; i < SPLASH_COUNT; i++) {
    const m = new THREE.Mesh(splashGeo, splashMat);
    m.position.set((Math.random() - 0.5) * 28, 0.025, (Math.random() - 0.5) * 28);
    scene.add(m);
    splashes.push({ mesh: m, life: Math.random() * 0.45, maxLife: 0.35 + Math.random() * 0.25 });
  }

  let weather: WeatherMode = 'storm';
  let dayTime = 20.5;
  let lightningTimer = 7.0;
  let lightningFlash = 0;
  let animTime = 0;

  const setWeather = (w: WeatherMode) => {
    weather = w;
    if (w === 'storm') {
      rainMat.color.setHex(0xc2ddf5);
      rainMat.opacity = 0.34;
      asphaltMat.roughness = 0.38;
      fog.density = 0.0132;
    } else if (w === 'ash') {
      rainMat.color.setHex(0xdcb898);
      rainMat.opacity = 0.28;
      asphaltMat.roughness = 0.68;
      fog.density = 0.0185;
    } else {
      rainMat.opacity = 0.0;
      asphaltMat.roughness = 0.55;
      fog.density = 0.0102;
    }
  };

  const update = (dt: number, playerPos: THREE.Vector3) => {
    animTime += dt;
    dayTime = (dayTime + dt * 0.10) % 24;

    const sunAngle = ((dayTime - 6) / 24) * Math.PI * 2;
    const sunElev = Math.sin(sunAngle);
    const daylight = Math.max(0, Math.min(1, sunElev * 0.5 + 0.5));

    // Keep shadow frustum centered on player for crisp shadows everywhere
    const sunDist = 42;
    const sx = Math.cos(sunAngle) * sunDist;
    const sy = Math.max(18, Math.abs(sunElev) * sunDist + 14);
    const sz = 22;
    sunLight.position.set(playerPos.x + sx, sy, playerPos.z + sz);
    sunLight.target.position.set(playerPos.x, 0, playerPos.z);
    sunLight.target.updateMatrixWorld();

    // Lightning flash in storm weather
    if (weather === 'storm') {
      lightningTimer -= dt;
      if (lightningTimer <= 0) {
        lightningFlash = 1.0;
        lightningTimer = 9 + Math.random() * 14;
      }
      if (lightningFlash > 0) {
        lightningFlash = Math.max(0, lightningFlash - dt * 4.5);
      }
    } else {
      lightningFlash = 0;
    }

    // Exposure-safe dynamic lighting (rich & atmospheric without crushing shadows to black)
    hemiLight.intensity = 1.18 + daylight * 0.72 + lightningFlash * 0.85;
    sunLight.intensity = 1.95 + daylight * 1.25 + lightningFlash * 1.5;
    if (daylight > 0.45) {
      sunLight.color.setHex(0xffd9b3);
      fog.color.setHex(weather === 'ash' ? 0x3f342d : 0x2f3b4b);
    } else {
      sunLight.color.setHex(0x95b8e2);
      fog.color.setHex(weather === 'ash' ? 0x2b241f : 0x18212e);
    }

    // Flickering burning barrel fire + warm point light
    const fireFlicker = 1.0 + Math.sin(animTime * 15) * 0.18 + Math.sin(animTime * 27) * 0.10;
    firePointLight.intensity = 11.5 * fireFlicker;
    for (let i = 0; i < fireFlames.length; i++) {
      const f = fireFlames[i];
      f.scale.set(
        0.92 + Math.sin(animTime * 14 + i) * 0.14,
        0.88 + Math.sin(animTime * 19 + i * 2) * 0.24,
        0.92 + Math.cos(animTime * 13 + i) * 0.14
      );
    }

    // Alternating red/blue police emergency beacon light
    const isRedPhase = Math.sin(animTime * 6.5) > 0;
    beaconPointLight.color.setHex(isRedPhase ? 0xff2233 : 0x2277ff);
    beaconPointLight.intensity = 12 + Math.abs(Math.sin(animTime * 6.5)) * 10;

    // Subtle streetlight bulb flicker
    if (flickeringBulbs.length > 0) {
      const pulse = 1.9 + Math.sin(animTime * 11) * 0.25;
      amberEmissiveMat.emissiveIntensity = pulse;
    }

    // Blinking rooftop aviation beacons
    const blinkOn = Math.sin(animTime * 2.4) > 0.15;
    for (const b of antennaBeacons) {
      b.scale.setScalar(blinkOn ? 1.0 : 0.45);
    }

    // Animate pickup beacons & respawns
    for (const p of pickups) {
      const holder = pickupMeshes.get(p.id);
      if (!holder) continue;
      if (!p.active) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) p.active = true;
      }
      holder.visible = p.active;
      if (p.active) {
        const b = holder.getObjectByName('Beacon');
        if (b) {
          b.rotation.y = animTime * 2.2 + p.id;
          b.position.y = 1.12 + Math.sin(animTime * 3.2 + p.id) * 0.14;
        }
      }
    }

    // Update angled rain streaks & ground splash ripples
    if (weather !== 'night') {
      const posAttr = rainGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const isStorm = weather === 'storm';
      const fallSpeed = isStorm ? 27.0 : 2.6;
      const driftX = isStorm ? -3.8 : Math.sin(animTime * 0.8) * 1.2;
      const streakLenY = isStorm ? 0.92 : 0.16;
      const streakLenX = isStorm ? -0.14 : 0.05;

      for (let i = 0; i < RAIN_COUNT; i++) {
        const sIdx = i * 3;
        let rx = rainSeeds[sIdx] + driftX * dt;
        let ry = rainSeeds[sIdx + 1] - fallSpeed * dt;
        let rz = rainSeeds[sIdx + 2];

        if (ry < 0) {
          rx = playerPos.x + (Math.random() - 0.5) * 56;
          ry = 20 + Math.random() * 6;
          rz = playerPos.z + (Math.random() - 0.5) * 56;
        }
        const dx = rx - playerPos.x;
        const dz = rz - playerPos.z;
        if (dx > 29) rx -= 58;
        else if (dx < -29) rx += 58;
        if (dz > 29) rz -= 58;
        else if (dz < -29) rz += 58;

        rainSeeds[sIdx] = rx;
        rainSeeds[sIdx + 1] = ry;
        rainSeeds[sIdx + 2] = rz;

        const vIdx = i * 6;
        arr[vIdx] = rx;
        arr[vIdx + 1] = ry;
        arr[vIdx + 2] = rz;
        arr[vIdx + 3] = rx + streakLenX;
        arr[vIdx + 4] = ry - streakLenY;
        arr[vIdx + 5] = rz;
      }
      posAttr.needsUpdate = true;

      // Ground rain splash ripples (only visible in storm)
      for (let i = 0; i < splashes.length; i++) {
        const sp = splashes[i];
        sp.mesh.visible = isStorm;
        if (!isStorm) continue;
        sp.life -= dt;
        if (sp.life <= 0) {
          sp.life = sp.maxLife;
          sp.mesh.position.set(
            playerPos.x + (Math.random() - 0.5) * 26,
            0.025,
            playerPos.z + (Math.random() - 0.5) * 26
          );
        }
        const prog = 1 - sp.life / sp.maxLife;
        const sc = 0.5 + prog * 2.4;
        sp.mesh.scale.setScalar(sc);
      }
    } else {
      for (const sp of splashes) sp.mesh.visible = false;
    }
  };

  const resolveCircleCollision = (x: number, z: number, radius: number): { x: number; z: number } => {
    let rx = Math.max(-ARENA_HALF + radius, Math.min(ARENA_HALF - radius, x));
    let rz = Math.max(-ARENA_HALF + radius, Math.min(ARENA_HALF - radius, z));

    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < colliders.length; i++) {
        const c = colliders[i];
        const closestX = Math.max(c.minX, Math.min(rx, c.maxX));
        const closestZ = Math.max(c.minZ, Math.min(rz, c.maxZ));
        const dx = rx - closestX;
        const dz = rz - closestZ;
        const distSq = dx * dx + dz * dz;
        if (distSq < radius * radius) {
          const dist = Math.sqrt(distSq);
          if (dist > 1e-5) {
            const push = radius - dist;
            rx += (dx / dist) * push;
            rz += (dz / dist) * push;
          } else {
            const dL = Math.abs(rx - c.minX);
            const dR = Math.abs(c.maxX - rx);
            const dT = Math.abs(rz - c.minZ);
            const dB = Math.abs(c.maxZ - rz);
            const m = Math.min(dL, dR, dT, dB);
            if (m === dL) rx = c.minX - radius;
            else if (m === dR) rx = c.maxX + radius;
            else if (m === dT) rz = c.minZ - radius;
            else rz = c.maxZ + radius;
          }
        }
      }
    }
    return { x: rx, z: rz };
  };

  const getEnvLabel = (): string => {
    const hrs = Math.floor(dayTime);
    const mins = Math.floor((dayTime - hrs) * 60);
    const hh = hrs.toString().padStart(2, '0');
    const mm = mins.toString().padStart(2, '0');
    const wName = weather === 'storm' ? 'STORM' : weather === 'ash' ? 'ASH FOG' : 'NIGHT';
    return `${hh}:${mm} · ${wName}`;
  };

  return {
    group,
    colliders,
    raycastMeshes,
    landmarks,
    pickups,
    pickupMeshes,
    sunLight,
    rimLight,
    hemiLight,
    fog,
    dayTime,
    weather,
    rainPoints: rainLines,
    textures,
    update,
    setWeather,
    resolveCircleCollision,
    getEnvLabel,
  };
}
