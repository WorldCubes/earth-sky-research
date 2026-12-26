// EARTH SKY Studio v0.02 — Wave 2 Accessible & Editable GLSL ES 3.00 Shaders
// Isolated Wave 2 Experiments:
//   EXP-02: Empty-Space Skipping (Blind vs 2D Max-Density Mip ES-003 vs Conservative 2D SDF ES-002)
//   EXP-03: Hierarchical + Dual-Bound Rejection (Full vs ES-004 LOD vs ES-005 Dual-Bound)
//   EXP-08: Sampling Sequences (Uniform vs White vs Bayer 4x4 vs R2 vs IGN/Blue-Approx ES-012)
// Cross-toggle: Procedural fbm4 (v0.01 style) vs Precomputed 3D Noise Atlas (ES-025)

export const VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const COMMON_GLSL = `precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform float uSeed;
uniform vec3 uCameraPos;
uniform vec3 uCameraTarget;
uniform float uSunElev;
uniform float uSunAzim;
uniform float uCoverage;
uniform int uSteps;
uniform int uMode;          // 0=EXP-02, 1=EXP-03, 2=EXP-08
uniform int uSubMode;       // experiment-specific variant
uniform int uUseAtlas;      // 1=ES-025 3D Noise Atlas, 0=procedural fbm4 ref
uniform int uDiagnostic;    // 0=beauty, 1=steps, 2=skips, 3=detail fetches, 4=transmittance, 5=weather/SDF map, 6=jitter pattern
uniform float uSplit;
uniform int uSplitEnable;
uniform int uLeftSubMode;
uniform int uRightSubMode;
uniform int uFrameIndex;
uniform float uWeatherWorldSize;
uniform float uSdfMaxWorld;
uniform float uWeatherActiveThresh;
uniform float uCellWorld;

uniform sampler3D uNoiseAtlas;
uniform sampler2D uWeather;
uniform sampler2D uWeatherMaxMip;
uniform sampler2D uWeatherSDF;

const float PI = 3.14159265359;
const float CLOUD_BASE = 1.6;
const float CLOUD_TOP  = 5.0;
const float MAX_RAY_DIST = 42.0;

// ---- Procedural fallback (matches v0.01 style for ALU vs Atlas comparison) ----
float hash31(vec3 p) {
  p = fract(p * 0.1031 + uSeed * 0.0173);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21) + uSeed * 0.031);
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x),
        mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
        mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}

float fbm4(vec3 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * valueNoise3(p);
    p = p * 2.03 + vec3(1.7, -1.2, 2.3);
    a *= 0.5;
  }
  return v;
}

// ---- EXP-08 Sampling Sequences (0..1 jitter offset) ----
float bayer4(ivec2 ip) {
  int x = ip.x & 3;
  int y = ip.y & 3;
  int idx = y * 4 + x;
  const float M[16] = float[16](
     0.0,  8.0,  2.0, 10.0,
    12.0,  4.0, 14.0,  6.0,
     3.0, 11.0,  1.0,  9.0,
    15.0,  7.0, 13.0,  5.0
  );
  return (M[idx] + 0.5) / 16.0;
}

float r2Sequence(vec2 fc) {
  // Martin Roberts R2 quasirandom sequence (generalized golden ratio / plastic constant)
  const float a1 = 0.7548776662466927;
  const float a2 = 0.5698402909980532;
  return fract(0.5 + a1 * fc.x + a2 * fc.y);
}

float ignBlueApprox(vec2 fc) {
  // Interleaved Gradient Noise (Jimenez 2014) — blue-noise-like high-frequency spectrum
  return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715))));
}

float sampleJitter(vec2 fc, int jitterMode) {
  if (jitterMode == 1) return hash21(fc);
  if (jitterMode == 2) return bayer4(ivec2(fc));
  if (jitterMode == 3) return r2Sequence(fc);
  if (jitterMode == 4) return ignBlueApprox(fc);
  return 0.5; // uniform midpoint
}

// ---- Weather & Cloud Density ----
vec2 worldToWeatherUV(vec2 xz) {
  vec2 wind = vec2(uTime * 0.42, uTime * 0.16);
  return fract((xz + wind) / uWeatherWorldSize + 0.5);
}

float heightGradient(float h, float cloudType) {
  float flatStratus = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.28, 0.52, h));
  float tallCumulus = smoothstep(0.0, 0.18, h) * (1.0 - smoothstep(0.58, 1.0, h));
  return mix(flatStratus, tallCumulus, clamp(cloudType, 0.15, 1.0));
}

float sampleCloudDensity(
  vec3 p,
  float distCam,
  int mode,
  int subMode,
  inout int baseFetches,
  inout int detailFetches,
  inout int detailSkips
) {
  float h = (p.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE);
  if (h <= 0.0 || h >= 1.0) return 0.0;

  vec2 wuv = worldToWeatherUV(p.xz);
  vec4 weather = texture(uWeather, wuv);
  float wCov = weather.r;
  if (wCov <= uWeatherActiveThresh) return 0.0;

  float hGrad = heightGradient(h, weather.g);
  if (hGrad <= 0.001) return 0.0;

  vec3 wind3 = vec3(uTime * 0.42, 0.0, uTime * 0.16);
  vec3 sp = (p + wind3) * 0.085;

  // Base cloud shape evaluation
  float baseShape = 0.0;
  float remappedCov = clamp((wCov - uWeatherActiveThresh) / max(1.0 - uWeatherActiveThresh, 0.05), 0.0, 1.0);
  baseFetches++;

  if (uUseAtlas == 1) {
    vec4 baseTex = texture(uNoiseAtlas, sp);
    float lowFreq = 0.625 * baseTex.g + 0.25 * baseTex.b + 0.125 * baseTex.a;
    // Perlin-Worley base shaped by weather coverage & height profile
    baseShape = mix(baseTex.r, lowFreq, 0.32) * hGrad * (0.45 + 0.95 * remappedCov);
  } else {
    baseShape = fbm4(sp * 3.1) * hGrad * (0.45 + 0.95 * remappedCov);
  }

  float thresh = mix(0.46, 0.22, uCoverage);
  float baseDensity = (baseShape - thresh) * 2.85;

  // Maximum possible erosion amplitude from the detail pass below:
  // erosionStrength = 0.24 * (1 - clamp(h, 0, 1) * 0.45) <= 0.24, * 2.85 => <= 0.684
  float erosionAmp = 0.24 * (1.0 - h * 0.45);
  float maxDelta = 0.0;               // detail only erodes (never adds > 0)
  float minDelta = -erosionAmp * 2.85;

  // EXP-03: Hierarchical LOD (ES-004) & Dual-Bound Rejection (ES-005)
  bool doLod    = (mode == 1 && subMode == 1);
  bool doDual   = (mode == 1 && subMode == 2);

  if (doLod) {
    // Skip detail when outside base cloud or beyond detail Nyquist distance
    if (baseDensity <= 0.0 || distCam > 24.0) {
      detailSkips++;
      return clamp(baseDensity, 0.0, 1.0);
    }
  } else if (doDual) {
    // Mathematically conservative dual-bound rejection:
    // Upper bound empty:  baseDensity + maxDelta <= 0  => guaranteed 0
    // Lower bound opaque: baseDensity + minDelta >= 1  => guaranteed saturated 1
    if (baseDensity + maxDelta <= 0.0 || baseDensity + minDelta >= 1.0) {
      detailSkips++;
      return clamp(baseDensity, 0.0, 1.0);
    }
  }

  // High-frequency detail erosion fetch
  detailFetches++;
  float detail = 0.0;
  if (uUseAtlas == 1) {
    vec3 dt = texture(uNoiseAtlas, sp * 3.35 + vec3(0.19, 0.37, 0.11)).gba;
    detail = 0.625 * dt.x + 0.25 * dt.y + 0.125 * dt.z;
  } else {
    detail = valueNoise3(sp * 11.0);
  }
  float eroded = (baseShape - (1.0 - detail) * erosionAmp - thresh) * 2.85;
  return clamp(eroded, 0.0, 1.0);
}

float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 1e-4), 1.5));
}

vec3 skyBackground(vec3 rd, vec3 sunDir) {
  float up = clamp(rd.y, 0.0, 1.0);
  vec3 zenith = vec3(0.09, 0.25, 0.58);
  vec3 horizon = mix(vec3(0.82, 0.60, 0.44), vec3(0.56, 0.75, 0.95), smoothstep(0.02, 0.35, sunDir.y));
  vec3 col = mix(horizon, zenith, pow(up, 0.52));
  float sunAmt = max(dot(rd, sunDir), 0.0);
  col += vec3(1.0, 0.76, 0.44) * pow(sunAmt, 10.0) * 0.42;
  col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9984, 0.9996, sunAmt) * 3.8;
  return col;
}

float lightMarch(vec3 p, vec3 sunDir, inout int bf, inout int df, inout int ds) {
  float tau = 0.0;
  float stepLen = 0.55;
  for (int i = 0; i < 4; i++) {
    p += sunDir * stepLen;
    if (p.y > CLOUD_TOP || p.y < CLOUD_BASE) break;
    // Shadow march uses coarse base density (skipping detail noise) for speed & stability
    tau += sampleCloudDensity(p, 999.0, 1, 1, bf, df, ds) * stepLen;
    stepLen *= 1.38;
  }
  return tau;
}
`;

