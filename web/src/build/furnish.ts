import * as THREE from "three";
import { Dict, num, str } from "../data";
import { basisAxisAngle, basisFromAxes } from "./batch";
import { BuildingBuilder, Rng, SIDES } from "./builder";

/**
 * Inrichting: een deel van scripts/building/furnish.gd (lokalen met tafeltjes, stoelen, bord,
 * bureau en kast) en de examentafels op de zolder. Genoeg om te zien wat duizenden meubels
 * kosten; de overige inrichting (mediatheek, aula, gymzaal, ...) is nog niet overgezet.
 */
const UP = new THREE.Vector3(0, 1, 0);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class Furnisher {
  private origin = new THREE.Vector3();
  private basis = new THREE.Matrix3();
  private D = 0;
  private S = 0;
  private doorsLocal: THREE.Vector2[] = [];

  constructor(private b: BuildingBuilder) {}

  furnishAll(): void {
    for (const level of this.b.levels) {
      const elev = num(level.elevation, 0);
      for (const room of level.rooms || []) {
        this.b.begin(`ruimte@${level.id}/${room.id}`, elev);
        const props: Dict[] = room.props || [];
        for (const p of props) if (p.type === "exam_desks") this.examDesks(p, room);
        if (props.length === 0 && room.furnish !== false && room.type === "classroom") this.classroom(room, level);
      }
    }
  }

  private local(a: number, y: number, s: number): THREE.Vector3 {
    return v3(a, y, s).applyMatrix3(this.basis).add(this.origin);
  }

  /** Doos in lokale lokaalcoördinaten: a vanaf het bord het lokaal in, s dwars. */
  private rb(mat: string, collide: boolean, a0: number, a1: number, y0: number, y1: number, s0: number, s1: number): void {
    const size = v3(Math.abs(a1 - a0), Math.abs(y1 - y0), Math.abs(s1 - s0));
    if (size.x < 0.003 || size.y < 0.003 || size.z < 0.003) return;
    this.b.box(mat, collide, this.local((a0 + a1) * 0.5, (y0 + y1) * 0.5, (s0 + s1) * 0.5), size, this.basis);
  }

  private autoFront(room: Dict, level: Dict): string {
    const [x0, z0, w, d] = room.rect;
    let best = "west", bestScore = -99;
    const openings = this.b.collectOpenings(level);
    for (const side of SIDES) {
      let score = 0;
      const alongX = side === "north" || side === "south";
      const length = alongX ? w : d;
      if (length <= Math.max(w, d) - 0.01 || Math.abs(w - d) < 1e-4) score += 2;
      const line = { north: z0, south: z0 + d, west: x0, east: x0 + w }[side];
      for (const o of openings) {
        if ((o.axis === "x") !== alongX) continue;
        const across = alongX ? o.z : o.x, along = alongX ? o.x : o.z;
        const a = alongX ? x0 : z0;
        if (Math.abs(across - line) < this.b.wallT + 0.05 && along > a && along < a + length) score -= o.kind === "door" ? 3 : 2;
      }
      if (score > bestScore) {
        bestScore = score;
        best = side;
      }
    }
    return best;
  }

  private classroom(room: Dict, level: Dict): void {
    const t = this.b.wallT;
    const [rx, rz, rw, rd] = room.rect;
    const x0 = rx + t, z0 = rz + t, w = rw - 2 * t, d = rd - 2 * t;
    let front = str(room.board, this.autoFront(room, level));
    if (!["north", "south", "east", "west"].includes(front)) front = "west";
    const set = (bx: THREE.Vector3, bz: THREE.Vector3, o: THREE.Vector3) => {
      this.basis = basisFromAxes(bx, UP, bz);
      this.origin = o;
    };
    if (front === "east") set(v3(-1, 0, 0), v3(0, 0, -1), v3(x0 + w, 0, z0 + d));
    else if (front === "north") set(v3(0, 0, 1), v3(-1, 0, 0), v3(x0 + w, 0, z0));
    else if (front === "south") set(v3(0, 0, -1), v3(1, 0, 0), v3(x0, 0, z0 + d));
    else set(v3(1, 0, 0), v3(0, 0, 1), v3(x0, 0, z0));
    this.D = front === "west" || front === "east" ? w : d;
    this.S = front === "west" || front === "east" ? d : w;
    // deuren van dit lokaal in lokale coördinaten (daar komen geen tafeltjes)
    const inv = this.basis.clone().invert();
    this.doorsLocal = (level.doors || [])
      .filter((dd: Dict) => BuildingBuilder.inRect([rx - 0.4, rz - 0.4, rw + 0.8, rd + 0.8], dd.at[0], dd.at[1]))
      .map((dd: Dict) => {
        const l = v3(dd.at[0], 0, dd.at[1]).sub(this.origin).applyMatrix3(inv);
        return new THREE.Vector2(l.x, l.z);
      });
    const rng = new Rng(str(room.id, "lokaal"));
    const subject = str(room.subject, "").toLowerCase();
    const chalk = subject === "klassieke_talen" || subject === "geschiedenis";
    if (str(room.board, "") !== "none") this.board(chalk);

    const sideN = Math.min(Math.max(num(room.sides, 2), 0), 3);
    const midN = Math.min(Math.max(num(room.middle, 4), 1), 6);
    let groups = sideN > 0 ? [sideN, midN, sideN] : [midN];
    const margin = 0.3, aisle = 0.62;
    let nSeats = groups.reduce((a, g) => a + g, 0);
    const nAisles = groups.length - 1;
    let dw = Math.min(Math.max((this.S - 2 * margin - nAisles * aisle) / nSeats, 0.45), 0.72);
    if (this.S - nSeats * dw - nAisles * aisle < 0.2 && groups.length === 3 && groups[1] > 3) {
      groups = [1, 3, 1];
      nSeats = 5;
      dw = Math.min(Math.max((this.S - 2 * margin - 2 * aisle) / 5, 0.45), 0.72);
    }
    const total = nSeats * dw + nAisles * aisle;
    const first = 2.45;
    let pitch = 1.2;
    let rows = 4;
    while (rows > 1 && first + (rows - 1) * pitch + 0.8 > this.D - 0.15) {
      pitch = Math.max(0.98, (this.D - 0.95 - first) / (rows - 1));
      if (first + (rows - 1) * pitch + 0.8 > this.D - 0.15) rows--;
    }
    let s = (this.S - total) * 0.5;
    for (const gsz of groups) {
      for (let k = 0; k < gsz; k++) {
        for (let r = 0; r < rows; r++) {
          const a = first + r * pitch + rng.range(-0.03, 0.03);
          const sc = s + (k + 0.5) * dw;
          if (this.doorsLocal.some((p) => Math.abs(p.x - a) < 1.1 && Math.abs(p.y - sc) < 1.1)) continue;
          this.deskWithChair(a, sc, dw);
        }
      }
      s += gsz * dw + aisle;
    }
    this.teacherDesk();
    const lastBack = first + (rows - 1) * pitch + 0.75;
    this.cabinet(lastBack);
  }

  /** Tafeltje (wit blad, bordeauxrood frame) met houten stoel erachter, met botsing. */
  private deskWithChair(a: number, s: number, dw: number): void {
    const hx = dw * 0.5 - 0.04;
    this.rb("duotafel_blad", false, a - 0.25, a + 0.25, 0.7275, 0.7525, s - (dw - 0.02) * 0.5, s + (dw - 0.02) * 0.5);
    for (const x of [-hx, hx]) {
      for (const z of [-0.2, 0.2]) this.rb("duotafel_frame", false, a + z - 0.014, a + z + 0.014, 0, 0.73, s + x - 0.014, s + x + 0.014);
      this.rb("duotafel_frame", false, a - 0.21, a + 0.21, 0.077, 0.103, s + x - 0.013, s + x + 0.013);
    }
    this.rb("duotafel_frame", false, a - 0.2, a + 0.12, 0.594, 0.606, s - dw * 0.5 + 0.05, s + dw * 0.5 - 0.05);
    // stoel achter de tafel (verder van het bord)
    const c = a + 0.46;
    this.rb("stoel_hout", false, c - 0.19, c + 0.19, 0.4375, 0.4625, s - 0.2, s + 0.2);
    this.rb("stoel_hout", false, c + 0.19, c + 0.21, 0.65, 0.85, s - 0.2, s + 0.2);
    for (const x of [-0.17, 0.17]) {
      this.rb("duotafel_frame", false, c - 0.172, c - 0.148, 0, 0.44, s + x - 0.012, s + x + 0.012);
      this.rb("duotafel_frame", false, c + 0.178, c + 0.202, 0, 0.86, s + x - 0.012, s + x + 0.012);
    }
    this.rb("", true, a - 0.25, a + 0.25, 0, 0.76, s - (dw - 0.02) * 0.5, s + (dw - 0.02) * 0.5);
    this.rb("", true, c - 0.2, c + 0.2, 0, 0.86, s - 0.21, s + 0.21);
  }

  private board(chalk: boolean): void {
    const width = Math.min(4.2, this.S - 1.6);
    const s0 = (this.S - width) * 0.5, s1 = s0 + width;
    this.rb(chalk ? "krijtbord" : "whiteboard", false, 0, 0.03, 0.9, 2.1, s0, s1);
    this.rb("bord_lijst", false, 0, 0.045, 0.87, 0.9, s0 - 0.03, s1 + 0.03);
    this.rb("bord_lijst", false, 0, 0.045, 2.1, 2.13, s0 - 0.03, s1 + 0.03);
    this.rb("bord_lijst", false, 0, 0.1, 0.86, 0.89, s0, s1);
    if (!chalk) this.rb("digibord", false, 0, 0.06, 1.0, 2.0, this.S * 0.5 - 0.9, this.S * 0.5 + 0.9);
  }

  private teacherDesk(): void {
    const a0 = 1.0, a1 = 1.8;
    const s1 = this.S - 0.6, s0 = s1 - 1.6;
    this.rb("bureau_blad", false, a0, a1, 0.72, 0.76, s0, s1);
    this.rb("bureau_onder", false, a0 + 0.05, a1 - 0.05, 0, 0.72, s0 + 0.02, s0 + 0.45);
    this.rb("bureau_onder", false, a0 + 0.05, a1 - 0.05, 0, 0.72, s1 - 0.05, s1 - 0.02);
    this.rb("bureau_onder", false, a0 + 0.05, a0 + 0.08, 0.3, 0.72, s0 + 0.45, s1 - 0.05);
    this.rb("bureaustoel", false, a1 + 0.25, a1 + 0.7, 0.45, 0.52, s0 + 0.6, s0 + 1.05);
    this.rb("bureaustoel", false, a1 + 0.68, a1 + 0.74, 0.52, 1.0, s0 + 0.6, s0 + 1.05);
    this.rb("bureaustoel", false, a1 + 0.45, a1 + 0.5, 0.05, 0.45, s0 + 0.8, s0 + 0.85);
    this.rb("", true, a0, a1, 0, 0.76, s0, s1);
  }

  private cabinet(lastBack: number): void {
    const a0 = Math.min(this.D - 0.55, lastBack + 0.4);
    if (a0 > this.D - 0.5) return;
    const s0 = 0.05, s1 = 1.05;
    this.rb("kast", true, this.D - 0.5, this.D - 0.02, 0, 2.0, s0, s1);
    this.rb("radiator", false, this.D - 0.515, this.D - 0.5, 0.95, 1.05, s0 + 0.45, s0 + 0.47);
  }

  private examDesks(prop: Dict, room: Dict): void {
    const rect: number[] = room.rect;
    const area: number[] = prop.area || [rect[0] + 1.5, rect[1] + 1.5, rect[2] - 3, rect[3] - 3];
    const spacing: number[] = prop.spacing || [1.5, 1.25];
    const jitter = num(prop.jitter, 0.06);
    const fallen = num(prop.fallen, 0.03);
    const facing: Record<string, number> = { north: 0, east: -Math.PI * 0.5, south: Math.PI, west: Math.PI * 0.5 };
    const facingYaw = facing[str(prop.facing, "north")] ?? 0;
    const rng = new Rng(num(prop.seed, 1907));
    const cols = Math.floor(area[2] / spacing[0]) + 1;
    const rows = Math.floor(area[3] / spacing[1]) + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const pos = v3(area[0] + c * spacing[0] + rng.range(-jitter, jitter), 0, area[1] + r * spacing[1] + rng.range(-jitter, jitter));
        let basis = basisAxisAngle(UP, facingYaw + rng.range(-jitter, jitter) * 0.8);
        let isFallen = false;
        if (rng.next() < fallen) {
          basis = new THREE.Matrix3().multiplyMatrices(basisAxisAngle(UP, rng.next() * Math.PI * 2), basisAxisAngle(v3(1, 0, 0), Math.PI * 0.5));
          pos.y = 0.25;
          isFallen = true;
        }
        this.origin = pos;
        this.basis = basis;
        // tafeltje met ijzeren poten en een losse stoel erachter (kijkt naar -z)
        this.rb("tafelblad", false, -0.4, 0.4, 0.74, 0.77, -0.25, 0.25);
        for (const x of [-0.36, 0.36]) for (const z of [-0.21, 0.21]) this.rb("tafel_frame", false, x - 0.015, x + 0.015, 0, 0.74, z - 0.015, z + 0.015);
        this.rb("tafel_frame", false, -0.2, 0.2, 0.44, 0.47, 0.35, 0.75);
        this.rb("tafel_frame", false, -0.2, 0.2, 0.47, 0.85, 0.73, 0.76);
        for (const x of [-0.18, 0.18]) for (const z of [0.38, 0.72]) this.rb("tafel_frame", false, x - 0.012, x + 0.012, 0, 0.44, z - 0.012, z + 0.012);
        if (!isFallen) {
          this.rb("", true, -0.4, 0.4, 0, 0.78, -0.25, 0.25);
          this.rb("", true, -0.21, 0.21, 0, 0.86, 0.35, 0.77);
        }
      }
    }
  }
}
