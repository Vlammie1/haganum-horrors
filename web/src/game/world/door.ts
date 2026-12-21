import * as THREE from "three";
import { Events, G, Processor, clampf, deg_to_rad, gpos, rad_to_deg, randf, randf_range } from "../../engine/core";
import type { DynBox } from "../../engine/physics";
import type { ObjInstance } from "../../engine/world";
import { Sfx } from "../sfx";
import { SINE_OUT, Tween, add_to_group, boxes_under, index_of, node_of, pos_of, std_mat } from "./common";

/**
 * scripts/world/door.gd. Deur uit building.json. Gewone deuren gaan open met E; een deur met
 * "kickable" trap je in (meerdere trappen, kost stamina, maakt veel lawaai).
 * Een deur met "key" gaat open zodra de speler die sleutel heeft. Een deur met "keys" (lijst)
 * gaat pas open als de speler al die sleutels heeft (uitgangen: alle sleutels van het gebouw).
 * Een uitgang ("exit") leidt naar buiten; ontsnapt ben je pas op straat of door de poort.
 *
 * Op slot doen: met de sleutel van de deur (of de loper) doet de speler met L een gewone deur
 * op slot. Docenten kunnen er dan niet door: ze rammelen aan de klink en lopen om.
 * Het monster ramt de deur na een paar seconden uit de hengsels.
 *   locked_by_player          deur is door de speler op slot gedaan
 *   is_passable_for(teacher)  mag deze docent (of het monster) er nu door?
 *   bash(strength)            het monster ramt de deur; strength in seconden rammen
 *
 * Het monster opent uit zichzelf alleen deuren tussen gangen, hallen en trappenhuizen
 * ("monster_route", gezet door de regie). Een dichte deur naar een lokaal of kamer laat het
 * dicht: het blijft ervoor staan luisteren. Alleen als het je achterna zit of je erachter hoort,
 * ramt het hem open (monster_force). Een deur die je open laat staan, is open.
 *
 * Tijdens het draaien botst het blad niet (je raakte er anders klem achter of tegenaan); het
 * gaat pas weer botsen als er niemand meer in de weg staat.
 *
 * Het blad, het kozijn en het glas komen uit de export (dezelfde meshes als in Godot); hier
 * draait alleen het scharnier, en komen barsten, splinters en losse brokken bij.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

interface Leaf {
  hinge: THREE.Object3D;
  body: THREE.Object3D;
  body_i: number;
  mesh: THREE.Object3D | null;
  size: THREE.Vector3;
  sign: number;
  boxes: DynBox[];
  cracks: THREE.Mesh[];
}

const UP = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _l = new THREE.Vector3();
const _c = new THREE.Vector3();
const _half = new THREE.Vector3();
/** Godot: _leaf_blocked vergroot de vorm van het blad met (0,04, 0, 0,08) m; hier de halve maat. */
const LEAF_GROW = new THREE.Vector3(0.02, 0.0, 0.04);

export class Door implements Processor {
  /** Sleutel die op elke gewone deur past om hem op slot te doen (niet op uitgangen). */
  static readonly MASTER_KEY = "loper";

  id = "";
  label = "Deur";
  locked = false;
  kickable = false;
  kicks_left = 3;
  key_id = "";
  locked_message = "Op slot.";
  /** Uitgang naar buiten (alleen voor de melding; ontsnappen regelt de regie op straat). */
  exit = false;
  /** Alle sleutels die nodig zijn; leeg = alleen key_id. */
  keys_needed: string[] = [];
  _outside_said = false;
  width = 1.0;
  height = 2.15;
  wall_depth = 0.5;
  is_open = false;
  broken = false;
  double = false;
  hinge_sign = -1.0;
  swing = 0;
  locked_by_player = false;
  /** Deur tussen twee looproutes (gang, hal, trappenhuis): het monster mag hem zelf openen. */
  monster_route = false;
  /** Botsing van de bladen staat uit tot niemand er meer in staat. */
  _ghost = false;
  _forcing = false;
  style = "lokaal";
  transom = 0.0;
  arch_niche = false;

