/**
 * Godot's Input en InputMap, voor zover het spel ze gebruikt: acties met toetsen (de fysieke
 * toets, KeyboardEvent.code, zoals physical_keycode in main.gd _setup_input), de muisknoppen,
 * get_vector en mouse_mode (pointer lock). Gebeurtenissen gaan als InputEvent naar wie ze
 * afhandelt (main_game.ts verdeelt ze zoals _unhandled_input in Godot).
 */

export type InputEvent =
  | { type: "key"; code: string; pressed: boolean; echo: boolean }
  | { type: "mouse_button"; button: number; pressed: boolean }
  | { type: "mouse_motion"; relative_x: number; relative_y: number };

/** main.gd _setup_input: actie -> toetsen. "Mouse2" is de rechtermuisknop. */
const ACTIONS: Record<string, string[]> = {
  move_forward: ["KeyW", "ArrowUp"],
  move_back: ["KeyS", "ArrowDown"],
  move_left: ["KeyA", "ArrowLeft"],
  move_right: ["KeyD", "ArrowRight"],
  sprint: ["ShiftLeft", "ShiftRight"],
  crouch: ["ControlLeft", "ControlRight", "KeyC"],
  jump: ["Space"],
  prone: ["KeyZ", "KeyX"],
  lock: ["KeyL"],
  tool_radar: ["Digit1", "Numpad1"],
  tool_wekker: ["Digit2", "Numpad2"],
  tool_drank: ["Digit3", "Numpad3"],
  interact: ["KeyE"],
  flashlight: ["KeyF"],
  bril: ["KeyG"],
  debug: ["F1"],
  reload_building: ["F2"],
  noclip: ["F3"],
  toggle_style: ["F4"],
  cycle_quality: ["F7"],
  worklight: ["F5"],
  toggle_time: ["F6"],
  restart: ["KeyR"],
  // gluren door de kier van de kast: Q of de rechtermuisknop
  peek: ["KeyQ", "Mouse2"],
  ui_cancel: ["Escape"],
};

/** Toetsen waarvan de browser zelf iets doet (F5 herlaadt, F1 hulp, F3 zoeken, spatie scrollt). */
const SWALLOW = new Set(["F1", "F2", "F3", "F4", "F5", "F6", "F7", "Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"]);

export const MOUSE_MODE_VISIBLE = 0;
export const MOUSE_MODE_CAPTURED = 2;

class InputSingleton {
  private down = new Set<string>();
  /** sterkte van een actie die met action_press half is ingedrukt (VR-stick) */
  private strength = new Map<string, number>();
  /** het canvas dat de muis vastpakt */
  target: HTMLElement | null = null;
  /** wie de gebeurtenissen krijgt (main_game.ts) */
  handler: ((ev: InputEvent) => void) | null = null;
  private wantCapture = false;

  init(target: HTMLElement): void {
    this.target = target;
    addEventListener("keydown", (e) => {
      if (SWALLOW.has(e.code) || (e.ctrlKey && (e.code === "KeyS" || e.code === "KeyD" || e.code === "KeyF"))) e.preventDefault();
      if (!e.repeat) this.down.add(e.code);
      this.handler?.({ type: "key", code: e.code, pressed: true, echo: e.repeat });
    });
    addEventListener("keyup", (e) => {
      this.down.delete(e.code);
      this.handler?.({ type: "key", code: e.code, pressed: false, echo: false });
    });
    addEventListener("mousedown", (e) => {
      this.down.add("Mouse" + e.button);
      this.handler?.({ type: "mouse_button", button: e.button, pressed: true });
    });
    addEventListener("mouseup", (e) => {
      this.down.delete("Mouse" + e.button);
      this.handler?.({ type: "mouse_button", button: e.button, pressed: false });
    });
    addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("mousemove", (e) => {
      if (!document.pointerLockElement) return;
      this.handler?.({ type: "mouse_motion", relative_x: e.movementX, relative_y: e.movementY });
    });
    addEventListener("blur", () => this.down.clear());
  }

  /** Godot: Input.is_action_pressed(actie) */
  is_action_pressed(action: string): boolean {
    const keys = ACTIONS[action];
    if (!keys) return false;
    for (const k of keys) if (this.down.has(k)) return true;
    return false;
  }

  /** Godot: Input.get_action_strength(actie): 1 voor een toets, de sterkte van action_press (VR-stick) */
  get_action_strength(action: string): number {
    const s = this.strength.get(action);
    if (s !== undefined) return s;
    return this.is_action_pressed(action) ? 1 : 0;
  }

  /** Godot: Input.get_vector(neg_x, pos_x, neg_y, pos_y), lengte hooguit 1. Schrijft in out. */
  get_vector(nx: string, px: string, ny: string, py: string, out: { x: number; y: number }): { x: number; y: number } {
    let x = this.get_action_strength(px) - this.get_action_strength(nx);
    let y = this.get_action_strength(py) - this.get_action_strength(ny);
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    out.x = x;
    out.y = y;
    return out;
  }

  /** Godot: Input.action_press / action_release (de VR-besturing, met de sterkte van de stick) */
  action_press(action: string, strength = 1.0): void {
    const k = ACTIONS[action]?.[0];
    if (k) this.down.add(k);
    if (strength < 1.0) this.strength.set(action, strength);
    else this.strength.delete(action);
  }
  action_release(action: string): void {
    for (const k of ACTIONS[action] || []) this.down.delete(k);
    this.strength.delete(action);
  }

  /** Godot: Input.parse_input_event(InputEventAction): een actie indrukken of loslaten alsof de
   *  eerste toets ervan gebruikt werd (VR: knoppen van de controllers). */
  parse_action(action: string, pressed: boolean): void {
    const code = ACTIONS[action]?.[0];
    if (!code) return;
    if (code.startsWith("Mouse")) this.handler?.({ type: "mouse_button", button: Number(code.slice(5)), pressed });
    else this.handler?.({ type: "key", code, pressed, echo: false });
  }

  /** Een toets naar wie de invoer afhandelt sturen (VR: menu's bedienen met de stick). */
  parse_key(code: string, pressed: boolean): void {
    this.handler?.({ type: "key", code, pressed, echo: false });
  }

  get mouse_mode(): number {
    return document.pointerLockElement ? MOUSE_MODE_CAPTURED : MOUSE_MODE_VISIBLE;
  }

  /** Vastpakken lukt alleen na een klik of toets (regels van de browser); anders bij de volgende klik. */
  set mouse_mode(m: number) {
    this.wantCapture = m === MOUSE_MODE_CAPTURED;
    if (this.wantCapture) {
      if (!document.pointerLockElement && this.target) {
        try {
          const p = this.target.requestPointerLock() as unknown as Promise<void> | undefined;
          if (p && typeof p.catch === "function") p.catch(() => undefined);
        } catch {
          /* geen klik vooraf: dan bij de volgende klik */
        }
      }
    } else if (document.pointerLockElement) document.exitPointerLock();
  }
}

export const Input = new InputSingleton();

/** Godot: event.is_action_pressed(actie) (zonder herhaling van een vastgehouden toets) */
export function is_action_pressed(ev: InputEvent, action: string): boolean {
  if (ev.type === "key") return ev.pressed && !ev.echo && (ACTIONS[action] || []).includes(ev.code);
  if (ev.type === "mouse_button") return ev.pressed && (ACTIONS[action] || []).includes("Mouse" + ev.button);
  return false;
}
