"""Componeert de muziek van het spel en schrijft drie naadloze stereolussen naar assets/sounds:

    muziek_rust.wav      72 s. Een lage grondtoon, een donker en zacht bed van strijkers waarin
                         d, es en a tegen elkaar wrijven, wind door de gangen, een glazen toon
                         hoog in de verte, gestreken metaal en een dreun. Daarboven, ver weg in
                         het gebouw: een speeldoos die afloopt (trager en lager, de tweede keer
                         blijft hij op een valse noot hangen), een hoog kinderkoor op twee
                         wrijvende tonen en een omgekeerde klok. Lange galm.
    muziek_spanning.wav  48 s. Lage strijkers met tremolo die aanzwellen, een kloppende puls,
                         tikken col legno als een klok, hoge strijkers die langzaam omhoog
                         glijden, gestreken metaal en omgekeerde klanken die naar elke tel zuigen.
    muziek_jacht.wav     27 s, 140 slagen per minuut. Taikotrommels, jagende strijkers in
                         zestienden, koperstoten, metalen klappen en een Shepard-toon die
                         eindeloos blijft stijgen.

De lagen mengen in het spel mee met de dreiging (scripts/game/director.gd). Alles is hier
berekend (eigen compositie, geen samples), dus vrij van rechten. Vereist numpy.
    python tools/make_music.py            (alles)
    python tools/make_music.py rust       (alleen de rust)
"""
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds"
TAU = 2 * np.pi

_SEMI = {"C": -9, "C#": -8, "Db": -8, "D": -7, "D#": -6, "Eb": -6, "E": -5, "F": -4, "F#": -3,
         "Gb": -3, "G": -2, "G#": -1, "Ab": -1, "A": 0, "A#": 1, "Bb": 1, "B": 2}


def hz(name: str) -> float:
    """'D3' -> frequentie."""
    return 440.0 * 2 ** ((_SEMI[name[:-1]] + (int(name[-1]) - 4) * 12) / 12)


# ---------------------------------------------------------------- bouwstenen

class Track:
    """Buffer voor één lus. Wat over het einde loopt, komt bij het begin terug (naadloos)."""

    def __init__(self, seconds: float, tail: float = 24.0):
        self.n = int(round(seconds * SR))
        self.buf = np.zeros((2, self.n + int(tail * SR)))

    def add(self, t0: float, sig: np.ndarray, pan: float = 0.0, gain: float = 1.0) -> None:
        if sig.ndim == 1:
            sig = panned(sig, pan)
        i = int(round(t0 * SR)) % self.n
        end = min(i + sig.shape[1], self.buf.shape[1])
        self.buf[:, i:end] += sig[:, : end - i] * gain

    def bed(self, sig: np.ndarray, gain: float = 1.0) -> None:
        """Een laag die precies zo lang is als de lus (al naadloos)."""
        self.buf[:, : self.n] += sig[:, : self.n] * gain

    def wrapped(self) -> np.ndarray:
        out = self.buf[:, : self.n].copy()
        tail = self.buf[:, self.n:]
        k = 0
        while k < tail.shape[1]:
            m = min(self.n, tail.shape[1] - k)
            out[:, :m] += tail[:, k:k + m]
            k += m
        return out


def panned(x: np.ndarray, pan: float) -> np.ndarray:
    a = (pan + 1) * np.pi / 4
    return np.vstack([x * np.cos(a), x * np.sin(a)])


def env_points(n: int, pts: list) -> np.ndarray:
    """Omhullende uit (tijd, waarde)-punten."""
    t = np.arange(n) / SR
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return np.interp(t, xs, ys)


def adsr(n: int, a: float, r: float, curve: float = 1.0) -> np.ndarray:
    dur = n / SR
    e = env_points(n, [(0, 0), (a, 1), (max(a, dur - r), 1), (dur, 0)])
    return e ** curve


def smooth_rand(rng, n: int, rate: float) -> np.ndarray:
    """Traag veranderende ruis tussen -1 en 1."""
    k = max(2, int(n / SR * rate) + 2)
    pts = rng.uniform(-1, 1, k)
    xs = np.linspace(0, n, k)
    return np.interp(np.arange(n), xs, pts)


