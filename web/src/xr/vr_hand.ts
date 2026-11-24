import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clampf, lerpf } from "../engine/core";
import { withVolume } from "../render/materials";

/**
 * scripts/vr/vr_hand.gd. Een hand in VR (model en houdingen uit Godot XR Tools, CC0/MIT, zie
 * public/vr/BRONNEN.md). Wijsvinger volgt de trekker, de andere vingers de grip. Iets vasthouden
 * (telefoon, zaklamp) sluit de hand.
 *
 * De houdingen staan in Godot in grip_open_*.res en grip_closed_*.res; die leest een browser niet,
 * dus web/tools/hand_poses.gd schrijft ze als public/vr/hand_poses.json.
 */

const DIR = "vr/";

let _poses_json: Promise<Record<string, Record<string, Record<string, number[]>>> | null> | null = null;
let _textures: { albedo: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture } | null = null;

function textures(): { albedo: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture } {
  if (_textures) return _textures;
  const tl = new THREE.TextureLoader();
  const load = (f: string, srgb: boolean) => {
    const t = tl.load(DIR + f);
    // glTF: uv zonder omklappen
    t.flipY = false;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  _textures = { albedo: load("hand_albedo.png", true), normal: load("hand_normal.png", false), orm: load("hand_orm.png", false) };
  return _textures;
}

export class VrHand extends THREE.Object3D {
  side = "L";
  /** 0 open, 1 dicht. */
  trigger = 0.0;
  grip = 0.0;
  /** Houdt iets vast: de hand blijft dicht, ook zonder knoppen. */
  holding = false;

  /** bot -> [open, dicht] */
  private _poses = new Map<THREE.Object3D, [THREE.Quaternion, THREE.Quaternion]>();
  private _trigger_s = 0.0;
  private _grip_s = 0.0;

  setup(p_side: string): void {
    this.side = p_side;
    void this._ready();
  }

  /** Godot: _ready (laden gaat hier asynchroon; tot dan is er geen hand) */
  private async _ready(): Promise<void> {
    const side = this.side;
    let gltf;
    try {
      gltf = await new GLTFLoader().loadAsync(`${DIR}Hand_Nails_${side}.gltf`);
    } catch (e) {
      console.warn("VR: hand niet geladen", e);
      return;
    }
    const model = gltf.scene;
    // zelfde plek t.o.v. de grip-houding van de controller als in XR Tools
    model.position.set(side === "L" ? -0.03 : 0.03, -0.05, 0.15);
    this.add(model);
    const tx = textures();
    const mat = withVolume(
      new THREE.MeshStandardMaterial({
        map: tx.albedo,
        normalMap: tx.normal,
        normalScale: new THREE.Vector2(0.25, 0.25),
        roughness: 0.75,
        // three leest ruwheid uit het groene kanaal en occlusie uit het rode, net als hand_orm.png
        roughnessMap: tx.orm,
        aoMap: tx.orm,
        metalness: 0,
      }),
      "vr-hand",
    );
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = mat;
      // geen schaduw: de zaklamp zit in je hand en zou anders je eigen vingers op de muur zetten
      m.castShadow = false;
      m.receiveShadow = false;
      m.frustumCulled = false;
    });
    if (!_poses_json) _poses_json = fetch(DIR + "hand_poses.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const all = await _poses_json;
    const sd = all?.[side];
    if (!sd) return;
    for (const bone of Object.keys(sd.open ?? {})) {
      const c = sd.closed?.[bone];
      const o = sd.open[bone];
      const node = model.getObjectByName(bone);
      if (!c || !node) continue;
      this._poses.set(node, [new THREE.Quaternion(o[0], o[1], o[2], o[3]), new THREE.Quaternion(c[0], c[1], c[2], c[3])]);
    }
    this._apply(0.0, 0.0);
  }

  _process(delta: number): void {
    if (this._poses.size === 0) return;
    const tg = this.holding ? 1.0 : this.trigger;
    const gr = this.holding ? 1.0 : this.grip;
    const k = clampf(delta * 18.0, 0.0, 1.0);
    this._trigger_s = lerpf(this._trigger_s, tg, k);
    this._grip_s = lerpf(this._grip_s, gr, k);
    this._apply(this._trigger_s, this._grip_s);
  }

  private _apply(tg: number, gr: number): void {
    for (const [bone, p] of this._poses) {
      const amount = bone.name.startsWith("Index") ? tg : gr;
      bone.quaternion.slerpQuaternions(p[0], p[1], amount);
    }
  }
}
