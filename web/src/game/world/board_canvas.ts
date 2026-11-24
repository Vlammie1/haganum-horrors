import type { AnnotateBoard } from "./annotate_board";

/**
 * scripts/world/board_canvas.gd. Wat er op het benoembord (AnnotateBoard) staat: titelbalk, smalle
 * kolom links met de naamvalkleuren, marker of pen, bladeren en wissen, en de tekst op een groot
 * wit vlak. Alles in pixels van het bord (AnnotateBoard.PX). Markeringen liggen onder de tekst
 * (zoals een stift op papier: de letters blijven zwart), pennenstrepen erboven.
 *
 * In Godot een Control in een SubViewport; hier een canvas dat zowel de textuur van het scherm in
 * de wereld is als het bord dat groot in beeld komt.
 */
export interface Rect2 {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Vec2 = [number, number];
export interface Stroke {
  tool: number;
  col: number;
  pts: Vec2[];
}

const has_point = (r: Rect2, p: Vec2) => p[0] >= r.x && p[1] >= r.y && p[0] < r.x + r.w && p[1] < r.y + r.h;
const center = (r: Rect2): Vec2 => [r.x + r.w / 2, r.y + r.h / 2];

export class BoardCanvas {
  static readonly BAR_H = 56.0;
  static readonly COL_W = 172.0;
  static readonly TEXT_X0 = 250.0;
  static readonly TEXT_X1 = 1660.0;
  static readonly TEXT_Y = 178.0;
  static readonly FONT_SIZE = 62;
  static readonly LINE_H = 116.0;
  static readonly MARKER_W = 46.0;
  static readonly PEN_W = 5.0;

  static readonly PAPER = "#FFFFFF";
  static readonly INK = "#1D1F23";
  static readonly BAR = "#F2F3F5";
  static readonly COLUMN = "#F7F8FA";
  static readonly HAIR = "#DADDE2";
  static readonly MUTED = "#6B717B";
  static readonly SELECT = "#E3E7ED";
  static readonly HOVER = "#ECEEF2";

  board!: AnnotateBoard;
  /** Palatino Linotype (Windows) heeft het volledige polytone Grieks; de rest is terugval */
  serif = "'Palatino Linotype', 'Book Antiqua', 'Sitka Text', Cambria, 'Times New Roman', 'DejaVu Serif', 'Noto Serif', serif";
  ui_font = "'Segoe UI', Arial, 'DejaVu Sans', 'Noto Sans', sans-serif";
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  size: Vec2;
  _hover = "";
  _drawing: Stroke | null = null;
  /** Knoppen: naam -> Rect2 (kleur0..6, marker, pen, terug, volgende, wissen). */
  _buttons: Record<string, Rect2> = {};
  private layout_cache = new Map<string, [string, Rect2][]>();
  /** na een wijziging (Godot: queue_redraw) */
  on_redraw: () => void = () => {};

  constructor(w: number, h: number, colors: number) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = w;
    this.canvas.height = h;
    this.size = [w, h];
    this.ctx = this.canvas.getContext("2d")!;
    const COL_W = BoardCanvas.COL_W;
    let y = BoardCanvas.BAR_H + 48.0;
    for (let i = 0; i < colors; i++) {
      this._buttons[`kleur${i}`] = { x: 12, y: y - 26, w: COL_W - 24, h: 52 };
      y += 62.0;
    }
    this._buttons["marker"] = { x: 16, y: 566, w: COL_W - 32, h: 50 };
    this._buttons["pen"] = { x: 16, y: 622, w: COL_W - 32, h: 50 };
    this._buttons["terug"] = { x: 22, y: 712, w: 58, h: 58 };
    this._buttons["volgende"] = { x: COL_W - 80, y: 712, w: 58, h: 58 };
    this._buttons["wissen"] = { x: 16, y: 800, w: COL_W - 32, h: 46 };
  }

  // ---------------------------------------------------------------- invoer (pixels van het bord)

