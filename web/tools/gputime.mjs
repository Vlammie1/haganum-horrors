// GPU-tijd per frame, per pass (3D-scène, dieptevoorpass, nabewerking), met
// EXT_disjoint_timer_query_webgl2 en de echte GPU.   node tools/gputime.mjs "<query>" [url]
// Loopt dezelfde plekken en kijkrichtingen af als tools/perf.mjs. Vereist een draaiende server.
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";
const [query = "", base = "http://127.0.0.1:5199/"] = process.argv.slice(2);
const browser = await puppeteer.launch({ executablePath: chromePath(), headless: "shell", args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-privileged-webgl-extensions", "--enable-webgl-draft-extensions"], defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.goto(base + "?still&nointro&res=0.7&" + query, { waitUntil: "load" });
await page.waitForFunction(() => window.__hh && window.__hh.ready, { timeout: 90000 });
// eerst de textures laten binnenkomen (die laden na het eerste beeld)
await new Promise((r) => setTimeout(r, 3000)); // textures laden nog
const r = await page.evaluate(async () => {
  const { G, renderer } = window.__hh;
  const gl = renderer.getContext();
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  if (!ext) return "geen timer-query";
  const acc = {}; const pending = [];
  let active = null;
  const begin = (label) => { if (active) return false; const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); active = label; pending.push([label, q]); return true; };
  const end = () => { gl.endQuery(ext.TIME_ELAPSED_EXT); active = null; };
  const sm = renderer.shadowMap; const smr = sm.render.bind(sm);
  const sr = renderer.render.bind(renderer);
  renderer.render = (s, c) => {
    const k = s.isMesh ? "nabewerking" : s.overrideMaterial ? "dieptevoorpass" : "3D-scène";
    const mine = begin(k); sr(s, c); if (mine) end();
  };
  const p = G.player, start = p.global_position.clone();
  const spots = [null, [30, 2, 20], [9, -2.5, 37], [49, 5.2, 15], [5, -3.6, 9], [67, 10.2, 18]];
  let frames = 0;
  for (const pass of [0, 1]) {
    for (const s of spots) for (const yaw of [0, 90, 180, 270]) {
      p.global_position = s ? start.clone().set(...s) : start.clone(); p.look_at_yaw_pitch(yaw, 0);
      for (let i = 0; i < 4; i++) { window.__step(1); if (pass) frames++; }
      if (!pass) pending.length = 0;
    }
  }
  gl.finish();
  await new Promise((res) => setTimeout(res, 500));
  for (const [label, q] of pending) {
    if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue;
    acc[label] = (acc[label] || 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
  }
  const out = {}; let tot = 0;
  for (const k in acc) { out[k] = +(acc[k] / frames).toFixed(2); tot += acc[k] / frames; }
  out.totaalGPU = +tot.toFixed(2);
  return out;
});
console.log(query, JSON.stringify(r));
await browser.close();
