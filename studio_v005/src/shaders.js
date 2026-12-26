// EARTH SKY Studio v0.05 — Living Weather & 3D Fly-Through Volumetric Sky Engine
// New in v0.05 (on top of v0.04's spherical 3-layer + motion reproj + sun cache):
//   1. True 3D Free-Fly Camera (below, INSIDE, and ABOVE the cloud deck up to stratosphere 12 km!)
//   2. Volumetric Crepuscular Sunbeams / God Rays (ES-024) reusing the 2D weather shadow field
//   3. Full 24-Hour Day-to-Night Cycle (-25° to +80°): twilight ozone, starfield occluded by clouds, Moon disc & moonlit clouds
//   4. Cumulonimbus Anvil Tops (tropopause shear) + Localized Rain Shafts / Virga + Internal Sheet Lightning

export const VERTEX_SHADER = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const LIGHT_CACHE_FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform float uCoverage;
uniform vec3 uLightDir;
uniform float uWeatherWorldSize;
uniform float uWeatherActiveThresh;
uniform sampler2D uWeather;
uniform sampler3D uNoiseAtlas;

void main() {
  vec3 lDir = normalize(vec3(uLightDir.x, max(uLightDir.y, 0.14), uLightDir.z));
  vec2 baseXZ = (vUv - 0.5) * uWeatherWorldSize;
  vec2 wind = vec2(uTime * 0.28, uTime * 0.09);

  float hLevels[3] = float[3](2.3, 3.4, 4.5);
  float taus[3] = float[3](0.0, 0.0, 0.0);

  for (int l = 0; l < 3; l++) {
    vec3 p = vec3(baseXZ.x, hLevels[l], baseXZ.y);
    float stepLen = 0.45;
    float acc = 0.0;
    for (int i = 0; i < 6; i++) {
      p += lDir * stepLen;
      float h = (p.y - 1.8) / 3.6;
      if (h >= 1.0) break;
      vec2 wuv = fract((p.xz + wind) / uWeatherWorldSize + 0.5);
      vec4 w = texture(uWeather, wuv);
      if (w.r > uWeatherActiveThresh) {
        float rem = clamp((w.r - uWeatherActiveThresh) / max(1.0 - uWeatherActiveThresh, 0.05), 0.0, 1.0);
        float topH = mix(0.45, 1.0, w.g);
        float hg = smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(topH * 0.62, topH, h));
        vec3 sp = (p + vec3(wind.x, 0.0, wind.y)) * 0.165;
        float b = texture(uNoiseAtlas, sp).r;
        float d = clamp((b * hg * (0.50 + 0.92 * rem) - mix(0.48, 0.16, uCoverage)) * 4.2, 0.0, 1.0);
        acc += d * stepLen;
      }
      stepLen *= 1.35;
    }
    taus[l] = acc;
  }
  fragColor = vec4(clamp(taus[0] / 6.0, 0.0, 1.0), clamp(taus[1] / 6.0, 0.0, 1.0), clamp(taus[2] / 6.0, 0.0, 1.0), 1.0);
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

// Multi-layer & living weather toggles
uniform int uLayerCumulus;
uniform int uLayerAlto;
uniform int uLayerCirrus;
uniform int uGroundEnable;
uniform int uPhysicalSky;
uniform int uGodRaysEnable;
uniform int uRainEnable;
uniform int uLightningEnable;

// Look & weather sliders
uniform float uExposure;
uniform float uContrast;
uniform float uDensity;
uniform float uShadowDepth;
uniform float uSilver;
uniform float uErosion;
uniform float uCurl;
uniform float uAnvil;
uniform float uGodRaysAmt;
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
const float R_EARTH    = 320.0; // km visual curvature scale
const float CLOUD_BASE = 1.8;   // km
const float CLOUD_TOP  = 5.4;   // km
const float ALTO_ALT   = 6.6;   // km
const float CIRRUS_ALT = 9.6;   // km
const float MAX_SPAN   = 28.0;

// Exact cancellation-free 2-root sphere intersection from local (0, h0, 0) along rd
vec2 sphereHits(float h0, float rdY, float alt) {
  float b = (R_EARTH + h0) * rdY;
  float c = (h0 - alt) * (2.0 * R_EARTH + h0 + alt);
  float disc = b * b - c;
  if (disc < 0.0) return vec2(-1.0);
  float s = sqrt(disc);
  return vec2(-b - s, -b + s);
}

