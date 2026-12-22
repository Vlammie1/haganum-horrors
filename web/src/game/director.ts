import * as THREE from "three";
import charactersJson from "../../../data/characters.json";
import { AudioStreamPlayer, AudioStreamPlayer3D, type Stream } from "../engine/audio";
import { Events, G, clampf, lerpf, move_toward, randf, randf_range, shuffle } from "../engine/core";
import { NavigationServer3D, nav } from "../engine/nav";
import { DynBox } from "../engine/physics";
import { xfToMatrix } from "../engine/world";
import { mat as stdMat, gcolor, sphereGeo } from "./enemies/shapes";
import { MonsterBody } from "./enemies/monster_body";
import { Tween } from "./world/common";
import { MonsterVoice } from "./enemies/monster_voice";
import { HumanoidModel } from "./enemies/humanoid_model";
import { LEAVE_DIST, State, Teacher, cam_pos, gp, path_crosses } from "./enemies/teacher";
import { BodySounds } from "./body_sounds";
import { Sfx } from "./sfx";
import { PhonePickup, Pickup, ToolPickup, get_nodes_in_group } from "./world";
import { add_to_group } from "./world/common";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * scripts/game/director.gd. Regie van een spelronde: navigatienet, docenten en monster,
 * patrouillepunten door het hele gebouw, intro, straffen (telefoon in beslag en ergens
 * neergelegd), game over, ontsnappen en spanning (hartslag, trillend beeld, zware stappen) als
 * het monster dichtbij komt.
 * Angst (fear, 0..1) groeit al vanaf FEAR_FAR meter, voordat je het monster kunt horen: je hart
 * gaat sneller en harder slaan (BodySounds). Verder laat de regie af en
 * toe een lamp in de buurt aan- of uitspringen, stuurt het monster langs de kast waar je in zit,
 * en bepaalt welke deuren het monster zelf mag openen (Door.monster_route).
 *
 * Verschillen met Godot, alleen waar de browser erom vraagt:
 * - het navigatienet is al gebakken (world.pack); bake_navigation start alleen het berekenen van
 *   de patrouillepunten, verspreid over een paar beelden;
 * - Vector3.INF is hier null;
 * - de bouwer is een dun laagje over de gegevens uit de export (zie builder_from_export).
 */
const CHARACTERS: any[] = (charactersJson as any).characters ?? [];

/** Kamersoorten waar docenten langs lopen; trappenhuizen, tuinen en de examenzolder niet. */
const SKIP_TYPES = ["outdoor", "stairwell", "exam_attic", "garden"];
/** Liefst hier beginnen: open ruimtes zonder tafels in de weg. */
const OPEN_TYPES = ["corridor", "hall", "library", "aula"];
/** Zolang de route bewaakt wordt: geen docent dichterbij dan dit (punten, paden, startplekken). */
const ROUTE_KEEP = 16.0;
const ROUTE_PATH_KEEP = 13.0;
/** Zo lang voor het einde draaien de hekken langzaam dicht. */
export const GATE_CLOSING = 60.0;
/** Hulpmiddelen: elke ronde ergens anders, ver uit elkaar en niet op de examenzolder. */
const TOOL_SET = ["radar", "zaklamp", "wekker", "wekker", "wekker", "drank", "drank", "drank"];
/** Zoveel ms per beeld voor het berekenen van de patrouillepunten (op de achtergrond). */
const PATROL_BUDGET_MS = 3;
/** Vanaf deze afstand (m) begint je hart te bonzen; op FEAR_NEAR is de angst vol. */
export const FEAR_FAR = 45.0;
export const FEAR_NEAR = 5.0;
/** Zo lang (s) moet het monster verder dan CLOSET_FAR (m) van je kast zijn voor het weer eens langskomt. */
export const CLOSET_AWAY = 45.0;
export const CLOSET_FAR = 12.0;
/** Ruimtes waar het monster vrij doorheen loopt: deuren daartussen opent het zelf. */
export const MONSTER_ROUTE_TYPES = ["corridor", "hall", "stairwell", "lockers", "commons", "aula", "canteen", "outdoor", "garden", "exam_attic", "library", ""];

const UP = new THREE.Vector3(0, 1, 0);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;

/** Godot: is_instance_valid */
export function is_instance_valid(o: any): boolean {
  return !!o && !o.freed && !(typeof o.is_queued_for_deletion === "function" && o.is_queued_for_deletion());
}

/** Godot: queue_free op een object van een andere vertaling. */
function free_node(o: any): void {
  if (!o) return;
  if (typeof o.queue_free === "function") o.queue_free();
  else {
    const n: THREE.Object3D | null = o instanceof THREE.Object3D ? o : o.root ?? null;
    n?.parent?.remove(n);
    o.freed = true;
  }
}

/** Godot: global_transform.basis.z van een object van een andere vertaling. */
function basis_z(o: any): THREE.Vector3 {
  const gt = o?.global_transform;
  if (gt instanceof THREE.Matrix4) return new THREE.Vector3().setFromMatrixColumn(gt, 2).normalize();
  const b = gt?.basis?.z;
  if (b instanceof THREE.Vector3) return b.clone();
  const n: THREE.Object3D | null = o instanceof THREE.Object3D ? o : o?.root ?? o?.node ?? null;
  if (!n) return V(0, 0, 1);
  n.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixColumn(n.matrixWorld, 2).normalize();
}

/** Godot: get_tree().reload_current_scene() */
function reload_current_scene(): void {
  if (typeof G.main?.reload_current_scene === "function") G.main.reload_current_scene();
  else location.reload();
}

// ---------------------------------------------------------------- tweens

type Trans = "linear" | "sine" | "back_out";
function ease(t: number, tr: Trans): number {
  if (tr === "sine") return -(Math.cos(Math.PI * t) - 1) / 2;
  if (tr === "back_out") {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }
  return t;
}

/** Godot: tween_method(fn, from, to, duration).set_trans(...): klaar als de belofte afloopt. */
function tween_method(fn: (v: number) => void, from: number, to: number, duration: number, tr: Trans = "linear"): Promise<void> {
  return new Promise((resolve) => {
    let t = 0;
    fn(from);
    const stop = G.add({
      process: (dt) => {
        t += dt;
        const k = Math.min(1, t / duration);
        fn(from + (to - from) * ease(k, tr));
        if (k >= 1) {
          stop();
          resolve();
        }
      },
    });
  });
}

// ---------------------------------------------------------------- de bouwer

/**
 * De scriptvariabelen van BuildingBuilder uit de export (G.extra.builder), met de functies die de
 * regie en de docenten gebruiken. Verwijzingen naar objecten worden pas bij gebruik opgezocht,
 * zodat ze naar de vertaling wijzen (deur, kast, sleutel, poort) zodra die er is.
 */
export function builder_from_export(): any {
  const ex: any = G.extra?.builder ?? {};
  const data: any = G.building ?? {};
  let pickups: any[] | null = null;
  const seats: Record<string, THREE.Matrix4> = {};
  for (const [k, v] of Object.entries(ex.teacher_seats ?? {})) seats[k] = xfToMatrix((v as any).xf);
  const b = {
    data,
    bounds: ex.bounds ?? G.world?.pack?.json?.bounds ?? [],
    teacher_seats: seats,
    teacher_spawns: (ex.teacher_spawns ?? []).map((s: any) => ({ who: s.who, pos: Array.isArray(s.pos) ? V(s.pos[0], s.pos[1], s.pos[2]) : s.pos })),
    get doors(): any[] {
      return (ex.doors ?? []).map((r: any) => G.ref(r)).filter((d: any) => d && is_instance_valid(d));
    },
    get hides(): any[] {
      return (ex.hides ?? []).map((r: any) => G.ref(r)).filter(Boolean);
    },
    get pickups(): any[] {
      if (!pickups) pickups = (ex.pickups ?? []).map((r: any) => G.ref(r)).filter(Boolean);
      return pickups!;
    },
    get lights(): any[] {
      return (ex.lights ?? []).map((r: any) => G.ref(r)).filter(Boolean);
    },
    get gate(): any {
      return ex.gate ? G.ref(ex.gate) : null;
    },
    level_by_id(level_id: string): any {
      for (const level of data.levels ?? []) if (String(level.id ?? "") === level_id) return level;
      return {};
    },
    level_point(level_id: string, xz: number[], y = 0.0): THREE.Vector3 {
      for (const level of data.levels ?? []) if (String(level.id ?? "") === level_id) return V(Number(xz[0]), Number(level.elevation ?? 0) + y, Number(xz[1]));
      return V(Number(xz[0]), y, Number(xz[1]));
    },
    is_indoor(p: THREE.Vector3): boolean {
      for (const level of data.levels ?? []) {
        const e = Number(level.elevation ?? 0);
        if (Math.abs(p.y - e) > 1.6) continue;
        for (const r of level.rooms ?? []) {
          if (String(r.type ?? "") === "outdoor") continue;
          const rc = r.rect ?? [0, 0, 0, 0];
          if (p.x > rc[0] && p.x < rc[0] + rc[2] && p.z > rc[1] && p.z < rc[1] + rc[3]) return true;
        }
      }
      return false;
    },
  };
  return b;
}

export class Director {
  main: any = null;
  player: any = null;
  builder: any = null;
  look: any = null;
  hud: any = null;
  teachers: Teacher[] = [];
  characters: Record<string, any> = {};
  over = false;

  _region: unknown = null;
  _body_sounds!: BodySounds;
  /** Angst door het monster in de buurt (0..1), en inspanning door rennen (0..1). */
  fear = 0.0;
  _exertion = 0.0;
  _blackout_done = false;
  _light_t = 10.0;
  /** Langs je kast: na hoe lang verstoppen, en niet vaker dan om de zoveel seconden. */
  _hidden_t = 0.0;
  _visit_t = 30.0;
  /** Hoe lang het monster al uit de buurt is van de kast waar je in zit. */
  _away_t = 0.0;
  _tension = 0.0;
  _music: Record<string, AudioStreamPlayer> = {};
  _chase = 0.0;
  /** Patrouillepunten (gecontroleerd op het navigatienet), leeg tot het net klaar is. */
  _patrol: any[] = [];
  /** Zolang dit loopt, blijven docenten weg bij de route naar beneden (zolderdeur, grote deur, trappen). */
  _route_guard = 0.0;
  _late_spawned = false;
  _guard_tick = 0.0;
  /** Het monster eet soms een docent op, als de speler het van een afstand kan zien. */
  _eat_cooldown = 150.0;
  _eat_tick = 1.0;
  eating = false;
  /** Verkennen: geen dreiging en geen einde als je naar buiten loopt. */
  explore = false;
  /** Seconden tot de poort dicht is (negatief = de klok loopt niet). Zie start_gate_clock. */
  gate_left = -1.0;
  _gate_said = new Set<number | string>();
  _gate_creak = 0.0;
  _probed = false;