def spectrum_filter(x: np.ndarray, gain_fn, pad: float = 0.0) -> np.ndarray:
    """Filtert in het frequentiedomein. Zonder pad is het filter cyclisch (handig voor lussen)."""
    n = x.shape[-1]
    p = int(pad * SR)
    if p:
        x = np.concatenate([x, np.zeros(x.shape[:-1] + (p,))], axis=-1)
    m = x.shape[-1]
    f = np.fft.rfftfreq(m, 1 / SR)
    y = np.fft.irfft(np.fft.rfft(x, axis=-1) * gain_fn(f), m, axis=-1)
    return y[..., : n + p]


def lp(fc: float, order: int = 2):
    return lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order))


def hp(fc: float, order: int = 2):
    return lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-3)) ** (2 * order))


def bp(fc: float, q: float):
    return lambda f: 1 / np.sqrt(1 + q * q * (np.maximum(f, 1e-3) / fc - fc / np.maximum(f, 1e-3)) ** 2)


def chain(*fns):
    def g(f):
        out = np.ones_like(f)
        for fn in fns:
            out = out * fn(f)
        return out
    return g


def osc_phase(freq: np.ndarray, start: float = 0.0) -> np.ndarray:
    return start + np.cumsum(freq) / SR


def saw(ph: np.ndarray) -> np.ndarray:
    return 2 * (ph % 1.0) - 1


# ---------------------------------------------------------------- instrumenten

def ensemble(freq: float, dur: float, rng, voices: int = 6, detune: float = 14.0, vib: float = 5.0,
             vib_rate: float = 5.3, bright: float = 2600.0, attack: float = 2.5, release: float = 3.0,
             tremolo: float = 0.0, glide: float = 0.0, width: float = 1.0, curve: float = 1.6) -> np.ndarray:
    """Strijkersgroep: ontstemde zaagtanden met vibrato, zacht gefilterd, in stereo uitgespreid."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = np.zeros((2, n))
    for v in range(voices):
        frac = v / max(1, voices - 1) - 0.5
        cents = frac * 2 * detune + smooth_rand(rng, n, 0.4) * 3.0
        cents = cents + vib * np.sin(TAU * vib_rate * rng.uniform(0.9, 1.1) * t + rng.uniform(0, TAU)) * np.minimum(1, t / 1.2)
        cents = cents + glide * 100 * (t / dur)
        f = freq * 2 ** (cents / 1200)
        s = saw(osc_phase(f, rng.uniform(0, 1)))
        if tremolo > 0:
            s = s * (1 - 0.5 * (1 + np.sin(TAU * tremolo * rng.uniform(0.95, 1.05) * t + rng.uniform(0, TAU))) * 0.85)
        out += panned(s, frac * 1.6 * width)
    out = spectrum_filter(out, chain(lp(bright, 2), hp(freq * 0.7, 1)), pad=0.3)[:, :n]
    return out * adsr(n, attack, release, curve) / voices


def choir(freq: float, dur: float, rng, vowel: str = "oo", attack: float = 3.0, release: float = 3.5) -> np.ndarray:
    """Koor zonder woorden: een strijkersgroep door de formanten van een klinker."""
    raw = ensemble(freq, dur, rng, voices=7, detune=10, vib=9, vib_rate=4.6, bright=6000, attack=attack, release=release)
    form = {"oo": [(320, 6, 1.0), (760, 7, 0.45), (2500, 9, 0.12)],
            "ah": [(720, 5, 1.0), (1150, 6, 0.6), (2650, 8, 0.2)],
            "eh": [(530, 5, 1.0), (1850, 7, 0.5), (2500, 8, 0.25)]}[vowel]

    def g(f):
        return sum(a * bp(fc, q)(f) for fc, q, a in form) + 0.02
    return spectrum_filter(raw, g) * 2.2


def music_box(freq: float, rng, dur: float = 4.5, wobble: float = 0.0) -> np.ndarray:
    """Speeldoostand: grondtoon plus de typische hoge boventoon van een staafje, korte tik bij de aanslag."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    detune = 1 + wobble * np.sin(TAU * 0.6 * t + rng.uniform(0, TAU)) * 0.004
    f = freq * detune
    ph = osc_phase(f)
    s = np.sin(TAU * ph) * np.exp(-t * 1.1)
    s += 0.35 * np.sin(TAU * ph * 6.27) * np.exp(-t * 5.5)
    s += 0.12 * np.sin(TAU * ph * 17.55) * np.exp(-t * 14)
    s += 0.25 * np.sin(TAU * ph * 2.0) * np.exp(-t * 2.5)
    click = rng.uniform(-1, 1, n) * np.exp(-t * 600) * 0.4
    return (s + click) * np.minimum(1, t / 0.002)


