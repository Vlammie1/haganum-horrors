/**
 * Geluid via de Web Audio API. Niets wordt vooraf geladen: een geluid wordt pas opgehaald
 * als het voor het eerst klinkt, zodat het spel direct start. Galm op een eigen bus.
 */
export const BANKS: Record<string, string[]> = {
  step: [0, 1, 2, 3, 4].map((i) => `footstep_concrete_00${i}`),
  door_open: ["doorOpen_1", "doorOpen_2"],
  door_close: ["doorClose_1", "doorClose_2", "doorClose_3", "doorClose_4"],
  kick: [0, 1, 2, 3, 4].map((i) => `impactWood_heavy_00${i}`),
  crack: [0, 1, 2, 3, 4].map((i) => `impactPlank_medium_00${i}`),
  creak: ["creak1", "creak2", "creak3"],
  bang: ["impactMetal_heavy_000", "impactMetal_heavy_002"],
  click: ["metalClick"],
};

export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private wet!: GainNode;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private music: AudioBufferSourceNode | null = null;
  volume = 0.8;

  /** Moet in een klik of toetsaanslag gebeuren (regels van de browser). */
  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    // galm van een hoog, stenen gebouw: korte, berekende impulsrespons
    const conv = this.ctx.createConvolver();
    const len = Math.floor(this.ctx.sampleRate * 2.2);
    const ir = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    conv.buffer = ir;
    this.wet = this.ctx.createGain();
    this.wet.gain.value = 0.28;
    this.wet.connect(conv);
    conv.connect(this.master);
  }

  private load(name: string): Promise<AudioBuffer | null> {
    let p = this.buffers.get(name);
    if (!p) {
      p = fetch(`snd/${name}.ogg`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
        .then((b) => this.ctx!.decodeAudioData(b))
        .catch(() => null);
      this.buffers.set(name, p);
    }
    return p;
  }

  async play(bank: string, volume = 1, rate = 1): Promise<void> {
    if (!this.ctx) return;
    const list = BANKS[bank] || [bank];
    const buf = await this.load(list[Math.floor(Math.random() * list.length)]);
    if (!buf || !this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.master);
    g.connect(this.wet);
    src.start();
  }

  async startMusic(name: string, volume = 0.35): Promise<void> {
    if (!this.ctx || this.music) return;
    const buf = await this.load(name);
    if (!buf || !this.ctx) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.master);
    src.start();
    this.music = src;
  }
}
