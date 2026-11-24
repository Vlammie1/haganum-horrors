// Vaste meting van de beeldtijd (voor/na vergelijken), met de echte Chrome (GPU) van deze pc.
//   node tools/perf.mjs "<query>" [res]
// Zet de 3D-resolutie vast (res, standaard 0.7 zoals de start van "midden"), loopt een vaste reeks
// plekken en kijkrichtingen langs en geeft per plek de mediaan van de beeldtijd (CPU + GPU,
// met glFinish) en het gemiddelde over alles. Vereist een draaiende dev-server (npm run dev).
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";

const [query = "", res = "0.7"] = process.argv.slice(2);
const base = process.env.HH_URL || "http://127.0.0.1:5199/";
// plekken in de school: [naam, x, y, z]; per plek vier kijkrichtingen
const SPOTS = [
  ["start", null, null, null],
  ["hal", 30, 2, 20],
  ["aula", 9, -2.5, 37],
  ["lokaal102", 49, 5.2, 15],
  ["kluisjes", 5, -3.6, 9],
  ["lokaal205", 67, 10.2, 18],
];
const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: "shell",
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--window-size=1280,720", "--window-position=-2400,0"],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.goto(`${base}?still&nointro&res=${res}&${query}`, { waitUntil: "load", timeout: 60000 });
await page.waitForFunction(() => window.__hh && window.__hh.ready, { timeout: 90000 });
// eerst de textures laten binnenkomen (die laden na het eerste beeld)
await new Promise((r) => setTimeout(r, 3000)); // textures laden nog
const startup = await page.evaluate(() => window.__hh.timings);
const out = await page.evaluate(async (spots) => {
  const { G } = window.__hh;
  const p = G.player;
  const gl = window.__hh.renderer.getContext();
  const start = p.global_position.clone();
  const rows = [];
  for (const [name, x, y, z] of spots) {
    const all = [];
    const cpu = [];
    for (const yaw of [0, 90, 180, 270]) {
      if (x == null) p.global_position = start.clone();
      else p.global_position = start.clone().set(x, y, z);
      p.look_at_yaw_pitch(yaw, 0);
      // even laten wennen (lampen, zichtbaarheid, schaduwen)
      for (let i = 0; i < 8; i++) window.__step(1);
      gl.finish();
      for (let i = 0; i < 20; i++) {
        const a = performance.now();
        window.__step(1);
        const b = performance.now();
        gl.finish();
        all.push(performance.now() - a);
        cpu.push(b - a);
      }
    }
    const med = (v) => [...v].sort((m, n) => m - n)[Math.floor(v.length / 2)];
    rows.push({ name, ms: +med(all).toFixed(2), cpu: +med(cpu).toFixed(2), calls: window.__hh.renderer.info.render.calls, tris: window.__hh.renderer.info.render.triangles });
  }
  return rows;
}, SPOTS);
const avg = out.reduce((s, r) => s + r.ms, 0) / out.length;
console.log(`query="${query}" res=${res}`);
for (const r of out) console.log(`  ${r.name.padEnd(10)} ${String(r.ms).padStart(6)} ms  (cpu ${r.cpu})  calls ${r.calls}  tris ${r.tris}`);
console.log(`  GEMIDDELD  ${avg.toFixed(2)} ms   opstart: ${startup.map(([k, v]) => `${k} ${Math.round(v)}`).join(", ")}`);
if (errors.length) console.log("  fouten:", errors.slice(0, 3).join(" | "));
await browser.close();