def bell(freq: float, rng, dur: float = 6.0) -> np.ndarray:
    """Diepe klok of piano in de verte: zwevende boventonen die langzaam uitsterven."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.zeros(n)
    for ratio, amp, dec in [(0.5, 0.6, 0.5), (1.0, 1.0, 0.8), (1.19, 0.4, 1.2), (1.5, 0.3, 1.5), (2.0, 0.35, 1.8), (2.74, 0.2, 2.5), (3.76, 0.12, 3.5)]:
        s += amp * np.sin(TAU * freq * ratio * (1 + rng.uniform(-0.002, 0.002)) * t + rng.uniform(0, TAU)) * np.exp(-t * dec)
    return s * np.minimum(1, t / 0.004)


def bowed_metal(freq: float, dur: float, rng) -> np.ndarray:
    """Gestreken metaal (zaagblad, bekken met strijkstok): onharmonische tonen die zweven en zingen."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.zeros(n)
    for ratio, amp in [(1.0, 1.0), (1.483, 0.6), (2.092, 0.5), (2.576, 0.35), (3.141, 0.3), (4.27, 0.2), (5.33, 0.12)]:
        f = freq * ratio * (1 + 0.003 * smooth_rand(rng, n, 0.7))
        s += amp * np.sin(TAU * osc_phase(f, rng.uniform(0, 1))) * (0.6 + 0.4 * smooth_rand(rng, n, 1.5))
    shape = env_points(n, [(0, 0), (dur * 0.55, 1), (dur, 0)]) ** 1.8
    return s * shape


def sub_drone(freq: float, dur: float, rng) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.sin(TAU * freq * t) + 0.5 * np.sin(TAU * freq * 1.5 * t + 0.3) * 0.4 + 0.3 * np.sin(TAU * (freq + 0.23) * t)
    s *= 0.8 + 0.2 * smooth_rand(rng, n, 0.2)
    return s * adsr(n, 4.0, 4.0, 0.8)


def boom(rng, freq: float = 32.0, dur: float = 6.0) -> np.ndarray:
    """Doffe dreun ver weg, als een deur die ergens in het gebouw dichtvalt."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    body = np.sin(TAU * osc_phase(freq * (1 + 0.6 * np.exp(-t * 6)))) * np.exp(-t * 0.9)
    noise = spectrum_filter(rng.uniform(-1, 1, n), lp(240, 2)) * np.exp(-t * 2.5) * 3
    return np.tanh((body + noise) * 1.2)


def taiko(rng, freq: float = 58.0, dur: float = 1.6, hard: float = 1.0) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = freq * (1 + 1.3 * np.exp(-t * 28))
    body = np.sin(TAU * osc_phase(f)) * np.exp(-t * 3.2)
    skin = spectrum_filter(rng.uniform(-1, 1, n), chain(lp(1400, 2), hp(90, 1))) * np.exp(-t * 26) * 2.5
    return np.tanh((body + skin * hard) * 1.8) * np.minimum(1, t / 0.001)


def spiccato(freq: float, rng, dur: float = 0.2, bright: float = 3200) -> np.ndarray:
    """Kort gestreken noot (springende strijkstok)."""
    n = int((dur + 0.15) * SR)
    t = np.arange(n) / SR
    out = np.zeros((2, n))
    for v in range(3):
        f = freq * 2 ** ((v - 1) * 7 / 1200)
        s = saw(osc_phase(np.full(n, f), rng.uniform(0, 1)))
        out += panned(s, (v - 1) * 0.5)
    e = np.minimum(1, t / 0.006) * np.exp(-t * (1 / dur) * 2.2)
    bow = spectrum_filter(rng.uniform(-1, 1, n), bp(2500, 1.2)) * np.exp(-t * 60) * 0.6
    out = spectrum_filter(out * e + bow * e, chain(lp(bright, 2), hp(freq * 0.8, 1)))
    return out / 3


def brass(freqs: list, rng, dur: float = 3.2) -> np.ndarray:
    """Koperstoot: een cluster lage zaagtanden waarvan het filter opengaat en weer dichtgaat."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    raw = np.zeros((2, n))
    for k, fr in enumerate(freqs):
        for v in range(4):
            f = fr * 2 ** ((v - 1.5) * 9 / 1200) * (1 + 0.002 * smooth_rand(rng, n, 3))
            raw += panned(saw(osc_phase(f, rng.uniform(0, 1))), (v - 1.5) * 0.4 + (k - len(freqs) / 2) * 0.15)
    dark = spectrum_filter(raw, lp(320, 2))
    bright = spectrum_filter(raw, lp(2600, 2))
    swell = env_points(n, [(0, 0), (0.12, 1), (0.6, 0.55), (dur, 0)])
    open_ = env_points(n, [(0, 0), (0.15, 1), (1.2, 0.3), (dur, 0)])
    return np.tanh((dark * (1 - open_) + bright * open_) * swell * 0.5) * 0.8


