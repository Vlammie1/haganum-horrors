import * as THREE from "three";
import type { World, ObjInstance } from "./world";
import type { Physics } from "./physics";
import type { LampSystem } from "../render/lights";
import { Dict } from "./pack";

/**
 * Het "spel" als geheel, zoals de scèneboom in Godot: één plek waar elk onderdeel de andere
 * vindt (G.player, G.director, G.hud, ...). De onderdelen in src/game en src/ui zijn één op één
 * vertalingen van de GDScript-klassen, met dezelfde namen voor velden en functies (snake_case),
 * zodat de code naast elkaar te lezen is.
 */

/** Godot-signaal: connect, disconnect, emit. */
export class Signal<A extends unknown[] = []> {
  private fns: ((...a: A) => void)[] = [];
  connect(fn: (...a: A) => void): void {
    if (!this.fns.includes(fn)) this.fns.push(fn);
  }
  disconnect(fn: (...a: A) => void): void {
    this.fns = this.fns.filter((f) => f !== fn);
  }
  is_connected(fn: (...a: A) => void): boolean {
    return this.fns.includes(fn);
  }
  emit(...a: A): void {
    for (const f of [...this.fns]) f(...a);
  }
}

/** scripts/events.gd */
export const Events = {
  /** Geluid in de wereld. loudness is ongeveer de straal in meters waarop een docent het hoort. */
  noise: new Signal<[THREE.Vector3, number]>(),
  /** Het piepje van de radar. Alleen het monster hoort het. */
  radar_ping: new Signal<[THREE.Vector3, number]>(),
  /** De speler zet een stap op deze ondergrond (een geluidsbank van Sfx). Het monster bootst hem na. */
  player_step: new Signal<[string]>(),
  /** Een wekker gaat af: het monster komt erop af, waar het ook is (Teacher.lure). */
  lure: new Signal<[THREE.Vector3]>(),
  /** Korte tekst in beeld. */
  message: new Signal<[string, number]>(),
  /** Alle lampen met groep "blackout" vallen uit. */
  blackout: new Signal<[]>(),
  /** De speler is door een uitgang naar buiten. */
  escaped: new Signal<[]>(),
  /** Een docent pakt de speler: punishment "phone", "homework", "catch" of "kill". */
  caught: new Signal<[string, string]>(),
  say(text: string, duration = 3.5): void {
    this.message.emit(text, duration);
  },
  make_noise(pos: THREE.Vector3, loudness: number): void {
    this.noise.emit(pos.clone(), loudness);
  },
};

/** Iets met _process en/of _physics_process, zoals een Node in Godot. */
export interface Processor {
  /** Godot: _process(delta) */
  process?(dt: number): void;
  /** Godot: _physics_process(delta); hier met een vaste stap van 1/60 s */
  physics_process?(dt: number): void;
  /** Godot: process_mode = ALWAYS (loopt door als het spel gepauzeerd is) */
  always?: boolean;
}

interface Timer {
  left: number;
  resolve: () => void;
  always: boolean;
}

export const PHYSICS_DT = 1 / 60;

/**
 * Wat in Godot een interactable is: een object met get_prompt en interact. De speler kijkt
 * met een straal; de doos die hij raakt (DynBox.owner) wijst naar zo'n object.
 */
export interface Interactable {
  get_prompt(player: unknown): string;
  interact(player: unknown): void;
}

export function isInteractable(o: unknown): o is Interactable {
  return !!o && typeof (o as Interactable).interact === "function" && typeof (o as Interactable).get_prompt === "function";
}

/* eslint-disable @typescript-eslint/no-explicit-any */
class GameContext {
  renderer!: THREE.WebGLRenderer;
  scene!: THREE.Scene;
  camera!: THREE.PerspectiveCamera;
  world!: World;
  physics!: Physics;
  lamps!: LampSystem;
  /** nabewerking (src/render/post.ts) en kwaliteit (src/render/quality.ts) */
  post: any = null;
  /** zichtbaarheid per cel (src/engine/visibility.ts): G.vis.isVisible(punt) */
  vis: any = null;
  quality: any = null;
  /**
   * Shaders worden opnieuw klaargezet (andere kwaliteit, src/render/apply_quality.ts): de spellus
   * staat even stil en het laatste beeld blijft staan, in plaats van haperend door te spelen.
   */
  warming = false;
  /** instellingen uit data/settings.json */
  settings: Dict = {};
  /** building.json */
  building: Dict = {};
  /** gegevens van de bouwer, de inrichting en de regie uit de export (world.pack: extra) */
  extra: Dict = {};
  /** URL-parameters, zoals de commandoregel van Godot (?verkennen, ?nointro, ...) */
  args = new URLSearchParams(location.search);
  // de onderdelen (gezet door main.ts); any, zodat elk onderdeel los gebouwd kan worden
  player: any = null;
  director: any = null;
  hud: any = null;
  look: any = null;
  main: any = null;
  sfx: any = null;
  vr: any = null;
  /** Godot: get_tree().paused */
  paused = false;
  /** speltijd in seconden (stopt als het spel gepauzeerd is) */
  time = 0;
  /** echte tijd sinds het begin */
  realTime = 0;
  private procs: Processor[] = [];
  private timers: Timer[] = [];
  private acc = 0;

