import * as THREE from "three";
import { building, settings } from "./data";
import { G } from "./engine/core";
import { buildStaticLabels, loadFonts } from "./engine/labels";
import { loadWorld } from "./engine/pack";
import { World } from "./engine/world";
import { Visibility } from "./engine/visibility";
import { LampSystem } from "./render/lights";
import { PostChain } from "./render/post";
import { detectQuality, withLightmap } from "./render/quality";
import { renderConfig, syncShadowUniforms, volumeDefines, volumeUniforms } from "./render/volumetric";
import { Audio } from "./engine/audio";
import { patchShadowChunks } from "./render/shadows";
import { warmUp } from "./render/warm";
import { loadTexturesFor } from "./render/apply_quality";
import { bakedConfig, loadLight } from "./render/lightmap";
import { Loader } from "./ui/loader";

patchShadowChunks();

/**
 * Opstarten: renderer, world.pack laden (de school zoals Godot hem bouwt), en dan het spel
 * (src/game/main_game.ts, de vertaling van scripts/main.gd).
 */
const setStatus = (text: string, frac: number) => Loader.step(text, frac);
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const t0 = performance.now();
const timings: [string, number][] = [];

// ------------------------------------------------------------------ renderer en kwaliteit

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false, preserveDrawingBuffer: new URLSearchParams(location.search).has("still") });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.AgXToneMapping; // alleen in VR (daar is geen nabewerking)
renderer.toneMappingExposure = 1.15;
// VR staat niet op de website: alleen met ?vr (of ?vrsim, VR zonder bril) om te ontwikkelen
const WITH_VR = new URLSearchParams(location.search).has("vr") || new URLSearchParams(location.search).has("vrsim");
renderer.xr.enabled = WITH_VR;
renderer.info.autoReset = false;
document.body.prepend(renderer.domElement);

const { quality: detected, gpu } = detectQuality(renderer.getContext(), false);

G.renderer = renderer;
G.settings = settings;
G.building = building;

// ------------------------------------------------------------------ wereld laden

setStatus("School downloaden", 0.02);
const packing = loadWorld("world/world.pack", (f) => setStatus("School downloaden", 0.02 + f * 0.53));
// het licht is vooraf uitgerekend (?lamp=1: de oude manier, alle lampen per beeld; VR kan niet anders)
const lighting = WITH_VR || new URLSearchParams(location.search).get("lamp") === "1" ? Promise.resolve(null) : loadLight("world/", packing);
const [pack, light] = await Promise.all([packing, lighting, loadFonts("fonts/")]);
const quality = light ? withLightmap(detected) : detected;
renderConfig.poolSize = quality.pool;
renderConfig.fogLamps = quality.fogLamps;
volumeDefines.VOL_STEPS = quality.volSteps;
volumeDefines.VOL_SHADOW = quality.volShadow;
volumeDefines.HH_BUMP = quality.bump ? 1 : 0;
volumeDefines.HH_FINE = quality.fine ? 1 : 0;
bakedConfig.spec = quality.glans;
timings.push(["download", performance.now() - t0]);
setStatus("Gebouw opbouwen", 0.58);
await nextFrame();
const tb = performance.now();
const world = new World(pack, "world/", light);
G.world = world;
G.scene = world.scene;
G.physics = world.physics;
G.extra = pack.json.extra || {};
world.scene.add(buildStaticLabels(pack.json.labels));
// zoeken naar wat zwaar is: ?uit=vast,objecten,teksten,glas
for (const part of (G.args.get("uit") || "").split(",")) {
  if (part === "vast") for (const b of world.statics) b.visible = false;
  if (part === "objecten") world.dynOpaque.visible = false;
  if (part === "teksten") world.scene.getObjectByName("teksten")!.visible = false;
  if (part === "glas") world.extraChunkMeshes.flat().forEach((m) => (m.visible = false));
  if (part === "schaduw") renderer.shadowMap.enabled = false;
  if (part === "shader") world.scene.overrideMaterial = new THREE.MeshNormalMaterial();
}
const lamps = new LampSystem(pack.json.lamps, world.reg, quality.pool, quality.lampShadows, quality.lampShadowSize, quality.softShadows);
world.scene.add(lamps.group);
G.lamps = lamps;
const vis = new Visibility(world);
G.vis = vis;
// zichtbaarheid berekenen (tools/bake_pvs.mjs) en dan stoppen
if (G.args.has("bake")) {
  const { bakeVisibility } = await import("./engine/visibility");
  const data = await bakeVisibility(world, renderer, (f, t) => setStatus(`Zichtbaarheid: ${t}`, f));
  const gz = await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  await fetch("__pvs", { method: "POST", body: gz });
  (window as unknown as { __baked: number }).__baked = data.length;
  setStatus("Zichtbaarheid klaar", 1);
  await new Promise(() => undefined);
}
await vis.load("world/pvs.bin");
vis.enabled = !G.args.has("nopvs");
timings.push(["opbouwen", performance.now() - tb]);

const camera = new THREE.PerspectiveCamera(Number(settings.fov ?? 75), innerWidth / innerHeight, 0.05, 300);
G.camera = camera;
world.scene.add(camera);

const post = new PostChain(renderer);
post.prepass = light ? G.args.get("prepass") === "1" : G.args.get("prepass") !== "0";
post.setQuality(quality);
G.post = post;
G.quality = quality;

