// EARTH SKY Studio v0.03 — Wave 3 Accessible & Editable GLSL ES 3.00 Shaders
// Upgrades over v0.02:
//   - Rich, sculpted cumulus layer (BASE=1.3, TOP=5.2) + live Contrast / Exposure / Density / Shadow Depth / Silver / Erosion / Horizon Fade
//   - Crisp physical sun disc occluded naturally behind clouds (inspired by cloud_test_sky.glsl)
//   - Span clamping (min(t1, t0 + maxSpan)) + smooth horizon haze fade
//   - EXP-11: Analytical Rayleigh + Mie + Ozone Sky Atmosphere (ES-017/ES-018)
//   - EXP-12: Ground plane with live projected cloud shadows (ES-019)
//   - EXP-07: Real ping-pong temporal accumulation pass (ES-011)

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
uniform float uYaw;
uniform float uPitch;
uniform float uSunElev;
uniform float uSunAzim;
uniform float uCoverage;
uniform int uSteps;
uniform int uMode;          // 0=EXP-02 Skip, 1=EXP-03 Bounds, 2=EXP-08 Jitter, 3=EXP-07 Temporal, 4=EXP-11 Sky
uniform int uSubMode;
uniform int uUseAtlas;
uniform int uDiagnostic;    // 0=beauty, 1=steps, 2=skips, 3=detail, 4=transmittance, 5=weather/SDF, 6=jitter
uniform float uSplit;
uniform int uSplitEnable;
uniform int uLeftSubMode;
uniform int uRightSubMode;
uniform int uFrameIndex;
uniform int uGroundEnable;
uniform int uPhysicalSky;   // 1=EXP-11 Rayleigh+Mie+Ozone, 0=simple gradient

// Look & contrast live controls
uniform float uExposure;
uniform float uContrast;
uniform float uDensity;
uniform float uShadowDepth;
uniform float uSilver;
uniform float uErosion;
uniform float uHorizonFade;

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
const float CLOUD_TOP  = 4.6;
const float MAX_SPAN   = 24.0;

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
  // Subtle temporal phase shift only in EXP-07 Temporal mode so EXP-08 shows raw single-frame pattern
  vec2 offset = (uMode == 3) ? vec2(float(frameIdx & 63) * 1.61803, float(frameIdx & 63) * 2.71828) : vec2(0.0);
  if (jitterMode == 1) return hash21(fc + offset);
  if (jitterMode == 2) return bayer4(ivec2(fc + offset));
  if (jitterMode == 3) return r2Sequence(fc + offset);
  if (jitterMode == 4) return ignBlueApprox(fc + offset);
  return 0.5;
}

vec2 worldToWeatherUV(vec2 xz) {
  vec2 wind = vec2(uTime * 0.34, uTime * 0.11);
  return fract((xz + wind) / uWeatherWorldSize + 0.5);
}

float heightGradient(float h, float cloudType) {
  // Crisp flat bottom + towering sculpted billow tops
  float stratus = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.26, 0.52, h));
  float cumulus = smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(0.52, 1.0, h));
  return mix(stratus, cumulus, clamp(cloudType, 0.25, 1.0));
}

