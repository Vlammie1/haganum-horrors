import * as THREE from "three";
import { Audio, Stream, loadStream, oneShot3D } from "../engine/audio";

/**
 * scripts/world/sfx.gd. Geluiden: opnames (CC0, Kenney) als "bank" met varianten waaruit
 * willekeurig gekozen wordt; wat er niet als opname is, wordt berekend. Een eigen bestand
 * assets/sounds/<naam>.ogg gaat altijd voor (die staan in public/snd, zie tools/make_textures.py).
 */
const RATE = 22050;
const BANKS: Record<string, [string, number]> = {
  // naam -> [voorvoegsel, aantal varianten] (de bestanden in assets/sounds/kenney)
  step_tile: ["footstep_concrete_", 5],
  step_wood: ["footstep_wood_", 5],
  step_grass: ["footstep_grass_", 5],
  step_carpet: ["footstep_carpet_", 5],
  step_teacher: ["footstep0", 10],
  kick: ["impactWood_heavy_", 5],
  crack: ["impactPlank_medium_", 5],
  door_open: ["doorOpen_", 2],
  door_close: ["doorClose_", 4],
  creak: ["creak", 3],
  pop: ["impactGlass_light_", 5],
  key: ["metalClick", 1],
  latch: ["metalLatch", 1],
  cloth: ["cloth", 4],
  giant: ["impactPunch_heavy_", 5],
  thud: ["impactSoft_heavy_", 5],
  metal_heavy: ["impactMetal_heavy_", 5],
  bell: ["impactBell_heavy_", 5],
};

/** Eigen geluiden in assets/sounds (gaan voor de berekende). */
const OWN = new Set([
  "blikje", "docent_gil", "docent_gil_man", "docent_gil_vrouw", "kast_open", "monster_adem", "monster_gil", "monster_grom_1", "monster_grom_2",
  "monster_grom_3", "monster_klik", "monster_rasp", "monster_rommel", "monster_scheur", "monster_schrik", "monster_stap_1", "monster_stap_2",
  "monster_stap_3", "muziek_jacht", "muziek_rust", "muziek_spanning", "radar_piep", "wekker_bel", "wekker_tik",
]);

function bankFiles(prefix: string, n: number): string[] {
  const out: string[] = [];
  // de deuren zijn genummerd vanaf 1, zonder nullen ervoor
  if (prefix.startsWith("door")) for (let i = 1; i <= n; i++) out.push(`${prefix}${i}.ogg`);
  else if (prefix.endsWith("_")) for (let i = 0; i < n; i++) out.push(`${prefix}${String(i).padStart(3, "0")}.ogg`);
  else if (prefix === "footstep0") for (let i = 0; i < n; i++) out.push(`footstep0${i}.ogg`);
  else if (n === 1) out.push(`${prefix}.ogg`);
  else for (let i = 1; i <= n; i++) out.push(`${prefix}${i}.ogg`);
  return out;
}

function makeWav(s: Float32Array, loop = false): () => AudioBuffer {
  return () => {
    const b = Audio.ctx.createBuffer(1, s.length, RATE);
    b.copyToChannel(s, 0);
    void loop;
    return b;
  };
}

const lerpf = (a: number, b: number, t: number) => a + (b - a) * t;
const TAU = Math.PI * 2;

function noiseBurst(length: number, decay: number, smooth: number, gain: number, crackle = false): Float32Array {
  const n = Math.floor(length * RATE);
  const s = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const env = !crackle ? Math.exp(-t / decay) : Math.exp(-t / decay) * (0.4 + 0.6 * (Math.random() < 0.08 ? 1 : 0));
    lp = lerpf(Math.random() * 2 - 1, lp, smooth);
    s[i] = lp * env * gain;
  }
  return s;
}

function thud(length: number, freq: number, noiseAmt: number, gain: number): Float32Array {
  const n = Math.floor(length * RATE);
  const s = new Float32Array(n);
  let lp = 0, phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const f = freq * (1 + 1.5 * Math.exp(-t * 30));
    phase += (TAU * f) / RATE;
    const env = Math.exp(-t * 9);
    lp = lerpf(Math.random() * 2 - 1, lp, 0.85);
    s[i] = (Math.sin(phase) * 0.8 + lp * noiseAmt * Math.exp(-t * 25)) * env * gain;
  }
  return s;
}

