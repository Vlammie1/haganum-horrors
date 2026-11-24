import * as THREE from "three";
import { G, Processor, gpos } from "../../engine/core";
import type { DynBox } from "../../engine/physics";
import { Sfx } from "../sfx";
import { Part, add_box, add_to_group, box_part, build_parts, cyl_part, remove_from_group, spawn_root, std_mat } from "./common";
import { Pickup } from "./pickup";

/**
 * scripts/world/tool_pickup.gd. Een hulpmiddel dat ergens in het gebouw ligt. Elke ronde liggen
 * ze op een andere plek (zie Director.spread_tools). E pakt het op.
 *   radar     toets 1: aan of uit. Toont het monster en de docenten. Het monster hoort het
 *             piepen; in een metalen kast galmt het, en dan trekt het monster de kast open.
 *   wekker    toets 2: gooien. Tikt even en gaat dan af: docenten en het monster gaan kijken.
 *   drank     toets 3: energiedrank. Stamina vol en een tijd rennen zonder moe te worden.
 *   zaklamp   een echte zaklamp: F gebruikt hem in plaats van je telefoon (wordt niet afgepakt).
 *
 * Bestaat niet in de export (de regie verspreidt ze tijdens het spel): ToolPickup.spawn bouwt
 * dezelfde kleine meshes als _ready in Godot.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
type C3 = [number, number, number];

export class ToolPickup implements Processor {
  static readonly KINDS: Record<string, { label: string; key: string }> = {
    radar: { label: "Radar", key: "1" },
    wekker: { label: "Wekker", key: "2" },
    drank: { label: "Energiedrank", key: "3" },
    zaklamp: { label: "Zaklamp", key: "F" },
  };

  kind = "radar";
  _glint: THREE.Sprite | null = null;
  _t = Math.random() * 10.0;
  root: THREE.Object3D;
  private box: DynBox | null = null;
  private stop_proc: (() => void) | null = null;
  private freed = false;

  constructor(kind: string, pos: THREE.Vector3) {
    this.kind = kind;
    this.root = spawn_root(pos, "Hulpmiddel");
  }

  /** Godot: ToolPickup.new() + kind + main.add_child + global_position (Director.spread_tools). */
  static spawn(kind: string, pos: THREE.Vector3): ToolPickup {
    const t = new ToolPickup(kind, pos);
    t._ready();
    return t;
  }

  _ready(): void {
    add_to_group(this, "tool_pickup");
    const root = new THREE.Object3D();
    root.rotation.y = Math.random() * Math.PI * 2;
    this.root.add(root);
    const parts: Part[] = [];
    const PI = Math.PI;
    switch (this.kind) {
      case "radar":
        parts.push(this._box([0.09, 0.03, 0.15], [0, 0.015, 0], [0.16, 0.17, 0.15], 0.6));
        parts.push(this._box([0.07, 0.004, 0.07], [0, 0.031, -0.025], [0.05, 0.25, 0.12], 0.1, [0.2, 0.89, 0.48], 0.6));
        parts.push(this._box([0.008, 0.11, 0.008], [0.035, 0.07, 0.06], [0.3, 0.3, 0.3], 0.4));
        break;
      case "wekker":
        parts.push(this._cyl(0.055, 0.04, [0, 0.06, 0], [PI / 2, 0, 0], [0.55, 0.12, 0.1]));
        parts.push(this._cyl(0.045, 0.004, [0, 0.06, -0.021], [PI / 2, 0, 0], [0.9, 0.88, 0.8]));
        for (const sx of [-1.0, 1.0]) parts.push(this._cyl(0.022, 0.012, [sx * 0.035, 0.115, 0], [0, 0, sx * 0.5], [0.7, 0.65, 0.5], 0.9));
        parts.push(this._box([0.01, 0.02, 0.01], [-0.04, 0.012, 0], [0.2, 0.2, 0.2], 0.5));
        parts.push(this._box([0.01, 0.02, 0.01], [0.04, 0.012, 0], [0.2, 0.2, 0.2], 0.5));
        break;
      case "drank":
        parts.push(this._cyl(0.033, 0.12, [0, 0.06, 0], [0, 0, 0], [0.1, 0.32, 0.55], 0.8));
        parts.push(this._cyl(0.03, 0.006, [0, 0.123, 0], [0, 0, 0], [0.75, 0.75, 0.75], 0.9));
        break;
      case "zaklamp":
        parts.push(this._cyl(0.018, 0.17, [0, 0.02, 0], [PI / 2, 0, 0], [0.12, 0.12, 0.13], 0.5));
        parts.push(this._cyl(0.028, 0.05, [0, 0.028, -0.1], [PI / 2, 0, 0], [0.2, 0.2, 0.21], 0.7));
        parts.push(this._cyl(0.024, 0.004, [0, 0.028, -0.126], [PI / 2, 0, 0], [0.9, 0.9, 0.8], 0.2, [0.9, 0.9, 0.7], 0.3));
        break;
    }
    build_parts(parts, root);
    // StaticBody3D op laag 4 (alleen de kijkstraal)
    this.box = add_box(this.root, [0.4, 0.3, 0.4], [0, 0.15, 0], 4, this);
    this.root.updateMatrixWorld(true);
    // een koele schittering zodat je het in het donker kunt vinden; geen lampje, want dat scheen
    // door muren heen (zie Pickup.sparkle)
    this._glint = Pickup.sparkle(this.root, [0.8, 0.92, 1.0], 0.08);
    this._glint.position.y = 0.12;
    this.stop_proc = G.add(this);
  }

  _box(size: C3, pos: C3, col: C3, metal = 0.0, emit: C3 = [0, 0, 0], emit_e = 0.0): Part {
    return box_part(size, pos, this._mat(col, metal, emit, emit_e));
  }

  _cyl(r: number, h: number, pos: C3, rot: C3, col: C3, metal = 0.0, emit: C3 = [0, 0, 0], emit_e = 0.0): Part {
    return cyl_part(r, h, pos, rot, this._mat(col, metal, emit, emit_e));
  }

  _mat(col: C3, metal: number, emit: C3, emit_e: number): THREE.Material {
    return std_mat(col, metal, 0.4, emit, emit_e);
  }

  /** Godot: global_position */
  get global_position(): THREE.Vector3 {
    return gpos(this.root);
  }

  process(delta: number): void {
    this._t += delta;
    if (this._glint) Pickup.set_sparkle(this._glint, 0.7 * Math.pow(Math.max(0.0, Math.sin(this._t * 1.7)), 8.0));
  }

  get_prompt(_player: any): string {
    return `${ToolPickup.KINDS[this.kind]?.label ?? this.kind} oppakken`;
  }

  interact(player: any): void {
    if (player && typeof player.add_tool === "function") player.add_tool(this.kind);
    Sfx.play_at(this, "cloth", this.global_position, -8.0, 1.1);
    this.queue_free();
  }

  /** Godot: queue_free */
  queue_free(): void {
    if (this.freed) return;
    this.freed = true;
    remove_from_group(this, "tool_pickup");
    this.stop_proc?.();
    this._glint?.removeFromParent();
    this._glint?.material.dispose();
    this._glint = null;
    if (this.box) G.physics.removeBox(this.box);
    this.root.removeFromParent();
  }

  is_valid(): boolean {
    return !this.freed;
  }
}
