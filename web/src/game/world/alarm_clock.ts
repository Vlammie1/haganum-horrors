import * as THREE from "three";
import { Events, G, Processor, gpos } from "../../engine/core";
import { AudioStreamPlayer3D, loadStream } from "../../engine/audio";
import { Sfx } from "../sfx";
import { add_to_group, build_parts, cyl_part, std_mat } from "./common";

/**
 * scripts/world/alarm_clock.gd. Een gegooide wekker. Hij tikt een paar seconden en gaat dan
 * rinkelen: het monster komt erop af, waar in het gebouw het ook is (Events.lure), behalve als
 * het je van dichtbij achternazit. Zo lok je het weg. Daarna blijft hij stil liggen.
 *
 * Godot gebruikt een RigidBody3D (bol van 6 cm, 0,4 kg, botst met laag 1). Hier: eenvoudige
 * eigen fysica tegen G.physics (vallen, stuiteren zonder terugveren, wrijving, rollen).
 * Ontstaat bij het gooien: AlarmClock.spawn(plek, linear_velocity, angular_velocity).
 */
const RADIUS = 0.06;
const GRAVITY = 9.8;

export class AlarmClock implements Processor {
  static readonly TICK_SECONDS = 3.0;
  static readonly RING_SECONDS = 7.0;

  _t = 0.0;
  _ringing = false;
  _done = false;
  _audio: AudioStreamPlayer3D;
  _noise_t = 0.0;
  _landed = false;
  root: THREE.Object3D;
  linear_velocity = new THREE.Vector3();
  angular_velocity = new THREE.Vector3();
  private sleeping = false;
  private still = 0;
  private stop_proc: (() => void) | null = null;
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private dq = new THREE.Quaternion();
  private axis = new THREE.Vector3();

  constructor(pos: THREE.Vector3) {
    this.root = new THREE.Object3D();
    this.root.name = "Wekker";
    this.root.position.copy(pos);
    this._audio = new AudioStreamPlayer3D();
  }

  /** Godot: AlarmClock.new(), add_child, global_position, linear_velocity, angular_velocity (Player.throw_alarm). */
  static spawn(pos: THREE.Vector3, linear_velocity: THREE.Vector3, angular_velocity: THREE.Vector3): AlarmClock {
    const c = new AlarmClock(pos);
    c.linear_velocity.copy(linear_velocity);
    c.angular_velocity.copy(angular_velocity);
    c._ready();
    return c;
  }

  _ready(): void {
    add_to_group(this, "alarm_clock");
    G.scene.add(this.root);
    const mesh = new THREE.Object3D();
    mesh.rotation.x = Math.PI / 2;
    this.root.add(mesh);
    build_parts([cyl_part(0.055, 0.04, [0, 0, 0], [0, 0, 0], std_mat([0.55, 0.12, 0.1]))], mesh);
    this._audio.unit_size = 5.0;
    this._audio.max_distance = 60.0;
    this._audio.node = this.root;
    this._play("wekker_tik", -6.0, true);
    this.stop_proc = G.add(this);
  }

  /** Godot: global_position */
  get global_position(): THREE.Vector3 {
    return gpos(this.root);
  }

  _play(file: string, db: number, loop: boolean): void {
    this._audio.stop();
    this._audio.stream = loadStream(file + ".ogg", loop);
    this._audio.volume_db = db;
    this._audio.play();
  }

  physics_process(delta: number): void {
    if (!this.sleeping) this.step(delta);
    if (this._done) {
      if (this.sleeping) {
        this.stop_proc?.();
        this.stop_proc = null;
      }
      return;
    }
    this._t += delta;
    if (!this._ringing && this._t >= AlarmClock.TICK_SECONDS) {
      this._ringing = true;
      this._play("wekker_bel", 6.0, true);
      Events.lure.emit(this.global_position.clone());
    }
    if (this._ringing) {
      // rinkelen: de hele tijd een hard geluid op deze plek
      this._noise_t -= delta;
      if (this._noise_t <= 0.0) {
        this._noise_t = 0.6;
        Events.make_noise(this.global_position, 24.0);
      }
      if (this._t >= AlarmClock.TICK_SECONDS + AlarmClock.RING_SECONDS) {
        this._done = true;
        this._audio.stop();
      }
    }
  }

  /** Eén stap van de bol: zwaartekracht, verplaatsen met een straal (continuous_cd), botsen. */
  private step(dt: number): void {
    const v = this.linear_velocity;
    v.y -= GRAVITY * dt;
    const p = this.root.position;
    let left = dt;
    let touched = false;
    for (let iter = 0; iter < 3 && left > 0; iter++) {
      const len = v.length() * left;
      if (len < 1e-6) break;
      this.from.copy(p);
      this.to.copy(p).addScaledVector(v, left);
      // straal vanaf het midden, verlengd met de straal van de bol
      const dir = this.axis.copy(v).normalize();
      const hit = G.physics.raycast(this.from, this.to.clone().addScaledVector(dir, RADIUS), 1);
      if (!hit) {
        p.copy(this.to);
        break;
      }
      touched = true;
      const n = hit.normal;
      if (n.dot(dir) > 0) n.negate();
      // tot tegen de muur of vloer: het midden op een straal afstand van het raakvlak
      const travel = Math.min(len, Math.max(0, hit.distance - RADIUS));
      p.copy(hit.point).addScaledVector(n, RADIUS + 0.001);
      left -= left * (travel / Math.max(len, 1e-6));
      // geen terugveren (Godot: bounce 0), wrijving op de rest
      const vn = v.dot(n);
      if (vn < 0) v.addScaledVector(n, -vn);
      v.multiplyScalar(0.85);
      this.angular_velocity.multiplyScalar(0.7);
      if (!this._landed) {
        this._landed = true;
        Sfx.play_at(this, "thud", this.global_position, -10.0, 1.6);
      }
    }
    // op de grond rollen en tot stilstand komen
    if (touched) {
      if (v.lengthSq() < 0.01) v.set(0, 0, 0);
    }
    const w = this.angular_velocity.length();
    if (w > 1e-4) {
      this.dq.setFromAxisAngle(this.axis.copy(this.angular_velocity).divideScalar(w), w * dt);
      this.root.quaternion.premultiply(this.dq);
    }
    this.root.updateMatrixWorld(true);
    // slapen als hij stil ligt (vloer direct onder de bol)
    if (v.lengthSq() < 0.0004 && G.physics.raycast(this.from.copy(p), this.to.copy(p).setY(p.y - RADIUS - 0.01), 1)) {
      this.still += dt;
      this.angular_velocity.multiplyScalar(0.8);
      if (this.still > 0.3) this.sleeping = true;
    } else this.still = 0;
    if (p.y < -50) this.sleeping = true;
  }
}