def metal_hit(rng, freq: float = 410.0, dur: float = 2.0) -> np.ndarray:
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.zeros(n)
    for ratio, amp, dec in [(1.0, 1.0, 3.0), (2.76, 0.7, 4.5), (5.40, 0.5, 6.0), (8.93, 0.35, 9.0), (13.34, 0.2, 13.0)]:
        s += amp * np.sin(TAU * freq * ratio * t + rng.uniform(0, TAU)) * np.exp(-t * dec)
    s += rng.uniform(-1, 1, n) * np.exp(-t * 90) * 0.8
    return spectrum_filter(s, hp(200, 1))


def tick(rng, freq: float = 1250.0) -> np.ndarray:
    """Col legno: het hout van de strijkstok tikt op de snaar."""
    n = int(0.12 * SR)
    t = np.arange(n) / SR
    s = np.sin(TAU * freq * t) * np.exp(-t * 70) + np.sin(TAU * freq * 1.63 * t) * np.exp(-t * 110) * 0.5
    s += spectrum_filter(rng.uniform(-1, 1, n), bp(3000, 2)) * np.exp(-t * 300)
    return s


def shepard(seconds: float, period: float, base: float = 40.0, octaves: int = 7, rise: bool = True) -> np.ndarray:
    """Shepard-toon: klinkt alsof hij eindeloos stijgt. Precies één octaaf per periode."""
    n = int(seconds * SR)
    t = np.arange(n) / SR
    pos = (t / period) % 1.0
    if not rise:
        pos = 1 - pos
    out = np.zeros(n)
    for k in range(octaves):
        u = (k + pos) % octaves
        f = base * 2 ** u
        amp = np.exp(-0.5 * ((u - octaves / 2) / (octaves / 6)) ** 2)
        out += amp * np.sin(TAU * osc_phase(f, k * 0.13))
    return out


def reverse_swell(sig: np.ndarray, length: float) -> np.ndarray:
    """Omgekeerde klank die aanzwelt en precies op het eind afbreekt."""
    n = int(length * SR)
    s = sig[..., :n][..., ::-1]
    return s * np.linspace(0, 1, s.shape[-1]) ** 2


def air(seconds: float, rng, lo: float = 250, hi: float = 1400, lfo_cycles: int = 3) -> np.ndarray:
    """Wind door een groot gebouw: gefilterde ruis die traag aanzwelt (precies lusvormig)."""
    n = int(round(seconds * SR))
    t = np.arange(n) / SR
    noise = rng.uniform(-1, 1, (2, n))
    s = spectrum_filter(noise, chain(hp(lo, 1), lp(hi, 2)))
    lfo = 0.55 + 0.45 * np.sin(TAU * lfo_cycles * t / seconds)
    lfo2 = 0.7 + 0.3 * np.sin(TAU * (lfo_cycles * 3 + 1) * t / seconds + 1.0)
    return s * lfo * lfo2


# ---------------------------------------------------------------- galm en afwerking

