import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(root, "src");

const html = fs.readFileSync(path.join(src, "index.template.html"), "utf8");
const css = fs.readFileSync(path.join(src, "styles.css"), "utf8");
const techniques = fs.readFileSync(path.join(src, "techniques_data.js"), "utf8").replace(/^export\s+/gm, "");
const atlas = fs.readFileSync(path.join(src, "noise_atlas.js"), "utf8").replace(/^export\s+/gm, "");
const shaders = fs.readFileSync(path.join(src, "shaders.js"), "utf8").replace(/^export\s+/gm, "");
const app = fs.readFileSync(path.join(src, "app.js"), "utf8")
  .replace(/^import[\s\S]*?from\s+["']\.\/.*["'];?\s*$/gm, "");

const bundled = html
  .replace('<link rel="stylesheet" href="./styles.css" />', `<style>\n${css}\n</style>`)
  .replace('<script type="module" src="./app.js"></script>', `<script type="module">\n${techniques}\n\n${atlas}\n\n${shaders}\n\n${app}\n</script>`);

const outPath = path.join(root, "EARTH_SKY_Studio_v0.05.html");
fs.writeFileSync(outPath, bundled, "utf8");
console.log(`Built standalone studio v0.05: ${outPath} (${Buffer.byteLength(bundled, "utf8")} bytes)`);
