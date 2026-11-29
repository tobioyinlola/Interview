// The shared engine reads three script files with fs at load time. In the panel page they are
// built into the bundle (see build.mjs), so this answers from there. Nothing here touches a disk:
// documents for uploads are written by the app itself (aa_temp_file).
import sources from "../../.generated/sources.js";

export function readFileSync(p) {
  const name = String(p).split(/[\\/]/).pop();
  if (!(name in sources)) throw new Error(`no such bundled file: ${name}`);
  return sources[name];
}
const unused = () => { throw new Error("files are written by the app, not the page"); };
export const mkdtempSync = () => "/virtual";
export const mkdirSync = unused;
export const writeFileSync = unused;
export const rmSync = () => {};
