// The shared page driver (auto/driver.js), with the one thing a web page cannot do itself changed:
// documents for uploads are written to disk by the app (aa_temp_file) and handed to the browser by
// path, exactly as the Electron app does it from its main process.
import { makeDriver } from "../auto/driver.js";

function toBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function makeWebDriver(send, invoke, opts = {}) {
  const d = makeDriver(send, { ...opts, tmpDir: "/virtual" });
  d.setFile = async (sel, name, bytes) => {
    const file = await invoke("aa_temp_file", { name, data: toBase64(bytes) });
    await d.giveFile(sel, file);
  };
  d.close = () => { invoke("aa_temp_clear").catch(() => {}); };
  return d;
}
