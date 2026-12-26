// EARTH SKY Studio v0.04 — Spherical Multi-Layer Cloud Engine + Motion-Reprojected Temporal + Cached Sun Light
// Key breakthroughs over v0.03:
//   1. Curved Planetary Cloud Shell (cancellation-free ray-sphere intersection -> clouds curve naturally from zenith to horizon!)
//   2. Discrete Cellular Cumulus Islands + Curl-Warped Cauliflower Billows (ES-025)
//   3. Three Independently Toggleable Cloud Layers (ES-021):
//        - Layer 1: 3D Volumetric Cumulus / Towering Domes (1.8 - 5.4 km)
//        - Layer 2: Mid-Altitude Altocumulus Mackerel Patches (6.4 km)
//        - Layer 3: High-Altitude Sweeping Ice Cirrus (9.5 km)
//   4. EXP-09 Cached Sun Light GPU Pre-Pass (ES-014): replaces 5-step inner shadow march with 1 texture lookup
//   5. EXP-07 True Camera-Rotation Motion Reprojection + 3x3 Neighborhood Clamping (ES-011): zero reset-flash while orbiting!
//   6. Sky-Coupled Ambient Lighting & Calibrated Cinematic Exposure (no blown-out pale sky at 1.00 exposure)

export const VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// ---- EXP-09: Fast 128x128 GPU Sun-Light Transmittance Pre-Pass (ES-014) ----
export const LIGHT_CACHE_FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform float uCoverage;
uniform float uSunElev;
uniform float uSunAzim;
uniform float uWeatherWorldSize;
uniform float uWeatherActiveThresh;
uniform sampler2D uWeather;
uniform sampler3D uNoiseAtlas;

void main() {
  float el = radians(uSunElev);
  float az = radians(uSunAzim);
  vec3 sunDir = normalize(vec3(cos(el) * sin(az), max(sin(el), 0.14), cos(el) * cos(az)));

  // Integrate optical depth along the sun ray from cloud base (h=0.2) and mid (h=0.55)
  // Store R = base-level sun tau, G = mid-level sun tau, B = top-level sun tau
  vec2 baseXZ = (vUv - 0.5) * uWeatherWorldSize;
  vec2 wind = vec2(uTime * 0.28, uTime * 0.09);

  float tauLow = 0.0, tauMid = 0.0, tauTop = 0.0;
  float hLevels[3] = float[3](2.3, 3.4, 4.5);
  float taus[3] = float[3](0.0, 0.0, 0.0);

  for (int l = 0; l < 3; l++) {
    vec3 p = vec3(baseXZ.x, hLevels[l], baseXZ.y);
    float stepLen = 0.45;
    float acc = 0.0;
    for (int i = 0; i < 6; i++) {
      p += sunDir * stepLen;
      float h = (p.y - 1.8) / 3.6;
      if (h >= 1.0) break;
      vec2 wuv = fract((p.xz + wind) / uWeatherWorldSize + 0.5);
      vec4 w = texture(uWeather, wuv);
      if (w.r > uWeatherActiveThresh) {
        float rem = clamp((w.r - uWeatherActiveThresh) / max(1.0 - uWeatherActiveThresh, 0.05), 0.0, 1.0);
        float topH = mix(0.48, 1.0, w.g);
        float hg = smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(topH * 0.62, topH, h));
        vec3 sp = (p + vec3(wind.x, 0.0, wind.y)) * 0.16;
        float b = texture(uNoiseAtlas, sp).r;
        float d = clamp((b * hg * (0.52 + 0.95 * rem) - mix(0.46, 0.18, uCoverage)) * 3.8, 0.0, 1.0);
        acc += d * stepLen;
      }
      stepLen *= 1.35;
    }
    taus[l] = acc;
  }
  tauLow = taus[0]; tauMid = taus[1]; tauTop = taus[2];
  fragColor = vec4(clamp(tauLow / 6.0, 0.0, 1.0), clamp(tauMid / 6.0, 0.0, 1.0), clamp(tauTop / 6.0, 0.0, 1.0), 1.0);
}`;

export const COMMON_GLSL = `precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform float uSeed;
uniform vec3 uCameraPos;
uniform float uYaw;
uniform float uPitch;
uniform float uSunElev;
uniform float uSunAzim;
uniform float uCoverage;
uniform int uSteps;
uniform int uMode;          // 0=EXP-02 Skip, 1=EXP-03 Bounds, 2=EXP-08 Jitter, 3=EXP-07 Reproj, 4=EXP-09 SunCache, 5=EXP-11 Sky
uniform int uSubMode;
uniform int uUseAtlas;
uniform int uDiagnostic;    // 0=beauty, 1=steps, 2=skips, 3=detail, 4=T, 5=weather+SDF, 6=jitter, 7=telemetry
uniform float uSplit;
uniform int uSplitEnable;
uniform int uLeftSubMode;
uniform int uRightSubMode;
uniform int uFrameIndex;