  press(p: Vec2): void {
    const b = this._button_at(p);
    if (b !== "") {
      this._click(b);
      return;
    }
    if (p[0] > BoardCanvas.COL_W + 6.0 && p[1] > BoardCanvas.BAR_H + 6.0) {
      this._drawing = { tool: this.board.tool, col: this.board.color, pts: [[p[0], p[1]]] };
      this.board.strokes[this.board.page].push(this._drawing);
      this.board.redraw();
    }
  }

  drag(p: Vec2): void {
    if (!this._drawing) return;
    const q: Vec2 = [Math.min(Math.max(p[0], BoardCanvas.COL_W + 4.0), this.size[0] - 4.0), Math.min(Math.max(p[1], BoardCanvas.BAR_H + 4.0), this.size[1] - 4.0)];
    const pts = this._drawing.pts;
    const last = pts[pts.length - 1];
    if (Math.hypot(last[0] - q[0], last[1] - q[1]) >= 3.0) {
      pts.push(q);
      this.board.redraw();
    }
  }

  release(): void {
    this._drawing = null;
  }

  hover(p: Vec2): void {
    const b = this._button_at(p);
    if (b !== this._hover) {
      this._hover = b;
      this.board.redraw();
    }
  }

  _button_at(p: Vec2): string {
    for (const k in this._buttons) if (has_point(this._buttons[k], p)) return k;
    return "";
  }

  _click(b: string): void {
    const AB = this.board.constructor as typeof AnnotateBoard;
    if (b.startsWith("kleur")) this.board.color = Number(b.substring(5));
    switch (b) {
      case "marker":
        this.board.tool = AB.MARKER;
        break;
      case "pen":
        this.board.tool = AB.PEN;
        break;
      case "terug":
        this.board.set_page(this.board.page - 1);
        break;
      case "volgende":
        this.board.set_page(this.board.page + 1);
        break;
      case "wissen":
        this.board.clear_page();
        break;
    }
    this.board.redraw();
  }

  // ---------------------------------------------------------------- tekst

  private font(size: number, ui = false): string {
    return `${size}px ${ui ? this.ui_font : this.serif}`;
  }

  /** Godot: Font.get_ascent / get_descent */
  private metrics(): { asc: number; desc: number } {
    const ctx = this.ctx;
    ctx.font = this.font(BoardCanvas.FONT_SIZE);
    const m = ctx.measureText("Hg");
    return { asc: m.fontBoundingBoxAscent ?? BoardCanvas.FONT_SIZE * 0.8, desc: m.fontBoundingBoxDescent ?? BoardCanvas.FONT_SIZE * 0.25 };
  }

  /** De woorden van een pagina met hun plek: [woord, Rect2] (rechthoek van de letters). */
  layout(page: number): [string, Rect2][] {
    const AB = this.board.constructor as typeof AnnotateBoard;
    const text = String(AB.TEXTS[this.board.text_id].paginas[page]);
    const hit = this.layout_cache.get(text);
    if (hit) return hit;
    const words = text.split(" ").filter((w) => w.length > 0);
    const out: [string, Rect2][] = [];
    const ctx = this.ctx;
    ctx.font = this.font(BoardCanvas.FONT_SIZE);
    const space = ctx.measureText(" ").width;
    const { asc, desc } = this.metrics();
    ctx.font = this.font(BoardCanvas.FONT_SIZE);
    let x = BoardCanvas.TEXT_X0;
    let base = BoardCanvas.TEXT_Y;
    for (const w of words) {
      const wd = ctx.measureText(w).width;
      if (x > BoardCanvas.TEXT_X0 && x + wd > BoardCanvas.TEXT_X1) {
        x = BoardCanvas.TEXT_X0;
        base += BoardCanvas.LINE_H;
      }
      out.push([w, { x, y: base - asc * 0.78, w: wd, h: asc * 0.78 + desc * 0.6 }]);
      x += wd + space;
    }
    this.layout_cache.set(text, out);
    return out;
  }

