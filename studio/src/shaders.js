// EARTH SKY Studio v0.01 — Accessible & Editable GLSL ES 3.00 Shaders
// Wave 1 Experiments: EXP-01 (Baseline / Adaptive), EXP-04 (Integration), EXP-10 (Lighting)

export const VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const COMMON_GLSL = `precision highp float;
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
uniform int uMode;          // 0=EXP-01, 1=EXP-04, 2=EXP-10
uniform int uSubMode;       // experiment-specific variant
uniform int uDiagnostic;    // 0=beauty, 1=step heatmap, 2=transmittance, 3=noise evals
uniform float uSplit;       // split screen divider [0..1]
uniform int uSplitEnable;
uniform int uLeftSubMode;
uniform int uRightSubMode;

const float PI = 3.14159265359;
const float CLOUD_BASE = 1.6;
const float CLOUD_TOP  = 4.8;

float hash31(vec3 p) {
  p = fract(p * 0.1031 + uSeed * 0.0173);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float valueNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
        mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
        mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}

float fbm4(vec3 p, inout int evals) {
  evals += 4;
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * valueNoise(p);
    p = p * 2.03 + vec3(1.7, -1.2, 2.3);
    a *= 0.5;
  }
  return v;
}

float sampleDensity(vec3 p, inout int evals) {
  float h = clamp((p.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0.0, 1.0);
  if (h <= 0.0 || h >= 1.0) return 0.0;

  // Soft cumulus height profile
  float heightGrad = smoothstep(0.0, 0.20, h) * (1.0 - smoothstep(0.55, 1.0, h));
  vec3 wind = vec3(uTime * 0.22, 0.0, uTime * 0.08);
  vec3 q = (p + wind) * vec3(0.28, 0.42, 0.28);

  float base = fbm4(q, evals);
  float threshold = mix(0.68, 0.30, uCoverage);
  float d = (base * heightGrad - threshold * 0.65) * 3.1;
  return max(d, 0.0);
}

float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 1e-4), 1.5));
}

vec3 skyBackground(vec3 rd, vec3 sunDir) {
  float up = clamp(rd.y, 0.0, 1.0);
  vec3 zenith = vec3(0.11, 0.28, 0.62);
  vec3 horizon = mix(vec3(0.76, 0.62, 0.48), vec3(0.58, 0.75, 0.94), smoothstep(0.02, 0.35, sunDir.y));
  vec3 col = mix(horizon, zenith, pow(up, 0.55));
  float sunAmt = max(dot(rd, sunDir), 0.0);
  col += vec3(1.0, 0.78, 0.46) * pow(sunAmt, 12.0) * 0.45;
  col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9985, 0.9996, sunAmt) * 4.0;
  return col;
}

float lightMarch(vec3 p, vec3 sunDir, inout int evals) {
  float tau = 0.0;
  float stepLen = 0.55;
  for (int i = 0; i < 4; i++) {
    p += sunDir * stepLen;
    tau += sampleDensity(p, evals) * stepLen;
    stepLen *= 1.35;
  }
  return tau;
}
`;

