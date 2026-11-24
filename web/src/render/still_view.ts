import * as THREE from "three";
import { G } from "../engine/core";
import { Look } from "../game/look";
import type { LampSystem } from "./lights";
import type { PostChain } from "./post";

/**
 * Beeldvergelijking met Godot (?beeld): alleen het gebouw, de lampen en de beeldstijl, zonder
 * spel (geen speler, docenten of verhaal), met dezelfde opties als de screenshots van Godot:
 *   ?beeld&pos=x,y,z (voeten, oog op 1,62 m)&look=yaw,pitch&style=realistisch|eng&time=dag|nacht
 *   &bril&worklight&fov=75
 */
export class StillView {
  private eye = new THREE.Vector3();
  constructor(private p: { camera: THREE.PerspectiveCamera; post: PostChain; lamps: LampSystem }) {}

  async ready(): Promise<void> {
    const a = G.args;
    const c = this.p.camera;
    const look = new Look();
    look.setup(G.settings);
    look.style = a.get("style") ?? "realistisch";
    look.time = a.get("time") ?? "nacht";
    look.bril = look.bril_owned = a.has("bril");
    look.worklight = a.has("worklight");
    look.apply();
    const pos = (a.get("pos") ?? "13,0,14").split(",").map(Number);
    const lk = (a.get("look") ?? "0,0").split(",").map(Number);
    c.fov = Number(a.get("fov") ?? G.settings.fov ?? 75);
    c.updateProjectionMatrix();
    // Player.look_at_yaw_pitch: draaien om y (graden), dan kantelen
    c.position.set(pos[0], pos[1] + 1.62, pos[2]);
    c.rotation.set(THREE.MathUtils.degToRad(lk[1] ?? 0), THREE.MathUtils.degToRad(lk[0] ?? 0), 0, "YXZ");
    c.updateMatrixWorld();
  }

  loaded(): void {
    const el = document.getElementById("load");
    if (el) el.style.display = "none";
  }

  current_camera(): THREE.Camera {
    return this.p.camera;
  }

  frame(dt: number): void {
    const c = this.p.camera;
    c.updateMatrixWorld();
    this.eye.setFromMatrixPosition(c.matrixWorld);
    this.p.lamps.update(dt, this.eye);
    this.p.post.render(G.scene, c, G.realTime);
  }
}
