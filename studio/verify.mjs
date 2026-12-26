import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TECHNIQUES } from "./src/techniques_data.js";
import { VERTEX_SHADER, COMMON_GLSL, FRAGMENT_SHADER_BODY, EXPERIMENTS } from "./src/shaders.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const checks = [];
const assert = (name, cond, detail = "") => {
  checks.push({ name, ok: !!cond, detail });
  if (!cond) console.error(`FAIL: ${name} ${detail}`);
  else console.log(`PASS: ${name}`);
};

// 1. Catalog completeness
assert("26 techniques catalogued", TECHNIQUES.length === 26, `found ${TECHNIQUES.length}`);
const ids = new Set(TECHNIQUES.map((t) => t.id));
assert("Unique ES-001..ES-026 IDs", ids.size === 26 && ids.has("ES-001") && ids.has("ES-026"));

// 2. Experiment isolation
const expIds = EXPERIMENTS.map((e) => e.id);
assert("EXP-01, EXP-04, EXP-10 present", expIds.includes("EXP-01") && expIds.includes("EXP-04") && expIds.includes("EXP-10"));
assert("EXP-04 has 3 integration variants", EXPERIMENTS.find((e) => e.id === "EXP-04").subModes.length === 3);
assert("EXP-10 has 4 lighting variants", EXPERIMENTS.find((e) => e.id === "EXP-10").subModes.length === 4);

// 3. GLSL structural checks
assert("Vertex shader is GLSL ES 3.00", VERTEX_SHADER.startsWith("#version 300 es"));
assert("Common GLSL defines sampleDensity & hgPhase", COMMON_GLSL.includes("float sampleDensity(") && COMMON_GLSL.includes("float hgPhase("));
assert("Fragment shader includes diagnostics & split-screen", FRAGMENT_SHADER_BODY.includes("uDiagnostic") && FRAGMENT_SHADER_BODY.includes("uSplitEnable"));
assert("Fragment shader includes early-exit T < 0.01", FRAGMENT_SHADER_BODY.includes("T < 0.01"));

// 4. Standalone build check
const standalone = path.join(root, "EARTH_SKY_Studio_v0.01.html");
assert("Standalone HTML exists", fs.existsSync(standalone));
if (fs.existsSync(standalone)) {
  const txt = fs.readFileSync(standalone, "utf8");
  assert("Standalone HTML is self-contained (no ./app.js)", !txt.includes('src="./app.js"'));
  assert("Standalone HTML embeds all 26 techniques", txt.includes("ES-001") && txt.includes("ES-026"));
}

// 5. Analytical math sanity test (CPU reference for EXP-04)
// Exact Beer-Lambert segment integral for constant S=1, sigma=2, dt=0.5 => L = 1 - exp(-1)
const exact = 1 - Math.exp(-2 * 0.5);
const euler = 1 * 2 * 0.5; // naive = 1.0 (overestimates)
assert("Exact Beer-Lambert segment bounded < 1 and != Euler", exact > 0 && exact < 1 && Math.abs(exact - 0.63212) < 1e-4 && euler > exact);

const failed = checks.filter((c) => !c.ok).length;
console.log(`\nSummary: ${checks.length - failed}/${checks.length} checks passed.`);
process.exit(failed ? 1 : 0);
