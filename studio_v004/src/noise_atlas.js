// EARTH SKY Studio v0.04 — Deterministic 3D Noise Atlas (ES-025),
// Multi-Layer Cellular Weather Field (ES-020 — discrete cumulus islands + tower height + altocumulus + cirrus),
// Max-Density Mip Pyramid (ES-003), and Conservative Periodic 2D SDF Builder (ES-002).

export const WEATHER_WORLD_SIZE = 38.0; // km periodic domain across curved Earth shell
export const SDF_MAX_WORLD = 14.0;      // km max conservative SDF leap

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
  return lerp(
    lerp(hashInt2(ix0, iy0, seed), hashInt2(ix1, iy0, seed), fx),
    lerp(hashInt2(ix0, iy1, seed), hashInt2(ix1, iy1, seed), fx),
    fy
  );
}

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

function makeWorleyGrid2D(cells, seed) {
  const rng = mulberry32(seed);
  const total = cells * cells;
  const pts = new Float32Array(total * 3); // x, y, cellWeight (varies island size/height!)
  for (let i = 0; i < total; i++) {
    pts[i * 3 + 0] = 0.15 + 0.70 * rng();
    pts[i * 3 + 1] = 0.15 + 0.70 * rng();
    pts[i * 3 + 2] = rng();
  }
  return pts;
}