  /** Rechthoek van woord i op een pagina (voor tests en de voorbeeldmarkeringen). */
  word_rect(page: number, i: number): Rect2 {
    const l = this.layout(page);
    return l[Math.min(Math.max(i, 0), l.length - 1)][1];
  }

  // ---------------------------------------------------------------- tekenen

  _draw(): void {
    const ctx = this.ctx;
    const AB = this.board.constructor as typeof AnnotateBoard;
    ctx.fillStyle = BoardCanvas.PAPER;
    ctx.fillRect(0, 0, this.size[0], this.size[1]);
    const strokes = this.board.strokes[this.board.page];
    for (const s of strokes) if (s.tool === AB.MARKER) this._stroke(s.pts, AB.COLORS[s.col][1], BoardCanvas.MARKER_W);
    const { asc } = this.metrics();
    ctx.font = this.font(BoardCanvas.FONT_SIZE);
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = BoardCanvas.INK;
    for (const [w, r] of this.layout(this.board.page)) ctx.fillText(w, r.x, r.y + asc * 0.78);
    for (const s of strokes) if (s.tool === AB.PEN) this._stroke(s.pts, AB.COLORS[s.col][2], BoardCanvas.PEN_W);
    this._draw_bar();
    this._draw_column();
  }

  /** Godot: draw_polyline met ronde uiteinden en hoeken (cirkels op elk punt). */
  _stroke(pts: Vec2[], c: string, w: number): void {
    const ctx = this.ctx;
    if (pts.length === 1) {
      this.circle(pts[0], w * 0.5, c, true);
      return;
    }
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  }

  private circle(c: Vec2, r: number, col: string, filled: boolean, width = 1): void {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.arc(c[0], c[1], r, 0, Math.PI * 2);
    if (filled) {
      ctx.fillStyle = col;
      ctx.fill();
    } else {
      ctx.strokeStyle = col;
      ctx.lineWidth = width;
      ctx.stroke();
    }
  }

  /** Godot: draw_string(font, pos, tekst, uitlijning, breedte, maat, kleur); pos is de basislijn. */
  private text(x: number, y: number, s: string, size: number, col: string, align: CanvasTextAlign = "left", width = -1): void {
    const ctx = this.ctx;
    ctx.font = this.font(size, true);
    ctx.fillStyle = col;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = align;
    const tx = align === "left" || width < 0 ? x : align === "right" ? x + width : x + width / 2;
    ctx.fillText(s, tx, y);
    ctx.textAlign = "left";
  }

  _draw_bar(): void {
    const ctx = this.ctx;
    const W = this.size[0];
    ctx.fillStyle = BoardCanvas.BAR;
    ctx.fillRect(0, 0, W, BoardCanvas.BAR_H);
    ctx.fillStyle = BoardCanvas.HAIR;
    ctx.fillRect(0, BoardCanvas.BAR_H - 1.0, W, 1.0);
    this.text(BoardCanvas.COL_W + 24.0, 36, this.board.title(), 22, BoardCanvas.INK);
    const pg = `Pagina ${this.board.page + 1} van ${this.board.page_count()}`;
    this.text(W - 420.0, 36, pg, 21, BoardCanvas.MUTED, "right", 396);
  }

