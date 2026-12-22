import * as THREE from "three";
import { building } from "../data";
import { G } from "../engine/core";
import { Dict, LampRec } from "../engine/pack";
import { MaterialRegistry, srgb } from "./materials";
import { updateBaked } from "./lightmap";
import { MAX_FOG_LAMPS, lightBoxUniforms, renderConfig, volumeUniforms } from "./volumetric";

/**
 * De lampen van het gebouw (FlickerLight in Godot, scripts/world/flicker_light.gd): elke lamp
 * heeft een toestand ("on", "flicker", "dead"), knippert, sterft bij de stroomstoring en bromt.
 * De regie laat af en toe een lamp in de buurt even aanspringen (flare: een dode lamp die
 * sputterend aangaat, een tijdje brandt en weer uitvalt) of even uitvallen (outage). Na de
 * stroomstoring is alles wat nog brandt kil en bleek (_go_cold).
 *
 * Tekenen: de GPU rekent per pixel maar een paar lampen. Een vaste pool van echte lichtbronnen
 * springt steeds naar de lampen die er nu het meest toe doen (dichtbij, fel, in jouw ruimte).
 * Elke lamp schijnt alleen in de doos van zijn eigen ruimte, zodat er geen licht door muren lekt.
 * Het gloeiende deel van alle 314 lampen zit in de vaste geometrie; hoe fel het gloeit staat
 * per lamp in een kleine textuur (MaterialRegistry.setLamp).
 */
/**
 * Na de stroomstoring brandt niets meer warm en goudgeel: wat nog brandt (noodstroom, of een
 * lamp die even aanspringt) is kil en bleek. Zo lijkt een lichtvlek nooit op een sleutel.
 */
export const COLD: [number, number, number] = [0.8, 0.9, 0.86];

export class Lamp {
  pos: THREE.Vector3;
  color: THREE.Color;
  linear: THREE.Color;
  box: THREE.Box3;
  /** Godot: _lit, en de sterkte uit _apply(on, strength) */
  lit = true;
  strength = 1;
  dying = 0;
  timer = Math.random() * 2;
  burst = 0;
  /** het brommen (zie set_hum); de regie zet het aan voor de lampen vlak bij de speler */
  hum = false;
  /** Tijdelijk aan (flare) of tijdelijk uit (outage): resterende tijd, en het sputteren aan het begin. */
  _flare = 0.0;
  _out = 0.0;
  _sputter = 0.0;
  /** al kil gemaakt (Godot: color == COLD) */
  cold = false;
  /** het lampensysteem waar deze lamp bij hoort (voor flare en outage) */
  sys: LampSystem | null = null;
  constructor(public id: number, public rec: LampRec, public state: string, box: THREE.Box3) {
    this.pos = new THREE.Vector3(...rec.pos);
    this.color = new THREE.Color().setRGB(rec.color[0], rec.color[1], rec.color[2], THREE.SRGBColorSpace);
    this.linear = this.color;
    this.box = box;
  }
  get energy(): number {
    return this.rec.energy;
  }
  get range(): number {
    return this.rec.range;
  }
  get group(): string {
    return this.rec.group;
  }
  /** Godot: group_tag */
  get group_tag(): string {
    return this.rec.group;
  }
  /** Godot: global_position (de plek van het licht) */
  get global_position(): THREE.Vector3 {
    return this.pos;
  }
  /** Godot: is_lit() */
  is_lit(): boolean {
    return this.lit && (this.state !== "dead" || this._flare > 0.0);
  }
  /** Godot: flare(seconds) */
  flare(seconds: number): void {
    this.sys?.flare(this, seconds);
  }
  /** Godot: outage(seconds) */
  outage(seconds: number): void {
    this.sys?.outage(this, seconds);
  }
  /** Brandt hij nu tijdelijk (flare)? */
  flaring(): boolean {
    return this._flare > 0.0;
  }
  /** hoe fel de lamp nu schijnt (0..) */
  get level(): number {
    return this.is_lit() ? this.strength : 0;
  }
}

/** Ruimte (uit building.json) waar een punt in ligt, iets ruimer: daar blijft het licht in. */
function roomBox(p: THREE.Vector3): THREE.Box3 {
  for (const l of (building.levels || []) as Dict[]) {
    const e = Number(l.elevation || 0);
    if (p.y < e - 0.2 || p.y > e + 9) continue;
    for (const r of (l.rooms || []) as Dict[]) {
      const rc = r.rect || [0, 0, 0, 0];
      const h = Number(r.height ?? l.height ?? 3.6);
      if (p.y > e + h + 1.5) continue;
      if (p.x > rc[0] && p.x < rc[0] + rc[2] && p.z > rc[1] && p.z < rc[1] + rc[3]) {
        return new THREE.Box3(new THREE.Vector3(rc[0] - 0.3, e - 0.3, rc[1] - 0.3), new THREE.Vector3(rc[0] + rc[2] + 0.3, e + h + 0.6, rc[1] + rc[3] + 0.3));
      }
    }
  }
  return new THREE.Box3(p.clone().subScalar(8), p.clone().addScalar(8));
}

