import * as THREE from "three";
import { withVolume } from "../render/materials";
import { LabelRec } from "./pack";
import { xfToMatrix } from "./world";

/**
 * Label3D uit Godot: tekst in de wereld (bordjes, posters, het menu van de kantine).
 * Alle vaste teksten worden met de echte fonts op een paar atlasbladen getekend en samen één
 * mesh (één draw call). Losse teksten die veranderen (het schaakbord) krijgen een eigen vlak.
 */
const FONT_FILES: Record<string, string> = {
  "res://assets/fonts/SpecialElite-Regular.ttf": "SpecialElite",
  "res://assets/fonts/Gloock-Regular.ttf": "Gloock",
};

let fontsReady: Promise<void> | null = null;

/** Laadt de fonts van het spel (public/fonts). */
export function loadFonts(base: string): Promise<void> {
  if (fontsReady) return fontsReady;
  const list: Promise<unknown>[] = [];
  for (const [file, family] of Object.entries(FONT_FILES)) {
    const ff = new FontFace(family, `url(${base}${file.split("/").pop()})`);
    list.push(ff.load().then((f) => document.fonts.add(f)).catch(() => undefined));
  }
  fontsReady = Promise.all(list).then(() => undefined);
  return fontsReady;
}

export function cssFont(l: LabelRec): string {
  let fam = "'Open Sans', 'Segoe UI', Arial, sans-serif";
  if (FONT_FILES[l.font]) fam = `'${FONT_FILES[l.font]}', serif`;
  else if (l.font.startsWith("system:")) fam = l.font.slice(7).split(",").map((f) => `'${f}'`).join(", ") + ", serif";
  return `${l.size}px ${fam}`;
}

interface Laid {
  lines: string[];
  w: number;
  h: number;
  lineH: number;
}

const measure = document.createElement("canvas").getContext("2d")!;

/** Regels zoals Godot ze afbreekt: op woorden binnen `width` pixels (autowrap). */
export function layout(l: LabelRec): Laid {
  measure.font = cssFont(l);
  const text = l.uppercase ? l.text.toUpperCase() : l.text;
  const lineH = Math.ceil(l.size * 1.2 + (l.line_spacing || 0));
  const lines: string[] = [];
  for (const para of text.replace(/\r/g, "").split("\n")) {
    if (!l.autowrap || !l.width) {
      lines.push(para);
      continue;
    }
    let cur = "";
    for (const word of para.split(" ")) {
      const next = cur ? cur + " " + word : word;
      if (cur && measure.measureText(next).width > l.width) {
        lines.push(cur);
        cur = word;
      } else cur = next;
    }
    lines.push(cur);
  }
  let w = 0;
  for (const ln of lines) w = Math.max(w, measure.measureText(ln).width);
  if (l.autowrap && l.width) w = Math.max(w, l.width);
  const pad = (l.outline || 0) + 2;
  return { lines, w: Math.ceil(w) + pad * 2, h: lines.length * lineH + pad * 2, lineH };
}

function draw(ctx: CanvasRenderingContext2D, l: LabelRec, lay: Laid, x: number, y: number): void {
  ctx.font = cssFont(l);
  ctx.textBaseline = "middle";
  const pad = (l.outline || 0) + 2;
  ctx.textAlign = l.halign === 0 ? "left" : l.halign === 2 ? "right" : "center";
  const tx = l.halign === 0 ? x + pad : l.halign === 2 ? x + lay.w - pad : x + lay.w / 2;
  lay.lines.forEach((ln, i) => {
    const ty = y + pad + lay.lineH * (i + 0.5);
    if (l.outline > 0) {
      const oc = l.outline_color;
      ctx.strokeStyle = `rgba(${oc[0] * 255},${oc[1] * 255},${oc[2] * 255},${oc[3]})`;
      ctx.lineWidth = l.outline;
      ctx.lineJoin = "round";
      ctx.strokeText(ln, tx, ty);
    }
    ctx.fillStyle = "#fff";
    ctx.fillText(ln, tx, ty);
  });
}

/** Vlak van een label in lokale coördinaten: Godot zet het midden op de oorsprong (uitlijning). */
function quad(l: LabelRec, lay: Laid): [number, number, number, number] {
  const w = lay.w * l.px, h = lay.h * l.px;
  const ox = (l.offset?.[0] || 0) * l.px, oy = (l.offset?.[1] || 0) * l.px;
  // horizontaal: midden; verticaal: valign 0 = boven, 1 = midden, 2 = onder
  const x0 = -w / 2 + ox;
  const y1 = l.valign === 0 ? 0 : l.valign === 2 ? h : h / 2;
  return [x0, y1 - h - oy, x0 + w, y1 - oy];
}

export function labelMaterial(l: LabelRec, map: THREE.Texture): THREE.Material {
  const col = new THREE.Color().setRGB(l.color[0], l.color[1], l.color[2], THREE.SRGBColorSpace);
  const opts = { map, color: col, transparent: true, alphaTest: 0.05, depthWrite: false, side: l.double ? THREE.DoubleSide : THREE.FrontSide, opacity: l.color[3] };
  const m = l.shaded ? new THREE.MeshStandardMaterial({ ...opts, roughness: 0.9 }) : new THREE.MeshBasicMaterial(opts);
  m.polygonOffset = true;
  m.polygonOffsetFactor = -2;
  // een plat vlak: in één keer tekenen. Anders tekent three.js doorzichtig en dubbelzijdig in twee
  // rondes en bouwt het materiaal daarvoor elke keer opnieuw op (elk beeld, per tekst)
  m.forceSinglePass = true;
  return withVolume(m, l.shaded ? "label" : "label_u");
}

