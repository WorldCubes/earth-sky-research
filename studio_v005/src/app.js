import { TECHNIQUES } from "./techniques_data.js";
import {
  WEATHER_WORLD_SIZE, SDF_MAX_WORLD,
  buildNoiseAtlas3D, buildWeatherField2D, buildAccelerationFields, expandToRGBA
} from "./noise_atlas.js";
import {
  VERTEX_SHADER, LIGHT_CACHE_FRAG, COMMON_GLSL, CLOUD_FRAG_BODY, TEMPORAL_FRAG,
  EXPERIMENTS, LOOK_PRESETS
} from "./shaders.js";

const DEFAULT_FRAG = `#version 300 es\n${COMMON_GLSL}\n${CLOUD_FRAG_BODY}`;
const STEP_OPTIONS = [8, 16, 32, 64, 128, 256];
const FPS_OPTIONS = [
  { value: 0, label: "Unlim" }, { value: 60, label: "60" },
  { value: 30, label: "30" }, { value: 20, label: "20" }, { value: 15, label: "15" }
];
const DIAG_OPTIONS = [
  { id: 0, label: "Beauty" }, { id: 1, label: "Steps" }, { id: 2, label: "Skips" },
  { id: 3, label: "Detail" }, { id: 4, label: "T" }, { id: 5, label: "Map+SDF" }, { id: 6, label: "Jitter" }
];
const CAMERAS = {
  ground: { label: "Ground (0.1k)",     pos: [0, 0.12, 0], yaw: 0.20, pitch: 0.30 },
  low:    { label: "Low Fly (1.2k)",    pos: [0, 1.20, 0], yaw: 0.24, pitch: 0.14 },
  inside: { label: "In Clouds (3.2k)",  pos: [0, 3.20, 0], yaw: 0.20, pitch: 0.02 },
  above:  { label: "Sea of Clouds (6.8k)", pos: [0, 6.80, 0], yaw: 0.25, pitch: -0.22 },
  strat:  { label: "Stratosphere (10.8k)", pos: [0, 10.80, 0], yaw: 0.22, pitch: -0.32 }
};

const $ = (id) => document.getElementById(id);
const canvas = $("glCanvas");
const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
if (!gl) { $("hud").textContent = "WebGL2 is required but unavailable."; throw new Error("No WebGL2"); }
const timerExt = gl.getExtension("EXT_disjoint_timer_query_webgl2");
$("gpuBadge").textContent = timerExt ? "GPU Timer ✓" : "CPU Timer";

let cloudProg = null, uCloud = {};
let tempProg = null, uTemp = {};
let lightProg = null, uLight = {};
let texAtlas = null, texWeather = null, texMaxMip = null, texSDF = null;
let weatherObj = null, accelObj = null, atlasObj = null;
let fboCur = null, texCur = null, fboHist = [null, null], texHist = [null, null], histIdx = 0;
let fboSun = null, texSun = null;
let fboScore = null, texScore = null, lastStepScore = null;
let fboW = 0, fboH = 0;
let lastBenchReport = null;

const state = {
  expIdx: 0, subMode: 2, leftSub: 0, rightSub: 2, split: 0.5, splitEnable: false,
  useAtlas: 1, atlasSize: 64, steps: 64, scale: 1.0, diag: 0, fpsCap: 0,
  camKey: "ground", yaw: 0.20, pitch: 0.30, prevYaw: 0.20, prevPitch: 0.30, camPos: [0, 0.12, 0],
  seed: 42, elev: 26, azim: 24, coverage: 0.44,
  exposure: 1.00, contrast: 1.12, density: 1.85, shadowDepth: 1.45, silver: 0.55, erosion: 0.28, curl: 0.22,
  anvil: 0.00, godRaysAmt: 0.75, horizonFade: 0.14,
  layerCumulus: 1, layerAlto: 1, layerCirrus: 1, godRaysEnable: 1, rainEnable: 0, lightningEnable: 0,
  physicalSky: 1, groundEnable: 1, timelapse: false,
  temporalBlend: 0.14, paused: false, time: 0.0, frameIndex: 0, resetHistory: 1, editorOpen: false
};

const keys = new Set();
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);

function compileShader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(log || "Compile error");
  }
  return s;
}

function linkProgram(vsSrc, fsSrc, uniformNames) {
  const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
  const p = gl.createProgram();
  gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
  gl.deleteShader(vs); gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p); gl.deleteProgram(p); throw new Error(log || "Link error");
  }
  const map = {};
  for (const n of uniformNames) map[n] = gl.getUniformLocation(p, n);
  return { program: p, uniforms: map };
}