// Multi-layer toggles
uniform int uLayerCumulus;
uniform int uLayerAlto;
uniform int uLayerCirrus;
uniform int uGroundEnable;
uniform int uPhysicalSky;

// Look & contrast live controls
uniform float uExposure;
uniform float uContrast;
uniform float uDensity;
uniform float uShadowDepth;
uniform float uSilver;
uniform float uErosion;
uniform float uCurl;
uniform float uHorizonFade;

uniform float uWeatherWorldSize;
uniform float uSdfMaxWorld;
uniform float uWeatherActiveThresh;
uniform float uCellWorld;

uniform sampler3D uNoiseAtlas;
uniform sampler2D uWeather;
uniform sampler2D uWeatherMaxMip;
uniform sampler2D uWeatherSDF;
uniform sampler2D uSunCache;

const float PI = 3.14159265359;
const float R_EARTH    = 320.0; // km visual curvature scale (exact FP32 precision, true horizon curve)
const float CLOUD_BASE = 1.8;   // km
const float CLOUD_TOP  = 5.4;   // km (3.6 km thick billowing dome)
const float ALTO_ALT   = 6.4;   // km mid-altitude altocumulus
const float CIRRUS_ALT = 9.5;   // km high-altitude wispy ice cirrus
const float MAX_SPAN   = 28.0;

// Cancellation-free ray-sphere exit distance from ro=(0, h0, 0) to shell at altitude 'alt'
float intersectShell(float h0, float rdY, float alt) {
  float b = (R_EARTH + h0) * rdY;
  float c = (h0 - alt) * (2.0 * R_EARTH + h0 + alt);
  float disc = max(b * b - c, 0.0);
  return max(-b + sqrt(disc), 0.0);
}

// Cancellation-free exact altitude above curved planet
float planetAltitude(vec3 p) {
  vec3 pc = p + vec3(0.0, R_EARTH, 0.0);
  return (dot(p, p) + 2.0 * R_EARTH * p.y) / (length(pc) + R_EARTH);
}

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

float bayer4(ivec2 ip) {
  int x = ip.x & 3, y = ip.y & 3;
  const float M[16] = float[16](
     0.0,  8.0,  2.0, 10.0,
    12.0,  4.0, 14.0,  6.0,
     3.0, 11.0,  1.0,  9.0,
    15.0,  7.0, 13.0,  5.0
  );
  return (M[y * 4 + x] + 0.5) / 16.0;
}

float r2Sequence(vec2 fc) {
  return fract(0.5 + 0.7548776662466927 * fc.x + 0.5698402909980532 * fc.y);
}

float ignBlueApprox(vec2 fc) {
  return fract(52.9829189 * fract(dot(fc, vec2(0.06711056, 0.00583715))));
}

float sampleJitter(vec2 fc, int jitterMode, int frameIdx) {
  // Golden-ratio temporal jitter in EXP-07 so motion-reprojected samples converge rapidly
  vec2 offset = (uMode == 3) ? vec2(float(frameIdx & 127) * 1.618034, float(frameIdx & 127) * 2.718282) : vec2(0.0);
  if (jitterMode == 1) return hash21(fc + offset);
  if (jitterMode == 2) return bayer4(ivec2(fc + offset));
  if (jitterMode == 3) return r2Sequence(fc + offset);
  if (jitterMode == 4) return ignBlueApprox(fc + offset);
  return 0.5;
}

vec2 worldToWeatherUV(vec2 xz) {
  vec2 wind = vec2(uTime * 0.28, uTime * 0.09);
  return fract((xz + wind) / uWeatherWorldSize + 0.5);
}

// Sculpted individual cumulus profile: flat dark base, rounded dome scaled by per-island tower height 'wType'
float cumulusHeightProfile(float h, float wType) {
  float topH = mix(0.42, 1.0, clamp(wType, 0.0, 1.0));
  if (h >= topH) return 0.0;
  float nh = h / topH;
  // Crisp flat base + bold cauliflower dome top
  return smoothstep(0.0, 0.14, nh) * (1.0 - smoothstep(0.55, 1.0, nh));
}

