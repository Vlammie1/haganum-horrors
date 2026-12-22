import * as THREE from "three";
import { MaterialRegistry, makeNoiseTexture, makeSurfaceMaterial, srgb, withVolume } from "../render/materials";
import { makeBakedMaterial, type LightPack } from "../render/lightmap";
import { DEPTH_LAYER } from "../render/post";
import { Dict, MeshData, MeshRec, ObjNode, WorldPack, Xf, colliderBoxes, colliderTris, decodeMesh } from "./pack";
import { Physics } from "./physics";

/**
 * De wereld uit world.pack in three.js. Alle vaste geometrie met de gebouwshader gaat in een
 * paar BatchedMeshes (multi-draw: de hele school in een handvol draw calls, per vak zichtbaar of
 * niet); wat beweegt of verdwijnt (deuren, kastdeuren, sleutels) staat in een eigen BatchedMesh
 * waarvan de matrices bijgewerkt worden als een object beweegt.
 */
export function xfToMatrix(xf: Xf, out = new THREE.Matrix4()): THREE.Matrix4 {
  // Godot: basis-kolommen x, y, z en oorsprong
  return out.set(xf[0], xf[3], xf[6], xf[9], xf[1], xf[4], xf[7], xf[10], xf[2], xf[5], xf[8], xf[11], 0, 0, 0, 1);
}

/** Een object met spellogica: knopen als Object3D's, met de scriptvariabelen. */
export interface ObjInstance {
  script: string;
  vars: Dict;
  root: THREE.Object3D;
  nodes: THREE.Object3D[];
  recs: ObjNode[];
  /** roep aan na het verplaatsen, draaien of (on)zichtbaar maken van knopen */
  touch(): void;
}

interface DynPart {
  node: THREE.Object3D;
  quant: THREE.Matrix4;
  batch: THREE.BatchedMesh;
  id: number;
  mesh?: THREE.Mesh;
}

/** Alleen voor het berekenen van de zichtbaarheid (?bake): geometrie per vak bewaren. */
const KEEP_GEOMETRY = new URLSearchParams(location.search).has("bake");
const LAYOUT_ATTRS = ["position", "normal", "aMat", "aCol"] as const;

export class World {
  scene = new THREE.Scene();
  reg: MaterialRegistry;
  surface: THREE.Material;
  surface2: THREE.Material;
  physics: Physics;
  /** vaste geometrie per soort: [schaduw, dubbelzijdig] */
  statics: THREE.BatchedMesh[] = [];
  /** per vak de instanties in de statische batches (voor zichtbaarheid) */
  chunkInstances: { batch: THREE.BatchedMesh; id: number }[][] = [];
  chunkBoxes: THREE.Box3[] = [];
  extraChunkMeshes: THREE.Mesh[][] = [];
  chunkByCell = new Map<string, number>();
  /** alleen met ?bake: per vak de geometrie en matrix van de ondoorzichtige batches */
  chunkGeometries: { geo: THREE.BufferGeometry; matrix: THREE.Matrix4 }[][] = [];
  dynOpaque!: THREE.BatchedMesh;
  dynParts = new Map<THREE.Object3D, DynPart[]>();
  objects: ObjInstance[] = [];
  textures: (THREE.Texture | null)[] = [];
  private matCache = new Map<string, THREE.Material>();
  private dirty = new Set<ObjInstance>();
  stats = { tris: 0, verts: 0, staticDraws: 0, chunks: 0, objects: 0, decodeMs: 0 };

  constructor(public pack: WorldPack, private texBase: string, public light: LightPack | null = null) {
    this.reg = new MaterialRegistry(pack.json.materials);
    const noise = makeNoiseTexture();
    const make = light ? makeBakedMaterial : makeSurfaceMaterial;
    this.surface = make(this.reg, noise, THREE.FrontSide);
    this.surface2 = make(this.reg, noise, THREE.DoubleSide);
    this.physics = new Physics(colliderBoxes(pack), colliderTris(pack));
    this.loadTextures();
    this.buildStatic();
    this.buildObjects();
  }