export class LampSystem {
  lamps: Lamp[] = [];
  pool: THREE.PointLight[] = [];
  group = new THREE.Group();
  /** extra lichtjes van objecten (glans van een sleutel, scherm van de telefoon) */
  extras: { pos: THREE.Vector3; color: THREE.Color; energy: number; range: number; on: boolean }[] = [];
  private assigned: (Lamp | null)[] = [];
  /** lampen en lichtjes in de buurt, ook die nu uit zijn (voor de lichtkaart) */
  active: Lamp[] = [];
  private timer = 0;
  private fogLamps: Lamp[] = [];
  /** Godot: Sfx.play_at(self, "pop", ...) als een lamp sterft, aanspringt of weer uitvalt */
  onPop: (pos: THREE.Vector3, volume_db?: number, pitch?: number, max_distance?: number) => void = () => {};
  /** Godot: _hum.play() of _hum.stop() van een lamp buiten set_hum om (flare); volume in dB */
  onHum: (l: Lamp, on: boolean, volume_db: number) => void = () => {};

  constructor(recs: LampRec[], private reg: MaterialRegistry, private poolSize: number, private shadowSlots: number, shadowSize: number, soft = false) {
    this.group.name = "lampen";
    recs.forEach((r, i) => {
      const l = new Lamp(i, r, r.state, roomBox(new THREE.Vector3(...r.pos)));
      l.sys = this;
      this.lamps.push(l);
      this.apply(l, l.state !== "dead");
    });
    this.buildPool(shadowSize, soft);
  }

  /** De echte lichtbronnen (de pool) maken, met de schaduw voor de eerste shadowSlots. */
  private buildPool(shadowSize: number, soft: boolean): void {
    for (let i = 0; i < this.poolSize; i++) {
      const pl = new THREE.PointLight(0xffffff, 0, 8, 1.4);
      pl.castShadow = i < this.shadowSlots;
      if (pl.castShadow) {
        pl.shadow.mapSize.set(shadowSize, shadowSize);
        pl.shadow.bias = -0.002;
        pl.shadow.normalBias = 0.03;
        pl.shadow.camera.near = 0.1;
        pl.shadow.radius = soft ? 1 : 0;
      }
      this.pool.push(pl);
      this.group.add(pl);
      this.assigned.push(null);
      // de dozen van de ruimtes (lightBoxUniforms) groeien mee; langer dan de pool mag
      const u = lightBoxUniforms;
      while (u.uLightBoxMin.value.length < this.pool.length) {
        u.uLightBoxMin.value.push(new THREE.Vector3(-1e5, -1e5, -1e5));
        u.uLightBoxMax.value.push(new THREE.Vector3(1e5, 1e5, 1e5));
      }
    }
  }

  /**
   * Andere kwaliteit tijdens het spel: een pool van een andere grootte (en schaduw). Daarna moeten
   * de shaders opnieuw (het aantal lichten hoort erbij); dat doet src/render/apply_quality.ts.
   */
  resize(poolSize: number, shadowSlots: number, shadowSize: number, soft: boolean): void {
    for (const pl of this.pool) {
      this.group.remove(pl);
      pl.shadow?.map?.dispose();
      pl.dispose();
    }
    this.pool = [];
    this.assigned = [];
    this.poolSize = poolSize;
    this.shadowSlots = shadowSlots;
    this.buildPool(shadowSize, soft);
    this.timer = 0;
  }

  /** Godot: FlickerLight._apply(on, strength) */
  apply(l: Lamp, on: boolean, strength = 1): void {
    l.lit = on;
    l.strength = on ? strength : 0;
    this.reg.setLamp(l.id, l.linear, on ? 3 * strength : 0, on);
  }

  /** Godot: kill(after) */
  kill(l: Lamp, after = 0): void {
    if (l.state === "dead") return;
    if (after > 0) {
      setTimeout(() => this.kill(l, 0), after * 1000);
      return;
    }
    l.dying = 0.6 + Math.random() * 0.8;
  }

  /** Godot: turn_on() */
  turn_on(l: Lamp): void {
    l.state = "on";
    l.dying = 0;
    this.apply(l, true);
  }

