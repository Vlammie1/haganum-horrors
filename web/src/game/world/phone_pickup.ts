import * as THREE from "three";
import { G, Processor, clampf, gpos } from "../../engine/core";
import type { DynBox } from "../../engine/physics";
import { Sfx } from "../sfx";
import { ExtraLight, add_box, add_extra_light, add_to_group, box_part, build_parts, remove_extra_light, remove_from_group, spawn_root, std_mat } from "./common";

/**
 * scripts/game/phone_pickup.gd. Je in beslag genomen telefoon, neergelegd door een docent. Het
 * scherm licht af en toe op (een melding), zodat je hem in het donker kunt terugvinden. E pakt
 * hem terug. Ontstaat tijdens het spel (Director): PhonePickup.spawn(place_label, plek).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export class PhonePickup implements Processor {
  place_label = "";
  _screen!: THREE.Mesh;
  _screen_mat!: THREE.MeshStandardMaterial;
  _glow: ExtraLight | null = null;
  _t = Math.random() * 3.0;
  root: THREE.Object3D;
  private box: DynBox | null = null;
  private stop_proc: (() => void) | null = null;
  private freed = false;

  constructor(pos: THREE.Vector3) {
    this.root = spawn_root(pos, "Telefoon");
  }

  /** Godot: PhonePickup.new() + place_label + main.add_child + global_position. */
  static spawn(place_label: string, pos: THREE.Vector3): PhonePickup {
    const ph = new PhonePickup(pos);
    ph.place_label = place_label;
    ph._ready();
    return ph;
  }

  _ready(): void {
    add_to_group(this, "phone_pickup");
    const body_mat = std_mat([0.05, 0.05, 0.06], 0.4, 0.25);
    build_parts([box_part([0.075, 0.009, 0.155], [0, 0.0045, 0], body_mat)], this.root);
    // eigen materiaal: de gloed van het scherm verandert
    this._screen_mat = std_mat([0.02, 0.02, 0.03], 0, 1, [0.55, 0.7, 1.0], 0.0, false);
    this._screen = build_parts([box_part([0.068, 0.002, 0.145], [0, 0.0095, 0], this._screen_mat)], this.root)[0];
    this.box = add_box(this.root, [0.35, 0.25, 0.4], [0, 0.12, 0], 4, this);
    this.root.rotation.y = Math.random() * Math.PI * 2;
    this.root.updateMatrixWorld(true);
    this.box.update();
    this._glow = add_extra_light(new THREE.Vector3(0, 0.12, 0).add(this.root.position), [0.6, 0.72, 1.0], 1.4, 0.0);
    this.stop_proc = G.add(this);
  }

  /** Godot: global_position */
  get global_position(): THREE.Vector3 {
    return gpos(this.root);
  }

  process(delta: number): void {
    // elke paar seconden een melding: het scherm gaat even aan
    this._t += delta;
    const cycle = this._t % 4.5;
    let on = cycle < 1.4 ? 1.0 : 0.0;
    if (cycle < 1.4) on = clampf(Math.min(cycle / 0.08, (1.4 - cycle) / 0.5), 0.0, 1.0);
    this._screen_mat.emissiveIntensity = 0.15 + on * 2.2;
    if (this._glow) this._glow.energy = 0.04 + on * 0.55;
  }

  get_prompt(_player: any): string {
    return "Je telefoon terugpakken";
  }

  interact(player: any): void {
    if (player && typeof player.regain_phone === "function") player.regain_phone();
    Sfx.play_at(this, "cloth", this.global_position, -8.0, 1.2);
    this.queue_free();
  }

  /** Godot: queue_free */
  queue_free(): void {
    if (this.freed) return;
    this.freed = true;
    remove_from_group(this, "phone_pickup");
    this.stop_proc?.();
    remove_extra_light(this._glow);
    this._glow = null;
    if (this.box) G.physics.removeBox(this.box);
    this.root.removeFromParent();
    this._screen_mat.dispose();
  }

  is_valid(): boolean {
    return !this.freed;
  }
}