float sampleCloudDensity(
  vec3 p, float distCam, int mode, int subMode,
  inout int baseFetches, inout int detailFetches, inout int detailSkips
) {
  float alt = planetAltitude(p);
  float h = (alt - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE);
  if (h <= 0.0 || h >= 1.0) return 0.0;

  vec2 wuv = worldToWeatherUV(p.xz);
  vec4 weather = texture(uWeather, wuv);
  float wCov = weather.r;
  if (wCov <= uWeatherActiveThresh) return 0.0;

  float hGrad = cumulusHeightProfile(h, weather.g);
  if (hGrad <= 0.001) return 0.0;

  vec3 wind3 = vec3(uTime * 0.28, 0.0, uTime * 0.09);
  // Subtle wind shear tilts tall cumulus crests slightly downwind
  vec3 sheared = p + wind3 + vec3(h * 0.55, 0.0, h * 0.18);
  vec3 sp = sheared * 0.165;

  float remappedCov = clamp((wCov - uWeatherActiveThresh) / max(1.0 - uWeatherActiveThresh, 0.05), 0.0, 1.0);
  // Sharper island falloff creates clean blue-sky gaps around individual puffs
  float islandMask = smoothstep(0.0, 0.65, remappedCov);
  baseFetches++;

  float baseShape = 0.0;
  vec3 curlOffset = vec3(0.0);
  if (uUseAtlas == 1) {
    vec4 bt = texture(uNoiseAtlas, sp);
    // Curl-like turbulence derived cheaply from RGB channels (zero extra fetch!)
    curlOffset = (bt.gbr - 0.5) * uCurl * (0.35 + 0.65 * h);
    float lf = 0.625 * bt.g + 0.25 * bt.b + 0.125 * bt.a;
    baseShape = mix(bt.r, lf, 0.36) * hGrad * (0.48 + 0.92 * islandMask);
  } else {
    baseShape = fbm4(sp * 2.5) * hGrad * (0.48 + 0.92 * islandMask);
  }

  float thresh = mix(0.48, 0.16, uCoverage);
  float baseDensity = (baseShape - thresh) * 4.2;

  float erosionAmp = uErosion * (1.0 - h * 0.32);
  float maxDelta = 0.0;
  float minDelta = -erosionAmp * 4.2;

  bool doLod  = (mode == 1 && subMode == 1);
  bool doDual = (mode == 1 && subMode == 2);

  if (doLod) {
    if (baseDensity <= 0.0 || distCam > 24.0) {
      detailSkips++;
      return clamp(baseDensity, 0.0, 1.0);
    }
  } else if (doDual) {
    if (baseDensity + maxDelta <= 0.0 || baseDensity + minDelta >= 1.0) {
      detailSkips++;
      return clamp(baseDensity, 0.0, 1.0);
    }
  }

  detailFetches++;
  float detail = 0.0;
  if (uUseAtlas == 1) {
    vec3 dt = texture(uNoiseAtlas, sp * 2.95 + curlOffset + vec3(0.19, 0.37, 0.11)).gba;
    detail = 0.625 * dt.x + 0.25 * dt.y + 0.125 * dt.z;
  } else {
    detail = valueNoise3(sp * 8.5 + curlOffset * 3.0);
  }
  return clamp((baseShape - (1.0 - detail) * erosionAmp - thresh) * 4.2, 0.0, 1.0);
}

float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 1e-4), 1.5));
}

// ---- EXP-11: Calibrated Rayleigh + Mie + Ozone Sky Atmosphere (ES-017/ES-018) ----
vec3 physicalSky(vec3 rd, vec3 sunDir) {
  float mu = max(dot(rd, sunDir), 0.0);
  float y = max(rd.y, 0.002);
  float sunY = clamp(sunDir.y, -0.05, 1.0);

  float airView = 1.0 / (y + 0.085 * pow(max(y + 0.15, 0.01), -0.35));
  float airSun  = 1.0 / (max(sunY, 0.01) + 0.095 * pow(max(sunY + 0.15, 0.01), -0.35));

  vec3 betaR = vec3(0.055, 0.130, 0.310);
  vec3 betaO = vec3(0.040, 0.042, 0.004);
  vec3 extSun  = exp(-(betaR * 1.45 + betaO * 0.55) * airSun);
  vec3 extView = exp(-(betaR * 0.30 + betaO * 0.16) * airView);

  float rayPhase = 0.75 * (1.0 + mu * mu);
  float miePhase = hgPhase(mu, 0.76) * 1.15;

  // Calibrated deep natural azure zenith (not washed out!)
  vec3 zenithCol  = mix(vec3(0.018, 0.045, 0.16), vec3(0.045, 0.15, 0.44), smoothstep(-0.02, 0.30, sunY));
  vec3 horizonCol = mix(vec3(0.75, 0.30, 0.12),   vec3(0.32, 0.48, 0.72), smoothstep(0.02, 0.36, sunY));

  vec3 sky = mix(horizonCol, zenithCol, pow(clamp(rd.y, 0.0, 1.0), 0.52));
  sky = sky * (0.68 + 0.32 * extView) + extSun * (rayPhase * 0.11 + miePhase * 0.28) * smoothstep(-0.04, 0.18, sunY);
  float sunsetBand = exp(-abs(rd.y) * 8.0) * (1.0 - smoothstep(0.04, 0.42, sunY));
  sky += vec3(0.75, 0.26, 0.09) * sunsetBand * (0.30 + 0.70 * mu);
  return sky;
}

vec3 simpleSky(vec3 rd, vec3 sunDir) {
  float up = clamp(rd.y, 0.0, 1.0);
  vec3 col = mix(vec3(0.36, 0.50, 0.70), vec3(0.06, 0.18, 0.48), pow(up, 0.55));
  float s = max(dot(rd, sunDir), 0.0);
  return col + vec3(0.95, 0.70, 0.40) * (0.14 * pow(s, 8.0) + 0.20 * pow(s, 64.0));
}