def impulse(seconds: float, rt60: float, rng, bright_rt: float = 0.4, predelay: float = 0.025) -> np.ndarray:
    """Galm van een hoge stenen ruimte: stereoruis die uitsterft, hoog sneller dan laag."""
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = np.zeros((2, n))
    for ch in range(2):
        noise = rng.normal(0, 1, n)
        dark = spectrum_filter(noise, lp(1800, 1)) * 10 ** (-3 * t / rt60)
        brightn = spectrum_filter(noise, hp(1800, 1)) * 10 ** (-3 * t / (rt60 * bright_rt))
        ir[ch] = dark + brightn * 0.6
        for _ in range(6):
            k = int(rng.uniform(0.008, 0.07) * SR)
            ir[ch, k] += rng.uniform(1.5, 4.0) * rng.choice((-1, 1))
    ir *= np.minimum(1, t / 0.01)
    p = int(predelay * SR)
    ir = np.concatenate([np.zeros((2, p)), ir[:, : n - p]], axis=1)
    return ir / np.sqrt(np.sum(ir ** 2) / 2)


def reverb(x: np.ndarray, ir: np.ndarray, wet: float, dry: float = 1.0) -> np.ndarray:
    """Cyclische convolutie: de galm van het einde klinkt door in het begin, net als in een lus."""
    n = x.shape[1]
    h = np.zeros((2, n))
    h[:, : ir.shape[1]] = ir[:, :n]
    y = np.fft.irfft(np.fft.rfft(x, axis=1) * np.fft.rfft(h, axis=1), n, axis=1)
    return x * dry + y * wet


def master(x: np.ndarray, rms_db: float) -> np.ndarray:
    """Op een vaste luidheid zetten en de pieken zacht begrenzen."""
    x = x - x.mean(axis=1, keepdims=True)
    rms = np.sqrt(np.mean(x ** 2))
    x = x * (10 ** (rms_db / 20) / max(rms, 1e-9))
    limit = 0.92
    over = np.abs(x) > limit * 0.7
    y = x.copy()
    k = limit * 0.7
    y[over] = np.sign(x[over]) * (k + (limit - k) * np.tanh((np.abs(x[over]) - k) / (limit - k)))
    return y


def write(name: str, x: np.ndarray) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    data = (np.clip(x.T, -1, 1) * 32767).astype("<i2")
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    peak = 20 * np.log10(np.max(np.abs(x)) + 1e-9)
    rms = 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-9)
    print(f"{OUT / name}  {x.shape[1] / SR:.1f} s  piek {peak:.1f} dB  rms {rms:.1f} dB")


# ---------------------------------------------------------------- stukken

def rms_active(x: np.ndarray, floor_db: float = -40.0) -> float:
    """Luidheid van een spaarzame laag: alleen over de stukken waarin echt iets klinkt."""
    m = x.mean(axis=0) if x.ndim == 2 else x
    w = SR // 2
    k = len(m) // w
    blocks = np.sqrt(np.mean(m[: k * w].reshape(k, w) ** 2, axis=1))
    top = blocks.max() + 1e-12
    on = blocks[blocks > top * 10 ** (floor_db / 20)]
    return float(np.sqrt(np.mean(on ** 2))) if on.size else float(top)


def music_box_layer(L: float, rng) -> np.ndarray:
    """Een speeldoos ergens in het gebouw, achter een muur. De veer raakt op: elke frase wordt
    aan het eind trager en een fractie lager. De tweede frase eindigt op gis, de tritonus onder
    d, en lost niet op. Daarna een flard van drie noten, nog verder weg."""
    box = Track(L)

    def phrase(t0: float, notes: list, steps: list, drop: float, pan: float, gain: float) -> None:
        t = t0
        for k, note in enumerate(notes):
            frac = k / max(1, len(notes) - 1)
            f = hz(note) * (1 - drop * frac ** 2)
            box.add(t, music_box(f, rng, dur=5.0, wobble=1.0 + 2.5 * frac), pan=pan, gain=gain * (1 - 0.25 * frac))
            if k < len(steps):
                t += steps[k]

    phrase(5.0, ["D5", "F5", "A5", "G5", "F5", "E5", "D5"], [0.8, 0.8, 0.85, 0.9, 1.05, 1.4], 0.012, -0.45, 1.0)
    phrase(36.0, ["A4", "D5", "F5", "E5", "D5", "C#5", "D5", "G#4"], [0.8, 0.8, 0.85, 0.9, 1.0, 1.25, 2.0], 0.03, -0.3, 0.9)
    phrase(62.0, ["F5", "E5", "D5"], [1.1, 1.7], 0.02, 0.5, 0.55)
    b = box.wrapped()
    # klein en blikkerig, door een muur heen, in een grote stenen ruimte
    b = spectrum_filter(b, chain(hp(380, 1), lp(3200, 2)))
    return reverb(b, impulse(7.0, 6.0, rng, bright_rt=0.3, predelay=0.06), wet=1.1, dry=0.35)


