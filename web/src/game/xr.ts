import * as THREE from "three";
import { Player } from "./player";

/**
 * VR via WebXR: werkt in de browser van de Meta Quest zelf (geen pc, geen Link) en met pc-VR
 * in Chrome/Edge. Linker stick lopen, rechter stick draaien in stappen, rechter trigger is
 * "E" (wijzen naar een deur), linker trigger is de zaklamp (in je linkerhand).
 */
export class XRRig {
  dolly = new THREE.Group();
  left: THREE.Group;
  right: THREE.Group;
  leftGrip: THREE.Group;
  rightGrip: THREE.Group;
  pointer: THREE.Line;
  private turnReady = true;
  private prevButtons = new Map<string, boolean>();
  onInteract: () => void = () => {};
  onFlashlight: () => void = () => {};
  onBril: () => void = () => {};

  constructor(private renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, scene: THREE.Scene) {
    this.dolly.name = "vr-rig";
    scene.add(this.dolly);
    this.dolly.add(camera);
    this.left = renderer.xr.getController(0);
    this.right = renderer.xr.getController(1);
    this.leftGrip = renderer.xr.getControllerGrip(0);
    this.rightGrip = renderer.xr.getControllerGrip(1);
    this.dolly.add(this.left, this.right, this.leftGrip, this.rightGrip);
    // eenvoudige handen: geen modellen van internet, alles is er meteen
    const handMat = new THREE.MeshStandardMaterial({ color: 0xc9a98a, roughness: 0.7 });
    const phone = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.012, 0.14), new THREE.MeshStandardMaterial({ color: 0x111316, roughness: 0.3 }));
    phone.position.set(0, -0.02, -0.06);
    this.leftGrip.add(phone);
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), handMat);
    this.rightGrip.add(fist);
    this.pointer = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }),
    );
    this.pointer.scale.z = 2.2;
    this.right.add(this.pointer);
    renderer.xr.setReferenceSpaceType("local-floor");
  }

  get presenting(): boolean {
    return this.renderer.xr.isPresenting;
  }

  /** Sticks en knoppen lezen; geeft de speler een looprichting. */
  update(player: Player, camera: THREE.Camera): void {
    const session = this.renderer.xr.getSession();
    if (!session) return;
    // looprichting: waar het hoofd naartoe kijkt
    const q = new THREE.Quaternion();
    camera.getWorldQuaternion(q);
    const e = new THREE.Euler().setFromQuaternion(q, "YXZ");
    player.moveYaw = e.y;
    player.move.set(0, 0);
    for (const src of session.inputSources) {
      const gp = src.gamepad;
      if (!gp) continue;
      const ax = gp.axes.length >= 4 ? [gp.axes[2], gp.axes[3]] : [gp.axes[0] ?? 0, gp.axes[1] ?? 0];
      const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
      const press = (i: number) => !!gp.buttons[i]?.pressed;
      const edge = (key: string, now: boolean) => {
        const was = this.prevButtons.get(key) || false;
        this.prevButtons.set(key, now);
        return now && !was;
      };
      if (src.handedness === "left") {
        player.move.set(dz(ax[0]), -dz(ax[1]));
        player.running = press(3); // stick indrukken
        if (edge("lt", press(0))) this.onFlashlight();
        if (edge("lx", press(4))) player.crouching = !player.crouching; // X
        if (edge("ly", press(5))) this.onBril(); // Y
      } else if (src.handedness === "right") {
        const tx = dz(ax[0]);
        if (Math.abs(tx) > 0.6 && this.turnReady) {
          this.turnReady = false;
          // draaien om het hoofd, niet om het midden van de speelruimte
          const head = new THREE.Vector3();
          camera.getWorldPosition(head);
          const angle = (-Math.sign(tx) * Math.PI) / 6;
          const before = head.clone().sub(this.dolly.position);
          this.dolly.rotation.y += angle;
          const after = before.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
          this.dolly.position.add(before.sub(after));
          player.pos.x = this.dolly.position.x;
          player.pos.z = this.dolly.position.z;
        } else if (Math.abs(tx) < 0.3) this.turnReady = true;
        if (edge("rt", press(0))) this.onInteract();
        if (edge("ra", press(4))) player.jumpWanted = true; // A
      }
    }
  }
}
