import * as THREE from "three";
import { AudioStreamPlayer3D, Stream, loadStream } from "../../engine/audio";
import { Sfx } from "../sfx";
import { Events, G, clampf, lerpf, move_toward, randf, randf_range } from "../../engine/core";

/**
 * scripts/enemies/monster_voice.gd. Geluidslagen van het monster. Aan wat je hoort weet je hoe
 * dichtbij het is:
 *   ver (24 tot ongeveer 35 m): alleen dof gerommel en zware stappen, zacht
 *   middel (9 tot 24 m): ademhaling en af en toe een grom
 *   dichtbij (onder 9 m): natte klikken, knakkende gewrichten en raspende adem
 * Een gil als het je ziet, snuiven als het bij een deur of kast staat te ruiken.
 * Verder dan ongeveer 35 m hoor je het niet: dan waarschuwt alleen je eigen hartslag
 * (BodySounds), die al vanaf 45 m begint. Geluiden komen uit tools/make_sounds.py en
 * make_spanning.py (public/snd).
 *
 * Het bootst ook na. Alles wat je hoort en niet zelf doet, is het monster:
 *   echo      een tijdje zet het een stap vlak na elke stap van jou, en nog een paar als je stopt
 *   lokken    een kinderstem, een sleutelbos of een piepende deur, vanaf de plek waar het staat
 *   stilte    soms vallen alle lagen (en je hartslag, zie Director) even weg terwijl het vlakbij is
 *   tellen    ingevouwen telt het fluisterend af (Teacher.hiding); tools/make_nablijver_stem.py
 */
export const FAR = 24.0;
export const NEAR = 9.0;

export class MonsterVoice extends THREE.Object3D {
  /** de speler (iets met global_position) */
  player: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** de docent waar deze stem bij hoort (Godot: get_parent()) */
  host: { _body: unknown } | null = null;
  _rumble!: AudioStreamPlayer3D;
  _breath!: AudioStreamPlayer3D;
  _rasp!: AudioStreamPlayer3D;
  _clicks!: AudioStreamPlayer3D;
  _oneshot!: AudioStreamPlayer3D;
  _growl_t = 4.0;
  /** Afstand tot de speler bij de laatste update (voor tests en de regie). */
  distance = 999.0;
  /** Mag het nu nabootsen en stil worden? (Teacher zet dit uit tijdens een jacht of een scène.) */
  may_mimic = false;
  /** Zolang dit loopt is het monster stil. */
  hush = 0.0;
  _hush_cd = 60.0;
  _mimic_cd = 30.0;
  _echo_left = 0.0;
  _echo_cd = 25.0;
  _echo_player!: AudioStreamPlayer3D;
  _steps_heard = 0;
  _since_step = 99.0;
  _count_n = 0;
  _count_t = 0.0;
  private _high!: THREE.Object3D;
  private _low!: THREE.Object3D;
  private _on_step = (bank: string) => void this._on_player_step(bank);
  private _all: AudioStreamPlayer3D[] = [];

  _ready(): void {
    this._rumble = this._loop("monster_rommel", 34.0, 6.0);
    this._breath = this._loop("monster_adem", 24.0, 3.0);
    this._rasp = this._loop("monster_rasp", 12.0, 2.0);
    this._clicks = this._loop("monster_klik", 12.0, 2.0);
    this._oneshot = new AudioStreamPlayer3D();
    this._oneshot.unit_size = 8.0;
    this._oneshot.max_distance = 45.0;
    this._high = this._at(1.8);
    this._low = this._at(1.0);
    this._oneshot.node = this._high;
    this._all.push(this._oneshot);
    this._echo_player = new AudioStreamPlayer3D();
    this._echo_player.unit_size = 3.5;
    this._echo_player.max_distance = 26.0;
    this._echo_player.node = this._at(0.1);
    this._all.push(this._echo_player);
    Events.player_step.connect(this._on_step);
  }

  /** Een knoop op hoogte y (Godot: position.y van de speler). */
  private _at(y: number): THREE.Object3D {
    const n = new THREE.Object3D();
    n.position.y = y;
    this.add(n);
    return n;
  }

