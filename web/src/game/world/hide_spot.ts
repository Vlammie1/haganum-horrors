import * as THREE from "three";
import { Events, G, Processor, clampf, gpos, move_toward } from "../../engine/core";
import { AudioStreamPlayer3D, loadStream } from "../../engine/audio";
import type { ObjInstance } from "../../engine/world";
import { Sfx } from "../sfx";
import { QUAD_OUT, Tween, node_of } from "./common";

/**
 * scripts/world/hide_spot.gd. Metalen kast waar je in kunt kruipen. Binnen zie je door de
 * spleten van de deur, en met Q (of de rechtermuisknop) duw je de deur op een kier om te gluren.
 * Gluren is niet zonder gevaar: staat het monster vlak voor de kast en kijkt het ernaar, dan kan
 * het je oog zien (met je lamp aan van veel verder). Licht in een dichte kast schijnt door de
 * spleten.
 * Docenten maken een kast nooit open. Het monster wel, maar alleen als het hoort dat je erin
 * zit: als je in de kast schuifelt of bukt, een blikje opent of de radar laat piepen. Stil
 * zitten is veilig, ook als het monster je net achterna zat; het zachte klikken van de deur
 * als je erin kruipt hoort het niet. Zie Teacher._closet_heard en Player._hide_tick.
 *
 * Wanden en deur komen uit de export; hier draait alleen het scharnier van de deur.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export class HideSpot implements Processor {
  /** Kleiner dan dit hoort het monster niet uit de kast (zie Teacher.CLOSET_MIN). */
  static readonly DOOR_CLICK = 1.6;

  static _light_said = false;

  yaw = 0.0;
  occupied = false;
  /** Is de deur er net door het monster af gerukt? */
  ripped = false;
  /** Hoe ver de deur op een kier staat (0 dicht, 1 kier om te gluren). */
  crack = 0.0;
  _crack_target = 0.0;
  _door_hinge: THREE.Object3D;
  private stop_proc: (() => void) | null = null;

  constructor(public inst: ObjInstance) {
    const v = inst.vars;
    this.yaw = Number(v.yaw ?? 0);
    this.crack = Number(v.crack ?? 0);
    this._crack_target = Number(v._crack_target ?? 0);
    this._door_hinge = node_of(inst, v._door_hinge) ?? inst.root;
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

  /**
   * Botsvorm van de kast (het monster kijkt erdoorheen als je door de kier gluurt). Godot geeft
   * de RID van het StaticBody3D; hier is de vertaling zelf de eigenaar van alle botsdozen van de
   * kast (DynBox.owner), dus die gaat in de exclude-lijst van G.physics.raycast.
   */
  body_rid(): unknown {
    return this;
  }

  get_prompt(player: any): string {
    if (player?.hidden_in === this) return "Uit de kast  (Q: gluren)";
    return this.occupied ? "" : "In de kast kruipen";
  }

  interact(player: any): void {
    if (player?.hidden_in === this) {
      player.leave_hide();
      this.occupied = false;
    } else if (!this.occupied) {
      this.occupied = true;
      player.enter_hide(this);
      // je kunt niet weten dat je lamp je verraadt als niemand het zegt (eenmaal per ronde)
      if (!HideSpot._light_said && player.light_visible?.()) {
        HideSpot._light_said = true;
        Events.say("Je licht schijnt door de spleten. Doe het uit met F.", 3.5);
      }
    }
    const up = this.global_position.add(new THREE.Vector3(0, 1, 0));
    Sfx.play_at(this, "latch", up, -8.0);
    // het zachte klikken van de deur: een docent vlakbij hoort het, het monster niet (onder
    // CLOSET_MIN), zodat je je ook tijdens een jacht nog kunt verstoppen
    Events.make_noise(up, HideSpot.DOOR_CLICK);
    this.set_crack(0.0);
  }

  /** Deur op een kier (gluren) of weer dicht. Zacht, zonder geluid dat het monster hoort. */
  set_crack(amount: number): void {
    this._crack_target = clampf(amount, 0.0, 1.0);
    if (this.crack !== this._crack_target && !this.stop_proc) this.stop_proc = G.add(this);
  }

  process(delta: number): void {
    if (this.ripped || Math.abs(this.crack - this._crack_target) < 1e-5) {
      // Godot slaat _process dan over; hier staat hij uit tot er weer iets verandert
      this.stop_proc?.();
      this.stop_proc = null;
      return;
    }
    this.crack = move_toward(this.crack, this._crack_target, delta * 2.5);
    this.set_door(13.0 * this.crack);
  }

  private set_door(deg: number): void {
    this._door_hinge.rotation.y = (deg * Math.PI) / 180;
    this.inst.touch();
  }

  /** Het monster duwt de deur heel langzaam open (in seconds), met een piep. Daarna rip_open. */
  async creep_open(seconds: number): Promise<void> {
    if (this.ripped) return;
    this.ripped = true;
    Sfx.play_at(this, "creak", this.global_position.add(new THREE.Vector3(0, 1, 0)), 0.0, 0.55, 30.0);
    const h = this._door_hinge;
    const get = () => (h.rotation.y * 180) / Math.PI;
    const set = (v: number) => this.set_door(v);
    new Tween()
      .tween_property(get, set, 9.0, seconds * 0.35)
      .tween_interval(seconds * 0.2)
      .tween_property(get, set, 42.0, seconds * 0.45);
    await G.timer(seconds);
    this.ripped = false;
  }

  /** Het monster rukt de deur open. */
  rip_open(): void {
    if (this.ripped) return;
    this.ripped = true;
    const ap = new AudioStreamPlayer3D(loadStream("kast_open.ogg"), 8.0);
    ap.unit_size = 6.0;
    ap.max_distance = 45.0;
    const at = new THREE.Object3D();
    at.position.set(0, 1.2, -0.3);
    this.inst.root.add(at);
    ap.node = at;
    ap.onFinished = () => at.removeFromParent();
    ap.play();
    const up = this.global_position.add(new THREE.Vector3(0, 1, 0));
    Sfx.play_at(this, "metal_heavy", up, 0.0, 0.8, 40.0);
    Sfx.play_at(this, "latch", up, 2.0, 0.6, 30.0);
    const h = this._door_hinge;
    const get = () => (h.rotation.y * 180) / Math.PI;
    const set = (v: number) => this.set_door(v);
    new Tween()
      .tween_property(get, set, 125.0, 0.18, QUAD_OUT)
      .tween_property(get, set, 112.0, 0.25)
      // na een tijdje valt hij weer half dicht
      .tween_interval(6.0)
      .tween_property(get, set, 25.0, 1.5)
      .tween_callback(() => {
        this.ripped = false;
        this.crack = 25.0 / 13.0;
        if (!this.stop_proc) this.stop_proc = G.add(this);
      });
  }

  /** Plek van de ogen in de kast, kijkend door de deur. */
  eye_transform(): THREE.Matrix4 {
    return new THREE.Matrix4().makeTranslation(0, 1.62, 0.02).premultiply(this.global_transform);
  }

  exit_position(): THREE.Vector3 {
    return new THREE.Vector3(0, 0.05, -0.75).applyMatrix4(this.global_transform);
  }
}