float sampleCloudDensity(
  vec3 p, float distCam, int mode, int subMode,
  inout int baseFetches, inout int detailFetches, inout int detailSkips
) {
  float h = (p.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE);
  if (h <= 0.0 || h >= 1.0) return 0.0;

  vec2 wuv = worldToWeatherUV(p.xz);
  vec4 weather = texture(uWeather, wuv);
  float wCov = weather.r;
  if (wCov <= uWeatherActiveThresh) return 0.0;

  float hGrad = heightGradient(h, weather.g);
  if (hGrad <= 0.001) return 0.0;

  vec3 wind3 = vec3(uTime * 0.34, 0.0, uTime * 0.11);
  // Higher world-space sampling frequency (~2.6x v0.03 initial) for crisp sculpted cumulus puffs
  vec3 sp = (p + wind3) * 0.24;

  float remappedCov = clamp((wCov - uWeatherActiveThresh) / max(1.0 - uWeatherActiveThresh, 0.05), 0.0, 1.0);
  baseFetches++;

  float baseShape = 0.0;
  if (uUseAtlas == 1) {
    vec4 bt = texture(uNoiseAtlas, sp);
    float lf = 0.625 * bt.g + 0.25 * bt.b + 0.125 * bt.a;
    // Sharper cumulus shaping: clear separation between cloud islands and blue sky
    baseShape = mix(bt.r, lf, 0.38) * hGrad * (0.58 + 0.88 * remappedCov);
  } else {
    baseShape = fbm4(sp * 2.4) * hGrad * (0.58 + 0.88 * remappedCov);
  }

  float thresh = mix(0.50, 0.20, uCoverage);
  float baseDensity = (baseShape - thresh) * 4.4;

  float erosionAmp = uErosion * (1.0 - h * 0.35);
  float maxDelta = 0.0;
  float minDelta = -erosionAmp * 4.4;

  bool doLod  = (mode == 1 && subMode == 1);
  bool doDual = (mode == 1 && subMode == 2);

  if (doLod) {
    if (baseDensity <= 0.0 || distCam > 22.0) {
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
    vec3 dt = texture(uNoiseAtlas, sp * 3.1 + vec3(0.19, 0.37, 0.11)).gba;
    detail = 0.625 * dt.x + 0.25 * dt.y + 0.125 * dt.z;
  } else {
    detail = valueNoise3(sp * 8.5);
  }
  return clamp((baseShape - (1.0 - detail) * erosionAmp - thresh) * 4.4, 0.0, 1.0);
}

float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 1e-4), 1.5));
}

// ---- EXP-11: Analytical Rayleigh + Mie + Ozone Sky Atmosphere (ES-017 / ES-018) ----
vec3 physicalSky(vec3 rd, vec3 sunDir) {
  float mu = max(dot(rd, sunDir), 0.0);
  float y = max(rd.y, 0.002);
  float sunY = clamp(sunDir.y, -0.05, 1.0);

  // Chapman-like airmass approximation along view and sun rays
  float airView = 1.0 / (y + 0.085 * pow(max(y + 0.15, 0.01), -0.35));
  float airSun  = 1.0 / (max(sunY, 0.01) + 0.095 * pow(max(sunY + 0.15, 0.01), -0.35));

  // Wavelength-dependent Rayleigh + Ozone optical depth
  vec3 betaR = vec3(0.055, 0.130, 0.310);
  vec3 betaO = vec3(0.040, 0.042, 0.004); // Chappuis ozone band gives rich blue/peach twilight
  vec3 extSun  = exp(-(betaR * 1.45 + betaO * 0.55) * airSun);
  vec3 extView = exp(-(betaR * 0.32 + betaO * 0.18) * airView);

  float rayPhase = 0.75 * (1.0 + mu * mu);
  float miePhase = hgPhase(mu, 0.76) * 1.6;

  vec3 dayBlue   = vec3(0.08, 0.24, 0.62);
  vec3 zenithCol = mix(vec3(0.03, 0.07, 0.22), dayBlue, smoothstep(-0.02, 0.32, sunY));
  vec3 horizonCol = mix(vec3(0.95, 0.42, 0.18), vec3(0.54, 0.72, 0.94), smoothstep(0.02, 0.38, sunY));

  vec3 sky = mix(horizonCol, zenithCol, pow(clamp(rd.y, 0.0, 1.0), 0.48));
  sky = sky * (0.65 + 0.35 * extView) + extSun * (rayPhase * 0.18 + miePhase * 0.38) * smoothstep(-0.04, 0.18, sunY);
  // Subtle warm belt near horizon away from or toward sun during golden hour
  float sunsetBand = exp(-abs(rd.y) * 7.5) * (1.0 - smoothstep(0.05, 0.45, sunY));
  sky += vec3(0.85, 0.32, 0.12) * sunsetBand * (0.35 + 0.65 * mu);
  return sky;
}