function applyCompile(src) {
  try {
    const res = linkProgram(VERTEX_SHADER, src, [
      "uResolution","uTime","uSeed","uCameraPos","uYaw","uPitch","uSunElev","uSunAzim","uCoverage",
      "uSteps","uMode","uSubMode","uUseAtlas","uDiagnostic","uSplit","uSplitEnable","uLeftSubMode",
      "uRightSubMode","uFrameIndex","uLayerCumulus","uLayerAlto","uLayerCirrus","uGroundEnable",
      "uPhysicalSky","uGodRaysEnable","uRainEnable","uLightningEnable","uExposure","uContrast",
      "uDensity","uShadowDepth","uSilver","uErosion","uCurl","uAnvil","uGodRaysAmt","uHorizonFade",
      "uWeatherWorldSize","uSdfMaxWorld","uWeatherActiveThresh","uCellWorld",
      "uNoiseAtlas","uWeather","uWeatherMaxMip","uWeatherSDF","uSunCache"
    ]);
    if (cloudProg) gl.deleteProgram(cloudProg);
    cloudProg = res.program; uCloud = res.uniforms;
    state.resetHistory = 1;
    $("shaderError").style.display = "none";
    $("shaderStatus").style.display = "block";
    $("shaderStatus").textContent = "Compiled cleanly.";
  } catch (e) {
    $("shaderStatus").style.display = "none";
    $("shaderError").style.display = "block";
    $("shaderError").textContent = e.message;
  }
}

function initAuxPrograms() {
  const tp = linkProgram(VERTEX_SHADER, TEMPORAL_FRAG, [
    "uCurrent", "uHistory", "uResolution", "uBlend", "uReset", "uYaw", "uPitch", "uPrevYaw", "uPrevPitch"
  ]);
  tempProg = tp.program; uTemp = tp.uniforms;

  const lp = linkProgram(VERTEX_SHADER, LIGHT_CACHE_FRAG, [
    "uTime", "uCoverage", "uLightDir", "uWeatherWorldSize", "uWeatherActiveThresh", "uWeather", "uNoiseAtlas"
  ]);
  lightProg = lp.program; uLight = lp.uniforms;
}

function createRT(w, h, wrap = gl.CLAMP_TO_EDGE) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex };
}

function ensureFBOs(w, h) {
  if (!fboSun) { const rt = createRT(128, 128, gl.REPEAT); fboSun = rt.fbo; texSun = rt.tex; }
  if (fboW === w && fboH === h) return;
  if (fboCur) gl.deleteFramebuffer(fboCur);
  if (texCur) gl.deleteTexture(texCur);
  for (let i = 0; i < 2; i++) {
    if (fboHist[i]) gl.deleteFramebuffer(fboHist[i]);
    if (texHist[i]) gl.deleteTexture(texHist[i]);
  }
  const c = createRT(w, h), h0 = createRT(w, h), h1 = createRT(w, h);
  fboCur = c.fbo; texCur = c.tex;
  fboHist = [h0.fbo, h1.fbo]; texHist = [h0.tex, h1.tex];
  fboW = w; fboH = h; state.resetHistory = 1;
}

function uploadAtlas(size, seed) {
  atlasObj = buildNoiseAtlas3D(size, seed);
  if (texAtlas) gl.deleteTexture(texAtlas);
  texAtlas = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, texAtlas);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.REPEAT);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, size, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, atlasObj.data);
  state.resetHistory = 1;
}

function uploadWeather(seed) {
  weatherObj = buildWeatherField2D(128, seed);
  if (texWeather) gl.deleteTexture(texWeather);
  texWeather = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texWeather);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, weatherObj.size, weatherObj.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, weatherObj.data);
  uploadAcceleration();
}

function uploadAcceleration() {
  const t0 = performance.now();
  accelObj = buildAccelerationFields(weatherObj, state.coverage, WEATHER_WORLD_SIZE, SDF_MAX_WORLD);
  const t1 = performance.now();

  if (texMaxMip) gl.deleteTexture(texMaxMip);
  texMaxMip = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texMaxMip);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, accelObj.mipLevels.length - 1);
  accelObj.mipLevels.forEach((m, lod) => {
    gl.texImage2D(gl.TEXTURE_2D, lod, gl.RGBA8, m.size, m.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, expandToRGBA(m.data));
  });

  if (texSDF) gl.deleteTexture(texSDF);
  texSDF = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texSDF);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, accelObj.size, accelObj.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, expandToRGBA(accelObj.sdfData));

  $("atlasStats").textContent =
    `Atlas ${atlasObj.size}³: ${Math.round(atlasObj.bytes / 1024)} KiB (${atlasObj.buildMs} ms)\n` +
    `Void: ${((1 - accelObj.activeFraction) * 100).toFixed(1)}% | Accel: ${(t1 - t0).toFixed(1)} ms | Bias: ${accelObj.safetyBias.toFixed(2)}u`;
  state.resetHistory = 1;
}

function getActiveLightDir() {
  const el = state.elev * Math.PI / 180, az = state.azim * Math.PI / 180;
  if (Math.sin(el) > -0.02) return [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  const mEl = Math.max(-30, Math.min(62, -state.elev + 24)) * Math.PI / 180;
  const mAz = az + 2.65;
  return [Math.cos(mEl) * Math.sin(mAz), Math.sin(mEl), Math.cos(mEl) * Math.cos(mAz)];
}

function updateSunCache(timeVal = state.time) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, fboSun);
  gl.viewport(0, 0, 128, 128);
  gl.useProgram(lightProg);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texWeather); gl.uniform1i(uLight.uWeather, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, texAtlas); gl.uniform1i(uLight.uNoiseAtlas, 1);
  gl.uniform1f(uLight.uTime, timeVal);
  gl.uniform1f(uLight.uCoverage, state.coverage);
  gl.uniform3fv(uLight.uLightDir, getActiveLightDir());
  gl.uniform1f(uLight.uWeatherWorldSize, WEATHER_WORLD_SIZE);
  gl.uniform1f(uLight.uWeatherActiveThresh, accelObj.activeThreshold);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(64, Math.floor(rect.width * state.scale));
  const h = Math.max(64, Math.floor(rect.height * state.scale));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w; canvas.height = h;
    gl.viewport(0, 0, w, h);
  }
  ensureFBOs(canvas.width, canvas.height);
}

