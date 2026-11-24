import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { G, Processor, gpos } from "../../engine/core";
import type { DynBox } from "../../engine/physics";
import type { ObjInstance } from "../../engine/world";
import { withVolume } from "../../render/materials";

/**
 * Gedeelde hulpjes voor de objecten met spellogica (src/game/world): Godot-tweens, groepen,
 * lichtjes van objecten, kleine meshes voor objecten die tijdens het spel ontstaan, en het
 * opzoeken van knopen en botsdozen in een ObjInstance.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

// ------------------------------------------------------------------ knopen uit de export

/** Godot-verwijzing {node: i} binnen een object naar de Object3D. */
export function node_of(inst: ObjInstance, ref: any): THREE.Object3D | null {
  if (!ref || typeof ref.node !== "number") return null;
  return inst.nodes[ref.node] ?? null;
}

/** Index van een knoop binnen het object. */
export function index_of(inst: ObjInstance, ref: any): number {
  return ref && typeof ref.node === "number" ? ref.node : -1;
}

/** Botsdozen van knoop i en alles eronder (de vormen van een StaticBody3D). */
export function boxes_under(inst: ObjInstance, i: number): DynBox[] {
  const out: DynBox[] = [];
  if (i < 0) return out;
  inst.nodes[i].traverse((o) => {
    const b = o.userData.box as DynBox | undefined;
    if (b) out.push(b);
  });
  return out;
}

/** Plek van een speler, docent of knoop (Godot: (x as Node3D).global_position); null als het geen Node3D is. */
export function pos_of(n: any, out = new THREE.Vector3()): THREE.Vector3 | null {
  if (!n) return null;
  if (n instanceof THREE.Object3D) return gpos(n, out);
  const p = n.global_position;
  if (p instanceof THREE.Vector3) return out.copy(p);
  if (n.root instanceof THREE.Object3D) return gpos(n.root, out);
  return null;
}

// ------------------------------------------------------------------ groepen

const groups = new Map<string, Set<any>>();

/** Godot: add_to_group */
export function add_to_group(o: any, name: string): void {
  let s = groups.get(name);
  if (!s) groups.set(name, (s = new Set()));
  s.add(o);
}

export function remove_from_group(o: any, name: string): void {
  groups.get(name)?.delete(o);
}

/** Godot: get_tree().get_nodes_in_group(naam) */
export function get_nodes_in_group(name: string): any[] {
  const s = groups.get(name);
  return s ? [...s] : [];
}

// ------------------------------------------------------------------ tweens

export type Ease = (t: number) => number;
export const LINEAR: Ease = (t) => t;
/** TRANS_SINE + EASE_OUT */
export const SINE_OUT: Ease = (t) => Math.sin((t * Math.PI) / 2);
/** TRANS_QUAD + EASE_OUT */
export const QUAD_OUT: Ease = (t) => 1 - (1 - t) * (1 - t);
/** TRANS_CUBIC + EASE_OUT */
export const CUBIC_OUT: Ease = (t) => 1 - Math.pow(1 - t, 3);

interface Step {
  kind: "prop" | "wait" | "call";
  get?: () => number;
  set?: (v: number) => void;
  to?: number;
  from?: number;
  dur: number;
  ease?: Ease;
  fn?: () => void;
  t: number;
  started: boolean;
}

/**
 * Godot: create_tween(). Stappen na elkaar (of tegelijk met set_parallel), met tween_property,
 * tween_interval en tween_callback. De beginwaarde van een stap wordt genomen als de stap begint,
 * net als in Godot. Loopt in _process en stopt mee als het spel pauzeert.
 */
export class Tween implements Processor {
  private steps: Step[] = [];
  private parallel = false;
  private i = 0;
  private done = false;
  private stopper: (() => void) | null = null;
  /** Godot: signaal finished */
  private on_finished: (() => void)[] = [];

  constructor() {
    // Godot begint de tween in het eerstvolgende beeld
    this.stopper = G.add(this);
  }

  set_parallel(on = true): this {
    this.parallel = on;
    return this;
  }

  tween_property(get: () => number, set: (v: number) => void, to: number, dur: number, ease: Ease = LINEAR): this {
    this.steps.push({ kind: "prop", get, set, to, dur, ease, t: 0, started: false });
    return this;
  }

  tween_interval(dur: number): this {
    this.steps.push({ kind: "wait", dur, t: 0, started: false });
    return this;
  }

  tween_callback(fn: () => void): this {
    this.steps.push({ kind: "call", fn, dur: 0, t: 0, started: false });
    return this;
  }

  finished(fn: () => void): this {
    this.on_finished.push(fn);
    return this;
  }

  kill(): void {
    this.done = true;
    this.stopper?.();
    this.stopper = null;
  }

  is_running(): boolean {
    return !this.done;
  }

  /** Eén stap verder; geeft true als de stap klaar is. */
  private run(s: Step, dt: number): boolean {
    if (!s.started) {
      s.started = true;
      if (s.kind === "prop") s.from = s.get!();
      if (s.kind === "call") {
        s.fn!();
        return true;
      }
    }
    if (s.kind === "call") return true;
    s.t += dt;
    const k = s.dur > 0 ? Math.min(1, s.t / s.dur) : 1;
    if (s.kind === "prop") s.set!(s.from! + (s.to! - s.from!) * s.ease!(k));
    return k >= 1;
  }

  process(dt: number): void {
    if (this.done) return;
    if (this.parallel) {
      let all = true;
      for (const s of this.steps) if (!(s.t >= s.dur && s.started) && !this.run(s, dt)) all = false;
      if (all) this.finish();
      return;
    }
    let left = dt;
    while (this.i < this.steps.length) {
      const s = this.steps[this.i];
      const before = s.t;
      if (!this.run(s, left)) return;
      // rest van de tijd naar de volgende stap
      left = Math.max(0, left - Math.max(0, s.dur - before));
      this.i++;
    }
    this.finish();
  }

