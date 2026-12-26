import { TECHNIQUES } from "./techniques_data.js";
import {
  WEATHER_WORLD_SIZE,
  SDF_MAX_WORLD,
  buildNoiseAtlas3D,
  buildWeatherField2D,
  buildAccelerationFields,
  expandToRGBA
} from "./noise_atlas.js";
import { VERTEX_SHADER, COMMON_GLSL, FRAGMENT_SHADER_BODY, EXPERIMENTS } from "./shaders.js";

const DEFAULT_FRAG = `#version 300 es\n${COMMON_GLSL}\n${FRAGMENT_SHADER_BODY}`;
const CAMERAS = {
  cumulus:  { pos: [0, 0.7, 0], target: [0.4, 3.2, 8.5] },
  corridor: { pos: [-5.5, 0.8, -2.0], target: [5.5, 3.3, 14.0] },
  horizon:  { pos: [0, 0.5, 0], target: [0.0, 2.1, 13.0] },
  silver:   { pos: [0, 0.8, 0], target: [4.2, 3.4, 7.5] },
  zenith:   { pos: [0, 0.7, 0], target: [0.1, 6.0, 2.2] }
};

const $ = (id) => document.getElementById(id);
const canvas = $("glCanvas");
const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
if (!gl) {
  $("hud").textContent = "WebGL2 is required but unavailable in this browser.";
  throw new Error("No WebGL2");
}

const timerExt = gl.getExtension("EXT_disjoint_timer_query_webgl2");
$("gpuBadge").textContent = timerExt ? "GPU Timer: EXT_disjoint_timer_query_webgl2 ✓" : "GPU Timer: CPU fallback";

let program = null, uniforms = {};
let texAtlas = null, texWeather = null, texMaxMip = null, texSDF = null;
let weatherObj = null, accelObj = null, atlasObj = null;
let lastBenchReport = null;

const state = {
  expIdx: 0, subMode: 1, leftSub: 0, rightSub: 1, split: 0.5, splitEnable: false,
  useAtlas: 1, atlasSize: 64, steps: 64, scale: 1.0, diag: 0, cam: "cumulus",
  seed: 42, elev: 24, azim: 28, coverage: 0.46, paused: false, time: 0.0, frameIndex: 0
};

const vao = gl.createVertexArray();
gl.bindVertexArray(vao);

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

  const atlasKiB = Math.round(atlasObj.bytes / 1024);
  const weatherKiB = Math.round(weatherObj.bytes / 1024);
  const emptyPct = ((1 - accelObj.activeFraction) * 100).toFixed(1);
  $("atlasStats").textContent =
    `Atlas: ${atlasObj.size}³ (${atlasKiB} KiB, ${atlasObj.buildMs} ms)\n` +
    `Weather: ${weatherObj.size}² (${weatherKiB} KiB) | Void: ${emptyPct}%\n` +
    `Accel build: ${(t1 - t0).toFixed(1)} ms | SDF bias: ${accelObj.safetyBias.toFixed(2)}u`;
}

function compileShader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(log || "Shader compile failed");
  }
  return s;
}

function buildProgram(fragSrc) {
  const vs = compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compileShader(gl.FRAGMENT_SHADER, fragSrc);
  const p = gl.createProgram();
  gl.attachShader(p, vs); gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs); gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p);
    gl.deleteProgram(p);
    throw new Error(log || "Program link failed");
  }
  if (program) gl.deleteProgram(program);
  program = p;
  const names = [
    "uResolution","uTime","uSeed","uCameraPos","uCameraTarget","uSunElev","uSunAzim","uCoverage",
    "uSteps","uMode","uSubMode","uUseAtlas","uDiagnostic","uSplit","uSplitEnable","uLeftSubMode",
    "uRightSubMode","uFrameIndex","uWeatherWorldSize","uSdfMaxWorld","uWeatherActiveThresh",
    "uCellWorld","uNoiseAtlas","uWeather","uWeatherMaxMip","uWeatherSDF"
  ];
  uniforms = {};
  for (const n of names) uniforms[n] = gl.getUniformLocation(program, n);
}

