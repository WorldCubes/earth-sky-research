import { TECHNIQUES } from "./techniques_data.js";
import { VERTEX_SHADER, COMMON_GLSL, FRAGMENT_SHADER_BODY, EXPERIMENTS } from "./shaders.js";

const DEFAULT_FRAG = `#version 300 es\n${COMMON_GLSL}\n${FRAGMENT_SHADER_BODY}`;
const CAMERAS = {
  cumulus: { pos: [0, 0.7, 0], target: [0.4, 3.2, 8.0] },
  horizon: { pos: [0, 0.5, 0], target: [0.0, 2.0, 12.0] },
  silver:  { pos: [0, 0.8, 0], target: [4.2, 3.4, 7.5] },
  zenith:  { pos: [0, 0.7, 0], target: [0.1, 6.0, 2.2] }
};

const $ = (id) => document.getElementById(id);
const canvas = $("glCanvas");
const gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
if (!gl) { $("hud").textContent = "WebGL2 is required but unavailable in this browser."; throw new Error("No WebGL2"); }

const timerExt = gl.getExtension("EXT_disjoint_timer_query_webgl2");
$("gpuBadge").textContent = timerExt ? "GPU Timer: EXT_disjoint_timer_query_webgl2 ✓" : "GPU Timer: CPU fallback";

let program = null, uniforms = {};
let lastBenchReport = null;
let state = {
  expIdx: 1, subMode: 1, leftSub: 0, rightSub: 1, split: 0.5, splitEnable: false,
  steps: 64, scale: 1.0, diag: 0, cam: "cumulus", seed: 42,
  elev: 24, azim: 28, coverage: 0.56, paused: false, time: 1.2
};
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);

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
  const names = ["uResolution","uTime","uSeed","uCameraPos","uCameraTarget","uSunElev","uSunAzim","uCoverage","uSteps","uMode","uSubMode","uDiagnostic","uSplit","uSplitEnable","uLeftSubMode","uRightSubMode"];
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
  gl.uniform1i(uniforms.uDiagnostic, override?.diag ?? state.diag);
  gl.uniform1f(uniforms.uSplit, state.split);
  gl.uniform1i(uniforms.uSplitEnable, override ? 0 : (state.splitEnable ? 1 : 0));
  gl.uniform1i(uniforms.uLeftSubMode, state.leftSub);
  gl.uniform1i(uniforms.uRightSubMode, state.rightSub);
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
  const rmse = Math.sqrt(mse);
  const mae = sumAbs / n;
  const psnr = mse > 1e-12 ? 10 * Math.log10(1 / mse) : 99.9;
  return { rmse: +rmse.toFixed(5), mae: +mae.toFixed(5), psnr: +psnr.toFixed(2) };
}

function measureRmseVs256() {
  drawFrame({ steps: 256, diag: 0 });
  const ref = readPixels();
  drawFrame({ steps: state.steps, diag: 0 });
  const cur = readPixels();
  const err = imageError(cur, ref);
  $("metricsBox").textContent = `${EXPERIMENTS[state.expIdx].id} (sub=${state.subMode}) @ ${state.steps} steps vs 256:\nRMSE: ${err.rmse} | MAE: ${err.mae} | PSNR: ${err.psnr} dB`;
  return err;
}