  /** webversie: patrouillepunten die op de achtergrond berekend worden */
  private _patrol_job: Generator<void, any[], void> | null = null;
  /** webversie: botsdozen van de stoelen op de examenzolder (Godot: groep chair_shape) */
  private _chair_shapes: DynBox[] = [];
  /** webversie: zitplekken op de examenzolder (Godot: groep chair_seat) */
  private _chair_seats: THREE.Matrix4[] = [];
  /** webversie: lamp voor het schrikmoment, vooraf in de scène (een nieuwe lamp kost een hapering) */
  private _scare_lamp: THREE.SpotLight | null = null;
  /** webversie: ingedrukte bewegingstoetsen (voor het wachten op WASD in de intro) */
  private _keys = new Set<string>();

  setup(p_main?: any, p_player?: any, p_builder?: any, p_look?: any, p_hud?: any): void {
    this.main = p_main ?? G.main;
    this.player = p_player ?? G.player;
    // eigen laagje over de export (teacher_seats als Matrix4, is_indoor, een vaste lijst pickups)
    void p_builder;
    this.builder = builder_from_export();
    this.look = p_look ?? G.look;
    this.hud = p_hud ?? G.hud;
    for (const c of CHARACTERS) this.characters[String(c.id ?? "")] = c;
    this._body_sounds = new BodySounds();
    this._body_sounds._ready();
    Events.blackout.connect(() => (this._blackout_done = true));
    for (const layer of ["rust", "spanning", "jacht"]) {
      const mp = new AudioStreamPlayer(this._music_stream("muziek_" + layer), -80.0);
      if (mp.stream) mp.play();
      this._music[layer] = mp;
    }
    Events.caught.connect((n, p) => void this._on_caught(n, p));
    Events.escaped.connect(() => void this._on_escaped());
    this.player?.phone_lost?.connect?.(() => Events.say("Je telefoon is in beslag genomen.", 3.0));
    // webversie: modellen alvast laden, stoelen van de examenzolder, lamp voor het schrikmoment
    void HumanoidModel.preload();
    void MonsterBody.preload();
    const regie: any = G.extra?.regie ?? {};
    const holder = new THREE.Object3D();
    for (const c of regie.chair_shapes ?? []) {
      const h = c.half ?? [0.22, 0.45, 0.22];
      this._chair_shapes.push(G.physics.addBox(holder, xfToMatrix(c.xf), V(h[0], h[1], h[2]), Number(c.layer ?? 1)));
    }
    for (const xf of regie.chair_seats ?? []) this._chair_seats.push(xfToMatrix(xf));
    const lamp = new THREE.SpotLight(new THREE.Color().setRGB(0.8, 0.86, 1.0, THREE.SRGBColorSpace), 0, 3.5, THREE.MathUtils.degToRad(28.0), 0.2, 1);
    lamp.castShadow = false;
    G.scene.add(lamp, lamp.target);
    this._scare_lamp = lamp;
    const moveKeys = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
    addEventListener("keydown", (e) => moveKeys.includes(e.code) && this._keys.add(e.code));
    addEventListener("keyup", (e) => this._keys.delete(e.code));
    G.add({ process: (dt) => this._process(dt) });
  }

  // ---------------------------------------------------------------- navigatie en docenten

  /**
   * Godot bakt hier het navigatienet; in de webversie zit het al in world.pack. Wel: het net
   * opbouwen en de patrouillepunten alvast op de achtergrond berekenen.
   */
  bake_navigation(_building_root?: unknown): void {
    const n = nav();
    this._region = n;
    this._patrol_points();
  }

  /** include_late: ook wie pas na de stroomstoring komt (zonder verhaal meteen). */
  spawn_teachers(include_late = true): void {
    this.classify_doors();
    for (const t of this.teachers) if (is_instance_valid(t)) t.queue_free();
    this.teachers = [];
    this._patrol = [];
    this._patrol_job = null;
    this._late_spawned = include_late;
    const placed = new Set<string>();
    const used: THREE.Vector3[] = [];
    // wie een vaste stoel heeft (de schaakdocent): daar gaan zitten
    for (const who in this.characters) {
      const seat = String(this.characters[who].seat ?? "");
      if (seat !== "" && this.builder.teacher_seats[seat]) {
        const xf: THREE.Matrix4 = this.builder.teacher_seats[seat];
        const origin = new THREE.Vector3().setFromMatrixPosition(xf);
        const t = this._spawn(this.characters[who], origin);
        t.global_position = origin;
        t.rotation.y = new THREE.Euler().setFromRotationMatrix(xf, "YXZ").y;
        placed.add(who);
      }
    }
    for (const s of this.builder.teacher_spawns) {
      const who = String(s.who ?? "vos");
      if (this.characters[who]) {
        this._spawn(this.characters[who], s.pos);
        placed.add(who);
      }
    }
    // wie niet op de kaart staat, krijgt een plek op zijn eigen verdieping (zie "home_level")
    for (const who in this.characters) {
      if (placed.has(who)) continue;
      const c = this.characters[who];
      if (String(c.seat ?? "") !== "") continue;
      const start = String(c.start ?? "");
      if (start === "achterdeur" || (start === "na_stroomuitval" && !include_late)) continue;
      const p = this._spawn_spot(c, used);
      if (p) {
        used.push(p);
        this._spawn(c, p);
      }
    }
    this._patrol_points();
  }

  /** Wie pas na de stroomstoring komt (het monster): nu verschijnen, ver weg. */
  spawn_late(): void {
    if (this._late_spawned || this.over || this.explore) return;
    this._late_spawned = true;
    const used: THREE.Vector3[] = [];
    for (const t of this.teachers) if (is_instance_valid(t)) used.push(t.global_position.clone());
    for (const who in this.characters) {
      const c = this.characters[who];
      if (String(c.start ?? "") !== "na_stroomuitval") continue;
      const p = this._spawn_spot(c, used);
      if (p) {
        used.push(p);
        const t = this._spawn(c, p);
        // de eerste keer dat je het vindt, is het een kind bij de muur
        if (t.monster) t._hide_cd = 0.0;
      }
    }
  }

  /** Startplek: op de eigen verdieping, ver van de speler, de route naar beneden en andere docenten. */
  _spawn_spot(def: any, used: THREE.Vector3[]): THREE.Vector3 | null {
    const home_level = String(def.home_level ?? "");
    const pts = this._room_points(false);
    const route = this._route_points();
    const pp = gp(this.player);
    let best: THREE.Vector3 | null = null;
    let best_score = -Infinity;
    for (const pt of pts) {
      const p: THREE.Vector3 = pt.pos;
      let score = 0.0;
      if (String(pt.level) === home_level) score += 40.0;
      if (OPEN_TYPES.includes(String(pt.type))) score += 25.0;
      let far = 999.0;
      for (const r of route) far = Math.min(far, p.distanceTo(r));
      far = Math.min(far, p.distanceTo(pp));
      score += Math.min(far, 30.0) * 1.5;
      let crowd = 999.0;
      for (const u of used) crowd = Math.min(crowd, p.distanceTo(u));
      if (crowd < 10.0) score -= 60.0;
      // nooit beginnen bij de route naar beneden of bij de speler
      if (far < 22.0) score -= 1000.0;
      score += randf() * 8.0;
      if (score > best_score) {
        best_score = score;
        best = p;
      }
    }
    if (!best) return this._default_spot(home_level, String(def.home_room ?? ""));
    return best;
  }

  _spawn(def: any, pos: THREE.Vector3): Teacher {
    const t = new Teacher();
    let home = pos.clone();
    if (String(def.start ?? "") === "achterdeur") {
      const own = this._default_spot(String(def.home_level ?? ""), String(def.home_room ?? ""));
      if (own) home = own;
    }
    t.setup(def, this.player, home);
    G.scene.add(t.node);
    t._ready();
    t.global_position = pos.clone().addScaledVector(UP, 0.1);
    this.teachers.push(t);
    return t;
  }

  _default_spot(level_id: string, room_type: string): THREE.Vector3 | null {
    const level = this.builder.level_by_id(level_id);
    if (!level || !Object.keys(level).length) return null;
    const rooms: any[] = level.rooms ?? [];
    let best: any = null;
    for (const r of rooms) {
      if (room_type === "" || String(r.type ?? "") === room_type) {
        best = r;
        break;
      }
    }
    if (!best && rooms.length) best = rooms[0];
    if (!best) return null;
    const rc = best.rect;
    return V(rc[0] + rc[2] * 0.5, Number(level.elevation ?? 0), rc[1] + rc[3] * 0.5);
  }

  // ---------------------------------------------------------------- patrouille

  /**
   * Punten in kamers en gangen van alle verdiepingen (behalve de examenzolder en afgesloten
   * kamers). Lange gangen krijgen meerdere punten. Met need_nav alleen punten op het navigatienet.
   */
  _room_points(need_nav: boolean): any[] {
    const it = this._room_points_iter(need_nav);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  }

  /** _room_points in stukjes: na elke kamer even terug (zie _patrol_points). */
  *_room_points_iter(need_nav: boolean): Generator<void, any[], void> {
    const out: any[] = [];
    if (!this.builder) return out;
    for (const level of this.builder.data.levels ?? []) {
      const rooms: any[] = level.rooms ?? [];
      let attic = false;
      for (const r of rooms) if (String(r.type ?? "") === "exam_attic") attic = true;
      if (attic) continue;
      const e = Number(level.elevation ?? 0);
      for (const r of rooms) {
        const type = String(r.type ?? "");
        if (SKIP_TYPES.includes(type) || this._room_locked(r, level)) continue;
        const rc = r.rect ?? [0, 0, 0, 0];
        const x0 = Number(rc[0]), z0 = Number(rc[1]), w = Number(rc[2]), d = Number(rc[3]);
        const spots: THREE.Vector2[] = [];
        if (w > 12.0 && w >= d) {
          const n = Math.floor(w / 8.0);
          for (let i = 0; i < n; i++) spots.push(new THREE.Vector2(x0 + (w * (i + 0.5)) / n, z0 + d * 0.5));
        } else if (d > 12.0) {
          const n = Math.floor(d / 8.0);
          for (let i = 0; i < n; i++) spots.push(new THREE.Vector2(x0 + w * 0.5, z0 + (d * (i + 0.5)) / n));
        } else spots.push(new THREE.Vector2(x0 + w * 0.5, z0 + d * 0.5));
        for (const sp of spots) {
          let p: THREE.Vector3 | null = V(sp.x, e + 0.05, sp.y);
          if (need_nav) {
            p = this._floor_spot(sp, e, x0, z0, w, d, this._door_anchors(r, level, e));
            if (!p) continue;
          }
          out.push({ pos: p, level: String(level.id ?? ""), type, room: r, elev: e });
        }
        if (need_nav) yield;
      }
    }
    return out;
  }