function applyCompile(src) {
  try {
    buildProgram(src);
    $("shaderError").style.display = "none";
    $("shaderStatus").style.display = "block";
    $("shaderStatus").textContent = "Compiled cleanly.";
  } catch (e) {
    $("shaderStatus").style.display = "none";
    $("shaderError").style.display = "block";
    $("shaderError").textContent = e.message;
  }
}

function syncExperimentUI() {
  const exp = EXPERIMENTS[state.expIdx];
  $("mathNote").textContent = exp.math;
  const fill = (sel, val) => {
    sel.innerHTML = "";
    for (const sm of exp.subModes) {
      const o = document.createElement("option");
      o.value = sm.id; o.textContent = sm.label;
      if (sm.id === val) o.selected = true;
      sel.appendChild(o);
    }
  };
  state.subMode = exp.subModes.some((s) => s.id === state.subMode) ? state.subMode : exp.subModes[0].id;
  state.leftSub = exp.subModes[0].id;
  state.rightSub = exp.subModes[Math.min(1, exp.subModes.length - 1)].id;
  fill($("selSub"), state.subMode);
  fill($("selLeft"), state.leftSub);
  fill($("selRight"), state.rightSub);
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(64, Math.floor(rect.width * state.scale));
  const h = Math.max(64, Math.floor(rect.height * state.scale));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w; canvas.height = h;
    gl.viewport(0, 0, w, h);
  }
}

function drawFrame(override = null) {
  resize();
  const exp = EXPERIMENTS[override?.expIdx ?? state.expIdx];
  const cam = CAMERAS[override?.cam ?? state.cam];
  gl.useProgram(program);

  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_3D, texAtlas); gl.uniform1i(uniforms.uNoiseAtlas, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texWeather); gl.uniform1i(uniforms.uWeather, 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texMaxMip); gl.uniform1i(uniforms.uWeatherMaxMip, 2);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, texSDF); gl.uniform1i(uniforms.uWeatherSDF, 3);

  gl.uniform2f(uniforms.uResolution, canvas.width, canvas.height);
  gl.uniform1f(uniforms.uTime, override?.time ?? state.time);
  gl.uniform1f(uniforms.uSeed, override?.seed ?? state.seed);
  gl.uniform3fv(uniforms.uCameraPos, cam.pos);
  gl.uniform3fv(uniforms.uCameraTarget, cam.target);
  gl.uniform1f(uniforms.uSunElev, override?.elev ?? state.elev);
  gl.uniform1f(uniforms.uSunAzim, override?.azim ?? state.azim);
  gl.uniform1f(uniforms.uCoverage, override?.coverage ?? state.coverage);
  gl.uniform1i(uniforms.uSteps, override?.steps ?? state.steps);
  gl.uniform1i(uniforms.uMode, exp.mode);
  gl.uniform1i(uniforms.uSubMode, override?.subMode ?? state.subMode);
  gl.uniform1i(uniforms.uUseAtlas, override?.useAtlas ?? state.useAtlas);
  gl.uniform1i(uniforms.uDiagnostic, override?.diag ?? state.diag);
  gl.uniform1f(uniforms.uSplit, state.split);
  gl.uniform1i(uniforms.uSplitEnable, override ? 0 : (state.splitEnable ? 1 : 0));
  gl.uniform1i(uniforms.uLeftSubMode, state.leftSub);
  gl.uniform1i(uniforms.uRightSubMode, state.rightSub);
  gl.uniform1i(uniforms.uFrameIndex, state.frameIndex);
  gl.uniform1f(uniforms.uWeatherWorldSize, WEATHER_WORLD_SIZE);
  gl.uniform1f(uniforms.uSdfMaxWorld, SDF_MAX_WORLD);
  gl.uniform1f(uniforms.uWeatherActiveThresh, accelObj.activeThreshold);
  gl.uniform1f(uniforms.uCellWorld, accelObj.cellWorld);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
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
      sumSq += d * d;
      sumAbs += Math.abs(d);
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
  // For EXP-03, compare directly against Full Detail (subMode=0) at SAME step count to verify exact dual-bound equivalence!
  const refOverride = exp.id === "EXP-03"
    ? { subMode: 0, steps: state.steps, diag: 0 }
    : { subMode: 0, steps: 256, diag: 0 };
  drawFrame(refOverride);
  const ref = readPixels();
  drawFrame({ subMode: state.subMode, steps: state.steps, diag: 0 });
  const err = imageError(readPixels(), ref);
  const refLabel = exp.id === "EXP-03" ? `Full Detail @ ${state.steps}s` : `Baseline @ 256s`;
  $("metricsBox").textContent =
    `${exp.id} sub=${state.subMode} @ ${state.steps}s vs ${refLabel}:\n` +
    `RMSE: ${err.rmse} | MAE: ${err.mae} | PSNR: ${err.psnr} dB`;
  return err;
}

