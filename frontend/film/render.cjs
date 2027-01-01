// Draws the film frame by frame. `node film/render.cjs <wide|tall> <out folder> [part parts | t,t,t]`
const { chromium } = require("playwright");
const fs = require("fs");
const [, , shape, dir, part, parts] = process.argv;
const FPS = 30;
(async () => {
  const b = await chromium.launch({ args: ["--allow-file-access-from-files"] });
  const p = await b.newPage({
    viewport:
      shape === "tall"
        ? { width: 800, height: 1000 }
        : { width: 1280, height: 800 },
  });
  p.on("pageerror", (e) => console.error(String(e)));
  await p.goto("file://" + __dirname + "/film.html");
  await p.evaluate(() => window.ready);
  fs.mkdirSync(dir, { recursive: true });
  const length = await p.evaluate(() => window.LENGTH);
  const shot = async (t, name) => {
    await p.evaluate(
      (at) =>
        new Promise((r) => {
          window.seek(at);
          requestAnimationFrame(() => requestAnimationFrame(r));
        }),
      t,
    );
    await p.screenshot({
      path: `${dir}/${name}.jpg`,
      type: "jpeg",
      quality: 92,
    });
  };
  if (!parts)
    for (const t of part.split(",")) await shot(+t, "t" + t.padStart(5, "0"));
  else
    for (let i = +part; i < Math.round(length * FPS); i += +parts)
      await shot(i / FPS, String(i).padStart(5, "0"));
  await b.close();
})();
