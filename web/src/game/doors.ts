import * as THREE from "three";
import { DoorDef } from "../build/builder";
import { Batch } from "../build/batch";
import { num, str } from "../data";

/** Deuren: bladen die om hun scharnier draaien. Botsing gaat apart (2D-doos per blad). */
export interface Leaf {
  hinge: THREE.Object3D;
  mesh: THREE.Mesh;
  width: number;
  sign: number;
}

export class Door {
  group = new THREE.Group();
  leaves: Leaf[] = [];
  open = false;
  angle = 0;
  target = 0;
  locked: boolean;
  kickable: boolean;
  kicksLeft: number;
  broken = false;
  label: string;
  lockedMessage: string;
  swing: number;
  height: number;
  elev: number;
  exit: boolean;

  constructor(public def: DoorDef, surface: THREE.Material, glassMat: THREE.Material) {
    const d = def.def;
    this.label = str(d.label, "Deur");
    this.locked = !!d.locked;
    this.kickable = !!d.kickable;
    this.kicksLeft = num(d.kicks, 3);
    this.lockedMessage = str(d.locked_message, "Op slot.");
    this.exit = !!d.exit;
    this.height = def.height;
    this.elev = def.elev;
    this.swing = num(d.swing, 1) >= 0 ? 1 : -1;
    this.group.position.copy(def.pos);
    if (def.axis === "z") this.group.rotation.y = Math.PI * 0.5;
    const low = def.axis !== "z" ? -1 : 1;
    const hingeSign = str(d.hinge, "start") !== "end" ? low : -low;
    const double = !!d.double && !this.kickable;
    const add = (hs: number, leafW: number) => {
      const hinge = new THREE.Object3D();
      hinge.position.set((hs * def.width) / 2, 0, 0);
      this.group.add(hinge);
      const size = new THREE.Vector3(leafW - (double ? 0.03 : 0.04), def.height - 0.02, 0.05);
      const b = new Batch();
      const c = new THREE.Vector3((-hs * leafW) / 2, def.height / 2, 0);
      b.box(def.matId, def.elev, c, size);
      // klink aan de kant zonder scharnier
      b.box(def.matId, def.elev, new THREE.Vector3(c.x - hs * (size.x / 2 - 0.08), 1.0, 0), new THREE.Vector3(0.12, 0.03, 0.12));
      const mesh = new THREE.Mesh(b.geometry(), surface);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.door = this;
      hinge.add(mesh);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(size.x * 0.5, size.y * 0.22, 0.06), glassMat);
      glass.position.set(c.x, c.y + size.y * 0.27, 0);
      hinge.add(glass);
      this.leaves.push({ hinge, mesh, width: leafW, sign: hs });
    };
    if (double) {
      add(-1, def.width / 2);
      add(1, def.width / 2);
    } else add(hingeSign, def.width);
  }

  toggle(): void {
    this.open = !this.open;
    this.target = this.open ? 1 : 0;
  }

  update(dt: number): void {
    if (Math.abs(this.angle - this.target) < 1e-3) return;
    const speed = this.broken ? 6 : 2.2;
    this.angle += Math.sign(this.target - this.angle) * Math.min(Math.abs(this.target - this.angle), dt * speed);
    const eased = this.angle * this.angle * (3 - 2 * this.angle);
    for (const l of this.leaves) l.hinge.rotation.y = l.sign * this.swing * -eased * (this.broken ? 1.75 : 1.6);
  }

  /** Bladen als dozen in 2D (x, z, halve breedte, halve dikte, hoek) voor de speler-botsing. */
  boxes(out: { cx: number; cz: number; hx: number; hz: number; yaw: number; y0: number; y1: number }[]): void {
    for (const l of this.leaves) {
      const w = new THREE.Vector3();
      l.mesh.getWorldPosition(w);
      // midden van het blad in wereldcoördinaten: geometrie staat al uit het midden van de mesh
      const center = new THREE.Vector3((-l.sign * l.width) / 2, 0, 0).applyMatrix4(l.hinge.matrixWorld);
      const yaw = this.group.rotation.y + l.hinge.rotation.y;
      out.push({ cx: center.x, cz: center.z, hx: l.width / 2, hz: 0.04, yaw, y0: this.elev, y1: this.elev + this.height });
    }
  }
}
