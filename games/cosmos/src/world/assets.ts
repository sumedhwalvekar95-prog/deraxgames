import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface LoadedAssets {
  skyboxTex: THREE.Texture;
  envMap: THREE.Texture;
  hullTex: THREE.Texture;
  terrainTex: THREE.Texture;
  asteroidTex: THREE.Texture;
  explorerShip: THREE.Group;
  astronaut: THREE.Group;
  spaceStation: THREE.Group;
  mineralCrystal: THREE.Group;
}

function loadTex(loader: THREE.TextureLoader, url: string, repeat = 1): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        if (repeat > 1) {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(repeat, repeat);
        }
        tex.anisotropy = 4;
        resolve(tex);
      },
      undefined,
      reject,
    );
  });
}

function loadGlb(loader: GLTFLoader, url: string): Promise<THREE.Group> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        const root = gltf.scene;
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        resolve(root);
      },
      undefined,
      reject,
    );
  });
}

export async function loadAllAssets(renderer: THREE.WebGLRenderer): Promise<LoadedAssets> {
  const texLoader = new THREE.TextureLoader();
  const gltfLoader = new GLTFLoader();

  const [
    skyboxTex,
    hullTex,
    terrainTex,
    asteroidTex,
    explorerShip,
    astronaut,
    spaceStation,
    mineralCrystal,
  ] = await Promise.all([
    loadTex(texLoader, 'assets/textures/space_skybox.png', 1),
    loadTex(texLoader, 'assets/textures/hull_albedo.png', 3),
    loadTex(texLoader, 'assets/textures/alien_terrain.png', 14),
    loadTex(texLoader, 'assets/textures/asteroid_rock.png', 2),
    loadGlb(gltfLoader, 'assets/models/explorer_ship.glb'),
    loadGlb(gltfLoader, 'assets/models/astronaut.glb'),
    loadGlb(gltfLoader, 'assets/models/space_station.glb'),
    loadGlb(gltfLoader, 'assets/models/mineral_crystal.glb'),
  ]);

  skyboxTex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envMap = pmrem.fromEquirectangular(skyboxTex).texture;
  pmrem.dispose();

  return {
    skyboxTex,
    envMap,
    hullTex,
    terrainTex,
    asteroidTex,
    explorerShip,
    astronaut,
    spaceStation,
    mineralCrystal,
  };
}