  _leaves: Leaf[] = [];
  _hinge!: THREE.Object3D;
  _cooldown = 0.0;
  _busy = false;
  _panel_size = new THREE.Vector3(1, 1, 1);
  _thuds = 0;
  _kicks_total = 4;
  _damage = 0;
  _rattle_cd = 0.0;
  _bash = 0.0;
  _bash_need = 8.0;
  _bash_fx_cd = 0.0;
  _basher: any = null;

  private stop_proc: (() => void) | null = null;

  constructor(public inst: ObjInstance) {
    const v = inst.vars;
    for (const k of ["id", "label", "locked", "kickable", "kicks_left", "key_id", "locked_message", "exit", "width", "height", "wall_depth", "is_open", "broken", "double", "hinge_sign", "swing", "locked_by_player", "style", "transom", "arch_niche", "_kicks_total", "_bash_need", "_outside_said"] as const) {
      if (v[k] !== undefined) (this as any)[k] = v[k];
    }
    this.keys_needed = Array.isArray(v.keys_needed) ? v.keys_needed.map(String) : [];
    for (const l of (v._leaves || []) as any[]) {
      const bi = index_of(inst, l.body);
      this._leaves.push({
        hinge: node_of(inst, l.hinge)!,
        body: node_of(inst, l.body)!,
        body_i: bi,
        mesh: node_of(inst, l.mesh),
        size: new THREE.Vector3(...(l.size as [number, number, number])),
        sign: Number(l.sign),
        boxes: boxes_under(inst, bi),
        cracks: [],
      });
    }
    this._hinge = this._leaves[0]?.hinge ?? inst.root;
    if (this._leaves[0]) this._panel_size.copy(this._leaves[0].size);
  }

  /** Godot: global_position */
  get global_position(): THREE.Vector3 {
    return gpos(this.inst.root);
  }

  /** Godot: global_transform */
  get global_transform(): THREE.Matrix4 {
    this.inst.root.updateWorldMatrix(true, false);
    return this.inst.root.matrixWorld;
  }

  /** Plek van iets in de assen van de deur (Godot: global_transform.affine_inverse() * p). */
  private to_local(p: THREE.Vector3): THREE.Vector3 {
    this.inst.root.updateWorldMatrix(true, false);
    return this.inst.root.worldToLocal(_q.copy(p));
  }

  private sound_pos(): THREE.Vector3 {
    return this.global_position.add(UP);
  }

  // ---------------------------------------------------------------- _process (alleen zolang er iets afloopt)

  private _wake(): void {
    if (!this.stop_proc) this.stop_proc = G.add(this);
  }

  process(delta: number): void {
    if (this._ghost && !this._busy && !this._leaf_blocked()) this._set_solid(true);
    this._cooldown = Math.max(0.0, this._cooldown - delta);
    this._rattle_cd = Math.max(0.0, this._rattle_cd - delta);
    this._bash_fx_cd = Math.max(0.0, this._bash_fx_cd - delta);
    // zonder nieuw rammen zakt de schade langzaam terug (de deur blijft wel beschadigd)
    this._bash = Math.max(0.0, this._bash - delta * 0.15);
    if (this._cooldown <= 0 && this._rattle_cd <= 0 && this._bash_fx_cd <= 0 && this._bash <= 0 && !this._ghost) {
      this.stop_proc?.();
      this.stop_proc = null;
    }
  }

  // ---------------------------------------------------------------- speler

  /** Past de speler een sleutel om deze deur op slot te doen? */
  can_player_lock(player: any): boolean {
    if (this.broken || this.exit || this.kickable || this.locked || !player || typeof player.has_key !== "function") return false;
    return (this.key_id !== "" && player.has_key(this.key_id)) || player.has_key(Door.MASTER_KEY);
  }

  get_prompt(player: any): string {
    if (this.broken) return "";
    if (this.locked_by_player) return "Van het slot halen";
    if (this.locked) {
      if (this._player_can_unlock(player)) return "Ontgrendelen";
      if (this.keys_needed.length) return `Op slot   sleutels ${this._keys_held(player)} van ${this.keys_needed.length}`;
      if (this.kickable) {
        // voortgang: gevulde en lege bolletjes
        const done = this._kicks_total - this.kicks_left;
        return "Intrappen   " + "●".repeat(Math.max(0, done)) + "○".repeat(Math.max(0, this.kicks_left));
      }
      return "Op slot";
    }
    let base = this.is_open ? "Sluiten" : "Openen";
    if (this.can_player_lock(player)) base += "      L   op slot";
    return base;
  }