function renderCloudPass(targetFBO, w, h, override = null) {
  const exp = EXPERIMENTS[override?.expIdx ?? state.expIdx];
  if (exp.mode === 4) updateSunCache(override?.time ?? state.time);

  gl.bindFramebuffer(gl.FRAMEBUFFER, targetFBO);
  gl.viewport(0, 0, w, h);
  gl.useProgram(cloudProg);

  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, texAtlas); gl.uniform1i(uCloud.uNoiseAtlas, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texWeather); gl.uniform1i(uCloud.uWeather, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texMaxMip); gl.uniform1i(uCloud.uWeatherMaxMip, 2);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, texSDF); gl.uniform1i(uCloud.uWeatherSDF, 3);
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, texSun); gl.uniform1i(uCloud.uSunCache, 4);

  gl.uniform2f(uCloud.uResolution, w, h);
  gl.uniform1f(uCloud.uTime, override?.time ?? state.time);
  gl.uniform1f(uCloud.uSeed, override?.seed ?? state.seed);
  gl.uniform3fv(uCloud.uCameraPos, override?.camPos ?? state.camPos);
  gl.uniform1f(uCloud.uYaw, override?.yaw ?? state.yaw);
  gl.uniform1f(uCloud.uPitch, override?.pitch ?? state.pitch);
  gl.uniform1f(uCloud.uSunElev, override?.elev ?? state.elev);
  gl.uniform1f(uCloud.uSunAzim, override?.azim ?? state.azim);
  gl.uniform1f(uCloud.uCoverage, override?.coverage ?? state.coverage);
  gl.uniform1i(uCloud.uSteps, override?.steps ?? state.steps);
  gl.uniform1i(uCloud.uMode, exp.mode);
  gl.uniform1i(uCloud.uSubMode, override?.subMode ?? state.subMode);
  gl.uniform1i(uCloud.uUseAtlas, override?.useAtlas ?? state.useAtlas);
  gl.uniform1i(uCloud.uDiagnostic, override?.diag ?? state.diag);
  gl.uniform1f(uCloud.uSplit, state.split);
  gl.uniform1i(uCloud.uSplitEnable, override ? 0 : (state.splitEnable ? 1 : 0));
  gl.uniform1i(uCloud.uLeftSubMode, state.leftSub);
  gl.uniform1i(uCloud.uRightSubMode, state.rightSub);
  gl.uniform1i(uCloud.uFrameIndex, state.frameIndex);

  gl.uniform1i(uCloud.uLayerCumulus, state.layerCumulus);
  gl.uniform1i(uCloud.uLayerAlto, state.layerAlto);
  gl.uniform1i(uCloud.uLayerCirrus, state.layerCirrus);
  gl.uniform1i(uCloud.uGroundEnable, state.groundEnable);
  gl.uniform1i(uCloud.uPhysicalSky, state.physicalSky);
  gl.uniform1i(uCloud.uGodRaysEnable, state.godRaysEnable);
  gl.uniform1i(uCloud.uRainEnable, state.rainEnable);
  gl.uniform1i(uCloud.uLightningEnable, state.lightningEnable);

  gl.uniform1f(uCloud.uExposure, state.exposure);
  gl.uniform1f(uCloud.uContrast, state.contrast);
  gl.uniform1f(uCloud.uDensity, state.density);
  gl.uniform1f(uCloud.uShadowDepth, state.shadowDepth);
  gl.uniform1f(uCloud.uSilver, state.silver);
  gl.uniform1f(uCloud.uErosion, state.erosion);
  gl.uniform1f(uCloud.uCurl, state.curl);
  gl.uniform1f(uCloud.uAnvil, state.anvil);
  gl.uniform1f(uCloud.uGodRaysAmt, state.godRaysAmt);
  gl.uniform1f(uCloud.uHorizonFade, state.horizonFade);

  gl.uniform1f(uCloud.uWeatherWorldSize, WEATHER_WORLD_SIZE);
  gl.uniform1f(uCloud.uSdfMaxWorld, SDF_MAX_WORLD);
  gl.uniform1f(uCloud.uWeatherActiveThresh, accelObj.activeThreshold);
  gl.uniform1f(uCloud.uCellWorld, accelObj.cellWorld);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