float lightMarch(vec3 p, vec3 sunDir, inout int bf, inout int df, inout int ds) {
  float tau = 0.0;
  float stepLen = 0.42;
  for (int i = 0; i < 5; i++) {
    p += sunDir * stepLen;
    float alt = planetAltitude(p);
    if (alt > CLOUD_TOP || alt < CLOUD_BASE) break;
    tau += sampleCloudDensity(p, 999.0, 1, 1, bf, df, ds) * stepLen;
    stepLen *= 1.42;
  }
  return tau;
}

// EXP-09: Fast 1-fetch Sun Optical Depth lookup from GPU pre-pass cache (ES-014)
float sampleSunCache(vec3 p, float h) {
  vec3 c = texture(uSunCache, worldToWeatherUV(p.xz)).rgb * 6.0;
  if (h < 0.5) return mix(c.r, c.g, h * 2.0);
  return mix(c.g, c.b, (h - 0.5) * 2.0);
}
`;

export const CLOUD_FRAG_BODY = `
float distToNextMipCell(vec2 xzWind, vec2 rdxz, float cellSz) {
  vec2 cell = floor(xzWind / cellSz);
  vec2 bMin = cell * cellSz;
  vec2 bMax = bMin + cellSz;
  float tx = rdxz.x > 1e-5 ? (bMax.x - xzWind.x) / rdxz.x : (rdxz.x < -1e-5 ? (bMin.x - xzWind.x) / rdxz.x : 1e6);
  float tz = rdxz.y > 1e-5 ? (bMax.y - xzWind.y) / rdxz.y : (rdxz.y < -1e-5 ? (bMin.y - xzWind.y) / rdxz.y : 1e6);
  return max(min(tx, tz), uCellWorld * 0.5) + 0.02;
}