// General shell interval [tEnter, tExit] supporting camera BELOW, INSIDE, or ABOVE the cloud deck!
vec2 cloudShellInterval(float h0, float rdY, float altMin, float altMax) {
  vec2 hIn  = sphereHits(h0, rdY, altMin);
  vec2 hOut = sphereHits(h0, rdY, altMax);
  if (hOut.y <= 0.0) return vec2(-1.0);

  if (h0 < altMin) {
    // Below clouds: enter inner shell at hIn.y, exit outer shell at hOut.y
    if (hIn.y <= 0.0 || hOut.y <= hIn.y) return vec2(-1.0);
    return vec2(hIn.y, hOut.y);
  } else if (h0 <= altMax) {
    // Inside cloud layer: start immediately at 0, exit at inner bottom (if looking down) or outer top
    float tExit = (hIn.x > 0.0) ? min(hIn.x, hOut.y) : hOut.y;
    return vec2(0.0, tExit);
  } else {
    // Above clouds (Sea of Clouds!): enter outer top at hOut.x, exit at inner bottom or outer far side
    if (hOut.x <= 0.0) return vec2(-1.0);
    float tExit = (hIn.x > 0.0) ? hIn.x : hOut.y;
    return vec2(hOut.x, tExit);
  }
}

// Single-layer altitude shell hit from either below or above
float hitLayerAlt(float h0, float rdY, float alt) {
  vec2 h = sphereHits(h0, rdY, alt);
  if (h0 < alt) return h.y;
  return h.x;
}