def rust() -> np.ndarray:
    """Rust: een leeg gebouw dat ademt. Vlak, laag en zacht, met een wrijvende kleine secunde
    diep in het bed. Ver weg iets dat er niet hoort: een speeldoos die afloopt, een kinderkoor,
    een klok die achterstevoren klinkt. Zacht genoeg om eronder te blijven, hoog genoeg om op
    gewone speakers te horen."""
    rng = np.random.default_rng(1907)
    L = 72.0
    tr = Track(L)
    n = int(L * SR)
    t = np.arange(n) / SR
    # grondtoon: D1 met een zwevende kwint, zo laag dat je hem meer voelt dan hoort (lusvormig:
    # de frequenties passen een geheel aantal keer in 72 s)
    sub = np.sin(TAU * (37.0 + 1 / 72) * t) + 0.45 * np.sin(TAU * 55.5 * t + 0.4) + 0.3 * np.sin(TAU * (37.0 + 4 / 72) * t)
    sub *= 0.8 + 0.2 * np.sin(TAU * 2 * t / L)
    tr.bed(panned(sub, 0.0), gain=0.22)
    # donker bed van strijkers achter een dichte deur: d, es en a door elkaar, steeds een
    # andere toon die er langzaam in- en uitschuift (geen akkoordwissels, geen vaste maat)
    layers = [("D2", 0.0), ("A2", 9.0), ("Eb3", 20.0), ("D3", 33.0), ("Ab2", 45.0), ("E3", 57.0)]
    for note, t0 in layers:
        f = hz(note)
        tr.add(t0, ensemble(f, 26.0, rng, voices=5, detune=18, vib=2, vib_rate=3.1, bright=520, attack=9.0, release=9.0, curve=1.2), gain=0.2)
    # wind door de gangen, iets naar voren
    tr.bed(air(L, rng, lo=120, hi=700, lfo_cycles=2), gain=0.09)
    # heel hoog en heel zacht: een glazen toon die even blijft hangen (als een vinger over een glasrand)
    for t0, f in ((14.0, 1567.0), (50.0, 1661.0)):
        m = int(11.0 * SR)
        tt = np.arange(m) / SR
        g = np.sin(TAU * f * tt * (1 + 0.002 * np.sin(TAU * 0.3 * tt))) * env_points(m, [(0, 0), (4.5, 1), (6.5, 1), (11.0, 0)]) ** 2
        g *= 0.75 + 0.25 * np.sin(TAU * 4.1 * tt)
        tr.add(t0, g, pan=rng.uniform(-0.7, 0.7), gain=0.012)
    # gestreken metaal ver weg en een dreun ergens in het gebouw
    for t0, f in ((27.0, 98.0), (61.0, 92.5)):
        tr.add(t0, spectrum_filter(bowed_metal(f, 9.0, rng), lp(900, 2)), pan=rng.uniform(-0.6, 0.6), gain=0.035)
    tr.add(40.0, spectrum_filter(boom(rng), lp(160, 2)), pan=-0.5, gain=0.14)
    # hoog kinderkoor zonder woorden op d en es tegelijk: zwelt aan en is weer weg
    for t0, pan in ((19.0, 0.55), (49.0, -0.2)):
        c = choir(hz("D5"), 13.0, rng, "oo", attack=5.5, release=5.5) + choir(hz("Eb5"), 13.0, rng, "oo", attack=6.5, release=5.0)
        tr.add(t0, c * 0.5, gain=0.05)
    # een klok die achterstevoren aanzwelt en afbreekt, en dan een doffe slag
    tr.add(53.0, reverse_swell(bell(hz("A3"), rng, 6.0), 3.0), pan=0.35, gain=0.05)
    tr.add(56.0, spectrum_filter(bell(hz("D2"), rng, 7.0), lp(700, 2)), pan=0.35, gain=0.06)
    dry = tr.wrapped()
    dry = spectrum_filter(dry, chain(lp(2600, 1), hp(25, 1)))
    wet = reverb(dry, impulse(6.0, 5.5, rng), wet=0.6, dry=0.6)
    # de speeldoos net hoorbaar boven het bed (op het gehoor gemeten zo'n 8 dB erboven, het bed
    # zelf is grotendeels zo laag dat je het meer voelt): eronder, niet op de voorgrond
    box = music_box_layer(L, rng)
    box *= 0.32 * rms_active(wet) / max(rms_active(box), 1e-9)
    return master(wet + box, -24.0)


