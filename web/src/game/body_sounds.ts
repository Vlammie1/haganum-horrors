import { AudioStreamPlayer } from "../engine/audio";
import { clampf, lerpf, randf_range } from "../engine/core";
import { MonsterVoice } from "./enemies/monster_voice";

/**
 * scripts/game/body_sounds.gd. Je eigen lichaam: hartslag en ademhaling, gestuurd door angst (de
 * regie rekent die uit de afstand tot het monster) en door inspanning (rennen tot je stamina op
 * is). Angst begint al ver voordat je het monster hoort: eerst een zachte, rustige hartslag die
 * sneller en harder wordt, dan een adem die gaat haperen en ten slotte hijgen.
 * Elke slag en elke ademteug is een losse opname (tools/make_spanning.py), zodat het tempo kan
 * veranderen zonder dat de klank hoger of lager wordt.
 */
export class BodySounds {
  /** Onder deze angst hoor je je hart niet. */
  static readonly HEART_MIN = 0.06;
  /** Onder deze spanning (angst of inspanning) hoor je je adem niet. */
  static readonly BREATH_MIN = 0.1;

  _heart!: AudioStreamPlayer;
  _breath!: AudioStreamPlayer;
  _beat_t = 0.0;
  _breath_t = 0.0;
  _inhale = true;
  /** Hoorbaar maken voor tests en de HUD (0..1). */
  heart_level = 0.0;
  breath_level = 0.0;

  _ready(): void {
    this._heart = new AudioStreamPlayer(MonsterVoice.load_wav("hart"));
    this._breath = new AudioStreamPlayer();
  }

  /** fear en exertion 0..1; hidden: in een kast (de adem klinkt dichterbij en benauwder). */
  update(delta: number, fear: number, exertion: number, hidden: boolean): void {
    // hart: tempo van 62 naar 150 per minuut, rennen telt mee voor het tempo
    this.heart_level = clampf((fear - BodySounds.HEART_MIN) / (1.0 - BodySounds.HEART_MIN), 0.0, 1.0);
    const bpm = lerpf(62.0, 150.0, Math.max(fear, exertion * 0.6));
    this._beat_t -= delta;
    if (this._beat_t <= 0.0) {
      this._beat_t = (60.0 / bpm) * randf_range(0.97, 1.03);
      if (this.heart_level > 0.0 && this._heart.stream) {
        this._heart.volume_db = lerpf(-38.0, -2.0, Math.pow(this.heart_level, 0.8));
        this._heart.pitch_scale = lerpf(0.96, 1.05, this.heart_level) * randf_range(0.98, 1.02);
        this._heart.play();
      }
    }
    // adem: rustig, gespannen of hijgend; sneller naarmate de spanning stijgt
    const tense = Math.max(fear, exertion);
    this.breath_level = clampf((tense - BodySounds.BREATH_MIN) / (1.0 - BodySounds.BREATH_MIN), 0.0, 1.0);
    this._breath_t -= delta;
    if (this._breath_t > 0.0) return;
    let mode = tense < 0.4 ? 1 : tense < 0.75 ? 2 : 3;
    // uitputting na rennen klinkt altijd hijgend
    if (exertion > 0.7) mode = 3;
    const file = `adem_${this._inhale ? "in" : "uit"}_${mode}`;
    const st = MonsterVoice.load_wav(file);
    // Godot: st.get_length(); zolang het bestand nog laadt, net als zonder bestand 1 s
    const length = st.buffer ? st.length : 1.0;
    // een hele ademhaling (in en uit) duurt van 4,5 s (rustig) tot 1,1 s (hijgen)
    const cycle = lerpf(4.5, 1.1, tense);
    const part = cycle * (this._inhale ? 0.42 : 0.58);
    this._breath_t = Math.max(part, length * 0.92);
    if (this.breath_level > 0.0) {
      this._breath.stream = st;
      let db = lerpf(-34.0, -9.0, this.breath_level);
      if (hidden) db += 3.0;
      this._breath.volume_db = db + randf_range(-1.5, 1.0);
      this._breath.pitch_scale = randf_range(0.95, 1.05);
      this._breath.play();
    }
    this._inhale = !this._inhale;
  }

  stop(): void {
    this._heart.stop();
    this._breath.stop();
    this.heart_level = 0.0;
    this.breath_level = 0.0;
  }
}