export const FRAGMENT_SHADER_BODY = `
// Helper: distance along ray in XZ to leave the current square mip cell of world size 'cellSz'
float distToNextMipCell(vec2 xzWind, vec2 rdxz, float cellSz) {
  vec2 cell = floor(xzWind / cellSz);
  vec2 bMin = cell * cellSz;
  vec2 bMax = bMin + cellSz;
  float tx = rdxz.x > 1e-5 ? (bMax.x - xzWind.x) / rdxz.x : (rdxz.x < -1e-5 ? (bMin.x - xzWind.x) / rdxz.x : 1e6);
  float tz = rdxz.y > 1e-5 ? (bMax.y - xzWind.y) / rdxz.y : (rdxz.y < -1e-5 ? (bMin.y - xzWind.y) / rdxz.y : 1e6);
  return max(min(tx, tz), uCellWorld * 0.5) + 0.02;
}

vec4 evaluateCloud(
  vec3 ro,
  vec3 rd,
  vec3 sunDir,
  int mode,
  int subMode,
  vec2 fragCoord,
  out int stepsTaken,
  out int skippedSteps,
  out int detailFetches,
  out int detailSkips
) {
  stepsTaken = 0;
  skippedSteps = 0;
  detailFetches = 0;
  detailSkips = 0;
  int baseFetches = 0;

  if (rd.y <= 0.004) return vec4(0.0, 0.0, 0.0, 1.0);
  float t0 = (CLOUD_BASE - ro.y) / rd.y;
  float t1 = (CLOUD_TOP  - ro.y) / rd.y;
  if (t0 > t1) { float tmp = t0; t0 = t1; t1 = tmp; }
  t0 = max(t0, 0.0);
  t1 = min(t1, MAX_RAY_DIST);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);

  int maxSteps = max(uSteps, 1);
  float span = t1 - t0;
  float dt = span / float(maxSteps);

  // EXP-08: Apply sampling sequence offset to initial ray position t
  float jitter = (mode == 2) ? sampleJitter(fragCoord, subMode) : 0.5;
  float t = t0 + dt * jitter;

  float T = 1.0;
  vec3 acc = vec3(0.0);
  float cosTheta = dot(rd, sunDir);
  vec3 sunCol = mix(vec3(1.0, 0.52, 0.25), vec3(1.0, 0.96, 0.88), smoothstep(0.02, 0.35, sunDir.y)) * 2.5;
  vec3 ambCol = mix(vec3(0.30, 0.36, 0.50), vec3(0.46, 0.60, 0.84), smoothstep(0.02, 0.35, sunDir.y));
  float horizSpeed = max(length(rd.xz), 1e-4);
  vec2 wind = vec2(uTime * 0.42, uTime * 0.16);

  bool useMipSkip = (mode == 0 && subMode == 1);
  bool useSdfSkip = (mode == 0 && subMode == 2);

  for (int i = 0; i < 256; i++) {
    if (i >= maxSteps || t >= t1 || T < 0.01) break;
    vec3 p = ro + rd * t;

    // EXP-02: Conservative Empty-Space Skipping
    if (useMipSkip) {
      vec2 wuv = worldToWeatherUV(p.xz);
      // Probe coarse 8x8 -> 4x4 -> 2x2 -> 1x1 cell hierarchy (ES-003)
      float m3 = textureLod(uWeatherMaxMip, wuv, 3.0).r;
      if (m3 <= 0.001) {
        skippedSteps++;
        t += distToNextMipCell(p.xz + wind + 0.5 * uWeatherWorldSize, rd.xz, uCellWorld * 8.0);
        continue;
      }
      float m2 = textureLod(uWeatherMaxMip, wuv, 2.0).r;
      if (m2 <= 0.001) {
        skippedSteps++;
        t += distToNextMipCell(p.xz + wind + 0.5 * uWeatherWorldSize, rd.xz, uCellWorld * 4.0);
        continue;
      }
      float m1 = textureLod(uWeatherMaxMip, wuv, 1.0).r;
      if (m1 <= 0.001) {
        skippedSteps++;
        t += distToNextMipCell(p.xz + wind + 0.5 * uWeatherWorldSize, rd.xz, uCellWorld * 2.0);
        continue;
      }
      float m0 = textureLod(uWeatherMaxMip, wuv, 0.0).r;
      if (m0 <= 0.001) {
        skippedSteps++;
        t += max(dt, uCellWorld * 0.5);
        continue;
      }
    } else if (useSdfSkip) {
      vec2 wuv = worldToWeatherUV(p.xz);
      float dSafe = texture(uWeatherSDF, wuv).r * uSdfMaxWorld;
      if (dSafe > dt * horizSpeed) {
        skippedSteps++;
        t += max(dSafe / horizSpeed, dt);
        continue;
      }
    }

    stepsTaken++;
    float d = sampleCloudDensity(p, t, mode, subMode, baseFetches, detailFetches, detailSkips);
    if (d > 0.002) {
      float sigma = d * 1.18;
      float tauL = lightMarch(p, sunDir, baseFetches, detailFetches, detailSkips) * 1.18;

      // Multi-scattering 3-octave (ES-015) + Dual-lobe HG + Powder (ES-016)
      float ms = 0.0;
      float a = 1.0, b = 1.0, c = 1.0;
      for (int oct = 0; oct < 3; oct++) {
        float pOct = mix(hgPhase(cosTheta, 0.72 * c), hgPhase(cosTheta, -0.26 * c), 0.28);
        ms += a * exp(-tauL * b) * pOct;
        a *= 0.50; b *= 0.42; c *= 0.50;
      }
      float powder = 0.45 + 0.90 * (1.0 - exp(-2.0 * d * dt));
      vec3 direct = sunCol * ms * mix(1.0, powder, smoothstep(0.4, -0.2, cosTheta));

      float h = clamp((p.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0.0, 1.0);
      vec3 S = direct + ambCol * (0.42 + 0.58 * h);

      // Exact Beer-Lambert segment integral (ES-006)
      float stepT = exp(-sigma * dt);
      acc += T * S * (1.0 - stepT);
      T *= stepT;
    }
    t += dt;
  }

  return vec4(acc, T);
}

vec3 heatMap(float x) {
  x = clamp(x, 0.0, 1.0);
  return mix(
    mix(vec3(0.05, 0.12, 0.35), vec3(0.10, 0.85, 0.65), smoothstep(0.0, 0.5, x)),
    vec3(1.0, 0.25, 0.15),
    smoothstep(0.5, 1.0, x)
  );
}

void main() {
  vec2 uv = vUv;
  int sub = uSubMode;
  if (uSplitEnable == 1) {
    sub = (uv.x < uSplit) ? uLeftSubMode : uRightSubMode;
  }

  // Diagnostic 5: Top-down Weather Coverage + SDF / Max-Mip Field
  if (uDiagnostic == 5) {
    vec2 wuv = fract(uv + vec2(uTime * 0.42, uTime * 0.16) / uWeatherWorldSize);
    float cov = texture(uWeather, wuv).r;
    float m0 = textureLod(uWeatherMaxMip, wuv, 0.0).r;
    float sdf = texture(uWeatherSDF, wuv).r;
    vec3 c = vec3(0.04, 0.08, 0.18);
    if (m0 > 0.001) {
      c = mix(vec3(0.28, 0.72, 0.55), vec3(1.0, 0.96, 0.90), cov);
    } else {
      // Show conservative SDF rings in empty void
      float ring = 0.5 + 0.5 * sin(sdf * 52.0);
      c = mix(vec3(0.05, 0.12, 0.32), vec3(0.18, 0.44, 0.78), sdf) + vec3(0.06, 0.12, 0.20) * ring;
    }
    if (uSplitEnable == 1 && abs(uv.x - uSplit) < 1.5 / uResolution.x) c = vec3(1.0, 0.85, 0.35);
    fragColor = vec4(c, 1.0);
    return;
  }

  // Diagnostic 6: Raw sampling jitter sequence pattern (zoomed 4x for clarity)
  if (uDiagnostic == 6) {
    float j = sampleJitter(floor(gl_FragCoord.xy / 4.0), sub);
    vec3 c = vec3(j);
    if (uSplitEnable == 1 && abs(uv.x - uSplit) < 1.5 / uResolution.x) c = vec3(1.0, 0.85, 0.35);
    fragColor = vec4(c, 1.0);
    return;
  }

  vec2 p = (uv * 2.0 - 1.0) * vec2(uResolution.x / uResolution.y, 1.0);
  vec3 ro = uCameraPos;
  vec3 fwd = normalize(uCameraTarget - ro);
  vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, fwd);
  vec3 rd = normalize(fwd + p.x * right * 0.75 + p.y * up * 0.75);

  float el = radians(uSunElev);
  float az = radians(uSunAzim);
  vec3 sunDir = normalize(vec3(cos(el) * sin(az), sin(el), cos(el) * cos(az)));

  int stepsTaken = 0, skippedSteps = 0, detailFetches = 0, detailSkips = 0;
  vec4 cloud = evaluateCloud(ro, rd, sunDir, uMode, sub, gl_FragCoord.xy, stepsTaken, skippedSteps, detailFetches, detailSkips);

  if (uDiagnostic == 1) {
    fragColor = vec4(heatMap(float(stepsTaken) / float(max(uSteps, 1))), 1.0);
    return;
  }
  if (uDiagnostic == 2) {
    float total = float(max(stepsTaken + skippedSteps, 1));
    fragColor = vec4(heatMap(float(skippedSteps) / total), 1.0);
    return;
  }
  if (uDiagnostic == 3) {
    fragColor = vec4(heatMap(float(detailFetches) / float(max(uSteps, 1))), 1.0);
    return;
  }
  if (uDiagnostic == 4) {
    fragColor = vec4(vec3(cloud.a), 1.0);
    return;
  }

  vec3 sky = skyBackground(rd, sunDir);
  vec3 col = sky * cloud.a + cloud.rgb;

  // ACES-like filmic tonemap + sRGB
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2));

  if (uSplitEnable == 1 && abs(uv.x - uSplit) < 1.5 / uResolution.x) {
    col = vec3(1.0, 0.85, 0.35);
  }
  fragColor = vec4(col, 1.0);
}`;