  interact(player: any): void {
    if (this.broken || this._busy) return;
    if (this.locked_by_player) {
      this.set_player_lock(false);
      return;
    }
    if (this.locked) {
      if (this._player_can_unlock(player)) {
        this.locked = false;
        Sfx.play_at(this, "key", this.sound_pos(), -6.0, 0.8);
        this._swing(true, player);
        this._outside_hint();
        return;
      }
      if (this.keys_needed.length) {
        Sfx.play_at(this, "latch", this.sound_pos(), -4.0, randf_range(0.8, 1.0));
        Events.make_noise(this.global_position, 4.0);
        Events.say(`Op slot. Je hebt alle sleutels nodig: ${this._keys_held(player)} van ${this.keys_needed.length}.`, 2.6);
        return;
      }
      if (this.kickable) this.kick(player);
      else {
        Sfx.play_at(this, "latch", this.sound_pos(), -4.0, randf_range(0.8, 1.0));
        Events.make_noise(this.global_position, 4.0);
        Events.say(this.locked_message, 2.2);
      }
      return;
    }
    this._swing(!this.is_open, player);
    if (this.is_open) this._outside_hint();
  }

  /** Kan de speler deze deur van het slot halen? */
  _player_can_unlock(player: any): boolean {
    if (!player || typeof player.has_key !== "function") return false;
    if (this.keys_needed.length) return this._keys_held(player) >= this.keys_needed.length;
    return this.key_id !== "" && player.has_key(this.key_id);
  }

  _keys_held(player: any): number {
    let n = 0;
    for (const k of this.keys_needed) if (player?.has_key?.(String(k))) n++;
    return n;
  }

  _outside_hint(): void {
    if (this.exit && !this._outside_said) {
      this._outside_said = true;
      Events.say("Buiten. Nu door de poort of de straat op.", 4.0);
    }
  }

  /** L: op slot of van het slot. Staat de deur open, dan gaat hij eerst dicht. */
  async toggle_player_lock(player: any): Promise<void> {
    if (this.broken) return;
    if (this.locked_by_player) {
      this.set_player_lock(false);
      return;
    }
    if (!this.can_player_lock(player)) {
      if (!this.locked && !this.exit && !this.kickable) Events.say("Je hebt geen sleutel van deze deur.", 2.0);
      return;
    }
    if (this.is_open) {
      if (this._busy) return;
      this._swing(false, player);
      await G.timer(0.75);
      if (this.broken || this.is_open) return;
    }
    this.set_player_lock(true);
  }

  set_player_lock(on: boolean): void {
    this.locked_by_player = on;
    // op slot: de bladen blokkeren ook docenten (laag 1); open: alleen de speler (laag 2)
    this._set_solid(!this._ghost);
    Sfx.play_at(this, "key", this.sound_pos(), -4.0, on ? 0.75 : 0.9);
    Events.make_noise(this.global_position, 2.5);
    Events.say(on ? "Deur op slot." : "Deur van het slot.", 1.6);
  }

  // ---------------------------------------------------------------- docenten en monster

  /**
   * Mag deze docent er nu door? Een door de speler op slot gedane deur houdt mensen tegen;
   * het monster ook, tot het de deur eruit heeft geramd.
   */
  is_passable_for(_teacher: any): boolean {
    return this.broken || !this.locked_by_player;
  }

  /**
   * Een docent loopt erdoor: de deur zwaait open en valt later weer dicht.
   * Zit hij op slot (door de speler), dan rammelt een docent aan de klink en ramt het monster.
   */
  async teacher_pass(teacher: any): Promise<void> {
    // een deur die echt op slot zit (de uitgangen) gaat voor niemand open: anders zwaaide hij open
    // zodra het monster erlangs liep, en was je zonder sleutels buiten
    if (this.broken || this._busy || this.is_open || this.locked) return;
    if (this.locked_by_player) {
      const is_monster = teacher != null ? teacher.monster : null;
      if (is_monster != null && Boolean(is_monster)) {
        this._basher = teacher;
        this.bash(0.25);
      } else this._rattle();
      return;
    }
    this._swing(true, teacher);
    await G.timer(2.5);
    if (!this.broken && this.is_open) this._swing(false, teacher);
  }

