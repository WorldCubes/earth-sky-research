// EARTH SKY Studio v0.02 — Deterministic 3D Noise Atlas (ES-025), Weather Field,
// Max-Density Mip Pyramid (ES-003), and Conservative Periodic 2D SDF Builder (ES-002).
// Pure JS (zero external deps, runs in both WebGL2 browser and Node verification).

export const WEATHER_WORLD_SIZE = 44.0;
export const SDF_MAX_WORLD = 16.0;

export function mulberry32(seed) {
  let a = (seed | 0) >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashInt3(ix, iy, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647) + Math.imul(seed | 0, 1274126177);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hashInt2(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed | 0, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fade(t) { return t * t * (3 - 2 * t); }
function lerp(a, b, t) { return a + (b - a) * t; }
function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
function mod(a, m) { const r = a % m; return r < 0 ? r + m : r; }

export function periodicValueNoise3D(x, y, z, period, seed) {
  const px = x * period, py = y * period, pz = z * period;
  const x0 = Math.floor(px), y0 = Math.floor(py), z0 = Math.floor(pz);
  const fx = fade(px - x0), fy = fade(py - y0), fz = fade(pz - z0);
  const ix0 = mod(x0, period), ix1 = mod(x0 + 1, period);
  const iy0 = mod(y0, period), iy1 = mod(y0 + 1, period);
  const iz0 = mod(z0, period), iz1 = mod(z0 + 1, period);

  const c000 = hashInt3(ix0, iy0, iz0, seed), c100 = hashInt3(ix1, iy0, iz0, seed);
  const c010 = hashInt3(ix0, iy1, iz0, seed), c110 = hashInt3(ix1, iy1, iz0, seed);
  const c001 = hashInt3(ix0, iy0, iz1, seed), c101 = hashInt3(ix1, iy0, iz1, seed);
  const c011 = hashInt3(ix0, iy1, iz1, seed), c111 = hashInt3(ix1, iy1, iz1, seed);

  const x00 = lerp(c000, c100, fx), x10 = lerp(c010, c110, fx);
  const x01 = lerp(c001, c101, fx), x11 = lerp(c011, c111, fx);
  return lerp(lerp(x00, x10, fy), lerp(x01, x11, fy), fz);
}

export function periodicValueNoise2D(x, y, period, seed) {
  const px = x * period, py = y * period;
  const x0 = Math.floor(px), y0 = Math.floor(py);
  const fx = fade(px - x0), fy = fade(py - y0);
  const ix0 = mod(x0, period), ix1 = mod(x0 + 1, period);
  const iy0 = mod(y0, period), iy1 = mod(y0 + 1, period);
  const a = hashInt2(ix0, iy0, seed), b = hashInt2(ix1, iy0, seed);
  const c = hashInt2(ix0, iy1, seed), d = hashInt2(ix1, iy1, seed);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

// Precompute periodic Worley feature points for fast O(N^3) inverted F1 generation
function makeWorleyGrid3D(cells, seed) {
  const rng = mulberry32(seed);
  const total = cells * cells * cells;
  const pts = new Float32Array(total * 3);
  for (let i = 0; i < total; i++) {
    pts[i * 3 + 0] = rng();
    pts[i * 3 + 1] = rng();
    pts[i * 3 + 2] = rng();
  }
  return pts;
}

function worleyInv3D(x, y, z, cells, pts) {
  const px = x * cells, py = y * cells, pz = z * cells;
  const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
  const fx = px - ix, fy = py - iy, fz = pz - iz;
  let minD2 = 1e9;
  for (let dz = -1; dz <= 1; dz++) {
    const nz = mod(iz + dz, cells);
    for (let dy = -1; dy <= 1; dy++) {
      const ny = mod(iy + dy, cells);
      const baseYZ = (nz * cells + ny) * cells;
      for (let dx = -1; dx <= 1; dx++) {
        const nx = mod(ix + dx, cells);
        const idx = (baseYZ + nx) * 3;
        const rx = dx + pts[idx + 0] - fx;
        const ry = dy + pts[idx + 1] - fy;
        const rz = dz + pts[idx + 2] - fz;
        const d2 = rx * rx + ry * ry + rz * rz;
        if (d2 < minD2) minD2 = d2;
      }
    }
  }
  return clamp01(1.0 - Math.sqrt(minD2));
}

function remap(v, lo, hi, nLo, nHi) {
  return clamp01(nLo + ((v - lo) / Math.max(hi - lo, 1e-6)) * (nHi - nLo));
}

/**
 * Generates a seamless 3D RGBA8 cloud noise atlas (ES-025).
 * R: Perlin-Worley cumulus base shape
 * G: Worley inverted F1 (4 cells)
 * B: Worley inverted F1 (8 cells)
 * A: Worley inverted F1 (12 cells — crisp wisps without 64^3 aliasing)
 */
export function buildNoiseAtlas3D(size = 64, seed = 42) {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const data = new Uint8Array(size * size * size * 4);
  const g4 = makeWorleyGrid3D(4, seed + 101);
  const g8 = makeWorleyGrid3D(8, seed + 202);
  const g12 = makeWorleyGrid3D(12, seed + 303);
  const invS = 1 / size;

  let ptr = 0;
  for (let z = 0; z < size; z++) {
    const fz = (z + 0.5) * invS;
    for (let y = 0; y < size; y++) {
      const fy = (y + 0.5) * invS;
      for (let x = 0; x < size; x++) {
        const fx = (x + 0.5) * invS;
        const pFbm =
          0.56 * periodicValueNoise3D(fx, fy, fz, 4, seed + 11) +
          0.28 * periodicValueNoise3D(fx, fy, fz, 8, seed + 23) +
          0.16 * periodicValueNoise3D(fx, fy, fz, 16, seed + 37);

        const w0 = worleyInv3D(fx, fy, fz, 4, g4);
        const w1 = worleyInv3D(fx, fy, fz, 8, g8);
        const w2 = worleyInv3D(fx, fy, fz, 12, g12);

        const wFbm = 0.625 * w0 + 0.25 * w1 + 0.125 * w2;
        const pw = remap(pFbm, -(1.0 - wFbm) * 0.65, 1.0, 0.0, 1.0);

        data[ptr++] = Math.round(pw * 255);
        data[ptr++] = Math.round(w0 * 255);
        data[ptr++] = Math.round(w1 * 255);
        data[ptr++] = Math.round(w2 * 255);
      }
    }
  }
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return { size, seed, bytes: data.byteLength, buildMs: +(t1 - t0).toFixed(1), data };
}

/**
 * Generates a deterministic periodic 2D RGBA8 weather field (ES-020).
 * R: coverage potential [0..1]
 * G: cloud type (0=low stratus, 1=tall cumulus)
 * B: base altitude offset
 * A: precipitation / future EXP-12 hook
 */
export function buildWeatherField2D(size = 128, seed = 42) {
  const data = new Uint8Array(size * size * 4);
  const invS = 1 / size;
  let ptr = 0;
  for (let y = 0; y < size; y++) {
    const fy = (y + 0.5) * invS;
    for (let x = 0; x < size; x++) {
      const fx = (x + 0.5) * invS;
      // Macro cells + medium breakup ensure genuine empty clear-sky pockets
      const c1 = periodicValueNoise2D(fx, fy, 3, seed + 501);
      const c2 = periodicValueNoise2D(fx, fy, 6, seed + 509);
      const c3 = periodicValueNoise2D(fx, fy, 12, seed + 521);
      let cov = c1 * 0.58 + c2 * 0.28 + c3 * 0.14;
      // Contrast curve to create clear-sky corridors between cloud banks
      cov = clamp01((cov - 0.16) / 0.72);

      const type = clamp01(
        periodicValueNoise2D(fx, fy, 2, seed + 601) * 0.65 +
        periodicValueNoise2D(fx, fy, 5, seed + 613) * 0.35
      );
      const baseBias = periodicValueNoise2D(fx, fy, 4, seed + 701);
      const rain = clamp01((cov - 0.65) * 2.8);

      data[ptr++] = Math.round(cov * 255);
      data[ptr++] = Math.round(type * 255);
      data[ptr++] = Math.round(baseBias * 255);
      data[ptr++] = Math.round(rain * 255);
    }
  }
  return { size, seed, bytes: data.byteLength, data };
}

/**
 * Builds both:
 *  - ES-003 2D Max-Density Mip Pyramid (exact max over 2x2 children; 0 guarantees empty)
 *  - ES-002 Conservative Periodic 2D Euclidean Distance Field (lower bound in world units)
 */
export function buildAccelerationFields(weather, coverage, worldSize = WEATHER_WORLD_SIZE, maxSdfWorld = SDF_MAX_WORLD) {
  const N = weather.size;
  // Threshold matches shader's weather activation threshold (conservative margin subtracted!)
  const activeThreshold = Math.max(0.0, lerp(0.76, 0.22, coverage) - 0.08);
  const threshByte = Math.floor(activeThreshold * 255);

  const mipLevels = [];
  const level0 = new Uint8Array(N * N);
  let activeCells = 0;
  for (let i = 0; i < N * N; i++) {
    const r = weather.data[i * 4];
    const occ = r > threshByte ? r : 0;
    level0[i] = occ;
    if (occ > 0) activeCells++;
  }
  mipLevels.push({ size: N, data: level0 });

  let curSize = N;
  let cur = level0;
  while (curSize > 1) {
    const nextSize = curSize >> 1;
    const next = new Uint8Array(nextSize * nextSize);
    for (let y = 0; y < nextSize; y++) {
      for (let x = 0; x < nextSize; x++) {
        const a = cur[(y * 2) * curSize + (x * 2)];
        const b = cur[(y * 2) * curSize + (x * 2 + 1)];
        const c = cur[(y * 2 + 1) * curSize + (x * 2)];
        const d = cur[(y * 2 + 1) * curSize + (x * 2 + 1)];
        next[y * nextSize + x] = Math.max(a, b, c, d);
      }
    }
    mipLevels.push({ size: nextSize, data: next });
    cur = next;
    curSize = nextSize;
  }

  // Exact periodic 2D chamfer-free EDT using separable Felzenszwalb-Huttenlocher squared distance
  // On a periodic domain of size N, wrap by checking offsets across the torus via 2x2-tiled or circular 1D pass.
  const INF = 1e20;
  const f = new Float64Array(N);
  const v = new Int32Array(N);
  const z = new Float64Array(N + 1);
  const dTmp = new Float32Array(N * N);
  const distSq = new Float32Array(N * N);

  function edt1D(input, len, out) {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = ((input[q] + q * q) - (input[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((input[q] + q * q) - (input[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const dq = q - v[k];
      out[q] = dq * dq + input[v[k]];
    }
  }

  // Tile 3x only conceptually by running 1D EDT on length 2N (wraps any shortest torus distance <= N/2!)
  const f2 = new Float64Array(N * 2);
  const o2 = new Float64Array(N * 2);
  const v2 = new Int32Array(N * 2);
  const z2 = new Float64Array(N * 2 + 1);
  function edt1DPeriodic(row, out) {
    for (let i = 0; i < N; i++) {
      f2[i] = row[i];
      f2[i + N] = row[i];
    }
    let k = 0;
    v2[0] = 0; z2[0] = -INF; z2[1] = INF;
    const len = N * 2;
    for (let q = 1; q < len; q++) {
      let s = ((f2[q] + q * q) - (f2[v2[k]] + v2[k] * v2[k])) / (2 * q - 2 * v2[k]);
      while (s <= z2[k]) {
        k--;
        s = ((f2[q] + q * q) - (f2[v2[k]] + v2[k] * v2[k])) / (2 * q - 2 * v2[k]);
      }
      k++; v2[k] = q; z2[k] = s; z2[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z2[k + 1] < q) k++;
      const dq = q - v2[k];
      o2[q] = dq * dq + f2[v2[k]];
    }
    for (let i = 0; i < N; i++) {
      out[i] = Math.min(o2[i], o2[i + N]);
    }
  }

  const rowBuf = new Float64Array(N);
  const outBuf = new Float64Array(N);
  // Pass 1: columns
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) rowBuf[y] = level0[y * N + x] > 0 ? 0 : INF;
    edt1DPeriodic(rowBuf, outBuf);
    for (let y = 0; y < N; y++) dTmp[y * N + x] = outBuf[y];
  }
  // Pass 2: rows
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) rowBuf[x] = dTmp[y * N + x];
    edt1DPeriodic(rowBuf, outBuf);
    for (let x = 0; x < N; x++) distSq[y * N + x] = outBuf[x];
  }

  const cellWorld = worldSize / N;
  // Subtract full cell diagonal (sqrt(2)*cellWorld) so bilinear interpolation inside a texel
  // is GUARANTEED to stay a strict conservative lower bound on distance to any active cell!
  const safetyBias = cellWorld * 1.42;
  const sdfData = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const dRaw = activeCells === 0 ? maxSdfWorld : Math.sqrt(distSq[i]) * cellWorld;
    const dSafe = Math.max(0, Math.min(maxSdfWorld, dRaw - safetyBias));
    // Floor so byte quantization NEVER rounds UP past the true conservative distance
    sdfData[i] = Math.floor((dSafe / maxSdfWorld) * 255);
  }

  // Silence unused lint
  void f; void v; void z; void edt1D;

  return {
    size: N,
    worldSize,
    maxSdfWorld,
    cellWorld,
    safetyBias,
    activeThreshold,
    activeFraction: +(activeCells / (N * N)).toFixed(4),
    mipLevels,
    mipTotalBytes: mipLevels.reduce((s, m) => s + m.data.byteLength, 0),
    sdfData,
    sdfBytes: sdfData.byteLength
  };
}

/**
 * Helper to expand single-channel Uint8Array into RGBA8 for universal WebGL2 compatibility
 * (avoids R8/alignment quirks across software & mobile drivers).
 */
export function expandToRGBA(singleChannel) {
  const out = new Uint8Array(singleChannel.length * 4);
  for (let i = 0; i < singleChannel.length; i++) {
    const v = singleChannel[i];
    out[i * 4 + 0] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}
