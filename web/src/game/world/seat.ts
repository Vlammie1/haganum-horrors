import * as THREE from "three";
import type { DynBox } from "../../engine/physics";
import type { ObjInstance } from "../../engine/world";
import { xfToMatrix } from "../../engine/world";
import { add_to_group, get_nodes_in_group, pos_of } from "./common";

/**
 * scripts/world/seat.gd (SeatSet). Stoelen om op te gaan zitten: per ruimte één body met een doos
 * per stoel, alleen op laag 4 (de kijkstraal van de speler, niet de botsing). Kijk naar een stoel
 * en druk E; Player.sit en Player.stand_up doen de rest. Los van hoe de stoel eruitziet: de
 * inrichting geeft alleen de plek op de vloer onder de zitting en de kijkrichting door.
 *
 * De stoelen en dozen komen uit de export (add_at en add_desks draaien in Godot tijdens het bouwen).
 * Elke doos weet welke stoel hij is (DynBox.seat, Godot: de meta "seat" van de CollisionShape3D).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export class SeatSet {
  /** Afstand van het midden van een lokaaltafeltje tot het midden van de stoel erachter. */
  static readonly DESK_CHAIR = 0.46;
  static readonly BOX = new THREE.Vector3(0.5, 0.95, 0.48);

  /** Per stoel: Transform3D in ouder-coördinaten, oorsprong op de vloer onder de zitting, -z vooruit. */
  seats: THREE.Matrix4[] = [];

  constructor(public inst: ObjInstance) {
    for (const s of (inst.vars.seats || []) as any[]) if (s?.xf) this.seats.push(xfToMatrix(s.xf));
    // de vormen staan in dezelfde volgorde als de stoelen (Godot: _add)
    let i = 0;
    for (const n of inst.nodes) {
      const b = n.userData.box as DynBox | undefined;
      if (!b || n === inst.root) continue;
      (b as any).seat = i++;
    }
    add_to_group(this, "zitplekken");
  }

  /** Godot: global_transform */
  get global_transform(): THREE.Matrix4 {
    this.inst.root.updateWorldMatrix(true, false);
    return this.inst.root.matrixWorld;
  }

  /** Plek van stoel i in de wereld (Transform3D als Matrix4: oorsprong op de vloer, -z vooruit). */
  seat_global(i: number): THREE.Matrix4 {
    return new THREE.Matrix4().multiplyMatrices(this.global_transform, this.seats[i]);
  }

  /**
   * De stoel waar de speler naar kijkt: de doos die de kijkstraal raakt, anders de dichtstbijzijnde.
   * Godot: player._ray (RayCast3D): is_colliding, get_collider en get_collider_shape. Hier geeft
   * get_collider_shape de geraakte DynBox (of het nummer van de vorm).
   */
  _aimed(player: any): number {
    const ray = player?._ray;
    if (ray && typeof ray.is_colliding === "function" && ray.is_colliding() && ray.get_collider?.() === this) {
      const shape = ray.get_collider_shape?.();
      if (typeof shape === "number" && shape >= 0 && shape < this.seats.length) return shape;
      if (shape && typeof shape.seat === "number") return shape.seat;
    }
    const p = pos_of(player);
    return p ? this.nearest(p) : -1;
  }

  nearest(p: THREE.Vector3): number {
    let best = -1;
    let best_d = Infinity;
    const o = new THREE.Vector3();
    for (let i = 0; i < this.seats.length; i++) {
      const d = o.setFromMatrixPosition(this.seat_global(i)).distanceToSquared(p);
      if (d < best_d) {
        best_d = d;
        best = i;
      }
    }
    return best;
  }

  get_prompt(player: any): string {
    return player?.seated ? "Opstaan" : "Gaan zitten";
  }

  interact(player: any): void {
    if (player?.seated) {
      player.stand_up();
      return;
    }
    const i = this._aimed(player);
    if (i >= 0) player.sit(this.seat_global(i));
  }

  /** Dichtstbijzijnde stoel in het hele gebouw (voor tests en screenshots); leeg als er geen is. */
  static nearest_seat(p: THREE.Vector3): [SeatSet, number] | [] {
    let best: [SeatSet, number] | [] = [];
    let best_d = Infinity;
    const o = new THREE.Vector3();
    for (const ss of get_nodes_in_group("zitplekken") as SeatSet[]) {
      const i = ss.nearest(p);
      if (i < 0) continue;
      const d = o.setFromMatrixPosition(ss.seat_global(i)).distanceTo(p);
      if (d < best_d) {
        best_d = d;
        best = [ss, i];
      }
    }
    return best;
  }
}