  // ---------------------------------------------------------------- textures van de inrichting

  private loadTextures(): void {
    const loader = new THREE.TextureLoader();
    for (const t of this.pack.json.textures) {
      if (!t.file) {
        this.textures.push(null);
        continue;
      }
      const tex = loader.load(this.texBase + t.file);
      tex.colorSpace = THREE.SRGBColorSpace;
      // de UV's komen uit Godot (v loopt omlaag), dus de afbeelding niet omdraaien
      tex.flipY = false;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.anisotropy = 4;
      this.textures.push(tex);
    }
  }

  /** Materiaal voor batches met een textuur of doorzichtigheid (StandardMaterial3D uit Godot). */
  material(id: number, kind: string, double: boolean): THREE.Material {
    if (kind === "opaque") return double ? this.surface2 : this.surface;
    const key = `${id}|${double}`;
    const hit = this.matCache.get(key);
    if (hit) return hit;
    const m = this.pack.json.materials[id] as Dict;
    const col = srgb(m.color, "#ffffff");
    const opts: THREE.MeshStandardMaterialParameters = {
      color: col,
      roughness: Number(m.rough ?? 1),
      metalness: Number(m.metal ?? 0),
      side: double || m.double ? THREE.DoubleSide : m.cull_front ? THREE.BackSide : THREE.FrontSide,
      vertexColors: !!m.vcol,
    };
    if (m.tex !== undefined && this.textures[m.tex]) {
      const t = this.textures[m.tex]!;
      if (m.nearest) {
        t.magFilter = THREE.NearestFilter;
        t.minFilter = THREE.NearestMipmapNearestFilter;
      }
      if (m.uv_scale) t.repeat.set(m.uv_scale[0], m.uv_scale[1]);
      if (m.uv_offset) t.offset.set(m.uv_offset[0], m.uv_offset[1]);
      opts.map = t;
    }
    if (m.emit) {
      opts.emissive = srgb(m.emit);
      opts.emissiveIntensity = Number(m.emit_e ?? 1);
      if (m.emit_tex !== undefined && this.textures[m.emit_tex]) opts.emissiveMap = this.textures[m.emit_tex]!;
    }
    if (kind === "trans" || m.alpha) {
      opts.transparent = true;
      opts.opacity = Array.isArray(m.color) ? Number(m.color[3] ?? 1) : 1;
      opts.depthWrite = false;
    }
    let mat: THREE.Material;
    if (m.unshaded) {
      mat = new THREE.MeshBasicMaterial({ color: col, map: opts.map, side: opts.side, transparent: opts.transparent, opacity: opts.opacity, depthWrite: opts.depthWrite, vertexColors: !!m.vcol });
    } else mat = new THREE.MeshStandardMaterial(opts);
    if (opts.transparent) (mat as THREE.Material).forceSinglePass = true;
    // één sleutel voor alle standaardmaterialen: anders compileert elk materiaal een eigen programma
    withVolume(mat, "std");
    this.matCache.set(key, mat);
    return mat;
  }

  // ---------------------------------------------------------------- geometrie