export const FRAGMENT_SHADER_BODY = `
vec4 evaluateCloud(vec3 ro, vec3 rd, vec3 sunDir, int mode, int subMode, out int stepsTaken, out int noiseEvals) {
  stepsTaken = 0;
  noiseEvals = 0;

  // Ray-slab intersection
  if (abs(rd.y) < 1e-4) return vec4(0.0, 0.0, 0.0, 1.0);
  float t0 = (CLOUD_BASE - ro.y) / rd.y;
  float t1 = (CLOUD_TOP  - ro.y) / rd.y;
  if (t0 > t1) { float tmp = t0; t0 = t1; t1 = tmp; }
  t0 = max(t0, 0.0);
  t1 = min(t1, 36.0);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);

  int maxSteps = max(uSteps, 1);
  float span = t1 - t0;
  float dtBase = span / float(maxSteps);
  float t = t0 + dtBase * 0.5;

  float T = 1.0;
  vec3 acc = vec3(0.0);
  float cosTheta = dot(rd, sunDir);
  vec3 sunCol = mix(vec3(1.0, 0.55, 0.28), vec3(1.0, 0.95, 0.86), smoothstep(0.02, 0.35, sunDir.y)) * 2.2;
  vec3 ambCol = mix(vec3(0.32, 0.36, 0.48), vec3(0.42, 0.55, 0.78), smoothstep(0.02, 0.35, sunDir.y));

  // Pre-compute phase for EXP-01 / EXP-04
  float phaseBase = mix(hgPhase(cosTheta, 0.65), hgPhase(cosTheta, -0.25), 0.3);

  float prevDens = 0.0;
  for (int i = 0; i < 256; i++) {
    if (i >= maxSteps || t >= t1 || T < 0.01) break;
    stepsTaken++;

    // EXP-01 subMode=1: Adaptive step sizing (distance + empty space)
    float dt = dtBase;
    if (mode == 0 && subMode == 1) {
      dt = dtBase * mix(0.65, 1.75, clamp((t - t0) / 28.0, 0.0, 1.0));
    }

    vec3 p = ro + rd * t;
    float d = sampleDensity(p, noiseEvals);

    if (d > 0.002) {
      float sigma = d * 1.15;
      float tauL = lightMarch(p, sunDir, noiseEvals) * 1.15;

      // Lighting model (isolated for EXP-10)
      vec3 direct = vec3(0.0);
      if (mode == 2) {
        if (subMode == 0) {
          // Single scattering HG
          direct = sunCol * exp(-tauL) * hgPhase(cosTheta, 0.55);
        } else if (subMode == 1) {
          // Dual-lobe HG + Beer-Powder (ES-016)
          float dual = mix(hgPhase(cosTheta, 0.78), hgPhase(cosTheta, -0.32), 0.28);
          float powder = 1.0 - exp(-2.0 * d * dt);
          direct = sunCol * exp(-tauL) * dual * (0.35 + 1.35 * powder);
        } else if (subMode == 2) {
          // Multi-scattering octaves (ES-015, Wrenninge-style 3 octaves)
          float ms = 0.0;
          float a = 1.0, b = 1.0, c = 1.0;
          for (int oct = 0; oct < 3; oct++) {
            float pOct = mix(hgPhase(cosTheta, 0.75 * c), hgPhase(cosTheta, -0.25 * c), 0.28);
            ms += a * exp(-tauL * b) * pOct;
            a *= 0.52; b *= 0.42; c *= 0.5;
          }
          direct = sunCol * ms;
        } else {
          // Non-exponential clustered attenuation (ES-026 hypothesis)
          float dual = mix(hgPhase(cosTheta, 0.78), hgPhase(cosTheta, -0.30), 0.25);
          float trans = 0.62 * exp(-tauL) + 0.38 * exp(-tauL * 0.28);
          direct = sunCol * trans * dual * 1.25;
        }
      } else {
        direct = sunCol * exp(-tauL) * phaseBase;
      }

      float h = clamp((p.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0.0, 1.0);
      vec3 S = direct + ambCol * (0.45 + 0.55 * h);

      // Integration scheme (isolated for EXP-04)
      if (mode == 1 && subMode == 0) {
        // Naive Euler midpoint (shows banding & energy error at low step count)
        acc += T * S * sigma * dt;
        T *= max(1.0 - sigma * dt, 0.0);
      } else if (mode == 1 && subMode == 2) {
        // Linear-density trapezoidal optical depth + exact Beer-Lambert segment
        float sigmaAvg = 0.5 * (prevDens * 1.15 + sigma);
        float stepT = exp(-sigmaAvg * dt);
        acc += T * S * (1.0 - stepT);
        T *= stepT;
      } else {
        // Exact analytical Beer-Lambert segment integral for piecewise-constant S, sigma (ES-006)
        float stepT = exp(-sigma * dt);
        acc += T * S * (1.0 - stepT);
        T *= stepT;
      }
    }
    prevDens = d;
    t += dt;
  }

  return vec4(acc, T);
}

vec3 heatMap(float x) {
  x = clamp(x, 0.0, 1.0);
  return mix(mix(vec3(0.05, 0.12, 0.35), vec3(0.10, 0.85, 0.65), smoothstep(0.0, 0.5, x)),
             vec3(1.0, 0.25, 0.15), smoothstep(0.5, 1.0, x));
}

void main() {
  vec2 uv = vUv;
  vec2 p = (uv * 2.0 - 1.0) * vec2(uResolution.x / uResolution.y, 1.0);

  vec3 ro = uCameraPos;
  vec3 fwd = normalize(uCameraTarget - ro);
  vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, fwd);
  vec3 rd = normalize(fwd + p.x * right * 0.72 + p.y * up * 0.72);

  float el = radians(uSunElev);
  float az = radians(uSunAzim);
  vec3 sunDir = normalize(vec3(cos(el) * sin(az), sin(el), cos(el) * cos(az)));

  int sub = uSubMode;
  if (uSplitEnable == 1) {
    sub = (uv.x < uSplit) ? uLeftSubMode : uRightSubMode;
  }

  int stepsTaken = 0;
  int noiseEvals = 0;
  vec4 cloud = evaluateCloud(ro, rd, sunDir, uMode, sub, stepsTaken, noiseEvals);

  if (uDiagnostic == 1) {
    fragColor = vec4(heatMap(float(stepsTaken) / float(max(uSteps, 1))), 1.0);
    return;
  }
  if (uDiagnostic == 2) {
    fragColor = vec4(vec3(cloud.a), 1.0);
    return;
  }
  if (uDiagnostic == 3) {
    fragColor = vec4(heatMap(float(noiseEvals) / float(max(uSteps * 12, 1))), 1.0);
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
    id: "EXP-01",
    mode: 0,
    title: "EXP-01 — Baseline vs Adaptive Ray Marching",
    math: "Fixed dt = (t₁ - t₀)/N vs distance-adaptive dt(t) with early exit T < 0.01.",
    subModes: [
      { id: 0, label: "Uniform Fixed Step (Baseline)" },
      { id: 1, label: "Adaptive Distance Step (ES-001)" }
    ]
  },
  {
    id: "EXP-04",
    mode: 1,
    title: "EXP-04 — Integration Schemes (Exact vs Approx)",
    math: "Exact for piecewise-constant (S, σ): L = S·(1 - e^{-σΔt})/σ. Trapezoidal uses σ_avg = ½(σ₀+σ₁). Euler is naive approximation.",
    subModes: [
      { id: 0, label: "Naive Euler Midpoint (Approx)" },
      { id: 1, label: "Analytical Beer-Lambert (Exact Const-Seg)" },
      { id: 2, label: "Trapezoidal Linear Density (Approx)" }
    ]
  },
  {
    id: "EXP-10",
    mode: 2,
    title: "EXP-10 — Lighting Approximations Comparison",
    math: "Compares Single HG, Dual-Lobe HG + Beer-Powder (1 - e^{-2τ}), 3-Octave Multi-Scattering, and Non-Exponential Clustered Attenuation.",
    subModes: [
      { id: 0, label: "Single-Scattering HG" },
      { id: 1, label: "Dual-Lobe HG + Beer-Powder (ES-016)" },
      { id: 2, label: "Multi-Scattering 3-Octave (ES-015)" },
      { id: 3, label: "Non-Exponential Clustered (ES-026)" }
    ]
  }
];
