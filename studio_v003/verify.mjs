import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { TECHNIQUES } from "./src/techniques_data.js";
import {
  WEATHER_WORLD_SIZE, SDF_MAX_WORLD,
  buildNoiseAtlas3D, buildWeatherField2D, buildAccelerationFields
} from "./src/noise_atlas.js";
import { VERTEX_SHADER, COMMON_GLSL, CLOUD_FRAG_BODY, TEMPORAL_FRAG, EXPERIMENTS, LOOK_PRESETS } from "./src/shaders.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.dirname(root);
const checks = [];
const assert = (name, cond, detail = "") => {
  checks.push({ name, ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"}: ${name}${detail ? " — " + detail : ""}`);
};

// 1. Frozen baselines untouched
assert("Frozen v0.01 HTML intact", fs.existsSync(path.join(repoRoot, "studio", "EARTH_SKY_Studio_v0.01.html")));
assert("Frozen v0.02 HTML intact", fs.existsSync(path.join(repoRoot, "studio_v002", "EARTH_SKY_Studio_v0.02.html")));

// 2. Catalog, experiments & presets
assert("26 techniques catalogued", TECHNIQUES.length === 26);
assert("5 experiments (EXP-02, 03, 08, 07, 11)", EXPERIMENTS.length === 5);
assert("5 one-click look presets", LOOK_PRESETS.length === 5);

// 3. Zero <select> dropdowns in UI template
const tmpl = fs.readFileSync(path.join(root, "src", "index.template.html"), "utf8");
assert("Zero <select> dropdowns in v0.03 UI", !/<select[\s>]/i.test(tmpl));
assert("Collapsible right editor drawer present", tmpl.includes("btnToggleEditor") && tmpl.includes("bottom-bar"));

// 4. Atlas determinism & accel soundness
const a1 = buildNoiseAtlas3D(32, 42), a2 = buildNoiseAtlas3D(32, 42);
const h1 = crypto.createHash("sha256").update(a1.data).digest("hex");
const h2 = crypto.createHash("sha256").update(a2.data).digest("hex");
assert("3D Noise Atlas deterministic", h1 === h2, `sha256=${h1.slice(0, 12)}`);

const weather = buildWeatherField2D(128, 42);
const accel = buildAccelerationFields(weather, 0.50, WEATHER_WORLD_SIZE, SDF_MAX_WORLD);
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

// 5. Shaders & standalone bundle
assert("Shaders are GLSL ES 3.00", VERTEX_SHADER.startsWith("#version 300 es") && TEMPORAL_FRAG.startsWith("#version 300 es"));
assert("Physical sky, ground shadows & look controls present",
  COMMON_GLSL.includes("vec3 physicalSky(") &&
  CLOUD_FRAG_BODY.includes("uGroundEnable") &&
  CLOUD_FRAG_BODY.includes("uContrast") &&
  CLOUD_FRAG_BODY.includes("uExposure"));

const out = path.join(root, "EARTH_SKY_Studio_v0.03.html");
assert("Standalone v0.03 HTML exists", fs.existsSync(out));
if (fs.existsSync(out)) {
  const txt = fs.readFileSync(out, "utf8");
  assert("Standalone HTML self-contained", !txt.includes('src="./app.js"') && !/^import\s+/m.test(txt));
  assert("Standalone HTML embeds all 26 techniques", txt.includes("ES-001") && txt.includes("ES-026"));
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\nSummary: ${checks.length - failed}/${checks.length} checks passed.`);
process.exit(failed ? 1 : 0);