  /**
   * Het monster wil erdoor (het zit je achterna of hoort je erachter): een paar klappen tegen
   * de deur, dan vliegt hij open. Een deur die je op slot deed, ramt het eruit (bash).
   */
  async monster_force(monster: any): Promise<void> {
    if (this.broken || this.is_open || this._busy || this._forcing || this.locked) return;
    if (this.locked_by_player) {
      this._basher = monster;
      this.bash(0.25);
      return;
    }
    this._forcing = true;
    for (let k = 0; k < 2; k++) {
      Sfx.play_at(this, "kick", this.sound_pos(), 2.0 + k * 3.0, randf_range(0.6, 0.75), 45.0);
      Events.make_noise(this.global_position, 12.0);
      this._jolt(4.0 + k * 3.0);
      await G.timer(randf_range(0.45, 0.7));
      if (this.broken || this.is_open) {
        this._forcing = false;
        return;
      }
    }
    this._forcing = false;
    this._busy = false;
    this._swing(true, monster);
  }

  _rattle(): void {
    if (this._rattle_cd > 0.0) return;
    this._rattle_cd = randf_range(0.9, 1.6);
    this._wake();
    Sfx.play_at(this, "latch", this.sound_pos(), -2.0, randf_range(0.75, 0.95), 25.0);
    this._jolt(1.2);
  }

  /** Het monster ramt de deur. Na in totaal 6 tot 10 seconden rammen vliegt hij eruit. */
  bash(strength: number): void {
    if (this.broken || !this.locked_by_player) return;
    this._bash += strength;
    this._wake();
    if (this._bash_fx_cd <= 0.0) {
      this._bash_fx_cd = randf_range(0.55, 0.9);
      const heavy = clampf(this._bash / this._bash_need, 0.0, 1.0);
      Sfx.play_at(this, "kick", this.sound_pos(), 4.0 + heavy * 4.0, randf_range(0.6, 0.75), 45.0);
      if (heavy > 0.4) Sfx.play_at(this, "crack", this.sound_pos(), -4.0 + heavy * 6.0, randf_range(0.8, 1.0), 35.0);
      Events.make_noise(this.global_position, 18.0);
      this._jolt(3.0 + heavy * 5.0);
      if (heavy > 0.5 && randf() < 0.5) this._add_crack();
    }
    if (this._bash >= this._bash_need) this._break_open(this._basher ?? null);
  }

  /** Draaiing van een scharnier in graden (Godot: rotation_degrees.y). */
  private hinge_tween(tw: Tween, h: THREE.Object3D, to: number, dur: number, ease = SINE_OUT): Tween {
    return tw.tween_property(
      () => rad_to_deg(h.rotation.y),
      (v) => {
        h.rotation.y = deg_to_rad(v);
        this.inst.touch();
      },
      to,
      dur,
      ease,
    );
  }

  /** Het blad schokt even in de sponning. */
  _jolt(deg: number): void {
    for (const leaf of this._leaves) {
      const h = leaf.hinge;
      if (!h.parent) continue;
      const base = rad_to_deg(h.rotation.y);
      const tw = new Tween();
      this.hinge_tween(tw, h, base + deg * leaf.sign, 0.05, (t) => t);
      this.hinge_tween(tw, h, base, 0.12, (t) => t);
    }
  }

  // ---------------------------------------------------------------- botsing van het blad

  /**
   * Bladen wel of niet laten botsen. Uit: de interactiestraal vindt de deur nog wel, want de
   * straal van de speler kijkt ook naar laag 2 en 4; daarom blijft laag 4 (bitmasker 4).
   */
  _set_solid(on: boolean): void {
    this._ghost = !on;
    const layer = on ? (this.locked_by_player ? 1 | 2 : 2) : 4;
    for (const leaf of this._leaves) for (const b of leaf.boxes) b.layer = layer;
    if (this._ghost) this._wake();
  }

