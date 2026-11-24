import * as THREE from "three";
import { G } from "./core";

/**
 * Geluid zoals in Godot: AudioStreamPlayer (plat) en AudioStreamPlayer3D (op een plek in de
 * wereld, met afstand en richting), bussen "Master" en "World" (met galm, zoals main.gd die
 * maakt). Een "stream" is een geluidsbestand (res://assets/sounds/... of een naam in snd/) of
 * een berekend geluid (Sfx). Alles wordt één keer geladen en gedeeld.
 */
export class Stream {
  buffer: AudioBuffer | null = null;
  loop = false;
  ready: Promise<AudioBuffer | null>;
  constructor(public name: string, src: string | (() => AudioBuffer), loop = false) {
    this.loop = loop;
    if (typeof src === "function") {
      this.buffer = src();
      this.ready = Promise.resolve(this.buffer);
    } else {
      this.ready = fetch(src)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(src))))
        .then((b) => Audio.ctx.decodeAudioData(b))
        .then((buf) => (this.buffer = buf))
        .catch(() => null);
    }
  }
  get length(): number {
    return this.buffer ? this.buffer.duration : 0;
  }
}

const cache = new Map<string, Stream>();

/** res://assets/sounds/kenney/x.ogg, assets/sounds/x.wav of "x.ogg": allemaal snd/x.ogg. */
export function soundUrl(path: string): string {
  const file = path.split("/").pop() || path;
  return "snd/" + file.replace(/\.wav$/, ".ogg");
}

export function loadStream(path: string, loop = false): Stream {
  const key = soundUrl(path) + (loop ? "#loop" : "");
  let s = cache.get(key);
  if (!s) {
    s = new Stream(path, soundUrl(path), loop);
    cache.set(key, s);
  }
  return s;
}

const dbToGain = (db: number) => Math.pow(10, db / 20);

export class Audio {
  static ctx: AudioContext = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  static master: GainNode;
  static world: GainNode;
  static listener = new THREE.Object3D();
  private static started = false;
  /** spelers die nu klinken (voor het bijwerken van 3D-posities) */
  static live = new Set<AudioStreamPlayer3D>();

  static init(): void {
    const c = Audio.ctx;
    Audio.master = c.createGain();
    Audio.master.connect(c.destination);
    // "World": droog plus galm van een hoog, stenen gebouw (main.gd: room_size 0.78, wet 0.3, dry 0.9)
    Audio.world = c.createGain();
    const dry = c.createGain();
    dry.gain.value = 0.9;
    const wet = c.createGain();
    wet.gain.value = 0.3;
    const conv = c.createConvolver();
    conv.buffer = Audio.impulse(2.4, 0.35);
    Audio.world.connect(dry).connect(Audio.master);
    Audio.world.connect(conv).connect(wet).connect(Audio.master);
  }

  /** Galm: ruis die uitsterft, met wat demping van de hoge tonen. */
  private static impulse(seconds: number, damping: number): AudioBuffer {
    const c = Audio.ctx;
    const n = Math.floor(seconds * c.sampleRate);
    const b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / c.sampleRate;
        lp = lp + (Math.random() * 2 - 1 - lp) * (1 - damping * Math.min(1, t * 2));
        d[i] = lp * Math.pow(1 - i / n, 3) * 0.6;
      }
    }
    return b;
  }

  /** Na een klik of toets van de speler (browsers starten geluid pas dan). */
  static start(): void {
    if (Audio.started) {
      void Audio.ctx.resume();
      return;
    }
    Audio.started = true;
    void Audio.ctx.resume();
  }

  /** Godot: UiKit.apply_volume (0..1). */
  static setVolume(v: number): void {
    Audio.master.gain.value = v * v;
  }

  /** Elk beeld: de luisteraar volgt de camera, 3D-spelers volgen hun knoop. */
  static update(camera: THREE.Camera): void {
    const l = Audio.ctx.listener;
    const m = camera.matrixWorld;
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    const f = new THREE.Vector3(0, 0, -1).transformDirection(m);
    const u = new THREE.Vector3(0, 1, 0).transformDirection(m);
    const t = Audio.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.02);
      l.positionY.setTargetAtTime(p.y, t, 0.02);
      l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(f.x, t, 0.02);
      l.forwardY.setTargetAtTime(f.y, t, 0.02);
      l.forwardZ.setTargetAtTime(f.z, t, 0.02);
      l.upX.setTargetAtTime(u.x, t, 0.02);
      l.upY.setTargetAtTime(u.y, t, 0.02);
      l.upZ.setTargetAtTime(u.z, t, 0.02);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
    Audio.listener.position.copy(p);
    for (const s of Audio.live) s.sync(p);
  }
}
Audio.init();

/** Godot: AudioStreamPlayer (geen plek, bijvoorbeeld muziek of de hartslag). */
export class AudioStreamPlayer {
  stream: Stream | null = null;
  volume_db = 0;
  pitch_scale = 1;
  bus: "Master" | "World" = "Master";
  autoplay = false;
  playing = false;
  /** Godot: signaal finished */
  onFinished: (() => void) | null = null;
  protected src: AudioBufferSourceNode | null = null;
  protected gain: GainNode;
  private startedAt = 0;
  private offset = 0;
  constructor(stream: Stream | null = null, volume_db = 0) {
    this.stream = stream;
    this.volume_db = volume_db;
    this.gain = Audio.ctx.createGain();
    this.connectOut();
  }

