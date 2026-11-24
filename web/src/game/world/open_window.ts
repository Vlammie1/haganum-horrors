import * as THREE from "three";
import { AudioStreamPlayer3D } from "../../engine/audio";
import { G, Processor, deg_to_rad, lerpf, randf, randf_range } from "../../engine/core";
import type { ObjInstance } from "../../engine/world";
import { MonsterVoice } from "../enemies/monster_voice";
import { node_of } from "./common";

/**
 * scripts/world/open_window.gd. Een raam waarvan het bovenlicht (de klep) open staat: je hoort de
 * regen en de wind erdoor, buiten vallen druppels langs het glas en binnen tikken er af en toe
 * een paar op de vensterbank. Gemaakt door BuildingBuilder._build_windows (sommige ramen aan de
 * buitenkant staan open). Geluiden: tools/make_spanning.py (regen, wind, druppel_1..3).
 *
 * Het object komt in zijn geheel uit de export (knopen met de plekken van de geluiden en de
 * deeltjes, scriptvariabelen outward, width en sill_drop). De CPUParticles3D van Godot zijn hier
 * een InstancedMesh met dezelfde instellingen (Particles hieronder).
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export class OpenWindow implements Processor {
  /** Alleen in de buurt van de speler: geluid en druppels. */
  static readonly NEAR = 26.0;

  /** Wijst van binnen naar buiten. */
  outward = new THREE.Vector3(0, 0, 1);
  /** Breedte van het raam en hoe ver de vensterbank onder deze knoop ligt. */
  width = 1.2;
  sill_drop = 2.0;

  _rain!: AudioStreamPlayer3D;
  _wind!: AudioStreamPlayer3D;
  _drip!: AudioStreamPlayer3D;
  _streaks!: Particles;
  _sill_drops!: Particles;
  _t = Math.random() * 30.0;
  _drip_t = 1.0;
  _check_t = Math.random() * 0.5;
  _active = false;
  root: THREE.Object3D;

  static _streak_mat: THREE.MeshBasicMaterial | null = null;

  constructor(public inst: ObjInstance) {
    this.root = inst.root;
    const v = inst.vars;
    if (Array.isArray(v.outward)) this.outward.set(Number(v.outward[0]), Number(v.outward[1]), Number(v.outward[2]));
    if (typeof v.width === "number") this.width = v.width;
    if (typeof v.sill_drop === "number") this.sill_drop = v.sill_drop;
    this._ready();
    G.add(this);
  }

  /** Godot: global_position */
  get global_position(): THREE.Vector3 {
    this.root.updateWorldMatrix(true, false);
    return new THREE.Vector3().setFromMatrixPosition(this.root.matrixWorld);
  }

  _ready(): void {
    const v = this.inst.vars;
    this._rain = this._loop("regen", -9.0, 2.6, OpenWindow.NEAR, node_of(this.inst, v._rain));
    this._wind = this._loop("wind", -12.0, 2.0, OpenWindow.NEAR * 0.7, node_of(this.inst, v._wind));
    this._drip = new AudioStreamPlayer3D();
    this._drip.unit_size = 1.2;
    this._drip.max_distance = 10.0;
    let dn = node_of(this.inst, v._drip);
    if (!dn) {
      dn = new THREE.Object3D();
      dn.position.set(0, -this.sill_drop + 0.05, 0).addScaledVector(this.outward, -0.25);
      this.root.add(dn);
    }
    this._drip.node = dn;
    this._streaks = this._rain_streaks();
    this._sill_drops = this._drops_on_sill();
    this._set_active(false);
  }

  _loop(file_name: string, db: number, unit: number, max_d: number, node: THREE.Object3D | null): AudioStreamPlayer3D {
    const p = new AudioStreamPlayer3D(MonsterVoice.load_wav(file_name, true), db);
    p.unit_size = unit;
    p.max_distance = max_d;
    p.node = node ?? this.root;
    return p;
  }

  _streak_material(): THREE.MeshBasicMaterial {
    if (!OpenWindow._streak_mat) {
      // onbelicht, half doorzichtig, dubbelzijdig (Godot: SHADING_MODE_UNSHADED, CULL_DISABLED)
      OpenWindow._streak_mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(0.7, 0.76, 0.85, THREE.SRGBColorSpace),
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
        forceSinglePass: true,
      });
    }
    return OpenWindow._streak_mat;
  }

  /** Regen buiten, vlak voor het raam: dunne strepen die naar beneden vallen. */
  _rain_streaks(): Particles {
    const side = new THREE.Vector3(0, 1, 0).cross(this.outward).normalize();
    const ext = side.clone().multiplyScalar(this.width * 0.6 + 0.4);
    ext.set(Math.abs(ext.x), Math.abs(ext.y), Math.abs(ext.z));
    ext.add(new THREE.Vector3(Math.abs(this.outward.x), Math.abs(this.outward.y), Math.abs(this.outward.z)).multiplyScalar(0.5)).add(new THREE.Vector3(0, 0.1, 0));
    const pos = this.outward.clone().multiplyScalar(1.0).add(new THREE.Vector3(0, 1.2, 0));
    return new Particles(this.root, new THREE.Vector2(0.008, 0.28), this._streak_material(), {
      amount: 70,
      lifetime: 0.55,
      extents: ext,
      position: pos,
      spread: 4.0,
      v_min: 6.0,
      v_max: 8.0,
    });
  }

  /** Binnen: af en toe een druppel van de open klep op de vensterbank. */
  _drops_on_sill(): Particles {
    const side = new THREE.Vector3(0, 1, 0).cross(this.outward).normalize();
    const ext = side.clone().multiplyScalar(this.width * 0.4);
    ext.set(Math.abs(ext.x), Math.abs(ext.y), Math.abs(ext.z)).add(new THREE.Vector3(0, 0.02, 0));
    const pos = this.outward.clone().multiplyScalar(-0.12).add(new THREE.Vector3(0, 0.05, 0));
    return new Particles(this.root, new THREE.Vector2(0.012, 0.03), this._streak_material(), {
      amount: 5,
      lifetime: 0.5,
      extents: ext,
      position: pos,
      spread: 2.0,
      v_min: 0.0,
      v_max: 0.3,
    });
  }

  _set_active(on: boolean): void {
    this._active = on;
    this._streaks.emitting = on;
    this._sill_drops.emitting = on;
    for (const a of [this._rain, this._wind]) {
      if (!a.stream) continue;
      if (on && !a.playing) a.play(randf() * 10.0);
      else if (!on && a.playing) a.stop();
    }
  }

  process(delta: number): void {
    this._streaks.update(delta);
    this._sill_drops.update(delta);
    this._check_t -= delta;
    if (this._check_t <= 0.0) {
      this._check_t = 0.5;
      const cam = G.camera;
      let near = false;
      if (cam) {
        cam.updateWorldMatrix(true, false);
        near = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld).distanceTo(this.global_position) < OpenWindow.NEAR;
      }
      if (near !== this._active) this._set_active(near);
    }
    if (!this._active) return;
    // vlagen: de wind zwelt aan en neemt de regen mee
    this._t += delta;
    const gust = 0.5 + 0.5 * Math.sin(this._t * 0.37) * Math.sin(this._t * 0.23 + 1.1);
    this._wind.set_volume_db(lerpf(-20.0, -7.0, gust));
    this._rain.set_volume_db(lerpf(-11.0, -7.0, gust));
    this._drip_t -= delta;
    if (this._drip_t <= 0.0) {
      this._drip_t = randf_range(0.5, 2.6);
      const st = MonsterVoice.load_wav("druppel_" + (Math.floor(Math.random() * 3) + 1));
      if (st) {
        this._drip.stream = st;
        this._drip.pitch_scale = randf_range(0.85, 1.15);
        this._drip.volume_db = randf_range(-16.0, -9.0);
        this._drip.play();
      }
    }
  }
}

