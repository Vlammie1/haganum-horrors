import * as THREE from "three";
import { building, num, settings, str } from "./data";
import { Audio } from "./game/audio";
import { Door } from "./game/doors";
import { Player } from "./game/player";
import { XRRig } from "./game/xr";
import { loadTextureArrays, surfaceUniforms } from "./render/materials";
import { PostChain } from "./render/post";
import { QUALITY_ORDER, detectQuality } from "./render/quality";
import { renderConfig, syncShadowUniforms, volumeDefines, volumeUniforms } from "./render/volumetric";
import { World } from "./world";

const $ = (id: string) => document.getElementById(id)!;
const tScriptStart = performance.now();
const setStatus = (text: string, frac: number) => {
  $("status").textContent = text;
  ($("bar") as HTMLElement).style.width = `${Math.round(frac * 100)}%`;
};
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

// ------------------------------------------------------------------ renderer en kwaliteit

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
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

const params = new URLSearchParams(location.search);
const clock = new THREE.Clock();
let shake = 0;
let frames = 0;
let fpsT = 0;
let fps = 0;
let frameMs = 16;
// ?res=1.5 zet de 3D-resolutie vast (voor meten); anders stuurt de framerate hem bij
const fixedRes = Number(new URLSearchParams(location.search).get("res")) || 0;
let scale = fixedRes || quality.startScale;
let slowT = 0;
let fastT = 0;
let frameNo = 0;

// de website start in de realistische stijl; ?stijl=eng (of F4) geeft het pixelraster
let style = params.get("stijl") === "eng" ? "eng" : "realistisch";

// ------------------------------------------------------------------ wereld bouwen

const timings: [string, number][] = [];
const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
timings.push(["pagina + scripts", tScriptStart]);

setStatus("Gebouw opbouwen…", 0.3);
await nextFrame();
const tb0 = performance.now();
const world = new World(quality);
world.build();
const tBuild = performance.now() - tb0;
timings.push(["gebouw opbouwen", tBuild]);
for (const e of [...world.builder.errors, ...world.reg.errors]) console.warn(e);

const scene = world.scene;
const camera = new THREE.PerspectiveCamera(num(settings.fov, 75), innerWidth / innerHeight, 0.05, 220);
const player = new Player(world.bvh, world.doors);
const spawn = building.spawn || {};
player.pos.copy(world.builder.levelPoint(str(spawn.level, ""), spawn.at || [0, 0], 0.05));
player.yaw = (num(spawn.yaw, 0) * Math.PI) / 180;

const xr = new XRRig(renderer, camera, scene);

// zaklamp: smalle bundel met schaduw, volgt het hoofd met een beetje vertraging
const flash = new THREE.SpotLight(0xfff1dc, 0, 24, 0.42, 0.5, 2);
flash.castShadow = true;
flash.shadow.mapSize.set(quality.flashShadowSize, quality.flashShadowSize);
flash.shadow.camera.near = 0.15;
flash.shadow.camera.far = 24;
flash.shadow.bias = -0.0006;
flash.shadow.normalBias = 0.02;
scene.add(flash, flash.target);
let flashOn = false;
const flashDir = new THREE.Vector3(0, 0, -1);

const post = new PostChain(renderer);
post.prepass = params.get("prepass") !== "0";
const audio = new Audio();

// ------------------------------------------------------------------ shaders vooraf compileren

setStatus("Shaders klaarzetten…", 0.6);
await nextFrame();
const tc0 = performance.now();
placeCamera(0);
flash.intensity = 0.0001; // de zaklamp telt mee bij het compileren, ook als hij uit staat
applyStyle();
post.setSize(innerWidth, innerHeight, 1, style === "eng", num(settings.eng_pixel_h, 200));
try {
  await renderer.compileAsync(scene, camera);
} catch {
  /* oudere browsers: dan compileert het eerste beeld */
}
timings.push(["shaders", performance.now() - tc0]);
const tf0 = performance.now();
syncShadowUniforms(flash, world.moon);
world.updateMoon(player.pos);
post.render(scene, camera, 0);
renderer.getContext().finish();
timings.push(["eerste beeld", performance.now() - tf0]);
const tReady = performance.now();