function drawFrame(override = null) {
  resize();
  const useReproj = !override && state.expIdx === 3 && state.subMode === 1 && state.diag === 0 && !state.splitEnable;
  if (!useReproj) {
    renderCloudPass(null, canvas.width, canvas.height, override);
    if (!override) { state.prevYaw = state.yaw; state.prevPitch = state.pitch; }
    return;
  }

  renderCloudPass(fboCur, canvas.width, canvas.height, null);
  const srcHist = histIdx, dstHist = 1 - histIdx;
  gl.useProgram(tempProg);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texCur); gl.uniform1i(uTemp.uCurrent, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texHist[srcHist]); gl.uniform1i(uTemp.uHistory, 1);
  gl.uniform2f(uTemp.uResolution, canvas.width, canvas.height);
  gl.uniform1f(uTemp.uBlend, state.temporalBlend);
  gl.uniform1i(uTemp.uReset, state.resetHistory);
  gl.uniform1f(uTemp.uYaw, state.yaw);
  gl.uniform1f(uTemp.uPitch, state.pitch);
  gl.uniform1f(uTemp.uPrevYaw, state.prevYaw);
  gl.uniform1f(uTemp.uPrevPitch, state.prevPitch);

  gl.bindFramebuffer(gl.FRAMEBUFFER, fboHist[dstHist]);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texHist[dstHist]); gl.uniform1i(uTemp.uCurrent, 0);
  gl.uniform1i(uTemp.uReset, 1);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  histIdx = dstHist;
  state.resetHistory = 0;
  state.prevYaw = state.yaw;
  state.prevPitch = state.pitch;
}

function measureStepScore(override = null, silent = false) {
  const sw = 64, sh = 36;
  if (!fboScore) { const rt = createRT(sw, sh); fboScore = rt.fbo; texScore = rt.tex; }
  renderCloudPass(fboScore, sw, sh, { ...(override || {}), diag: 7 });
  const buf = new Uint8Array(sw * sh * 4);
  gl.readPixels(0, 0, sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);

  let sumR = 0, sumG = 0, sumB = 0, maxR = 0;
  const maxSt = override?.steps ?? state.steps;
  const count = sw * sh;
  for (let i = 0; i < buf.length; i += 4) {
    const r = buf[i] / 255;
    sumR += r; sumG += buf[i + 1] / 255; sumB += buf[i + 2] / 255;
    if (r > maxR) maxR = r;
  }
  const avgActive = +(sumR / count * maxSt).toFixed(1);
  const peakActive = Math.round(maxR * maxSt);
  const skipPct = +(sumG / count * 100).toFixed(1);
  const avgDetail = +(sumB / count * maxSt).toFixed(1);
  const savedPct = +Math.max(0, (1 - avgActive / Math.max(maxSt, 1)) * 100).toFixed(1);
  const score = { maxSteps: maxSt, avgActiveSteps: avgActive, peakSteps: peakActive, skipPct, avgDetailFetches: avgDetail, savedVsBudgetPct: savedPct };
  if (!override) {
    lastStepScore = score;
    if (!silent) {
      $("metricsBox").textContent =
        `Avg RM: ${avgActive} / ${maxSt} steps (${savedPct}% saved)\n` +
        `Peak: ${peakActive}s | Void Skip: ${skipPct}% | Detail: ${avgDetail}/px`;
    }
  }
  return score;
}

function readPixels() {
  const buf = new Uint8Array(canvas.width * canvas.height * 4);
  gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  return buf;
}

function imageError(a, b) {
  let sumSq = 0, sumAbs = 0;
  const n = (a.length / 4) * 3;
  for (let i = 0; i < a.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const d = (a[i + c] - b[i + c]) / 255;
      sumSq += d * d; sumAbs += Math.abs(d);
    }
  }
  const mse = sumSq / n;
  return {
    rmse: +Math.sqrt(mse).toFixed(5),
    mae: +(sumAbs / n).toFixed(5),
    psnr: +(mse > 1e-12 ? 10 * Math.log10(1 / mse) : 99.9).toFixed(2)
  };
}

function measureErrorVsRef() {
  const exp = EXPERIMENTS[state.expIdx];
  const refOverride = (exp.id === "EXP-03" || exp.id === "EXP-09")
    ? { subMode: 0, steps: state.steps, diag: 0 }
    : { subMode: 0, steps: 256, diag: 0 };
  drawFrame(refOverride);
  const ref = readPixels();
  drawFrame({ subMode: state.subMode, steps: state.steps, diag: 0 });
  const err = imageError(readPixels(), ref);
  const refLbl = (exp.id === "EXP-03" || exp.id === "EXP-09") ? `Baseline @ ${state.steps}s` : `Ref @ 256s`;
  $("metricsBox").textContent = `${exp.id} (${exp.subModes[state.subMode]?.label}) @ ${state.steps}s vs ${refLbl}\nRMSE: ${err.rmse} | MAE: ${err.mae} | PSNR: ${err.psnr} dB`;
}