// ------------------------------------------------------------------ deeltjes (CPUParticles3D)

interface ParticleSettings {
  amount: number;
  lifetime: number;
  /** halve maat van de zenddoos (Godot: emission_box_extents) */
  extents: THREE.Vector3;
  /** plek van de zender binnen het raam */
  position: THREE.Vector3;
  /** graden rond de richting omlaag */
  spread: number;
  v_min: number;
  v_max: number;
}

const GRAVITY = new THREE.Vector3(0, -9.8, 0);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _cam = new THREE.Vector3();
const _y = new THREE.Vector3(0, 1, 0);
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Godot: CPUParticles3D met een QuadMesh, EMISSION_SHAPE_BOX, richting omlaag, zwaartekracht
 * -9,8, explosiveness 0 (gelijkmatig verdeeld over de levensduur) en BILLBOARD_FIXED_Y (elk
 * streepje draait om de y-as naar de camera). Het raam beweegt niet, dus rekenen in de assen van
 * het raam is gelijk aan rekenen in de wereld (local_coords maakt niets uit).
 * Stopt het zenden, dan vallen de deeltjes die er al zijn nog uit.
 */
class Particles {
  mesh: THREE.InstancedMesh;
  emitting = false;
  private age: number[] = [];
  private live: boolean[] = [];
  private pos: THREE.Vector3[] = [];
  private vel: THREE.Vector3[] = [];
  private alive = 0;

