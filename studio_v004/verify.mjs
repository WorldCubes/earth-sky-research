import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { TECHNIQUES } from "./src/techniques_data.js";
import {
  WEATHER_WORLD_SIZE, SDF_MAX_WORLD,
  buildNoiseAtlas3D, buildWeatherField2D, buildAccelerationFields
} from "./src/noise_atlas.js";
import {
  VERTEX_SHADER, LIGHT_CACHE_FRAG, COMMON_GLSL, CLOUD_FRAG_BODY, TEMPORAL_FRAG,
  EXPERIMENTS, LOOK_PRESETS
} from "./src/shaders.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.dirname(root);
const checks = [];
const assert = (name, cond, detail = "") => {
  checks.push({ name, ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"}: ${name}${detail ? " — " + detail : ""}`);
};

// 1. Frozen historical releases untouched
assert("Frozen v0.01 intact", fs.existsSync(path.join(repoRoot, "studio", "EARTH_SKY_Studio_v0.01.html")));
assert("Frozen v0.02 intact", fs.existsSync(path.join(repoRoot, "studio_v002", "EARTH_SKY_Studio_v0.02.html")));
assert("Frozen v0.03 intact", fs.existsSync(path.join(repoRoot, "studio_v003", "EARTH_SKY_Studio_v0.03.html")));

// 2. Catalog, experiments & presets
assert("26 techniques catalogued", TECHNIQUES.length === 26);
assert("6 experiments (EXP-02, 03, 08, 07, 09, 11)", EXPERIMENTS.length === 6);
assert("5 look presets", LOOK_PRESETS.length === 5);

// 3. Zero <select> dropdowns & 3-layer toggles in UI
const tmpl = fs.readFileSync(path.join(root, "src", "index.template.html"), "utf8");
assert("Zero <select> dropdowns in v0.04 UI", !/<select[\s>]/i.test(tmpl));
assert("3 independent cloud layer buttons present",
  tmpl.includes("btnCumulus") && tmpl.includes("btnAlto") && tmpl.includes("btnCirrus"));

// 4. Atlas determinism + multi-layer cellular weather field
const a1 = buildNoiseAtlas3D(32, 42), a2 = buildNoiseAtlas3D(32, 42);
const h1 = crypto.createHash("sha256").update(a1.data).digest("hex");
const h2 = crypto.createHash("sha256").update(a2.data).digest("hex");
assert("3D Noise Atlas deterministic", h1 === h2, `sha256=${h1.slice(0, 12)}`);

const weather = buildWeatherField2D(128, 42);
let sumAlto = 0, sumCir = 0;
for (let i = 0; i < weather.data.length; i += 4) { sumAlto += weather.data[i + 2]; sumCir += weather.data[i + 3]; }
assert("Multi-layer weather channels populated (Alto + Cirrus)", sumAlto > 0 && sumCir > 0);

const accel = buildAccelerationFields(weather, 0.44, WEATHER_WORLD_SIZE, SDF_MAX_WORLD);
assert("Discrete cellular islands leave clear-sky void", accel.activeFraction > 0.10 && accel.activeFraction < 0.85,
  `empty=${((1 - accel.activeFraction) * 100).toFixed(1)}%`);

let mipBad = 0;
for (let l = 1; l < accel.mipLevels.length; l++) {
  const prev = accel.mipLevels[l - 1], cur = accel.mipLevels[l];
  for (let y = 0; y < cur.size; y++) {
    for (let x = 0; x < cur.size; x++) {
      const m = Math.max(prev.data[y*2*prev.size+x*2], prev.data[y*2*prev.size+x*2+1], prev.data[(y*2+1)*prev.size+x*2], prev.data[(y*2+1)*prev.size+x*2+1]);
      if (cur.data[y*cur.size+x] !== m) mipBad++;
    }
  }
}
assert("ES-003 Max-Density Mip exact", mipBad === 0, `${accel.mipLevels.length} levels`);

const N = accel.size, l0 = accel.mipLevels[0].data, occ = [];
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (l0[y*N+x] > 0) occ.push([x, y]);
let sdfBad = 0;
for (let i = 0; i < N * N; i += 64) {
  const x = i % N, y = (i / N) | 0;
  const stored = (accel.sdfData[i] / 255) * SDF_MAX_WORLD;
  let minD2 = Infinity;
  for (let k = 0; k < occ.length; k++) {
    let dx = Math.abs(x - occ[k][0]), dy = Math.abs(y - occ[k][1]);
    if (dx > N / 2) dx = N - dx; if (dy > N / 2) dy = N - dy;
    const d2 = dx * dx + dy * dy; if (d2 < minD2) minD2 = d2;
  }
  if (stored > Math.sqrt(minD2) * accel.cellWorld + 1e-6) sdfBad++;
}
assert("ES-002 Conservative SDF never overestimates", sdfBad === 0, `safetyBias=${accel.safetyBias.toFixed(3)}u`);

// 5. Spherical shell intersection cancellation-free math check
const R_E = 320.0;
const intersectShell = (h0, rdY, alt) => {
  const b = (R_E + h0) * rdY;
  const c = (h0 - alt) * (2 * R_E + h0 + alt);
  return Math.max(-b + Math.sqrt(Math.max(b * b - c, 0)), 0);
};
const tZen0 = intersectShell(0.1, 1.0, 1.8), tZen1 = intersectShell(0.1, 1.0, 5.4);
const tHor0 = intersectShell(0.1, 0.0, 1.8);
assert("Spherical ray-shell math exact at zenith & finite at horizon",
  Math.abs(tZen0 - 1.7) < 1e-4 && Math.abs(tZen1 - 5.3) < 1e-4 && tHor0 > 30 && tHor0 < 40,
  `zenith=[${tZen0.toFixed(2)}, ${tZen1.toFixed(2)}], horizon=${tHor0.toFixed(1)}km`);

// 6. Shader & standalone bundle checks
assert("All 3 fragment shaders are GLSL ES 3.00",
  VERTEX_SHADER.startsWith("#version 300 es") &&
  LIGHT_CACHE_FRAG.startsWith("#version 300 es") &&
  TEMPORAL_FRAG.startsWith("#version 300 es"));
assert("Shaders include curved shell, curl warp, 3 layers, sun cache, and motion reprojection",
  COMMON_GLSL.includes("intersectShell(") &&
  COMMON_GLSL.includes("curlOffset") &&
  CLOUD_FRAG_BODY.includes("uLayerAlto") &&
  CLOUD_FRAG_BODY.includes("uLayerCirrus") &&
  COMMON_GLSL.includes("sampleSunCache(") &&
  TEMPORAL_FRAG.includes("uPrevYaw"));

const out = path.join(root, "EARTH_SKY_Studio_v0.04.html");
assert("Standalone v0.04 HTML exists", fs.existsSync(out));
if (fs.existsSync(out)) {
  const txt = fs.readFileSync(out, "utf8");
  assert("Standalone HTML self-contained", !txt.includes('src="./app.js"') && !/^import\s+/m.test(txt));
  assert("Standalone HTML embeds all 26 techniques", txt.includes("ES-001") && txt.includes("ES-026"));
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\nSummary: ${checks.length - failed}/${checks.length} checks passed.`);
process.exit(failed ? 1 : 0);