function runMatrix() {
  const results = [], fixedTime = state.time;
  const configs = [
    { expIdx: 0, steps: 64, ref: { expIdx: 0, subMode: 0, steps: 64 } },
    { expIdx: 1, steps: 64, ref: { expIdx: 1, subMode: 0, steps: 64 } },
    { expIdx: 2, steps: 16, ref: { expIdx: 2, subMode: 0, steps: 256 } },
    { expIdx: 4, steps: 64, ref: { expIdx: 4, subMode: 0, steps: 64 } },
    { expIdx: 5, steps: 64, ref: { expIdx: 5, subMode: 1, steps: 64 } }
  ];
  for (const cfg of configs) {
    const exp = EXPERIMENTS[cfg.expIdx];
    drawFrame({ ...cfg.ref, time: fixedTime, diag: 0 });
    const refBuf = readPixels();
    for (const sm of exp.subModes) {
      drawFrame({ expIdx: cfg.expIdx, subMode: sm.id, steps: cfg.steps, time: fixedTime, diag: 0 });
      gl.finish();
      const t0 = performance.now();
      for (let i = 0; i < 4; i++) drawFrame({ expIdx: cfg.expIdx, subMode: sm.id, steps: cfg.steps, time: fixedTime, diag: 0 });
      gl.finish();
      const cpuSyncMs = (performance.now() - t0) / 4;
      const err = imageError(readPixels(), refBuf);
      const stepStats = measureStepScore({ expIdx: cfg.expIdx, subMode: sm.id, steps: cfg.steps, time: fixedTime }, true);
      results.push({ experiment: exp.id, variant: sm.label, steps: cfg.steps, cpuSyncMs: +cpuSyncMs.toFixed(2), ...stepStats, ...err });
    }
  }
  lastBenchReport = {
    studio: "EARTH SKY Studio v0.05 (Living Weather + 3D Flight)",
    timestamp: new Date().toISOString(),
    seed: state.seed, altKm: +state.camPos[1].toFixed(2), coverage: state.coverage, atlasSize: atlasObj.size,
    resolution: `${canvas.width}x${canvas.height}`, gpuTimerSupported: !!timerExt, results
  };
  $("metricsBox").textContent = results.slice(0, 9).map((r) => `${r.experiment} ${r.steps}s | ${r.cpuSyncMs}ms | RM ${r.avgActiveSteps} | ${r.variant}`).join("\n");
}

function makePills(container, items, activeVal, onClick, extraCls = "") {
  container.innerHTML = "";
  for (const it of items) {
    const b = document.createElement("button");
    b.className = `pill ${extraCls} ${it.value === activeVal ? "active" : ""}`;
    b.textContent = it.label;
    b.onclick = () => onClick(it.value);
    container.appendChild(b);
  }
}

function syncUI() {
  const exp = EXPERIMENTS[state.expIdx];
  $("mathNote").textContent = exp.math;
  makePills($("expPills"), EXPERIMENTS.map((e, i) => ({ value: i, label: e.short })), state.expIdx, (v) => {
    state.expIdx = v;
    const ex = EXPERIMENTS[v];
    state.subMode = ex.subModes[Math.min(1, ex.subModes.length - 1)].id;
    state.leftSub = ex.subModes[0].id;
    state.rightSub = ex.subModes[Math.min(1, ex.subModes.length - 1)].id;
    state.resetHistory = 1;
    syncUI();
  });
  makePills($("subPills"), exp.subModes.map((s) => ({ value: s.id, label: s.label })), state.subMode, (v) => {
    state.subMode = v; state.resetHistory = 1; syncUI();
  }, "amber");
  makePills($("leftPills"), exp.subModes.map((s) => ({ value: s.id, label: s.label })), state.leftSub, (v) => { state.leftSub = v; syncUI(); });
  makePills($("rightPills"), exp.subModes.map((s) => ({ value: s.id, label: s.label })), state.rightSub, (v) => { state.rightSub = v; syncUI(); });
  makePills($("stepsPills"), STEP_OPTIONS.map((s) => ({ value: s, label: String(s) })), state.steps, (v) => {
    state.steps = v; state.resetHistory = 1; syncUI();
  });
  makePills($("fpsPills"), FPS_OPTIONS, state.fpsCap, (v) => { state.fpsCap = v; syncUI(); }, "amber");
  makePills($("diagPills"), DIAG_OPTIONS.map((d) => ({ value: d.id, label: d.label })), state.diag, (v) => {
    state.diag = v; syncUI();
  }, "green");
  makePills($("camPills"), Object.entries(CAMERAS).map(([k, v]) => ({ value: k, label: v.label })), state.camKey, (k) => {
    const cam = CAMERAS[k];
    state.camKey = k; state.camPos = [...cam.pos]; state.yaw = cam.yaw; state.pitch = cam.pitch;
    state.resetHistory = 1; syncUI();
  });
  makePills($("presetPills"), LOOK_PRESETS.map((p) => ({ value: p.id, label: p.label })), null, (id) => {
    const p = LOOK_PRESETS.find((x) => x.id === id);
    state.elev = p.elev; state.azim = p.azim; state.coverage = p.cov;
    state.density = p.density; state.shadowDepth = p.shadow; state.silver = p.silver;
    state.erosion = p.erosion; state.curl = p.curl; state.anvil = p.anvil; state.godRaysAmt = p.rays;
    state.exposure = p.exposure; state.contrast = p.contrast; state.horizonFade = p.haze;
    state.layerCumulus = p.cumulus; state.layerAlto = p.alto; state.layerCirrus = p.cirrus;
    state.godRaysEnable = p.godRays; state.rainEnable = p.rain; state.lightningEnable = p.lightning;
    state.physicalSky = p.physSky; state.groundEnable = p.ground;
    syncSliders(); syncUI(); uploadAcceleration();
  });

  $("btnSplit").classList.toggle("active", state.splitEnable);
  $("btnSplit").textContent = state.splitEnable ? "On [B]" : "Off [B]";
  $("splitControls").style.display = state.splitEnable ? "block" : "none";
  $("btnCumulus").classList.toggle("active", state.layerCumulus === 1);
  $("btnAlto").classList.toggle("active", state.layerAlto === 1);
  $("btnCirrus").classList.toggle("active", state.layerCirrus === 1);
  $("btnGodRays").classList.toggle("active", state.godRaysEnable === 1);
  $("btnRain").classList.toggle("active", state.rainEnable === 1);
  $("btnLightning").classList.toggle("active", state.lightningEnable === 1);
  $("btnGround").classList.toggle("active", state.groundEnable === 1);
  $("btnPhysSky").classList.toggle("active", state.physicalSky === 1);
  $("btnTimelapse").classList.toggle("active", state.timelapse);
  $("btnPause").classList.toggle("active", state.paused);
  $("btnPause").textContent = state.paused ? "Resume [Space]" : "Pause [Space]";
}

