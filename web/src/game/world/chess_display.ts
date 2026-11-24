import * as THREE from "three";
import { G, Processor, randf_range } from "../../engine/core";
import { DynamicLabel, labelMaterial } from "../../engine/labels";
import type { LabelRec } from "../../engine/pack";
import type { ObjInstance } from "../../engine/world";
import { node_of } from "./common";

/**
 * scripts/world/chess_display.gd. Het digibord in het schaaklokaal: de partij die de docent op
 * zijn laptop speelt, zet voor zet. Het is een echte partij (de Opera-partij, Parijs 1858,
 * publiek domein). Na het mat blijft de stelling even staan en begint hij opnieuw. De laatste
 * zet licht op.
 *
 * Het bord, de twee oplichtvelden en de statusregel komen uit de export. De stukken zijn in Godot
 * 32 losse Label3D's; hier staan ze samen op één canvas over het bord (zelfde font, maat, kleur
 * en rand), dat opnieuw getekend wordt na elke zet.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

/** Zetten als van-naar (lange notatie). Rokade is een koningszet van twee velden. */
const GAME = [
  "e2e4", "e7e5", "g1f3", "d7d6", "d2d4", "c8g4", "d4e5", "g4f3", "d1f3", "d6e5",
  "f1c4", "g8f6", "f3b3", "d8e7", "b1c3", "c7c6", "c1g5", "b7b5", "c3b5", "c6b5",
  "c4b5", "b8d7", "e1c1", "a8d8", "d1d7", "d8d7", "h1d1", "e7e6", "b5d7", "f6d7",
  "b3b8", "d7b8", "d1d8",
];
/** Beginstelling per rij van boven (rij 8) naar beneden; een cijfer is zoveel lege velden. */
const START = "rnbqkbnrpppppppp8888PPPPPPPPRNBQKBNR";
const GLYPHS: Record<string, string> = { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" };
const FILES = "abcdefgh";
/** Pixels per veld op het canvas (Godot: pixel_size = size / 8 / 110). */
const SQ_PX = 110;

export class ChessDisplay implements Processor {
  static readonly GAME = GAME;
  static readonly START = START;
  static readonly GLYPHS = GLYPHS;

  /** Zijde van het bord in meters. */
  size = 1.0;
  _board: Record<string, string> = {};
  _move = 0;
  _t = 4.0;
  _hl_from: THREE.Object3D | null;
  _hl_to: THREE.Object3D | null;
  _status: DynamicLabel | null = null;
  private piece_rec: LabelRec | null = null;
  private canvas = document.createElement("canvas");
  private tex: THREE.CanvasTexture;
  private pieces: THREE.Mesh;

  constructor(public inst: ObjInstance) {
    const v = inst.vars;
    this.size = Number(v.size ?? 1.0);
    this._hl_from = node_of(inst, v._hl_from);
    this._hl_to = node_of(inst, v._hl_to);
    const st = node_of(inst, v._status);
    if (st) {
      const rec = inst.recs[inst.nodes.indexOf(st)].label;
      if (rec) {
        this._status = new DynamicLabel({ ...rec });
        st.add(this._status.mesh);
      }
    }
    // het uiterlijk van een stuk (font, maat, rand) uit de eerste Label3D van de export
    for (const r of (v._labels || []) as any[]) {
      const n = node_of(inst, r);
      const rec = n ? inst.recs[inst.nodes.indexOf(n)].label : null;
      if (rec) {
        this.piece_rec = rec;
        break;
      }
    }
    this.canvas.width = this.canvas.height = SQ_PX * 8;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    const rec: LabelRec = { ...(this.piece_rec ?? ({} as LabelRec)), color: [1, 1, 1, 1], double: true, shaded: false };
    this.pieces = new THREE.Mesh(new THREE.PlaneGeometry(this.size, this.size), labelMaterial(rec, this.tex));
    this.pieces.position.z = 0.006;
    this.pieces.renderOrder = 1;
    inst.root.add(this.pieces);
    this._reset();
    G.add(this);
  }

  _reset(): void {
    this._board = {};
    let rank = 8;
    let file = 0;
    for (const ch of START) {
      if (ch >= "0" && ch <= "9") file += Number(ch);
      else {
        this._board[`${FILES[file]}${rank}`] = ch;
        file += 1;
      }
      if (file >= 8) {
        file = 0;
        rank -= 1;
      }
    }
    this._move = 0;
    this.set_visible(this._hl_from, false);
    this.set_visible(this._hl_to, false);
    this._status?.set("Wit aan zet");
    this._redraw();
  }

  private set_visible(n: THREE.Object3D | null, on: boolean): void {
    if (!n) return;
    n.visible = on;
    this.inst.touch();
  }

  _square_pos(sq: string): THREE.Vector3 {
    const f = FILES.indexOf(sq[0]);
    const r = Number(sq[1]) - 1;
    return new THREE.Vector3(-this.size * 0.5 + ((f + 0.5) * this.size) / 8.0, -this.size * 0.5 + ((r + 0.5) * this.size) / 8.0, 0.0);
  }

  /** Alle stukken op het canvas (Godot: 32 Label3D's, wit #fbf6ea met rand #2a1d12, zwart #141210 met rand #d9cdb6). */
  _redraw(): void {
    const ctx = this.canvas.getContext("2d")!;
    const S = SQ_PX * 8;
    ctx.clearRect(0, 0, S, S);
    const rec = this.piece_rec;
    const fam = rec?.font?.startsWith("system:") ? rec.font.slice(7).split(",").map((f) => `'${f}'`).join(", ") : "'Segoe UI Symbol', 'DejaVu Sans'";
    ctx.font = `${rec?.size ?? 96}px ${fam}, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = rec?.outline ?? 10;
    for (const sq in this._board) {
      const p = this._board[sq];
      const f = FILES.indexOf(sq[0]);
      const r = Number(sq[1]) - 1;
      const x = (f + 0.5) * SQ_PX;
      const y = (7 - r + 0.5) * SQ_PX;
      const white = p === p.toUpperCase();
      // U+FE0E: als tekst, niet als gekleurde emoji (anders negeert de browser de kleur)
      const glyph = GLYPHS[p.toLowerCase()] + "︎";
      ctx.strokeStyle = white ? "#2a1d12" : "#d9cdb6";
      ctx.strokeText(glyph, x, y);
      ctx.fillStyle = white ? "#fbf6ea" : "#141210";
      ctx.fillText(glyph, x, y);
    }
    this.tex.needsUpdate = true;
  }

  process(delta: number): void {
    this._t -= delta;
    if (this._t > 0.0) return;
    if (this._move >= GAME.length) {
      this._reset();
      this._t = 5.0;
      return;
    }
    this._play(GAME[this._move]);
    this._move += 1;
    if (this._move >= GAME.length) {
      this._status?.set("Schaakmat.");
      this._t = 14.0;
    } else {
      this._status?.set(this._move % 2 === 0 ? "Wit aan zet" : "Zwart aan zet");
      this._t = randf_range(4.0, 9.0);
    }
  }

  _play(mv: string): void {
    const from = mv.substring(0, 2);
    const to = mv.substring(2, 4);
    const piece = this._board[from] ?? "";
    delete this._board[from];
    // rokade: de toren springt mee over de koning
    if (piece.toLowerCase() === "k" && Math.abs(FILES.indexOf(from[0]) - FILES.indexOf(to[0])) === 2) {
      const rank = from[1];
      if (to[0] === "g") {
        this._board["f" + rank] = this._board["h" + rank] ?? "";
        delete this._board["h" + rank];
      } else {
        this._board["d" + rank] = this._board["a" + rank] ?? "";
        delete this._board["a" + rank];
      }
    }
    this._board[to] = piece;
    if (this._hl_from) this._hl_from.position.copy(this._square_pos(from)).setZ(0.003);
    if (this._hl_to) this._hl_to.position.copy(this._square_pos(to)).setZ(0.003);
    this.set_visible(this._hl_from, true);
    this.set_visible(this._hl_to, true);
    this._redraw();
  }
}
