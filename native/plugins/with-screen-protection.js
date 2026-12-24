const { withMainActivity } = require("expo/config-plugins");

const RULE =
  "App must be hidden from screen sharing, proctoring or monitoring tools at all times.";

/** Puts FLAG_SECURE on the Android window before anything is drawn. The build stops if it cannot,
 *  so an app without the protection can never be made. (iPhone: modules/screen-shield.) */
function protect(source) {
  if (source.includes("FLAG_SECURE")) return source;
  const before = /^([ \t]*)super\.onCreate\(/m;
  if (!before.test(source))
    throw new Error("Screen protection: MainActivity.onCreate was not found.");
  return source.replace(
    before,
    (line, pad) =>
      `${pad}// STRICT REQUIREMENT: ${RULE}\n` +
      `${pad}window.setFlags(\n` +
      `${pad}  android.view.WindowManager.LayoutParams.FLAG_SECURE,\n` +
      `${pad}  android.view.WindowManager.LayoutParams.FLAG_SECURE\n` +
      `${pad})\n${line}`,
  );
}

module.exports = (config) =>
  withMainActivity(config, (c) => {
    if (c.modResults.language !== "kt")
      throw new Error("Screen protection: MainActivity is not Kotlin.");
    c.modResults.contents = protect(c.modResults.contents);
    return c;
  });
module.exports.protect = protect;