function syncSliders() {
  const bind = (id, valId, val, fmt) => { $(id).value = val; $(valId).textContent = fmt(val); };
  bind("rngExp", "valExp", state.exposure, (v) => v.toFixed(2));
  bind("rngCon", "valCon", state.contrast, (v) => v.toFixed(2));
  bind("rngDen", "valDen", state.density, (v) => v.toFixed(2));
  bind("rngShd", "valShd", state.shadowDepth, (v) => v.toFixed(2));
  bind("rngSil", "valSil", state.silver, (v) => v.toFixed(2));
  bind("rngEro", "valEro", state.erosion, (v) => v.toFixed(2));
  bind("rngCurl", "valCurl", state.curl, (v) => v.toFixed(2));
  bind("rngAnv", "valAnv", state.anvil, (v) => v.toFixed(2));
  bind("rngRays", "valRays", state.godRaysAmt, (v) => v.toFixed(2));
  bind("rngHaz", "valHaz", state.horizonFade, (v) => v.toFixed(2));
  bind("rngElev", "valElev", state.elev, (v) => `${v.toFixed(0)}°`);
  bind("rngAzim", "valAzim", state.azim, (v) => `${v.toFixed(0)}°`);
  bind("rngCov", "valCov", state.coverage, (v) => v.toFixed(2));
  bind("rngScale", "valScale", state.scale, (v) => `${v.toFixed(2)}×`);
  bind("rngTemp", "valTemp", state.temporalBlend, (v) => v.toFixed(2));
  state.resetHistory = 1;
}

function wireSlider(id, valId, key, fmt, onAfter = null) {
  $(id).oninput = (e) => {
    state[key] = +e.target.value;
    $(valId).textContent = fmt(state[key]);
    state.resetHistory = 1;
    if (onAfter) onAfter();
  };
}

function renderTechniques(q = "") {
  const term = q.trim().toLowerCase();
  const box = $("techList"); box.innerHTML = "";
  const list = TECHNIQUES.filter((t) => !term || `${t.id} ${t.name} ${t.category} ${t.status} ${t.wave} ${t.summary}`.toLowerCase().includes(term));
  for (const t of list) {
    const d = document.createElement("div");
    d.className = "tech-card";
    d.innerHTML = `<div class="top"><span>${t.id} · ${t.name}</span><span style="color:var(--accent);font-size:10px;">${t.wave}</span></div>
      <div class="meta">${t.category} · ${t.status} · ${t.compat} · ${t.exp}</div><p>${t.summary}</p>`;
    box.appendChild(d);
  }
}

function toggleEditor() {
  state.editorOpen = !state.editorOpen;
  $("layout").classList.toggle("editor-open", state.editorOpen);
  $("btnToggleEditor").classList.toggle("primary", state.editorOpen);
}

// Init
uploadAtlas(state.atlasSize, state.seed);
uploadWeather(state.seed);
initAuxPrograms();
$("txtShader").value = DEFAULT_FRAG;
applyCompile(DEFAULT_FRAG);
syncUI();
syncSliders();
renderTechniques();

wireSlider("rngExp", "valExp", "exposure", (v) => v.toFixed(2));
wireSlider("rngCon", "valCon", "contrast", (v) => v.toFixed(2));
wireSlider("rngDen", "valDen", "density", (v) => v.toFixed(2));
wireSlider("rngShd", "valShd", "shadowDepth", (v) => v.toFixed(2));
wireSlider("rngSil", "valSil", "silver", (v) => v.toFixed(2));
wireSlider("rngEro", "valEro", "erosion", (v) => v.toFixed(2));
wireSlider("rngCurl", "valCurl", "curl", (v) => v.toFixed(2));
wireSlider("rngAnv", "valAnv", "anvil", (v) => v.toFixed(2));
wireSlider("rngRays", "valRays", "godRaysAmt", (v) => v.toFixed(2));
wireSlider("rngHaz", "valHaz", "horizonFade", (v) => v.toFixed(2));
wireSlider("rngElev", "valElev", "elev", (v) => `${v.toFixed(0)}°`);
wireSlider("rngAzim", "valAzim", "azim", (v) => `${v.toFixed(0)}°`);
wireSlider("rngCov", "valCov", "coverage", (v) => v.toFixed(2), () => uploadAcceleration());
wireSlider("rngScale", "valScale", "scale", (v) => `${v.toFixed(2)}×`);
wireSlider("rngTemp", "valTemp", "temporalBlend", (v) => v.toFixed(2));