vec3 simpleSky(vec3 rd, vec3 sunDir) {
  float up = clamp(rd.y, 0.0, 1.0);
  vec3 col = mix(vec3(0.58, 0.74, 0.90), vec3(0.14, 0.32, 0.68), pow(up, 0.55));
  float s = max(dot(rd, sunDir), 0.0);
  return col + vec3(1.0, 0.76, 0.48) * (0.20 * pow(s, 8.0) + 0.25 * pow(s, 64.0));
}

float lightMarch(vec3 p, vec3 sunDir, inout int bf, inout int df, inout int ds) {
  float tau = 0.0;
  float stepLen = 0.42;
  for (int i = 0; i < 5; i++) {
    p += sunDir * stepLen;
    if (p.y > CLOUD_TOP || p.y < CLOUD_BASE) break;
    tau += sampleCloudDensity(p, 999.0, 1, 1, bf, df, ds) * stepLen;
    stepLen *= 1.42;
  }
  return tau;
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
  vec3 ro, vec3 rd, vec3 sunDir, int mode, int subMode, vec2 fragCoord,
  out int stepsTaken, out int skippedSteps, out int detailFetches, out int detailSkips
) {
  stepsTaken = 0; skippedSteps = 0; detailFetches = 0; detailSkips = 0;
  int baseFetches = 0;

  if (rd.y <= 0.015) return vec4(0.0, 0.0, 0.0, 1.0);
  float t0 = (CLOUD_BASE - ro.y) / rd.y;
  float t1 = (CLOUD_TOP  - ro.y) / rd.y;
  if (t0 > t1) { float tmp = t0; t0 = t1; t1 = tmp; }
  t0 = max(t0, 0.0);
  // Span clamping from cloud_test_sky.glsl keeps step dt crisp at shallow grazing angles
  t1 = min(t1, t0 + MAX_SPAN);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);

  int maxSteps = max(uSteps, 1);
  float dt = (t1 - t0) / float(maxSteps);

  int jitterKind = (mode == 2) ? subMode : ((mode == 3) ? 4 : 4);
  if (mode == 2 && subMode == 0) jitterKind = 0;
  float jitter = sampleJitter(fragCoord, jitterKind, uFrameIndex);
  float t = t0 + dt * jitter;

  float T = 1.0;
  vec3 acc = vec3(0.0);
  float cosTheta = dot(rd, sunDir);
  float sunY = clamp(sunDir.y, 0.0, 1.0);
  vec3 sunCol = mix(vec3(1.0, 0.44, 0.18), vec3(1.0, 0.96, 0.88), smoothstep(0.04, 0.36, sunY)) * 3.1;
  vec3 ambBase = mix(vec3(0.16, 0.20, 0.32), vec3(0.24, 0.34, 0.54), smoothstep(0.02, 0.35, sunY));
  vec3 ambTop  = mix(vec3(0.55, 0.42, 0.38), vec3(0.58, 0.72, 0.92), smoothstep(0.02, 0.35, sunY));

  float horizSpeed = max(length(rd.xz), 1e-4);
  vec2 wind = vec2(uTime * 0.34, uTime * 0.11);

  bool useMipSkip = (mode == 0 && subMode == 1);
  bool useSdfSkip = (mode == 0 && subMode == 2) || (mode == 3);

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
      float sigma = d * uDensity;
      float tauL = lightMarch(p, sunDir, baseFetches, detailFetches, detailSkips) * uDensity * uShadowDepth;

      // Multi-scattering 3-octave (ES-015) + Dual-lobe HG + Powder (ES-016)
      float ms = 0.0;
      float a = 1.0, b = 1.0, c = 1.0;
      for (int oct = 0; oct < 3; oct++) {
        float pOct = mix(hgPhase(cosTheta, 0.76 * c), hgPhase(cosTheta, -0.28 * c), 0.30);
        ms += a * exp(-tauL * b) * pOct;
        a *= 0.48; b *= 0.36; c *= 0.52;
      }
      float silverBoost = 1.0 + uSilver * pow(max(cosTheta, 0.0), 6.0) * exp(-tauL * 0.55);
      float powder = 0.38 + 1.05 * (1.0 - exp(-2.2 * d * dt * uDensity));
      vec3 direct = sunCol * ms * silverBoost * mix(1.0, powder, smoothstep(0.45, -0.25, cosTheta));

      float h = clamp((p.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0.0, 1.0);
      vec3 ambient = mix(ambBase, ambTop, smoothstep(0.05, 0.90, h)) * (0.62 + 0.38 * exp(-tauL * 0.4));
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
  // ACES-like filmic tonemap
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  col = clamp(col, 0.0, 1.0);
  // Perceptual contrast pivot around mid-tone
  col = pow(col, vec3(1.0 / 2.2));
  col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);
  return col;
}