  /**
   * Events.blackout: alle lampen worden kil (_go_cold), en die van de groep "blackout" sterven
   * binnen 0,8 s (Godot: _on_blackout).
   */
  blackout(): void {
    for (const l of this.lamps) {
      this._go_cold(l);
      if (l.group === "blackout") this.kill(l, Math.random() * 0.8);
    }
  }

  /** Godot: flare(seconds). Een dode lamp springt even aan: sputterend, dan een tijdje aan, dan weer uit. */
  flare(l: Lamp, seconds: number): void {
    if (l.dying > 0.0 || l._flare > 0.0 || l._out > 0.0 || l.state !== "dead") return;
    l._flare = seconds;
    l._sputter = 0.4 + Math.random() * 0.7;
    if (!l.cold) this._go_cold(l);
    this.onHum(l, true, -20.0);
    this.onPop(l.pos, -14.0, 1.2 + Math.random() * 0.3, 12.0);
  }

  /** Godot: outage(seconds). Een brandende lamp valt even uit (en springt dan weer aan). */
  outage(l: Lamp, seconds: number): void {
    if (l.dying > 0.0 || l._flare > 0.0 || l._out > 0.0 || l.state === "dead") return;
    l._out = seconds;
    l._sputter = 0.2 + Math.random() * 0.3;
  }

  /** Godot: _go_cold(). Kil en bleek, wat zwakker en met een kleiner bereik. */
  _go_cold(l: Lamp): void {
    l.cold = true;
    l.color = new THREE.Color().setRGB(COLD[0], COLD[1], COLD[2], THREE.SRGBColorSpace);
    l.linear = l.color;
    l.rec.energy *= 0.75;
    l.rec.range = Math.min(l.rec.range, 6.5);
    if (l.lit) this.apply(l, true);
  }

  /** Werklicht/verkennen: alles weer aan. */
  allOn(): void {
    for (const l of this.lamps) if (l.rec.state !== "dead") this.turn_on(l);
  }

  /** Een extra lichtje als lamp voor de pool (id -1: geen gloeiend materiaal, geen mist). */
  private extraLamps = new WeakMap<object, Lamp>();
  private extraLamp(e: LampSystem["extras"][number]): Lamp {
    let l = this.extraLamps.get(e);
    if (!l) {
      const rec = { pos: [e.pos.x, e.pos.y, e.pos.z], root: [e.pos.x, e.pos.y, e.pos.z], state: "on", group: "", fixture: "", energy: e.energy, range: e.range, color: [1, 1, 1], shadow: false, hang: 0, attenuation: 1.0, size: 0, fog: 0 } as LampRec;
      l = new Lamp(-1, rec, "on", roomBox(e.pos));
      this.extraLamps.set(e, l);
    }
    l.pos.copy(e.pos);
    l.color.copy(e.color);
    l.linear = l.color;
    l.rec.energy = e.energy;
    l.rec.range = e.range;
    l.lit = e.on;
    l.strength = 1;
    return l;
  }

