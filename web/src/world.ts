import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { BuildingBuilder } from "./build/builder";
import { Furnisher } from "./build/furnish";
import { StairBuilder } from "./build/stairs";
import { building } from "./data";
import { Door } from "./game/doors";
import { LampSystem } from "./render/lights";
import { MaterialRegistry, makeNoiseTexture, makeSurfaceMaterial, withVolume } from "./render/materials";
import { DEPTH_LAYER } from "./render/post";
import { Quality } from "./render/quality";
import { volumeUniforms } from "./render/volumetric";

/** Alles wat er in de 3D-wereld staat, opgebouwd uit building.json. */
export class World {
  scene = new THREE.Scene();
  reg = new MaterialRegistry();
  builder: BuildingBuilder;
  surface!: THREE.MeshStandardMaterial;
  glassMat!: THREE.MeshStandardMaterial;
  collider!: THREE.Mesh;
  bvh!: MeshBVH;
  doors: Door[] = [];
  doorMeshes: THREE.Mesh[] = [];
  lamps!: LampSystem;
  moon!: THREE.DirectionalLight;
  ambient!: THREE.AmbientLight;
  stats = { boxes: 0, meshes: 0, triangles: 0, lamps: 0, doors: 0, colliderTris: 0 };

  constructor(private quality: Quality) {
    this.builder = new BuildingBuilder(building, this.reg);
  }

  build(): void {
    const b = this.builder;
    b.build();
    new StairBuilder(b).buildAll();
    new Furnisher(b).furnishAll();
    this.surface = makeSurfaceMaterial(this.reg, makeNoiseTexture());
    this.glassMat = withVolume(
      new THREE.MeshStandardMaterial({ color: 0x8c9eae, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.3, side: THREE.DoubleSide, depthWrite: false, emissive: new THREE.Color("#1c2433"), emissiveIntensity: 0.25 }),
      "glas",
    );
    // dubbelzijdig glas zonder dit in twee rondes tekenen laat three.js het programma van het
    // materiaal elk beeld opnieuw opzoeken (voor alle ruiten: een derde van de rekentijd van de CPU)
    this.glassMat.forceSinglePass = true;

    const root = new THREE.Group();
    root.name = "gebouw";
    this.scene.add(root);
    for (const [key, batch] of b.batches) {
      if (batch.empty) continue;
      const mesh = new THREE.Mesh(batch.geometry(), this.surface);
      mesh.name = key;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.layers.enable(DEPTH_LAYER);
      root.add(mesh);
      this.stats.triangles += batch.idx.length / 3;
    }
    for (const [key, batch] of b.glass) {
      const mesh = new THREE.Mesh(batch.geometry(), this.glassMat);
      mesh.name = key;
      mesh.castShadow = false;
      mesh.renderOrder = 2;
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
    }
    this.stats.meshes = root.children.length;
    this.stats.boxes = b.boxCount;

    // buiten: een donkere grond rond het gebouw (de gevels en de straat zijn nog niet overgezet)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), withVolume(new THREE.MeshStandardMaterial({ color: 0x1b1d1c, roughness: 0.95 }), "grond"));
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    ground.layers.enable(DEPTH_LAYER);
    this.scene.add(ground);

    // deuren
    for (const d of b.doors) {
      const door = new Door(d, this.surface, this.glassMat);
      this.doors.push(door);
      this.scene.add(door.group);
      for (const l of door.leaves) this.doorMeshes.push(l.mesh);
    }
    this.stats.doors = this.doors.length;

    // lampen
    this.lamps = new LampSystem(b, this.quality.pool, this.quality.lampShadows, this.quality.lampShadowSize);
    this.scene.add(this.lamps.group);
    this.stats.lamps = this.lamps.lamps.length;

    // maan: valt alleen door ramen naar binnen (met schaduw); zonder schaduw zou hij door het dak schijnen
    this.moon = new THREE.DirectionalLight(0x8ca6f2, 0.55);
    this.moon.position.set(-30, 50, -25);
    this.moon.visible = this.quality.moonShadow > 0;
    if (this.moon.visible) {
      this.moon.castShadow = true;
      this.moon.shadow.mapSize.set(this.quality.moonShadow, this.quality.moonShadow);
      const sc = this.moon.shadow.camera as THREE.OrthographicCamera;
      sc.left = sc.bottom = -24;
      sc.right = sc.top = 24;
      sc.near = 1;
      sc.far = 140;
      this.moon.shadow.bias = -0.0008;
      this.moon.shadow.normalBias = 0.04;
      this.moon.shadow.autoUpdate = false;
    }
    this.scene.add(this.moon, this.moon.target);
    volumeUniforms.uMoonDir.value.copy(this.moon.position).normalize().negate();

    this.ambient = new THREE.AmbientLight(0x737a99, 0.05);
    this.scene.add(this.ambient);

    // botsing: alle botsdozen als één driehoeksnet met een BVH (snelle botsing voor de speler)
    const cg = b.colliders.geometry();
    this.bvh = new MeshBVH(cg, { maxLeafTris: 8 });
    this.collider = new THREE.Mesh(cg);
    this.collider.visible = false;
    this.stats.colliderTris = cg.attributes.position.count / 3;
    this.scene.matrixWorldAutoUpdate = true;
  }

  private moonCenter = new THREE.Vector3(1e9, 0, 0);

  /** De maanschaduw volgt de speler in stappen, en wordt alleen dan opnieuw getekend. */
  updateMoon(eye: THREE.Vector3): void {
    if (!this.moon.visible) return;
    if (this.moonCenter.distanceToSquared(eye) < 4 * 4) return;
    // naar een raster van schaduwtexels afronden, anders kruipen de randen
    const step = 48 / this.quality.moonShadow;
    this.moonCenter.set(Math.round(eye.x / step) * step, Math.round(eye.y / 4) * 4, Math.round(eye.z / step) * step);
    const dir = new THREE.Vector3(-30, 50, -25).normalize();
    this.moon.target.position.copy(this.moonCenter);
    this.moon.position.copy(this.moonCenter).addScaledVector(dir, 70);
    this.moon.target.updateMatrixWorld();
    this.moon.updateMatrixWorld();
    this.moon.shadow.needsUpdate = true;
  }
}
