import { AudioStreamPlayer } from "../engine/audio";
import { clampf, lerpf, randf_range } from "../engine/core";
import { MonsterVoice } from "./enemies/monster_voice";

/**
 * scripts/game/body_sounds.gd. Je eigen lichaam: je hartslag, gestuurd door angst (de regie
 * rekent die uit de afstand tot het monster) en door inspanning (rennen tot je stamina op is).
 * Angst begint al ver voordat je het monster hoort: eerst een zachte, rustige hartslag die
 * sneller en harder wordt. Elke slag is een losse opname (tools/make_spanning.py), zodat het tempo
 * kan veranderen zonder dat de klank hoger of lager wordt. Geen ademhaling: de berekende adem
 * klonk niet als adem.
 */
export class BodySounds {
  /** Onder deze angst hoor je je hart niet. */
  static readonly HEART_MIN = 0.06;

  _heart!: AudioStreamPlayer;
  _beat_t = 0.0;
  /** Hoorbaar maken voor tests en de HUD (0..1). */
  heart_level = 0.0;
  /** De slag van nu (1 op de slag, zakt snel weg): de randen van het beeld kloppen mee. */
  pulse = 0.0;

  _ready(): void {
    this._heart = new AudioStreamPlayer(MonsterVoice.load_wav("hart"));
  }

  /** fear en exertion 0..1; hidden: in een kast. */
  update(delta: number, fear: number, exertion: number, _hidden: boolean): void {
    // hart: tempo van 62 naar 150 per minuut, rennen telt mee voor het tempo
    this.heart_level = clampf((fear - BodySounds.HEART_MIN) / (1.0 - BodySounds.HEART_MIN), 0.0, 1.0);
    const bpm = lerpf(62.0, 150.0, Math.max(fear, exertion * 0.6));
    this._beat_t -= delta;
    this.pulse = Math.max(0.0, this.pulse - this.pulse * delta * 7.0);
    if (this._beat_t <= 0.0) {
      this._beat_t = (60.0 / bpm) * randf_range(0.97, 1.03);
      this.pulse = this.heart_level;
      if (this.heart_level > 0.0 && this._heart.stream) {
        this._heart.volume_db = lerpf(-38.0, -2.0, Math.pow(this.heart_level, 0.8));
        this._heart.pitch_scale = lerpf(0.96, 1.05, this.heart_level) * randf_range(0.98, 1.02);
        this._heart.play();
      }
    }
  }

  stop(): void {
    this._heart.stop();
    this.pulse = 0.0;
    this.heart_level = 0.0;
  }
}