def spanning() -> np.ndarray:
    """Spanning: iets is in de buurt. Puls, tikkende klok, en strijkers die langzaam opklimmen."""
    rng = np.random.default_rng(1305)
    bpm = 90.0
    beat = 60.0 / bpm
    L = 72 * beat   # 48 s
    tr = Track(L)
    # lage strijkers met tremolo: cluster D, Es; zwelt per acht maten aan
    for k in range(4):
        t0 = k * 12.0
        for note, g in (("D2", 0.3), ("Eb2", 0.18), ("A2", 0.14)):
            tr.add(t0, ensemble(hz(note), 14.0, rng, voices=5, tremolo=11.0, attack=6.0, release=3.0, bright=1300), gain=g)
    # hoge strijkers, sul ponticello: dun en glazig, glijden in 24 s een halve toon omhoog
    for t0, notes in ((0.0, ("D6", "Eb6")), (24.0, ("Eb6", "E6"))):
        for note in notes:
            tr.add(t0, ensemble(hz(note), 26.0, rng, voices=4, vib=3, bright=7000, attack=8.0, release=6.0, glide=1.0), gain=0.045)
    # kloppende puls in achtsten op D, met een filter dat ademt
    for i in range(int(L / (beat / 2))):
        t0 = i * beat / 2
        acc = 1.0 if i % 2 == 0 else 0.55
        tr.add(t0, spiccato(hz("D2"), rng, dur=0.16, bright=600 + 500 * (0.5 + 0.5 * np.sin(TAU * t0 / 12.0))), gain=0.5 * acc)
    # klok: col legno op elke tel, zacht, af en toe overslaand
    for i in range(72):
        if i % 16 == 15:
            continue
        tr.add(i * beat + 0.01, tick(rng, 1250 if i % 4 else 980), pan=0.4 if i % 2 else -0.4, gain=0.06)
    # lage trom op de eerste tel van elke twee maten
    for i in range(0, 72, 8):
        tr.add(i * beat, taiko(rng, 48.0, hard=0.4), gain=0.35)
    # omgekeerde klanken die naar de zware tellen zuigen, gestreken metaal als een schreeuw ver weg
    for i in (16, 40, 64):
        tr.add(i * beat - 2.0, reverse_swell(bell(hz("Eb3"), rng, 5.0), 2.0), pan=-0.3, gain=0.16)
    for t0, f in ((6.0, 310.0), (30.0, 277.0)):
        tr.add(t0, bowed_metal(f, 9.0, rng), pan=rng.uniform(-0.7, 0.7), gain=0.06)
    dry = tr.wrapped()
    dry += air(L, rng, 400, 2500, 4) * 0.035
    wet = reverb(dry, impulse(4.5, 3.6, rng), wet=0.45, dry=0.85)
    return master(wet, -19.0)