function runWave2Matrix() {
  const results = [];
  const fixedTime = state.time;
  const configs = [
    { expIdx: 0, steps: 64, ref: { expIdx: 0, subMode: 0, steps: 64 } },
    { expIdx: 1, steps: 64, ref: { expIdx: 1, subMode: 0, steps: 64 } },
    { expIdx: 2, steps: 16, ref: { expIdx: 2, subMode: 0, steps: 256 } }
  ];
  for (const cfg of configs) {
    const exp = EXPERIMENTS[cfg.expIdx];
    drawFrame({ ...cfg.ref, time: fixedTime, diag: 0 });
    const refBuf = readPixels();
    for (const sm of exp.subModes) {
      // Warmup 1 frame then average 4 synced frames
      drawFrame({ expIdx: cfg.expIdx, subMode: sm.id, steps: cfg.steps, time: fixedTime, diag: 0 });
      gl.finish();
      const t0 = performance.now();
      for (let i = 0; i < 4; i++) {
        drawFrame({ expIdx: cfg.expIdx, subMode: sm.id, steps: cfg.steps, time: fixedTime, diag: 0 });
      }
      gl.finish();
      const cpuSyncMs = (performance.now() - t0) / 4;
      const err = imageError(readPixels(), refBuf);
      results.push({ experiment: exp.id, variant: sm.label, steps: cfg.steps, useAtlas: state.useAtlas === 1, cpuSyncMs: +cpuSyncMs.toFixed(2), ...err });
    }
  }
  lastBenchReport = {
    studio: "EARTH SKY Studio v0.02 (Wave 2)",
    timestamp: new Date().toISOString(),
    seed: state.seed,
    camera: state.cam,
    coverage: state.coverage,
    atlasSize: atlasObj.size,
    atlasBytes: atlasObj.bytes,
    emptyVoidFraction: +(1 - accelObj.activeFraction).toFixed(4),
    resolution: `${canvas.width}x${canvas.height}`,
    gpuTimerSupported: !!timerExt,
    results
  };
  const summary = results.map((r) => `${r.experiment} ${r.steps}s | ${r.cpuSyncMs}ms | RMSE ${r.rmse} | ${r.variant.slice(0, 22)}`);
  $("metricsBox").textContent = `Wave 2 matrix complete (${results.length} runs):\n` + summary.join("\n");
}

function renderTechniques(q = "") {
  const term = q.trim().toLowerCase();
  const box = $("techList");
  box.innerHTML = "";
  const list = TECHNIQUES.filter((t) =>
    !term || `${t.id} ${t.name} ${t.category} ${t.status} ${t.wave} ${t.summary}`.toLowerCase().includes(term)
  );
  for (const t of list) {
    const d = document.createElement("div");
    d.className = "tech-card";
    d.innerHTML = `<div class="top"><span>${t.id} · ${t.name}</span><span style="color:var(--accent);font-size:10px;">${t.wave}</span></div>
      <div class="meta">${t.category} · ${t.status} · ${t.compat} · ${t.exp}</div>
      <p>${t.summary}</p>`;
    box.appendChild(d);
  }
}

// Init
uploadAtlas(state.atlasSize, state.seed);
uploadWeather(state.seed);
EXPERIMENTS.forEach((e, i) => {
  const o = document.createElement("option");
  o.value = i; o.textContent = e.title;
  $("selExp").appendChild(o);
});
$("selExp").value = state.expIdx;
syncExperimentUI();
$("txtShader").value = DEFAULT_FRAG;
applyCompile(DEFAULT_FRAG);
renderTechniques();

