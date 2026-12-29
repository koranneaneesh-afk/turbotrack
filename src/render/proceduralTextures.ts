import * as THREE from "three";
import { clamp } from "../core/math";
import { Rng, hashSeed } from "../core/rng";

export interface TextureSet {
  readonly map: THREE.CanvasTexture;
  readonly roughnessMap?: THREE.CanvasTexture;
  readonly normalMap?: THREE.CanvasTexture;
}

export function create2dContext(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  return ctx;
}

export function finishTexture(
  ctx: CanvasRenderingContext2D,
  options: { srgb?: boolean; repeat?: boolean; anisotropy?: number; wrapS?: THREE.Wrapping } = {},
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(ctx.canvas);
  texture.colorSpace = options.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  const wrap = options.repeat === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  texture.wrapS = options.wrapS ?? wrap;
  texture.wrapT = options.repeat === false ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  texture.anisotropy = options.anisotropy ?? 8;
  texture.needsUpdate = true;
  return texture;
}

/** Tileable fractal value noise in [0, 1]. */
export function tileableNoise(size: number, baseCells: number, octaves: number, seed: string): Float32Array {
  const out = new Float32Array(size * size);
  let amplitude = 1;
  let totalAmplitude = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const cells = baseCells << octave;
    if (cells > size) break;
    const rng = new Rng(hashSeed(`${seed}:${octave}`));
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
    const scale = cells / size;
    for (let y = 0; y < size; y++) {
      const gy = y * scale;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      const y1 = (y0 + 1) % cells;
      const row0 = (y0 % cells) * cells;
      const row1 = y1 * cells;
      for (let x = 0; x < size; x++) {
        const gx = x * scale;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const x1 = (x0 + 1) % cells;
        const a = grid[row0 + (x0 % cells)]!;
        const b = grid[row0 + x1]!;
        const c = grid[row1 + (x0 % cells)]!;
        const d = grid[row1 + x1]!;
        const top = a + (b - a) * sx;
        const bottom = c + (d - c) * sx;
        out[y * size + x] = out[y * size + x]! + (top + (bottom - top) * sy) * amplitude;
      }
    }
    totalAmplitude += amplitude;
    amplitude *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] = out[i]! / totalAmplitude;
  return out;
}

function heightArrayToTexture(size: number, height: Float32Array, strength: number, anisotropy: number): THREE.CanvasTexture {
  const ctx = create2dContext(size, size);
  const image = ctx.createImageData(size, size);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const o = (y * size + x) * 4;
      image.data[o] = clamp(-dx * invLen * 0.5 + 0.5, 0, 1) * 255;
      image.data[o + 1] = clamp(-dy * invLen * 0.5 + 0.5, 0, 1) * 255;
      image.data[o + 2] = clamp(invLen * 0.5 + 0.5, 0, 1) * 255;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return finishTexture(ctx, { srgb: false, anisotropy });
}

