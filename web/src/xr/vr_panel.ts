import * as THREE from "three";
import { Input } from "../game/input";

/**
 * scripts/vr/vr_panel.gd. Een plat scherm in de 3D-wereld voor VR: een canvas met 2D erop (HUD,
 * menu, radar), getekend op een rechthoek. In een bril bestaat geen "scherm" om tekst op te zetten.
 * Met point() en click() wordt het bediend met de laserstraal van een hand.
 *
 * In Godot is het een SubViewport waar de echte schermen in hangen. Hier blijven de schermen HTML
 * (src/ui), onzichtbaar boven het canvas; `painter` tekent ze elk beeld na op het canvas, en
 * point/click sturen muisgebeurtenissen naar de HTML-elementen onder de straal.
 */
export class VrPanel extends THREE.Object3D {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  mesh!: THREE.Mesh;
  /** Breedte in meters. */
  width = 1.0;
  px = new THREE.Vector2(1280, 720);
  /** Tekent de inhoud; geeft een korte beschrijving terug (alleen opnieuw uploaden als die verandert). */
  painter: ((ctx: CanvasRenderingContext2D, w: number, h: number) => string) | null = null;
  /** De HTML-pagina (1280 x 720, .hh-stage) die point/click bedienen. */
  stage: HTMLElement | null = null;
  private _mat!: THREE.MeshBasicMaterial;
  private _last_px = new THREE.Vector2(-1, -1);
  private _down = false;
  private _hover: HTMLElement | null = null;
  private _sig = "";

  constructor() {
    super();
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d")!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
  }

  /** priority: hoger komt over lager heen (overlay 100, HUD 110, menu 120). */
  setup(p_px: [number, number], p_width: number, priority: number, see_through_walls = true): void {
    this.px.set(p_px[0], p_px[1]);
    this.width = p_width;
    this.canvas.width = p_px[0];
    this.canvas.height = p_px[1];
    this._mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthTest: !see_through_walls,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(this.width, this.height()), this._mat);
    this.mesh.renderOrder = priority;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.add(this.mesh);
  }

  height(): number {
    return (this.width * this.px.y) / this.px.x;
  }

  set_opacity(a: number): void {
    this._mat.opacity = a;
  }

  /** Inhoud opnieuw tekenen (elk beeld); naar de GPU alleen als er iets veranderde. */
  redraw(): void {
    if (!this.painter || !this.visible) return;
    const sig = this.painter(this.ctx, this.px.x, this.px.y);
    if (sig === this._sig) return;
    this._sig = sig;
    this.texture.needsUpdate = true;
  }

  /** Godot: is_visible_in_tree */
  private _visible_in_tree(): boolean {
    for (let o: THREE.Object3D | null = this; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  /** Waar een straal het scherm raakt, in pixels; (-1, -1) als hij mist. */
  hit(from: THREE.Vector3, dir: THREE.Vector3, out = new THREE.Vector2()): THREE.Vector2 {
    out.set(-1, -1);
    if (!this._visible_in_tree()) return out;
    this.mesh.updateWorldMatrix(true, false);
    const inv = _m.copy(this.mesh.matrixWorld).invert();
    const p0 = _a.copy(from).applyMatrix4(inv);
    const d = _b.copy(dir).transformDirection(inv);
    if (Math.abs(d.z) < 0.0001) return out;
    const t = -p0.z / d.z;
    if (t <= 0.0) return out;
    const h = p0.addScaledVector(d, t);
    const w = this.width;
    const hh = this.height();
    if (Math.abs(h.x) > w * 0.5 || Math.abs(h.y) > hh * 0.5) return out;
    return out.set((h.x / w + 0.5) * this.px.x, (0.5 - h.y / hh) * this.px.y);
  }

  /** Wereldpositie van een pixel (voor de stip van de laserstraal). */
  pixel_to_world(p: THREE.Vector2, out = new THREE.Vector3()): THREE.Vector3 {
    const lx = (p.x / this.px.x - 0.5) * this.width;
    const ly = (0.5 - p.y / this.px.y) * this.height();
    this.mesh.updateWorldMatrix(true, false);
    return out.set(lx, ly, 0.0).applyMatrix4(this.mesh.matrixWorld);
  }

  /** Pixel van het scherm naar een plek op de HTML-pagina (clientX, clientY). */
  private _client(p: THREE.Vector2): { x: number; y: number } | null {
    const st = this.stage;
    if (!st || !st.isConnected) return null;
    const r = st.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    // de pagina is 1280 x 720 (geschaald met transform); het scherm in de ruimte heeft dezelfde verhouding
    return { x: r.left + (p.x / this.px.x) * r.width, y: r.top + (p.y / this.px.y) * r.height };
  }

  /** Het element onder de straal: eerst een schuif, dan een regel van het menu. */
  private _target(c: { x: number; y: number }): HTMLElement | null {
    const st = this.stage;
    if (!st) return null;
    for (const sel of [".hh-slider", ".hh-row"]) {
      for (const el of Array.from(st.querySelectorAll<HTMLElement>(sel))) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && c.x >= r.left && c.x <= r.right && c.y >= r.top && c.y <= r.bottom) return el;
      }
    }
    return null;
  }

  /** De muis van het scherm naar p (pixels) bewegen. */
  point(p: THREE.Vector2): void {
    if (p.x < 0.0) {
      if (this._down) this.click(false);
      this._last_px.copy(p);
      this._hover = null;
      return;
    }
    this._last_px.copy(p);
    const c = this._client(p);
    if (!c) return;
    const el = this._target(c);
    const row = el?.closest<HTMLElement>(".hh-row") ?? null;
    if (row && row !== this._hover) row.dispatchEvent(new MouseEvent("mouseenter", { clientX: c.x, clientY: c.y }));
    this._hover = row;
    // slepen aan een schuif (die luistert op het venster)
    if (this._down) dispatchEvent(new MouseEvent("mousemove", { clientX: c.x, clientY: c.y, buttons: 1 }));
  }

  click(pressed: boolean): void {
    if (this._last_px.x < 0.0 && pressed) return;
    this._down = pressed;
    const c = this._client(this._last_px) ?? { x: 0, y: 0 };
    if (pressed) {
      const el = this._target(c);
      el?.dispatchEvent(new MouseEvent("mousedown", { clientX: c.x, clientY: c.y, button: 0, buttons: 1 }));
    } else {
      dispatchEvent(new MouseEvent("mouseup", { clientX: c.x, clientY: c.y, button: 0 }));
    }
  }

  /** Een toets naar het scherm sturen (menu bedienen met de stick); code zoals KeyboardEvent.code. */
  key(code: string): void {
    Input.parse_key(code, true);
    Input.parse_key(code, false);
  }
}

const _m = new THREE.Matrix4();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