  _loop(file_name: string, max_d: number, unit: number): AudioStreamPlayer3D {
    const p = new AudioStreamPlayer3D();
    p.stream = MonsterVoice.load_wav(file_name, true);
    p.max_distance = max_d;
    p.unit_size = unit;
    p.volume_db = -80.0;
    p.node = this._at(1.7);
    this._all.push(p);
    // elke lus op een andere plek beginnen, zodat het niet gelijk loopt
    if (p.stream) p.play(randf() * 3.0);
    return p;
  }

  /** Laadt assets/sounds/<naam> (in de webversie: public/snd/<naam>.ogg); met loop als naadloze lus. */
  static load_wav(file_name: string, loop = false): Stream {
    return loadStream(file_name + ".ogg", loop);
  }

  /** agitated 0..1 (jagen) maakt adem en klikken harder en grommen vaker. */
  update_voice(delta: number, agitated: number, moving: boolean): void {
    if (!this.player) return;
    const pp: THREE.Vector3 = this.player.global_position ?? this.player.position;
    this.distance = this.getWorldPosition(new THREE.Vector3()).distanceTo(pp);
    const d = this.distance;
    this._mimic_tick(delta, d);
    if (this.hush > 0.0) {
      this.hush -= delta;
      this._quiet(delta);
      return;
    }
    // zachte overgangen tussen de lagen, zodat je hoort dat het nadert
    const far_w = clampf((d - 6.0) / 18.0, 0.25, 1.0);
    const mid_w = d > NEAR ? clampf(1.0 - Math.abs(d - 15.0) / 13.0, 0.0, 1.0) : 0.75;
    const near_w = clampf((NEAR + 3.0 - d) / 6.0, 0.0, 1.0);
    this._fade_to(this._rumble, lerpf(-40.0, -6.0, far_w) + (moving ? 3.0 : -4.0), delta);
    this._fade_to(this._breath, lerpf(-50.0, -4.0, mid_w) + agitated * 4.0, delta);
    this._fade_to(this._rasp, lerpf(-60.0, 0.0, near_w) + agitated * 3.0, delta);
    this._fade_to(this._clicks, lerpf(-60.0, -2.0, near_w * (0.6 + 0.4 * agitated)), delta);
    this._growl_t -= delta * (1.0 + agitated * 1.5);
    if (this._growl_t <= 0.0) {
      this._growl_t = randf_range(5.0, 11.0);
      if (d < FAR) this.growl();
    }
  }

  _fade_to(p: AudioStreamPlayer3D, db: number, delta: number): void {
    if (!p.stream) return;
    p.set_volume_db(move_toward(p.volume_db, db, delta * 30.0));
  }

  private _open_jaw(amount: number): void {
    const body = this.host?._body as { open_jaw?: (a: number) => void } | undefined;
    body?.open_jaw?.(amount);
  }

  private _quiet(delta: number): void {
    for (const p of [this._rumble, this._breath, this._rasp, this._clicks]) this._fade_to(p, -80.0, delta * 2.0);
  }

  /** Als kind is het stil, op het tellen na. Geeft true als het klaar is (tien). */
  count_tick(delta: number): boolean {
    if (this.player) this.distance = this.getWorldPosition(new THREE.Vector3()).distanceTo(this.player.global_position ?? this.player.position);
    this._quiet(delta);
    this._count_t -= delta;
    if (this._count_t > 0.0) return false;
    if (this._count_n >= 10) return true;
    this._count_n += 1;
    this._count_t = randf_range(2.6, 3.4) + (this._count_n === 10 ? 1.6 : 0.0);
    this.say("nablijver_tel_" + this._count_n, 0.0, 24.0, true);
    return false;
  }

  start_count(): void {
    this._count_n = 0;
    this._count_t = 1.5;
  }

  /** Een geluid vanaf de plek van het monster. low: op kinderhoogte. */
  say(file_name: string, db = 0.0, max_d = 34.0, low = false): void {
    this._oneshot.node = low ? this._low : this._high;
    this._oneshot.stream = MonsterVoice.load_wav(file_name);
    this._oneshot.pitch_scale = randf_range(0.97, 1.03);
    this._oneshot.volume_db = db;
    this._oneshot.max_distance = max_d;
    this._oneshot.play();
  }