function fillNoise(
  ctx: CanvasRenderingContext2D,
  size: number,
  height: Float32Array,
  colA: readonly [number, number, number],
  colB: readonly [number, number, number],
  contrast = 1,
): void {
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const t = clamp((height[i]! - 0.5) * contrast + 0.5, 0, 1);
    const o = i * 4;
    image.data[o] = colA[0] + (colB[0] - colA[0]) * t;
    image.data[o + 1] = colA[1] + (colB[1] - colA[1]) * t;
    image.data[o + 2] = colA[2] + (colB[2] - colA[2]) * t;
    image.data[o + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

function roughnessFromHeight(size: number, height: Float32Array, low: number, high: number, bias: Float32Array | null, anisotropy: number): THREE.CanvasTexture {
  const ctx = create2dContext(size, size);
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    let r = low + (high - low) * height[i]!;
    if (bias) r += bias[i]!;
    const v = clamp(r, 0.04, 1) * 255;
    const o = i * 4;
    image.data[o] = v;
    image.data[o + 1] = v;
    image.data[o + 2] = v;
    image.data[o + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return finishTexture(ctx, { srgb: false, anisotropy });
}

/**
 * Road tile: full carriageway width (19.2 m) across the U axis and 14 m along V.
 * Lane centres at -5.4, -1.8, +1.8, +5.4 m map to U 0.22, 0.41, 0.59, 0.78; lane
 * boundaries at +-3.6 and 0 m; solid edge lines at +-7.2 m.
 */
export function createRoadTextures(anisotropy: number, seed = "meridian-road"): TextureSet {
  const width = 1024;
  const height = 2048;
  const rng = new Rng(hashSeed(seed));

  // --- Albedo ---
  const ctx = create2dContext(width, height);
  const image = ctx.createImageData(width, height);
  const coarse = tileableNoise(256, 4, 4, `${seed}:coarse`);
  const fine = tileableNoise(256, 32, 3, `${seed}:fine`);
  for (let y = 0; y < height; y++) {
    const ny = y >> 3;
    for (let x = 0; x < width; x++) {
      const nx = x >> 2;
      const c = coarse[(ny % 256) * 256 + (nx % 256)]!;
      const f = fine[((y >> 1) % 256) * 256 + ((x >> 1) % 256)]!;
      const u = x / width;
      const laneCenter = Math.abs(((u * 19.2 - 9.6 + 1.8) % 3.6) - 1.8) - 1.8;
      const wheelWear = Math.exp(-((Math.abs(laneCenter) - 1.6) ** 2) / 0.4);
      const patch = Math.sin((c * 9 + u * 14) * Math.PI) * 0.5 + 0.5;
      let r = 29 + c * 11 + f * 13 + wheelWear * -5 + patch * 3;
      let g = 30 + c * 11 + f * 13 + wheelWear * -4 + patch * 3;
      let b = 35 + c * 12 + f * 14 + wheelWear * -3 + patch * 3;
      const o = (y * width + x) * 4;
      image.data[o] = clamp(r, 0, 255);
      image.data[o + 1] = clamp(g, 0, 255);
      image.data[o + 2] = clamp(b, 0, 255);
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);

  // Aggregate speckle and repair seams.
  for (let i = 0; i < 26000; i++) {
    const x = rng.next() * width;
    const y = rng.next() * height;
    const shade = rng.range(70, 165);
    const alpha = rng.range(0.05, 0.22);
    ctx.fillStyle = `rgba(${shade},${shade + 2},${shade + 6},${alpha})`;
    const s = rng.range(1, 2.6);
    ctx.fillRect(x, y, s, s);
  }
  ctx.strokeStyle = "rgba(10,10,12,0.4)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 5; i++) {
    const y = rng.range(0, height);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(width * 0.3, y + rng.range(-18, 18), width * 0.7, y + rng.range(-18, 18), width, y + rng.range(-10, 10));
    ctx.stroke();
  }

  // Painted markings. U coordinate for an offset in metres: (offset + 9.6) / 19.2.
  const paintColor = "rgba(226,222,208,";
  const laneBoundaries = [-7.2, -3.6, 0, 3.6, 7.2];
  for (let lane = 0; lane < laneBoundaries.length; lane++) {
    const offset = laneBoundaries[lane]!;
    const cx = ((offset + 9.6) / 19.2) * width;
    const edge = lane === 0 || lane === laneBoundaries.length - 1;
    const lineW = edge ? (0.18 / 19.2) * width : (0.14 / 19.2) * width;
    if (edge) {
      ctx.fillStyle = `${paintColor}0.86)`;
      ctx.fillRect(cx - lineW * 0.5, 0, lineW, height);
      // Worn edge speckles.
      for (let i = 0; i < 420; i++) {
        ctx.fillStyle = `rgba(35,35,40,${rng.range(0.08, 0.32)})`;
        ctx.fillRect(cx - lineW * 0.5 + rng.next() * lineW, rng.next() * height, rng.range(1, 3), rng.range(2, 9));
      }
    } else {
      // 4.2 m dash, 9.8 m gap inside each 14 m tile.
      const dashH = (4.2 / 14) * height;
      ctx.fillStyle = `${paintColor}0.82)`;
      ctx.fillRect(cx - lineW * 0.5, height * 0.14, lineW, dashH);
      for (let i = 0; i < 150; i++) {
        ctx.fillStyle = `rgba(38,38,42,${rng.range(0.1, 0.35)})`;
        ctx.fillRect(cx - lineW * 0.5 + rng.next() * lineW, height * 0.14 + rng.next() * dashH, rng.range(1, 3), rng.range(2, 8));
      }
      // Faint reflection glass beads on the dash.
      for (let i = 0; i < 80; i++) {
        ctx.fillStyle = `rgba(255,250,230,${rng.range(0.15, 0.4)})`;
        ctx.fillRect(cx - lineW * 0.5 + rng.next() * lineW, height * 0.14 + rng.next() * dashH, 1, 1);
      }
    }
  }

  const map = finishTexture(ctx, { srgb: true, anisotropy });
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;

  // --- Roughness (half resolution) ---
  const rw = 512;
  const rh = 1024;
  const rctx = create2dContext(rw, rh);
  const rImage = rctx.createImageData(rw, rh);
  const coarseSmall = tileableNoise(256, 4, 4, `${seed}:coarse`);
  const fineSmall = tileableNoise(256, 32, 3, `${seed}:fine`);
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const c = coarseSmall[((y >> 2) % 256) * 256 + ((x >> 1) % 256)]!;
      const f = fineSmall[((y >> 1) % 256) * 256 + ((x >> 1) % 256)]!;
      let rough = 0.72 + c * 0.14 + f * 0.1;
      const u = x / rw;
      const wear = Math.exp(-((Math.abs(Math.abs(((u * 19.2 - 9.6 + 1.8) % 3.6) - 1.8)) - 1.6) ** 2) / 0.6);
      rough -= wear * 0.13;
      const o = (y * rw + x) * 4;
      const v = clamp(rough, 0.3, 0.98) * 255;
      rImage.data[o] = v;
      rImage.data[o + 1] = v;
      rImage.data[o + 2] = v;
      rImage.data[o + 3] = 255;
    }
  }
  rctx.putImageData(rImage, 0, 0);
  // Painted lines are smoother than asphalt.
  const laneU = [-7.2, -3.6, 0, 3.6, 7.2];
  rctx.fillStyle = "rgba(120,120,120,0.55)";
  for (const off of laneU) {
    const cx = ((off + 9.6) / 19.2) * rw;
    if (off === -7.2 || off === 7.2) rctx.fillRect(cx - 3, 0, 6, rh);
    else rctx.fillRect(cx - 3, rh * 0.14, 6, rh * 0.3);
  }
  const roughnessMap = finishTexture(rctx, { srgb: false, anisotropy });
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  // --- Normal map (tileable aggregate) ---
  const heightSize = 512;
  const h = tileableNoise(heightSize, 24, 3, `${seed}:height`);
  const h2 = tileableNoise(heightSize, 96, 2, `${seed}:heightFine`);
  for (let i = 0; i < h.length; i++) h[i] = h[i]! * 0.7 + h2[i]! * 0.3;
  const normalMap = heightArrayToTexture(heightSize, h, 2.4, anisotropy);

  return { map, roughnessMap, normalMap };
}

/** Tiling rough concrete / gravel / grass generators. */
export function createGroundTexture(
  kind: "grass" | "gravel" | "concrete",
  anisotropy: number,
): TextureSet {
  const size = 512;
  const seed = `ground-${kind}`;
  const ctx = create2dContext(size, size);
  let height: Float32Array;
  if (kind === "grass") {
    height = tileableNoise(size, 6, 5, `${seed}:a`);
    fillNoise(ctx, size, height, [22, 36, 28], [64, 82, 44], 1.7);
    const rng = new Rng(hashSeed(`${seed}:blades`));
    for (let i = 0; i < 2600; i++) {
      const x = rng.next() * size;
      const y = rng.next() * size;
      const len = rng.range(3, 11);
      const shade = rng.range(0.25, 0.95);
      ctx.strokeStyle = `rgba(${Math.round(48 + shade * 62)},${Math.round(64 + shade * 74)},${Math.round(34 + shade * 38)},0.55)`;
      ctx.lineWidth = rng.range(0.6, 1.6);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + rng.range(-4, 4), y - len);
      ctx.stroke();
    }
    // Seeded wildflower / dry patches for dusk warmth.
    for (let i = 0; i < 130; i++) {
      ctx.fillStyle = `rgba(${rng.range(120, 160) | 0},${rng.range(105, 140) | 0},${rng.range(70, 95) | 0},0.5)`;
      ctx.beginPath();
      ctx.arc(rng.next() * size, rng.next() * size, rng.range(0.6, 1.8), 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (kind === "gravel") {
    height = tileableNoise(size, 20, 4, `${seed}:a`);
    fillNoise(ctx, size, height, [52, 48, 46], [128, 114, 98], 2.2);
    const rng = new Rng(hashSeed(`${seed}:stones`));
    for (let i = 0; i < 3800; i++) {
      const x = rng.next() * size;
      const y = rng.next() * size;
      const r = rng.range(0.8, 3.4);
      const s = rng.range(60, 170) | 0;
      ctx.fillStyle = `rgba(${s},${s - 6},${s - 16},${rng.range(0.25, 0.7)})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * rng.range(0.6, 1), rng.next() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    height = tileableNoise(size, 8, 5, `${seed}:a`);
    fillNoise(ctx, size, height, [96, 94, 98], [164, 158, 152], 1.8);
    const rng = new Rng(hashSeed(`${seed}:pores`));
    for (let i = 0; i < 1500; i++) {
      ctx.fillStyle = `rgba(40,38,40,${rng.range(0.06, 0.28)})`;
      ctx.beginPath();
      ctx.arc(rng.next() * size, rng.next() * size, rng.range(0.5, 2.4), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const map = finishTexture(ctx, { srgb: true, anisotropy });
  const roughnessMap = roughnessFromHeight(size, height, kind === "grass" ? 0.78 : 0.68, 0.97, null, anisotropy);
  const normalMap = heightArrayToTexture(size, height, kind === "gravel" ? 4.2 : 2.2, anisotropy);
  return { map, roughnessMap, normalMap };
}

/** W-beam guardrail: V axis is height (0 bottom, 1 top), U tiles every 4 m. */
export function createGuardrailTextures(anisotropy: number): TextureSet {
  const w = 512;
  const h = 128;
  const ctx = create2dContext(w, h);
  const heightCtx = create2dContext(w, h);
  const image = ctx.createImageData(w, h);
  const rng = new Rng(hashSeed("guardrail"));
  const noise = tileableNoise(256, 16, 3, "guardrail-noise");
  for (let y = 0; y < h; y++) {
    const v = y / h;
    // Corrugated W profile: bright ridges, dark valleys.
    const ridge = Math.exp(-((v - 0.32) ** 2) / 0.012) + Math.exp(-((v - 0.68) ** 2) / 0.012);
    const groove = Math.exp(-((v - 0.5) ** 2) / 0.008);
    const top = Math.exp(-((v - 0.12) ** 2) / 0.004) + Math.exp(-((v - 0.88) ** 2) / 0.004);
    const profile = 0.46 + ridge * 0.36 - groove * 0.28 + top * 0.1;
    for (let x = 0; x < w; x++) {
      const n = noise[((y * 2) % 256) * 256 + ((x >> 1) % 256)]!;
      const streak = Math.sin(x * 0.21 + y * 0.05) * 0.02;
      const shade = clamp(profile + (n - 0.5) * 0.2 + streak, 0, 1);
      const o = (y * w + x) * 4;
      image.data[o] = clamp(96 + shade * 120, 0, 255);
      image.data[o + 1] = clamp(102 + shade * 124, 0, 255);
      image.data[o + 2] = clamp(112 + shade * 132, 0, 255);
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  heightCtx.putImageData(image, 0, 0);
  // Panel seams and bolts every 4 m tile.
  ctx.fillStyle = "rgba(18,18,22,0.55)";
  for (const bx of [36, w - 36]) {
    for (const by of [h * 0.32, h * 0.68]) {
      ctx.beginPath();
      ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(220,220,228,0.55)";
      ctx.beginPath();
      ctx.arc(bx - 1, by - 1, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(18,18,22,0.55)";
    }
  }
  ctx.fillStyle = "rgba(12,12,16,0.45)";
  ctx.fillRect(0, 0, 3, h);
  // Rust and grime streaks.
  for (let i = 0; i < 110; i++) {
    const x = rng.next() * w;
    const len = rng.range(8, 42);
    ctx.fillStyle = `rgba(${rng.range(70, 120) | 0},${rng.range(48, 72) | 0},${rng.range(30, 46) | 0},${rng.range(0.05, 0.22)})`;
    ctx.fillRect(x, rng.next() * h, rng.range(1, 3), len);
  }
  const map = finishTexture(ctx, { srgb: true, anisotropy });
  const roughnessMap = finishTexture(heightCtx, { srgb: false, anisotropy });
  // Height map from luminance for the normal map.
  const height = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y / h;
    const ridge = Math.exp(-((v - 0.32) ** 2) / 0.012) + Math.exp(-((v - 0.68) ** 2) / 0.012);
    const groove = Math.exp(-((v - 0.5) ** 2) / 0.008);
    for (let x = 0; x < w; x++) {
      height[y * w + x] = 0.5 + ridge * 0.4 - groove * 0.3 + (noise[((y * 2) % 256) * 256 + ((x >> 1) % 256)]! - 0.5) * 0.08 + (x % 64 < 2 ? -0.35 : 0);
    }
  }
  // Reuse tiling normal generator logic on a 256 resampled copy.
  const nsize = 256;
  const small = new Float32Array(nsize * nsize);
  for (let y = 0; y < nsize; y++) for (let x = 0; x < nsize; x++) small[y * nsize + x] = height[(y >> 1) * w + (x >> 1)]!;
  const normalMap = heightArrayToTexture(nsize, small, 4.5, anisotropy);
  return { map, roughnessMap, normalMap };
}

/** Fine metallic flake normal map for clearcoat paint. */
export function createFlakeNormalTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const ctx = create2dContext(size, size);
  const image = ctx.createImageData(size, size);
  const rng = new Rng(hashSeed("metal-flake"));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      image.data[o] = 128 + (rng.next() - 0.5) * 66;
      image.data[o + 1] = 128 + (rng.next() - 0.5) * 66;
      image.data[o + 2] = 236;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = finishTexture(ctx, { srgb: false, anisotropy });
  texture.repeat.set(14, 14);
  return texture;
}

/** Tyre tread: U wraps around the circumference, V across the section. */
export function createTyreTextures(anisotropy: number): TextureSet {
  const size = 256;
  const ctx = create2dContext(size, size);
  const image = ctx.createImageData(size, size);
  const height = new Float32Array(size * size);
  const rng = new Rng(hashSeed("tyre"));
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Circumferential grooves.
      const grooveV = Math.exp(-(((v - 0.26) / 0.035) ** 2)) + Math.exp(-(((v - 0.74) / 0.035) ** 2)) + Math.exp(-(((v - 0.5) / 0.03) ** 2)) * 0.8;
      // Angled tread blocks for the shoulder zones.
      const shoulder = Math.abs(v - 0.5) > 0.28 ? 1 : 0;
      const block = shoulder > 0 ? Math.max(0, Math.sin((u * 30 + (v > 0.5 ? 1 : -1) * v * 16) * Math.PI * 2)) : 0.75;
      const h = clamp(0.78 - grooveV * 0.72 - (shoulder > 0 ? (1 - block) * 0.32 : 0), 0.05, 1);
      height[y * size + x] = h;
      const n = 0.9 + rng.next() * 0.1;
      const base = (18 + h * 22) * n;
      const o = (y * size + x) * 4;
      image.data[o] = base;
      image.data[o + 1] = base;
      image.data[o + 2] = base + 3;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const map = finishTexture(ctx, { srgb: true, anisotropy });
  const roughnessMap = roughnessFromHeight(size, height, 0.82, 0.98, null, anisotropy);
  const normalMap = heightArrayToTexture(size, height, 5.5, anisotropy);
  return { map, roughnessMap, normalMap };
}

/** Boxy-free carbon-fibre weave texture used on trim and aero parts. */
export function createCarbonTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 128;
  const ctx = create2dContext(size, size);
  const cell = 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const even = ((x / cell + y / cell) & 1) === 0;
      const g = ctx.createLinearGradient(x, y, x + cell, y + cell);
      if (even) {
        g.addColorStop(0, "#26272c");
        g.addColorStop(0.5, "#0d0e12");
        g.addColorStop(1, "#1e1f24");
      } else {
        g.addColorStop(0, "#0c0d11");
        g.addColorStop(0.5, "#2a2b31");
        g.addColorStop(1, "#0f1014");
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, cell, cell);
    }
  }
  const texture = finishTexture(ctx, { srgb: true, anisotropy });
  texture.repeat.set(4, 4);
  return texture;
}

/** Soft radial glow for lamps, headlights and tail-light bloom sprites. */
export function createGlowTexture(inner = "rgba(255,255,255,1)", outer = "rgba(255,255,255,0)"): THREE.CanvasTexture {
  const size = 128;
  const ctx = create2dContext(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.22, "rgba(255,255,255,0.72)");
  g.addColorStop(0.55, "rgba(255,255,255,0.2)");
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return finishTexture(ctx, { srgb: false, repeat: false, anisotropy: 1 });
}

/** Elliptical light pool projected onto asphalt beneath lamps. */
export function createLightPoolTexture(): THREE.CanvasTexture {
  const size = 256;
  const ctx = create2dContext(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255,224,180,0.72)");
  g.addColorStop(0.35, "rgba(255,190,130,0.34)");
  g.addColorStop(0.72, "rgba(180,130,120,0.08)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return finishTexture(ctx, { srgb: false, repeat: false, anisotropy: 4 });
}

/** Start gantry banner. */
export function createBannerTexture(): THREE.CanvasTexture {
  // 8:1 banner matching the 19.6 m x 2.45 m gantry plane so lettering keeps its proportions.
  const w = 1536;
  const h = 192;
  const ctx = create2dContext(w, h);
  const bg = ctx.createLinearGradient(0, 0, w, 0);
  bg.addColorStop(0, "#090a13");
  bg.addColorStop(0.32, "#14102b");
  bg.addColorStop(0.62, "#1d1236");
  bg.addColorStop(0.82, "#2a1236");
  bg.addColorStop(1, "#0a0b14");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Diagonal speed stripes sweeping across the full width.
  ctx.save();
  for (let i = 0; i < 34; i++) {
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,74,110,0.13)" : "rgba(90,210,255,0.11)";
    ctx.beginPath();
    const x = i * 56 - 90;
    ctx.moveTo(x, h);
    ctx.lineTo(x + 26, h);
    ctx.lineTo(x + 26 + 118, 0);
    ctx.lineTo(x + 118, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Side blocks with chevron accents.
  ctx.fillStyle = "rgba(70,217,255,0.85)";
  {
    const x = 44;
    ctx.beginPath();
    ctx.moveTo(x, 58);
    ctx.lineTo(x + 16, 58);
    ctx.lineTo(x + 34, 96);
    ctx.lineTo(x + 16, 134);
    ctx.lineTo(x, 134);
    ctx.lineTo(x + 18, 96);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.45;
    const x2 = x - 20;
    ctx.beginPath();
    ctx.moveTo(x2, 66);
    ctx.lineTo(x2 + 12, 66);
    ctx.lineTo(x2 + 28, 96);
    ctx.lineTo(x2 + 12, 126);
    ctx.lineTo(x2, 126);
    ctx.lineTo(x2 + 16, 96);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = "rgba(255,74,110,0.85)";
  {
    const x = w - 44;
    ctx.beginPath();
    ctx.moveTo(x, 58);
    ctx.lineTo(x - 16, 58);
    ctx.lineTo(x - 34, 96);
    ctx.lineTo(x - 16, 134);
    ctx.lineTo(x, 134);
    ctx.lineTo(x - 18, 96);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.45;
    const x2 = x + 20;
    ctx.beginPath();
    ctx.moveTo(x2, 66);
    ctx.lineTo(x2 - 12, 66);
    ctx.lineTo(x2 - 28, 96);
    ctx.lineTo(x2 - 12, 126);
    ctx.lineTo(x2, 126);
    ctx.lineTo(x2 - 16, 96);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "#3fd0ff";
  ctx.shadowBlur = 26;
  ctx.fillStyle = "#f5f7ff";
  ctx.font = "800 98px 'Bahnschrift', 'Segoe UI', 'Arial Narrow', sans-serif";
  ctx.fillText("MIDNIGHT VECTOR", w / 2, h * 0.43);
  ctx.shadowColor = "#ff3d71";
  ctx.shadowBlur = 12;
  ctx.fillStyle = "#ff8aa8";
  ctx.font = "600 27px 'Bahnschrift', 'Segoe UI', sans-serif";
  ctx.letterSpacing = "14px";
  ctx.fillText("MERIDIAN PROVING LOOP", w / 2 + 7, h * 0.835);
  ctx.letterSpacing = "0px";

  // Edge rails.
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ff3d71";
  ctx.fillRect(0, 0, w, 5);
  ctx.fillStyle = "#3ad6ff";
  ctx.fillRect(0, h - 5, w, 5);
  return finishTexture(ctx, { srgb: true, repeat: false, anisotropy: 8 });
}

/** Checkered start/finish stripe strip (U across road, V across 2 rows). */
export function createCheckerTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 64;
  const ctx = create2dContext(w, h);
  ctx.fillStyle = "#e8e6df";
  ctx.fillRect(0, 0, w, h);
  const cols = 32;
  const cw = w / cols;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < cols; col++) {
      if ((row + col) % 2 === 0) {
        ctx.fillStyle = "#111116";
        ctx.fillRect(col * cw, row * (h / 2), cw, h / 2);
      }
    }
  }
  // Wear.
  const rng = new Rng(hashSeed("checker-wear"));
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(30,30,36,${rng.range(0.1, 0.45)})`;
    ctx.fillRect(rng.next() * w, rng.next() * h, rng.range(2, 12), rng.range(1, 3));
  }
  return finishTexture(ctx, { srgb: true, repeat: false, anisotropy: 8 });
}

/** Rear licence plate. */
export function createPlateTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 64;
  const ctx = create2dContext(w, h);
  ctx.fillStyle = "#f2efe6";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#1b1d24";
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, w - 6, h - 6);
  ctx.fillStyle = "#1a2a5c";
  ctx.fillRect(0, 0, 20, h);
  ctx.fillStyle = "#f2efe6";
  ctx.font = "700 17px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.save();
  ctx.translate(10, h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText("MV", 0, 6);
  ctx.restore();
  ctx.fillStyle = "#15161c";
  ctx.font = "800 40px 'Consolas', 'Courier New', monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("VANTA 98", w / 2 + 10, h / 2 + 2);
  return finishTexture(ctx, { srgb: true, repeat: false, anisotropy: 8 });
}

/** Dusk sky, equirectangular for environment lighting. */
export function createSkyEquirectTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const ctx = create2dContext(w, h);
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#070a1c");
  sky.addColorStop(0.26, "#121a3c");
  sky.addColorStop(0.43, "#33285a");
  sky.addColorStop(0.52, "#7a4162");
  sky.addColorStop(0.58, "#c8644e");
  sky.addColorStop(0.62, "#2a1f2a");
  sky.addColorStop(0.75, "#15121a");
  sky.addColorStop(1, "#08080c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Warm sun glow just above the horizon.
  const sunX = w * 0.68;
  const sunY = h * 0.555;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 190);
  glow.addColorStop(0, "rgba(255,214,164,0.95)");
  glow.addColorStop(0.12, "rgba(255,160,104,0.78)");
  glow.addColorStop(0.4, "rgba(210,96,96,0.3)");
  glow.addColorStop(1, "rgba(80,40,90,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Crescent moon high in the western sky.
  const moonX = w * 0.24;
  const moonY = h * 0.2;
  const moonGlow = ctx.createRadialGradient(moonX, moonY, 0, moonX, moonY, 46);
  moonGlow.addColorStop(0, "rgba(208,222,255,0.5)");
  moonGlow.addColorStop(1, "rgba(120,140,230,0)");
  ctx.fillStyle = moonGlow;
  ctx.fillRect(moonX - 50, moonY - 50, 100, 100);
  ctx.fillStyle = "#eff2ff";
  ctx.beginPath();
  ctx.arc(moonX, moonY, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(19,25,60,0.92)";
  ctx.beginPath();
  ctx.arc(moonX + 5, moonY - 3, 10, 0, Math.PI * 2);
  ctx.fill();

  // Stars in the darker upper half.
  const rng = new Rng(hashSeed("sky-stars"));
  for (let i = 0; i < 460; i++) {
    const x = rng.next() * w;
    const y = rng.next() * h * 0.42;
    const alpha = rng.range(0.2, 0.9);
    const r = rng.range(0.4, 1.3);
    ctx.fillStyle = `rgba(${210 + (rng.next() * 40) | 0},${218 + (rng.next() * 30) | 0},255,${alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Layered distant cloud bands catching the last light.
  for (let layer = 0; layer < 3; layer++) {
    const baseY = h * (0.36 + layer * 0.055);
    const alpha = 0.11 + layer * 0.05;
    const tint = layer === 0 ? "92,86,160" : layer === 1 ? "156,86,116" : "230,126,92";
    for (let i = 0; i < 22; i++) {
      const cx = rng.next() * w;
      const cy = baseY + rng.range(-14, 14);
      const rx = rng.range(40, 170);
      const ry = rng.range(4, 14);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rx);
      g.addColorStop(0, `rgba(${tint},${alpha})`);
      g.addColorStop(1, `rgba(${tint},0)`);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      ctx.translate(-cx, -cy);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const texture = finishTexture(ctx, { srgb: true, repeat: false, anisotropy: 1 });
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

/** Canvas helper for the HUD gauge ticks (kept here so all procedural art lives together). */
export function createAsphaltPatchTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const ctx = create2dContext(size, size);
  const height = tileableNoise(size, 12, 4, "asphalt-patch");
  fillNoise(ctx, size, height, [26, 27, 31], [64, 66, 72], 1.5);
  const rng = new Rng(hashSeed("asphalt-patch-specks"));
  for (let i = 0; i < 1800; i++) {
    const s = rng.range(70, 150) | 0;
    ctx.fillStyle = `rgba(${s},${s},${s + 4},${rng.range(0.08, 0.3)})`;
    ctx.fillRect(rng.next() * size, rng.next() * size, rng.range(1, 2.4), rng.range(1, 2.4));
  }
  return finishTexture(ctx, { srgb: true, anisotropy });
}

/** Asphalt roughness helper: returns the grayscale noise as a reusable roughness canvas. */
export function createAsphaltRoughnessTexture(anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const height = tileableNoise(size, 12, 4, "asphalt-patch");
  return roughnessFromHeight(size, height, 0.62, 0.92, null, anisotropy);
}