void main() {
  vec2 uv = vUv;
  int sub = (uSplitEnable == 1) ? ((uv.x < uSplit) ? uLeftSubMode : uRightSubMode) : uSubMode;

  if (uDiagnostic == 5) {
    vec2 wuv = fract(uv + vec2(uTime * 0.34, uTime * 0.11) / uWeatherWorldSize);
    float cov = texture(uWeather, wuv).r;
    float m0 = textureLod(uWeatherMaxMip, wuv, 0.0).r;
    float sdf = texture(uWeatherSDF, wuv).r;
    vec3 c = (m0 > 0.001)
      ? mix(vec3(0.24, 0.68, 0.52), vec3(1.0, 0.96, 0.90), cov)
      : mix(vec3(0.05, 0.11, 0.28), vec3(0.18, 0.45, 0.82), sdf) + vec3(0.05, 0.10, 0.18) * (0.5 + 0.5 * sin(sdf * 52.0));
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
  vec3 rd = normalize(fwd * 1.28 + p.x * right + p.y * up);

  float el = radians(uSunElev);
  float az = radians(uSunAzim);
  vec3 sunDir = normalize(vec3(cos(el) * sin(az), sin(el), cos(el) * cos(az)));

  int stepsTaken = 0, skippedSteps = 0, detailFetches = 0, detailSkips = 0;
  vec4 cloud = evaluateCloud(ro, rd, sunDir, uMode, sub, gl_FragCoord.xy, stepsTaken, skippedSteps, detailFetches, detailSkips);

  if (uDiagnostic == 1) { fragColor = vec4(heatMap(float(stepsTaken) / float(max(uSteps, 1))), 1.0); return; }
  if (uDiagnostic == 2) { fragColor = vec4(heatMap(float(skippedSteps) / float(max(stepsTaken + skippedSteps, 1))), 1.0); return; }
  if (uDiagnostic == 3) { fragColor = vec4(heatMap(float(detailFetches) / float(max(uSteps, 1))), 1.0); return; }
  if (uDiagnostic == 4) { fragColor = vec4(vec3(cloud.a), 1.0); return; }
  // Diagnostic 7: Exact linear encoded telemetry for fast CPU Step-Score readback
  // R = activeSteps/maxSteps, G = skippedSteps/(active+skipped), B = detailFetches/maxSteps
  if (uDiagnostic == 7) {
    float r = clamp(float(stepsTaken) / float(max(uSteps, 1)), 0.0, 1.0);
    float g = clamp(float(skippedSteps) / float(max(stepsTaken + skippedSteps, 1)), 0.0, 1.0);
    float b = clamp(float(detailFetches) / float(max(uSteps, 1)), 0.0, 1.0);
    fragColor = vec4(r, g, b, cloud.a);
    return;
  }

  bool usePhysSky = (uPhysicalSky == 1);
  if (uMode == 4) usePhysSky = (sub == 1);
  vec3 sky = usePhysSky ? physicalSky(rd, sunDir) : simpleSky(rd, sunDir);

  // High-altitude wispy cirrus layer (ES-021 hybrid sky detail) behind volumetric cumulus
  if (rd.y > 0.04) {
    vec2 cuv = (rd.xz / max(rd.y, 0.06)) * 0.22 + vec2(uTime * 0.008, uTime * 0.003);
    float warp = valueNoise3(vec3(cuv * 1.4, 2.7));
    float streak = valueNoise3(vec3(cuv * vec2(1.1, 4.6) + warp * 0.9, 5.1));
    float fine   = valueNoise3(vec3(cuv * vec2(2.8, 9.2) + streak * 0.6, 8.3));
    float cirrus = smoothstep(0.56, 0.92, streak * 0.65 + fine * 0.35) * smoothstep(0.04, 0.24, rd.y);
    vec3 cirCol = mix(vec3(1.0, 0.72, 0.52), vec3(0.95, 0.97, 1.0), smoothstep(0.04, 0.30, sunDir.y));
    sky = mix(sky, cirCol, cirrus * 0.28);
  }

  // Crisp physical sun disc added BEFORE cloud compositing so clouds naturally occlude it
  sky += vec3(9.0, 7.2, 5.2) * smoothstep(0.99985, 0.99996, dot(rd, sunDir));

  // Smooth horizon haze fade (cloud_test_sky.glsl)
  float hFade = smoothstep(0.015, uHorizonFade, rd.y);
  vec3 col = mix(sky, sky * cloud.a + cloud.rgb, hFade);

  // EXP-12: Optional ground plane with projected live cloud shadows (ES-019)
  if (uGroundEnable == 1 && rd.y < 0.0) {
    float tg = (0.0 - ro.y) / rd.y;
    vec3 gp = ro + rd * tg;
    float sunY = max(sunDir.y, 0.12);
    // Project point along sun ray onto cloud layer midpoint
    vec3 proj = gp + sunDir * ((CLOUD_BASE + 1.0 - gp.y) / sunY);
    float shadowCov = texture(uWeather, worldToWeatherUV(proj.xz)).r;
    float shadow = 1.0 - smoothstep(uWeatherActiveThresh, uWeatherActiveThresh + 0.35, shadowCov) * 0.68;
    vec3 groundAlbedo = mix(vec3(0.09, 0.11, 0.08), vec3(0.14, 0.13, 0.10), valueNoise3(gp * 0.25));
    vec3 groundCol = groundAlbedo * (vec3(0.32, 0.42, 0.58) + vec3(0.95, 0.88, 0.76) * shadow * smoothstep(0.02, 0.35, sunDir.y));
    float fog = 1.0 - exp(-tg * 0.032);
    col = mix(groundCol, sky * 0.85, clamp(fog, 0.0, 1.0));
  }

  col = applyLook(col);
  if (uSplitEnable == 1 && abs(uv.x - uSplit) < 1.5 / uResolution.x) {
    col = vec3(1.0, 0.85, 0.35);
  }
  fragColor = vec4(col, 1.0);
}`;

// EXP-07: Ping-Pong Temporal Accumulation Pass (ES-011)
export const TEMPORAL_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uCurrent;
uniform sampler2D uHistory;
uniform float uBlend;      // 0.08..1.0 (lower = smoother, 1.0 = disabled)
uniform int uReset;
void main() {
  vec4 cur = texture(uCurrent, vUv);
  if (uReset == 1 || uBlend >= 0.999) {
    fragColor = cur;
    return;
  }
  vec4 hist = texture(uHistory, vUv);
  fragColor = mix(hist, cur, uBlend);
}`;

export const EXPERIMENTS = [
  {
    id: "EXP-02", short: "EXP-02 Skip", mode: 0,
    title: "Empty-Space Skipping (Mip vs SDF)",
    math: "ES-003 max-density mip: zero parent cell guarantees empty children. ES-002 periodic 2D SDF subtracts √2·Δx so bilinear sampling stays strictly conservative.",
    subModes: [
      { id: 0, label: "Blind" },
      { id: 1, label: "Max-Mip (ES-003)" },
      { id: 2, label: "2D SDF (ES-002)" }
    ]
  },
  {
    id: "EXP-03", short: "EXP-03 Bounds", mode: 1,
    title: "Hierarchical & Dual-Bound Rejection",
    math: "ES-004 skips detail when base ≤ 0 or far away. ES-005 skips detail when base ≤ 0 (empty) OR base + Δ_min ≥ 1 (saturated opaque core) — exact equivalence.",
    subModes: [
      { id: 0, label: "Full Detail" },
      { id: 1, label: "LOD (ES-004)" },
      { id: 2, label: "Dual-Bound (ES-005)" }
    ]
  },
  {
    id: "EXP-08", short: "EXP-08 Jitter", mode: 2,
    title: "Sampling Sequences (Raw Single-Frame)",
    math: "Offets ray start t₀ = t_entry + Δt·j(x,y) without temporal blur so banding, grain, and frequency spectrum stay directly visible.",
    subModes: [
      { id: 0, label: "Uniform" },
      { id: 1, label: "White" },
      { id: 2, label: "Bayer 4×4" },
      { id: 3, label: "R2" },
      { id: 4, label: "IGN Blue" }
    ]
  },
  {
    id: "EXP-07", short: "EXP-07 Temp", mode: 3,
    title: "Temporal Accumulation + IGN Jitter",
    math: "Accumulates shifted IGN samples across frames via EMA history buffer. Resets automatically whenever camera, sun, or look controls move.",
    subModes: [
      { id: 0, label: "Single Frame" },
      { id: 1, label: "Temporal EMA" }
    ]
  },
  {
    id: "EXP-11", short: "EXP-11 Sky", mode: 4,
    title: "Sky Atmosphere Model",
    math: "Compares simple gradient sky vs analytical Rayleigh + Mie + Chappuis Ozone scattering (Chapman optical-depth approximation, ES-017/ES-018).",
    subModes: [
      { id: 0, label: "Simple Gradient" },
      { id: 1, label: "Rayleigh+Mie+Ozone" }
    ]
  }
];

export const LOOK_PRESETS = [
  { id: "fair",    label: "Fair Cumulus",    elev: 26, azim: 24, cov: 0.42, density: 1.95, shadow: 1.35, silver: 0.55, erosion: 0.28, exposure: 1.06, contrast: 1.15, haze: 0.18, physSky: 1, ground: 1 },
  { id: "sunset",  label: "Golden Sunset",   elev: 7,  azim: 18, cov: 0.46, density: 2.05, shadow: 1.45, silver: 0.90, erosion: 0.28, exposure: 1.16, contrast: 1.20, haze: 0.15, physSky: 1, ground: 1 },
  { id: "storm",   label: "Storm Contrast",  elev: 18, azim: -45, cov: 0.62, density: 2.55, shadow: 1.85, silver: 0.35, erosion: 0.30, exposure: 0.96, contrast: 1.30, haze: 0.16, physSky: 1, ground: 1 },
  { id: "silver",  label: "Silver Lining",   elev: 22, azim: 8,  cov: 0.48, density: 2.15, shadow: 1.60, silver: 1.20, erosion: 0.28, exposure: 1.04, contrast: 1.22, haze: 0.18, physSky: 1, ground: 1 },
  { id: "overcast",label: "High Overcast",   elev: 40, azim: 45, cov: 0.78, density: 1.75, shadow: 1.15, silver: 0.18, erosion: 0.24, exposure: 1.00, contrast: 1.08, haze: 0.22, physSky: 1, ground: 0 }
];