function worleyInv2D(x, y, cells, pts) {
  const px = x * cells, py = y * cells;
  const ix = Math.floor(px), iy = Math.floor(py);
  const fx = px - ix, fy = py - iy;
  let minD2 = 1e9, bestW = 0.5;
  for (let dy = -1; dy <= 1; dy++) {
    const ny = mod(iy + dy, cells);
    for (let dx = -1; dx <= 1; dx++) {
      const nx = mod(ix + dx, cells);
      const idx = (ny * cells + nx) * 3;
      const rx = dx + pts[idx + 0] - fx;
      const ry = dy + pts[idx + 1] - fy;
      const d2 = rx * rx + ry * ry;
      if (d2 < minD2) { minD2 = d2; bestW = pts[idx + 2]; }
    }
  }
  return { val: clamp01(1.0 - Math.sqrt(minD2) * 1.15), weight: bestW };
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
        const pw = remap(pFbm, -(1.0 - wFbm) * 0.72, 1.0, 0.0, 1.0);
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
 * Multi-Layer Cellular Weather Field (128x128 RGBA8):
 *  R: Discrete puffy cumulus islands (Worley cells + domain-warped fronts — real gaps of clear sky!)
 *  G: Cloud tower height/type (0.25 = flat fair puff, 1.0 = tall towering cumulus dome)
 *  B: Layer 2 mid-altitude Altocumulus scattered patches
 *  A: Layer 3 high-altitude Cirrus macro wispy field
 */
export function buildWeatherField2D(size = 128, seed = 42) {
  const data = new Uint8Array(size * size * 4);
  const cellsBig = makeWorleyGrid2D(5, seed + 811);
  const cellsMed = makeWorleyGrid2D(9, seed + 823);
  const cellsAlto = makeWorleyGrid2D(13, seed + 839);
  const invS = 1 / size;
  let ptr = 0;

  for (let y = 0; y < size; y++) {
    const fy = (y + 0.5) * invS;
    for (let x = 0; x < size; x++) {
      const fx = (x + 0.5) * invS;

      // Subtle periodic domain warp so cellular islands look organic, never hexagonal
      const wx = (periodicValueNoise2D(fx, fy, 4, seed + 401) - 0.5) * 0.10;
      const wy = (periodicValueNoise2D(fx, fy, 4, seed + 409) - 0.5) * 0.10;
      const u = fx + wx, v = fy + wy;

      // Two scales of discrete cumulus puffs: hero towers + scattered smaller fair-weather puffs
      const big = worleyInv2D(u, v, 5, cellsBig);
      const med = worleyInv2D(u + 0.17, v - 0.13, 9, cellsMed);
      const front = periodicValueNoise2D(fx, fy, 2, seed + 501) * 0.6 +
                    periodicValueNoise2D(fx, fy, 4, seed + 509) * 0.4;

      // Combine discrete cellular domes with macro weather modulation so clouds stay SEPARATED
      const bigDome = big.val * (0.45 + 0.70 * big.weight);
      const medDome = med.val * (0.35 + 0.65 * med.weight);
      let cov = Math.max(bigDome, medDome * 0.88) * (0.55 + 0.65 * front);
      cov = clamp01((cov - 0.14) / 0.72);

      // Cloud type / tower height: bigger cells grow taller sculpted domes
      const type = clamp01(0.25 + 0.75 * Math.max(big.weight * big.val, med.weight * 0.6));

      // Layer 2: Mid-altitude Altocumulus mackerel patches (distinct regions)
      const altoCell = worleyInv2D(fx * 1.0 + wy * 0.7, fy * 1.0 - wx * 0.7, 13, cellsAlto);
      const altoMask = periodicValueNoise2D(fx + 0.3, fy + 0.2, 3, seed + 613);
      const alto = clamp01((altoCell.val * altoMask - 0.18) / 0.52);

      // Layer 3: High-altitude sweeping Cirrus bands
      const cWarp = periodicValueNoise2D(fx, fy, 3, seed + 701) * 0.25;
      const cirrus = clamp01(
        periodicValueNoise2D(fx + cWarp, fy * 2.0 - cWarp, 4, seed + 719) * 0.65 +
        periodicValueNoise2D(fx * 2.0 - cWarp, fy * 4.0, 6, seed + 733) * 0.35
      );

      data[ptr++] = Math.round(cov * 255);
      data[ptr++] = Math.round(type * 255);
      data[ptr++] = Math.round(alto * 255);
      data[ptr++] = Math.round(cirrus * 255);
    }
  }
  return { size, seed, bytes: data.byteLength, data };
}

export function buildAccelerationFields(weather, coverage, worldSize = WEATHER_WORLD_SIZE, maxSdfWorld = SDF_MAX_WORLD) {
  const N = weather.size;
  const activeThreshold = Math.max(0.0, lerp(0.72, 0.12, coverage) - 0.06);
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

  let curSize = N, cur = level0;
  while (curSize > 1) {
    const nextSize = curSize >> 1;
    const next = new Uint8Array(nextSize * nextSize);
    for (let y = 0; y < nextSize; y++) {
      for (let x = 0; x < nextSize; x++) {
        next[y * nextSize + x] = Math.max(
          cur[(y * 2) * curSize + (x * 2)],
          cur[(y * 2) * curSize + (x * 2 + 1)],
          cur[(y * 2 + 1) * curSize + (x * 2)],
          cur[(y * 2 + 1) * curSize + (x * 2 + 1)]
        );
      }
    }
    mipLevels.push({ size: nextSize, data: next });
    cur = next; curSize = nextSize;
  }

  const INF = 1e20;
  const f2 = new Float64Array(N * 2);
  const o2 = new Float64Array(N * 2);
  const v2 = new Int32Array(N * 2);
  const z2 = new Float64Array(N * 2 + 1);
  function edt1DPeriodic(row, out) {
    for (let i = 0; i < N; i++) { f2[i] = row[i]; f2[i + N] = row[i]; }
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
    for (let i = 0; i < N; i++) out[i] = Math.min(o2[i], o2[i + N]);
  }

  const dTmp = new Float32Array(N * N);
  const distSq = new Float32Array(N * N);
  const rowBuf = new Float64Array(N);
  const outBuf = new Float64Array(N);
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) rowBuf[y] = level0[y * N + x] > 0 ? 0 : INF;
    edt1DPeriodic(rowBuf, outBuf);
    for (let y = 0; y < N; y++) dTmp[y * N + x] = outBuf[y];
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) rowBuf[x] = dTmp[y * N + x];
    edt1DPeriodic(rowBuf, outBuf);
    for (let x = 0; x < N; x++) distSq[y * N + x] = outBuf[x];
  }

  const cellWorld = worldSize / N;
  const safetyBias = cellWorld * 1.42;
  const sdfData = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) {
    const dRaw = activeCells === 0 ? maxSdfWorld : Math.sqrt(distSq[i]) * cellWorld;
    const dSafe = Math.max(0, Math.min(maxSdfWorld, dRaw - safetyBias));
    sdfData[i] = Math.floor((dSafe / maxSdfWorld) * 255);
  }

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

export function expandToRGBA(singleChannel) {
  const out = new Uint8Array(singleChannel.length * 4);
  for (let i = 0; i < singleChannel.length; i++) {
    const v = singleChannel[i];
    out[i * 4 + 0] = v; out[i * 4 + 1] = v; out[i * 4 + 2] = v; out[i * 4 + 3] = 255;
  }
  return out;
}