vec4 evaluateCloud(
  vec3 ro, vec3 rd, vec3 sunDir, vec3 skyZenith, vec3 skyHorizon,
  int mode, int subMode, vec2 fragCoord,
  out int stepsTaken, out int skippedSteps, out int detailFetches, out int detailSkips
) {
  stepsTaken = 0; skippedSteps = 0; detailFetches = 0; detailSkips = 0;
  int baseFetches = 0;

  if (uLayerCumulus == 0 || rd.y <= 0.002) return vec4(0.0, 0.0, 0.0, 1.0);

  // Curved planetary shell intersection (no horizon pile-up!)
  float t0 = intersectShell(ro.y, rd.y, CLOUD_BASE);
  float t1 = intersectShell(ro.y, rd.y, CLOUD_TOP);
  t1 = min(t1, t0 + MAX_SPAN);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);

  int maxSteps = max(uSteps, 1);
  float dt = (t1 - t0) / float(maxSteps);

  int jitterKind = (mode == 2) ? subMode : 4;
  if (mode == 2 && subMode == 0) jitterKind = 0;
  float jitter = sampleJitter(fragCoord, jitterKind, uFrameIndex);
  float t = t0 + dt * jitter;

  float T = 1.0;
  vec3 acc = vec3(0.0);
  float cosTheta = dot(rd, sunDir);
  float sunY = clamp(sunDir.y, 0.0, 1.0);
  vec3 sunCol = mix(vec3(1.0, 0.42, 0.16), vec3(1.0, 0.95, 0.86), smoothstep(0.04, 0.34, sunY)) * 2.55;
  // Sky-coupled ambient colors: cool shadowed undersides + sky-lit crests
  vec3 ambBase = mix(skyZenith * 0.65, skyHorizon * 0.48, 0.45);
  vec3 ambTop  = mix(skyHorizon * 0.85, vec3(0.65, 0.74, 0.88), smoothstep(0.06, 0.36, sunY)) * 0.72;

  float horizSpeed = max(length(rd.xz), 1e-4);
  vec2 wind = vec2(uTime * 0.28, uTime * 0.09);

  bool useMipSkip  = (mode == 0 && subMode == 1);
  bool useSdfSkip  = (mode == 0 && subMode == 2) || (mode == 3) || (mode == 4);
  bool useSunCache = (mode == 4 && subMode == 1);

  for (int i = 0; i < 256; i++) {
    if (i >= maxSteps || t >= t1 || T < 0.01) break;
    vec3 p = ro + rd * t;

    if (useMipSkip) {
      vec2 wuv = worldToWeatherUV(p.xz);
      float m3 = textureLod(uWeatherMaxMip, wuv, 3.0).r;
      if (m3 <= 0.001) { skippedSteps++; t += distToNextMipCell(p.xz + wind + 0.5 * uWeatherWorldSize, rd.xz, uCellWorld * 8.0); continue; }
      float m2 = textureLod(uWeatherMaxMip, wuv, 2.0).r;
      if (m2 <= 0.001) { skippedSteps++; t += distToNextMipCell(p.xz + wind + 0.5 * uWeatherWorldSize, rd.xz, uCellWorld * 4.0); continue; }
      float m1 = textureLod(uWeatherMaxMip, wuv, 1.0).r;
      if (m1 <= 0.001) { skippedSteps++; t += distToNextMipCell(p.xz + wind + 0.5 * uWeatherWorldSize, rd.xz, uCellWorld * 2.0); continue; }
      float m0 = textureLod(uWeatherMaxMip, wuv, 0.0).r;
      if (m0 <= 0.001) { skippedSteps++; t += max(dt, uCellWorld * 0.5); continue; }
    } else if (useSdfSkip) {
      vec2 wuv = worldToWeatherUV(p.xz);
      float dSafe = texture(uWeatherSDF, wuv).r * uSdfMaxWorld;
      if (dSafe > dt * horizSpeed) { skippedSteps++; t += max(dSafe / horizSpeed, dt); continue; }
    }

    stepsTaken++;
    float d = sampleCloudDensity(p, t, mode, subMode, baseFetches, detailFetches, detailSkips);
    if (d > 0.002) {
      float alt = planetAltitude(p);
      float h = clamp((alt - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0.0, 1.0);
      float sigma = d * uDensity;
      float rawTau = useSunCache ? sampleSunCache(p, h) : lightMarch(p, sunDir, baseFetches, detailFetches, detailSkips);
      float tauL = rawTau * uDensity * uShadowDepth;

      // Multi-scattering 3-octave (ES-015) + Dual-lobe HG + Powder (ES-016)
      float ms = 0.0;
      float a = 1.0, b = 1.0, c = 1.0;
      for (int oct = 0; oct < 3; oct++) {
        float pOct = mix(hgPhase(cosTheta, 0.78 * c), hgPhase(cosTheta, -0.28 * c), 0.30);
        ms += a * exp(-tauL * b) * pOct;
        a *= 0.46; b *= 0.34; c *= 0.52;
      }
      float silverBoost = 1.0 + uSilver * pow(max(cosTheta, 0.0), 6.0) * exp(-tauL * 0.50);
      float powder = 0.32 + 1.10 * (1.0 - exp(-2.4 * d * dt * uDensity));
      vec3 direct = sunCol * ms * silverBoost * mix(1.0, powder, smoothstep(0.45, -0.25, cosTheta));

      vec3 ambient = mix(ambBase, ambTop, smoothstep(0.06, 0.88, h)) * (0.55 + 0.45 * exp(-tauL * 0.45));
      vec3 S = direct + ambient;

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

vec3 applyLook(vec3 col) {
  col *= uExposure;
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = clamp(col, 0.0, 1.0);
  col = pow(col, vec3(1.0 / 2.2));
  col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);
  return col;
}

void main() {
  vec2 uv = vUv;
  int sub = (uSplitEnable == 1) ? ((uv.x < uSplit) ? uLeftSubMode : uRightSubMode) : uSubMode;

  if (uDiagnostic == 5) {
    vec2 wuv = fract(uv + vec2(uTime * 0.28, uTime * 0.09) / uWeatherWorldSize);
    vec4 w = texture(uWeather, wuv);
    float m0 = textureLod(uWeatherMaxMip, wuv, 0.0).r;
    float sdf = texture(uWeatherSDF, wuv).r;
    vec3 c = (m0 > 0.001)
      ? mix(vec3(0.20, 0.65, 0.52), vec3(1.0, 0.96, 0.90), w.r)
      : mix(vec3(0.05, 0.10, 0.26), vec3(0.18, 0.45, 0.82), sdf) + vec3(0.05, 0.10, 0.18) * (0.5 + 0.5 * sin(sdf * 52.0));
    // Subtle magenta overlay showing Layer 2 Altocumulus footprint
    c += vec3(0.28, 0.08, 0.26) * w.b * 0.45;
    if (uSplitEnable == 1 && abs(uv.x - uSplit) < 1.5 / uResolution.x) c = vec3(1.0, 0.85, 0.35);
    fragColor = vec4(c, 1.0);
    return;
  }

  if (uDiagnostic == 6) {
    float j = sampleJitter(floor(gl_FragCoord.xy / 4.0), (uMode == 2) ? sub : 4, uFrameIndex);
    vec3 c = vec3(j);
    if (uSplitEnable == 1 && abs(uv.x - uSplit) < 1.5 / uResolution.x) c = vec3(1.0, 0.85, 0.35);
    fragColor = vec4(c, 1.0);
    return;
  }

  vec2 p = (uv * 2.0 - 1.0) * vec2(uResolution.x / uResolution.y, 1.0);
  vec3 ro = uCameraPos;
  vec3 fwd = vec3(sin(uYaw) * cos(uPitch), sin(uPitch), cos(uYaw) * cos(uPitch));
  vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, fwd);
  vec3 rd = normalize(fwd * 1.18 + p.x * right + p.y * up);

  float el = radians(uSunElev);
  float az = radians(uSunAzim);
  vec3 sunDir = normalize(vec3(cos(el) * sin(az), sin(el), cos(el) * cos(az)));

  bool usePhysSky = (uPhysicalSky == 1);
  if (uMode == 5) usePhysSky = (sub == 1);
  vec3 skyZenith  = usePhysSky ? physicalSky(vec3(0.0, 1.0, 0.0), sunDir) : simpleSky(vec3(0.0, 1.0, 0.0), sunDir);
  vec3 skyHorizon = usePhysSky ? physicalSky(normalize(vec3(rd.x, 0.06, rd.z)), sunDir) : simpleSky(normalize(vec3(rd.x, 0.06, rd.z)), sunDir);

  int stepsTaken = 0, skippedSteps = 0, detailFetches = 0, detailSkips = 0;
  vec4 cloud = evaluateCloud(ro, rd, sunDir, skyZenith, skyHorizon, uMode, sub, gl_FragCoord.xy, stepsTaken, skippedSteps, detailFetches, detailSkips);

  if (uDiagnostic == 1) { fragColor = vec4(heatMap(float(stepsTaken) / float(max(uSteps, 1))), 1.0); return; }
  if (uDiagnostic == 2) { fragColor = vec4(heatMap(float(skippedSteps) / float(max(stepsTaken + skippedSteps, 1))), 1.0); return; }
  if (uDiagnostic == 3) { fragColor = vec4(heatMap(float(detailFetches) / float(max(uSteps, 1))), 1.0); return; }
  if (uDiagnostic == 4) { fragColor = vec4(vec3(cloud.a), 1.0); return; }
  if (uDiagnostic == 7) {
    float r = clamp(float(stepsTaken) / float(max(uSteps, 1)), 0.0, 1.0);
    float g = clamp(float(skippedSteps) / float(max(stepsTaken + skippedSteps, 1)), 0.0, 1.0);
    float b = clamp(float(detailFetches) / float(max(uSteps, 1)), 0.0, 1.0);
    fragColor = vec4(r, g, b, cloud.a);
    return;
  }

  vec3 sky = usePhysSky ? physicalSky(rd, sunDir) : simpleSky(rd, sunDir);
  float sunY = clamp(sunDir.y, 0.0, 1.0);
  float mu = max(dot(rd, sunDir), 0.0);

  // Layer 3: High-altitude curved wispy Ice Cirrus (9.5 km, visible across the whole upper sky!)
  if (uLayerCirrus == 1 && rd.y > 0.02) {
    float tCir = intersectShell(ro.y, rd.y, CIRRUS_ALT);
    vec3 cp = ro + rd * tCir;
    vec2 wuvC = fract((cp.xz + vec2(uTime * 0.45, uTime * 0.14)) / (uWeatherWorldSize * 1.8) + 0.5);
    float macroCir = texture(uWeather, wuvC).a;
    vec2 cuv = cp.xz * 0.045 + vec2(uTime * 0.015, uTime * 0.005);
    float warp = valueNoise3(vec3(cuv * 1.4, 2.7));
    float streak = valueNoise3(vec3(cuv * vec2(0.85, 4.2) + warp * 1.15, 5.1));
    float fine   = valueNoise3(vec3(cuv * vec2(2.4, 8.8) + streak * 0.75, 8.3));
    float cirD = smoothstep(0.46, 0.90, (streak * 0.62 + fine * 0.38) * (0.45 + 0.75 * macroCir))
                 * smoothstep(0.02, 0.16, rd.y);
    vec3 cirCol = mix(vec3(1.0, 0.62, 0.38), vec3(0.95, 0.97, 1.0), smoothstep(0.04, 0.30, sunY)) * (0.85 + 0.45 * pow(mu, 4.0));
    sky = mix(sky, cirCol, cirD * 0.48);
  }

  // Layer 2: Mid-altitude curved Altocumulus mackerel patches (6.4 km)
  if (uLayerAlto == 1 && rd.y > 0.02) {
    float tAlt = intersectShell(ro.y, rd.y, ALTO_ALT);
    vec3 ap = ro + rd * tAlt;
    vec2 wuvA = fract((ap.xz + vec2(uTime * 0.36, uTime * 0.12)) / (uWeatherWorldSize * 1.25) + 0.5);
    float macroAlto = texture(uWeather, wuvA).b;
    vec3 asp = (ap + vec3(uTime * 0.36, 0.0, uTime * 0.12)) * 0.18;
    float puff = (uUseAtlas == 1) ? texture(uNoiseAtlas, asp).g : valueNoise3(asp * 3.0);
    float altoD = smoothstep(0.36, 0.78, macroAlto * (0.55 + 0.75 * puff)) * smoothstep(0.02, 0.14, rd.y);
    // Cheap directional self-shadow offset along sunDir
    float puffSun = (uUseAtlas == 1) ? texture(uNoiseAtlas, asp + sunDir * 0.12).g : valueNoise3((asp + sunDir * 0.12) * 3.0);
    float altoLit = clamp(0.45 + 0.75 * (puff - puffSun + 0.35), 0.25, 1.15);
    vec3 altoSun = mix(vec3(1.0, 0.52, 0.28), vec3(0.98, 0.96, 0.92), smoothstep(0.04, 0.32, sunY));
    vec3 altoCol = mix(skyZenith * 0.9, altoSun, altoLit * 0.75) * (0.85 + 0.45 * pow(mu, 5.0));
    sky = mix(sky, altoCol, altoD * 0.62);
  }

  // Crisp physical sun disc added BEFORE Layer 1 cumulus compositing so clouds naturally occlude it
  sky += vec3(10.0, 8.0, 5.6) * smoothstep(0.99985, 0.99996, mu);

  // Smooth horizon aerial perspective fade into sky
  float hFade = smoothstep(0.006, uHorizonFade, rd.y);
  vec3 col = mix(sky, sky * cloud.a + cloud.rgb, hFade);

  // EXP-12: Ground plane with projected curved-layer cloud shadows (ES-019)
  if (uGroundEnable == 1 && rd.y < 0.0) {
    float tg = (0.0 - ro.y) / rd.y;
    vec3 gp = ro + rd * tg;
    float sY = max(sunDir.y, 0.12);
    vec3 proj = gp + sunDir * ((CLOUD_BASE + 1.0 - gp.y) / sY);
    float shadowCov = texture(uWeather, worldToWeatherUV(proj.xz)).r;
    float shadow = 1.0 - smoothstep(uWeatherActiveThresh, uWeatherActiveThresh + 0.35, shadowCov) * 0.72;
    vec3 groundAlbedo = mix(vec3(0.07, 0.09, 0.07), vec3(0.12, 0.11, 0.09), valueNoise3(gp * 0.35));
    vec3 groundCol = groundAlbedo * (skyZenith * 0.9 + vec3(0.95, 0.88, 0.76) * shadow * smoothstep(0.02, 0.32, sunDir.y));
    float fog = 1.0 - exp(-tg * 0.035);
    col = mix(groundCol, skyHorizon * 0.92, clamp(fog, 0.0, 1.0));
  }

  col = applyLook(col);
  if (uSplitEnable == 1 && abs(uv.x - uSplit) < 1.5 / uResolution.x) {
    col = vec3(1.0, 0.85, 0.35);
  }
  fragColor = vec4(col, 1.0);
}`;

// ---- EXP-07: True Camera-Rotation Motion Reprojection + 3x3 Neighborhood Clamping (ES-011) ----
export const TEMPORAL_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uCurrent;
uniform sampler2D uHistory;
uniform vec2 uResolution;
uniform float uBlend;
uniform int uReset;
uniform float uYaw;
uniform float uPitch;
uniform float uPrevYaw;
uniform float uPrevPitch;

vec3 rayFromAngles(vec2 uv, float yaw, float pitch, float aspect) {
  vec2 p = (uv * 2.0 - 1.0) * vec2(aspect, 1.0);
  vec3 fwd = vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
  vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, fwd);
  return normalize(fwd * 1.18 + p.x * right + p.y * up);
}

void main() {
  vec4 cur = texture(uCurrent, vUv);
  if (uReset == 1 || uBlend >= 0.999) {
    fragColor = cur;
    return;
  }

  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec3 rd = rayFromAngles(vUv, uYaw, uPitch, aspect);

  // Project current world ray direction into PREVIOUS camera basis
  vec3 pFwd = vec3(sin(uPrevYaw) * cos(uPrevPitch), sin(uPrevPitch), cos(uPrevYaw) * cos(uPrevPitch));
  vec3 pRight = normalize(cross(pFwd, vec3(0.0, 1.0, 0.0)));
  vec3 pUp = cross(pRight, pFwd);

  float zProj = dot(rd, pFwd);
  if (zProj <= 0.05) {
    fragColor = cur;
    return;
  }
  vec2 prevP = vec2(dot(rd, pRight), dot(rd, pUp)) * (1.18 / zProj);
  vec2 prevUv = vec2(prevP.x / aspect, prevP.y) * 0.5 + 0.5;

  if (prevUv.x < 0.002 || prevUv.x > 0.998 || prevUv.y < 0.002 || prevUv.y > 0.998) {
    fragColor = cur;
    return;
  }

  // 3x3 neighborhood min/max color clamp prevents ghosting during fast orbit or wind
  vec2 texel = 1.0 / uResolution;
  vec3 cMin = cur.rgb, cMax = cur.rgb;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec3 s = texture(uCurrent, vUv + vec2(float(dx), float(dy)) * texel).rgb;
      cMin = min(cMin, s);
      cMax = max(cMax, s);
    }
  }
  vec3 hist = clamp(texture(uHistory, prevUv).rgb, cMin, cMax);
  fragColor = vec4(mix(hist, cur.rgb, uBlend), 1.0);
}`;

export const EXPERIMENTS = [
  {
    id: "EXP-02", short: "EXP-02 Skip", mode: 0,
    title: "Empty-Space Skipping (Mip vs SDF)",
    math: "ES-003 max-density mip: zero parent guarantees empty children. ES-002 periodic 2D SDF subtracts √2·Δx for strict lower-bound skipping across discrete cloud islands.",
    subModes: [
      { id: 0, label: "Blind" },
      { id: 1, label: "Max-Mip (ES-003)" },
      { id: 2, label: "2D SDF (ES-002)" }
    ]
  },
  {
    id: "EXP-03", short: "EXP-03 Bounds", mode: 1,
    title: "Hierarchical & Dual-Bound Rejection",
    math: "ES-004 skips detail outside base or beyond 24 km. ES-005 skips detail when empty OR saturated opaque core — exact mathematical equivalence.",
    subModes: [
      { id: 0, label: "Full Detail" },
      { id: 1, label: "LOD (ES-004)" },
      { id: 2, label: "Dual-Bound (ES-005)" }
    ]
  },
  {
    id: "EXP-08", short: "EXP-08 Jitter", mode: 2,
    title: "Sampling Sequences (Raw Single-Frame)",
    math: "Offsets ray start t₀ = t_entry + Δt·j(x,y) without temporal blur so banding vs frequency distribution stays directly visible.",
    subModes: [
      { id: 0, label: "Uniform" },
      { id: 1, label: "White" },
      { id: 2, label: "Bayer 4×4" },
      { id: 3, label: "R2" },
      { id: 4, label: "IGN Blue" }
    ]
  },
  {
    id: "EXP-07", short: "EXP-07 Reproj", mode: 3,
    title: "Motion-Reprojected Temporal (ES-011)",
    math: "Projects each ray into previous camera (prevYaw, prevPitch) + 3×3 neighborhood color clamping — stays smooth at 16–32 steps even while dragging the camera!",
    subModes: [
      { id: 0, label: "Single Frame" },
      { id: 1, label: "Motion Reproj" }
    ]
  },
  {
    id: "EXP-09", short: "EXP-09 Light", mode: 4,
    title: "Cached Sun Illumination (ES-014)",
    math: "Replaces the 5-step inner-loop shadow ray march with 1 texture fetch into a live 128² GPU sun optical-depth pre-pass cache.",
    subModes: [
      { id: 0, label: "5-Step Shadow" },
      { id: 1, label: "Cached Sun (ES-014)" }
    ]
  },
  {
    id: "EXP-11", short: "EXP-11 Sky", mode: 5,
    title: "Sky Atmosphere Model",
    math: "Compares simple gradient sky vs calibrated Rayleigh + Mie + Chappuis Ozone scattering coupled directly into cloud ambient light.",
    subModes: [
      { id: 0, label: "Simple Gradient" },
      { id: 1, label: "Rayleigh+Mie+Ozone" }
    ]
  }
];

export const LOOK_PRESETS = [
  { id: "fair",    label: "Fair Cumulus",    elev: 28, azim: 24, cov: 0.44, density: 1.85, shadow: 1.45, silver: 0.55, erosion: 0.28, curl: 0.22, exposure: 1.00, contrast: 1.12, haze: 0.14, cumulus: 1, alto: 1, cirrus: 1, physSky: 1, ground: 1 },
  { id: "sunset",  label: "Golden Sunset",   elev: 7,  azim: 18, cov: 0.48, density: 1.95, shadow: 1.55, silver: 0.95, erosion: 0.28, curl: 0.26, exposure: 1.15, contrast: 1.18, haze: 0.12, cumulus: 1, alto: 1, cirrus: 1, physSky: 1, ground: 1 },
  { id: "storm",   label: "Storm Towers",    elev: 18, azim: -42, cov: 0.66, density: 2.50, shadow: 1.95, silver: 0.35, erosion: 0.30, curl: 0.32, exposure: 0.92, contrast: 1.24, haze: 0.13, cumulus: 1, alto: 1, cirrus: 0, physSky: 1, ground: 1 },
  { id: "silver",  label: "Silver Lining",   elev: 22, azim: 12, cov: 0.50, density: 2.10, shadow: 1.65, silver: 1.25, erosion: 0.29, curl: 0.24, exposure: 1.00, contrast: 1.18, haze: 0.14, cumulus: 1, alto: 0, cirrus: 1, physSky: 1, ground: 1 },
  { id: "highsky", label: "High Layers",     elev: 34, azim: 36, cov: 0.24, density: 1.65, shadow: 1.30, silver: 0.45, erosion: 0.26, curl: 0.20, exposure: 1.02, contrast: 1.10, haze: 0.15, cumulus: 1, alto: 1, cirrus: 1, physSky: 1, ground: 1 }
];