// Translation-invariant cancellation-free altitude above curved planet
float planetAltitude(vec3 pWorld) {
  vec3 pl = vec3(pWorld.x - uCameraPos.x, pWorld.y, pWorld.z - uCameraPos.z);
  vec3 pc = pl + vec3(0.0, R_EARTH, 0.0);
  return (dot(pl, pl) + 2.0 * R_EARTH * pl.y) / (length(pc) + R_EARTH);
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

// Cumulus + Cumulonimbus Anvil vertical shaping
float cumulusHeightProfile(float h, float wType, out float anvilSpread) {
  float topH = mix(0.42, 1.0, clamp(wType, 0.0, 1.0));
  anvilSpread = 0.0;
  if (h >= topH) return 0.0;
  float nh = h / topH;
  float dome = smoothstep(0.0, 0.14, nh) * (1.0 - smoothstep(0.55, 1.0, nh));
  // Tall storm towers spread laterally into flat anvil caps near tropopause!
  float isTower = smoothstep(0.58, 0.92, wType);
  float anvilBand = smoothstep(0.68, 0.86, nh) * (1.0 - smoothstep(0.90, 1.0, nh));
  anvilSpread = isTower * anvilBand * uAnvil;
  return max(dome, anvilSpread * 0.95);
}

float sampleCloudDensity(
  vec3 p, float distCam, int mode, int subMode,
  inout int baseFetches, inout int detailFetches, inout int detailSkips
) {
  float alt = planetAltitude(p);
  float h = (alt - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE);
  if (h <= 0.0 || h >= 1.0) return 0.0;

  // Anvil shear shifts top weather lookup slightly downwind for iconic cumulonimbus overhang
  vec2 anvilShift = vec2(smoothstep(0.65, 1.0, h) * uAnvil * 1.4, smoothstep(0.65, 1.0, h) * uAnvil * 0.45);
  vec2 wuv = worldToWeatherUV(p.xz - anvilShift);
  vec4 weather = texture(uWeather, wuv);
  float wCov = weather.r;
  if (wCov <= uWeatherActiveThresh) return 0.0;

  float anvilSpread = 0.0;
  float hGrad = cumulusHeightProfile(h, weather.g, anvilSpread);
  if (hGrad <= 0.001) return 0.0;

  vec3 wind3 = vec3(uTime * 0.28, 0.0, uTime * 0.09);
  vec3 sheared = p + wind3 + vec3(h * (0.55 + uAnvil * 0.85), 0.0, h * 0.20);
  vec3 sp = sheared * 0.165;

  float remappedCov = clamp((wCov - uWeatherActiveThresh) / max(1.0 - uWeatherActiveThresh, 0.05), 0.0, 1.0);
  float islandMask = smoothstep(0.0, 0.65, remappedCov + anvilSpread * 0.28);
  baseFetches++;

  float baseShape = 0.0;
  vec3 curlOffset = vec3(0.0);
  if (uUseAtlas == 1) {
    vec4 bt = texture(uNoiseAtlas, sp);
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

// ---- 24-Hour Day-to-Night Physical Sky (Rayleigh + Mie + Ozone Twilight + Stars + Moon) ----
vec3 starField(vec3 rd) {
  if (rd.y < 0.0) return vec3(0.0);
  vec3 cell = floor(rd * 260.0);
  float h = hash31(cell);
  if (h < 0.9965) return vec3(0.0);
  vec3 center = normalize(cell + 0.5);
  float d = length(rd - center) * 260.0;
  float mag = pow(clamp(1.0 - d * 2.2, 0.0, 1.0), 4.0) * smoothstep(0.9965, 1.0, h);
  vec3 tint = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.88, 0.72), fract(h * 91.7));
  return tint * mag * 2.8;
}

vec3 physicalSky24h(vec3 rd, vec3 sunDir, vec3 moonDir, float camAlt) {
  float mu = max(dot(rd, sunDir), 0.0);
  float y = max(rd.y, 0.002);
  float sunY = sunDir.y;

  // Altitude thinning: higher up in stratosphere, zenith deepens toward space indigo!
  float altFactor = clamp(1.0 - camAlt / 22.0, 0.35, 1.0);
  float dayAmt = smoothstep(-0.08, 0.18, sunY);
  float twiAmt = smoothstep(-0.24, -0.02, sunY) * (1.0 - smoothstep(0.04, 0.24, sunY));
  float nightAmt = 1.0 - smoothstep(-0.16, 0.04, sunY);

  float airView = 1.0 / (y + 0.085 * pow(max(y + 0.15, 0.01), -0.35));
  float airSun  = 1.0 / (max(sunY, 0.01) + 0.095 * pow(max(sunY + 0.15, 0.01), -0.35));

  vec3 betaR = vec3(0.055, 0.130, 0.310);
  vec3 betaO = vec3(0.040, 0.042, 0.004);
  vec3 extSun  = exp(-(betaR * 1.45 + betaO * 0.55) * airSun);
  vec3 extView = exp(-(betaR * 0.30 + betaO * 0.16) * airView);

  float rayPhase = 0.75 * (1.0 + mu * mu);
  float miePhase = hgPhase(mu, 0.76) * 1.15;

  vec3 nightZen = vec3(0.005, 0.010, 0.026);
  vec3 nightHor = vec3(0.018, 0.028, 0.055);
  vec3 dayZen   = vec3(0.042, 0.145, 0.440) * altFactor;
  vec3 dayHor   = mix(vec3(0.75, 0.30, 0.12), vec3(0.32, 0.48, 0.72), smoothstep(0.02, 0.34, sunY));

  vec3 zenithCol  = mix(nightZen, dayZen, dayAmt);
  vec3 horizonCol = mix(nightHor, dayHor, dayAmt);
  vec3 sky = mix(horizonCol, zenithCol, pow(clamp(rd.y, 0.0, 1.0), 0.52));

  sky = sky * (0.68 + 0.32 * extView) + extSun * (rayPhase * 0.11 + miePhase * 0.28) * dayAmt;

  // Deep magenta/peach Chappuis ozone twilight belt
  float belt = exp(-abs(rd.y) * 6.5);
  sky += mix(vec3(0.38, 0.14, 0.32), vec3(0.82, 0.28, 0.10), smoothstep(-0.14, 0.02, sunY))
       * belt * twiAmt * (0.35 + 0.65 * mu);

  // Subtle moonlight atmospheric glow
  float muMoon = max(dot(rd, moonDir), 0.0);
  sky += vec3(0.10, 0.14, 0.24) * pow(muMoon, 8.0) * nightAmt * smoothstep(-0.05, 0.15, moonDir.y);

  // Crisp starfield fading in cleanly at twilight/night (and high stratosphere)
  float starVis = clamp(nightAmt + (1.0 - altFactor) * 0.35, 0.0, 1.0) * smoothstep(0.02, 0.22, rd.y);
  sky += starField(rd) * starVis;

  return sky;
}

vec3 simpleSky(vec3 rd, vec3 sunDir) {
  float dayAmt = smoothstep(-0.08, 0.15, sunDir.y);
  float up = clamp(rd.y, 0.0, 1.0);
  vec3 col = mix(vec3(0.36, 0.50, 0.70), vec3(0.06, 0.18, 0.48), pow(up, 0.55)) * (0.08 + 0.92 * dayAmt);
  float s = max(dot(rd, sunDir), 0.0);
  return col + vec3(0.95, 0.70, 0.40) * (0.14 * pow(s, 8.0) + 0.20 * pow(s, 64.0)) * dayAmt;
}

float lightMarch(vec3 p, vec3 lightDir, inout int bf, inout int df, inout int ds) {
  float tau = 0.0;
  float stepLen = 0.42;
  for (int i = 0; i < 5; i++) {
    p += lightDir * stepLen;
    float alt = planetAltitude(p);
    if (alt > CLOUD_TOP || alt < CLOUD_BASE) break;
    tau += sampleCloudDensity(p, 999.0, 1, 1, bf, df, ds) * stepLen;
    stepLen *= 1.42;
  }
  return tau;
}

float sampleSunCache(vec3 p, float h) {
  vec3 c = texture(uSunCache, worldToWeatherUV(p.xz)).rgb * 6.0;
  if (h < 0.5) return mix(c.r, c.g, h * 2.0);
  return mix(c.g, c.b, (h - 0.5) * 2.0);
}

// Deterministic internal storm lightning flash (electric double-flicker inside dense towers)
vec3 stormLightning(vec3 p) {
  if (uLightningEnable == 0) return vec3(0.0);
  float cycle = floor(uTime * 0.65);
  float phase = fract(uTime * 0.65);
  // Crisp double-flash envelope (active only ~12% of the time)
  float f1 = exp(-pow((phase - 0.10) * 26.0, 2.0));
  float f2 = exp(-pow((phase - 0.19) * 34.0, 2.0)) * 0.75;
  float flash = (f1 + f2) * step(0.42, hash21(vec2(cycle, uSeed)));
  if (flash < 0.01) return vec3(0.0);

  vec2 boltXZ = uCameraPos.xz + vec2((hash21(vec2(cycle, 1.3)) - 0.5) * 16.0, (hash21(vec2(cycle, 7.9)) - 0.5) * 16.0);
  vec3 boltPos = vec3(boltXZ.x, 2.9, boltXZ.y);
  float d2 = dot(p - boltPos, p - boltPos);
  return vec3(0.55, 0.72, 1.0) * flash * (7.5 / (1.0 + d2 * 0.35));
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
  vec3 ro, vec3 rd, vec3 lightDir, vec3 lightCol, vec3 skyZenith, vec3 skyHorizon,
  int mode, int subMode, vec2 fragCoord,
  out int stepsTaken, out int skippedSteps, out int detailFetches, out int detailSkips,
  out float cloudEntryT
) {
  stepsTaken = 0; skippedSteps = 0; detailFetches = 0; detailSkips = 0;
  cloudEntryT = 22.0;
  int baseFetches = 0;

  if (uLayerCumulus == 0) return vec4(0.0, 0.0, 0.0, 1.0);

  // Full 3D fly-through shell interval (works below, inside, AND above the cloud deck!)
  vec2 hit = cloudShellInterval(ro.y, rd.y, CLOUD_BASE, CLOUD_TOP);
  if (hit.y <= hit.x || hit.y <= 0.0) return vec4(0.0, 0.0, 0.0, 1.0);

  // Clip against curved Earth ground if looking down from above
  float tGround = sphereHits(ro.y, rd.y, 0.0).x;
  float t0 = hit.x;
  float t1 = min(hit.y, t0 + MAX_SPAN);
  if (tGround > 0.0) t1 = min(t1, tGround);
  if (t1 <= t0) return vec4(0.0, 0.0, 0.0, 1.0);
  cloudEntryT = t0;

  int maxSteps = max(uSteps, 1);
  float dt = (t1 - t0) / float(maxSteps);

  int jitterKind = (mode == 2) ? subMode : 4;
  if (mode == 2 && subMode == 0) jitterKind = 0;
  float jitter = sampleJitter(fragCoord, jitterKind, uFrameIndex);
  float t = t0 + dt * jitter;

  float T = 1.0;
  vec3 acc = vec3(0.0);
  float cosTheta = dot(rd, lightDir);
  vec3 ambBase = mix(skyZenith * 0.65, skyHorizon * 0.50, 0.45);
  vec3 ambTop  = mix(skyHorizon * 0.85, vec3(0.68, 0.76, 0.90) * length(lightCol) * 0.25, 0.50) * 0.75;

  float horizSpeed = max(length(rd.xz), 1e-4);
  vec2 wind = vec2(uTime * 0.28, uTime * 0.09);

  bool useMipSkip  = (mode == 0 && subMode == 1);
  bool useSdfSkip  = (mode == 0 && subMode == 2) || (mode == 3) || (mode == 4);
  bool useSunCache = (mode == 4 && subMode == 1);

  for (int i = 0; i < 256; i++) {
    if (i >= maxSteps || t >= t1 || T < 0.01) break;
    vec3 p = ro + rd * t;

    if (useMipSkip && uAnvil < 0.05) {
      vec2 wuv = worldToWeatherUV(p.xz);
      float m3 = textureLod(uWeatherMaxMip, wuv, 3.0).r;
      if (m3 <= 0.001) { skippedSteps++; t += distToNextMipCell(p.xz + wind + 0.5 * uWeatherWorldSize, rd.xz, uCellWorld * 8.0); continue; }
      float m2 = textureLod(uWeatherMaxMip, wuv, 2.0).r;
      if (m2 <= 0.001) { skippedSteps++; t += distToNextMipCell(p.xz + wind + 0.5 * uWeatherWorldSize, rd.xz, uCellWorld * 4.0); continue; }
      float m1 = textureLod(uWeatherMaxMip, wuv, 1.0).r;
      if (m1 <= 0.001) { skippedSteps++; t += distToNextMipCell(p.xz + wind + 0.5 * uWeatherWorldSize, rd.xz, uCellWorld * 2.0); continue; }
      float m0 = textureLod(uWeatherMaxMip, wuv, 0.0).r;
      if (m0 <= 0.001) { skippedSteps++; t += max(dt, uCellWorld * 0.5); continue; }
    } else if (useSdfSkip && uAnvil < 0.05) {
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
      float rawTau = useSunCache ? sampleSunCache(p, h) : lightMarch(p, lightDir, baseFetches, detailFetches, detailSkips);
      float tauL = rawTau * uDensity * uShadowDepth;

      float ms = 0.0;
      float a = 1.0, b = 1.0, c = 1.0;
      for (int oct = 0; oct < 3; oct++) {
        float pOct = mix(hgPhase(cosTheta, 0.78 * c), hgPhase(cosTheta, -0.28 * c), 0.30);
        ms += a * exp(-tauL * b) * pOct;
        a *= 0.46; b *= 0.34; c *= 0.52;
      }
      float silverBoost = 1.0 + uSilver * pow(max(cosTheta, 0.0), 6.0) * exp(-tauL * 0.50);
      float powder = 0.32 + 1.10 * (1.0 - exp(-2.4 * d * dt * uDensity));
      vec3 direct = lightCol * ms * silverBoost * mix(1.0, powder, smoothstep(0.45, -0.25, cosTheta));

      vec3 ambient = mix(ambBase, ambTop, smoothstep(0.06, 0.88, h)) * (0.55 + 0.45 * exp(-tauL * 0.45));
      vec3 S = direct + ambient + stormLightning(p);

      float stepT = exp(-sigma * dt);
      acc += T * S * (1.0 - stepT);
      T *= stepT;
    }
    t += dt;
  }

  return vec4(acc, T);
}

// ---- ES-024: Volumetric Crepuscular God Rays & Localized Rain Shafts below cloud base ----
void evaluateSubCloudAtmosphere(
  vec3 ro, vec3 rd, vec3 lightDir, vec3 lightCol, float tMaxDist, vec2 fragCoord,
  out vec3 godRayAdd, out vec4 rainLayer
) {
  godRayAdd = vec3(0.0);
  rainLayer = vec4(0.0, 0.0, 0.0, 1.0);
  if (ro.y >= CLOUD_BASE + 0.6) return;
  if (uGodRaysEnable == 0 && uRainEnable == 0) return;

  float tEnd = min(tMaxDist, 16.0);
  if (tEnd <= 0.3) return;

  const int N_AIR = 10;
  float dt = tEnd / float(N_AIR);
  float j = ignBlueApprox(fragCoord);
  float lY = max(lightDir.y, 0.14);
  float mu = max(dot(rd, lightDir), 0.0);
  float phaseAir = hgPhase(mu, 0.68) * 1.4 + 0.08;
  float rayT = 1.0;

  for (int i = 0; i < N_AIR; i++) {
    float t = (float(i) + j) * dt;
    vec3 p = ro + rd * t;
    float alt = planetAltitude(p);
    if (alt < 0.0 || alt > CLOUD_BASE) continue;

    if (uGodRaysEnable == 1 && lightDir.y > 0.02) {
      vec3 proj = p + lightDir * ((CLOUD_BASE + 0.8 - alt) / lY);
      float occ = texture(uWeather, worldToWeatherUV(proj.xz)).r;
      float sunlit = 1.0 - smoothstep(uWeatherActiveThresh, uWeatherActiveThresh + 0.30, occ);
      godRayAdd += sunlit * lightCol * phaseAir * (dt * 0.028 * uGodRaysAmt);
    }

    if (uRainEnable == 1) {
      float covHere = texture(uWeather, worldToWeatherUV(p.xz)).r;
      float rainMask = smoothstep(0.66, 0.90, covHere);
      if (rainMask > 0.01) {
        // Vertically stretched precipitation streaks (virga / rain curtain)
        float streak = valueNoise3(vec3(p.xz * 2.4, alt * 0.35 + uTime * 2.2));
        float rdens = rainMask * smoothstep(0.32, 0.85, streak) * 0.22;
        float st = exp(-rdens * dt);
        vec3 rCol = vec3(0.18, 0.23, 0.30) * (0.35 + 0.65 * clamp(lightDir.y * 2.5, 0.1, 1.0));
        rainLayer.rgb += rayT * rCol * (1.0 - st);
        rayT *= st;
      }
    }
  }
  rainLayer.a = rayT;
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
  // Moon positioned high on the opposite hemisphere when sun sets
  float mEl = radians(clamp(-uSunElev + 24.0, -30.0, 62.0));
  float mAz = az + 2.65;
  vec3 moonDir = normalize(vec3(cos(mEl) * sin(mAz), sin(mEl), cos(mEl) * cos(mAz)));

  float dayAmt = smoothstep(-0.06, 0.14, sunDir.y);
  vec3 sunCol  = mix(vec3(1.0, 0.38, 0.14), vec3(1.0, 0.95, 0.86), smoothstep(0.02, 0.32, sunDir.y)) * 2.55 * dayAmt;
  vec3 moonCol = vec3(0.32, 0.44, 0.68) * 0.72 * (1.0 - dayAmt) * smoothstep(-0.02, 0.16, moonDir.y);
  vec3 activeLightDir = (dayAmt > 0.25) ? sunDir : moonDir;
  vec3 activeLightCol = (dayAmt > 0.25) ? sunCol : moonCol;

  bool usePhysSky = (uPhysicalSky == 1);
  if (uMode == 5) usePhysSky = (sub == 1);
  vec3 skyZenith  = usePhysSky ? physicalSky24h(vec3(0.0, 1.0, 0.0), sunDir, moonDir, ro.y) : simpleSky(vec3(0.0, 1.0, 0.0), sunDir);
  vec3 skyHorizon = usePhysSky ? physicalSky24h(normalize(vec3(rd.x, 0.06, rd.z)), sunDir, moonDir, ro.y) : simpleSky(normalize(vec3(rd.x, 0.06, rd.z)), sunDir);

  int stepsTaken = 0, skippedSteps = 0, detailFetches = 0, detailSkips = 0;
  float cloudEntryT = 22.0;
  vec4 cloud = evaluateCloud(ro, rd, activeLightDir, activeLightCol, skyZenith, skyHorizon, uMode, sub, gl_FragCoord.xy, stepsTaken, skippedSteps, detailFetches, detailSkips, cloudEntryT);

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

  vec3 sky = usePhysSky ? physicalSky24h(rd, sunDir, moonDir, ro.y) : simpleSky(rd, sunDir);
  float mu = max(dot(rd, sunDir), 0.0);
  float muM = max(dot(rd, moonDir), 0.0);

  // Crisp Sun disc & Lunar disc (with subtle maria texture) added BEFORE clouds so clouds occlude them
  if (sunDir.y > -0.02) {
    sky += vec3(10.0, 7.8, 5.2) * smoothstep(0.99985, 0.99996, mu) * smoothstep(-0.02, 0.04, sunDir.y);
  }
  if (moonDir.y > -0.02 && dayAmt < 0.85) {
    float mDisc = smoothstep(0.99972, 0.99986, muM);
    float maria = 0.72 + 0.28 * valueNoise3(rd * 42.0);
    sky += vec3(0.85, 0.90, 1.0) * mDisc * maria * 2.4 * (1.0 - dayAmt * 0.75);
  }

  // Layer 3: Ice Cirrus (9.6 km — visible from below OR from stratosphere!)
  if (uLayerCirrus == 1) {
    float tCir = hitLayerAlt(ro.y, rd.y, CIRRUS_ALT);
    if (tCir > 0.0 && tCir < 95.0) {
      vec3 cp = ro + rd * tCir;
      vec2 wuvC = fract((cp.xz + vec2(uTime * 0.45, uTime * 0.14)) / (uWeatherWorldSize * 1.8) + 0.5);
      float macroCir = texture(uWeather, wuvC).a;
      vec2 cuv = cp.xz * 0.045 + vec2(uTime * 0.015, uTime * 0.005);
      float warp = valueNoise3(vec3(cuv * 1.4, 2.7));
      float streak = valueNoise3(vec3(cuv * vec2(0.85, 4.2) + warp * 1.15, 5.1));
      float fine   = valueNoise3(vec3(cuv * vec2(2.4, 8.8) + streak * 0.75, 8.3));
      float cirD = smoothstep(0.46, 0.90, (streak * 0.62 + fine * 0.38) * (0.45 + 0.75 * macroCir)) * exp(-tCir * 0.014);
      vec3 cirLit = mix(vec3(0.16, 0.22, 0.36), mix(vec3(1.0, 0.55, 0.32), vec3(0.95, 0.97, 1.0), smoothstep(0.04, 0.28, sunDir.y)), dayAmt);
      sky = mix(sky, cirLit * (0.85 + 0.40 * pow(mu, 4.0)), cirD * 0.48);
    }
  }

  // Layer 2: Mid-altitude Altocumulus (6.6 km — visible from below OR above!)
  if (uLayerAlto == 1) {
    float tAlt = hitLayerAlt(ro.y, rd.y, ALTO_ALT);
    if (tAlt > 0.0 && tAlt < 75.0) {
      vec3 ap = ro + rd * tAlt;
      vec2 wuvA = fract((ap.xz + vec2(uTime * 0.36, uTime * 0.12)) / (uWeatherWorldSize * 1.25) + 0.5);
      float macroAlto = texture(uWeather, wuvA).b;
      vec3 asp = (ap + vec3(uTime * 0.36, 0.0, uTime * 0.12)) * 0.18;
      float puff = (uUseAtlas == 1) ? texture(uNoiseAtlas, asp).g : valueNoise3(asp * 3.0);
      float altoD = smoothstep(0.36, 0.78, macroAlto * (0.55 + 0.75 * puff)) * exp(-tAlt * 0.018);
      float puffSun = (uUseAtlas == 1) ? texture(uNoiseAtlas, asp + activeLightDir * 0.12).g : valueNoise3((asp + activeLightDir * 0.12) * 3.0);
      float altoLit = clamp(0.45 + 0.75 * (puff - puffSun + 0.35), 0.25, 1.15);
      vec3 altoSun = mix(vec3(0.18, 0.24, 0.38), mix(vec3(1.0, 0.48, 0.24), vec3(0.98, 0.96, 0.92), smoothstep(0.04, 0.30, sunDir.y)), dayAmt);
      vec3 altoCol = mix(skyZenith * 0.95, altoSun, altoLit * 0.75);
      sky = mix(sky, altoCol, altoD * 0.60);
    }
  }

  // Curved Earth Ground Plane (visible from ground OR from 10 km altitude!)
  float tGround = sphereHits(ro.y, rd.y, 0.0).x;
  vec3 bg = sky;
  if (uGroundEnable == 1 && tGround > 0.0) {
    vec3 gp = ro + rd * tGround;
    float lY = max(activeLightDir.y, 0.14);
    vec3 proj = gp + activeLightDir * ((CLOUD_BASE + 1.0) / lY);
    float shadowCov = texture(uWeather, worldToWeatherUV(proj.xz)).r;
    float shadow = 1.0 - smoothstep(uWeatherActiveThresh, uWeatherActiveThresh + 0.35, shadowCov) * 0.72;
    vec3 albedo = mix(vec3(0.06, 0.08, 0.06), vec3(0.12, 0.11, 0.09), valueNoise3(gp * 0.28));
    vec3 gCol = albedo * (skyZenith * 0.95 + activeLightCol * 0.38 * shadow);
    float fog = 1.0 - exp(-tGround * 0.022);
    bg = mix(gCol, skyHorizon * 0.92, clamp(fog, 0.0, 1.0));
  }

  // Composite Layer 1 Cumulus over background (with horizon fade only when viewing near horizon from below)
  float hFade = (ro.y < CLOUD_BASE) ? smoothstep(0.004, uHorizonFade, rd.y) : 1.0;
  vec3 col = mix(bg, bg * cloud.a + cloud.rgb, hFade);

  // Add Volumetric God Rays + Localized Rain Shafts between camera and cloud/ground
  float subMax = (tGround > 0.0) ? min(tGround, cloudEntryT) : cloudEntryT;
  vec3 godRayAdd; vec4 rainLayer;
  evaluateSubCloudAtmosphere(ro, rd, activeLightDir, activeLightCol, subMax, gl_FragCoord.xy, godRayAdd, rainLayer);
  col = col * rainLayer.a + rainLayer.rgb + godRayAdd;

  col = applyLook(col);
  if (uSplitEnable == 1 && abs(uv.x - uSplit) < 1.5 / uResolution.x) {
    col = vec3(1.0, 0.85, 0.35);
  }
  fragColor = vec4(col, 1.0);
}`;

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
  if (uReset == 1 || uBlend >= 0.999) { fragColor = cur; return; }

  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec3 rd = rayFromAngles(vUv, uYaw, uPitch, aspect);

  vec3 pFwd = vec3(sin(uPrevYaw) * cos(uPrevPitch), sin(uPrevPitch), cos(uPrevYaw) * cos(uPrevPitch));
  vec3 pRight = normalize(cross(pFwd, vec3(0.0, 1.0, 0.0)));
  vec3 pUp = cross(pRight, pFwd);

  float zProj = dot(rd, pFwd);
  if (zProj <= 0.05) { fragColor = cur; return; }
  vec2 prevP = vec2(dot(rd, pRight), dot(rd, pUp)) * (1.18 / zProj);
  vec2 prevUv = vec2(prevP.x / aspect, prevP.y) * 0.5 + 0.5;
  if (prevUv.x < 0.002 || prevUv.x > 0.998 || prevUv.y < 0.002 || prevUv.y > 0.998) { fragColor = cur; return; }

  vec2 texel = 1.0 / uResolution;
  vec3 cMin = cur.rgb, cMax = cur.rgb;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec3 s = texture(uCurrent, vUv + vec2(float(dx), float(dy)) * texel).rgb;
      cMin = min(cMin, s); cMax = max(cMax, s);
    }
  }
  vec3 hist = clamp(texture(uHistory, prevUv).rgb, cMin, cMax);
  fragColor = vec4(mix(hist, cur.rgb, uBlend), 1.0);
}`;

export const EXPERIMENTS = [
  {
    id: "EXP-02", short: "EXP-02 Skip", mode: 0,
    title: "Empty-Space Skipping (Mip vs SDF)",
    math: "ES-003 max-density mip & ES-002 periodic 2D SDF skip clear sky across discrete cloud islands (auto-disabled when Anvil overhang > 0.05 to keep bounds exact).",
    subModes: [
      { id: 0, label: "Blind" },
      { id: 1, label: "Max-Mip (ES-003)" },
      { id: 2, label: "2D SDF (ES-002)" }
    ]
  },
  {
    id: "EXP-03", short: "EXP-03 Bounds", mode: 1,
    title: "Hierarchical & Dual-Bound Rejection",
    math: "ES-004 skips detail outside base or beyond 24 km. ES-005 skips detail when empty OR saturated opaque core — exact equivalence.",
    subModes: [
      { id: 0, label: "Full Detail" },
      { id: 1, label: "LOD (ES-004)" },
      { id: 2, label: "Dual-Bound (ES-005)" }
    ]
  },
  {
    id: "EXP-08", short: "EXP-08 Jitter", mode: 2,
    title: "Sampling Sequences (Raw Single-Frame)",
    math: "Offsets ray start t₀ = t_entry + Δt·j(x,y) without temporal blur so raw banding vs frequency spectrum stays visible.",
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
    math: "Projects each ray into previous camera (prevYaw, prevPitch) + 3×3 neighborhood clamping — smooth at 16–32 steps even while flying/orbiting!",
    subModes: [
      { id: 0, label: "Single Frame" },
      { id: 1, label: "Motion Reproj" }
    ]
  },
  {
    id: "EXP-09", short: "EXP-09 Light", mode: 4,
    title: "Cached Sun/Moon Illumination (ES-014)",
    math: "Replaces the 5-step inner shadow march with 1 texture fetch into a live 128² GPU optical-depth pre-pass cache.",
    subModes: [
      { id: 0, label: "5-Step Shadow" },
      { id: 1, label: "Cached Light (ES-014)" }
    ]
  },
  {
    id: "EXP-11", short: "EXP-11 Sky", mode: 5,
    title: "24h Sky Atmosphere Model",
    math: "Compares simple gradient sky vs 24h Rayleigh + Mie + Chappuis Ozone twilight, stars, and moonlit clouds.",
    subModes: [
      { id: 0, label: "Simple Gradient" },
      { id: 1, label: "24h Physical Sky" }
    ]
  }
];

export const LOOK_PRESETS = [
  { id: "fair",    label: "Fair Cumulus",   elev: 26,  azim: 24,  cov: 0.44, density: 1.85, shadow: 1.45, silver: 0.55, erosion: 0.28, curl: 0.22, anvil: 0.00, rays: 0.75, exposure: 1.00, contrast: 1.12, haze: 0.14, cumulus: 1, alto: 1, cirrus: 1, godRays: 1, rain: 0, lightning: 0, physSky: 1, ground: 1 },
  { id: "sunset",  label: "Golden Rays",    elev: 8,   azim: 18,  cov: 0.48, density: 1.95, shadow: 1.55, silver: 0.95, erosion: 0.28, curl: 0.26, anvil: 0.15, rays: 1.45, exposure: 1.14, contrast: 1.18, haze: 0.12, cumulus: 1, alto: 1, cirrus: 1, godRays: 1, rain: 0, lightning: 0, physSky: 1, ground: 1 },
  { id: "storm",   label: "Thunderstorm",   elev: 14,  azim: -38, cov: 0.70, density: 2.55, shadow: 2.00, silver: 0.35, erosion: 0.30, curl: 0.34, anvil: 0.85, rays: 0.40, exposure: 0.90, contrast: 1.26, haze: 0.12, cumulus: 1, alto: 1, cirrus: 0, godRays: 1, rain: 1, lightning: 1, physSky: 1, ground: 1 },
  { id: "twilight",label: "Ozone Twilight", elev: -5,  azim: 22,  cov: 0.46, density: 1.85, shadow: 1.50, silver: 0.80, erosion: 0.28, curl: 0.24, anvil: 0.10, rays: 0.50, exposure: 1.25, contrast: 1.16, haze: 0.12, cumulus: 1, alto: 1, cirrus: 1, godRays: 0, rain: 0, lightning: 0, physSky: 1, ground: 1 },
  { id: "moon",    label: "Moonlit Night",  elev: -18, azim: 20,  cov: 0.44, density: 1.75, shadow: 1.35, silver: 0.70, erosion: 0.26, curl: 0.22, anvil: 0.00, rays: 0.00, exposure: 1.35, contrast: 1.15, haze: 0.12, cumulus: 1, alto: 1, cirrus: 1, godRays: 0, rain: 0, lightning: 0, physSky: 1, ground: 1 }
];
