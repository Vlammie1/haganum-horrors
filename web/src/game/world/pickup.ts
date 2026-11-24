import * as THREE from "three";
import { G, Processor, gpos } from "../../engine/core";
import type { DynBox } from "../../engine/physics";
import type { ObjInstance } from "../../engine/world";
import { Sfx } from "../sfx";
import { add_box, box_part, build_parts, node_of, spawn_root, std_mat } from "./common";

/**
 * scripts/world/pickup.gd. Sleutel op de grond. In kleur (zonder bril) glanst hij goud; met de
 * bril is hij grijs en valt hij weg tussen het stof. Daarom loont het soms om de bril af te zetten.
 * Hij geeft zelf geen licht (een lampje scheen door muren heen en leek dan op een sleutel aan de
 * andere kant): alleen een kleine schittering die je ziet als je hem echt ziet.
 *
 * Sleutels uit de export (vaste sleutels van het gebouw) hebben hun mesh al; sleutels die de
 * regie verspreidt (spread_keys) of de loper maakt Pickup.spawn met dezelfde mesh als _ready.
 * De schittering uit de export (een plat vlak) gaat onzichtbaar; hier komt een sprite die altijd
 * naar je toe kijkt (Godot: BILLBOARD_ENABLED).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export class Pickup implements Processor {
  key_id = "sleutel";
  label = "Sleutel";
  _glint: THREE.Sprite | null = null;
  _t = Math.random() * 10.0;
  root: THREE.Object3D;
  private boxes: DynBox[] = [];
  private stop_proc: (() => void) | null = null;
  private freed = false;

  constructor(public inst: ObjInstance | null, root?: THREE.Object3D) {
    this.root = inst ? inst.root : root!;
    if (inst) {
      this.key_id = String(inst.vars.key_id ?? this.key_id);
      this.label = String(inst.vars.label ?? this.label);
      if (typeof inst.vars._t === "number") this._t = inst.vars._t;
      // de schittering uit de export is een plat vlak (of in een oudere export een lampje): weg
      // ermee, en een sprite op dezelfde plek
      const gl = node_of(inst, inst.vars._glint);
      if (gl) {
        gl.visible = false;
        inst.touch();
      }
      this._glint = Pickup.sparkle(this.root, [1.0, 0.93, 0.75], 0.09);
      this._glint.position.y = gl ? gl.position.y : 0.03;
    }
    this.stop_proc = G.add(this);
  }

  /** Godot: Pickup.new() + key_id, label + main.add_child + global_position (Director.spread_keys, main.gd). */
  static spawn(key_id: string, label: string, pos: THREE.Vector3): Pickup {
    const root = spawn_root(pos, "Sleutel");
    const p = new Pickup(null, root);
    p.key_id = key_id;
    p.label = label;
    p._ready();
    return p;
  }

  /** Godot: _ready (alleen voor sleutels die tijdens het spel ontstaan). */
  private _ready(): void {
    const mat = std_mat([0.78, 0.6, 0.25], 1.0, 0.3);
    const holder = new THREE.Object3D();
    holder.rotation.y = Math.random() * Math.PI * 2;
    this.root.add(holder);
    const parts: [number, number, number][][] = [
      [[0.0, 0.006, 0.0], [0.11, 0.012, 0.016]],
      [[-0.07, 0.006, 0.0], [0.045, 0.012, 0.045]],
      [[0.045, 0.006, 0.012], [0.012, 0.012, 0.022]],
      [[0.025, 0.006, 0.012], [0.012, 0.012, 0.018]],
    ];
    build_parts(parts.map(([p, s]) => box_part(s, p, mat)), holder);
    this.boxes.push(add_box(this.root, [0.4, 0.3, 0.4], [0, 0.15, 0], 4, this));
    this.root.updateMatrixWorld(true);
    this._glint = Pickup.sparkle(this.root, [1.0, 0.93, 0.75], 0.09);
    this._glint.position.y = 0.03;
  }

  /** Godot: global_position */
  get global_position(): THREE.Vector3 {
    return gpos(this.root);
  }

  process(delta: number): void {
    this._t += delta;
    if (this._glint) Pickup.set_sparkle(this._glint, Math.pow(Math.max(0.0, Math.sin(this._t * 2.3)), 8.0));
  }

  static _sparkle_tex: THREE.DataTexture | null = null;

  /**
   * Kleine schittering als plaatje dat altijd naar je toe kijkt. Muren en meubels staan ervoor,
   * dus door een muur heen zie je hem niet (anders dan een lampje): de sprite toetst de diepte
   * wel, maar schrijft hem niet, en telt op bij wat erachter staat (Godot: BLEND_MODE_ADD).
   */
  static sparkle(parent: THREE.Object3D, color: [number, number, number], size: number): THREE.Sprite {
    if (!Pickup._sparkle_tex) {
      const data = new Uint8Array(32 * 32 * 4);
      for (let y = 0; y < 32; y++) {
        for (let x = 0; x < 32; x++) {
          const u = (x - 15.5) / 15.5;
          const v = (y - 15.5) / 15.5;
          // kern met vier stralen
          const core = Math.max(0.0, 1.0 - Math.sqrt(u * u + v * v) * 2.2);
          const rays = Math.max(0.0, 1.0 - Math.abs(u) * 12.0) * Math.max(0.0, 1.0 - Math.abs(v)) + Math.max(0.0, 1.0 - Math.abs(v) * 12.0) * Math.max(0.0, 1.0 - Math.abs(u));
          const a = Math.min(1.0, Math.max(0.0, core * core + rays * 0.8));
          const o = (y * 32 + x) * 4;
          data[o] = data[o + 1] = data[o + 2] = 255;
          data[o + 3] = Math.round(a * 255);
        }
      }
      const tex = new THREE.DataTexture(data, 32, 32, THREE.RGBAFormat);
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      Pickup._sparkle_tex = tex;
    }
    const m = new THREE.SpriteMaterial({
      map: Pickup._sparkle_tex,
      color: new THREE.Color().setRGB(color[0], color[1], color[2], THREE.SRGBColorSpace),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      fog: false,
    });
    const sp = new THREE.Sprite(m);
    sp.scale.set(size, size, 1);
    sp.castShadow = false;
    sp.renderOrder = 3;
    sp.visible = false;
    parent.add(sp);
    return sp;
  }

  /** Sterkte van de schittering (0..1). */
  static set_sparkle(sp: THREE.Sprite, amount: number): void {
    sp.material.opacity = amount;
    sp.visible = amount > 0.01;
  }

  get_prompt(_player: any): string {
    return `${this.label} oppakken`;
  }

  interact(player: any): void {
    if (player && typeof player.add_key === "function") player.add_key(this.key_id, this.label);
    Sfx.play_at(this, "key", this.global_position, -6.0);
    this.queue_free();
  }

  /** Godot: queue_free */
  queue_free(): void {
    if (this.freed) return;
    this.freed = true;
    this.stop_proc?.();
    this._glint?.removeFromParent();
    this._glint?.material.dispose();
    this._glint = null;
    if (this.inst) G.world.remove(this.inst);
    else {
      for (const b of this.boxes) G.physics.removeBox(b);
      this.root.removeFromParent();
    }
  }

  /** Godot: is_instance_valid */
  is_valid(): boolean {
    return !this.freed;
  }
}