// textures en geluid pas na het eerste beeld (het spel is dan al speelbaar)
let texMs = 0;
if (quality.textures) {
  const tt0 = performance.now();
  void loadTextureArrays(world.reg, () => {
    texMs = performance.now() - tt0;
  });
}

// ------------------------------------------------------------------ laadscherm

const transferred = () => {
  let bytes = nav?.transferSize || 0;
  for (const r of performance.getEntriesByType("resource") as PerformanceResourceTiming[]) bytes += r.transferSize || 0;
  return bytes;
};
function showTimes(): void {
  const rows = [
    `<b>klaar om te spelen: ${(tReady / 1000).toFixed(2)} s</b> na openen`,
    ...timings.map(([k, v]) => `${k.padEnd(18, " ")} ${Math.round(v)} ms`),
    `download            ${(transferred() / 1e6).toFixed(1)} MB`,
    `kwaliteit           ${quality.name} (${gpu.slice(0, 38)})`,
    `gebouw              ${world.stats.boxes} blokken → ${world.stats.meshes} meshes, ${world.stats.lamps} lampen, ${world.stats.doors} deuren`,
  ];
  $("times").innerHTML = rows.join("<br>");
}
if (params.has("stats")) showTimes();
console.log("OPSTART", JSON.stringify({ ready: Math.round(tReady), timings, stats: world.stats, quality: quality.name, gpu }));
setStatus("", 1);
$("load").classList.add("ready");
(window as unknown as { __hh: unknown }).__hh = { ready: tReady, timings, stats: world.stats, quality: quality.name, renderer, world, player };

const playBtn = $("play") as HTMLButtonElement;
const vrBtn = $("vr") as HTMLButtonElement;
let playing = false;
let playStart = 0;
playBtn.onclick = () => {
  audio.start();
  void renderer.domElement.requestPointerLock?.();
  startPlaying();
};
if (navigator.xr) {
  navigator.xr.isSessionSupported("immersive-vr").then((ok) => {
    vrBtn.disabled = !ok;
    vrBtn.title = ok ? "" : "Geen VR-bril gevonden";
  });
}
vrBtn.onclick = async () => {
  audio.start();
  const session = await navigator.xr!.requestSession("immersive-vr", { optionalFeatures: ["local-floor", "bounded-floor"] });
  renderer.xr.setFramebufferScaleFactor(quality.name === "laag" ? 0.8 : 1.0);
  await renderer.xr.setSession(session);
  renderer.xr.setFoveation(1);
  session.addEventListener("end", () => {
    camera.position.set(0, 0, 0);
    $("load").style.display = "grid";
    playing = false;
  });
  startPlaying();
};
function startPlaying(): void {
  $("load").style.display = "none";
  playBtn.textContent = "Verder";
  if (!playing) {
    playing = true;
    if (!playStart) {
      playStart = clock.elapsedTime;
      say("De lampen houden het niet lang meer. F: zaklamp, E: deur", 5);
      void audio.startMusic("muziek_rust", 0.25);
    }
  }
}
document.addEventListener("pointerlockchange", () => {
  if (!document.pointerLockElement && !xr.presenting) {
    playing = false;
    $("load").style.display = "grid";
  }
});

// ------------------------------------------------------------------ besturing

