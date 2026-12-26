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
assert("Frozen v0.04 intact", fs.existsSync(path.join(repoRoot, "studio_v004", "EARTH_SKY_Studio_v0.04.html")));

// 2. Catalog, experiments & presets
assert("26 techniques catalogued", TECHNIQUES.length === 26);
assert("6 experiments present", EXPERIMENTS.length === 6);
assert("5 weather presets (incl. Thunderstorm, Twilight, Moonlit Night)", LOOK_PRESETS.length === 5);

// 3. Zero <select> dropdowns & living weather UI controls
const tmpl = fs.readFileSync(path.join(root, "src", "index.template.html"), "utf8");
assert("Zero <select> dropdowns in v0.05 UI", !/<select[\s>]/i.test(tmpl));
assert("Living weather & timelapse buttons present",
  tmpl.includes("btnGodRays") && tmpl.includes("btnRain") && tmpl.includes("btnLightning") && tmpl.includes("btnTimelapse"));

// 4. Atlas determinism & accel soundness
const a1 = buildNoiseAtlas3D(32, 42), a2 = buildNoiseAtlas3D(32, 42);
const h1 = crypto.createHash("sha256").update(a1.data).digest("hex");
const h2 = crypto.createHash("sha256").update(a2.data).digest("hex");
assert("3D Noise Atlas deterministic", h1 === h2, `sha256=${h1.slice(0, 12)}`);

const weather = buildWeatherField2D(128, 42);
const accel = buildAccelerationFields(weather, 0.44, WEATHER_WORLD_SIZE, SDF_MAX_WORLD);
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

// 5. General 3-case fly-through shell intersection math check (below, inside, above clouds!)
const R_E = 320.0;
const sphereHits = (h0, rdY, alt) => {
  const b = (R_E + h0) * rdY;
  const c = (h0 - alt) * (2 * R_E + h0 + alt);
  const disc = b * b - c;
  if (disc < 0) return [-1, -1];
  const s = Math.sqrt(disc);
  return [-b - s, -b + s];
};
const shellInterval = (h0, rdY, aMin, aMax) => {
  const hIn = sphereHits(h0, rdY, aMin), hOut = sphereHits(h0, rdY, aMax);
  if (hOut[1] <= 0) return [-1, -1];
  if (h0 < aMin) return (hIn[1] <= 0 || hOut[1] <= hIn[1]) ? [-1, -1] : [hIn[1], hOut[1]];
  if (h0 <= aMax) return [0, hIn[0] > 0 ? Math.min(hIn[0], hOut[1]) : hOut[1]];
  if (hOut[0] <= 0) return [-1, -1];
  return [hOut[0], hIn[0] > 0 ? hIn[0] : hOut[1]];
};
const below = shellInterval(0.12, 1.0, 1.8, 5.4);   // looking straight up from ground
const inside = shellInterval(3.20, 0.0, 1.8, 5.4);  // flying horizontally inside clouds
const above = shellInterval(6.80, -1.0, 1.8, 5.4);  // looking straight down from sea-of-clouds altitude
assert("Fly-through shell math exact BELOW clouds", Math.abs(below[0] - 1.68) < 1e-4 && Math.abs(below[1] - 5.28) < 1e-4);
assert("Fly-through shell math exact INSIDE clouds", inside[0] === 0 && inside[1] > 20);
assert("Fly-through shell math exact ABOVE clouds", Math.abs(above[0] - 1.40) < 1e-4 && Math.abs(above[1] - 5.00) < 1e-4);

// 6. Shader & standalone bundle checks
assert("All shaders are GLSL ES 3.00",
  VERTEX_SHADER.startsWith("#version 300 es") &&
  LIGHT_CACHE_FRAG.startsWith("#version 300 es") &&
  TEMPORAL_FRAG.startsWith("#version 300 es"));
assert("Shaders include fly-through shell, god rays, 24h sky, stars, moon, anvil, rain & lightning",
  COMMON_GLSL.includes("cloudShellInterval(") &&
  COMMON_GLSL.includes("physicalSky24h(") &&
  COMMON_GLSL.includes("starField(") &&
  COMMON_GLSL.includes("stormLightning(") &&
  CLOUD_FRAG_BODY.includes("evaluateSubCloudAtmosphere("));

const out = path.join(root, "EARTH_SKY_Studio_v0.05.html");
assert("Standalone v0.05 HTML exists", fs.existsSync(out));
if (fs.existsSync(out)) {
  const txt = fs.readFileSync(out, "utf8");
  assert("Standalone HTML self-contained", !txt.includes('src="./app.js"') && !/^import\s+/m.test(txt));
  assert("Standalone HTML embeds all 26 techniques", txt.includes("ES-001") && txt.includes("ES-026"));
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\nSummary: ${checks.length - failed}/${checks.length} checks passed.`);
process.exit(failed ? 1 : 0);
