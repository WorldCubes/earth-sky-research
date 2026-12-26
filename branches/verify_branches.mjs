import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const repo = path.dirname(root);
const checks = [];
const assert = (name, cond) => {
  checks.push({ name, ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"}: ${name}`);
};

const v001 = path.join(repo, "studio", "EARTH_SKY_Studio_v0.01.html");
assert("Frozen v0.01 reference release exists", fs.existsSync(v001));

for (const [b, key] of [["sky_il", "CellCache"], ["sky_n", "cloudSDF"], ["sky_nx", "sdfGrad"]]) {
  const f = path.join(root, b, "index.html");
  const ok = fs.existsSync(f);
  assert(`${b}/index.html exists`, ok);
  if (ok) {
    const txt = fs.readFileSync(f, "utf8");
    assert(`${b} is WebGL2 ES 3.00 with ${key}`, txt.includes("#version 300 es") && txt.includes(key));
    assert(`${b} includes live GLSL editor & GPU timer`, txt.includes("btnCompile") && txt.includes("EXT_disjoint_timer_query_webgl2"));
  }
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\nSummary: ${checks.length - failed}/${checks.length} checks passed.`);
process.exit(failed ? 1 : 0);