const keys = new Set<string>();
let statsOn = params.has("stats");
addEventListener("keydown", (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (!playing) return;
  switch (e.code) {
    case "KeyE": interact(); break;
    case "KeyF": toggleFlash(); break;
    case "KeyB": blackout(!world.lamps.blackout); break;
    case "KeyG": volumeUniforms.uBw.value = post.final.uniforms.uBw.value = 1 - post.final.uniforms.uBw.value; break;
    case "F1": statsOn = !statsOn; e.preventDefault(); break;
    case "F3": player.fly = !player.fly; say(player.fly ? "Vliegen aan" : "Vliegen uit", 1.2); e.preventDefault(); break;
    case "F4": style = style === "eng" ? "realistisch" : "eng"; applyStyle(); say(`Stijl: ${style}`, 1.2); e.preventDefault(); break;
    case "F7": {
      const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(quality.name) + 1) % QUALITY_ORDER.length];
      params.set("q", next);
      params.set("stijl", style);
      location.search = params.toString();
      e.preventDefault();
      break;
    }
    case "Space": player.jumpWanted = true; break;
  }
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("mousemove", (e) => {
  if (!playing || !document.pointerLockElement) return;
  const sens = num(settings.mouse_sensitivity, 0.0025);
  player.yaw -= e.movementX * sens;
  player.pitch = Math.max(-1.5, Math.min(1.5, player.pitch - e.movementY * sens));
});
addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

xr.onInteract = () => interact();
xr.onFlashlight = () => toggleFlash();
xr.onBril = () => (volumeUniforms.uBw.value = 1 - volumeUniforms.uBw.value);

let msgTimer = 0;
function say(text: string, seconds: number): void {
  $("msg").textContent = text;
  $("msg").style.opacity = "1";
  msgTimer = seconds;
}

function toggleFlash(): void {
  flashOn = !flashOn;
  void audio.play("click", 0.5);
}

function applyStyle(): void {
  const eng = style === "eng";
  surfaceUniforms.uPsxSnap.value = eng ? num(settings.eng_texels_per_meter, 28) : 0;
  volumeUniforms.uFogDensity.value = eng ? 0.06 : 0.032;
  volumeUniforms.uFogMax.value = eng ? 18 : 26;
  flash.angle = eng ? 0.36 : 0.45;
  post.final.uniforms.uGrain.value = eng ? 0.05 : 0.02;
  post.final.uniforms.uVignette.value = eng ? 0.45 : 0.3;
}

// ------------------------------------------------------------------ deuren

const raycaster = new THREE.Raycaster();
raycaster.far = 2.4;
function aimedDoor(): { door: Door; dist: number } | null {
  const origin = new THREE.Vector3();
  const dir = new THREE.Vector3();
  if (xr.presenting) {
    xr.right.getWorldPosition(origin);
    dir.set(0, 0, -1).applyQuaternion(xr.right.getWorldQuaternion(new THREE.Quaternion()));
  } else {
    camera.getWorldPosition(origin);
    camera.getWorldDirection(dir);
  }
  raycaster.set(origin, dir);
  const hits = raycaster.intersectObjects(world.doorMeshes, false);
  if (!hits.length) return null;
  // een muur ertussen?
  const wall = world.bvh.raycastFirst(raycaster.ray, THREE.DoubleSide);
  if (wall && wall.distance < hits[0].distance - 0.1) return null;
  return { door: hits[0].object.userData.door as Door, dist: hits[0].distance };
}

let kickCooldown = 0;
function interact(): void {
  const hit = aimedDoor();
  if (!hit) return;
  const d = hit.door;
  if (d.locked && d.kickable && !d.broken) {
    if (kickCooldown > 0) return;
    kickCooldown = 0.7;
    if (player.stamina < 0.15) {
      say("Even op adem komen…", 1.2);
      return;
    }
    player.stamina -= 0.25;
    d.kicksLeft--;
    shake = 0.25;
    void audio.play("kick", 1, 0.9);
    if (d.kicksLeft <= 0) {
      d.broken = true;
      d.locked = false;
      d.open = true;
      d.target = 1;
      void audio.play("crack", 1);
      say("De deur vliegt open.", 2);
    } else say(`${d.label}: ${"●".repeat(d.kicksLeft)} (nog ${d.kicksLeft} keer trappen)`, 1.5);
    return;
  }
  // zoals "Gebouw verkennen" in het Godot-spel: je hebt alle sleutels
  d.toggle();
  void audio.play(d.open ? "door_open" : "door_close", 0.7);
}