  /** BufferGeometry in gekwantiseerde coördinaten (int16); de mesh krijgt oorsprong en schaal. */
  geometry(d: MeshData, forBatch: boolean): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(d.pos, 4));
    g.setAttribute("normal", new THREE.BufferAttribute(d.nrm, 4, true));
    g.setAttribute("aMat", new THREE.BufferAttribute(d.att, 4));
    if (forBatch || d.col) {
      let col = d.col;
      if (!col) {
        col = new Uint8Array(d.rec.count * 4);
        col.fill(255);
      }
      g.setAttribute(forBatch ? "aCol" : "color", new THREE.BufferAttribute(col, 4, true));
      if (!forBatch) g.setAttribute("aCol", g.getAttribute("color"));
    } else {
      const col = new Uint8Array(d.rec.count * 4);
      col.fill(255);
      g.setAttribute("aCol", new THREE.BufferAttribute(col, 4, true));
    }
    if (forBatch && d.lm) g.setAttribute("aLm", new THREE.BufferAttribute(d.lm, 2));
    if (d.uv) g.setAttribute("uv", new THREE.BufferAttribute(d.uv, 2));
    g.setIndex(new THREE.BufferAttribute(d.idx, 1));
    // grenzen in gekwantiseerde eenheden (de matrix van de mesh schaalt ze)
    const s = 1 / d.rec.scale;
    const o = d.rec.origin;
    g.boundingBox = new THREE.Box3(
      new THREE.Vector3((d.rec.min[0] - o[0]) * s, (d.rec.min[1] - o[1]) * s, (d.rec.min[2] - o[2]) * s),
      new THREE.Vector3((d.rec.max[0] - o[0]) * s, (d.rec.max[1] - o[1]) * s, (d.rec.max[2] - o[2]) * s),
    );
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    return g;
  }

  static quantMatrix(rec: MeshRec, out = new THREE.Matrix4()): THREE.Matrix4 {
    return out.makeScale(rec.scale, rec.scale, rec.scale).setPosition(rec.origin[0], rec.origin[1], rec.origin[2]);
  }

  private buildStatic(): void {
    const t0 = performance.now();
    const chunks = this.pack.json.chunks;
    // eerst alles uitpakken en tellen, dan de batches precies zo groot maken als nodig
    // licht.pack telt de ondoorzichtige meshes door: eerst de vakken, dan de objecten
    let li = 0;
    const lit = this.light;
    const decoded: MeshData[][] = chunks.map((c) => c.batches.map((b) => decodeMesh(this.pack, b, lit && b.kind === "opaque" ? { ...lit.meshes[li++], blob: lit.blob } : undefined)));
    this.stats.decodeMs = performance.now() - t0;
    const groups = new Map<string, { verts: number; idx: number; n: number }>();
    const keyOf = (r: MeshRec) => `${r.shadow ? 1 : 0}${r.double ? 1 : 0}`;
    for (const list of decoded) {
      for (const d of list) {
        if (d.rec.kind !== "opaque") continue;
        const k = keyOf(d.rec);
        const g = groups.get(k) || { verts: 0, idx: 0, n: 0 };
        g.verts += d.rec.count;
        g.idx += d.idx.length;
        g.n++;
        groups.set(k, g);
      }
    }
    const batches = new Map<string, THREE.BatchedMesh>();
    for (const [k, g] of groups) {
      const double = k[1] === "1";
      const bm = new THREE.BatchedMesh(g.n, g.verts, g.idx, double ? this.surface2 : this.surface);
      bm.name = `vast_${k}`;
      bm.castShadow = k[0] === "1";
      bm.receiveShadow = true;
      bm.sortObjects = true;
      bm.perObjectFrustumCulled = true;
      bm.layers.enable(DEPTH_LAYER);
      bm.frustumCulled = false;
      batches.set(k, bm);
      this.statics.push(bm);
      this.scene.add(bm);
    }
    const qm = new THREE.Matrix4();
    chunks.forEach((c, ci) => {
      const inst: { batch: THREE.BatchedMesh; id: number }[] = [];
      const extra: THREE.Mesh[] = [];
      for (const d of decoded[ci]) {
        this.stats.tris += d.idx.length / 3;
        this.stats.verts += d.rec.count;
        if (d.rec.kind === "opaque") {
          if (!d.idx.length) continue;
          const bm = batches.get(keyOf(d.rec))!;
          const geo = this.geometry(d, true);
          const gid = bm.addGeometry(geo);
          const id = bm.addInstance(gid);
          bm.setMatrixAt(id, World.quantMatrix(d.rec, qm));
          inst.push({ batch: bm, id });
          if (KEEP_GEOMETRY) {
            while (this.chunkGeometries.length <= ci) this.chunkGeometries.push([]);
            this.chunkGeometries[ci].push({ geo, matrix: World.quantMatrix(d.rec) });
          }
        } else {
          const mesh = new THREE.Mesh(this.geometry(d, false), this.material(d.rec.mat, d.rec.kind, d.rec.double));
          World.quantMatrix(d.rec).decompose(mesh.position, mesh.quaternion, mesh.scale);
          mesh.matrixAutoUpdate = false;
          mesh.updateMatrix();
          mesh.castShadow = d.rec.shadow && d.rec.kind !== "trans";
          mesh.receiveShadow = true;
          if (d.rec.kind === "trans") mesh.renderOrder = 2;
          this.scene.add(mesh);
          extra.push(mesh);
        }
      }
      this.chunkInstances.push(inst);
      this.extraChunkMeshes.push(extra);
      this.chunkBoxes.push(new THREE.Box3(new THREE.Vector3(...c.min), new THREE.Vector3(...c.max)));
      this.chunkByCell.set(c.cell.join(","), ci);
    });
    this.stats.chunks = chunks.length;
    this.stats.staticDraws = batches.size;
  }

  /** Vak (nummer) waar een punt in ligt, of -1. */
  chunkAt(p: THREE.Vector3): number {
    const [cw, ch] = (this.pack.json.chunk as number[]) || [12, 4];
    return this.chunkByCell.get(`${Math.floor(p.x / cw)},${Math.floor(p.y / ch)},${Math.floor(p.z / cw)}`) ?? -1;
  }

  /** Vak zichtbaar of niet (zichtbaarheid per ruimte, zie visibility.ts). */
  setChunkVisible(ci: number, on: boolean): void {
    for (const i of this.chunkInstances[ci]) i.batch.setVisibleAt(i.id, on);
    for (const m of this.extraChunkMeshes[ci]) m.visible = on;
  }

  // ---------------------------------------------------------------- objecten met spellogica

  private buildObjects(): void {
    const json = this.pack.json;
    // eerst tellen voor de beweeglijke batch
    let verts = 0, idx = 0, n = 0;
    const meshData = new Map<number, MeshData[]>();
    for (const o of json.objects) {
      for (const nd of o.nodes) {
        if (nd.mesh === undefined) continue;
        if (!meshData.has(nd.mesh)) meshData.set(nd.mesh, json.meshes[nd.mesh].parts.map((p) => decodeMesh(this.pack, p)));
        for (const d of meshData.get(nd.mesh)!) {
          if (d.rec.kind !== "opaque") continue;
          verts += d.rec.count;
          idx += d.rec.icount;
          n++;
        }
      }
    }
    let li = this.light?.static ?? 0;
    this.dynOpaque = new THREE.BatchedMesh(Math.max(1, n), Math.max(3, verts), Math.max(3, idx), this.surface2);
    this.dynOpaque.name = "objecten";
    this.dynOpaque.castShadow = true;
    this.dynOpaque.receiveShadow = true;
    this.dynOpaque.perObjectFrustumCulled = true;
    this.dynOpaque.frustumCulled = false;
    this.dynOpaque.layers.enable(DEPTH_LAYER);
    this.scene.add(this.dynOpaque);
    const geomIds = new Map<MeshData, number>();
    const qm = new THREE.Matrix4();
    for (const o of json.objects) {
      const nodes: THREE.Object3D[] = [];
      o.nodes.forEach((nd, i) => {
        const obj = new THREE.Object3D();
        obj.name = nd.name;
        if (nd.xf) {
          xfToMatrix(nd.xf, obj.matrix);
          obj.matrix.decompose(obj.position, obj.quaternion, obj.scale);
        }
        obj.visible = nd.visible !== false;
        obj.userData.rec = nd;
        nodes.push(obj);
        if (nd.parent >= 0) nodes[nd.parent].add(obj);
        if (i === 0) this.scene.add(obj);
      });
      const inst: ObjInstance = {
        script: o.script,
        vars: o.vars,
        root: nodes[0],
        nodes,
        recs: o.nodes,
        touch: () => this.dirty.add(inst),
      };
      // meshes: ondoorzichtig in de beweeglijke batch, de rest als losse mesh
      o.nodes.forEach((nd, i) => {
        if (nd.mesh === undefined) return;
        const parts: DynPart[] = [];
        for (const d of meshData.get(nd.mesh)!) {
          if (d.rec.kind === "opaque") {
            let gid = geomIds.get(d);
            if (this.light) {
              // elk object heeft zijn eigen plek in de lichtkaart, dus ook zijn eigen geometrie
              const own = decodeMesh(this.pack, d.rec, { ...this.light.meshes[li++], blob: this.light.blob });
              gid = this.dynOpaque.addGeometry(this.geometry(own, true));
            } else if (gid === undefined) {
              gid = this.dynOpaque.addGeometry(this.geometry(d, true));
              geomIds.set(d, gid);
            }
            const id = this.dynOpaque.addInstance(gid);
            parts.push({ node: nodes[i], quant: World.quantMatrix(d.rec, new THREE.Matrix4()), batch: this.dynOpaque, id });
          } else {
            const mesh = new THREE.Mesh(this.geometry(d, false), this.material(d.rec.mat, d.rec.kind, d.rec.double));
            World.quantMatrix(d.rec, qm).decompose(mesh.position, mesh.quaternion, mesh.scale);
            mesh.castShadow = d.rec.shadow && d.rec.kind !== "trans";
            mesh.receiveShadow = true;
            if (d.rec.kind === "trans") mesh.renderOrder = 2;
            nodes[i].add(mesh);
          }
        }
        if (parts.length) this.dynParts.set(nodes[i], parts);
      });
      // botsvormen
      o.nodes.forEach((nd, i) => {
        const sh = nd.shape;
        if (!sh || !sh.box) return;
        let p = nd.parent;
        while (p >= 0 && o.nodes[p].layer === undefined) p = o.nodes[p].parent;
        const layer = p >= 0 ? o.nodes[p].layer ?? 1 : 1;
        const b = sh.box;
        // doos relatief aan de knoop zelf (xf van de vorm is al in de knoop verwerkt)
        const half = new THREE.Vector3(Math.hypot(b[3], b[4], b[5]), Math.hypot(b[6], b[7], b[8]), Math.hypot(b[9], b[10], b[11]));
        const local = new THREE.Matrix4();
        const shape = this.physics.addBox(nodes[i], local, half, layer, inst);
        shape.owner = inst;
        nodes[i].userData.box = shape;
        // de vorm staat al op zijn plek door de transformatie van de knoop
      });
      this.objects.push(inst);
      this.syncObject(inst);
    }
    this.stats.objects = this.objects.length;
  }

  private syncObject(o: ObjInstance): void {
    o.root.updateMatrixWorld(true);
    const m = new THREE.Matrix4();
    for (const node of o.nodes) {
      const parts = this.dynParts.get(node);
      if (parts) {
        let vis = true;
        for (let p: THREE.Object3D | null = node; p; p = p.parent) if (!p.visible) vis = false;
        for (const part of parts) {
          part.batch.setVisibleAt(part.id, vis);
          if (vis) part.batch.setMatrixAt(part.id, m.multiplyMatrices(node.matrixWorld, part.quant));
        }
      }
      const box = node.userData.box;
      if (box) box.update();
    }
  }

  /** Elk beeld: objecten die bewogen hebben bijwerken. */
  update(): void {
    if (this.dirty.size) {
      for (const o of this.dirty) this.syncObject(o);
      this.dirty.clear();
    }
    this.reg.flushLamps();
  }

  /** Object weghalen (opgepakte sleutel, labjas). */
  remove(o: ObjInstance): void {
    o.root.visible = false;
    this.syncObject(o);
    for (const node of o.nodes) {
      const box = node.userData.box;
      if (box) this.physics.removeBox(box);
    }
    o.root.removeFromParent();
  }

  /** Alle meshes in de matrix van een batch-geometrie (debug). */
  static layoutAttrs = LAYOUT_ATTRS;
}