def jacht() -> np.ndarray:
    """Jacht: rennen. Trommels, jagende strijkers, koper, en een toon die nooit ophoudt met stijgen."""
    rng = np.random.default_rng(77)
    bpm = 140.0
    beat = 60.0 / bpm
    bars = 16
    L = bars * 4 * beat
    tr = Track(L)
    six = beat / 4
    # jagende strijkers in zestienden; harmonie per twee maten: d, Bes, g, A (met cis)
    figures = [
        ["D3", "D3", "D4", "D3", "Eb3", "D3", "F3", "D3"],
        ["Bb2", "Bb2", "Bb3", "Bb2", "C3", "Bb2", "D3", "Bb2"],
        ["G2", "G2", "G3", "G2", "A2", "G2", "Bb2", "G2"],
        ["A2", "A2", "A3", "A2", "C#3", "A2", "E3", "Bb2"],
    ]
    for bar in range(bars):
        fig = figures[(bar // 2) % 4]
        for s in range(16):
            t0 = bar * 4 * beat + s * six
            acc = 1.0 if s % 4 == 0 else 0.62
            tr.add(t0, spiccato(hz(fig[s % 8]), rng, dur=0.11, bright=2600), gain=0.42 * acc)
            # octaaf hoger in de tweede helft, zodat het opbouwt
            if bar >= 8 and s % 2 == 0:
                tr.add(t0, spiccato(hz(fig[s % 8]) * 2, rng, dur=0.09, bright=4200), gain=0.16 * acc)
    # taiko: zwaar op 1 en 3, met een opmaat; om de vier maten een roffel
    for bar in range(bars):
        b0 = bar * 4 * beat
        for pos, f, g in ((0.0, 52, 1.0), (1.5, 60, 0.6), (2.0, 52, 0.85), (3.5, 70, 0.5), (3.75, 70, 0.55)):
            tr.add(b0 + pos * beat, taiko(rng, f), pan=rng.uniform(-0.2, 0.2), gain=0.55 * g)
        if bar % 4 == 3:
            for s in range(8):
                tr.add(b0 + 2 * beat + s * six, taiko(rng, 80 + s * 6, dur=0.8), pan=-0.5 + s * 0.14, gain=0.35 + s * 0.04)
    # koperstoten aan het begin van elke vier maten
    braams = [["D2", "A2", "D3", "Eb3"], ["Bb1", "F2", "Bb2", "D3"], ["G1", "D2", "G2", "Bb2"], ["A1", "E2", "A2", "C#3"]]
    for k in range(bars // 4):
        tr.add(k * 16 * beat, brass([hz(n) for n in braams[k % 4]], rng, dur=4 * beat * 1.6), gain=0.5)
    # metaal op de vierde tel van elke maat
    for bar in range(bars):
        tr.add(bar * 4 * beat + 3 * beat, metal_hit(rng, 410 if bar % 2 else 470), pan=0.5 if bar % 2 else -0.5, gain=0.12)
    # hoge strijkers: trillers die schuren
    for k in range(bars // 2):
        tr.add(k * 8 * beat, ensemble(hz("D5"), 8 * beat + 0.5, rng, voices=4, tremolo=14, bright=5000, attack=0.3, release=0.4), gain=0.07)
        tr.add(k * 8 * beat, ensemble(hz("Eb5"), 8 * beat + 0.5, rng, voices=4, tremolo=13, bright=5000, attack=0.3, release=0.4), gain=0.05)
    dry = tr.wrapped()
    # Shepard-toon: een octaaf per vier maten, met een overvloeier over de naad (al lusvormig)
    n = tr.n
    xf = int(1.0 * SR)
    long = shepard(L + 1.0, 4 * 4 * beat, base=45.0)
    fade = np.sin(np.linspace(0, np.pi / 2, xf))
    sh = long[:n].copy()
    sh[:xf] = sh[:xf] * fade + long[n:n + xf] * np.cos(np.linspace(0, np.pi / 2, xf))
    sh = spectrum_filter(sh, chain(lp(2400, 1), hp(60, 1)))
    dry += panned(sh, 0.0) * 0.09
    wet = reverb(dry, impulse(2.6, 1.8, rng), wet=0.3, dry=0.95)
    return master(wet, -16.5)


if __name__ == "__main__":
    import sys
    # python tools/make_music.py rust   schrijft alleen dat stuk
    wanted = sys.argv[1:] or ["rust", "spanning", "jacht"]
    for name in wanted:
        write(f"muziek_{name}.wav", {"rust": rust, "spanning": spanning, "jacht": jacht}[name]())
