// Test van de VR-besturing zonder bril (?vrsim): menu met de wijsstraal bedienen, instellingen
// in VR, spelen, HUD en pauze. Schrijft ../shots/web/vrtest_*.png.
//   node tools/vr_test.mjs   (dev-server op HH_URL, standaard http://127.0.0.1:5199/)
import puppeteer from "puppeteer-core";
import { chromePath } from "./chrome.mjs";

const base = process.env.HH_URL || "http://127.0.0.1:5199/";
const browser = await puppeteer.launch({
  executablePath: chromePath(),
  headless: "shell",
  args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--window-size=1280,720", "--autoplay-policy=no-user-gesture-required"],
  defaultViewport: { width: 1280, height: 720 },
});
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("framenavigated", (f) => f === page.mainFrame() && console.log("navigatie", f.url()));
page.on("console", (m) => process.env.LOG && console.log(m.text().slice(0, 200)));
await page.goto(base + "?vrsim&title", { waitUntil: "load", timeout: 60000 });
await page.waitForFunction(() => window.__hh && window.__hh.ready, { timeout: 120000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(5000);
const ok = (c, what) => console.log(`${c ? "GOED" : "FOUT"}  ${what}`);
const shot = (n) => page.screenshot({ path: `../shots/web/vrtest_${n}.png` });

const state = () =>
  page.evaluate(() => {
    const g = window.__hh.G, rig = g.main.vr_rig;
    return { menu: rig.menu_open(), page: g.main._title?._page ?? null, paused: g.paused, hud: rig.hud_panel.visible, rows: rig.menu_panel.stage ? [...rig.menu_panel.stage.querySelectorAll(".hh-row")].map((r) => r.textContent.trim()) : [] };
  });

let s = await state();
ok(s.menu && s.page === "main", `titelscherm op het menuscherm (${JSON.stringify(s)})`);
await shot("titel");

// Instellingen kiezen met straal en trekker
await page.evaluate(() => {
  const rig = window.__hh.G.main.vr_rig;
  const st = rig.menu_panel.stage;
  const row = [...st.querySelectorAll(".hh-row")].find((r) => r.textContent.includes("Instellingen"));
  const r0 = st.getBoundingClientRect(), r = row.getBoundingClientRect();
  const V2 = rig.menu_panel.px.constructor;
  const p = new V2(((r.left + 60 - r0.left) / r0.width) * 1280, ((r.top + r.height / 2 - r0.top) / r0.height) * 720);
  rig.menu_panel.point(p);
  rig.menu_panel.click(true);
  rig.menu_panel.click(false);
});
await sleep(500);
s = await state();
ok(s.page === "settings" && s.rows.some((t) => t.includes("Draaien")), `VR-instellingen via de straal (${s.rows.join(" / ")})`);
await sleep(800);
await shot("instellingen");

// stick naar rechts op "Draaien": keuze verandert en wordt bewaard
await page.evaluate(() => window.__hh.G.main.vr_rig.menu_panel.key("ArrowRight"));
await sleep(200);
const turn = await page.evaluate(() => window.__hh.G.main.vr_rig.prefs.vr_turn);
ok(turn === 1, `Draaien met de stick naar stap 45 (vr_turn ${turn})`);

// terug (B) en spelen (A)
await page.evaluate(() => window.__hh.G.main.vr_rig.menu_panel.key("Escape"));
await sleep(300);
await page.evaluate(() => {
  const k = window.__hh.G.main.vr_rig.menu_panel;
  k.key("ArrowUp"); k.key("ArrowUp"); k.key("ArrowUp"); k.key("ArrowUp");
});
await sleep(300);
await page.evaluate(() => {
  const t = window.__hh.G.main._title;
  t._menu.selected = 1; // Gebouw verkennen: zonder verhaal, meteen lopen
  window.__hh.G.main.vr_rig.menu_panel.key("Enter");
});
await sleep(4000);
s = await state();
ok(!s.menu && !s.paused, `spelen: menu weg, spel loopt (${JSON.stringify({ menu: s.menu, paused: s.paused })})`);
await sleep(8000);
await shot("spelen");

// pauze (menuknop) en weer verder
await page.evaluate(() => window.__hh.G.main._open_pause());
await sleep(800);
s = await state();
ok(s.menu && s.paused, "pauzemenu op het menuscherm");
await shot("pauze");
await page.evaluate(() => window.__hh.G.main.vr_rig.menu_panel.key("Escape"));
await sleep(500);
s = await state();
ok(!s.menu && !s.paused, "verder na Esc");

// lopen (in de simulatie met het toetsenbord; de stick gaat via dezelfde acties): het lichaam beweegt
let speed = 0;
for (const key of ["KeyW", "KeyS", "KeyA", "KeyD"]) {
  const before = await page.evaluate(() => [...window.__hh.G.player.position.toArray(), window.__hh.G.time]);
  await page.keyboard.down(key);
  await sleep(1200);
  await page.keyboard.up(key);
  const after = await page.evaluate(() => [...window.__hh.G.player.position.toArray(), window.__hh.G.time]);
  speed = Math.max(speed, Math.hypot(after[0] - before[0], after[2] - before[2]) / Math.max(0.01, after[3] - before[3]));
}
ok(speed > 1.0, `lopen (${speed.toFixed(2)} m/s speltijd)`);
// de camera staat boven het lichaam
const head = await page.evaluate(() => {
  const g = window.__hh.G, p = g.player.position, c = g.camera.getWorldPosition(p.clone());
  return [c.x - p.x, c.y - p.y, c.z - p.z];
});
ok(Math.hypot(head[0], head[2]) < 0.2 && head[1] > 1.2, `hoofd boven het lichaam (${head.map((v) => v.toFixed(2)).join(", ")})`);
// draaien: stap van 45 graden
const yaw0 = await page.evaluate(() => window.__hh.G.player.rotation.y);
await page.evaluate(() => window.__hh.G.main.vr_rig._turn(-Math.PI / 4));
await sleep(300);
const yaw1 = await page.evaluate(() => window.__hh.G.player.rotation.y);
ok(Math.abs(Math.abs(yaw1 - yaw0) - Math.PI / 4) < 0.05, `draaien draait het lichaam mee (${(((yaw1 - yaw0) * 180) / Math.PI).toFixed(1)} graden)`);
await page.evaluate(() => { window.__hh.G.player.toggle_flashlight(); window.__hh.G.player.toggle_radar?.(); window.__hh.G.player.tools.radar = 1; window.__hh.G.player.radar_on = true; });
await sleep(1500);
await shot("zaklamp");
await page.evaluate(() => window.__hh.G.hud.show_message("F voor de zaklamp.", 5));
await sleep(1500);
const sig = await page.evaluate(() => window.__hh.G.main.vr_rig.hud_panel._sig);
ok(sig.includes("trekker voor de zaklamp"), `HUD-tekst op het scherm, met de knop van de controller (${sig.slice(0, 60)})`);
await shot("hud");
ok(errors.length === 0, `geen fouten${errors.length ? ": " + errors.slice(0, 5).join(" | ") : ""}`);
await browser.close();