$("btnSplit").onclick = () => { state.splitEnable = !state.splitEnable; state.resetHistory = 1; syncUI(); };
$("btnCumulus").onclick = () => { state.layerCumulus = 1 - state.layerCumulus; state.resetHistory = 1; syncUI(); };
$("btnAlto").onclick = () => { state.layerAlto = 1 - state.layerAlto; state.resetHistory = 1; syncUI(); };
$("btnCirrus").onclick = () => { state.layerCirrus = 1 - state.layerCirrus; state.resetHistory = 1; syncUI(); };
$("btnGodRays").onclick = () => { state.godRaysEnable = 1 - state.godRaysEnable; state.resetHistory = 1; syncUI(); };
$("btnRain").onclick = () => { state.rainEnable = 1 - state.rainEnable; state.resetHistory = 1; syncUI(); };
$("btnLightning").onclick = () => { state.lightningEnable = 1 - state.lightningEnable; state.resetHistory = 1; syncUI(); };
$("btnGround").onclick = () => { state.groundEnable = 1 - state.groundEnable; state.resetHistory = 1; syncUI(); };
$("btnPhysSky").onclick = () => { state.physicalSky = 1 - state.physicalSky; state.resetHistory = 1; syncUI(); };
$("btnTimelapse").onclick = () => { state.timelapse = !state.timelapse; syncUI(); };
$("btnPause").onclick = () => { state.paused = !state.paused; syncUI(); };
$("btnRebuild").onclick = () => { state.seed = +$("inpSeed").value || 0; uploadAtlas(state.atlasSize, state.seed); uploadWeather(state.seed); };
$("btnToggleEditor").onclick = toggleEditor;
$("btnCompile").onclick = () => applyCompile($("txtShader").value);
$("btnResetShader").onclick = () => { $("txtShader").value = DEFAULT_FRAG; applyCompile(DEFAULT_FRAG); };
$("btnScore").onclick = () => measureStepScore(null, false);
$("btnError").onclick = measureErrorVsRef;
$("btnBenchmark").onclick = runMatrix;
$("btnScreenshot").onclick = () => {
  const a = document.createElement("a");
  a.download = `EARTH_SKY_v0.05_${EXPERIMENTS[state.expIdx].id}_${state.steps}s.png`;
  a.href = canvas.toDataURL("image/png"); a.click();
};
$("btnExportJson").onclick = () => {
  const data = lastBenchReport || { studio: "EARTH SKY Studio v0.05", note: "Click Run Matrix first", state };
  const a = document.createElement("a");
  a.download = "EARTH_SKY_v0.05_report.json";
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.click();
};
$("tabShader").onclick = () => { $("tabShader").classList.add("active"); $("tabTech").classList.remove("active"); $("paneShader").style.display = "block"; $("paneTech").style.display = "none"; };
$("tabTech").onclick = () => { $("tabTech").classList.add("active"); $("tabShader").classList.remove("active"); $("paneTech").style.display = "block"; $("paneShader").style.display = "none"; };
$("inpTechSearch").oninput = (e) => renderTechniques(e.target.value);

document.querySelectorAll("#srcPills button[data-src]").forEach((b) => {
  b.onclick = () => {
    state.useAtlas = +b.dataset.src; state.resetHistory = 1;
    document.querySelectorAll("#srcPills button[data-src]").forEach((x) => x.classList.toggle("active", +x.dataset.src === state.useAtlas));
  };
});
document.querySelectorAll("#srcPills button[data-sz]").forEach((b) => {
  b.onclick = () => {
    state.atlasSize = +b.dataset.sz;
    uploadAtlas(state.atlasSize, state.seed); uploadAcceleration();
    document.querySelectorAll("#srcPills button[data-sz]").forEach((x) => x.classList.toggle("active", +x.dataset.sz === state.atlasSize));
  };
});

// Mouse-drag orbit/look + split divider
let dragging = null, lastX = 0, lastY = 0;
canvas.addEventListener("pointerdown", (e) => {
  const r = canvas.getBoundingClientRect();
  const nx = (e.clientX - r.left) / r.width;
  if (state.splitEnable && Math.abs(nx - state.split) < 0.03) dragging = "split";
  else { dragging = "orbit"; lastX = e.clientX; lastY = e.clientY; }
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
  const r = canvas.getBoundingClientRect();
  const nx = (e.clientX - r.left) / r.width;
  canvas.classList.toggle("split-hover", state.splitEnable && Math.abs(nx - state.split) < 0.03);
  if (dragging === "split") state.split = Math.min(0.98, Math.max(0.02, nx));
  else if (dragging === "orbit") {
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX; lastY = e.clientY;
    state.yaw += dx * 0.005;
    state.pitch = Math.max(-1.42, Math.min(1.42, state.pitch - dy * 0.005));
  }
});
canvas.addEventListener("pointerup", () => { dragging = null; });