function runBenchmark() {
  const exp = EXPERIMENTS[state.expIdx];
  const stepList = [8, 16, 32, 64, 128];
  drawFrame({ steps: 256, diag: 0 });
  const ref = readPixels();
  const results = [];
  for (const sm of exp.subModes) {
    for (const st of stepList) {
      const t0 = performance.now();
      for (let i = 0; i < 3; i++) drawFrame({ subMode: sm.id, steps: st, diag: 0 });
      gl.finish();
      const ms = (performance.now() - t0) / 3;
      const err = imageError(readPixels(), ref);
      results.push({ variant: sm.label, steps: st, cpuSyncMs: +ms.toFixed(2), ...err });
    }
  }
  lastBenchReport = {
    studio: "EARTH SKY Studio v0.01",
    timestamp: new Date().toISOString(),
    experiment: exp.id,
    seed: state.seed,
    camera: state.cam,
    resolution: `${canvas.width}x${canvas.height}`,
    gpuTimerSupported: !!timerExt,
    results
  };
  const lines = results.slice(0, 8).map((r) => `${r.steps}s | ${r.cpuSyncMs}ms | RMSE ${r.rmse} | ${r.variant.slice(0, 18)}`);
  $("metricsBox").textContent = `Benchmark complete (${results.length} runs).\n` + lines.join("\n");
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

// UI wiring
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

$("selExp").onchange = (e) => { state.expIdx = +e.target.value; syncExperimentUI(); };
$("selSub").onchange = (e) => { state.subMode = +e.target.value; };
$("selLeft").onchange = (e) => { state.leftSub = +e.target.value; };
$("selRight").onchange = (e) => { state.rightSub = +e.target.value; };
$("chkSplit").onchange = (e) => { state.splitEnable = e.target.checked; };
$("selSteps").onchange = (e) => { state.steps = +e.target.value; $("valSteps").textContent = state.steps; };
$("rngScale").oninput = (e) => { state.scale = +e.target.value; $("valScale").textContent = state.scale.toFixed(2) + "×"; };
$("selDiag").onchange = (e) => { state.diag = +e.target.value; };
$("selCam").onchange = (e) => { state.cam = e.target.value; };
$("inpSeed").onchange = (e) => { state.seed = +e.target.value || 0; };
$("rngElev").oninput = (e) => { state.elev = +e.target.value; $("valElev").textContent = state.elev + "°"; };
$("rngAzim").oninput = (e) => { state.azim = +e.target.value; $("valAzim").textContent = state.azim + "°"; };
$("rngCov").oninput = (e) => { state.coverage = +e.target.value; $("valCov").textContent = state.coverage.toFixed(2); };
$("btnPause").onclick = () => { state.paused = !state.paused; $("btnPause").textContent = state.paused ? "Resume" : "Pause"; };
$("btnCompile").onclick = () => applyCompile($("txtShader").value);
$("btnResetShader").onclick = () => { $("txtShader").value = DEFAULT_FRAG; applyCompile(DEFAULT_FRAG); };
$("btnError").onclick = measureRmseVs256;
$("btnBenchmark").onclick = runBenchmark;
$("btnScreenshot").onclick = () => {
  const a = document.createElement("a");
  a.download = `EARTH_SKY_${EXPERIMENTS[state.expIdx].id}_${state.steps}s.png`;
  a.href = canvas.toDataURL("image/png");
  a.click();
};
$("btnExportJson").onclick = () => {
  const data = lastBenchReport || { studio: "EARTH SKY Studio v0.01", note: "Run Benchmark first for full table", state };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.download = `EARTH_SKY_report_${EXPERIMENTS[state.expIdx].id}.json`;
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

// Render loop with optional real GPU timer query
let pendingQuery = null, gpuMs = null, cpuMs = 0, lastT = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (!state.paused) state.time += dt;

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
  if (timerExt && !pendingQuery) {
    q = gl.createQuery();
    gl.beginQuery(timerExt.TIME_ELAPSED_EXT, q);
  }
  drawFrame();
  if (q) { gl.endQuery(timerExt.TIME_ELAPSED_EXT); pendingQuery = q; }
  cpuMs = performance.now() - c0;

  $("hud").textContent =
    `${EXPERIMENTS[state.expIdx].id} | ${canvas.width}×${canvas.height} | ${state.steps} steps\n` +
    `GPU: ${gpuMs != null ? gpuMs.toFixed(2) + " ms" : "n/a"} | CPU submit: ${cpuMs.toFixed(2)} ms | seed: ${state.seed}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