// ------------------------------------------------------------------ stroomstoring

let blackoutAt = num(settings.blackout_after_seconds, 13) + 12;
let surgeT = -1;
function blackout(on: boolean): void {
  if (on && !world.lamps.blackout) {
    surgeT = 3;
    world.lamps.surge = true;
  } else if (!on) {
    world.lamps.surge = false;
    world.lamps.setBlackout(false);
  }
  blackoutAt = Infinity;
}

// ------------------------------------------------------------------ hoofdlus


function placeCamera(t: number): void {
  if (xr.presenting) {
    xr.dolly.position.copy(player.pos);
    camera.near = 0.05;
    return;
  }
  xr.dolly.position.set(0, 0, 0);
  xr.dolly.rotation.set(0, 0, 0);
  const bobY = Math.sin(player.bob * Math.PI) * 0.03 * (player.grounded ? 1 : 0);
  camera.position.set(player.pos.x, player.pos.y + player.eyeHeight + bobY, player.pos.z);
  const sx = shake > 0 ? (Math.random() - 0.5) * shake * 0.08 : 0;
  camera.rotation.set(player.pitch + sx, player.yaw + Math.sin(t * 0.7) * 0.002, 0, "YXZ");
}

function updateFlash(dt: number): void {
  const head = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  if (xr.presenting) {
    xr.leftGrip.getWorldPosition(head);
    fwd.set(0, 0, -1).applyQuaternion(xr.leftGrip.getWorldQuaternion(new THREE.Quaternion()));
    flashDir.copy(fwd);
  } else {
    camera.getWorldPosition(head);
    camera.getWorldDirection(fwd);
    // telefoon iets rechtsonder, bundel loopt een fractie achter (zoals in het Godot-spel)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    head.addScaledVector(right, 0.18).y -= 0.16;
    flashDir.lerp(fwd, Math.min(1, dt * 14)).normalize();
  }
  flash.position.copy(head);
  flash.target.position.copy(head).add(flashDir);
  flash.target.updateMatrixWorld();
  flash.intensity = flashOn ? 38 : 0;
  const u = volumeUniforms;
  u.uFlashOn.value = flashOn ? 1 : 0;
  u.uFlashPos.value.copy(head);
  u.uFlashDir.value.copy(flashDir);
  u.uFlashCol.value.set(1, 0.94, 0.86).multiplyScalar(1.2);
  u.uFlashCos.value.set(Math.cos(flash.angle), Math.cos(flash.angle * (1 - flash.penumbra)));
}

