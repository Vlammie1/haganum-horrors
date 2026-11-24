import * as THREE from "three";
import { building, settings } from "./data";
import { G } from "./engine/core";
import { buildStaticLabels, loadFonts } from "./engine/labels";
import { loadWorld } from "./engine/pack";
import { World } from "./engine/world";
import { Visibility } from "./engine/visibility";
import { LampSystem } from "./render/lights";
import { PostChain } from "./render/post";
import { detectQuality } from "./render/quality";
import { renderConfig, syncShadowUniforms, volumeDefines, volumeUniforms } from "./render/volumetric";
import { loadTextureArrays } from "./render/materials";
import { Audio } from "./engine/audio";

/**
 * Opstarten: renderer, world.pack laden (de school zoals Godot hem bouwt), en dan het spel
 * (src/game/main_game.ts, de vertaling van scripts/main.gd).
 */
const $ = (id: string) => document.getElementById(id)!;
const setStatus = (text: string, frac: number) => {
  $("status").textContent = text;
  ($("bar") as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
};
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
renderer.xr.enabled = true;
renderer.info.autoReset = false;
document.body.prepend(renderer.domElement);

const { quality, gpu } = detectQuality(renderer.getContext(), false);
renderConfig.poolSize = quality.pool;
renderConfig.fogLamps = quality.fogLamps;
volumeDefines.VOL_STEPS = quality.volSteps;
volumeDefines.VOL_SHADOW = quality.volShadow;
volumeDefines.HH_BUMP = quality.bump ? 1 : 0;

G.renderer = renderer;
G.settings = settings;
G.building = building;

// ------------------------------------------------------------------ wereld laden

setStatus("School laden…", 0.02);
const [pack] = await Promise.all([loadWorld("world/world.pack", (f) => setStatus("School laden…", 0.02 + f * 0.6)), loadFonts("fonts/")]);
timings.push(["download", performance.now() - t0]);
setStatus("School opbouwen…", 0.65);
await nextFrame();
const tb = performance.now();
const world = new World(pack, "world/");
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
const lamps = new LampSystem(pack.json.lamps, world.reg, quality.pool, quality.lampShadows, quality.lampShadowSize);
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
post.prepass = G.args.get("prepass") !== "0";
post.setQuality(quality);
G.post = post;
G.quality = quality;

// het spel zelf (scripts/main.gd)
setStatus("Spel klaarzetten…", 0.8);
await nextFrame();
const { MainGame } = await import("./game/main_game");
// ?beeld: alleen gebouw, lampen en beeldstijl, om naast Godot te leggen (src/render/still_view.ts)
const game = G.args.has("beeld")
  ? new (await import("./render/still_view")).StillView({ camera, post, lamps })
  : new MainGame({ renderer, camera, post, quality, gpu, lamps, world, vis, timings, t0 });
G.main = game;
await game.ready();
// VR (src/xr): de knop "Spelen in VR" als de browser een bril kent, of ?vrsim (VR zonder bril)
if (!G.args.has("beeld")) await (await import("./xr/vr")).VR.boot(game);

if (quality.textures) void loadTextureArrays(world.reg, () => undefined);

setStatus("Shaders klaarzetten…", 0.9);
await nextFrame();
try {
  await renderer.compileAsync(world.scene, camera);
} catch {
  /* oudere browsers: dan compileert het eerste beeld */
}
// één beeld met alles erop en eraan (dieptevoorpass, schaduwkaarten, nabewerking) achter het
// laadscherm: dan compileren die shaders nu, en niet midden in het spel
{
  const tw = performance.now();
  vis.enabled = false;
  vis.update(camera.position);
  post.setSize(innerWidth, innerHeight, quality.startScale, false, Number(settings.eng_pixel_h ?? 200));
  renderer.shadowMap.needsUpdate = true;
  post.render(world.scene, camera, 0);
  renderer.getContext().finish();
  vis.enabled = !G.args.has("nopvs");
  timings.push(["opwarmen", performance.now() - tw]);
}
timings.push(["klaar", performance.now() - t0]);
console.log("OPSTART", JSON.stringify({ timings, stats: world.stats, quality: quality.name, gpu }));
// meten: gemiddelde beeldtijd over de laatste 120 beelden
const frameTimes: number[] = [];
const perf = () => {
  const a = [...frameTimes].sort((x, y) => x - y);
  const avg = a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  return { avgMs: +avg.toFixed(2), p95Ms: +(a[Math.floor(a.length * 0.95)] ?? 0).toFixed(2), fps: +(1000 / avg).toFixed(1), calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
};
(window as unknown as { __hh: unknown }).__hh = { G, world, renderer, timings, quality, gpu, ready: true, perf };
game.loaded();

addEventListener("resize", () => {
  // in een bril bepaalt de bril de grootte
  if (renderer.xr.isPresenting) return;
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

const clock = new THREE.Clock();
const _eye = new THREE.Vector3();
let lastT = performance.now();
const step = (fixed?: number) => {
  const now = performance.now();
  frameTimes.push(now - lastT);
  if (frameTimes.length > 120) frameTimes.shift();
  lastT = now;
  const dt = fixed ?? Math.min(clock.getDelta(), 0.1);
  renderer.info.reset();
  G.tick(dt);
  // de plek van de camera in de wereld (hij hangt onder het hoofd van de speler, in VR onder de
  // oorsprong van de bril; position alleen is de plek ten opzichte daarvan)
  vis.update(G.camera.getWorldPosition(_eye));
  game.frame(dt);
  world.update();
  Audio.update(game.current_camera());
  // zon of maan in de mist zet Look zelf (Look._process)
  syncShadowUniforms(G.player?.flashlight?.light ?? null);
  volumeUniforms.uTime.value = G.realTime;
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

export { vis };