  private finish(): void {
    this.kill();
    for (const f of this.on_finished) f();
  }
}

// ------------------------------------------------------------------ materialen en kleine meshes

const matCache = new Map<string, THREE.MeshStandardMaterial>();

/** Godot: StandardMaterial3D met albedo, metallic, roughness en eventueel emissie (kleuren in sRGB). */
export function std_mat(col: [number, number, number], metal = 0, rough = 1, emit: [number, number, number] = [0, 0, 0], emit_e = 0, shared = true): THREE.MeshStandardMaterial {
  const key = `${col.join(",")}|${metal}|${rough}|${emit.join(",")}|${emit_e}`;
  if (shared) {
    const hit = matCache.get(key);
    if (hit) return hit;
  }
  const m = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setRGB(col[0], col[1], col[2], THREE.SRGBColorSpace),
    metalness: metal,
    roughness: rough,
  });
  if (emit_e > 0 || !shared) {
    m.emissive.setRGB(emit[0], emit[1], emit[2], THREE.SRGBColorSpace);
    m.emissiveIntensity = emit_e;
  }
  // dezelfde sleutel als de standaardmaterialen van de wereld: geen extra shaderprogramma's
  withVolume(m, "std");
  if (shared) matCache.set(key, m);
  return m;
}

/** Een deel van een kleine mesh: geometrie in de assen van het object, met een materiaal. */
export interface Part {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
}

/** Godot: BoxMesh met grootte size op pos (en draaiing rot, Euler YXZ zoals Godot). */
export function box_part(size: [number, number, number], pos: [number, number, number], mat: THREE.Material, rot?: [number, number, number]): Part {
  const g = new THREE.BoxGeometry(size[0], size[1], size[2]);
  place(g, pos, rot);
  return { geo: g, mat };
}

/** Godot: CylinderMesh (as langs y) met straal r, hoogte h en 14 segmenten. */
export function cyl_part(r: number, h: number, pos: [number, number, number], rot: [number, number, number], mat: THREE.Material): Part {
  const g = new THREE.CylinderGeometry(r, r, h, 14);
  place(g, pos, rot);
  return { geo: g, mat };
}

const _e = new THREE.Euler();
const _m = new THREE.Matrix4();
function place(g: THREE.BufferGeometry, pos: [number, number, number], rot?: [number, number, number]): void {
  if (rot) g.applyMatrix4(_m.makeRotationFromEuler(_e.set(rot[0], rot[1], rot[2], "YXZ")));
  g.translate(pos[0], pos[1], pos[2]);
}

/** Delen met hetzelfde materiaal samen in één mesh (één draw call per materiaal). */
export function build_parts(parts: Part[], parent: THREE.Object3D): THREE.Mesh[] {
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const p of parts) {
    let l = by.get(p.mat);
    if (!l) by.set(p.mat, (l = []));
    l.push(p.geo);
  }
  const out: THREE.Mesh[] = [];
  for (const [mat, geos] of by) {
    const g = geos.length === 1 ? geos[0] : mergeGeometries(geos.map((x) => x.index ? x.toNonIndexed() : x));
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    parent.add(mesh);
    out.push(mesh);
  }
  return out;
}

// ------------------------------------------------------------------ lichtjes van objecten

export interface ExtraLight {
  pos: THREE.Vector3;
  color: THREE.Color;
  energy: number;
  range: number;
  on: boolean;
}

/** Godot: een OmniLight3D zonder schaduw aan een object (via G.lamps.extras, geen eigen three.js-licht). */
export function add_extra_light(pos: THREE.Vector3, col: [number, number, number], range: number, energy: number): ExtraLight {
  const e: ExtraLight = { pos: pos.clone(), color: new THREE.Color().setRGB(col[0], col[1], col[2], THREE.SRGBColorSpace), energy, range, on: true };
  G.lamps?.extras?.push(e);
  return e;
}

export function remove_extra_light(e: ExtraLight | null): void {
  if (!e) return;
  e.on = false;
  const list = G.lamps?.extras as ExtraLight[] | undefined;
  if (!list) return;
  const i = list.indexOf(e);
  if (i >= 0) list.splice(i, 1);
}

// ------------------------------------------------------------------ objecten die tijdens het spel ontstaan

/** Een losse knoop in de wereld (Godot: main.add_child(x); x.global_position = p). */
export function spawn_root(pos: THREE.Vector3, name: string): THREE.Object3D {
  const root = new THREE.Object3D();
  root.name = name;
  root.position.copy(pos);
  G.scene.add(root);
  root.updateMatrixWorld(true);
  return root;
}

/** Doos voor de kijkstraal of botsing (Godot: StaticBody3D met een BoxShape3D) aan een knoop. */
export function add_box(parent: THREE.Object3D, size: [number, number, number], center: [number, number, number], layer: number, owner: unknown): DynBox {
  const holder = new THREE.Object3D();
  holder.position.set(center[0], center[1], center[2]);
  parent.add(holder);
  holder.updateMatrixWorld(true);
  return G.physics.addBox(holder, new THREE.Matrix4(), new THREE.Vector3(size[0] / 2, size[1] / 2, size[2] / 2), layer, owner);
}

/** Afstand van de camera tot een punt (voor het overslaan van werk voor verre objecten). */
const _cam = new THREE.Vector3();
export function camera_dist(p: THREE.Vector3): number {
  // wereldpositie: de camera hangt aan het hoofd van de speler, .position is lokaal
  return G.camera ? G.camera.getWorldPosition(_cam).distanceTo(p) : 0;
}