// Wire UI
$("selExp").onchange = (e) => { state.expIdx = +e.target.value; syncExperimentUI(); };
$("selSub").onchange = (e) => { state.subMode = +e.target.value; };
$("selLeft").onchange = (e) => { state.leftSub = +e.target.value; };
$("selRight").onchange = (e) => { state.rightSub = +e.target.value; };
$("chkSplit").onchange = (e) => { state.splitEnable = e.target.checked; };
$("selSource").onchange = (e) => { state.useAtlas = +e.target.value; };
$("selAtlasSize").onchange = (e) => { state.atlasSize = +e.target.value; uploadAtlas(state.atlasSize, state.seed); uploadAcceleration(); };
$("btnRebuild").onclick = () => { state.seed = +$("inpSeed").value || 0; uploadAtlas(state.atlasSize, state.seed); uploadWeather(state.seed); };
$("selSteps").onchange = (e) => { state.steps = +e.target.value; $("valSteps").textContent = state.steps; };
$("rngScale").oninput = (e) => { state.scale = +e.target.value; $("valScale").textContent = state.scale.toFixed(2) + "×"; };
$("selDiag").onchange = (e) => { state.diag = +e.target.value; };
$("selCam").onchange = (e) => { state.cam = e.target.value; };
$("rngElev").oninput = (e) => { state.elev = +e.target.value; $("valElev").textContent = state.elev + "°"; };
$("rngAzim").oninput = (e) => { state.azim = +e.target.value; $("valAzim").textContent = state.azim + "°"; };
$("rngCov").oninput = (e) => { state.coverage = +e.target.value; $("valCov").textContent = state.coverage.toFixed(2); uploadAcceleration(); };
$("btnPause").onclick = () => { state.paused = !state.paused; $("btnPause").textContent = state.paused ? "Resume" : "Pause"; };
$("btnCompile").onclick = () => applyCompile($("txtShader").value);
$("btnResetShader").onclick = () => { $("txtShader").value = DEFAULT_FRAG; applyCompile(DEFAULT_FRAG); };
$("btnError").onclick = measureErrorVsRef;
$("btnBenchmark").onclick = runWave2Matrix;
$("btnScreenshot").onclick = () => {
  const a = document.createElement("a");
  a.download = `EARTH_SKY_v0.02_${EXPERIMENTS[state.expIdx].id}_${state.steps}s.png`;
  a.href = canvas.toDataURL("image/png");
  a.click();
};
$("btnExportJson").onclick = () => {
  const data = lastBenchReport || { studio: "EARTH SKY Studio v0.02", note: "Click Run Wave 2 Matrix first", state };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.download = `EARTH_SKY_v0.02_report.json`;
  a.href = URL.createObjectURL(blob);
  a.click();
};
$("tabShader").onclick = () => { $("tabShader").classList.add("active"); $("tabTech").classList.remove("active"); $("paneShader").style.display = "block"; $("paneTech").style.display = "none"; };
$("tabTech").onclick = () => { $("tabTech").classList.add("active"); $("tabShader").classList.remove("active"); $("paneTech").style.display = "block"; $("paneShader").style.display = "none"; };
$("inpTechSearch").oninput = (e) => renderTechniques(e.target.value);
canvas.addEventListener("pointermove", (e) => {
  if (state.splitEnable && e.buttons === 1) {
    const r = canvas.getBoundingClientRect();
    state.split = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width));
  }
});

let pendingQuery = null, gpuMs = null, lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (!state.paused) state.time += dt;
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

  $("hud").textContent =
    `${EXPERIMENTS[state.expIdx].id} | ${state.useAtlas ? "Atlas " + atlasObj.size + "³" : "fbm4"} | ${canvas.width}×${canvas.height} | ${state.steps}s\n` +
    `GPU: ${gpuMs != null ? gpuMs.toFixed(2) + " ms" : "n/a"} | CPU submit: ${cpuMs.toFixed(2)} ms | seed: ${state.seed}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
