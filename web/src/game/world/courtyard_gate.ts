import * as THREE from "three";
import { clampf, lerp_angle, v3 } from "../../engine/core";
import type { ObjInstance } from "../../engine/world";
import { node_of } from "./common";

/**
 * scripts/world/courtyard_gate.gd. De smeedijzeren hekken in de poort naar de straat. Ze staan
 * open tegen de muren van de doorgang en draaien dicht als de tijd om is (zie Director:
 * gate_closes_after in data/settings.json). Dicht houden ze de speler (en iedereen) tegen.
 *   set_open(f)   0 = dicht, 1 = open
 *
 * De hekken en hun botsdozen komen uit de export; hier draaien alleen de scharnieren.
 */
export class CourtyardGate {
  hinge_a = new THREE.Vector3();
  hinge_b = new THREE.Vector3();
  /** Richting van de muur waarin de poort staat (langs de hekken als ze dicht zijn). */
  u = new THREE.Vector3(1, 0, 0);
  /** Richting door de doorgang, de poort in (hier liggen de hekken als ze open staan). */
  v = new THREE.Vector3(0, 0, 1);
  leaf = 2.25;
  height = 3.2;

  /** [pivot, yaw_open, yaw_closed] */
  _leaves: [THREE.Object3D, number, number][] = [];
  _open = 1.0;

  constructor(public inst: ObjInstance) {
    const v = inst.vars;
    this.hinge_a = v3(v.hinge_a);
    this.hinge_b = v3(v.hinge_b);
    this.u = v3(v.u, [1, 0, 0]);
    this.v = v3(v.v, [0, 0, 1]);
    this.leaf = Number(v.leaf ?? this.leaf);
    this.height = Number(v.height ?? this.height);
    for (const l of (v._leaves || []) as unknown[][]) {
      const pivot = node_of(inst, l[0]);
      if (pivot) this._leaves.push([pivot, Number(l[1]), Number(l[2])]);
    }
    this.set_open(Number(v._open ?? 1.0));
  }

  set_open(f: number): void {
    this._open = clampf(f, 0.0, 1.0);
    for (const [pivot, yaw_open, yaw_closed] of this._leaves) {
      // zacht begin en einde, zoals een zwaar hek dat op gang komt en dichtvalt
      const k = this._open * this._open * (3.0 - 2.0 * this._open);
      pivot.rotation.y = lerp_angle(yaw_closed, yaw_open, k);
    }
    this.inst.touch();
  }

  is_closed(): boolean {
    return this._open <= 0.001;
  }

  /** Midden van de doorgang, aan de straatkant (voor geluid). */
  center(): THREE.Vector3 {
    return this.hinge_a.clone().add(this.hinge_b).multiplyScalar(0.5).add(new THREE.Vector3(0, 1.5, 0));
  }
}