  _draw_column(): void {
    const ctx = this.ctx;
    const AB = this.board.constructor as typeof AnnotateBoard;
    const H = this.size[1];
    const COL_W = BoardCanvas.COL_W;
    const BAR_H = BoardCanvas.BAR_H;
    ctx.fillStyle = BoardCanvas.COLUMN;
    ctx.fillRect(0, BAR_H, COL_W, H - BAR_H);
    ctx.fillStyle = BoardCanvas.HAIR;
    ctx.fillRect(COL_W - 1.0, BAR_H, 1.0, H - BAR_H);
    // kleuren met een piepkleine legenda
    for (let i = 0; i < AB.COLORS.length; i++) {
      const r = this._buttons[`kleur${i}`];
      const col = AB.COLORS[i];
      const on = this.board.color === i;
      if (on || this._hover === `kleur${i}`) this._pill(r, on ? BoardCanvas.SELECT : BoardCanvas.HOVER, 14.0);
      const c: Vec2 = [r.x + 34.0, center(r)[1]];
      this.circle(c, 17.0, this.board.tool === AB.MARKER ? col[1] : col[2], true);
      this.circle(c, 17.0, col[2], false, 2.0);
      this.text(c[0] + 30.0, c[1] + 7.0, col[0], 20, on ? BoardCanvas.INK : BoardCanvas.MUTED);
    }
    ctx.fillStyle = BoardCanvas.HAIR;
    ctx.fillRect(24, 548, COL_W - 48, 1);
    // marker of pen, met een voorbeeld van de streep in de gekozen kleur
    const cur = AB.COLORS[this.board.color];
    for (const k of ["marker", "pen"]) {
      const r = this._buttons[k];
      const on = (this.board.tool === AB.MARKER) === (k === "marker");
      if (on || this._hover === k) this._pill(r, on ? BoardCanvas.SELECT : BoardCanvas.HOVER, r.h * 0.5);
      const y = center(r)[1];
      ctx.lineCap = "butt";
      ctx.beginPath();
      if (k === "marker") {
        ctx.strokeStyle = cur[1];
        ctx.lineWidth = 14.0;
        ctx.moveTo(r.x + 22, y);
        ctx.lineTo(r.x + 46, y);
      } else {
        ctx.strokeStyle = cur[2];
        ctx.lineWidth = 3.0;
        ctx.moveTo(r.x + 20, y + 4);
        ctx.lineTo(r.x + 48, y - 4);
      }
      ctx.stroke();
      this.text(r.x + 60, y + 7, k === "marker" ? "Marker" : "Pen", 20, on ? BoardCanvas.INK : BoardCanvas.MUTED);
    }
    ctx.fillStyle = BoardCanvas.HAIR;
    ctx.fillRect(24, 692, COL_W - 48, 1);
    // bladeren: ronde knoppen met een pijlpunt
    for (const k of ["terug", "volgende"]) {
      const r = this._buttons[k];
      const can = k === "terug" ? this.board.page > 0 : this.board.page < this.board.page_count() - 1;
      const c = center(r);
      this.circle(c, r.w * 0.5, this._hover === k && can ? BoardCanvas.HOVER : "#FFFFFF", true);
      this.circle(c, r.w * 0.5, BoardCanvas.HAIR, false, 1.5);
      const d = k === "terug" ? -1.0 : 1.0;
      ctx.strokeStyle = can ? BoardCanvas.INK : "rgba(107, 113, 123, 0.4)";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "butt";
      ctx.lineJoin = "miter";
      ctx.beginPath();
      ctx.moveTo(c[0] - 5 * d, c[1] - 10);
      ctx.lineTo(c[0] + 5 * d, c[1]);
      ctx.lineTo(c[0] - 5 * d, c[1] + 10);
      ctx.stroke();
    }
    // wissen: alleen deze pagina
    const wr = this._buttons["wissen"];
    this._pill(wr, this._hover === "wissen" ? BoardCanvas.HOVER : "#FFFFFF", wr.h * 0.5);
    this._pill_line(wr, BoardCanvas.HAIR);
    this.text(wr.x, center(wr)[1] + 7, "Wis pagina", 19, BoardCanvas.MUTED, "center", wr.w);
  }

  _pill(r: Rect2, c: string, radius: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.roundRect(r.x, r.y, r.w, r.h, Math.floor(radius));
    ctx.fill();
  }

  _pill_line(r: Rect2, c: string): void {
    const ctx = this.ctx;
    ctx.strokeStyle = c;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, Math.floor(r.h * 0.5));
    ctx.stroke();
  }
}
