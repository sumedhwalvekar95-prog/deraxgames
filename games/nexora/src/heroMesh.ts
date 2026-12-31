import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { HeroId } from './types';
import { HEROES } from './heroes';

const contactShadowGeo = new THREE.PlaneGeometry(1.35, 1.35);
contactShadowGeo.rotateX(-Math.PI / 2);

const contactShadowMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  uniforms: { uOpacity: { value: 0.5 } },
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
      float d = length(vUv - 0.5) * 2.0;
      float alpha = (1.0 - smoothstep(0.15, 1.0, d)) * uOpacity;
      gl_FragColor = vec4(0.02, 0.04, 0.08, alpha);
    }
  `,
});

export interface CharacterRig {
  root: THREE.Group;
  model: THREE.Object3D;
  head?: THREE.Object3D;
  torso?: THREE.Object3D;
  armL?: THREE.Object3D;
  armR?: THREE.Object3D;
  legL?: THREE.Object3D;
  legR?: THREE.Object3D;
  weapon?: THREE.Object3D;
  materials: THREE.MeshStandardMaterial[];
  hpBarBg?: THREE.Mesh;
  hpBarFill?: THREE.Mesh;
  hpBarGroup?: THREE.Group;
  shieldDome?: THREE.Mesh;
  flamePlumes: THREE.Mesh[];
  walkPhase: number;
  recoil: number;
  hitFlash: number;
  reloadTilt: number;
  ultAnimTimer: number;
  setHpRatio: (ratio: number) => void;
  setStealth: (stealth: boolean) => void;
  setShieldVisible: (visible: boolean, ratio?: number) => void;
  updateAnim: (dt: number, speed: number, isAirborne: boolean, isDead: boolean, pitch: number) => void;
  getMuzzleWorldPos: (out: THREE.Vector3) => THREE.Vector3;
}

const flameConeGeo = new THREE.ConeGeometry(0.075, 0.28, 6);
flameConeGeo.translate(0, 0.14, 0);

export class ModelLibrary {
  private loader = new GLTFLoader();
  private templates = new Map<string, THREE.Group>();

  async preloadAll(): Promise<void> {
    const entries: Array<[string, string]> = [
      ['volt', HEROES.volt.modelPath],
      ['phantom', HEROES.phantom.modelPath],
      ['titan', HEROES.titan.modelPath],
      ['nova', HEROES.nova.modelPath],
      ['pyro', HEROES.pyro.modelPath],
      ['frost', HEROES.frost.modelPath],
      ['training_bot', 'assets/models/training_bot.glb'],
    ];

    await Promise.all(
      entries.map(async ([key, path]) => {
        const gltf = await this.loader.loadAsync(path);
        const scene = gltf.scene;
        scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });
        this.templates.set(key, scene);
      })
    );
  }

  /** Renders crisp 3D preview portraits of all 6 heroes into data URLs for Character Select cards. */
  public renderHeroPortraits(renderer: THREE.WebGLRenderer): Map<HeroId, string> {
    const portraits = new Map<HeroId, string>();
    const sizeW = 240;
    const sizeH = 220;

    const previewScene = new THREE.Scene();
    const previewCam = new THREE.PerspectiveCamera(36, sizeW / sizeH, 0.1, 30);
    previewCam.position.set(0.65, 1.48, 3.85);
    previewCam.lookAt(0, 1.18, 0);

    const hemi = new THREE.HemisphereLight(0x9ecaff, 0x162033, 1.8);
    const key = new THREE.DirectionalLight(0xffffff, 2.5);
    key.position.set(2.5, 4.0, 3.5);
    const rim = new THREE.DirectionalLight(0x38bdf8, 1.6);
    rim.position.set(-2.5, 2.2, -2.0);
    previewScene.add(hemi, key, rim);

    const prevSize = new THREE.Vector2();
    renderer.getSize(prevSize);
    const prevPixelRatio = renderer.getPixelRatio();
    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();

    renderer.setPixelRatio(1);
    renderer.setSize(sizeW, sizeH, false);

    const heroIds: HeroId[] = ['volt', 'phantom', 'titan', 'nova', 'pyro', 'frost'];
    for (const id of heroIds) {
      const cfg = HEROES[id];
      const rig = this.createRig(id, false, cfg.accentColor);
      // Models face -Z locally; rotate ~155 deg so they face camera at a heroic 3/4 angle
      rig.root.rotation.y = Math.PI - 0.36;
      previewScene.add(rig.root);

      rim.color.setHex(cfg.accentColor);
      renderer.setClearColor(0x0b1324, 1);
      renderer.render(previewScene, previewCam);
      portraits.set(id, renderer.domElement.toDataURL('image/png'));

      previewScene.remove(rig.root);
    }

    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    return portraits;
  }

  public createRig(key: HeroId | 'training_bot', withHpBar: boolean, accentColor = 0x38e8ff): CharacterRig {
    const tpl = this.templates.get(key);
    const root = new THREE.Group();
    const model = tpl ? tpl.clone(true) : new THREE.Group();
    const materials: THREE.MeshStandardMaterial[] = [];

    // Clone materials per instance with transparent=true pre-enabled only on stealth-capable materials
    // so opacity changes never trigger mid-game shader recompiles!
    const supportsStealth = key === 'phantom';
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const cloned = (obj.material as THREE.MeshStandardMaterial).clone();
        if (supportsStealth) {
          cloned.transparent = true;
          cloned.opacity = 1.0;
        }
        cloned.userData.baseEmissiveIntensity = cloned.emissiveIntensity;
        obj.material = cloned;
        materials.push(cloned);
      }
    });

    root.add(model);

    // Grounded Contact Shadow Decal
    const shadowDecal = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    shadowDecal.position.y = 0.025;
    root.add(shadowDecal);

    // Optional personal energy shield dome (Titan / buffs) - always in scene, toggled by scale/visible
    const shieldGeo = new THREE.SphereGeometry(1.18, 20, 14);
    const shieldMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      wireframe: false,
      side: THREE.DoubleSide,
    });
    const shieldDome = new THREE.Mesh(shieldGeo, shieldMat);
    shieldDome.position.set(0, 1.0, 0);
    shieldDome.visible = false;
    root.add(shieldDome);

    let hpBarGroup: THREE.Group | undefined;
    let hpBarBg: THREE.Mesh | undefined;
    let hpBarFill: THREE.Mesh | undefined;
    if (withHpBar) {
      hpBarGroup = new THREE.Group();
      hpBarGroup.position.set(0, 2.22, 0);
      hpBarBg = new THREE.Mesh(
        new THREE.PlaneGeometry(1.15, 0.14),
        new THREE.MeshBasicMaterial({ color: 0x0a1020, side: THREE.DoubleSide })
      );
      hpBarFill = new THREE.Mesh(
        new THREE.PlaneGeometry(1.08, 0.09),
        new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide })
      );
      hpBarFill.position.z = 0.01;
      hpBarGroup.add(hpBarBg, hpBarFill);
      root.add(hpBarGroup);
    }

    const head = model.getObjectByName('Head');
    const torso = model.getObjectByName('Torso');
    const armL = model.getObjectByName('ArmL');
    const armR = model.getObjectByName('ArmR');
    const legL = model.getObjectByName('LegL');
    const legR = model.getObjectByName('LegR');
    const weapon = model.getObjectByName('WeaponMesh');

    // Animated live flame plumes on Pyro's shoulder vents & backpack canisters
    const flamePlumes: THREE.Mesh[] = [];
    if (key === 'pyro' && torso) {
      const flameOffsets: Array<[number, number, number, number, number]> = [
        [-0.31, 0.72, 0.05, 0xff5500, 1.0],
        [0.31, 0.72, 0.05, 0xff5500, 1.0],
        [-0.12, 0.66, 0.25, 0xffaa00, 0.85],
        [0.12, 0.66, 0.25, 0xffaa00, 0.85],
      ];
      for (const [fx, fy, fz, col, sc] of flameOffsets) {
        const fMat = new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        });
        const flame = new THREE.Mesh(flameConeGeo, fMat);
        flame.position.set(fx, fy, fz);
        flame.scale.setScalar(sc);
        flame.userData.baseScale = sc;
        flame.userData.phase = Math.random() * Math.PI * 2;
        torso.add(flame);
        flamePlumes.push(flame);
      }
    }

    const rig: CharacterRig = {
      root,
      model,
      head,
      torso,
      armL,
      armR,
      legL,
      legR,
      weapon,
      materials,
      hpBarBg,
      hpBarFill,
      hpBarGroup,
      shieldDome,
      flamePlumes,
      walkPhase: 0,
      recoil: 0,
      hitFlash: 0,
      reloadTilt: 0,
      ultAnimTimer: 0,

      setHpRatio(ratio: number) {
        if (!hpBarFill) return;
        const r = THREE.MathUtils.clamp(ratio, 0, 1);
        hpBarFill.scale.x = Math.max(0.001, r);
        hpBarFill.position.x = -(1 - r) * 0.54;
        const mat = hpBarFill.material as THREE.MeshBasicMaterial;
        mat.color.setHex(r > 0.45 ? 0xf43f5e : r > 0.2 ? 0xf59e0b : 0xef4444);
      },

      setStealth(stealth: boolean) {
        for (const m of materials) {
          m.opacity = stealth ? 0.22 : 1.0;
        }
      },

      setShieldVisible(visible: boolean, ratio = 1) {
        shieldDome.visible = visible;
        if (visible) {
          const s = 0.92 + 0.08 * ratio;
          shieldDome.scale.setScalar(s);
          (shieldDome.material as THREE.MeshStandardMaterial).opacity = 0.14 + 0.18 * ratio;
        }
      },

      updateAnim(dt: number, speed: number, isAirborne: boolean, isDead: boolean, pitch: number) {
        if (rig.hitFlash > 0) {
          rig.hitFlash = Math.max(0, rig.hitFlash - dt * 6);
        }
        if (rig.ultAnimTimer > 0) {
          rig.ultAnimTimer = Math.max(0, rig.ultAnimTimer - dt);
        }

        const ultPulse = rig.ultAnimTimer > 0 ? Math.sin(rig.ultAnimTimer * 18) * 0.5 + 1.2 : 0;
        if (rig.hitFlash > 0 || rig.ultAnimTimer > 0) {
          for (const m of materials) {
            const base = (m.userData.baseEmissiveIntensity as number) || 0;
            m.emissiveIntensity = base + rig.hitFlash * 2.4 + (base > 0.2 ? ultPulse * 1.6 : 0);
          }
        } else {
          for (const m of materials) {
            const base = (m.userData.baseEmissiveIntensity as number) || 0;
            if (m.emissiveIntensity !== base) m.emissiveIntensity = base;
          }
        }

        // Flicker Pyro's live shoulder/exhaust flame plumes
        if (flamePlumes.length > 0) {
          const ultBoost = rig.ultAnimTimer > 0 ? 1.85 : 1.0;
          for (const fl of flamePlumes) {
            fl.userData.phase = (fl.userData.phase as number) + dt * (14 + speed * 0.8);
            const ph = fl.userData.phase as number;
            const bs = fl.userData.baseScale as number;
            const flickY = (0.75 + 0.45 * Math.sin(ph) + 0.2 * Math.cos(ph * 2.3)) * ultBoost;
            const flickXZ = (0.85 + 0.22 * Math.cos(ph * 1.7)) * (ultBoost > 1 ? 1.35 : 1.0);
            fl.scale.set(bs * flickXZ, bs * flickY, bs * flickXZ);
            fl.rotation.z = Math.sin(ph * 0.8) * 0.16;
          }
        }

        rig.recoil = Math.max(0, rig.recoil - dt * 10);

        if (isDead) {
          model.rotation.x = THREE.MathUtils.lerp(model.rotation.x, -Math.PI * 0.48, dt * 8);
          model.position.y = THREE.MathUtils.lerp(model.position.y, 0.25, dt * 8);
          return;
        } else {
          model.rotation.x = THREE.MathUtils.lerp(model.rotation.x, 0, dt * 12);
          model.position.y = THREE.MathUtils.lerp(model.position.y, 0, dt * 12);
        }

        const moving = speed > 0.35;
        if (moving && !isAirborne) {
          rig.walkPhase += dt * (4.8 + speed * 0.85);
        } else {
          rig.walkPhase += dt * 1.8;
        }

        const stride = moving && !isAirborne ? Math.min(1, speed / 7.5) * 0.58 : 0;
        const swing = Math.sin(rig.walkPhase) * stride;

        if (legL) legL.rotation.x = swing;
        if (legR) legR.rotation.x = -swing;

        if (torso) {
          torso.rotation.z = Math.sin(rig.walkPhase) * stride * 0.06;
          const ultArch = rig.ultAnimTimer > 0 ? Math.sin(Math.min(1, rig.ultAnimTimer) * Math.PI) * -0.26 : 0;
          torso.rotation.x = THREE.MathUtils.lerp(torso.rotation.x, ultArch, Math.min(1, dt * 14));
          torso.position.y =
            (torso.userData.baseY ?? (torso.userData.baseY = torso.position.y)) +
            Math.abs(Math.sin(rig.walkPhase)) * stride * 0.05;
        }

        if (head) {
          head.rotation.x = THREE.MathUtils.clamp(pitch * 0.55, -0.45, 0.45);
        }

        if (armL) {
          if (rig.ultAnimTimer > 0) {
            armL.rotation.x = THREE.MathUtils.lerp(armL.rotation.x, -2.1, Math.min(1, dt * 12));
            armL.rotation.z = THREE.MathUtils.lerp(armL.rotation.z, 0.75, Math.min(1, dt * 12));
          } else {
            armL.rotation.x = -0.35 - swing * 0.45;
            armL.rotation.z = THREE.MathUtils.lerp(armL.rotation.z, 0, Math.min(1, dt * 10));
          }
        }

        if (armR) {
          if (rig.ultAnimTimer > 0) {
            armR.rotation.x = THREE.MathUtils.lerp(armR.rotation.x, -1.9, Math.min(1, dt * 12));
            armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, -0.65, Math.min(1, dt * 12));
          } else {
            const aimPitch = THREE.MathUtils.clamp(pitch * 0.75, -0.65, 0.65);
            armR.rotation.x = -0.05 + aimPitch + rig.recoil * 0.28 + rig.reloadTilt * 0.55;
            armR.rotation.z = THREE.MathUtils.lerp(armR.rotation.z, 0, Math.min(1, dt * 10));
          }
        }

        if (weapon) {
          weapon.position.z = (weapon.userData.baseZ ?? (weapon.userData.baseZ = weapon.position.z)) + rig.recoil * 0.1;
        }

        if (shieldDome.visible) {
          shieldDome.rotation.y += dt * 1.2;
        }
      },

      getMuzzleWorldPos(out: THREE.Vector3): THREE.Vector3 {
        if (weapon) {
          out.set(0, 0.04, -0.55);
          weapon.localToWorld(out);
          return out;
        }
        out.set(0.32, 1.32, -0.6);
        root.localToWorld(out);
        return out;
      },
    };

    return rig;
  }
}