  protected connectOut(): void {
    this.gain.connect(this.bus === "World" ? Audio.world : Audio.master);
  }

  /** Godot: set bus (na het aanmaken) */
  setBus(bus: "Master" | "World"): void {
    this.bus = bus;
    this.gain.disconnect();
    this.connectOut();
  }

  protected head(): AudioNode {
    return this.gain;
  }

  play(from = 0): void {
    this.stop();
    const st = this.stream;
    if (!st) return;
    this.playing = true;
    const go = () => {
      if (!this.playing || !st.buffer) return;
      const s = Audio.ctx.createBufferSource();
      s.buffer = st.buffer;
      s.loop = st.loop;
      s.playbackRate.value = this.pitch_scale;
      s.connect(this.head());
      this.applyVolume();
      s.onended = () => {
        if (this.src !== s) return;
        this.playing = false;
        this.src = null;
        this.ended();
        this.onFinished?.();
      };
      this.src = s;
      this.offset = from;
      this.startedAt = Audio.ctx.currentTime;
      s.start(0, from % Math.max(0.001, st.buffer.duration));
    };
    if (st.buffer) go();
    else void st.ready.then(go);
  }

  protected ended(): void {}

  stop(): void {
    this.playing = false;
    if (this.src) {
      const s = this.src;
      this.src = null;
      try {
        s.stop();
      } catch {
        /* al gestopt */
      }
      s.disconnect();
    }
    this.ended();
  }

  /** Godot: get_playback_position() */
  get_playback_position(): number {
    if (!this.src) return 0;
    return this.offset + (Audio.ctx.currentTime - this.startedAt) * this.pitch_scale;
  }

  /** Na het veranderen van volume_db of pitch_scale terwijl hij speelt. */
  applyVolume(): void {
    this.gain.gain.setTargetAtTime(dbToGain(this.volume_db), Audio.ctx.currentTime, 0.01);
    if (this.src) this.src.playbackRate.value = this.pitch_scale;
  }

  set_volume_db(db: number): void {
    this.volume_db = db;
    this.applyVolume();
  }
}

/**
 * Godot: AudioStreamPlayer3D. Hangt aan een Object3D (node) of staat op een vaste plek.
 * Afval zoals Godot's ATTENUATION_INVERSE_DISTANCE: unit_size / afstand, stil voorbij max_distance.
 */
export class AudioStreamPlayer3D extends AudioStreamPlayer {
  unit_size = 10;
  max_distance = 0;
  node: THREE.Object3D | null = null;
  position = new THREE.Vector3();
  private panner: PannerNode;
  private dist: GainNode;
  constructor(stream: Stream | null = null, volume_db = 0) {
    super(stream, volume_db);
    this.bus = "World";
    this.gain.disconnect();
    this.panner = Audio.ctx.createPanner();
    this.panner.panningModel = "equalpower";
    this.panner.distanceModel = "linear";
    this.panner.rolloffFactor = 0; // afval doen we zelf (Godot-formule)
    this.dist = Audio.ctx.createGain();
    this.gain.connect(this.dist).connect(this.panner).connect(Audio.world);
  }

  protected connectOut(): void {
    /* via de panner (zie constructor) */
  }

  setBus(bus: "Master" | "World"): void {
    this.bus = bus;
    this.panner.disconnect();
    this.panner.connect(bus === "World" ? Audio.world : Audio.master);
  }

  /** Godot: global_position (vast punt als er geen node is) */
  get global_position(): THREE.Vector3 {
    if (this.node) {
      this.node.updateWorldMatrix(true, false);
      return this.position.setFromMatrixPosition(this.node.matrixWorld);
    }
    return this.position;
  }

  set global_position(p: THREE.Vector3) {
    this.node = null;
    this.position.copy(p);
  }

  play(from = 0): void {
    super.play(from);
    Audio.live.add(this);
    this.sync(Audio.listener.position);
  }

  protected ended(): void {
    Audio.live.delete(this);
  }

  sync(ear: THREE.Vector3): void {
    const p = this.global_position;
    const t = Audio.ctx.currentTime;
    if (this.panner.positionX) {
      this.panner.positionX.setTargetAtTime(p.x, t, 0.02);
      this.panner.positionY.setTargetAtTime(p.y, t, 0.02);
      this.panner.positionZ.setTargetAtTime(p.z, t, 0.02);
    } else this.panner.setPosition(p.x, p.y, p.z);
    const d = p.distanceTo(ear);
    let g = Math.min(dbToGain(3), this.unit_size / Math.max(d, 0.0001));
    if (this.max_distance > 0 && d > this.max_distance) g = 0;
    this.dist.gain.setTargetAtTime(g, t, 0.03);
  }
}

/** Speelt een stream één keer af op een plek en ruimt zichzelf op. */
export function oneShot3D(stream: Stream, pos: THREE.Vector3, volume_db = 0, pitch = 1, max_distance = 30, unit_size = 4): AudioStreamPlayer3D {
  const p = new AudioStreamPlayer3D(stream, volume_db);
  p.pitch_scale = pitch;
  p.max_distance = max_distance;
  p.unit_size = unit_size;
  p.global_position = pos;
  p.play();
  return p;
}

export { G };