function hum(length: number): Float32Array {
  const n = Math.floor(length * RATE);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    // 100 Hz brom met boventonen, zoals een oude tl-buis of gloeilamp met slechte dimmer
    let v = Math.sin(TAU * 100 * t) * 0.5 + Math.sin(TAU * 200 * t) * 0.25 + Math.sin(TAU * 300 * t) * 0.12;
    v += (Math.random() - 0.5) * 0.05;
    s[i] = v * 0.25;
  }
  return s;
}

function drone(length: number): Float32Array {
  const n = Math.floor(length * RATE);
  const s = new Float32Array(n);
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let v = Math.sin(TAU * 41 * t) * 0.35 + Math.sin(TAU * 41.5 * t) * 0.35 + Math.sin(TAU * 61.5 * t) * 0.12;
    lp = lerpf(Math.random() * 2 - 1, lp, 0.97);
    v += lp * 0.6;
    s[i] = v * 0.35;
  }
  return s;
}

/** Twee doffe slagen: een hartslag, als lus. */
function heartbeat(): Float32Array {
  const n = Math.floor(RATE);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let v = 0;
    for (const start of [0, 0.28]) {
      const u = t - start;
      if (u >= 0) v += Math.sin(TAU * 48 * u) * Math.exp(-u * 18) * (start === 0 ? 1 : 0.7);
    }
    s[i] = v * 0.9;
  }
  return s;
}

function creak(length: number): Float32Array {
  const n = Math.floor(length * RATE);
  const s = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const f = 180 + 90 * Math.sin(t * 7) + 40 * Math.sin(t * 23);
    phase += (TAU * f) / RATE;
    const env = Math.sin((Math.PI * t) / length);
    const saw = ((phase / TAU) % 1) * 2 - 1;
    s[i] = saw * env * 0.25 * (0.7 + 0.3 * (Math.random() < 0.5 ? 1 : 0));
  }
  return s;
}

const LOOPED = new Set(["hum", "drone", "heartbeat"]);

export class Sfx {
  private static cache = new Map<string, Stream>();
  private static banks = new Map<string, Stream[]>();

  /** Alle varianten van een bank (of een lege lijst). */
  static bank(name: string): Stream[] {
    let list = Sfx.banks.get(name);
    if (list) return list;
    list = [];
    const b = BANKS[name];
    if (b) for (const f of bankFiles(b[0], b[1])) list.push(loadStream(f));
    Sfx.banks.set(name, list);
    return list;
  }

  /** Godot: Sfx.get_stream(naam): een opname, een eigen bestand of een berekend geluid. */
  static get_stream(name: string): Stream {
    const variants = Sfx.bank(name);
    if (variants.length) return variants[Math.floor(Math.random() * variants.length)];
    const hit = Sfx.cache.get(name);
    if (hit) return hit;
    let stream: Stream;
    if (OWN.has(name)) stream = loadStream(name + ".ogg", name.startsWith("muziek_"));
    else {
      let s: Float32Array;
      switch (name) {
        case "step": case "step_tile": s = noiseBurst(0.09, 0.025, 0.18, 0.6); break;
        case "step_wood": s = thud(0.12, 140, 0.4, 0.5); break;
        case "kick": s = thud(0.45, 70, 0.9, 0.9); break;
        case "crack": s = noiseBurst(0.6, 0.15, 0.55, 1, true); break;
        case "pop": s = noiseBurst(0.12, 0.02, 0.8, 0.7); break;
        case "hum": s = hum(2); break;
        case "drone": s = drone(6); break;
        case "creak": s = creak(0.9); break;
        case "sub": s = thud(1.4, 38, 0.35, 1); break;
        case "heartbeat": s = heartbeat(); break;
        default: s = noiseBurst(0.1, 0.03, 0.3, 0.5);
      }
      stream = new Stream(name, makeWav(s), LOOPED.has(name));
    }
    Sfx.cache.set(name, stream);
    return stream;
  }

  /** Godot: Sfx.play_at(host, naam, plek, volume_db, pitch, max_distance): losse 3D-klank (unit_size 4, bus World). */
  static play_at(_host: unknown, name: string, pos: THREE.Vector3, volume_db = 0, pitch = 1, max_distance = 30): void {
    oneShot3D(Sfx.get_stream(name), pos.clone(), volume_db, pitch, max_distance, 4);
  }
}