export const EXPERIMENTS = [
  {
    id: "EXP-02",
    mode: 0,
    title: "EXP-02 — Empty-Space Skipping (Mip vs SDF)",
    math: "ES-003 max-density mip: zero parent cell guarantees empty children (exact). ES-002 periodic 2D SDF subtracts cell diagonal √2·Δx so bilinear sampling stays a strict lower bound.",
    subModes: [
      { id: 0, label: "Blind Slab March (Baseline)" },
      { id: 1, label: "2D Max-Density Mip Skip (ES-003)" },
      { id: 2, label: "2D Conservative Weather SDF (ES-002)" }
    ]
  },
  {
    id: "EXP-03",
    mode: 1,
    title: "EXP-03 — Hierarchical & Dual-Bound Rejection",
    math: "ES-004 skips detail noise when base ≤ 0 or beyond Nyquist distance. ES-005 skips detail when base + Δ_max ≤ 0 (empty) OR base + Δ_min ≥ 1 (saturated opaque core) — exact equivalence.",
    subModes: [
      { id: 0, label: "Full Detail Evaluation (Baseline)" },
      { id: 1, label: "Hierarchical LOD Skip (ES-004)" },
      { id: 2, label: "Dual-Bound Rejection (ES-005 Exact)" }
    ]
  },
  {
    id: "EXP-08",
    mode: 2,
    title: "EXP-08 — Sampling Sequences (Raw Single-Frame)",
    math: "Offets ray start t₀ = t_entry + Δt·j(x,y). No temporal blur applied so raw banding, variance, and frequency distribution of each sequence remain directly observable.",
    subModes: [
      { id: 0, label: "Uniform Midpoint (No Jitter)" },
      { id: 1, label: "White Noise Hash" },
      { id: 2, label: "4×4 Bayer Ordered Matrix" },
      { id: 3, label: "R2 Low-Discrepancy (Roberts)" },
      { id: 4, label: "IGN Blue-Approx (ES-012)" }
    ]
  }
];