  /** Godot: FlickerLight._process (flikkeren en sterven), en de pool naar de belangrijkste lampen. */
  update(dt: number, eye: THREE.Vector3): void {
    // extra lichtjes in de pool volgen hun object (energie verandert elk beeld)
    for (const l of this.assigned) {
      if (!l || l.id >= 0) continue;
      const e = this.extras.find((x) => this.extraLamps.get(x) === l);
      if (e) this.extraLamp(e);
      else l.lit = false;
    }
    for (const l of this.lamps) {
      if (l._flare > 0) {
        l._flare -= dt;
        l._sputter -= dt;
        if (l._flare <= 0) {
          this.apply(l, false);
          this.onHum(l, false, -80.0);
          this.onPop(l.pos, -10.0, 0.8 + Math.random() * 0.4, 14.0);
        } else if (l._sputter > 0 || l._flare < 0.5) {
          // aanspringen en uitvallen: sputteren
          this.apply(l, Math.random() < 0.5, 0.3 + Math.random() * 0.7);
        } else {
          // brandt, met af en toe een dip
          this.apply(l, true, Math.random() < 0.025 ? 0.25 : 0.85 + Math.random() * 0.15);
        }
        continue;
      }
      if (l._out > 0) {
        l._out -= dt;
        l._sputter -= dt;
        if (l._out <= 0) this.apply(l, true);
        else this.apply(l, l._sputter > 0 && Math.random() < 0.4, 0.4 + Math.random() * 0.6);
        continue;
      }
      if (l.dying > 0) {
        l.dying -= dt;
        this.apply(l, Math.random() < 0.45, 0.3 + Math.random() * 0.9);
        if (l.dying <= 0) {
          l.state = "dead";
          this.apply(l, false);
          this.onPop(l.pos);
        }
        continue;
      }
      if (l.state === "flicker") {
        l.timer -= dt;
        if (l.timer <= 0) {
          // meestal gewoon aan; af en toe (om de paar seconden) een kort salvo knipperingen
          if (l.lit) {
            this.apply(l, false);
            l.timer = 0.03 + Math.random() * 0.09;
            l.burst -= 1;
          } else {
            this.apply(l, true, 0.7 + Math.random() * 0.3);
            if (l.burst > 0) l.timer = 0.03 + Math.random() * 0.07;
            else {
              l.timer = 4 + Math.random() * 8;
              l.burst = 1 + Math.floor(Math.random() * 4);
            }
          }
        }
      }
    }
    this.timer -= dt;
    if (this.timer > 0) {
      this.applyPool();
      if (G.world?.light) updateBaked(this, dt, eye);
      return;
    }
    this.active.length = 0;
    this.timer = 0.15;
    const cand: [number, Lamp][] = [];
    for (const l of this.lamps) {
      if (l.pos.distanceToSquared(eye) < 26 * 26) this.active.push(l);
      // ook lampen die nu sputteren (sterven, even aanspringen of even uitvallen)
      if (!l.is_lit() && l.dying <= 0 && l._flare <= 0 && l._out <= 0) continue;
      const d2 = l.pos.distanceToSquared(eye);
      if (d2 > 26 * 26) continue;
      const inside = l.box.containsPoint(eye) ? 4 : 1;
      cand.push([(l.energy * inside) / (1 + d2), l]);
    }
    // lichtjes van objecten (glans van een sleutel, scherm van de telefoon): alleen van dichtbij
    for (const e of this.extras) {
      if (!e.on || e.energy <= 0) continue;
      const d2 = e.pos.distanceToSquared(eye);
      if (d2 > (e.range + 2.5) * (e.range + 2.5)) continue;
      const x = this.extraLamp(e);
      this.active.push(x);
      cand.push([e.energy / (1 + d2), x]);
    }
    cand.sort((a, b) => b[0] - a[0]);
    const picks = cand.slice(0, Math.max(this.poolSize, MAX_FOG_LAMPS)).map((c) => c[1]);
    const pool = picks.slice(0, this.poolSize);
    const shadowFirst = pool.filter((l) => l.rec.shadow).slice(0, this.shadowSlots);
    const rest = pool.filter((l) => !shadowFirst.includes(l));
    const ordered: (Lamp | null)[] = [];
    for (let i = 0; i < this.shadowSlots; i++) ordered.push(shadowFirst[i] || null);
    for (const l of rest) ordered.push(l);
    while (ordered.length < this.poolSize) ordered.push(null);
    this.assigned = ordered.slice(0, this.poolSize);
    const fog = picks.filter((l) => l.id >= 0).slice(0, renderConfig.fogLamps);
    volumeUniforms.uLampCount.value = fog.length;
    fog.forEach((l, i) => {
      volumeUniforms.uLampPos.value[i].set(l.pos.x, l.pos.y, l.pos.z, l.range);
      volumeUniforms.uLampBoxMin.value[i].copy(l.box.min);
      volumeUniforms.uLampBoxMax.value[i].copy(l.box.max);
    });
    this.fogLamps = fog;
    this.applyPool();
    if (G.world?.light) updateBaked(this, dt, eye);
  }

  private applyPool(): void {
    this.pool.forEach((pl, i) => {
      const l = this.assigned[i];
      // nooit .visible wisselen: dan telt three.js de lampen anders en bouwt het alle shaders opnieuw
      if (!l || l.level <= 0) {
        pl.intensity = 0;
        if (!l) {
          lightBoxUniforms.uLightBoxMin.value[i].set(1e5, 1e5, 1e5);
          lightBoxUniforms.uLightBoxMax.value[i].set(-1e5, -1e5, -1e5);
        }
        return;
      }
      pl.position.copy(l.pos);
      pl.color.copy(l.linear);
      // Godot: licht_energie x pi (niet-fysieke eenheden), afval (1 - (d/r)^4)^2 / d^attenuation
      pl.intensity = l.level * l.energy * Math.PI;
      pl.distance = l.range;
      pl.decay = l.rec.attenuation;
      lightBoxUniforms.uLightBoxMin.value[i].copy(l.box.min);
      lightBoxUniforms.uLightBoxMax.value[i].copy(l.box.max);
    });
    this.fogLamps.forEach((l, i) => {
      volumeUniforms.uLampCol.value[i].set(l.linear.r, l.linear.g, l.linear.b).multiplyScalar(l.level * l.energy * l.rec.fog);
    });
  }
}

export { srgb };
