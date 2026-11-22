import * as THREE from "three";

/** Een doos met transformatie: het enige bouwblok, net als BuildingBuilder._box in Godot. */
const BOX_CORNERS = (() => {
  // 6 vlakken x 4 hoeken: [normaal, hoeken]
  const faces: [number[], number[][]][] = [
    [[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]],
    [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]],
    [[0, 1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]],
    [[0, -1, 0], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]]],
    [[0, 0, 1], [[1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, 1]]],
    [[0, 0, -1], [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]]],
  ];
  return faces;
})();

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * Verzamelt dozen per "brok" (een ruimte, een trap, de ramen van een verdieping) tot één mesh.
 * Elk hoekpunt draagt zijn materiaalnummer en de vloerhoogte van zijn verdieping, zodat het hele
 * gebouw met één shader en één materiaal getekend wordt: weinig draw calls, ook op een chromebook.
 */
export class Batch {
  pos: number[] = [];
  nrm: number[] = [];
  mat: number[] = [];
  idx: number[] = [];

  box(matId: number, floorY: number, center: THREE.Vector3, size: THREE.Vector3, basis?: THREE.Matrix3): void {
    const hx = size.x * 0.5, hy = size.y * 0.5, hz = size.z * 0.5;
    for (const [n, corners] of BOX_CORNERS) {
      const base = this.pos.length / 3;
      _n.set(n[0], n[1], n[2]);
      if (basis) _n.applyMatrix3(basis).normalize();
      for (const c of corners) {
        _v.set(c[0] * hx, c[1] * hy, c[2] * hz);
        if (basis) _v.applyMatrix3(basis);
        _v.add(center);
        this.pos.push(_v.x, _v.y, _v.z);
        this.nrm.push(_n.x, _n.y, _n.z);
        this.mat.push(matId, floorY);
      }
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  get empty(): boolean {
    return this.idx.length === 0;
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("aMat", new THREE.Float32BufferAttribute(this.mat, 2));
    const count = this.pos.length / 3;
    g.setIndex(count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Botsvormen: dozen die samen één driehoeksnet vormen voor three-mesh-bvh. */
export class Colliders {
  pos: number[] = [];

  box(center: THREE.Vector3, size: THREE.Vector3, basis?: THREE.Matrix3): void {
    const hx = size.x * 0.5, hy = size.y * 0.5, hz = size.z * 0.5;
    for (const [, corners] of BOX_CORNERS) {
      const p: THREE.Vector3[] = corners.map((c) => {
        const v = new THREE.Vector3(c[0] * hx, c[1] * hy, c[2] * hz);
        if (basis) v.applyMatrix3(basis);
        return v.add(center);
      });
      for (const i of [0, 1, 2, 0, 2, 3]) this.pos.push(p[i].x, p[i].y, p[i].z);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    return g;
  }
}

/** Basis (3x3) uit drie assen, zoals Godot's Basis(x, y, z). */
export function basisFromAxes(x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3): THREE.Matrix3 {
  return new THREE.Matrix3().set(x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z);
}

/** Draaiing om een as, als Godot's Basis(axis, angle). */
export function basisAxisAngle(axis: THREE.Vector3, angle: number): THREE.Matrix3 {
  const m4 = new THREE.Matrix4().makeRotationAxis(axis.clone().normalize(), angle);
  return new THREE.Matrix3().setFromMatrix4(m4);
}
