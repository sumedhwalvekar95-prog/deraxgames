import * as THREE from 'three';
import type { SuitCustomization, SuitDesignId, VisorStyleId } from '../types';

export interface SuitDesignDef {
  id: SuitDesignId;
  name: string;
  tagline: string;
  primary: string;
  armor: string;
  joints: string;
  accent: string;
  metal: string;
  defaultLed: string;
}

export const SUIT_DESIGNS: Record<SuitDesignId, SuitDesignDef> = {
  vanguard: {
    id: 'vanguard',
    name: 'VANGUARD MK-IX',
    tagline: 'Weathered Ceramic · Cobalt Trim · Deep-Space EVA',
    primary: '#e4eaf2',
    armor: '#c6d1e0',
    joints: '#202733',
    accent: '#1a7be0',
    metal: '#aeb8c6',
    defaultLed: '#38f0ff',
  },
  ares: {
    id: 'ares',
    name: 'ARES PATHFINDER',
    tagline: 'Mars Burnt Orange · Titanium Slate · Dust-Sealed',
    primary: '#d85b28',
    armor: '#4a525e',
    joints: '#1e2228',
    accent: '#ffb240',
    metal: '#9aa4b2',
    defaultLed: '#ffba42',
  },
  obsidian: {
    id: 'obsidian',
    name: 'OBSIDIAN STEALTH',
    tagline: 'Carbon Matte Black · Crimson Armor · Recon Spec',
    primary: '#1e222b',
    armor: '#2c313d',
    joints: '#11141a',
    accent: '#d9283e',
    metal: '#646e7d',
    defaultLed: '#ff3858',
  },
  solaris: {
    id: 'solaris',
    name: 'SOLARIS COMMAND',
    tagline: 'Pearl Titanium · Champagne Gold · Radiation Shielded',
    primary: '#ece8df',
    armor: '#d4af5a',
    joints: '#282520',
    accent: '#28b88a',
    metal: '#e5c678',
    defaultLed: '#42ffc2',
  },
  cryo: {
    id: 'cryo',
    name: 'CRYO EXPEDITION',
    tagline: 'Arctic Silver · Glacier Cyan · Sub-Zero Thermal',
    primary: '#cfe2f2',
    armor: '#7fa4c4',
    joints: '#1b2938',
    accent: '#30d8ff',
    metal: '#c8dce8',
    defaultLed: '#70f4ff',
  },
};

export const VISOR_STYLES: Record<VisorStyleId, { name: string; color: string; opacity: number; metalness: number; roughness: number }> = {
  clear: { name: 'Clear Crystal Glass', color: '#8ad4ff', opacity: 0.24, metalness: 0.14, roughness: 0.03 },
  sapphire: { name: 'Sapphire Reflective', color: '#42a8ff', opacity: 0.36, metalness: 0.38, roughness: 0.04 },
  gold: { name: 'Solar Gold Mirror', color: '#f5b841', opacity: 0.50, metalness: 0.68, roughness: 0.05 },
};

export const DEFAULT_SUIT_CUSTOMIZATION: SuitCustomization = {
  design: 'vanguard',
  visor: 'clear',
  ledColor: '#38f0ff',
};

/**
 * Upgrade the astronaut helmet visor to a crisp MeshPhysicalMaterial with clearcoat & reflections,
 * apply metallic armor/fabric weathering, and apply the chosen suit colorway & LED accent.
 */
export function applySuitCustomization(root: THREE.Object3D, config: SuitCustomization, damageFactor = 0): void {
  const design = SUIT_DESIGNS[config.design] ?? SUIT_DESIGNS.vanguard;
  const visorStyle = VISOR_STYLES[config.visor] ?? VISOR_STYLES.clear;
  const ledCol = new THREE.Color(config.ledColor || design.defaultLed);

  if (!root.userData._materialsCloned) {
    const clonedMap = new Map<THREE.Material, THREE.Material>();
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.material) return;
      const orig = obj.material as THREE.Material;
      if (clonedMap.has(orig)) {
        obj.material = clonedMap.get(orig)!;
        return;
      }
      let next: THREE.Material;
      if (orig.name === 'HelmetVisor') {
        next = new THREE.MeshPhysicalMaterial({
          name: 'HelmetVisor',
          color: new THREE.Color(visorStyle.color),
          transparent: true,
          opacity: visorStyle.opacity,
          metalness: visorStyle.metalness,
          roughness: visorStyle.roughness,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          reflectivity: 1.0,
          envMapIntensity: 2.2,
          depthWrite: false,
        });
      } else {
        next = orig.clone();
      }
      clonedMap.set(orig, next);
      obj.material = next;
    });
    root.userData._materialsCloned = true;
  }

  // Darken & roughen suit slightly based on battle/environmental damageFactor (0..1)
  const wearTint = new THREE.Color('#4a3c34');
  const wearAmt = Math.max(0, Math.min(0.45, damageFactor * 0.45));

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.material) return;
    const mat = obj.material as THREE.MeshStandardMaterial;
    switch (mat.name) {
      case 'SuitPrimary':
        mat.color.set(design.primary).lerp(wearTint, wearAmt);
        mat.roughness = Math.min(0.92, 0.58 + wearAmt * 0.6);
        break;
      case 'SuitArmor':
        mat.color.set(design.armor).lerp(wearTint, wearAmt * 0.8);
        mat.metalness = 0.52;
        mat.roughness = Math.min(0.82, 0.32 + wearAmt * 0.55);
        break;
      case 'SuitJoints':
        mat.color.set(design.joints);
        mat.roughness = 0.72;
        break;
      case 'SuitAccent':
        mat.color.set(design.accent).lerp(wearTint, wearAmt * 0.5);
        break;
      case 'SuitMetal':
        mat.color.set(design.metal);
        mat.metalness = 0.85;
        mat.roughness = Math.min(0.65, 0.24 + wearAmt * 0.45);
        break;
      case 'SuitLED':
        mat.color.copy(ledCol);
        mat.emissive.copy(ledCol);
        mat.emissiveIntensity = damageFactor > 0.65 ? 1.2 : 2.6;
        break;
      case 'HelmetVisor':
        mat.color.set(visorStyle.color);
        mat.opacity = visorStyle.opacity;
        mat.metalness = visorStyle.metalness;
        mat.roughness = Math.min(0.25, visorStyle.roughness + wearAmt * 0.2);
        break;
      default:
        break;
    }
  });
}