/** Alle vaste labels op atlasbladen van 2048 px; geeft de meshes terug (één per blad en kleur/stijl). */
export function buildStaticLabels(labels: LabelRec[]): THREE.Object3D {
  const group = new THREE.Group();
  group.name = "teksten";
  const S = 2048;
  type Item = { l: LabelRec; lay: Laid; x: number; y: number; page: number };
  const items: Item[] = [];
  let page = 0, x = 0, y = 0, rowH = 0;
  // labels die te groot zijn voor een blad worden verkleind getekend
  for (const l of labels) {
    const lay = layout(l);
    if (lay.w > S) {
      const k = S / lay.w;
      l.px /= k;
      l.size = Math.floor(l.size * k);
      l.width *= k;
      l.outline *= k;
      Object.assign(lay, layout(l));
    }
    if (x + lay.w > S) {
      x = 0;
      y += rowH + 2;
      rowH = 0;
    }
    if (y + lay.h > S) {
      page++;
      x = 0;
      y = 0;
      rowH = 0;
    }
    items.push({ l, lay, x, y, page });
    x += lay.w + 2;
    rowH = Math.max(rowH, lay.h);
  }
  const pages: THREE.CanvasTexture[] = [];
  for (let p = 0; p <= page; p++) {
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const ctx = cv.getContext("2d")!;
    for (const it of items) if (it.page === p) draw(ctx, it.l, it.lay, it.x, it.y);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    t.generateMipmaps = true;
    pages.push(t);
  }
  // samenvoegen per blad + materiaal (shaded, dubbelzijdig, dekking); de kleur zit per hoekpunt, dat
  // scheelt een tiental losse tekenopdrachten per beeld
  const col = new THREE.Color();
  const groups = new Map<string, { pos: number[]; col: number[]; nrm: number[]; uv: number[]; idx: number[]; l: LabelRec; page: number }>();
  const m4 = new THREE.Matrix4();
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3();
  for (const it of items) {
    const key = `${it.page}|${it.l.color[3].toFixed(2)}|${it.l.shaded}|${it.l.double}`;
    let g = groups.get(key);
    if (!g) {
      g = { pos: [], col: [], nrm: [], uv: [], idx: [], l: it.l, page: it.page };
      groups.set(key, g);
    }
    xfToMatrix(it.l.xf, m4);
    nm.getNormalMatrix(m4);
    const [x0, y0, x1, y1] = quad(it.l, it.lay);
    col.setRGB(it.l.color[0], it.l.color[1], it.l.color[2], THREE.SRGBColorSpace);
    const u0 = it.x / S, u1 = (it.x + it.lay.w) / S;
    const v1 = 1 - it.y / S, v0 = 1 - (it.y + it.lay.h) / S;
    const base = g.pos.length / 3;
    for (const [px, py, uu, vv] of [[x0, y0, u0, v0], [x1, y0, u1, v0], [x1, y1, u1, v1], [x0, y1, u0, v1]]) {
      v.set(px, py, 0).applyMatrix4(m4);
      g.pos.push(v.x, v.y, v.z);
      g.col.push(col.r, col.g, col.b);
      v.set(0, 0, 1).applyMatrix3(nm).normalize();
      g.nrm.push(v.x, v.y, v.z);
      g.uv.push(uu, vv);
    }
    g.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  for (const g of groups.values()) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(g.pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(g.col, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(g.nrm, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(g.uv, 2));
    geo.setIndex(g.idx);
    const mat = labelMaterial(g.l, pages[g.page]) as THREE.MeshStandardMaterial;
    mat.color.setRGB(1, 1, 1);
    mat.vertexColors = true;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 1;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return group;
}

/**
 * Eén label dat kan veranderen (eigen canvas). set(text) tekent opnieuw.
 * De mesh staat in lokale coördinaten van de knoop waar hij aan hangt.
 */
export class DynamicLabel {
  mesh: THREE.Mesh;
  private canvas = document.createElement("canvas");
  private tex: THREE.CanvasTexture;
  constructor(public rec: LabelRec) {
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), labelMaterial(rec, this.tex));
    this.mesh.renderOrder = 1;
    this.set(rec.text);
  }

  set(text: string, color?: [number, number, number, number]): void {
    this.rec.text = text;
    if (color) {
      this.rec.color = color;
      ((this.mesh.material as THREE.MeshBasicMaterial).color as THREE.Color).setRGB(color[0], color[1], color[2], THREE.SRGBColorSpace);
    }
    const lay = layout(this.rec);
    this.canvas.width = Math.max(1, lay.w);
    this.canvas.height = Math.max(1, lay.h);
    const ctx = this.canvas.getContext("2d")!;
    ctx.clearRect(0, 0, lay.w, lay.h);
    draw(ctx, this.rec, lay, 0, 0);
    this.tex.needsUpdate = true;
    const [x0, y0, x1, y1] = quad(this.rec, lay);
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
    this.mesh.visible = text.length > 0;
  }
}