// Keyboard shortcuts + WASD/QE 3D flight
window.addEventListener("keydown", (e) => {
  if (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT") return;
  const k = e.key.toLowerCase();
  keys.add(k);
  if (e.key >= "1" && e.key <= "6") { state.steps = STEP_OPTIONS[+e.key - 1]; state.resetHistory = 1; syncUI(); }
  else if (e.key === " ") { e.preventDefault(); state.paused = !state.paused; syncUI(); }
  else if (k === "t") { state.timelapse = !state.timelapse; syncUI(); }
  else if (k === "b") { state.splitEnable = !state.splitEnable; state.resetHistory = 1; syncUI(); }
  else if (k === "v") { state.diag = (state.diag + 1) % DIAG_OPTIONS.length; syncUI(); }
  else if (k === "g") { toggleEditor(); }
  else if (k === "r") { const cam = CAMERAS.ground; state.camKey = "ground"; state.camPos = [...cam.pos]; state.yaw = cam.yaw; state.pitch = cam.pitch; state.resetHistory = 1; syncUI(); }
});
window.addEventListener("keyup", (e) => { keys.delete(e.key.toLowerCase()); });

function updateFlight(dt) {
  const speed = (keys.has("shift") ? 6.5 : 2.2) * dt;
  const fwd = [Math.sin(state.yaw) * Math.cos(state.pitch), Math.sin(state.pitch), Math.cos(state.yaw) * Math.cos(state.pitch)];
  const right = [Math.cos(state.yaw), 0, -Math.sin(state.yaw)];
  let moved = false;
  if (keys.has("w")) { for (let i = 0; i < 3; i++) state.camPos[i] += fwd[i] * speed; moved = true; }
  if (keys.has("s")) { for (let i = 0; i < 3; i++) state.camPos[i] -= fwd[i] * speed; moved = true; }
  if (keys.has("d")) { for (let i = 0; i < 3; i++) state.camPos[i] += right[i] * speed; moved = true; }
  if (keys.has("a")) { for (let i = 0; i < 3; i++) state.camPos[i] -= right[i] * speed; moved = true; }
  if (keys.has("e")) { state.camPos[1] += speed; moved = true; }
  if (keys.has("q")) { state.camPos[1] -= speed; moved = true; }
  if (moved) {
    state.camPos[1] = Math.max(0.05, Math.min(13.5, state.camPos[1]));
    state.camKey = "";
  }
}

// Main loop
let pendingQuery = null, gpuMs = null, lastT = performance.now(), lastRenderT = 0, lastScoreT = 0, emaFps = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (state.fpsCap > 0 && now - lastRenderT < (1000 / state.fpsCap) - 1.0) return;
  const dt = Math.min(0.1, (now - lastT) / 1000);
  lastT = now;
  const realDt = now - lastRenderT;
  lastRenderT = now;
  if (realDt > 0 && realDt < 2000) emaFps = emaFps ? emaFps * 0.88 + (1000 / realDt) * 0.12 : 1000 / realDt;

  updateFlight(dt);
  if (!state.paused) state.time += dt;
  if (state.timelapse) {
    state.elev = ((state.elev + 25 + dt * 5.0) % 105) - 25;
    state.azim = ((state.azim + 180 + dt * 6.0) % 360) - 180;
    $("rngElev").value = state.elev; $("valElev").textContent = `${state.elev.toFixed(0)}°`;
    $("rngAzim").value = state.azim; $("valAzim").textContent = `${state.azim.toFixed(0)}°`;
  }
  state.frameIndex++;

  if (timerExt && pendingQuery) {
    const avail = gl.getQueryParameter(pendingQuery, gl.QUERY_RESULT_AVAILABLE);
    const disjoint = gl.getParameter(timerExt.GPU_DISJOINT_EXT);
    if (avail && !disjoint) {
      gpuMs = gl.getQueryParameter(pendingQuery, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(pendingQuery); pendingQuery = null;
    }
  }
  const c0 = performance.now();
  let q = null;
  if (timerExt && !pendingQuery) { q = gl.createQuery(); gl.beginQuery(timerExt.TIME_ELAPSED_EXT, q); }
  drawFrame();
  if (q) { gl.endQuery(timerExt.TIME_ELAPSED_EXT); pendingQuery = q; }
  const cpuMs = performance.now() - c0;

  if (now - lastScoreT > 1200) { lastScoreT = now; measureStepScore(null, true); }

  const capStr = state.fpsCap > 0 ? `cap ${state.fpsCap}` : "unlim";
  const rmStr = lastStepScore ? ` | Avg RM: ${lastStepScore.avgActiveSteps}/${lastStepScore.maxSteps} (${lastStepScore.savedVsBudgetPct}% saved)` : "";
  const phaseStr = state.elev > 4 ? "Day" : (state.elev > -10 ? "Twilight" : "Night");
  $("hud").textContent =
    `${EXPERIMENTS[state.expIdx].id} | Alt ${state.camPos[1].toFixed(2)} km | ${phaseStr} (${state.elev.toFixed(0)}°) | ${canvas.width}×${canvas.height} | ${state.steps}s | ${emaFps.toFixed(0)} FPS (${capStr})\n` +
    `GPU: ${gpuMs != null ? gpuMs.toFixed(2) + " ms" : "n/a"} | CPU: ${cpuMs.toFixed(2)} ms | seed: ${state.seed}${rmStr}`;
}
requestAnimationFrame(frame);
