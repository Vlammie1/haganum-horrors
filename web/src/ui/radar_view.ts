import { G } from "../engine/core";
import type { Player } from "../game/player";

/* eslint-disable @typescript-eslint/no-explicit-any */

const RANGE = 32.0;
/** seconden per rondgang */
const SWEEP = 1.6;
const TAU = Math.PI * 2;
const green = (a: number) => `rgba(51,227,122,${Math.max(0, Math.min(1, a))})`;

interface Blip {
  x: number;
  y: number;
  a: number;
  monster: boolean;
  other: boolean;
}

/**
 * scripts/ui/radar_view.gd. Het scherm van de radar: een rond groen scherm met een draaiende
 * streep. Waar de streep langskomt, licht een stip op en zakt weer weg. Het monster is een grote
 * stip, docenten zijn kleine. Een open ring betekent: op een andere verdieping. Boven is waar je
 * naartoe kijkt.
 */
export class RadarView {
  player: Player | null = null;
  el: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private size = 170;
  private _angle = 0.0;
  private _blips = new Map<any, Blip>();
  private _shown = false;

  constructor() {
    this.el = document.createElement("canvas");
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.el.width = this.el.height = Math.round(this.size * dpr);
    this.el.style.width = this.el.style.height = `${this.size}px`;
    this.el.style.position = "absolute";
    this.ctx = this.el.getContext("2d")!;
    this.ctx.scale(dpr, dpr);
  }

  _process(delta: number): void {
    const p = this.player;
    if (p == null || !p.radar_on) {
      if (this._shown) {
        this._shown = false;
        this.ctx.clearRect(0, 0, this.size, this.size);
      }
      return;
    }
    const prev = this._angle;
    this._angle = (this._angle + (delta / SWEEP) * TAU) % TAU;
    const dir = G.director;
    const r = this.size * 0.5 - 6.0;
    if (dir != null && dir.teachers) {
      const gt = p.global_transform;
      const fx = -gt.basis.z.x, fz = -gt.basis.z.z;
      const rx = gt.basis.x.x, rz = gt.basis.x.z;
      for (const t of dir.teachers) {
        if (!t || !t.global_position) continue;
        const rel = t.global_position;
        const dx = rel.x - p.position.x, dy = rel.y - p.position.y, dz = rel.z - p.position.z;
        const vx = dx * rx + dz * rz;
        const vy = -(dx * fx + dz * fz);
        if (Math.hypot(vx, vy) > RANGE) continue;
        // hoek op het scherm, met de klok mee vanaf boven
        const ang = (Math.atan2(vx, -vy) + TAU) % TAU;
        const passed = (ang > prev && ang <= this._angle) || (this._angle < prev && (ang > prev || ang <= this._angle));
        if (passed) this._blips.set(t, { x: (vx / RANGE) * r, y: (vy / RANGE) * r, a: 1.0, monster: !!t.monster, other: Math.abs(dy) > 2.5 });
      }
    }
    for (const [k, b] of this._blips) {
      b.a -= delta * 0.55;
      if (b.a <= 0.0) this._blips.delete(k);
    }
    this._draw();
  }

  private _draw(): void {
    this._shown = true;
    const g = this.ctx;
    const s = this.size;
    g.clearRect(0, 0, s, s);
    const c = s * 0.5;
    const r = s * 0.5 - 6.0;
    g.fillStyle = "rgba(3,5,4,0.82)";
    g.beginPath();
    g.arc(c, c, r + 5.0, 0, TAU);
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = green(0.35);
    g.beginPath();
    g.arc(c, c, r + 5.0, 0, TAU);
    g.stroke();
    g.lineWidth = 1.0;
    g.strokeStyle = green(0.12);
    for (const k of [0.33, 0.66, 1.0]) {
      g.beginPath();
      g.arc(c, c, r * k, 0, TAU);
      g.stroke();
    }
    g.strokeStyle = green(0.07);
    g.beginPath();
    g.moveTo(c, c - r);
    g.lineTo(c, c + r);
    g.moveTo(c - r, c);
    g.lineTo(c + r, c);
    g.stroke();
    // naloop achter de streep
    g.lineWidth = 2.0;
    for (let i = 0; i < 14; i++) {
      const a0 = this._angle - i * 0.05;
      g.strokeStyle = green(0.28 * (1.0 - i / 14.0) ** 2);
      g.beginPath();
      g.moveTo(c, c);
      g.lineTo(c + Math.sin(a0) * r, c - Math.cos(a0) * r);
      g.stroke();
    }
    g.lineWidth = 1.5;
    for (const b of this._blips.values()) {
      const px = c + b.x, py = c + b.y;
      const rad = b.monster ? 5.5 : 3.0;
      if (b.other) {
        g.strokeStyle = green(b.a * (b.monster ? 0.9 : 0.5));
        g.beginPath();
        g.arc(px, py, rad, 0, TAU);
        g.stroke();
      } else {
        if (b.monster) {
          g.fillStyle = green(b.a * 0.18);
          g.beginPath();
          g.arc(px, py, rad * 1.9, 0, TAU);
          g.fill();
        }
        g.fillStyle = green(b.a * (b.monster ? 1.0 : 0.5));
        g.beginPath();
        g.arc(px, py, rad, 0, TAU);
        g.fill();
      }
    }
    // jij, in het midden
    g.fillStyle = green(0.8);
    g.beginPath();
    g.moveTo(c, c - 5);
    g.lineTo(c + 4, c + 4);
    g.lineTo(c - 4, c + 4);
    g.closePath();
    g.fill();
  }
}