  constructor(private parent: THREE.Object3D, size: THREE.Vector2, mat: THREE.Material, private set: ParticleSettings) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(size.x, size.y), mat, set.amount);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.visible = false;
    parent.add(this.mesh);
    for (let i = 0; i < set.amount; i++) {
      // gelijkmatig over de levensduur: elk deeltje start een stukje later
      this.age.push(-(i / set.amount) * set.lifetime);
      this.live.push(false);
      this.pos.push(new THREE.Vector3());
      this.vel.push(new THREE.Vector3());
      this.mesh.setMatrixAt(i, _zero);
    }
  }

  private spawn(i: number): void {
    const s = this.set;
    const e = s.extents;
    this.pos[i].set(randf_range(-e.x, e.x), randf_range(-e.y, e.y), randf_range(-e.z, e.z)).add(s.position);
    // richting omlaag, binnen een kegel van spread graden
    const a = deg_to_rad(s.spread) * Math.random();
    const b = Math.random() * Math.PI * 2;
    this.vel[i].set(Math.sin(a) * Math.cos(b), -Math.cos(a), Math.sin(a) * Math.sin(b)).multiplyScalar(randf_range(s.v_min, s.v_max));
    this.live[i] = true;
  }

  update(dt: number): void {
    if (!this.emitting && this.alive === 0) {
      if (this.mesh.visible) this.mesh.visible = false;
      return;
    }
    const s = this.set;
    // camera in de assen van het raam (voor het draaien naar de camera)
    const cam = G.camera;
    if (cam) {
      cam.updateWorldMatrix(true, false);
      this.parent.updateWorldMatrix(true, false);
      this.parent.worldToLocal(_cam.setFromMatrixPosition(cam.matrixWorld));
    }
    this.alive = 0;
    for (let i = 0; i < s.amount; i++) {
      this.age[i] += dt;
      if (this.age[i] >= s.lifetime || (this.age[i] >= 0 && !this.live[i])) {
        // nieuwe ronde: opnieuw zenden, of uit als het zenden gestopt is
        if (this.age[i] >= s.lifetime) this.age[i] = this.age[i] % s.lifetime;
        if (this.emitting) this.spawn(i);
        else this.live[i] = false;
      }
      if (this.age[i] < 0 || !this.live[i]) {
        this.mesh.setMatrixAt(i, _zero);
        continue;
      }
      this.alive++;
      const v = this.vel[i];
      v.addScaledVector(GRAVITY, dt);
      const p = this.pos[i].addScaledVector(v, dt);
      _q.setFromAxisAngle(_y, Math.atan2(_cam.x - p.x, _cam.z - p.z));
      _m.compose(p, _q, _s.set(1, 1, 1));
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = this.alive > 0;
  }
}