  /**
   * Staat de speler (of een docent) in een blad? Dan nog niet laten botsen. Godot vraagt de
   * fysica naar CharacterBody3D's in de vergrote vorm van het blad; hier de capsules van de
   * speler en de docenten tegen de vergrote botsdozen van de bladen.
   */
  _leaf_blocked(): boolean {
    if (!this.inst.root.parent) return false;
    const chars: [THREE.Vector3, number, number, number][] = [];
    const pl = G.player as any;
    if (pl && pl.hidden_in == null && !pl.noclip) {
      const h = Number(pl._shape?.shape?.height ?? 1.75);
      chars.push([pl.position, 0.3, 0.0, h]);
    }
    for (const t of (G.director as any)?.teachers ?? []) {
      if (!t || t.freed) continue;
      chars.push([t.position, 0.32, 0.0, 1.9]);
    }
    for (const leaf of this._leaves) {
      for (const b of leaf.boxes) {
        _half.copy(b.half).add(LEAF_GROW);
        for (const [pos, r, y0, y1] of chars) {
          if (pos.distanceTo(b.center) > b.radius + r + y1 + 0.2) continue;
          // langs de as van de capsule: dichtstbijzijnde punt van de doos binnen de straal?
          for (let y = y0 + r; y <= y1 - r + 1e-4; y += 0.15) {
            _l.set(pos.x, pos.y + y, pos.z).applyMatrix4(b.inv);
            _c.copy(_l).clamp(_q.copy(_half).negate(), _half).applyMatrix4(b.world);
            if (_c.distanceToSquared(_p.set(pos.x, pos.y + y, pos.z)) < r * r) return true;
          }
        }
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- draaien

  _swing(open: boolean, opener: any): void {
    this._busy = true;
    this.is_open = open;
    this._set_solid(false);
    // kant waar het blad naartoe draait: vast ("swing") of van de opener af
    let side = this.swing;
    if (side === 0) {
      side = 1.0;
      const op = pos_of(opener, _p);
      if (op) side = this.to_local(op).z > 0.0 ? 1.0 : -1.0;
    }
    Sfx.play_at(this, open ? "door_open" : "door_close", this.sound_pos(), -6.0, randf_range(0.9, 1.08));
    if (randf() < 0.5) Sfx.play_at(this, "creak", this.sound_pos(), -12.0, randf_range(0.8, 1.0));
    Events.make_noise(this.global_position, 6.0);
    const tw = new Tween().set_parallel(true);
    for (const leaf of this._leaves) {
      // blad naar lokale -z: draai -scharnierkant x 95 graden (en omgekeerd)
      const target = open ? -leaf.sign * 95.0 * side : 0.0;
      this.hinge_tween(tw, leaf.hinge, target, 0.7, SINE_OUT);
    }
    tw.finished(() => (this._busy = false));
  }

  kick(player: any): void {
    if (this._cooldown > 0.0 || this.broken) return;
    if (player && typeof player.use_stamina === "function" && !player.use_stamina(18.0)) {
      Events.say("Even op adem komen.", 1.4);
      return;
    }
    this._cooldown = 0.75;
    this._wake();
    this.kicks_left -= 1;
    this._damage += 1;
    const heavy = 1.0 - this.kicks_left / this._kicks_total;
    Sfx.play_at(this, "kick", this.sound_pos(), 2.0 + heavy * 3.0, randf_range(0.9, 1.05) - heavy * 0.15, 40.0);
    if (this._damage >= 2) Sfx.play_at(this, "crack", this.sound_pos(), -6.0 + heavy * 6.0, randf_range(1.0, 1.3), 30.0);
    Events.make_noise(this.global_position, 25.0);
    if (player && typeof player.shake === "function") player.shake(0.3 + heavy * 0.3);
    this._splinters(player, 6 + this._damage * 6);
    if (this.kicks_left <= 0) {
      this._break_open(player);
      return;
    }
    this._add_crack();
    // deur geeft verder mee in de sponning en veert maar half terug
    let push = 1.0;
    const pp = pos_of(player, _p);
    if (pp) push = this.to_local(pp).z > 0.0 ? -1.0 : 1.0;
    const settle = push * this._damage * 2.2;
    const tw = new Tween();
    this.hinge_tween(tw, this._hinge, settle + push * 5.0, 0.06, (t) => t);
    this.hinge_tween(tw, this._hinge, settle - push * 1.0, 0.1, (t) => t);
    this.hinge_tween(tw, this._hinge, settle, 0.15, (t) => t);
  }

  /** Donkere barst op het deurblad, op een andere plek bij elke trap. */
  _add_crack(): void {
    const m = std_mat([0.04, 0.03, 0.02], 0, 1);
    const leaf = this._leaves[Math.floor(Math.random() * this._leaves.length)];
    if (!leaf || !leaf.body.parent) return;
    const size = leaf.size;
    for (let i = 0; i < 2; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(randf_range(0.25, 0.55), 0.012, size.z + 0.006), m);
      c.position.set(randf_range(-0.25, 0.3) * size.x, randf_range(-0.35, 0.1) * this.height, 0);
      c.rotation.z = randf_range(-1.2, 1.2);
      c.receiveShadow = true;
      leaf.body.add(c);
      leaf.cracks.push(c);
    }
  }

  /** Splinters die van de deur af springen. */
  _splinters(toward_node: any, amount: number): void {
    const toward = new THREE.Vector3(0, 0, -1);
    const tp = pos_of(toward_node, _p);
    const here = this.global_position;
    if (tp) {
      toward.subVectors(tp, here);
      toward.y = 0.0;
      if (toward.lengthSq() > 1e-8) toward.normalize();
    }
    const origin = here.clone().addScaledVector(UP, 1.0).addScaledVector(toward, 0.15);
    new Splinters(origin, toward, amount);
  }

  /** Deur ligt eruit: bladen worden losse brokken. from = wie hem eruit trapte (mag null zijn). */
  _break_open(from: any): void {
    this.broken = true;
    this.locked = false;
    this.locked_by_player = false;
    this.is_open = true;
    Sfx.play_at(this, "crack", this.sound_pos(), 4.0, 0.9, 45.0);
    if (from == null) this._splinters(null, 24);
    for (const leaf of this._leaves) {
      if (!leaf.body.parent) continue;
      // het blad zelf wordt het losse brok (Godot: body weg, RigidBody3D met dezelfde mesh)
      for (const b of leaf.boxes) G.physics.removeBox(b);
      leaf.boxes = [];
      for (const c of leaf.cracks) c.removeFromParent();
      leaf.cracks = [];
      let push = new THREE.Vector3();
      this.inst.root.updateWorldMatrix(true, false);
      push.setFromMatrixColumn(this.inst.root.matrixWorld, 2).negate().normalize();
      const fp = from != null ? pos_of(from, _p) : null;
      if (fp) {
        push = this.global_position.sub(fp);
        push.y = 0.0;
        push.normalize();
      } else if (randf() < 0.5) push.negate();
      new Debris(this, leaf, push.multiplyScalar(70.0).addScaledVector(UP, 10.0));
    }
  }

  /** Godot: body_entered van een brok: hooguit drie keer een plof per deur. */
  _thud(at: THREE.Vector3): void {
    this._thuds += 1;
    if (this._thuds <= 3) Sfx.play_at(this, "thud", at, 0.0, 0.8);
  }
}

// ------------------------------------------------------------------ splinters (CPUParticles3D)

const SPLINTER_GEO = new THREE.BoxGeometry(0.012, 0.012, 0.07);

/**
 * Godot: CPUParticles3D, one_shot, lifetime 1.4, explosiveness 0.95, richting (0, 0.4, -1) na
 * look_at naar de speler, spreiding 55 graden, snelheid 1.2 tot 3.2, zwaartekracht 9.8,
 * draaisnelheid -400 tot 400 graden per seconde. Na 2 s weg.
 */
class Splinters implements Processor {
  mesh: THREE.InstancedMesh;
  pos: THREE.Vector3[] = [];
  vel: THREE.Vector3[] = [];
  rot: THREE.Quaternion[] = [];
  axis: THREE.Vector3[] = [];
  spin: number[] = [];
  delay: number[] = [];
  age = 0;
  stop: () => void;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private one = new THREE.Vector3(1, 1, 1);

  constructor(origin: THREE.Vector3, toward: THREE.Vector3, amount: number) {
    this.mesh = new THREE.InstancedMesh(SPLINTER_GEO, std_mat([0.55, 0.42, 0.28], 0, 1), amount);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    G.scene.add(this.mesh);
    // basis van de zender: -z naar de speler (look_at), y omhoog
    const z = toward.clone().negate();
    const x = new THREE.Vector3().crossVectors(UP, z);
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
    x.normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    const base = new THREE.Vector3(0, 0.4, -1).normalize();
    const dir0 = new THREE.Vector3().addScaledVector(x, base.x).addScaledVector(y, base.y).addScaledVector(z, base.z).normalize();
    const spread = deg_to_rad(55.0);
    const em = new THREE.Matrix4().makeBasis(x, y, z);
    const eq = new THREE.Quaternion().setFromRotationMatrix(em);
    for (let i = 0; i < amount; i++) {
      // willekeurige richting binnen de kegel rond dir0
      const a = Math.random() * Math.PI * 2;
      const t = Math.random() * spread;
      const perp = new THREE.Vector3().crossVectors(dir0, Math.abs(dir0.y) < 0.9 ? UP : new THREE.Vector3(1, 0, 0)).normalize();
      const d = dir0.clone().applyAxisAngle(perp, t).applyAxisAngle(dir0, a);
      this.pos.push(origin.clone());
      this.vel.push(d.multiplyScalar(randf_range(1.2, 3.2)));
      this.rot.push(eq.clone());
      this.axis.push(new THREE.Vector3(randf() - 0.5, randf() - 0.5, randf() - 0.5).normalize());
      this.spin.push(deg_to_rad(randf_range(-400.0, 400.0)));
      // explosiveness 0.95: bijna alles tegelijk
      this.delay.push(Math.random() * 1.4 * 0.05);
    }
    this.update(0);
    this.stop = G.add(this);
  }

  private update(dt: number): void {
    for (let i = 0; i < this.pos.length; i++) {
      const life = this.age - this.delay[i];
      if (life >= 0 && life < 1.4) {
        this.vel[i].y -= 9.8 * dt;
        this.pos[i].addScaledVector(this.vel[i], dt);
        this.rot[i].premultiply(this.q.setFromAxisAngle(this.axis[i], this.spin[i] * dt));
        this.m.compose(this.pos[i], this.rot[i], this.one);
      } else this.m.makeScale(0, 0, 0);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  process(dt: number): void {
    this.age += dt;
    this.update(dt);
    if (this.age >= 2.0) {
      this.stop();
      this.mesh.removeFromParent();
      this.mesh.dispose();
    }
  }
}

// ------------------------------------------------------------------ losse deurbladen (RigidBody3D)

const GRAVITY = 9.8;
const CORNERS: [number, number, number][] = [];
for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) CORNERS.push([sx, sy, sz]);

/**
 * Een losgeslagen deurblad: een doos van 22 kg die valt, kantelt en blijft liggen. Eenvoudige
 * eigen fysica: de hoeken van de doos tegen de vaste wereld (laag 1), met stoten en wrijving.
 * Godot: RigidBody3D in de groep "debris", apply_impulse(push * 70 + omhoog * 10) op 0,6 m boven
 * het midden, en bij de eerste botsingen een plof.
 */
class Debris implements Processor {
  static readonly MASS = 22.0;
  node: THREE.Object3D;
  half: THREE.Vector3;
  pos = new THREE.Vector3();
  quat = new THREE.Quaternion();
  vel = new THREE.Vector3();
  ang = new THREE.Vector3();
  box: DynBox;
  contact = false;
  still = 0;
  stop: () => void;
  private inv_i_body = new THREE.Vector3();
  private rm = new THREE.Matrix4();
  private c = new THREE.Vector3();
  private r = new THREE.Vector3();
  private vr = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private from = new THREE.Vector3();

  constructor(private door: Door, leaf: Leaf, impulse: THREE.Vector3) {
    this.node = leaf.body;
    this.half = leaf.size.clone().multiplyScalar(0.5);
    // los van het scharnier, met dezelfde plek in de wereld
    this.node.updateWorldMatrix(true, false);
    G.scene.attach(this.node);
    this.pos.copy(this.node.position);
    this.quat.copy(this.node.quaternion);
    const m = Debris.MASS;
    const s = leaf.size;
    this.inv_i_body.set(12 / (m * (s.y * s.y + s.z * s.z)), 12 / (m * (s.x * s.x + s.z * s.z)), 12 / (m * (s.x * s.x + s.y * s.y)));
    // valt op de vloer maar houdt niemand tegen (Godot: collision_layer 0, mask 1, zoals de
    // wekker): een blad dat schuin in de deuropening hangt of als drempel op de grond ligt, mag de
    // doorgang nooit afsluiten
    this.box = G.physics.addBox(this.node, new THREE.Matrix4(), this.half.clone(), 0, door);
    add_to_group(this, "debris");
    // apply_impulse(impulse, (0, 0.6, 0))
    this.vel.addScaledVector(impulse, 1 / m);
    this.r.set(0, 0.6, 0);
    this.apply_inv_inertia(this.tmp.crossVectors(this.r, impulse), this.tmp2);
    this.ang.add(this.tmp2);
    this.sync();
    this.stop = G.add(this);
  }

  /** I^-1 * v in de wereld (traagheid van een doos in de assen van het blad). */
  private apply_inv_inertia(v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const qi = this.quat.clone().invert();
    out.copy(v).applyQuaternion(qi);
    out.multiply(this.inv_i_body);
    return out.applyQuaternion(this.quat);
  }

  private sync(): void {
    this.node.position.copy(this.pos);
    this.node.quaternion.copy(this.quat);
    this.node.updateMatrixWorld(true);
    this.door.inst.touch();
  }

  physics_process(dt: number): void {
    // zwaartekracht en een beetje demping (Godot: linear_damp en angular_damp 0,1)
    this.vel.y -= GRAVITY * dt;
    this.vel.multiplyScalar(1 - 0.1 * dt);
    this.ang.multiplyScalar(1 - 0.1 * dt);
    this.pos.addScaledVector(this.vel, dt);
    const w = this.ang.length();
    if (w > 1e-6) {
      const dq = new THREE.Quaternion().setFromAxisAngle(this.tmp.copy(this.ang).divideScalar(w), w * dt);
      this.quat.premultiply(dq).normalize();
    }
    // hoeken tegen de wereld: straal van het midden naar elke hoek
    this.rm.makeRotationFromQuaternion(this.quat);
    let touching = false;
    let impact = 0;
    for (let iter = 0; iter < 2; iter++) {
      for (const [sx, sy, sz] of CORNERS) {
        this.c.set(sx * this.half.x, sy * this.half.y, sz * this.half.z).applyMatrix4(this.rm).add(this.pos);
        const hit = G.physics.raycast(this.from.copy(this.pos), this.c, 1, [this.box]);
        if (!hit) continue;
        touching = true;
        const n = hit.normal;
        if (n.dot(this.tmp.subVectors(this.c, this.pos)) > 0) n.negate();
        const depth = this.tmp.subVectors(this.c, hit.point).dot(n) * -1;
        if (depth > 0) this.pos.addScaledVector(n, depth * 0.5);
        // snelheid van de hoek: v + w x r
        this.r.subVectors(this.c, this.pos);
        this.vr.crossVectors(this.ang, this.r).add(this.vel);
        const vn = this.vr.dot(n);
        if (vn >= 0) continue;
        impact = Math.max(impact, -vn);
        // stoot zonder terugveren (Godot: bounce 0)
        const rxn = this.tmp.crossVectors(this.r, n);
        const k = 1 / Debris.MASS + n.dot(this.tmp2.crossVectors(this.apply_inv_inertia(rxn, new THREE.Vector3()), this.r));
        const j = -vn / k;
        const imp = n.clone().multiplyScalar(j);
        // wrijving (Godot: friction 1): de zijwaartse snelheid van de hoek tegenhouden, tot j
        const vt = this.vr.clone().addScaledVector(n, -vn);
        const vtl = vt.length();
        if (vtl > 1e-5) {
          const jt = Math.min(vtl / k, j * 1.0);
          imp.addScaledVector(vt, -jt / vtl);
        }
        this.vel.addScaledVector(imp, 1 / Debris.MASS);
        this.ang.add(this.apply_inv_inertia(this.tmp.crossVectors(this.r, imp), new THREE.Vector3()));
      }
    }
    if (touching && !this.contact && impact > 0.3) this.door._thud(this.pos.clone());
    this.contact = touching;
    this.sync();
    // stil: niet meer rekenen (Godot laat een RigidBody3D slapen)
    if (this.vel.lengthSq() < 0.0025 && this.ang.lengthSq() < 0.01) this.still += dt;
    else this.still = 0;
    if (this.still > 0.5 || this.pos.y < -50) this.stop();
  }
}