  /** Een gewricht verspringt (zie MonsterBody.on_crack). */
  crack(part: number): void {
    this.say("nablijver_knak_" + (Math.floor(Math.random() * 4) + 1), -3.0 + part, 36.0);
  }

  private _mimic_tick(delta: number, d: number): void {
    this._since_step += delta;
    if (!this.may_mimic) {
      this._echo_left = 0.0;
      this.hush = 0.0;
      return;
    }
    this._hush_cd -= delta;
    this._mimic_cd -= delta;
    this._echo_cd -= delta;
    this._echo_left = Math.max(0.0, this._echo_left - delta);
    if (this._hush_cd <= 0.0 && d < 18.0) {
      this._hush_cd = randf_range(75.0, 130.0);
      this.hush = randf_range(8.0, 13.0);
    }
    if (this._echo_cd <= 0.0 && d > 4.0 && d < 20.0) {
      this._echo_cd = randf_range(45.0, 85.0);
      this._echo_left = randf_range(9.0, 15.0);
      this._steps_heard = 0;
    }
    if (this._echo_left > 0.0 && this._steps_heard > 3 && this._since_step > 0.9 && this._since_step < 5.0) {
      // je staat stil, maar er komen nog twee stappen
      this._echo_left = 0.0;
      this._steps_heard = 0;
      void this._extra_steps();
    }
    if (this._mimic_cd <= 0.0 && d > 7.0 && d < 32.0 && this._echo_left <= 0.0) {
      this._mimic_cd = randf_range(35.0, 70.0);
      this.lure_sound();
    }
  }

  /** Lokken: een kind dat roept, of iets waar je op afgaat. */
  lure_sound(): void {
    const k = Math.floor(Math.random() * 7);
    if (k < 4) this.say("nablijver_" + ["hallo", "iemand", "juf", "huis"][k], 2.0);
    else if (k === 4) this._echo("key", 2.0, 1.0);
    else if (k === 5) this._echo("creak", 0.0, 0.8);
    else this._echo("latch", 2.0, 0.9);
  }

  private _echo(bank: string, db: number, pitch: number): void {
    this._echo_player.stream = Sfx.get_stream(bank);
    this._echo_player.volume_db = db;
    this._echo_player.pitch_scale = pitch * randf_range(0.95, 1.03);
    this._echo_player.play();
  }

  private async _on_player_step(bank: string): Promise<void> {
    this._since_step = 0.0;
    if (this._echo_left <= 0.0) return;
    this._steps_heard += 1;
    await G.timer(randf_range(0.24, 0.3));
    if (this.may_mimic) this._echo(bank, -5.0, 0.92);
  }

  private async _extra_steps(): Promise<void> {
    for (let i = 0; i < 2; i++) {
      this._echo("step_tile", -4.0 + i, 0.88);
      await G.timer(0.52);
    }
  }

  growl(): void {
    this._oneshot.node = this._high;
    const st = MonsterVoice.load_wav("monster_grom_" + (Math.floor(Math.random() * 3) + 1));
    this._oneshot.stream = st;
    this._oneshot.pitch_scale = randf_range(0.85, 1.05);
    this._oneshot.volume_db = 2.0;
    this._oneshot.max_distance = 36.0;
    this._oneshot.play();
    this._open_jaw(0.9);
  }

  /** Snuiven: het ruikt aan een deur of een kast. */
  sniff(): void {
    const st = MonsterVoice.load_wav("monster_snuif");
    if (!st) return;
    this._oneshot.stream = st;
    this._oneshot.pitch_scale = randf_range(0.85, 1.0);
    this._oneshot.volume_db = 0.0;
    this._oneshot.max_distance = 30.0;
    this._oneshot.play();
  }

  /** De gil als het je ziet: overal in de buurt goed te horen. */
  scream(): void {
    this._oneshot.stream = MonsterVoice.load_wav("monster_gil");
    this._oneshot.pitch_scale = randf_range(0.92, 1.05);
    this._oneshot.volume_db = 8.0;
    this._oneshot.max_distance = 60.0;
    this._oneshot.play();
    this._open_jaw(1.0);
  }

  /** Godot: queue_free (alle lussen stoppen). */
  stop_all(): void {
    this.may_mimic = false;
    Events.player_step.disconnect(this._on_step);
    for (const p of this._all) p.stop();
  }
}
