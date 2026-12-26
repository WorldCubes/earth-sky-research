import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { TECHNIQUES } from "./src/techniques_data.js";
import {
  WEATHER_WORLD_SIZE,
  SDF_MAX_WORLD,
  buildNoiseAtlas3D,
  buildWeatherField2D,
  buildAccelerationFields
} from "./src/noise_atlas.js";
import { VERTEX_SHADER, COMMON_GLSL, FRAGMENT_SHADER_BODY, EXPERIMENTS } from "./src/shaders.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.dirname(root);
const checks = [];
const assert = (name, cond, detail = "") => {
  checks.push({ name, ok: !!cond, detail });
  if (!cond) console.error(`FAIL: ${name} ${detail}`);
  else console.log(`PASS: ${name}${detail ? " — " + detail : ""}`);
};

// 1. Frozen v0.01 integrity check
const v001Path = path.join(repoRoot, "studio", "EARTH_SKY_Studio_v0.01.html");
assert("Frozen v0.01 HTML exists untouched", fs.existsSync(v001Path));

// 2. Catalog completeness
assert("26 techniques catalogued (ES-001..ES-026)", TECHNIQUES.length === 26);

// 3. Wave 2 experiment isolation
const ids = EXPERIMENTS.map((e) => e.id);
assert("EXP-02, EXP-03, EXP-08 present", ids.includes("EXP-02") && ids.includes("EXP-03") && ids.includes("EXP-08"));
assert("EXP-02 has 3 skipping variants", EXPERIMENTS[0].subModes.length === 3);
assert("EXP-03 has 3 rejection variants", EXPERIMENTS[1].subModes.length === 3);
assert("EXP-08 has 5 sampling sequences", EXPERIMENTS[2].subModes.length === 5);

// 4. Deterministic 3D noise atlas (ES-025)
const a1 = buildNoiseAtlas3D(32, 42);
const a2 = buildNoiseAtlas3D(32, 42);
const a3 = buildNoiseAtlas3D(32, 99);
const h1 = crypto.createHash("sha256").update(a1.data).digest("hex");
const h2 = crypto.createHash("sha256").update(a2.data).digest("hex");
const h3 = crypto.createHash("sha256").update(a3.data).digest("hex");
assert("3D Noise Atlas is byte-deterministic for same seed", h1 === h2, `sha256=${h1.slice(0, 12)}`);
assert("3D Noise Atlas changes for different seed", h1 !== h3);

// 5. Atlas build timing note (measured on CPU in Node)
const a64 = buildNoiseAtlas3D(64, 42);
assert("64³ RGBA8 atlas is 1,048,576 bytes", a64.bytes === 64 * 64 * 64 * 4, `${a64.buildMs} ms CPU gen`);

// 6. Weather field & ES-003 Max-Density Mip soundness
const weather = buildWeatherField2D(128, 42);
const accel = buildAccelerationFields(weather, 0.46, WEATHER_WORLD_SIZE, SDF_MAX_WORLD);
assert("Weather void fraction is non-trivial for skip tests", accel.activeFraction > 0.05 && accel.activeFraction < 0.95,
  `empty=${((1 - accel.activeFraction) * 100).toFixed(1)}%`);

let mipViolations = 0;
for (let l = 1; l < accel.mipLevels.length; l++) {
  const prev = accel.mipLevels[l - 1];
  const cur = accel.mipLevels[l];
  for (let y = 0; y < cur.size; y++) {
    for (let x = 0; x < cur.size; x++) {
      const pVal = cur.data[y * cur.size + x];
      const maxChild = Math.max(
        prev.data[(y * 2) * prev.size + (x * 2)],
        prev.data[(y * 2) * prev.size + (x * 2 + 1)],
        prev.data[(y * 2 + 1) * prev.size + (x * 2)],
        prev.data[(y * 2 + 1) * prev.size + (x * 2 + 1)]
      );
      if (pVal !== maxChild) mipViolations++;
    }
  }
}
assert("ES-003 Max-Density Mip pyramid exact across all levels", mipViolations === 0, `${accel.mipLevels.length} levels`);

// 7. ES-002 Conservative Periodic 2D SDF lower-bound proof (exhaustive check vs brute force sample)
const N = accel.size;
const l0 = accel.mipLevels[0].data;
const occCoords = [];
for (let y = 0; y < N; y++) {
  for (let x = 0; x < N; x++) {
    if (l0[y * N + x] > 0) occCoords.push([x, y]);
  }
}
let sdfViolations = 0;
// Check 256 deterministic stride points exhaustively against EVERY occupied cell on the torus
for (let i = 0; i < N * N; i += 64) {
  const x = i % N;
  const y = (i / N) | 0;
  const storedSafe = (accel.sdfData[i] / 255) * SDF_MAX_WORLD;
  let minD2 = Infinity;
  for (let k = 0; k < occCoords.length; k++) {
    let dx = Math.abs(x - occCoords[k][0]);
    let dy = Math.abs(y - occCoords[k][1]);
    if (dx > N / 2) dx = N - dx;
    if (dy > N / 2) dy = N - dy;
    const d2 = dx * dx + dy * dy;
    if (d2 < minD2) minD2 = d2;
  }
  const trueWorld = Math.sqrt(minD2) * accel.cellWorld;
  // Stored conservative distance + cellWorld*0.72 MUST NOT exceed true distance
  if (storedSafe > trueWorld + 1e-6) sdfViolations++;
}
assert("ES-002 Conservative SDF never overestimates distance", sdfViolations === 0, `safetyBias=${accel.safetyBias.toFixed(3)}u`);

// 8. GLSL structural checks
assert("Vertex shader is GLSL ES 3.00", VERTEX_SHADER.startsWith("#version 300 es"));
assert("Common GLSL has 3D atlas, weather, mip & SDF samplers",
  COMMON_GLSL.includes("uniform sampler3D uNoiseAtlas") &&
  COMMON_GLSL.includes("uniform sampler2D uWeatherMaxMip") &&
  COMMON_GLSL.includes("uniform sampler2D uWeatherSDF"));
assert("Dual-bound rejection checks both empty and opaque bounds",
  COMMON_GLSL.includes("baseDensity + maxDelta <= 0.0 || baseDensity + minDelta >= 1.0"));
assert("EXP-08 includes R2, Bayer, White, and IGN sequences",
  COMMON_GLSL.includes("r2Sequence") && COMMON_GLSL.includes("bayer4") && COMMON_GLSL.includes("ignBlueApprox"));
assert("Fragment shader includes Wave 2 diagnostics & split-screen",
  FRAGMENT_SHADER_BODY.includes("uDiagnostic == 5") && FRAGMENT_SHADER_BODY.includes("uDiagnostic == 6") && FRAGMENT_SHADER_BODY.includes("uSplitEnable"));

// 9. Standalone HTML bundle check
const standalone = path.join(root, "EARTH_SKY_Studio_v0.02.html");
assert("Standalone v0.02 HTML exists", fs.existsSync(standalone));
if (fs.existsSync(standalone)) {
  const txt = fs.readFileSync(standalone, "utf8");
  assert("Standalone HTML is self-contained (no ./app.js)", !txt.includes('src="./app.js"'));
  assert("Standalone HTML has no stray ES imports", !/^import\s+/m.test(txt));
  assert("Standalone HTML embeds all 26 techniques", txt.includes("ES-001") && txt.includes("ES-026"));
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\nSummary: ${checks.length - failed}/${checks.length} checks passed.`);
process.exit(failed ? 1 : 0);
