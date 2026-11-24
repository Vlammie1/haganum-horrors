// Screenshot na een stukje JavaScript in de pagina (testen van docenten, monster en regie).
//   node tools/eval_shot.mjs <naam> "<query>" "<js>" [wachtms] [js-na-wachten]
// In de js staan G (window.__hh.G) en THREE-loze hulpjes: v(x,y,z) maakt een vector via de speler.
// Voorbeeld: node tools/eval_shot.mjs lineup "nointro" "lineup()" 3000
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";

const [name = "eval", query = "", code = "", wait = "3000", after = ""] = process.argv.slice(2);
const base = process.env.HH_URL || "http://127.0.0.1:5199/";
const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: "shell",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--window-size=1280,720", "--autoplay-policy=no-user-gesture-required"],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const logs = [];
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}\n${e.stack ?? ""}`));
await page.goto(base + "?" + query, { waitUntil: "load", timeout: 90000 });
await page.waitForFunction(() => window.__hh && window.__hh.ready, { timeout: 120000 }).catch(() => logs.push("[timeout] niet klaar"));
await new Promise((r) => setTimeout(r, 1500));
const helpers = `
  const G = window.__hh.G;
  const P = G.player;
  const D = G.director;
  const V = P.position.constructor;
  const v = (x, y, z) => new V(x, y, z);
  const lineup = (turn = 0) => {
    let i = 0;
    const out = [];
    const fwd = P.global_transform.basis.z.clone().negate();
    const right = P.global_transform.basis.x.clone();
    for (const who in D.characters) {
      const t = D._spawn(D.characters[who], P.position.clone().addScaledVector(fwd, 3.2).addScaledVector(right, (i - 1.5) * 1.1));
      t.state = 3;
      t.rotation.y = P.rotation.y + Math.PI + turn;
      out.push(t);
      i++;
    }
    return out;
  };
`;
let res = null;
try {
  res = await page.evaluate(`(async () => { ${helpers} ${code} })()`);
} catch (e) {
  logs.push("[evalfout] " + e.message);
}
await new Promise((r) => setTimeout(r, Number(wait)));
if (after) {
  try {
    res = await page.evaluate(`(async () => { ${helpers} ${after} })()`);
  } catch (e) {
    logs.push("[evalfout] " + e.message);
  }
}
try {
  await page.screenshot({ path: `../shots/web/${name}.png` });
} catch (e) {
  logs.push("[fout] " + e.message);
}
console.log("RESULT", JSON.stringify(res));
for (const l of logs.slice(-40)) console.log(l);
await browser.close();
