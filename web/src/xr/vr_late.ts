import type { Processor } from "../engine/core";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * scripts/vr/vr_late.gd. Draait na de speler (Godot: process_priority 10; hier: na de speler in
 * G.add gezet): zet in VR de zaklamp in je hand, de HUD, de overlay en de handen, nadat
 * Player._process zijn eigen camera-dingen heeft gedaan.
 */
export class VrLate implements Processor {
  rig: any = null;
  always = true;

  process(delta: number): void {
    if (this.rig != null) this.rig.late_process(delta);
  }

  physics_process(delta: number): void {
    if (this.rig != null) this.rig.late_physics(delta);
  }
}
