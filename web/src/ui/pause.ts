import { G, Signal } from "../engine/core";
import type { InputEvent } from "../game/input";
import { MenuList } from "./menu_list";
import { UiKit, ui_styles } from "./ui_kit";

const BASE_H = 720;

/**
 * scripts/ui/pause.gd. Pauzemenu onder Esc: het spel staat stil, het beeld wordt donker en het
 * menu verschijnt in dezelfde stijl als het titelscherm. Verder, Besturing, Naar titelscherm.
 */
export class PauseMenu {
  resumed = new Signal<[]>();
  to_title = new Signal<[]>();

  el: HTMLDivElement;
  private _stage: HTMLDivElement;
  private _menu: MenuList;
  private _controls: HTMLDivElement;
  private _scrim: HTMLDivElement;
  private _page = "main";
  private _onResize = () => this._fit();

  constructor() {
    ui_styles();
    this.el = document.createElement("div");
    this.el.className = "hh-layer";
    this.el.style.zIndex = "20";
    this._scrim = document.createElement("div");
    this._scrim.className = "hh-layer";
    this._scrim.style.background = UiKit.night(0.78);
    this._scrim.style.pointerEvents = "auto";
    this._scrim.style.opacity = "0";
    this.el.appendChild(this._scrim);
    this._stage = document.createElement("div");
    this._stage.className = "hh-stage";
    this.el.appendChild(this._stage);

    const left = 96.0;
    const at = (el: HTMLElement, x: number, y: number) => {
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    };
    const title = UiKit.label("Pauze", UiKit.title_font(), 96, UiKit.INK);
    at(title, left - 2, 150);
    this._stage.appendChild(title);
    const sub = UiKit.label("Het gebouw wacht op je.", UiKit.type_font(), 20, UiKit.INK_DIM);
    at(sub, left + 6, 282);
    this._stage.appendChild(sub);

    const box = document.createElement("div");
    box.style.position = "absolute";
    at(box, left - 14, 350);
    this._stage.appendChild(box);
    this._menu = new MenuList();
    box.appendChild(this._menu.el);
    this._menu.chosen.connect((id) => this._on_chosen(id));
    this._controls = document.createElement("div");
    this._controls.style.display = "none";
    box.appendChild(this._controls);
    const grid = UiKit.controls_grid();
    at(grid, 22, 0);
    this._controls.appendChild(grid);
    const hint = UiKit.label(G.vr?.active ? "Menuknop   verder" : "Esc   verder", UiKit.type_font(), 15, UiKit.INK_FAINT);
    at(hint, left + 8, 676);
    this._stage.appendChild(hint);
  }

  /** Godot: _ready (na add_child) */
  _ready(): void {
    document.body.appendChild(this.el);
    addEventListener("resize", this._onResize);
    this._fit();
    this._show("main");
    this._stage.style.opacity = "0";
    void this.el.offsetWidth;
    this._scrim.style.transition = "opacity .25s linear";
    this._scrim.style.opacity = "1";
    this._stage.style.transition = "opacity .3s linear";
    this._stage.style.opacity = "1";
  }

  /** Godot: queue_free */
  queue_free(): void {
    removeEventListener("resize", this._onResize);
    this.el.remove();
  }

  private _fit(): void {
    this._stage.style.transform = `scale(${innerHeight / BASE_H})`;
  }

  private _show(page: string): void {
    this._page = page;
    this._controls.style.display = page === "controls" ? "" : "none";
    if (page === "main") {
      this._menu.set_position(0, 0);
      this._menu.selected = 0;
      this._menu.set_items([
        { id: "resume", text: "Verder" },
        { id: "controls", text: "Besturing" },
        { id: "title", text: "Naar titelscherm" },
      ]);
    } else {
      this._menu.set_position(0, 196);
      this._menu.selected = 0;
      this._menu.set_items([{ id: "back", text: "Terug" }]);
    }
  }

  private _on_chosen(id: string): void {
    switch (id) {
      case "resume":
        this.resumed.emit();
        break;
      case "controls":
        this._show("controls");
        break;
      case "back":
        this._show("main");
        this._menu.selected = 1;
        this._menu._refresh(true);
        break;
      case "title":
        this.to_title.emit();
        break;
    }
  }

  /** Godot: _unhandled_input (eerst het menu, dan Esc) */
  input(event: InputEvent): void {
    if (this._menu.input(event)) return;
    if (event.type === "key" && event.pressed && !event.echo && event.code === "Escape") {
      if (this._page !== "main") this._on_chosen("back");
      else this.resumed.emit();
    }
  }
}