// het spel zelf (scripts/main.gd)
setStatus("Het spel klaarzetten", 0.66);
await nextFrame();
const { MainGame } = await import("./game/main_game");
// ?beeld: alleen gebouw, lampen en beeldstijl, om naast Godot te leggen (src/render/still_view.ts)
const game = G.args.has("beeld")
  ? new (await import("./render/still_view")).StillView({ camera, post, lamps })
  : new MainGame({ renderer, camera, post, quality, gpu, lamps, world, vis, timings, t0 });
G.main = game;
await game.ready();
// VR (src/xr): de knop "Spelen in VR" als de browser een bril kent, alleen met ?vr of ?vrsim
if (WITH_VR && !G.args.has("beeld")) await (await import("./xr/vr")).VR.boot(game);

loadTexturesFor(quality);

setStatus("Licht en schaduw klaarzetten", 0.72);
await nextFrame();
{
  const tw = performance.now();
  post.setSize(innerWidth, innerHeight, quality.startScale, false, Number(settings.eng_pixel_h ?? 200));
  vis.enabled = !G.args.has("nopvs");
  // hoe lang het compileren duurt weet niemand vooraf: de buis kruipt naar 96% en wacht daar
  let creep = 0.72;
  const crawl = setInterval(() => setStatus("Licht en schaduw klaarzetten", (creep += (0.96 - creep) * 0.06)), 100);
  await warmUp(renderer, world.scene, camera, post, vis);
  clearInterval(crawl);
  timings.push(["opwarmen", performance.now() - tw]);
}
timings.push(["klaar", performance.now() - t0]);
console.log("OPSTART", JSON.stringify({ timings, stats: world.stats, quality: quality.name, gpu }));
// meten: gemiddelde beeldtijd over de laatste 120 beelden
const frameTimes: number[] = [];
// tijd van JavaScript per beeld (zonder wachten op de GPU aan het eind)
const cpuTimes: number[] = [];
const perf = () => {
  const a = [...frameTimes].sort((x, y) => x - y);
  const avg = a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const cpu = cpuTimes.reduce((s, v) => s + v, 0) / Math.max(1, cpuTimes.length);
  return { avgMs: +avg.toFixed(2), cpuMs: +cpu.toFixed(2), p95Ms: +(a[Math.floor(a.length * 0.95)] ?? 0).toFixed(2), fps: +(1000 / avg).toFixed(1), calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
};
(window as unknown as { __hh: unknown }).__hh = { G, world, renderer, timings, quality, gpu, ready: false, perf };
await Loader.complete();
game.loaded();

addEventListener("resize", () => {
  // in een bril bepaalt de bril de grootte
  if (renderer.xr.isPresenting) return;
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

const clock = new THREE.Clock();
const titleSet = light?.titel ? Uint8Array.from(atob(light.titel), (c) => c.charCodeAt(0)) : null;
const _eye = new THREE.Vector3();
let lastT = performance.now();
const step = (fixed?: number) => {
  // andere kwaliteit: de shaders worden klaargezet (src/render/apply_quality.ts)
  if (G.warming) {
    clock.getDelta();
    lastT = performance.now();
    return;
  }
  const now = performance.now();
  frameTimes.push(now - lastT);
  if (frameTimes.length > 120) frameTimes.shift();
  lastT = now;
  const dt = fixed ?? Math.min(clock.getDelta(), 0.1);
  renderer.info.reset();
  G.tick(dt);
  // de plek van de camera in de wereld (hij hangt onder het hoofd van de speler, in VR onder de
  // oorsprong van de bril; position alleen is de plek ten opzichte daarvan)
  vis.fixed = game.current_camera() === G.camera ? null : titleSet;
  vis.update(game.current_camera().getWorldPosition(_eye));
  game.frame(dt);
  world.update();
  Audio.update(game.current_camera());
  // zon of maan in de mist zet Look zelf (Look._process)
  syncShadowUniforms(G.player?.flashlight?.light ?? null);
  volumeUniforms.uTime.value = G.realTime;
  post.cpuMs += (performance.now() - now - post.cpuMs) * 0.1;
  cpuTimes.push(performance.now() - now);
  if (cpuTimes.length > 120) cpuTimes.shift();
};
// ?still: geen lus, één beeld op verzoek (screenshots in een trage testbrowser zonder GPU)
if (G.args.has("still")) (window as unknown as { __step: (n?: number) => void }).__step = (n = 1) => { for (let i = 0; i < n; i++) step(1 / 30); };
else renderer.setAnimationLoop(() => step());
// meting: n beelden met glFinish, per beeld de tijd (ms)
(window as unknown as { __bench: (n: number) => unknown }).__bench = (n = 10) => {
  const gl = renderer.getContext();
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    step(1 / 60);
    gl.finish();
    out.push(+(performance.now() - a).toFixed(1));
  }
  return { ms: out, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, vakken: vis.shown };
};
// screenshot naar de dev-server (alleen bij npm run dev): __shot("naam")
(window as unknown as { __shot: (n: string) => Promise<string> }).__shot = (n: string) => {
  if (G.args.has("still")) step(1 / 30);
  return fetch(`__shot?naam=${encodeURIComponent(n)}`, { method: "POST", body: renderer.domElement.toDataURL("image/png") }).then((r) => r.text());
};

// alles staat klaar (ook __step en __bench): de meettools mogen beginnen
(window as unknown as { __hh: { ready: boolean } }).__hh.ready = true;

export { vis };