  /** Godot: add_child van een node met _process; geeft een functie om weer te stoppen. */
  add(p: Processor): () => void {
    this.procs.push(p);
    return () => this.remove(p);
  }

  remove(p: Processor): void {
    const i = this.procs.indexOf(p);
    if (i >= 0) this.procs.splice(i, 1);
  }

  /** Godot: await get_tree().create_timer(sec).timeout (stopt mee als het spel pauzeert). */
  timer(sec: number, always = false): Promise<void> {
    return new Promise((resolve) => this.timers.push({ left: sec, resolve, always }));
  }

  /** Hoe ver het beeld tussen de vorige en de volgende fysicastap zit (0..1), om soepel te tekenen. */
  get physics_alpha(): number {
    return Math.min(1, this.acc / PHYSICS_DT);
  }

  /** Godot: await get_tree().process_frame */
  frame(): Promise<void> {
    return this.timer(0);
  }

  /** Alles van het spel één beeld verder. */
  tick(dt: number): void {
    this.realTime += dt;
    if (!this.paused) this.time += dt;
    // vaste stap voor _physics_process (zoals Godot: 60 per seconde)
    this.acc = Math.min(this.acc + dt, PHYSICS_DT * 4);
    while (this.acc >= PHYSICS_DT) {
      this.acc -= PHYSICS_DT;
      for (const p of [...this.procs]) if (p.physics_process && (!this.paused || p.always)) p.physics_process(PHYSICS_DT);
    }
    for (const p of [...this.procs]) if (p.process && (!this.paused || p.always)) p.process(dt);
    if (this.timers.length) {
      const done: Timer[] = [];
      for (const t of this.timers) {
        if (this.paused && !t.always) continue;
        t.left -= dt;
        if (t.left <= 0) done.push(t);
      }
      if (done.length) {
        this.timers = this.timers.filter((t) => !done.includes(t));
        for (const t of done) t.resolve();
      }
    }
  }

  /** Objecten uit de export met een bepaald script (bijv. "door.gd"). */
  objects(script: string): ObjInstance[] {
    return this.world.objects.filter((o) => o.script === script);
  }

  /** Verwijzing uit de export ({obj, node} of {lamp}) naar het object of de lamp. */
  ref(r: any): any {
    if (!r || typeof r !== "object") return null;
    if (typeof r.lamp === "number") return this.lamps.lamps[r.lamp];
    if (typeof r.obj === "number") {
      const o = this.world.objects[r.obj];
      if (!o) return null;
      return r.node ? o.nodes[r.node] : o.root.userData.port ?? o;
    }
    return null;
  }
}

export const G = new GameContext();

// ------------------------------------------------------------------ Godot-hulpjes

export const randf = (): number => Math.random();
export const randf_range = (a: number, b: number): number => a + Math.random() * (b - a);
export const randi_range = (a: number, b: number): number => a + Math.floor(Math.random() * (b - a + 1));
export const clampf = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export const lerpf = (a: number, b: number, t: number): number => a + (b - a) * t;
export const move_toward = (a: number, b: number, d: number): number => (Math.abs(b - a) <= d ? b : a + Math.sign(b - a) * d);
export const deg_to_rad = (d: number): number => (d * Math.PI) / 180;
export const rad_to_deg = (r: number): number => (r * 180) / Math.PI;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clampf((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Godot: wrapf */
export const wrapf = (v: number, a: number, b: number): number => {
  const r = b - a;
  return a + ((((v - a) % r) + r) % r);
};
/** Godot: lerp_angle */
export const lerp_angle = (a: number, b: number, t: number): number => {
  const d = wrapf(b - a, -Math.PI, Math.PI);
  return a + d * t;
};
/** Godot: Array.pick_random() */
export const pick_random = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)];
/** Godot: Array.shuffle() (op zijn plek) */
export const shuffle = <T>(a: T[]): T[] => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
/** Godot: Vector3 uit een JSON-lijst */
export const v3 = (a: number[] | undefined, fb: [number, number, number] = [0, 0, 0]): THREE.Vector3 => new THREE.Vector3(...((a && a.length >= 3 ? a : fb) as [number, number, number]));
/** Godot: global_position van een Object3D */
export const gpos = (o: THREE.Object3D, out = new THREE.Vector3()): THREE.Vector3 => {
  o.updateWorldMatrix(true, false);
  return out.setFromMatrixPosition(o.matrixWorld);
};
/** Godot: -global_transform.basis.z (kijkrichting) */
export const gforward = (o: THREE.Object3D, out = new THREE.Vector3()): THREE.Vector3 => {
  o.updateWorldMatrix(true, false);
  return out.setFromMatrixColumn(o.matrixWorld, 2).negate().normalize();
};
