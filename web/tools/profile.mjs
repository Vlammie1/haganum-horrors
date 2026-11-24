// CPU-profiel van n beelden (zwaarste JavaScript-functies op eigen tijd), met de echte Chrome.
//   node tools/profile.mjs "<query>" [n]
// Met PROFILE_LOAD=1 het profiel van het opstarten in plaats van de beelden.
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";

const [query = "", n = "120"] = process.argv.slice(2);
const base = process.env.HH_URL || "http://127.0.0.1:5199/";
const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: "shell",
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--window-size=1280,720", "--window-position=-2400,0"],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const cdp = await page.createCDPSession();
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
const load = !!process.env.PROFILE_LOAD;
if (load) await cdp.send("Profiler.start");
await page.goto(`${base}?still&nointro&${query}`, { waitUntil: "load", timeout: 60000 });
await page.waitForFunction(() => window.__hh && window.__hh.ready, { timeout: 90000 });
// dezelfde plekken als tools/perf.mjs; eerst één ronde zonder profiel (shaders compileren)
const tour = (k) => {
  const { G } = window.__hh;
  const p = G.player;
  const gl = window.__hh.renderer.getContext();
  const start = (window.__start ??= p.global_position.clone());
  const spots = [null, [30, 2, 20], [9, -2.5, 37], [49, 5.2, 15], [5, -3.6, 9], [67, 10.2, 18]];
  for (const s of spots) for (const yaw of [0, 90, 180, 270]) {
    p.global_position = s ? start.clone().set(...s) : start.clone();
    p.look_at_yaw_pitch(yaw, 0);
    for (let i = 0; i < k; i++) { window.__step(1); gl.finish(); }
  }
};
if (!load) {
  await page.evaluate(`(${tour})(6)`);
  await cdp.send("Profiler.start");
  await page.evaluate(`(${tour})(${Math.max(1, Math.round(Number(n) / 24))})`);
}
const { profile } = await cdp.send("Profiler.stop");
const self = new Map();
const dt = profile.timeDeltas;
const byId = new Map(profile.nodes.map((nd) => [nd.id, nd]));
const counts = new Map();
for (let i = 0; i < profile.samples.length; i++) counts.set(profile.samples[i], (counts.get(profile.samples[i]) || 0) + (dt[i] || 0));
let total = 0;
for (const [id, us] of counts) {
  const nd = byId.get(id);
  const cf = nd.callFrame;
  const key = `${cf.functionName || "(anon)"}  ${cf.url.split("/").slice(-2).join("/")}:${cf.lineNumber + 1}`;
  self.set(key, (self.get(key) || 0) + us);
  total += us;
}
const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.TOP || 30));
console.log(`totaal ${(total / 1000).toFixed(0)} ms${load ? "" : `, per beeld ${(total / 1000 / (24 * Math.max(1, Math.round(Number(n) / 24)))).toFixed(2)} ms`}`);
for (const [k, us] of top) console.log(`${(us / 1000).toFixed(1).padStart(8)} ms  ${((100 * us) / total).toFixed(1).padStart(5)}%  ${k}`);
await browser.close();
