import { Signal } from "../engine/core";
import { UiKit } from "./ui_kit";

/** scripts/ui/menu_slider.gd. Dunne schuif: een lijn met een rond knopje. Gekozen regel: knopje in het groen van de nooduitgang. */
export class MenuSlider {
  value_changed = new Signal<[number]>();
  value = 0.5;
  highlight = false;
  el: HTMLDivElement;
  private _track: HTMLElement;
  private _fill: HTMLElement;
  private _knob: HTMLElement;
  private _halo: HTMLElement;
  private _drag = false;

  constructor() {
    this.el = document.createElement("div");
    this.el.className = "hh-slider";
    this._track = document.createElement("i");
    this._track.style.width = "100%";
    this._track.style.background = UiKit.INK_FAINT;
    this._fill = document.createElement("i");
    this._halo = document.createElement("u");
    this._knob = document.createElement("b");
    this.el.append(this._track, this._fill, this._halo, this._knob);
    const at = (e: MouseEvent) => {
      const r = this.el.getBoundingClientRect();
      this.set_value((e.clientX - r.left) / Math.max(1, r.width));
    };
    this.el.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      this._drag = true;
      at(e);
      e.stopPropagation();
    });
    addEventListener("mousemove", (e) => {
      if (this._drag) at(e);
    });
    addEventListener("mouseup", () => (this._drag = false));
    this.queue_redraw();
  }

  set_value(v: number): void {
    this.value = Math.min(1, Math.max(0, v));
    this.queue_redraw();
    this.value_changed.emit(this.value);
  }

  /** Godot: _draw */
  queue_redraw(): void {
    const pct = `${this.value * 100}%`;
    this._fill.style.width = pct;
    this._fill.style.background = this.highlight ? UiKit.INK : UiKit.INK_DIM;
    this._knob.style.left = pct;
    this._knob.style.background = this.highlight ? UiKit.EXIT_GREEN : UiKit.INK_DIM;
    this._halo.style.left = pct;
    this._halo.style.display = this.highlight ? "block" : "none";
  }
}
