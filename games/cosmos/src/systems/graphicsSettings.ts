import type { GraphicsPreset, GraphicsSettings } from '../types';

export const GRAPHICS_PRESETS: Record<GraphicsPreset, GraphicsSettings> = {
  low: {
    preset: 'low',
    textureQuality: 'low',
    shadows: 'off',
    reflections: 'low',
    bloom: 'off',
    aoFog: 'off',
    effects: 'low',
    antialias: false,
    drawDistance: 2200,
    resolutionScale: 0.75,
  },
  medium: {
    preset: 'medium',
    textureQuality: 'medium',
    shadows: 'low',
    reflections: 'medium',
    bloom: 'subtle',
    aoFog: 'low',
    effects: 'medium',
    antialias: true,
    drawDistance: 3600,
    resolutionScale: 1.0,
  },
  high: {
    preset: 'high',
    textureQuality: 'high',
    shadows: 'medium',
    reflections: 'high',
    bloom: 'high',
    aoFog: 'high',
    effects: 'high',
    antialias: true,
    drawDistance: 5200,
    resolutionScale: 1.0,
  },
  ultra: {
    preset: 'ultra',
    textureQuality: 'ultra',
    shadows: 'high',
    reflections: 'high',
    bloom: 'high',
    aoFog: 'high',
    effects: 'ultra',
    antialias: true,
    drawDistance: 7200,
    resolutionScale: 1.25,
  },
  cinematic: {
    preset: 'cinematic',
    textureQuality: 'ultra',
    shadows: 'high',
    reflections: 'high',
    bloom: 'cinematic',
    aoFog: 'cinematic',
    effects: 'ultra',
    antialias: true,
    drawDistance: 9500,
    resolutionScale: 1.5,
  },
};

export function createDefaultGraphicsSettings(): GraphicsSettings {
  const isCoarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  return { ...(isCoarse ? GRAPHICS_PRESETS.medium : GRAPHICS_PRESETS.high) };
}

export function getShadowMapSize(shadows: GraphicsSettings['shadows']): number {
  switch (shadows) {
    case 'off': return 0;
    case 'low': return 512;
    case 'medium': return 1024;
    case 'high': return 2048;
  }
}

export function getBloomParams(bloom: GraphicsSettings['bloom']): { enabled: boolean; strength: number; radius: number; threshold: number } {
  switch (bloom) {
    case 'off':
      return { enabled: false, strength: 0, radius: 0.35, threshold: 1.0 };
    case 'subtle':
      return { enabled: true, strength: 0.22, radius: 0.38, threshold: 0.9 };
    case 'high':
      return { enabled: true, strength: 0.36, radius: 0.45, threshold: 0.85 };
    case 'cinematic':
      return { enabled: true, strength: 0.52, radius: 0.55, threshold: 0.78 };
  }
}

export function getEnvironmentIntensity(reflections: GraphicsSettings['reflections']): number {
  switch (reflections) {
    case 'low': return 0.32;
    case 'medium': return 0.68;
    case 'high': return 1.12;
  }
}

export function getEffectsDensity(effects: GraphicsSettings['effects']): number {
  switch (effects) {
    case 'low': return 0.35;
    case 'medium': return 0.65;
    case 'high': return 1.0;
    case 'ultra': return 1.35;
  }
}

export function getFogScale(aoFog: GraphicsSettings['aoFog']): number {
  switch (aoFog) {
    case 'off': return 0.5;
    case 'low': return 0.8;
    case 'high': return 1.0;
    case 'cinematic': return 1.25;
  }
}
