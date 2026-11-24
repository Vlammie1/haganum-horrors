import * as THREE from "three";
import { Events, G, gpos } from "../../engine/core";
import type { ObjInstance } from "../../engine/world";
import { Sfx } from "../sfx";

/**
 * scripts/building/furnish_labcoat.gd (LabCoat). Witte labjas aan een haakje in het
 * scheikundelokaal. Met E trek je hem aan; daarna heeft de speler "lab_coat" en herkennen
 * docenten je minder snel (zie Teacher). De jas zelf komt uit de export.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export class LabCoat {
  private freed = false;
  constructor(public inst: ObjInstance) {}

  /** Godot: global_position */
  get global_position(): THREE.Vector3 {
    return gpos(this.inst.root);
  }

  get_prompt(player: any): string {
    if (player?.lab_coat === true) return "";
    return "Labjas aantrekken";
  }

  interact(player: any): void {
    if (player?.lab_coat === true) return;
    player.lab_coat = true;
    Sfx.play_at(this, "cloth", this.global_position, -6.0);
    Events.say("Je trekt een labjas aan.", 3.0);
    this.queue_free();
  }

  /** Godot: queue_free */
  queue_free(): void {
    if (this.freed) return;
    this.freed = true;
    G.world.remove(this.inst);
  }
}