function dynamicResolution(dt: number): void {
  if (style === "eng" || xr.presenting || fixedRes) return;
  // zakt het beeld onder 55 fps, dan omlaag; ruim boven 58 fps een tijd lang, dan voorzichtig omhoog
  if (frameMs > 18.5) {
    slowT += dt;
    fastT = 0;
  } else if (frameMs < 17.4) {
    fastT += dt;
    slowT = 0;
  }
  // veel te traag: sneller en grover omlaag; daarna een tijd niet meer omhoog (geen heen-en-weer)
  const crawling = frameMs > 30;
  if (slowT > (crawling ? 0.15 : 0.35) && scale > quality.minScale) {
    scale = Math.max(quality.minScale, scale - (crawling ? 0.1 : 0.05));
    slowT = 0;
    fastT = -8;
  } else if (fastT > 2.5 && scale < quality.maxScale) {
    scale = Math.min(quality.maxScale, scale + 0.05);
    fastT = 0;
  }
}

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  renderer.info.reset();
  const t = clock.elapsedTime;
  frameNo++;
  frameMs += (dt * 1000 - frameMs) * 0.1;
  frames++;
  fpsT += dt;
  if (fpsT >= 0.5) {
    fps = frames / fpsT;
    frames = 0;
    fpsT = 0;
  }

  if (playing) {
    if (!xr.presenting) {
      player.move.set((keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0), (keys.has("KeyW") ? 1 : 0) - (keys.has("KeyS") ? 1 : 0));
      player.running = keys.has("ShiftLeft") || keys.has("ShiftRight");
      player.crouching = keys.has("ControlLeft") || keys.has("KeyC");
      player.moveYaw = null;
    } else xr.update(player, camera);
    player.update(dt);
    if (playStart && t - playStart > blackoutAt) blackout(true);
  }
  if (surgeT > 0) {
    surgeT -= dt;
    if (surgeT <= 0) {
      world.lamps.surge = false;
      world.lamps.setBlackout(true);
      void audio.play("bang", 0.9, 0.7);
      say("De stroom valt uit.", 2.5);
    }
  }
  for (const d of world.doors) d.update(dt);
  kickCooldown -= dt;
  shake = Math.max(0, shake - dt);
  if (msgTimer > 0) {
    msgTimer -= dt;
    if (msgTimer <= 0) $("msg").style.opacity = "0";
  }

  placeCamera(t);
  camera.updateMatrixWorld();
  const eye = new THREE.Vector3();
  camera.getWorldPosition(eye);
  world.lamps.update(dt, eye, t);
  world.updateMoon(eye);
  updateFlash(dt);
  syncShadowUniforms(flash, world.moon);
  volumeUniforms.uTime.value = t;
  volumeUniforms.uFrame.value = frameNo;

  if (xr.presenting) {
    renderer.render(scene, camera);
  } else {
    dynamicResolution(dt);
    post.setSize(innerWidth, innerHeight, scale, style === "eng", num(settings.eng_pixel_h, 200));
    post.bloomOn = quality.bloom;
    post.final.uniforms.uExhaust.value = player.stamina < 0.25 ? (0.25 - player.stamina) * 4 : 0;
    post.render(scene, camera, t);
  }

  // HUD
  if (playing && !xr.presenting) {
    const hit = aimedDoor();
    $("act").textContent = hit ? (hit.door.locked && hit.door.kickable && !hit.door.broken ? `E: ${hit.door.label} intrappen` : `E: ${hit.door.label} ${hit.door.open ? "dicht" : "open"}`) : "";
  }
  ($("stamfill") as HTMLElement).style.width = `${player.stamina * 100}%`;
  ($("stam") as HTMLElement).style.opacity = player.stamina < 0.99 ? "1" : "0";
  const st = $("stats");
  st.style.display = statsOn ? "block" : "none";
  if (statsOn && frameNo % 10 === 0) {
    const info = renderer.info;
    st.textContent =
      `${fps.toFixed(0)} fps  ${frameMs.toFixed(1)} ms\n` +
      `3D ${post.w}x${post.h} (${style === "eng" ? "pixelraster" : Math.round(scale * 100) + "%"})\n` +
      `draw calls ${info.render.calls}  driehoeken ${(info.render.triangles / 1000).toFixed(0)}k\n` +
      `shaders ${info.programs?.length ?? "?"}  textures ${info.memory.textures}${texMs ? ` (geladen in ${Math.round(texMs)} ms)` : ""}\n` +
      `kwaliteit ${quality.name}  lampen ${quality.pool} (${quality.lampShadows} met schaduw)  mist ${quality.volSteps} stappen\n` +
      `klaar na ${(tReady / 1000).toFixed(2)} s  gebouw ${Math.round(tBuild)} ms\n` +
      `pos ${player.pos.x.toFixed(1)}, ${player.pos.y.toFixed(1)}, ${player.pos.z.toFixed(1)}`;
  }
});