  /**
   * Vrij stuk vloer zo dicht mogelijk bij sp, binnen de kamer. In ingerichte lokalen, de
   * mediatheek en de aula staat het midden vol tafels of kasten; dan zoeken we in een raster naar
   * een gangpad. Alleen de vloer telt: tafelbladen en kasten vormen losse eilandjes in het
   * navigatienet die vanaf de vloer niet te bereiken zijn.
   */
  _floor_spot(sp: THREE.Vector2, e: number, x0: number, z0: number, w: number, d: number, anchors: THREE.Vector3[] = []): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let best_d = Infinity;
    const cands: THREE.Vector2[] = [sp];
    const step = 1.0;
    const gx = Math.max(1, Math.floor((w - 1.0) / step));
    const gz = Math.max(1, Math.floor((d - 1.0) / step));
    for (let i = 0; i <= gx; i++) for (let j = 0; j <= gz; j++) cands.push(new THREE.Vector2(x0 + 0.5 + ((w - 1.0) * i) / gx, z0 + 0.5 + ((d - 1.0) * j) / gz));
    const n = nav();
    const offs = [new THREE.Vector2(0.7, 0), new THREE.Vector2(-0.7, 0), new THREE.Vector2(0, 0.7), new THREE.Vector2(0, -0.7)];
    for (const c of cands) {
      const cp = n.map_get_closest_point(V(c.x, e + 0.3, c.y));
      if (Math.abs(cp.y - e) > 0.3 || Math.hypot(cp.x - c.x, cp.z - c.y) > 0.5) continue;
      if (cp.x < x0 || cp.x > x0 + w || cp.z < z0 || cp.z > z0 + d) continue;
      const dd = Math.hypot(cp.x - sp.x, cp.z - sp.y);
      if (dd >= best_d) continue;
      // ruim genoeg om te staan en te draaien: niet in een smal gangpad tussen tafeltjes
      let room_ok = 0;
      for (const off of offs) {
        const q = V(cp.x + off.x, e + 0.3, cp.z + off.y);
        const qp = n.map_get_closest_point(q);
        if (Math.abs(qp.y - e) < 0.3 && Math.hypot(qp.x - q.x, qp.z - q.z) < 0.2) room_ok += 1;
      }
      if (room_ok < 4) continue;
      // bereikbaar vanaf een deur van de kamer, niet in een hokje tussen tafels of kasten
      if (anchors.length) {
        let ok = false;
        for (const a of anchors) {
          const path = n.map_get_path(a, cp, true);
          if (path.length && path[path.length - 1].distanceTo(cp) < 0.6) {
            ok = true;
            break;
          }
        }
        if (!ok) continue;
      }
      best_d = dd;
      best = cp;
      if (c === sp) break;
    }
    return best;
  }

  /** Plekken net binnen de open deuren van een kamer, op het navigatienet. */
  _door_anchors(room: any, level: any, e: number): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    const rc = room.rect ?? [0, 0, 0, 0];
    const x0 = Number(rc[0]), z0 = Number(rc[1]);
    const x1 = x0 + Number(rc[2]), z1 = z0 + Number(rc[3]);
    for (const dd of level.doors ?? []) {
      if (dd.locked && !dd.kickable) continue;
      const at = dd.at ?? [0, 0];
      const x = Number(at[0]), z = Number(at[1]);
      let inside: THREE.Vector2 | null = null;
      if (String(dd.axis ?? "x") === "x") {
        if (x > x0 - 0.2 && x < x1 + 0.2) {
          if (Math.abs(z - z0) < 0.35) inside = new THREE.Vector2(x, z0 + 0.9);
          else if (Math.abs(z - z1) < 0.35) inside = new THREE.Vector2(x, z1 - 0.9);
        }
      } else if (z > z0 - 0.2 && z < z1 + 0.2) {
        if (Math.abs(x - x0) < 0.35) inside = new THREE.Vector2(x0 + 0.9, z);
        else if (Math.abs(x - x1) < 0.35) inside = new THREE.Vector2(x1 - 0.9, z);
      }
      if (!inside) continue;
      const cp = nav().map_get_closest_point(V(inside.x, e + 0.3, inside.y));
      if (Math.abs(cp.y - e) < 0.3 && Math.hypot(cp.x - inside.x, cp.z - inside.y) < 1.0) out.push(cp);
    }
    return out;
  }

  /** Een kamer die alleen afgesloten deuren heeft (zoals de berging achter de achterdeur). */
  _room_locked(room: any, level: any): boolean {
    const rc = room.rect ?? [0, 0, 0, 0];
    const x0 = Number(rc[0]), z0 = Number(rc[1]);
    const x1 = x0 + Number(rc[2]), z1 = z0 + Number(rc[3]);
    let locked = 0;
    let open = 0;
    for (const dd of level.doors ?? []) {
      const at = dd.at ?? [0, 0];
      const x = Number(at[0]), z = Number(at[1]);
      let on_edge: boolean;
      if (String(dd.axis ?? "x") === "x") on_edge = (Math.abs(z - z0) < 0.35 || Math.abs(z - z1) < 0.35) && x > x0 - 0.2 && x < x1 + 0.2;
      else on_edge = (Math.abs(x - x0) < 0.35 || Math.abs(x - x1) < 0.35) && z > z0 - 0.2 && z < z1 + 0.2;
      if (!on_edge) continue;
      if (dd.locked && !dd.kickable) locked += 1;
      else open += 1;
    }
    return locked > 0 && open === 0;
  }

  /**
   * Godot rekent de punten uit bij de eerste vraag. Hier op de achtergrond, een paar ms per
   * beeld (zie _process); tot ze klaar zijn is de lijst leeg en kiezen docenten zelf een plek.
   */
  _patrol_points(): any[] {
    if (!this._patrol.length && !this._patrol_job && this.player && NavigationServer3D.map_get_iteration_id() > 0) {
      this._patrol_job = this._room_points_iter(true);
    }
    return this._patrol;
  }

  /** Een stukje van de patrouillepunten verder rekenen. */
  private _patrol_step(): void {
    if (!this._patrol_job) return;
    const t0 = performance.now();
    for (;;) {
      const r = this._patrol_job.next();
      if (r.done) {
        this._patrol = r.value;
        this._patrol_job = null;
        this._nav_probe();
        return;
      }
      if (performance.now() - t0 > PATROL_BUDGET_MS) return;
    }
  }

  /** Punten op de route van de zolder naar beneden: zolderdeur, grote deur, trappen, startplek. */
  _route_points(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    if (!this.builder) return out;
    const anchors: THREE.Vector2[] = [];
    for (const d of this.builder.doors) {
      if (is_instance_valid(d) && (d.kickable || String(d.id ?? "").includes("grote_deur"))) {
        const p = gp(d);
        out.push(p);
        anchors.push(new THREE.Vector2(p.x, p.z));
      }
    }
    for (const st of this.builder.data.stairs ?? []) {
      const rc = st.rect ?? [0, 0, 0, 0];
      const c = new THREE.Vector2(rc[0] + rc[2] * 0.5, rc[1] + rc[3] * 0.5);
      // alleen de trappen van de route (wenteltrap en grote trap), niet de andere trappenhuizen
      let on_route = false;
      for (const a of anchors) if (a.distanceTo(c) < 20.0) on_route = true;
      if (!on_route) continue;
      for (const lv of [String(st.level ?? ""), String(st.to ?? "")]) {
        const level = this.builder.level_by_id(lv);
        if (level && Object.keys(level).length) out.push(V(c.x, Number(level.elevation ?? 0), c.y));
      }
    }
    return out;
  }

  _near_route(p: THREE.Vector3, route: THREE.Vector3[], radius: number): boolean {
    for (const r of route) if (p.distanceTo(r) < radius) return true;
    return false;
  }

  /**
   * Volgende patrouillepunt: meestal op de eigen verdieping, soms elders (dan via de trap).
   * Het monster zwerft door het hele gebouw. Alleen punten die echt bereikbaar zijn, en zolang
   * de route bewaakt wordt geen punt (of pad) in de buurt van de route.
   */
  patrol_target(t: Teacher): THREE.Vector3 | null {
    const pts = this._patrol_points();
    if (!pts.length) return null;
    const route = this.route_guarded(t) ? this._route_points() : [];
    const options: THREE.Vector3[] = [];
    const own: THREE.Vector3[] = [];
    // net ergens gezocht: alleen punten die daar echt vandaan liggen
    const leaving = t.monster && t._leave_t > 0.0;
    for (const pt of pts) {
      const p: THREE.Vector3 = pt.pos;
      if (p.distanceTo(t.global_position) < 6.0) continue;
      if (leaving && p.distanceTo(t._leave_from) < LEAVE_DIST) continue;
      if (route.length && this._near_route(p, route, ROUTE_KEEP)) continue;
      options.push(p);
      if (Math.abs(p.y - t.home.y) < 1.5) own.push(p);
    }
    shuffle(options);
    shuffle(own);
    // het monster komt een dichte kamer niet in: eerst de gangen, hallen en zalen proberen, dan de
    // kamers (waarvan de deur misschien openstaat). Anders vond het vaak niets en bleef het staan.
    if (t.monster) {
      const halls = options.filter((p) => MONSTER_ROUTE_TYPES.includes(this.room_type_at(p)));
      const rooms = options.filter((p) => !halls.includes(p));
      const few = rooms.splice(0, randf() < 0.4 ? 4 : 0);
      options.splice(0, options.length, ...few, ...halls, ...rooms);
    }
    const first = !t.monster && own.length && randf() < 0.7 ? own : options;
    for (const list of [first, options]) {
      let tried = 0;
      for (const p of list) {
        if (this._reachable(t.global_position, p, route, t.monster)) return p;
        tried += 1;
        if (tried >= (t.monster ? 14 : 8)) break;
      }
    }
    return null;
  }

  /** Een punt ver van de speler (om weg te lopen na een straf of een opgegeven jacht). */
  far_point(t: Teacher, min_dist: number): THREE.Vector3 | null {
    const pts = this._patrol_points();
    if (!pts.length) return null;
    const route = this.route_guarded(t) ? this._route_points() : [];
    const pp = gp(this.player);
    const options: THREE.Vector3[] = [];
    const others: THREE.Vector3[] = [];
    for (const pt of pts) {
      const p: THREE.Vector3 = pt.pos;
      if (route.length && this._near_route(p, route, ROUTE_KEEP)) continue;
      if (p.distanceTo(t.global_position) < 4.0) continue;
      if (p.distanceTo(pp) >= min_dist) options.push(p);
      else others.push(p);
    }
    shuffle(options);
    // als niets ver genoeg is: het verste punt dat bereikbaar is
    others.sort((a, b) => b.distanceTo(pp) - a.distanceTo(pp));
    let tried = 0;
    for (const p of [...options, ...others]) {
      if (this._reachable(t.global_position, p, route, t.monster)) return p;
      tried += 1;
      if (tried >= 14) break;
    }
    // geen patrouillepunt bereikbaar: een willekeurige plek op het net, of gewoon van de speler af
    const n = nav();
    for (let i = 0; i < 16; i++) {
      const p = n.map_get_random_point(1, false);
      if (p.distanceTo(pp) >= min_dist * 0.6 && this._reachable(t.global_position, p, route)) return p;
    }
    const away = t.global_position.clone().sub(pp);
    away.y = 0.0;
    if (away.length() < 0.1) away.copy(t.global_transform.basis.z.negate());
    return n.map_get_closest_point(t.global_position.clone().addScaledVector(away.normalize(), 14.0));
  }

  /**
   * Is p over het navigatienet te bereiken, en (met route) zonder langs de route te lopen?
   * Voor het monster (closed_doors): niet door een dichte deur die het niet zelf opent.
   */
  _reachable(from: THREE.Vector3, p: THREE.Vector3, route: THREE.Vector3[], closed_doors = false): boolean {
    const path = nav().map_get_path(from, p, true);
    if (!path.length || path[path.length - 1].distanceTo(p) > 1.2) return false;
    if (closed_doors && this.path_door(path) != null) return false;
    if (route.length) {
      for (const q of path) {
        if (this._near_route(q, route, ROUTE_PATH_KEEP)) {
          // het eerste stukje mag: wie er al staat, moet er nog wel uit kunnen lopen
          if (q.distanceTo(from) > 3.0) return false;
        }
      }
    }
    return true;
  }

  /**
   * Moet deze docent nu wegblijven van de route? De docent uit de achterdeur hoort bij het
   * verhaal en mag de zolder wel in.
   */
  route_guarded(t: Teacher): boolean {
    return this._route_guard > 0.0 && !t.has_meta("achterdeur");
  }

  /** Een geluid op de bewaakte route telt niet voor docenten (anders lopen ze erheen). */
  route_protected(t: Teacher, pos: THREE.Vector3): boolean {
    return this.route_guarded(t) && this._near_route(pos, this._route_points(), ROUTE_KEEP);
  }

  /** De route naar beneden een tijd vrijhouden: wie er in de buurt is, loopt weg. */
  guard_route(seconds: number): void {
    this._route_guard = seconds;
    this._enforce_route();
  }

  /** Wie te dicht bij de route komt of erheen op weg is, krijgt een ander doel. */
  _enforce_route(): void {
    const route = this._route_points();
    for (const t of this.teachers) {
      if (!is_instance_valid(t) || !this.route_guarded(t)) continue;
      if (t.state === State.CHASE || t.state === State.SCRIPTED) continue;
      const heading_in = t._has_target && this._near_route(t._target, route, ROUTE_KEEP);
      if (heading_in || this._near_route(t.global_position, route, ROUTE_KEEP)) {
        const p = this.patrol_target(t);
        if (p) {
          t.state = State.PATROL;
          t.go_to(p);
        }
      }
    }
  }

  // ---------------------------------------------------------------- deuren voor het monster

  /**
   * Bepaalt per deur of hij tussen twee looproutes zit (gang, hal, trappenhuis). Zo'n deur
   * opent het monster zelf; een deur naar een lokaal of kamer niet (zie Teacher._monster_at_door).
   */
  classify_doors(): void {
    const sides: { d: any; a: any; b: any }[] = [];
    // per kamer: welke looproutes liggen er aan de andere kant van de deuren (niet op slot)?
    const through = new Map<any, Set<any>>();
    const is_route = (r: any) => MONSTER_ROUTE_TYPES.includes(String(r?.type ?? ""));
    for (const d of this.builder.doors) {
      if (!is_instance_valid(d)) continue;
      const n = basis_z(d);
      const p = gp(d).addScaledVector(UP, 0.5);
      const a = this.room_at(p.clone().addScaledVector(n, 0.8));
      const b = this.room_at(p.clone().addScaledVector(n, -0.8));
      sides.push({ d, a, b });
      if (d.locked) continue;
      for (const [room, other] of [[a, b], [b, a]]) {
        if (!room || !other || is_route(room) || !is_route(other)) continue;
        if (!through.has(room)) through.set(room, new Set());
        through.get(room)!.add(other);
      }
    }
    // een kamer waar je doorheen loopt van de ene looproute naar de andere telt ook als route:
    // anders zat het monster de hele ronde opgesloten in een hoek van de begane grond
    const ok = (r: any) => is_route(r) || (through.get(r)?.size ?? 0) >= 2;
    for (const { d, a, b } of sides) d.monster_route = ok(a) && ok(b);
  }

  /** Soort ruimte op dit punt ("" buiten het gebouw). */
  room_type_at(p: THREE.Vector3): string {
    return String(this.room_at(p)?.type ?? "");
  }

  /** De ruimte (uit data/building.json) op dit punt, of null. */
  room_at(p: THREE.Vector3): any {
    for (const level of this.builder.data.levels ?? []) {
      const e = Number(level.elevation ?? 0.0);
      const h = Number(level.height ?? 4.0);
      if (p.y < e - 0.3 || p.y > e + h) continue;
      for (const r of level.rooms ?? []) {
        const rc = r.rect ?? [0, 0, 0, 0];
        if (p.x > Number(rc[0]) && p.x < Number(rc[0]) + Number(rc[2]) && p.z > Number(rc[1]) && p.z < Number(rc[1]) + Number(rc[3])) return r;
      }
    }
    return null;
  }

  /**
   * Staat iemand op from in een lokaal of kamer waar deze deur de uitgang van is? Een kamer uit
   * mag het monster altijd: anders zat het opgesloten bij jou (en je kast) zodra de deur dichtviel.
   * Een deur die jij op slot deed telt niet mee.
   */
  door_out(from: THREE.Vector3, d: any): boolean {
    if (d.locked_by_player || d.locked) return false;
    const room = this.room_at(from.clone().addScaledVector(UP, 0.5));
    if (!room || MONSTER_ROUTE_TYPES.includes(String(room.type ?? ""))) return false;
    const n = basis_z(d);
    const p = gp(d).addScaledVector(UP, 0.5);
    return this.room_at(p.clone().addScaledVector(n, 0.8)) === room || this.room_at(p.addScaledVector(n, -0.8)) === room;
  }

  /** De eerste dichte deur op dit pad die het monster niet zelf opent (of null). */
  path_door(path: THREE.Vector3[]): any {
    if (path.length < 2) return null;
    const box = new THREE.Box3().setFromPoints(path).expandByScalar(1.0);
    for (const d of this.builder.doors) {
      if (!is_instance_valid(d) || d.is_open || d.broken || (d.monster_route && !d.locked)) continue;
      if (!box.containsPoint(gp(d).addScaledVector(UP, 0.3)) || !path_crosses(path, d)) continue;
      if (!this.door_out(path[0], d)) return d;
    }
    return null;
  }

  _monster(): Teacher | null {
    for (const t of this.teachers) if (is_instance_valid(t) && t.monster) return t;
    return null;
  }

  /**
   * Zit je lang in een kast, dan komt het monster heel soms langs: niet omdat het weet dat je er
   * bent, maar omdat het rondzwerft. Het snuift even en loopt verder; houd je stil. Pas als het
   * al een tijd (CLOSET_AWAY) echt uit de buurt was: vlak na een jacht ging het anders meteen
   * weer terug naar je kast en leek het daar te blijven hangen.
   */
  _closet_visits(delta: number): void {
    const player = this.player;
    if (this.over || this.explore || player.hidden_in == null) {
      this._hidden_t = 0.0;
      this._away_t = 0.0;
      return;
    }
    this._hidden_t += delta;
    this._visit_t -= delta;
    const m = this._monster();
    if (!m) return;
    this._away_t = m.global_position.distanceTo(gp(player)) > CLOSET_FAR ? this._away_t + delta : 0.0;
    if (this._visit_t > 0.0 || this._away_t < CLOSET_AWAY || m.state !== State.PATROL) return;
    this._visit_t = randf_range(80.0, 140.0);
    const spot = player.hidden_in;
    const ang = randf() * TAU;
    const p = nav().map_get_closest_point(spot.exit_position().add(V(Math.cos(ang), 0, Math.sin(ang)).multiplyScalar(randf_range(2.0, 3.5))));
    if (p.lengthSq() === 0 || !this._reachable(m.global_position, p, [], true)) return;
    console.log("REGIE: het monster komt langs de kast");
    m.visit(p);
  }

  // ---------------------------------------------------------------- lampen

  /**
   * Af en toe springt een lamp in de buurt aan of uit. Voor de stroomstoring valt er soms een
   * even uit; daarna springt soms een dode lamp sputterend aan en valt weer uit. Hoe banger je
   * bent (het monster dichtbij), hoe vaker.
   */
  _light_events(delta: number): void {
    const player = this.player;
    if (this.over || this.explore || player.frozen) return;
    this._light_t -= delta * (1.0 + this.fear * 2.0);
    if (this._light_t > 0.0) return;
    this._light_t = randf_range(8.0, 20.0);
    const pp = gp(player);
    const cands: any[] = [];
    for (const l of this.builder.lights) {
      if (!l) continue;
      const lp: THREE.Vector3 = l.global_position;
      const d = lp.distanceTo(pp);
      if (d < 3.5 || d > 24.0 || Math.abs(lp.y - pp.y) > 4.5) continue;
      if (this._blackout_done) {
        if (l.state === "dead" && l.group_tag === "blackout" && !l.flaring()) cands.push(l);
      } else if (l.is_lit() && l.state !== "dead") cands.push(l);
    }
    if (!cands.length) return;
    // liefst een lamp die je kunt zien (in dezelfde ruimte of door een deuropening)
    shuffle(cands);
    let lamp = cands[0];
    const eye = cam_pos(player);
    for (let k = 0; k < Math.min(cands.length, 10); k++) {
      const l = cands[k];
      if (!G.physics.raycast(l.global_position.clone().addScaledVector(UP, -0.3), eye, 1)) {
        lamp = l;
        break;
      }
    }
    if (this._blackout_done) lamp.flare(randf_range(3.0, 14.0));
    else lamp.outage(randf_range(0.6, 4.0));
  }

  /** Alle docenten en het monster weg (verkennen: het gebouw zonder dreiging). */
  clear_teachers(): void {
    for (const t of this.teachers) if (is_instance_valid(t)) t.queue_free();
    this.teachers = [];
    this._late_spawned = true;
    this._route_guard = 0.0;
  }

  /**
   * Hulpmiddelen willekeurig door het gebouw: op tafels in lokalen, in de mediatheek, op de
   * vloer van een gang. Elke ronde ergens anders, ver uit elkaar en niet op de examenzolder.
   */
  spread_tools(): void {
    for (const n of get_nodes_in_group("tool_pickup")) free_node(n);
    const pts = shuffle(this._room_points(false));
    const placed: THREE.Vector3[] = [];
    const rooms_used: any[] = [];
    const start = gp(this.player);
    for (const kind of TOOL_SET) {
      for (const pt of pts) {
        const p: THREE.Vector3 = pt.pos;
        if (p.distanceTo(start) < 15.0) continue;
        let crowded = false;
        for (const q of placed) if (q.distanceTo(p) < 14.0) crowded = true;
        if (crowded || rooms_used.includes(pt.room) || !this._room_reachable(pt.room, Number(pt.elev))) continue;
        const spot = this._surface_in_room(pt.room, Number(pt.elev));
        if (!spot) continue;
        ToolPickup.spawn(kind, spot);
        placed.push(spot);
        rooms_used.push(pt.room);
        console.log(`HULPMIDDEL: ${kind} in ${Director.room_label(pt.room)} (${spot.toArray().map(Math.round).join(", ")})`);
        break;
      }
    }
  }

  /** Het monster hoorde iets uit een kast en rukt hem open. Zit de speler erin: einde. */
  async monster_open_closet(m: Teacher, spot: any): Promise<void> {
    if (this.over || this.eating || !is_instance_valid(m) || !is_instance_valid(spot)) return;
    m.state = State.SCRIPTED;
    m._has_target = false;
    m.velocity.set(0, 0, 0);
    const to = gp(spot).sub(m.global_position);
    to.y = 0.0;
    if (to.length() > 0.05) m.rotation.y = Math.atan2(-to.x, -to.z);
    const body = m._body instanceof MonsterBody ? m._body : null;
    if (body) body.agitated = 0.0;
    // het rukt de kast niet meteen open: het fluistert, legt een hand om de deur en duwt hem langzaam
    // open. Tot die tijd kun je er nog uit.
    if (m._voice) {
      m._voice.may_mimic = false;
      m._voice.say("nablijver_gezien", 0.0, 24.0);
    }
    await G.timer(1.7);
    if (this.over || !is_instance_valid(m) || !is_instance_valid(spot)) return;
    if (body) {
      new Tween().tween_property(() => body.reach, (v) => (body.reach = v), 1.0, 0.8);
      if (this.player.hidden_in === spot) body.face_target = new THREE.Vector3().setFromMatrixPosition((this.player.camera ?? G.camera).matrixWorld);
    }
    await spot.creep_open(2.4);
    if (!is_instance_valid(m) || !is_instance_valid(spot)) return;
    if (body) {
      body.reach = 0.0;
      body.face_target = null;
    }
    if (this.over) return;
    spot.rip_open();
    if (body) body.agitated = 1.0;
    body?.open_jaw(1.2);
    if (this.player.hidden_in === spot) {
      Events.caught.emit(m.display_name, "catch");
      return;
    }
    // leeg: het grauwt en zoekt verder
    m._voice?.growl();
    await G.timer(1.4);
    if (is_instance_valid(m) && m.state === State.SCRIPTED) {
      m.release(State.INVESTIGATE);
      m._wait = 2.0;
    }
  }

  teacher(id: string): Teacher | null {
    for (const t of this.teachers) if (is_instance_valid(t) && t.id === id) return t;
    return null;
  }

  // ---------------------------------------------------------------- intro

  /** Godot: Input.is_action_pressed voor lopen (vooruit, achteruit, links, rechts). */
  private _moving_pressed(): boolean {
    if (this._keys.size) return true;
    const pl = this.player;
    if (typeof pl?.move_input === "function") {
      const v = pl.move_input();
      if (v && (Math.abs(v.x) > 0.1 || Math.abs(v.y) > 0.1)) return true;
    }
    for (const gpd of navigator.getGamepads?.() ?? []) {
      if (gpd && (Math.abs(gpd.axes[0] ?? 0) > 0.4 || Math.abs(gpd.axes[1] ?? 0) > 0.4)) return true;
    }
    return false;
  }

  /**
   * Je zit op een stoel en wordt wakker, in kleur. Je kunt vrij rondlopen. Kort nadat je de
   * zolderdeur hebt ingetrapt gaat het licht flikkeren en valt het uit. Later komt er een docent
   * door de achterdeur.
   */
  async intro(): Promise<void> {
    const player = this.player;
    const hud = this.hud;
    const settings: any = G.settings ?? {};
    if (this.look) {
      this.look.bril = false;
      this.look.bril_owned = false;
      this.look.apply?.();
    }
    // tot na het intrappen blijven docenten weg bij de route naar beneden
    this._route_guard = 1e9;
    this._sit_at_nearest_chair();
    player.frozen = true;
    if (player.head) player.head.position.y = 1.12;
    player.look_at_yaw_pitch(THREE.MathUtils.radToDeg(player.rotation.y), -38.0);
    hud.set_fade(1.0);
    hud.fade_to(0.0);
    hud.set_eyelids(0.0);
    await G.timer(1.2);
    // knipperend wakker worden, daarna komt het hoofd langzaam omhoog
    const lids = (v: number) => hud.set_eyelids(v);
    await tween_method(lids, 0.0, 0.45, 1.4);
    await tween_method(lids, 0.45, 0.05, 0.35);
    await G.timer(0.5);
    await tween_method(lids, 0.05, 1.0, 1.6);
    const lift = tween_method((p) => player.look_at_yaw_pitch(THREE.MathUtils.radToDeg(player.rotation.y), p), -38.0, 0.0, 2.2, "sine");
    Events.say("Je bent in slaap gevallen tijdens het nablijven.", 4.0);
    await lift;
    Events.say("WASD om op te staan.", 3.0);
    while (!this._moving_pressed()) {
      await G.frame();
      if (this.over) return;
    }
    player.frozen = false;
    void this._release_chairs();
    await G.timer(1.5);
    // wat je moet doen: de vier sleutels, de poort, de tijd (je kunt intussen rondlopen)
    hud.show_briefing(Math.round(Number(G.settings.gate_closes_after ?? 1500.0) / 60.0));
    hud.set_keys_visible(true);
    await new Promise<void>((resolve) => {
      const done = () => {
        hud.briefing_closed.disconnect(done);
        resolve();
      };
      hud.briefing_closed.connect(done);
    });
    if (this.over) return;
    Events.say("Iedereen is weg. De deur zit op slot.", 3.5);
    // wachten tot de zolderdeur eruit ligt
    const door = this._attic_door();
    while (door && is_instance_valid(door) && !door.broken) await G.timer(0.3);
    this.guard_route(Number(settings.route_free_seconds ?? 60.0));
    await G.timer(3.0);
    for (const l of this.builder.lights) {
      const group = l.group_tag ?? l.group;
      if (l && group === "blackout" && l.state !== "dead") l.state = "flicker";
    }
    Sfx.play_at(player, "pop", gp(player).addScaledVector(UP, 3.0), -8.0, 0.5);
    await G.timer(4.5);
    Events.blackout.emit();
    player.shake(0.15);
    void this._monster_later(Number(settings.monster_after ?? 50.0));
    this.start_gate_clock(Number(settings.gate_closes_after ?? 1500.0));
    await G.timer(2.8);
    if (!player.flashlight?.visible) Events.say("F   zaklamp van je telefoon. Telefoons zijn verboden.", 4.0);
    await G.timer(Number(settings.back_door_after ?? 35.0));
    void this._back_door_teacher();
  }

  /** Na de stroomstoring wordt er ergens diep in het gebouw iets wakker. */
  async _monster_later(seconds: number): Promise<void> {
    await G.timer(seconds);
    if (this.over || this._late_spawned) return;
    this.spawn_late();
    Events.say("Ergens diep in het gebouw beweegt iets.", 4.0);
  }

  /** De docent die achter de achterdeur van de zolder zat, komt eruit en gaat zoeken. */
  async _back_door_teacher(): Promise<void> {
    let door: any = null;
    for (const d of this.builder.doors) if (d.id === "achterdeur") door = d;
    let def: any = null;
    for (const who in this.characters) if (String(this.characters[who].start ?? "") === "achterdeur") def = this.characters[who];
    if (!door || !def || this.over || this.explore) return;
    // de kant van de deur die niet in de examenzolder ligt
    const dp = gp(door);
    const bz = basis_z(door);
    const a = dp.clone().addScaledVector(bz, 1.2);
    const b = dp.clone().addScaledVector(bz, -1.2);
    const attic = this._attic_door();
    let behind = a;
    if (attic && a.distanceTo(gp(attic)) < b.distanceTo(gp(attic))) behind = b;
    const t = this._spawn(def, behind);
    t.set_meta("achterdeur", true);
    // de achterdeur zit op slot; alleen voor deze docent gaat hij even open
    const was_locked = door.locked;
    door.locked = false;
    door.teacher_pass?.(t);
    door.locked = was_locked;
    Sfx.play_at(door, "creak", dp.clone().add(UP), 2.0, 0.6, 40.0);
    await G.timer(0.8);
    if (is_instance_valid(t)) {
      t.state = State.INVESTIGATE;
      t.go_to(gp(this.player));
    }
  }

  /** Speler op de stoel die het dichtst bij de startplek staat, kijkend naar het tafeltje. */
  _sit_at_nearest_chair(): void {
    let best: THREE.Matrix4 | null = null;
    let best_d = 99.0;
    const pp = gp(this.player);
    const c = new THREE.Vector3();
    for (const m of this._chair_seats) {
      const d = c.setFromMatrixPosition(m).distanceTo(pp);
      if (d < best_d) {
        best_d = d;
        best = m;
      }
    }
    if (!best || best_d > 6.0) return;
    const bp = new THREE.Vector3().setFromMatrixPosition(best);
    this.player.global_position = bp;
    const fwd = new THREE.Vector3().setFromMatrixColumn(best, 2).negate();
    this.player.rotation.y = Math.atan2(-fwd.x, -fwd.z);
    for (const s of this._chair_shapes) if (s.center.distanceTo(bp) < 0.6) s.enabled = false;
  }

  async _release_chairs(): Promise<void> {
    await G.timer(2.0);
    const pp = gp(this.player);
    for (const s of this._chair_shapes) if (s.center.distanceTo(pp) > 1.0) s.enabled = true;
  }

  _attic_door(): any {
    for (const d of this.builder.doors) if (d.kickable) return d;
    return null;
  }

  _bril_teacher(): Teacher | null {
    for (const t of this.teachers) if (is_instance_valid(t) && t.bril) return t;
    return null;
  }

  _face(point: THREE.Vector3): void {
    const to = point.clone().sub(cam_pos(this.player));
    this.player.rotation.y = Math.atan2(-to.x, -to.z);
    this.player.look_at_yaw_pitch(THREE.MathUtils.radToDeg(this.player.rotation.y), THREE.MathUtils.radToDeg(Math.atan2(to.y, Math.hypot(to.x, to.z))));
  }

  // ---------------------------------------------------------------- straffen en einde

  async _on_caught(teacher_name: string, punishment: string): Promise<void> {
    if (this.over) return;
    const player = this.player;
    // telefoonverbod: wie je met de telefoon in je hand pakt, neemt hem in beslag
    if (player.phone_visible?.() && punishment !== "kill" && punishment !== "catch") {
      player.lose_phone();
      this._confiscate(teacher_name, '"Telefoons zijn verboden." ');
      if (punishment !== "bril") return;
    }
    switch (punishment) {
      case "bril":
        this.look.bril_owned = true;
        this.look.bril = true;
        this.look.apply?.();
        player.shake(0.5);
        Sfx.play_at(player, "cloth", gp(player).addScaledVector(UP, 1.6), -4.0);
        Events.say(`${teacher_name}: "Examenregels. Bril op. Ik zie het als je hem afzet."`, 4.5);
        break;
      case "phone":
        if (player.has_phone) {
          player.lose_phone();
          this._confiscate(teacher_name, "");
        } else this._homework(teacher_name);
        break;
      case "homework":
        this._homework(teacher_name);
        break;
      default:
        await this._game_over(teacher_name);
    }
  }

  /**
   * De telefoon gaat niet weg: de docent legt hem ergens neer, en zegt waar. Liefst op een
   * tafel in een lokaal (of in de lerarenkamer), niet te dichtbij en niet achter een slot.
   */
  _confiscate(teacher_name: string, quote: string): void {
    const options: any[] = [];
    const pp = gp(this.player);
    for (const pt of this._room_points(false)) {
      const r = pt.room;
      const nm = String(r.name ?? "").toLowerCase();
      const good = ["classroom", "library", "office", "teachers_room"].includes(String(pt.type)) || nm.includes("leraren") || nm.includes("administratie") || nm.includes("mediatheek");
      if (!good) continue;
      const d = (pt.pos as THREE.Vector3).distanceTo(pp);
      if (d < 12.0) continue;
      options.push(pt);
    }
    let spot: THREE.Vector3 | null = null;
    let where = "";
    shuffle(options);
    for (const pt of options) {
      // alleen een kamer waar je zelf kunt komen
      if (!this._room_reachable(pt.room, Number(pt.elev))) continue;
      spot = this._surface_in_room(pt.room, Number(pt.elev));
      if (spot) {
        where = Director.room_label(pt.room);
        break;
      }
    }
    if (!spot) {
      // geen kamer gevonden: hij laat hem hier op de grond vallen
      spot = pp.clone().addScaledVector(UP, 0.02);
      where = "hier op de grond";
    }
    PhonePickup.spawn(where, spot);
    if (where === "hier op de grond") Events.say(`${teacher_name}: ${quote}Je telefoon valt op de grond.`, 4.5);
    else Events.say(`${teacher_name}: ${quote}Hij neemt je telefoon mee en legt hem in ${where}.`, 5.0);
  }

  /**
   * Kan de speler deze kamer over het navigatienet bereiken? Een paar vloerpunten in de kamer
   * proberen (het midden ligt vaak onder een tafel, en tafelbladen horen niet mee te tellen).
   */
  _room_reachable(room: any, elev: number): boolean {
    const n = nav();
    if (n.iteration === 0) return true;
    const rc = room.rect ?? [0, 0, 0, 0];
    const x0 = Number(rc[0]), z0 = Number(rc[1]), w = Number(rc[2]), d = Number(rc[3]);
    const pp = gp(this.player);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const c = V(x0 + 0.5 + ((w - 1.0) * i) / 3.0, elev + 0.1, z0 + 0.5 + ((d - 1.0) * j) / 3.0);
        const cp = n.map_get_closest_point(c);
        if (Math.abs(cp.y - elev) > 0.3 || cp.x < x0 || cp.x > x0 + w || cp.z < z0 || cp.z > z0 + d) continue;
        const path = n.map_get_path(pp, cp, true);
        if (path.length && path[path.length - 1].distanceTo(cp) < 1.0) return true;
      }
    return false;
  }

  /**
   * Een plek om iets neer te leggen in een kamer: liefst een tafelblad, anders de vloer. Nooit
   * onder of in een kast of tafel: de straal komt van vlak onder het plafond, en wat hij als
   * eerste raakt, moet een tafelblad of vrije vloer zijn. Vrije vloer ligt ook op het navigatienet.
   */
  _surface_in_room(room: any, elev: number): THREE.Vector3 | null {
    const rc = room.rect ?? [0, 0, 0, 0];
    const n = nav();
    const has_nav = n.iteration > 0;
    let floor_hit: THREE.Vector3 | null = null;
    for (let i = 0; i < 40; i++) {
      const x = Number(rc[0]) + 0.7 + randf() * Math.max(0.1, Number(rc[2]) - 1.4);
      const z = Number(rc[1]) + 0.7 + randf() * Math.max(0.1, Number(rc[3]) - 1.4);
      const hit = G.physics.raycast(V(x, elev + 2.6, z), V(x, elev - 0.3, z), 1 | 2);
      if (!hit) continue;
      const y = hit.point.y;
      if (y > elev + 0.55 && y < elev + 1.2) {
        // tafelblad: vlak genoeg, en er staat niets bovenop vlak naast de plek
        if (Math.abs(hit.normal.y) > 0.9) {
          const p = hit.point.clone().addScaledVector(UP, 0.005);
          if (this._within_reach(p, elev)) return p;
        }
        continue;
      }
      if (Math.abs(y - elev) < 0.1 && !floor_hit) {
        const p = hit.point;
        if (has_nav) {
          const cp = n.map_get_closest_point(p.clone().addScaledVector(UP, 0.1));
          if (Math.hypot(cp.x - p.x, cp.z - p.z) > 0.35 || Math.abs(cp.y - p.y) > 0.3) continue;
        }
        const q = p.clone().addScaledVector(UP, 0.005);
        if (this._within_reach(q, elev)) floor_hit = q;
      }
    }
    return floor_hit;
  }

  /**
   * Kun je hier echt bij? Er moet een plek op het looppad vlakbij zijn (te bereiken vanaf waar je
   * nu bent) vanwaar je het ziet liggen en kunt pakken. Zonder deze toets lag een op de acht
   * dingen op een tafel midden in een vol lokaal, waar je alleen over de meubels heen bij kon.
   */
  _within_reach(p: THREE.Vector3, elev: number): boolean {
    const n = nav();
    if (n.iteration === 0) return true;
    const from = gp(this.player);
    for (const r of [0.6, 0.9, 1.2]) {
      for (let k = 0; k < 8; k++) {
        const a = (k * TAU) / 8;
        const q = n.map_get_closest_point(V(p.x + Math.cos(a) * r, elev + 0.1, p.z + Math.sin(a) * r));
        if (Math.abs(q.y - elev) > 0.3 || Math.hypot(q.x - p.x, q.z - p.z) > 1.35) continue;
        const eye = V(q.x, elev + 1.6, q.z);
        if (G.physics.raycast(eye, p.clone().addScaledVector(UP, 0.03), 1 | 2)) continue;
        const path = n.map_get_path(from, q, true);
        if (path.length && path[path.length - 1].distanceTo(q) < 0.4) return true;
      }
    }
    return false;
  }

  /**
   * Sleutels voor de uitgangen: elke ronde ergens anders, één per verdieping (sleutel_<verdieping>),
   * in een kamer die je kunt bereiken, op een tafel of op vrije vloer.
   */
  spread_keys(): void {
    const needed: string[] = [];
    for (const d of this.builder.doors) for (const k of d.keys_needed ?? []) if (!needed.includes(String(k))) needed.push(String(k));
    if (!needed.length) return;
    const pickups: any[] = this.builder.pickups;
    for (const p of [...pickups]) {
      if (is_instance_valid(p) && needed.includes(p.key_id)) {
        pickups.splice(pickups.indexOf(p), 1);
        free_node(p);
      }
    }
    const pts = shuffle(this._room_points(false));
    const names: Record<string, string> = { kelder: "de kelder", begane_grond: "de begane grond", eerste: "de eerste verdieping", tweede: "de tweede verdieping" };
    for (const k of needed) {
      const lv = k.startsWith("sleutel_") ? k.slice("sleutel_".length) : k;
      let placed = false;
      for (const pt of pts) {
        if (Object.keys(this.builder.level_by_id(lv)).length > 0 && String(pt.level) !== lv) continue;
        if (!this._room_reachable(pt.room, Number(pt.elev))) continue;
        const spot = this._surface_in_room(pt.room, Number(pt.elev));
        if (!spot) continue;
        const key = Pickup.spawn(k, `Sleutel van ${names[lv] ?? "het gebouw"}`, spot);
        pickups.push(key);
        console.log(`SLEUTEL: ${k} in ${Director.room_label(pt.room)} (${spot.toArray().map(Math.round).join(", ")})`);
        placed = true;
        break;
      }
      if (!placed) console.warn(`Geen plek gevonden voor ${k}`);
    }
  }

  /** "lokaal 104", "de lerarenkamer", "de mediatheek". */
  static room_label(room: any): string {
    const num = String(room.number ?? "");
    if (num !== "") return `lokaal ${num}`;
    const nm = String(room.name ?? "").trim();
    if (nm !== "") return `de ${nm.toLowerCase()}`;
    switch (String(room.type ?? "")) {
      case "library":
        return "de mediatheek";
      case "aula":
        return "de aula";
      case "classroom":
        return "een lokaal";
    }
    return "een lege kamer";
  }

  _homework(teacher_name: string): void {
    this.player.slow_time = 25.0;
    this.player.shake(0.4);
    Events.say(`${teacher_name}: "Strafwerk." Je loopt een tijd lang trager.`, 3.5);
  }

  async _game_over(teacher_name: string): Promise<void> {
    this.over = true;
    const player = this.player;
    player.frozen = true;
    let t: Teacher | null = null;
    for (const tt of this.teachers) if (is_instance_valid(tt) && tt.display_name === teacher_name) t = tt;
    if (t && t.monster) {
      await this.jumpscare(t);
      this.hud.set_fade(1.0);
      Events.say(`${teacher_name} heeft je gepakt.`, 3.0);
      await G.timer(3.0);
      reload_current_scene();
      return;
    }
    if (t) this._face(t.global_position.clone().addScaledVector(UP, 1.95));
    Sfx.play_at(player, "giant", gp(player), 10.0, 0.6);
    Sfx.play_at(player, "crack", gp(player), 4.0, 0.5);
    player.shake(1.0);
    await G.timer(0.35);
    this.hud.set_fade(1.0);
    Events.say(`${teacher_name} heeft je gepakt.`, 4.0);
    await G.timer(4.0);
    reload_current_scene();
  }

  /**
   * Schrikmoment: de camera rukt naar het monster, de kop vult het beeld met de bek wijd open,
   * een harde gil, trillend beeld en storingsflitsen. Kort en hard; daarna zwart.
   */
  async jumpscare(t: Teacher, seconds = 1.15): Promise<void> {
    const player = this.player;
    player.frozen = true;
    if (player.flashlight) player.flashlight.visible = false;
    t.state = State.SCRIPTED;
    t._has_target = false;
    t.velocity.set(0, 0, 0);
    t.collision_mask = 0;
    t.set_physics_process(false);
    const body = t._body instanceof MonsterBody ? t._body : null;
    t.hiding = false;
    t.unfolding = false;
    if (body) {
      body.set_unfold(1.0);
      body.counting = false;
      body.reach = 0.0;
      body.screaming = true;
      body.agitated = 1.0;
    }
    const cam: THREE.Object3D = player.camera ?? G.camera;
    const to = t.global_position.clone().sub(gp(player));
    to.y = 0.0;
    if (to.length() < 0.05) to.copy(basis_z(player).negate());
    to.normalize();
    player.rotation.y = Math.atan2(-to.x, -to.z);
    player.look_at_yaw_pitch(THREE.MathUtils.radToDeg(player.rotation.y), 4.0);
    t.rotation.y = Math.atan2(to.x, to.z);
    // koud licht vanaf de camera recht op de kop, zodat bek en tanden scherp te zien zijn
    const lamp = this._scare_lamp!;
    lamp.intensity = 1.1 * Math.PI;
    const snd = new AudioStreamPlayer(MonsterVoice.load_wav("monster_schrik"), 4.0);
    snd.play();
    this.hud.glitch?.(seconds);
    let t_left = seconds;
    let last = G.time;
    t.visible = true;
    while (t_left > 0.0) {
      const dt = Math.max(1e-4, G.time - last || 1 / 60);
      last = G.time;
      t_left -= dt;
      if (body) {
        cam.updateWorldMatrix(true, false);
        const cp = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
        body.face_target = cp;
        body.animate(dt, 0.0);
        // de open bek midden in beeld, net ver genoeg voor de lens om scherp te blijven
        // (niet de nek): eerst op 0,8 m, dan een korte ruk naar 0,36 m
        const fwd = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 2).negate().normalize();
        const dist = t_left < seconds - 0.16 ? 0.36 : 0.8;
        const want = cp.clone().addScaledVector(fwd, dist);
        t.updateMatrixWorld(true);
        t.position.addScaledVector(want.sub(body.mouth_position()), clampf(dt * 40.0, 0.0, 1.0));
        t.updateMatrixWorld(true);
        const camUp = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
        lamp.position.copy(cp).addScaledVector(camUp, 0.05);
        lamp.target.position.copy(body.mouth_position());
        lamp.target.updateMatrixWorld();
      }
      player.shake(1.2);
      await G.frame();
    }
    lamp.intensity = 0;
    this.hud.set_fade(1.0);
  }

  /** Kijkt elke seconde of het monster een docent kan opeten terwijl de speler het ziet. */
  _try_eat(): void {
    if (this.eating || this.over || this._eat_cooldown > 0.0) return;
    let m: Teacher | null = null;
    const humans: Teacher[] = [];
    for (const t of this.teachers) {
      if (!is_instance_valid(t)) continue;
      if (t.monster) m = t;
      else humans.push(t);
    }
    // er blijft altijd minstens één docent over
    if (!m || humans.length < 2) return;
    if (m.state === State.CHASE || m.state === State.SCRIPTED) return;
    const pp = gp(this.player);
    for (const t of humans) {
      if (t.state === State.CHASE || t.state === State.SCRIPTED) continue;
      // Mevrouw Kraai is nodig voor de examenbril
      if (t.bril && !this.look?.bril_owned) continue;
      if (Math.abs(t.global_position.y - m.global_position.y) > 1.5 || t.global_position.distanceTo(m.global_position) > 14.0) continue;
      if (!this._reachable(m.global_position, t.global_position, [])) continue;
      const d = t.global_position.distanceTo(pp);
      if (d < 8.0 || d > 25.0) continue;
      if (G.physics.raycast(cam_pos(this.player), t.global_position.clone().addScaledVector(UP, 1.3), 1)) continue;
      void this.eat(m, t);
      return;
    }
  }

  /** Het monster grijpt een docent, tilt hem op en scheurt hem uiteen. Daarna is hij weg. */
  async eat(m: Teacher, t: Teacher): Promise<void> {
    this.eating = true;
    this._eat_cooldown = Number(G.settings?.eat_every ?? 180.0);
    t.state = State.SCRIPTED;
    t._has_target = false;
    const female = String(t.look_def.outfit ?? "") === "dress";
    this._one_shot_3d(female ? "docent_gil_vrouw" : "docent_gil_man", t.global_position.clone().addScaledVector(UP, 1.6), 8.0, 70.0);
    // het monster stormt erop af
    m.scripted_speed = m.chase_speed * 1.25;
    m.awareness = 0.0;
    const arrived = [false];
    m.scripted_walk(t.global_position.clone(), () => (arrived[0] = true));
    const body = m._body instanceof MonsterBody ? m._body : null;
    if (body) body.agitated = 1.0;
    let waited = 0.0;
    let last = G.time;
    while (is_instance_valid(t) && is_instance_valid(m) && waited < 9.0 && !arrived[0] && m.global_position.distanceTo(t.global_position) > 1.4) {
      // de docent deinst achteruit en kijkt naar het monster
      const away = t.global_position.clone().sub(m.global_position);
      away.y = 0.0;
      t.rotation.y = Math.atan2(away.x, away.z);
      await G.frame();
      waited += G.time - last;
      last = G.time;
      m.go_to(t.global_position);
    }
    if (!is_instance_valid(t) || !is_instance_valid(m) || waited >= 9.0) {
      if (is_instance_valid(t)) t.release();
      if (is_instance_valid(m)) {
        m.scripted_speed = 0.0;
        m.release();
      }
      this.eating = false;
      return;
    }
    // grijpen en optillen
    m._has_target = false;
    m.state = State.SCRIPTED;
    m.velocity.set(0, 0, 0);
    const to = t.global_position.clone().sub(m.global_position);
    to.y = 0.0;
    if (to.length() > 0.05) m.rotation.y = Math.atan2(-to.x, -to.z);
    t.set_physics_process(false);
    t.collision_layer = 0;
    t.collision_mask = 0;
    body?.open_jaw(1.2);
    const lift_to = m.global_position.clone().addScaledVector(m.global_transform.basis.z, -0.75).addScaledVector(UP, 0.9);
    const from = t.global_position.clone();
    const rx0 = t.rotation.x;
    await Promise.all([
      tween_method((k) => t.global_position.lerpVectors(from, lift_to, k), 0, 1, 0.45, "back_out"),
      tween_method((v) => (t.rotation.x = v), rx0, -0.5, 0.45),
    ]);
    if (!is_instance_valid(t)) {
      this.eating = false;
      return;
    }
    this._one_shot_3d("monster_scheur", lift_to, 6.0, 45.0);
    m._voice?.growl();
    let shake_t = 0.0;
    const base_pos = t.global_position.clone();
    last = G.time;
    while (shake_t < 2.2 && is_instance_valid(t)) {
      const dt = G.time - last;
      last = G.time;
      shake_t += dt;
      t.global_position = base_pos.clone().add(V(randf_range(-0.12, 0.12), randf_range(-0.1, 0.08), randf_range(-0.12, 0.12)));
      t.rotation.set(randf_range(-0.9, 0.3), t.rotation.y + randf_range(-0.2, 0.2), randf_range(-0.6, 0.6));
      if (body && randf() < 0.1) body.open_jaw(1.2);
      await G.frame();
    }
    // wat overblijft: een donkere plas en wat stukken op de vloer
    const floor_pos = m.global_position.clone().addScaledVector(m.global_transform.basis.z, -0.6);
    this._remains(floor_pos);
    if (is_instance_valid(t)) {
      this.teachers.splice(this.teachers.indexOf(t), 1);
      t.queue_free();
    }
    if (is_instance_valid(m)) {
      m.scripted_speed = 0.0;
      m.release();
      m.walk_away(6.0);
    }
    this.eating = false;
  }

  _one_shot_3d(file_name: string, pos: THREE.Vector3, db: number, max_d: number): void {
    const p = new AudioStreamPlayer3D(MonsterVoice.load_wav(file_name), db);
    p.unit_size = 8.0;
    p.max_distance = max_d;
    p.global_position = pos.clone();
    p.play();
  }

  _remains(pos: THREE.Vector3): void {
    const m = stdMat(gcolor([0.16, 0.01, 0.015]), { rough: 0.08, clearcoat: 1.0 });
    const root = new THREE.Object3D();
    G.scene.add(root);
    add_to_group(root, "debris");
    root.position.set(pos.x, pos.y + 0.012, pos.z);
    const puddle = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 0.01, 14), m);
    puddle.scale.set(1.0, 1.0, 0.7);
    puddle.rotation.y = randf() * TAU;
    puddle.receiveShadow = true;
    root.add(puddle);
    for (let i = 0; i < 6; i++) {
      const r = randf_range(0.03, 0.08);
      const bit = new THREE.Mesh(sphereGeo(r, r * 1.2, 16, 8), m);
      bit.position.set(randf_range(-0.9, 0.9), 0.02, randf_range(-0.9, 0.9));
      root.add(bit);
    }
  }

  /**
   * Ligt dit punt buiten het schoolterrein (op straat)? Het terrein is het gebouw plus het plein
   * eromheen; de poort in de tuinmuur komt daar ook op uit.
   */
  _off_grounds(p: THREE.Vector3): boolean {
    const bd: number[] = this.builder.bounds;
    if (bd.length < 4 || p.y < -1.0) return false;
    const m = 4.0;
    return p.x < bd[0] - m || p.x > bd[2] + m || p.z < bd[1] - m || p.z > bd[3] + m;
  }

  async _on_escaped(): Promise<void> {
    if (this.over) return;
    this.over = true;
    this.player.frozen = true;
    this.hud.fade_to(1.0);
    Events.say("Je bent ontsnapt.", 6.0);
    await G.timer(7.0);
    reload_current_scene();
  }

  // ---------------------------------------------------------------- spanning

  _process(delta: number): void {
    this._patrol_step();
    const player = this.player;
    if (!player) return;
    this._gate_clock(delta);
    if (this.hud != null) this.hud.set_gate_clock?.(!this.over && !this.explore ? this.gate_left : -1.0);
    // ontsnapt: van het schoolterrein af, door de poort of de straat op
    if (!this.over && !this.explore && !player.frozen && this._off_grounds(gp(player))) {
      if (!(G.args.has("shot") || G.args.has("title"))) Events.escaped.emit();
    }
    this._eat_cooldown = Math.max(0.0, this._eat_cooldown - delta);
    this._eat_tick -= delta;
    if (this._eat_tick <= 0.0) {
      this._eat_tick = 1.0;
      this._try_eat();
    }
    if (this._route_guard > 0.0) {
      if (this._route_guard < 1e8) this._route_guard = Math.max(0.0, this._route_guard - delta);
      this._guard_tick -= delta;
      if (this._guard_tick <= 0.0) {
        this._guard_tick = 0.5;
        this._enforce_route();
      }
    }
    let target = 0.0;
    let shake = 0.0;
    const pp = gp(player);
    for (const t of this.teachers) {
      if (!is_instance_valid(t)) continue;
      const d = t.global_position.distanceTo(pp);
      if (t.state === State.CHASE) target = Math.max(target, clampf(1.0 - d / 18.0, 0.3, 1.0));
      if (t.monster && t.state === State.CHASE) {
        target = Math.max(target, clampf(1.0 - d / 25.0, 0.5, 1.0));
        // vlak achter je: het beeld trilt mee met zijn stappen
        if (d < 9.0) shake = Math.max(shake, (1.0 - d / 9.0) * 0.35);
      }
      if (t.giant && d < 30.0) {
        const near = 1.0 - d / 30.0;
        target = Math.max(target, near);
        // het beeld schudt bij elke stap (zie Teacher._footstep), niet de hele tijd
      }
    }
    this._tension = move_toward(this._tension, target, delta * 0.6);
    let chasing = false;
    for (const t of this.teachers) if (is_instance_valid(t) && t.state === State.CHASE) chasing = true;
    this._chase = move_toward(this._chase, chasing ? 1.0 : 0.0, delta * (chasing ? 1.5 : 0.35));
    this._update_fear(delta);
    this._light_events(delta);
    this._closet_visits(delta);
    // rust is zacht (de speeldoos ver weg net hoorbaar); de spanning sluipt erin als je hart al bonst
    this._set_music("rust", lerpf(-17.0, -32.0, Math.max(Math.max(this._tension, this._chase), this.fear * 0.6)));
    const tense = Math.max(this._tension * 1.4, (this.fear - 0.4) * 1.3);
    this._set_music("spanning", lerpf(-40.0, -13.0, clampf(tense, 0.0, 1.0) * (1.0 - this._chase * 0.5)));
    this._set_music("jacht", lerpf(-50.0, -8.0, this._chase));
    if (shake > 0.0) player.shake(shake);
  }

  /**
   * Angst: hoe dichter het monster (door een vloer heen telt het als verder weg), hoe banger.
   * Jaagt het, dan is de angst bijna vol. Angst stijgt sneller dan hij zakt.
   */
  _update_fear(delta: number): void {
    const player = this.player;
    const pp = gp(player);
    let target = 0.0;
    if (!this.over && !this.explore) {
      for (const t of this.teachers) {
        if (!is_instance_valid(t) || !t.monster) continue;
        let d = t.global_position.distanceTo(pp);
        if (Math.abs(t.global_position.y - pp.y) > 3.0) d *= 1.5;
        const near = clampf((FEAR_FAR - d) / (FEAR_FAR - FEAR_NEAR), 0.0, 1.0);
        let f = near * near * (3.0 - 2.0 * near);
        if (t.state === State.CHASE) f = Math.max(f, 0.85);
        else if (t.state === State.INVESTIGATE) f = Math.min(1.0, f + 0.12 * near);
        // een kind dat staat te tellen: je hart slaat pas op hol als het zich openvouwt
        else if (t.hiding) f *= 0.4;
        else if (t._voice && t._voice.hush > 0.0) f *= 0.15;
        if (t.unfolding) f = 1.0;
        target = Math.max(target, f);
      }
    }
    // zakken gaat trager dan stijgen, maar niet zo traag dat je hart nog bonst als het al weg is:
    // in een kast is je hartslag het enige waaraan je merkt dat het vertrekt
    this.fear = move_toward(this.fear, target, delta * (target > this.fear ? 0.2 : 0.09));
    let ex = 0.0;
    if (!this.explore) {
      ex = 1.0 - clampf(Number(player.stamina) / Math.max(1.0, Number(player.stamina_max)), 0.0, 1.0);
      if (player.exhausted) ex = 1.0;
    }
    this._exertion = move_toward(this._exertion, ex, delta * (ex > this._exertion ? 0.6 : 0.12));
    if (this.over) {
      this._body_sounds.stop();
      return;
    }
    this._body_sounds.update(delta, this.fear, this._exertion, player.hidden_in != null);
    // ook zonder geluid (in de klas) merk je dat het dichterbij komt: de randen kloppen mee
    if (G.post) G.post.final.uniforms.uFear.value = clampf((this.fear - 0.25) / 0.75, 0.0, 1.0) * (0.45 + 0.55 * this._body_sounds.pulse);
  }

  _set_music(layer: string, db: number): void {
    const mp = this._music[layer];
    if (!mp) return;
    const v = db > -39.5 ? db : -80.0;
    if (v !== mp.volume_db) mp.set_volume_db(v);
  }

  _music_stream(file_name: string): Stream {
    return MonsterVoice.load_wav(file_name, true);
  }

  // ---------------------------------------------------------------- de poort

  /** Vanaf nu loopt de tijd: na seconds is de poort dicht. Een klok slaat en zegt hoe lang nog. */
  start_gate_clock(seconds: number): void {
    if (this.explore || !this.builder.gate) return;
    this.gate_left = seconds;
    this._gate_said.clear();
    this._toll(3);
    Events.say(`Ergens slaat een klok. Over ${this._minutes_text(seconds)} gaat de poort naar de straat dicht.`, 5.0);
  }

  _minutes_text(seconds: number): string {
    const m = Math.round(seconds / 60.0);
    return m <= 1 ? "een minuut" : `${m} minuten`;
  }

  _gate_clock(delta: number): void {
    if (this.gate_left < 0.0 || this.over || this.explore || !this.builder) return;
    const gate = this.builder.gate;
    if (!gate) return;
    this.gate_left -= delta;
    for (const mark of [600.0, 300.0, 120.0]) {
      if (this.gate_left <= mark && !this._gate_said.has(mark)) {
        this._gate_said.add(mark);
        this._toll(1);
        Events.say(`De klok slaat. Nog ${this._minutes_text(mark)}, dan gaat de poort dicht.`, 4.0);
      }
    }
    if (this.gate_left <= GATE_CLOSING) {
      if (!this._gate_said.has("dicht")) {
        this._gate_said.add("dicht");
        this._toll(2);
        Events.say("De poort gaat dicht. Nog een minuut.", 4.0);
      }
      gate.set_open(Math.max(0.0, this.gate_left) / GATE_CLOSING);
      // het hek piept en kraakt terwijl het dichtdraait
      this._gate_creak -= delta;
      if (this._gate_creak <= 0.0) {
        this._gate_creak = randf_range(1.2, 2.4);
        Sfx.play_at(this.player, "creak", gate.center(), 4.0, randf_range(0.45, 0.6), 60.0);
      }
    }
    if (this.gate_left <= 0.0) {
      this.gate_left = -1.0;
      gate.set_open(0.0);
      Sfx.play_at(this.player, "metal_heavy", gate.center(), 10.0, 0.55, 80.0);
      Sfx.play_at(this.player, "bell", gate.center(), 6.0, 0.5, 200.0);
      void this._gate_shut();
    }
  }

  /** Een klok in de verte: count slagen. */
  _toll(count: number): void {
    for (let k = 0; k < count; k++) {
      void G.timer(k * 1.6).then(() => {
        if (this.player) Sfx.play_at(this.player, "bell", gp(this.player).add(V(30, 20, -40)), 0.0, 0.42, 400.0);
      });
    }
  }

  /** De poort is dicht en je bent er niet uit: het monster komt je halen (schrikmoment). */
  async _gate_shut(): Promise<void> {
    if (this.over) return;
    this.over = true;
    Events.say("De poort is dicht.", 2.5);
    this.player.shake(0.4);
    await G.timer(2.2);
    this.player.frozen = true;
    let m: Teacher | null = null;
    for (const t of this.teachers) if (is_instance_valid(t) && t.monster) m = t;
    if (!m) {
      // nog geen monster in het gebouw: dan is het er nu
      for (const who in this.characters) {
        if (this.characters[who].monster) m = this._spawn(this.characters[who], gp(this.player).addScaledVector(basis_z(this.player), -2.0));
      }
    }
    if (m) await this.jumpscare(m);
    this.hud.set_fade(1.0);
    Events.say("Je bent niet op tijd buiten gekomen.", 4.0);
    await G.timer(4.0);
    reload_current_scene();
  }

  /** Testhulp: ?navprobe=x,y,z/x,y,z;... drukt per paar af waar het pad eindigt. */
  _nav_probe(): void {
    if (this._probed) return;
    this._probed = true;
    const a = G.args.get("navprobe");
    if (!a) return;
    const n = nav();
    const r = (v: THREE.Vector3) => `(${v.toArray().map((x) => (Math.round(x * 10) / 10).toFixed(1)).join(", ")})`;
    for (const pair of a.split(";")) {
      const ab = pair.split("/");
      const pa = ab[0].split(",").map(Number);
      const pb = ab[1].split(",").map(Number);
      const va = n.map_get_closest_point(V(pa[0], pa[1], pa[2]));
      const vb = n.map_get_closest_point(V(pb[0], pb[1], pb[2]));
      const path = n.map_get_path(va, vb, true);
      console.log(`NAVPROBE ${ab[0]} -> ${ab[1]}: start ${r(va)} doel ${r(vb)} eind ${path.length ? r(path[path.length - 1]) : "geen"}`);
    }
  }
}
