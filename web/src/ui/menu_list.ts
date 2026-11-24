import { Signal } from "../engine/core";
import type { InputEvent } from "../game/input";
import { MenuSlider } from "./menu_slider";
import { UiKit } from "./ui_kit";

/** Item: {id, text, kind: "button" | "slider" | "choice", value (0 tot 1), options: [..], index} */
export interface MenuItem {
  id: string;
  text: string;
  kind?: "button" | "slider" | "choice";
  value?: number;
  options?: string[];
  index?: number;
}

interface Row {
  root: HTMLDivElement;
  marker: HTMLDivElement;
  label: HTMLDivElement;
  value: MenuSlider | HTMLDivElement | null;
}

/**
 * scripts/ui/menu_list.gd. Menu in de typemachineletter. De gekozen regel krijgt het groene
 * streepje van de nooduitgang en schuift een stukje naar rechts. Pijltjes of W/S kiezen, Enter
 * of spatie bevestigt, links en rechts veranderen een schuif of keuze. De muis werkt ook.
 */
export class MenuList {
  chosen = new Signal<[string]>();
  changed = new Signal<[string, number]>();
  items: MenuItem[] = [];
  selected = 0;
  active = true;
  font_size = 26;
  el: HTMLDivElement;
  private _rows: Row[] = [];

  constructor() {
    this.el = document.createElement("div");
    this.el.className = "hh-menu";
  }

  /** Godot: position (binnen de ouder) */
  set_position(x: number, y: number): void {
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
  }

  set_items(p_items: MenuItem[]): void {
    this.items = p_items;
    for (const r of this._rows) r.root.remove();
    this._rows = [];
    for (let i = 0; i < this.items.length; i++) this._rows.push(this._make_row(i));
    this.selected = Math.min(Math.max(this.selected, 0), Math.max(0, this.items.length - 1));
    this._refresh(true);
  }

  private _make_row(i: number): Row {
    const it = this.items[i];
    const fs = this.font_size;
    const h = fs + 18;
    const root = document.createElement("div");
    root.className = "hh-row";
    root.style.height = `${h}px`;
    this.el.appendChild(root);
    // het groene streepje: een klein, gloeiend bordje zoals een nooduitgang in het donker
    const marker = document.createElement("div");
    marker.className = "hh-marker";
    marker.style.height = `${fs * 0.8}px`;
    marker.style.top = `${(h - fs * 0.8) * 0.5}px`;
    root.appendChild(marker);
    const lab = UiKit.label(it.text ?? "", UiKit.type_font(), fs, UiKit.INK_DIM);
    lab.style.left = "22px";
    lab.style.top = `${(h - fs * 1.35) * 0.5}px`;
    root.appendChild(lab);
    let value: MenuSlider | HTMLDivElement | null = null;
    switch (it.kind ?? "button") {
      case "slider": {
        const s = new MenuSlider();
        s.value = it.value ?? 0.5;
        s.el.style.left = "300px";
        s.el.style.top = `${h * 0.5 - 10}px`;
        s.value_changed.connect((v) => {
          this.items[i].value = v;
          this.changed.emit(it.id ?? "", v);
        });
        root.appendChild(s.el);
        s.queue_redraw();
        value = s;
        break;
      }
      case "choice": {
        const c = UiKit.label("", UiKit.type_font(), fs - 4, UiKit.INK_DIM);
        c.style.left = "300px";
        c.style.top = `${(h - (fs - 4) * 1.35) * 0.5}px`;
        root.appendChild(c);
        value = c;
        break;
      }
    }
    root.addEventListener("mouseenter", () => {
      if (!this.active) return;
      this.selected = i;
      this._refresh();
    });
    root.addEventListener("mousedown", (e) => {
      if (!this.active || e.button !== 0) return;
      this.selected = i;
      const kind = this.items[i].kind ?? "button";
      if (kind === "choice") this._step(1);
      else if (kind === "button") this._choose();
      else this._refresh();
    });
    return { root, marker, label: lab, value };
  }

  _refresh(instant = false): void {
    if (instant) this.el.classList.add("hh-instant");
    for (let i = 0; i < this._rows.length; i++) {
      const r = this._rows[i];
      const on = i === this.selected && this.active;
      r.label.style.left = on ? "34px" : "22px";
      r.marker.style.opacity = on ? "1" : "0";
      r.marker.style.transform = on ? "scaleY(1)" : "scaleY(.3)";
      r.label.style.color = on ? UiKit.INK : UiKit.INK_DIM;
      const it = this.items[i];
      if (r.value instanceof MenuSlider) {
        r.value.highlight = on;
        r.value.queue_redraw();
      } else if (r.value) {
        const opts = it.options ?? [];
        const idx = it.index ?? 0;
        r.value.textContent = opts.map((o, j) => (j === idx ? `[ ${o} ]` : o)).join("   ");
        r.value.style.color = on ? UiKit.INK : UiKit.INK_DIM;
      }
    }
    if (instant) {
      void this.el.offsetWidth;
      this.el.classList.remove("hh-instant");
    }
  }

  /** Godot: _unhandled_input. Geeft true als het menu de toets gebruikte. */
  input(event: InputEvent): boolean {
    if (!this.active || this.items.length === 0 || !this.el.isConnected) return false;
    if (event.type !== "key" || !event.pressed) return false;
    const k = event.code;
    if (k === "ArrowUp" || k === "KeyW") {
      this.selected = (this.selected - 1 + this.items.length) % this.items.length;
      this._refresh();
    } else if (k === "ArrowDown" || k === "KeyS") {
      this.selected = (this.selected + 1) % this.items.length;
      this._refresh();
    } else if (k === "ArrowLeft" || k === "KeyA") {
      this._step(-1);
    } else if (k === "ArrowRight" || k === "KeyD") {
      this._step(1);
    } else if (k === "Enter" || k === "NumpadEnter" || k === "Space") {
      const kind = this.items[this.selected].kind ?? "button";
      if (kind === "choice") this._step(1);
      else if (kind === "button") this._choose();
    } else return false;
    return true;
  }

  private _step(dir: number): void {
    const it = this.items[this.selected];
    switch (it.kind ?? "button") {
      case "slider": {
        const s = this._rows[this.selected].value as MenuSlider;
        s.set_value(Math.min(1, Math.max(0, s.value + 0.05 * dir)));
        break;
      }
      case "choice": {
        const opts = it.options ?? [];
        if (opts.length === 0) return;
        it.index = ((it.index ?? 0) + dir + opts.length) % opts.length;
        this.changed.emit(it.id ?? "", it.index);
        this._refresh();
        break;
      }
    }
  }

  private _choose(): void {
    this.chosen.emit(this.items[this.selected].id ?? "");
  }
}
