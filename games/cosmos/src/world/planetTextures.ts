import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import type { PlanetId } from '../types';

export interface PlanetTextureSet {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  emissive?: THREE.CanvasTexture;
  clouds?: THREE.CanvasTexture;
}

function makeSeededNoise(seedNum: number): (x: number, y: number) => number {
  let s = seedNum;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  return createNoise2D(rand);
}

function fbm(n: (x: number, y: number) => number, x: number, y: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += n(x * freq, y * freq) * amp;
    freq *= 2.05;
    amp *= 0.5;
  }
  return val;
}

/**
 * Generates seamless equirectangular PBR canvas textures (albedo, bump, optional emissive & cloud layers)
 * for any of the 8 distinct planets so planets look photorealistic from orbit with zero tiling seams.
 */
export function generatePlanetTextures(id: PlanetId, size = 512): PlanetTextureSet {
  const w = size;
  const h = size / 2;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(w, h);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(w, h);

  const needsEmissive = id === 'lava' || id === 'archive' || id === 'earth' || id === 'memory';
  let eCanvas: HTMLCanvasElement | undefined;
  let eImg: ImageData | undefined;
  if (needsEmissive) {
    eCanvas = document.createElement('canvas');
    eCanvas.width = w;
    eCanvas.height = h;
    eImg = eCanvas.getContext('2d')!.createImageData(w, h);
  }

  const seedMap: Record<PlanetId, number> = {
    earth: 1031,
    mars: 2053,
    ice: 3089,
    lava: 4127,
    memory: 5171,
    station: 6217,
    ringed: 7253,
    archive: 8291,
  };
  const n1 = makeSeededNoise(seedMap[id]);
  const n2 = makeSeededNoise(seedMap[id] + 997);

  for (let py = 0; py < h; py++) {
    const v = py / h;
    const lat = (v - 0.5) * Math.PI; // -pi/2 to pi/2
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    const polar = Math.abs(sinLat);

    for (let px = 0; px < w; px++) {
      const u = px / w;
      const lon = u * Math.PI * 2;
      // Seamless 3D-projected coordinates on unit sphere -> 2D noise domain
      const sx = Math.cos(lon) * cosLat;
      const sz = Math.sin(lon) * cosLat;
      const sy = sinLat;

      const base = fbm(n1, sx * 2.1 + sy * 0.7, sz * 2.1 - sy * 0.8, 4);
      const detail = fbm(n2, sx * 6.5 - sy * 2.2, sz * 6.5 + sy * 2.4, 3);

      let r = 128;
      let g = 128;
      let b = 128;
      let bumpVal = 128;
      let er = 0;
      let eg = 0;
      let eb = 0;

      if (id === 'earth') {
        const elev = base + detail * 0.35;
        if (polar > 0.86 + detail * 0.08) {
          r = 235; g = 242; b = 248; bumpVal = 155;
        } else if (elev < 0.04) {
          const depth = Math.max(0, Math.min(1, (elev + 0.5) * 1.8));
          r = 14 + depth * 22;
          g = 48 + depth * 64;
          b = 112 + depth * 72;
          bumpVal = 95;
        } else if (elev < 0.1) {
          r = 194; g = 182; b = 136; bumpVal = 125;
        } else if (elev < 0.42) {
          const lush = Math.min(1, (elev - 0.1) * 3.1);
          r = 38 + lush * 62;
          g = 96 + lush * 48 - polar * 25;
          b = 42 + lush * 24;
          bumpVal = 145 + lush * 55;
          // Subtle golden city lights on mid-latitude land
          if (detail > 0.48 && polar < 0.6) {
            er = 255; eg = 195; eb = 90;
          }
        } else {
          r = 128 + detail * 35;
          g = 122 + detail * 35;
          b = 118 + detail * 35;
          bumpVal = 225;
        }
      } else if (id === 'mars') {
        const elev = base + detail * 0.4;
        const crater = Math.abs(n2(sx * 9.0, sz * 9.0));
        r = 165 + elev * 58 + detail * 20;
        g = 72 + elev * 34 + detail * 12;
        b = 42 + elev * 20;
        if (polar > 0.9) {
          r = 225; g = 212; b = 205;
        }
        bumpVal = Math.max(0, Math.min(255, 130 + elev * 85 - (crater < 0.12 ? 45 : 0)));
      } else if (id === 'ice') {
        const crack = Math.abs(fbm(n2, sx * 5.2, sz * 5.2, 3));
        const glacial = base * 0.6 + detail * 0.4;
        if (crack < 0.08) {
          r = 32; g = 118; b = 175; bumpVal = 70;
        } else {
          r = 172 + glacial * 62;
          g = 215 + glacial * 38;
          b = 240 + glacial * 15;
          bumpVal = 150 + glacial * 70;
        }
      } else if (id === 'lava') {
        const fissure = Math.abs(fbm(n2, sx * 4.4 + sy * 1.3, sz * 4.4 - sy * 1.1, 4));
        if (fissure < 0.11) {
          const heat = 1 - fissure / 0.11;
          r = 255; g = 90 + heat * 145; b = 18 + heat * 50;
          er = 255; eg = 100 + heat * 140; eb = 20;
          bumpVal = 65;
        } else {
          const rock = 0.5 + base * 0.5;
          r = 38 + rock * 28;
          g = 30 + rock * 20;
          b = 32 + rock * 18;
          bumpVal = 155 + detail * 65;
        }
      } else if (id === 'memory') {
        const elev = base + detail * 0.35;
        if (elev < -0.06) {
          r = 46; g = 28; b = 88; bumpVal = 95;
        } else {
          r = 88 + elev * 72 + detail * 28;
          g = 62 + elev * 58;
          b = 132 + elev * 64;
          bumpVal = 148 + detail * 65;
          if (detail > 0.34) {
            er = 255; eg = 205; eb = 115;
          }
        }
      } else if (id === 'station') {
        // Swirled golden-teal nebula clouds beneath the orbital station
        const warp = fbm(n2, sx * 3.5, sy * 6.0 + sz * 2.5, 4) * 0.18;
        const band = Math.sin((v + warp) * Math.PI * 12);
        const band2 = Math.cos((v - warp * 0.7) * Math.PI * 7);
        r = 148 + band * 44 + band2 * 18;
        g = 128 + band * 36 + band2 * 16;
        b = 118 + band * 24 - band2 * 12;
        bumpVal = 128 + band * 24;
      } else if (id === 'ringed') {
        const elev = base + detail * 0.4;
        r = 76 + elev * 68 + polar * 35;
        g = 118 + elev * 58 + detail * 22;
        b = 142 + elev * 52;
        bumpVal = 135 + elev * 75;
      } else if (id === 'archive') {
        const vein = Math.abs(fbm(n2, sx * 5.2, sz * 5.2, 3));
        if (vein < 0.09) {
          const glow = 1 - vein / 0.09;
          r = 215 + glow * 40; g = 165 + glow * 55; b = 62 + glow * 40;
          er = 255 * glow; eg = 198 * glow; eb = 78 * glow;
          bumpVal = 80;
        } else {
          const rock = 0.5 + base * 0.5;
          r = 22 + rock * 22;
          g = 24 + rock * 22;
          b = 42 + rock * 34;
          bumpVal = 160 + detail * 68;
        }
      }

      const idx = (py * w + px) * 4;
      aImg.data[idx] = Math.max(0, Math.min(255, r));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, g));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, b));
      aImg.data[idx + 3] = 255;

      const bv = Math.max(0, Math.min(255, bumpVal));
      bImg.data[idx] = bv;
      bImg.data[idx + 1] = bv;
      bImg.data[idx + 2] = bv;
      bImg.data[idx + 3] = 255;

      if (eImg) {
        eImg.data[idx] = Math.max(0, Math.min(255, er));
        eImg.data[idx + 1] = Math.max(0, Math.min(255, eg));
        eImg.data[idx + 2] = Math.max(0, Math.min(255, eb));
        eImg.data[idx + 3] = 255;
      }
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const albedo = new THREE.CanvasTexture(albedoCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.ClampToEdgeWrapping;
  albedo.anisotropy = 4;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.ClampToEdgeWrapping;

  let emissive: THREE.CanvasTexture | undefined;
  if (eCanvas && eImg) {
    eCanvas.getContext('2d')!.putImageData(eImg, 0, 0);
    emissive = new THREE.CanvasTexture(eCanvas);
    emissive.colorSpace = THREE.SRGBColorSpace;
    emissive.wrapS = THREE.RepeatWrapping;
    emissive.wrapT = THREE.ClampToEdgeWrapping;
  }

  // Optional swirling cloud layer for atmospheric planets
  let clouds: THREE.CanvasTexture | undefined;
  if (id === 'earth' || id === 'ringed' || id === 'ice' || id === 'memory' || id === 'lava' || id === 'station') {
    const cCanvas = document.createElement('canvas');
    cCanvas.width = w;
    cCanvas.height = h;
    const cCtx = cCanvas.getContext('2d')!;
    const cImg = cCtx.createImageData(w, h);
    const cn = makeSeededNoise(seedMap[id] + 3331);
    for (let py = 0; py < h; py++) {
      const v = py / h;
      const lat = (v - 0.5) * Math.PI;
      const cosLat = Math.cos(lat);
      const sinLat = Math.sin(lat);
      for (let px = 0; px < w; px++) {
        const lon = (px / w) * Math.PI * 2;
        const sx = Math.cos(lon) * cosLat;
        const sz = Math.sin(lon) * cosLat;
        const cVal = fbm(cn, sx * 3.0 + sinLat * 1.4, sz * 3.0 - sinLat * 1.1, 4);
        const alpha = Math.max(0, Math.min(255, (cVal - 0.06) * 460));
        const idx = (py * w + px) * 4;
        cImg.data[idx] = 255;
        cImg.data[idx + 1] = 255;
        cImg.data[idx + 2] = 255;
        cImg.data[idx + 3] = alpha;
      }
    }
    cCtx.putImageData(cImg, 0, 0);
    clouds = new THREE.CanvasTexture(cCanvas);
    clouds.colorSpace = THREE.SRGBColorSpace;
    clouds.wrapS = THREE.RepeatWrapping;
    clouds.wrapT = THREE.ClampToEdgeWrapping;
  }

  return { albedo, bump, emissive, clouds };
}

