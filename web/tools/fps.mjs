// Echte spellus zonder vsync en zonder fps-limiet: gemiddelde beeldtijd per plek, zoals een speler
// het merkt (CPU en GPU werken tegelijk).   node tools/fps.mjs "<query>"
// Zonder ?res: de automatische resolutie werkt gewoon (de standaardinstelling).
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";

const [query = ""] = process.argv.slice(2);
const base = process.env.HH_URL || "http://127.0.0.1:5199/";
const SPOTS = [null, [30, 2, 20], [9, -2.5, 37], [49, 5.2, 15], [5, -3.6, 9], [67, 10.2, 18]];
const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: "shell",
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit", `--window-size=${process.env.W || 1280},${process.env.H || 720}`],
  defaultViewport: { width: Number(process.env.W || 1280), height: Number(process.env.H || 720) },
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const t0 = Date.now();
await page.goto(`${base}?nointro&${query}`, { waitUntil: "load", timeout: 60000 });
await page.waitForFunction(() => window.__hh && window.__hh.ready, { timeout: 90000 });
const readyMs = Date.now() - t0;
// eerst de textures laten binnenkomen (die laden na het eerste beeld)
await new Promise((r) => setTimeout(r, 3000)); // textures laden nog
const timings = await page.evaluate(() => window.__hh.timings);
const rows = [];
for (const s of SPOTS) {
  const per = [];
  for (const yaw of [0, 90, 180, 270]) {
    await page.evaluate((s, yaw) => {
      const p = window.__hh.G.player;
      window.__start ??= p.global_position.clone();
      p.global_position = s ? window.__start.clone().set(...s) : window.__start.clone();
      p.look_at_yaw_pitch(yaw, 0);
    }, s, yaw);
    await new Promise((r) => setTimeout(r, 1300));
    per.push(await page.evaluate(() => [window.__hh.perf().avgMs, window.__hh.perf().cpuMs ?? 0]));
  }
  rows.push([s ? s.join(",") : "start", +(per.reduce((a, b) => a + b[0], 0) / per.length).toFixed(2), +(per.reduce((a, b) => a + b[1], 0) / per.length).toFixed(2)]);
}
const avg = rows.reduce((a, r) => a + r[1], 0) / rows.length;
const scale = await page.evaluate(() => window.__hh.G.post?.scale);
console.log(`query="${query}"  klaar na ${readyMs} ms (${timings.map(([k, v]) => `${k} ${Math.round(v)}`).join(", ")})`);
console.log("  " + rows.map(([n, v, c]) => `${n}: ${v} (js ${c})`).join("  |  "));
console.log(`  GEMIDDELD ${avg.toFixed(2)} ms per beeld (${(1000 / avg).toFixed(0)} fps), resolutie ${scale}`);
if (errors.length) console.log("  fouten:", errors.slice(0, 3).join(" | "));
await browser.close();
