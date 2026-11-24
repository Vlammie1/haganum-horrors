import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { G } from "../../engine/core";
import { withVolume } from "../../render/materials";

/**
 * Hulpjes voor de lichamen van docenten en het monster: de vormen van Godot (SphereMesh met een
 * eigen hoogte, TorusMesh in het xz-vlak, PrismMesh, de gladde buis van Humanoid.tube) en
 * materialen zoals StandardMaterial3D. Knopen draaien zoals in Godot (Euler-volgorde YXZ).
 */

/** Godot: Node3D.new() (draaiing in de volgorde van Godot). */
export function node(o: THREE.Object3D = new THREE.Object3D()): THREE.Object3D {
  o.rotation.order = "YXZ";
  return o;
}

/** Godot: Color("#rrggbb") of Color(r, g, b) (sRGB) naar een three-kleur. */
export function gcolor(c: string | number[] | THREE.Color): THREE.Color {
  if (c instanceof THREE.Color) return c.clone();
  if (typeof c === "string") return new THREE.Color().setStyle(c, THREE.SRGBColorSpace);
  return new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
}

/** sRGB-waarden van een kleur (zoals Godot ze in Color bewaart). */
export function srgbOf(c: THREE.Color): [number, number, number] {
  const t = c.clone().convertLinearToSRGB();
  return [t.r, t.g, t.b];
}

/** Godot: Color.darkened(amount) */
export function darkened(c: THREE.Color, amount: number): THREE.Color {
  const [r, g, b] = srgbOf(c);
  return gcolor([r * (1 - amount), g * (1 - amount), b * (1 - amount)]);
}

/** Godot: Color.lightened(amount) */
export function lightened(c: THREE.Color, amount: number): THREE.Color {
  const [r, g, b] = srgbOf(c);
  return gcolor([r + (1 - r) * amount, g + (1 - g) * amount, b + (1 - b) * amount]);
}

/** Godot: Color.get_luminance() (op de opgeslagen sRGB-waarden, zoals Godot dat doet) */
export function luminance(c: THREE.Color): number {
  const [r, g, b] = srgbOf(c);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface MatOpts {
  rough?: number;
  metal?: number;
  clearcoat?: number;
  clearcoatRough?: number;
  opacity?: number;
  specular?: number;
}

/** Godot: StandardMaterial3D (met de mist en lampen van de rest van de wereld). */
export function mat(c: THREE.Color, o: MatOpts = {}): THREE.MeshStandardMaterial {
  const physical = o.clearcoat !== undefined || o.specular !== undefined;
  const p: THREE.MeshPhysicalMaterialParameters = { color: c, roughness: o.rough ?? 1, metalness: o.metal ?? 0 };
  if (o.opacity !== undefined && o.opacity < 1) {
    p.transparent = true;
    p.opacity = o.opacity;
    p.depthWrite = false;
  }
  let m: THREE.MeshStandardMaterial;
  if (physical) {
    const pm = new THREE.MeshPhysicalMaterial(p);
    if (o.clearcoat !== undefined) {
      pm.clearcoat = o.clearcoat;
      pm.clearcoatRoughness = o.clearcoatRough ?? 0;
    }
    // Godot metallic_specular 0,5 is gewoon; three specularIntensity 1 ook
    if (o.specular !== undefined) pm.specularIntensity = o.specular / 0.5;
    m = pm;
  } else m = new THREE.MeshStandardMaterial(p);
  return withVolume(m, physical ? "phys" : "std");
}

/** Godot: SphereMesh (straal, hoogte): een bol die in y op hoogte/2 uitkomt. */
export function sphereGeo(radius: number, height = radius * 2, seg = 16, rings = 10): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(radius, seg, rings);
  g.scale(1, height / (2 * radius), 1);
  return g;
}

/** Godot: CylinderMesh (top_radius, bottom_radius, height) langs y. */
export function cylGeo(top: number, bottom: number, height: number, seg = 12): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(top, bottom, height, seg, 1);
}

/** Godot: TorusMesh (inner_radius, outer_radius): ring om de y-as, in het xz-vlak. */
export function torusGeo(inner: number, outer: number, rings = 16, ringSeg = 6): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry((inner + outer) / 2, (outer - inner) / 2, ringSeg, rings);
  g.rotateX(Math.PI / 2);
  return g;
}

/** Godot: BoxMesh */
export function boxGeo(x: number, y: number, z: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(x, y, z);
}

/** Godot: PrismMesh (driehoek in het xy-vlak met de punt boven het midden, dikte langs z). */
export function prismGeo(x: number, y: number, z: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-x / 2, -y / 2);
  s.lineTo(x / 2, -y / 2);
  s.lineTo(0, y / 2);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: z, bevelEnabled: false });
  g.translate(0, 0, -z / 2);
  return g;
}

/**
 * Gladde buis langs y door ringen [y, straal x, straal z, verschuiving z], met doppen
 * (Humanoid.tube en MonsterBody.tube). Godot tekent rechtsom; hier is elke driehoek omgedraaid.
 * flipCaps: de doppen zoals MonsterBody.tube ze legt.
 */
export function tube(rings: number[][], seg = 12, flipCaps = false): THREE.BufferGeometry {
  const verts: THREE.Vector3[] = [];
  for (const r of rings)
    for (let i = 0; i < seg; i++) {
      const a = (Math.PI * 2 * i) / seg;
      verts.push(new THREE.Vector3(Math.cos(a) * r[1], r[0], Math.sin(a) * r[2] + r[3]));
    }
  const pos: number[] = [];
  // Godot-volgorde (rechtsom) omgedraaid naar linksom voor three
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => pos.push(a.x, a.y, a.z, c.x, c.y, c.z, b.x, b.y, b.z);
  const nr = rings.length;
  for (let k = 0; k < nr - 1; k++)
    for (let i = 0; i < seg; i++) {
      const a = verts[k * seg + i];
      const b = verts[k * seg + ((i + 1) % seg)];
      const c = verts[(k + 1) * seg + i];
      const d = verts[(k + 1) * seg + ((i + 1) % seg)];
      const down = rings[k + 1][0] < rings[k][0];
      if (down) {
        tri(a, c, b);
        tri(b, c, d);
      } else {
        tri(a, b, c);
        tri(b, d, c);
      }
    }
  const ends = [0, nr - 1];
  for (const k of ends) {
    const r = rings[k];
    const center = new THREE.Vector3(0, r[0], r[3]);
    const flip = flipCaps && (k === 0) !== (rings[nr - 1][0] < rings[0][0]);
    for (let i = 0; i < seg; i++) {
      const a = verts[k * seg + i];
      const b = verts[k * seg + ((i + 1) % seg)];
      if (flip) tri(center, b, a);
      else tri(center, a, b);
    }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  // Godot: index() en generate_normals() met één gladde groep
  g = mergeVertices(g, 1e-6);
  g.computeVertexNormals();
  return g;
}

/** MeshInstance3D: een mesh met een materiaal, als knoop. */
export function meshNode(g: THREE.BufferGeometry, m: THREE.Material, pos?: THREE.Vector3): THREE.Mesh {
  const mi = new THREE.Mesh(g, m);
  mi.rotation.order = "YXZ";
  if (pos) mi.position.copy(pos);
  return mi;
}

/**
 * Shaders van een lijf alvast laten compileren (op de achtergrond), zodat de eerste keer dat
 * een docent of het monster in beeld komt geen hapering geeft.
 */
export function prewarm(o: THREE.Object3D): void {
  const r = G.renderer;
  if (!r || !G.camera || !G.scene) return;
  void r.compileAsync(o, G.camera, G.scene).catch(() => undefined);
}