/**
 * Generates a crisp radial soft-glow texture so stars, thruster sparks, nebulae, and dust
 * render as luminous smooth orbs instead of flat pixelated squares.
 */
export function createSoftGlowTexture(size = 64): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.85)');
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.28)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates a crisp sci-fi illuminated bridge console screen canvas texture.
 */
export function createConsoleScreenTexture(title: string, accentHex = '#38d0ff'): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#061222';
  ctx.fillRect(0, 0, 512, 256);

  // Subtle grid
  ctx.strokeStyle = 'rgba(56, 208, 255, 0.16)';
  ctx.lineWidth = 1;
  for (let x = 0; x < 512; x += 32) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 256); ctx.stroke();
  }
  for (let y = 0; y < 256; y += 32) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
  }

  // Header bar
  ctx.fillStyle = accentHex;
  ctx.fillRect(14, 14, 484, 30);
  ctx.fillStyle = '#040c18';
  ctx.font = 'bold 18px monospace';
  ctx.fillText(title, 26, 35);

  // Radar & telemetry waveform
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(120, 150, 68, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(120, 150, 38, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(120, 150);
  ctx.lineTo(170, 112);
  ctx.stroke();

  // Telemetry bars
  const labels = ['REACTOR', 'SHIELDS', 'NAV-LOCK', 'LIFE-SUP', 'THRUST'];
  for (let i = 0; i < labels.length; i++) {
    const y = 76 + i * 32;
    ctx.fillStyle = '#9cebff';
    ctx.font = '14px monospace';
    ctx.fillText(labels[i], 225, y + 12);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(318, y, 165, 14);
    ctx.fillStyle = i === 0 ? '#ffb240' : accentHex;
    ctx.fillRect(318, y, 110 + ((i * 23) % 52), 14);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
