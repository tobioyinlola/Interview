// Builds the Auto-Apply panel page into <dist>/workspace (index.html + workspace.js).
//   node workspace/build.mjs [dist-folder]      (default: ../dist, where the interface goes)
// The shared engine files are plain CommonJS written for Node; the shims in src/shims stand in for
// the few Node modules they use, so the same code runs unchanged in this page.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(process.argv[2] || path.join(here, "..", "dist"));
const out = path.join(dist, "workspace");
const gen = path.join(here, ".generated");

// what the engine reads from disk in Node: built into the page instead
fs.mkdirSync(gen, { recursive: true });
const sources = {};
for (const f of ["scan_form.js", "validate_form.js", "verify_form.js", "choices.js", "settle_form.js", "next_button.js", "submit_button.js", "banner.js", "page_lib.js", "page_state.js", "judge_words.json"])
  sources[f] = fs.readFileSync(path.join(here, "auto", f), "utf8");
fs.writeFileSync(path.join(gen, "sources.js"), `export default ${JSON.stringify(sources)};\n`);

const shim = (n) => path.join(here, "src", "shims", `${n}.js`);
fs.mkdirSync(out, { recursive: true });
await build({
  entryPoints: [path.join(here, "src", "main.js")],
  outfile: path.join(out, "workspace.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  minify: false,
  legalComments: "none",
  define: { __dirname: '""', __filename: '""' },
  alias: {
    "node:fs": shim("fs"), "node:path": shim("path"), "node:os": shim("os"),
    "node:crypto": shim("crypto"), "node:net": shim("net"), "node:dns": shim("dns"),
  },
  inject: [shim("buffer")],
});
for (const f of ["index.html", "jakarta.woff2"]) fs.copyFileSync(path.join(here, f), path.join(out, f));
console.log(`workspace panel built in ${out}`);
