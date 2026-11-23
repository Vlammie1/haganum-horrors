"""Berekent de geluiden van je eigen lichaam en van het weer, en schrijft ze naar assets/sounds.

    hart.wav               één hartslag zoals je hem in je borst en oren hoort: een doffe
                           "lub" en een kortere "dub" (de regie speelt hem af op het tempo van
                           je angst, zie scripts/game/director.gd en scripts/game/body_sounds.gd)
    adem_in_1..3.wav       inademen: 1 rustig door de neus, 2 gespannen en hortend, 3 hijgend
    adem_uit_1..3.wav      uitademen, dezelfde drie standen (3 met een zweem stem)
    regen.wav (lus)        regen op een dak, een vensterbank en de straat, met losse druppels
    wind.wav (lus)         wind die door een open raam trekt, met vlagen en een zacht fluiten
    druppel_1..3.wav       een losse druppel op de vensterbank
    monster_snuif.wav      het monster snuift: vier natte, snelle halen door een grote neus

Alles is hier berekend, dus vrij van rechten. Vereist numpy.
    python tools/make_spanning.py
"""
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds"
TAU = 2 * np.pi


def write(name: str, x: np.ndarray, peak: float = 0.9) -> None:
    x = x - np.mean(x)
    m = np.max(np.abs(x)) + 1e-9
    x = x * (peak / m)
    data = (np.clip(x, -1, 1) * 32767).astype("<i2")
    OUT.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    print(f"{OUT / name}  {len(x) / SR:.2f} s")


def spectrum_filter(x: np.ndarray, gain_fn) -> np.ndarray:
    """Filter in het frequentiedomein (cyclisch: geschikt voor lussen)."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(np.fft.rfft(x) * gain_fn(f), len(x))


def lp(fc: float, order: int = 2):
    return lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order))


def hp(fc: float, order: int = 2):
    return lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-3)) ** (2 * order))


def peak(fc: float, q: float, gain: float):
    """Resonantie bovenop een vlakke lijn (formant van mond of keel)."""
    return lambda f: 1 + gain / (1 + ((f - fc) / (fc / q)) ** 2)


def chain(*fns):
    def g(f):
        out = np.ones_like(f)
        for fn in fns:
            out = out * fn(f)
        return out
    return g


def smooth_rand(rng, n: int, rate: float) -> np.ndarray:
    """Trage willekeurige lijn rond 0 (rate: veranderingen per seconde)."""
    k = max(2, int(n / SR * rate) + 2)
    pts = rng.uniform(-1, 1, k)
    return np.interp(np.linspace(0, k - 1, n), np.arange(k), pts)


# ---------------------------------------------------------------- hart

def heartbeat(rng) -> np.ndarray:
    """Lub-dub: twee doffe stoten met een zakkende toon, zoals je je hart in je oren hoort bonzen."""
    n = int(0.75 * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for start, f0, length, amp in ((0.0, 58.0, 0.13, 1.0), (0.27, 72.0, 0.085, 0.62)):
        u = t - start
        m = u >= 0
        uu = u[m]
        # toon die snel zakt (de klep slaat dicht), met een korte aanslag
        f = f0 * (1 + 0.6 * np.exp(-uu * 40))
        ph = np.cumsum(TAU * f / SR)
        env = (1 - np.exp(-uu * 900)) * np.exp(-uu / length * 3.2)
        tone = np.sin(ph) + 0.35 * np.sin(2 * ph + 0.4)
        # vleesgeluid: laag gefilterde ruis in dezelfde omhullende
        noise = rng.normal(0, 1, len(uu))
        out[m] += amp * env * (tone + 0.5 * noise)
    out = spectrum_filter(out, chain(lp(160, 3), hp(28, 2)))
    # het bloed suist zacht na
    whoosh = spectrum_filter(rng.normal(0, 1, n), chain(lp(220, 2), hp(60, 1))) * np.exp(-t * 7) * 0.08
    return out + whoosh


# ---------------------------------------------------------------- adem

def breath(rng, seconds: float, inhale: bool, mode: int) -> np.ndarray:
    """Een in- of uitademing. mode 1 rustig door de neus, 2 gespannen (hortend), 3 hijgend."""
    n = int(seconds * SR)
    t = np.arange(n) / SR
    x = t / seconds
    noise = rng.normal(0, 1, n)
    if mode == 1:
        # neus: zacht en dof
        shape = chain(hp(180, 2), lp(1800, 2), peak(520, 2.0, 2.5), peak(1300, 3.0, 1.2))
    elif inhale:
        # mond open, lucht naar binnen: hoger en scherper
        shape = chain(hp(300, 2), lp(5200, 2), peak(1150, 2.5, 3.0), peak(2600, 3.5, 2.0))
    else:
        # uitademen door de mond: lager en voller ("haa")
        shape = chain(hp(160, 2), lp(3600, 2), peak(700, 2.2, 3.5), peak(1500, 3.0, 2.0))
    s = spectrum_filter(noise, shape)
    # omhullende: aanzwellen en wegvallen, inademen sneller in en uit
    if inhale:
        env = np.sin(np.pi * np.clip(x, 0, 1) ** 0.8) ** 1.4
    else:
        env = np.sin(np.pi * np.clip(x, 0, 1) ** 0.55) ** 1.2 * (1 - 0.35 * x)
    # turbulentie: de luchtstroom wiebelt
    env *= 1 + 0.25 * smooth_rand(rng, n, 18)
    if mode == 2:
        # gespannen: de adem hapert (twee of drie korte stokjes) en trilt
        tremor = 1 + 0.35 * np.sin(TAU * rng.uniform(7, 10) * t + rng.uniform(0, TAU))
        env *= tremor
        for _ in range(rng.integers(2, 4)):
            c = rng.uniform(0.2, 0.8)
            env *= 1 - 0.75 * np.exp(-((x - c) / 0.035) ** 2)
    if mode == 3 and not inhale:
        # hijgend uitademen: een zweem stem ("huh"), met trillende toonhoogte
        f0 = 118 * (1 + 0.04 * smooth_rand(rng, n, 9)) * (1 - 0.12 * x)
        ph = np.cumsum(TAU * f0 / SR)
        voice = np.sign(np.sin(ph)) * 0.5 + np.sin(ph)
        voice = spectrum_filter(voice, chain(lp(900, 2), peak(650, 3, 2.0)))
        s = s + voice * 0.12 * np.std(s) / (np.std(voice) + 1e-9)
    if mode == 3 and inhale:
        # snel en schraperig naar binnen
        s = s + spectrum_filter(rng.normal(0, 1, n), chain(hp(2500, 2), lp(7000, 2))) * 0.3 * np.std(s)
    out = s * env
    fade = int(0.01 * SR)
    out[:fade] *= np.linspace(0, 1, fade)
    out[-fade:] *= np.linspace(1, 0, fade)
    return out


# ---------------------------------------------------------------- weer

def rain(rng, seconds: float) -> np.ndarray:
    """Regen: een zacht ruisbed, duizenden kleine tikjes en af en toe een dikke druppel. Lus."""
    n = int(seconds * SR)
    bed = spectrum_filter(rng.normal(0, 1, n), chain(hp(400, 2), lp(5500, 2), peak(2200, 1.2, 0.8)))
    bed *= 1 + 0.15 * smooth_rand(rng, n, 0.4)
    drops = np.zeros(n)
    count = int(seconds * 900)
    ln = int(0.012 * SR)
    tt = np.arange(ln) / SR
    for _ in range(count):
        i = rng.integers(0, n)
        f = rng.uniform(2200, 7000)
        amp = rng.pareto(2.5) * 0.3 + 0.05
        click = np.sin(TAU * f * tt + rng.uniform(0, TAU)) * np.exp(-tt * rng.uniform(300, 900))
        end = min(n, i + ln)
        drops[i:end] += amp * click[: end - i]
        if end - i < ln:
            drops[: ln - (end - i)] += amp * click[end - i:]
    # dikke druppels op steen en zink (lager, met een korte nagalm)
    big_len = int(0.08 * SR)
    tb = np.arange(big_len) / SR
    for _ in range(int(seconds * 7)):
        i = rng.integers(0, n)
        f = rng.uniform(700, 1700)
        tok = np.sin(TAU * f * tb * (1 + 0.3 * np.exp(-tb * 60))) * np.exp(-tb * rng.uniform(45, 90))
        amp = rng.uniform(0.6, 1.4)
        end = min(n, i + big_len)
        drops[i:end] += amp * tok[: end - i]
        if end - i < big_len:
            drops[: big_len - (end - i)] += amp * tok[end - i:]
    drops = spectrum_filter(drops, chain(hp(500, 1), lp(9000, 2)))
    return bed * 1.0 + drops * 0.9 * np.std(bed) / (np.std(drops) + 1e-9)


def wind(rng, seconds: float) -> np.ndarray:
    """Wind door een kier: ruis met een traag schuivende kleur, vlagen en een zacht fluiten. Lus."""
    n = int(seconds * SR)
    t = np.arange(n) / SR
    base = rng.normal(0, 1, n)
    low = spectrum_filter(base, chain(hp(70, 2), lp(600, 2)))
    mid = spectrum_filter(rng.normal(0, 1, n), chain(hp(300, 2), lp(1800, 2)))
    # vlagen: een paar keer per lus aanzwellen (precies lusvormig)
    gust = 0.55 + 0.45 * np.sin(TAU * 3 * t / seconds) * np.sin(TAU * 2 * t / seconds + 1.3)
    gust = np.clip(gust + 0.2 * np.sin(TAU * 7 * t / seconds + 0.5), 0.15, 1.2)
    # fluiten: een smalle band die met de vlagen meegaat
    whistle = spectrum_filter(rng.normal(0, 1, n), chain(peak(820, 40, 30), hp(500, 3), lp(1300, 3)))
    whistle /= np.std(whistle) + 1e-9
    out = low * gust + mid * gust ** 2 * 0.6
    out = out / (np.std(out) + 1e-9) + whistle * 0.08 * np.clip(gust - 0.6, 0, 1)
    return out


def drip(rng) -> np.ndarray:
    n = int(0.35 * SR)
    t = np.arange(n) / SR
    f = rng.uniform(1100, 1900)
    # de bel die knapt: toon die even omhoog glijdt, en een tikje
    ph = np.cumsum(TAU * f * (1 + 0.5 * (1 - np.exp(-t * 35))) / SR)
    tone = np.sin(ph) * np.exp(-t * rng.uniform(22, 35))
    tick = spectrum_filter(rng.normal(0, 1, n), chain(hp(3000, 2))) * np.exp(-t * 600) * 0.4
    return tone + tick


def sniff(rng) -> np.ndarray:
    """Snuiven: korte halen lucht door een grote, natte neus, met een grom eronder."""
    n = int(1.9 * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    starts = [0.0, 0.22, 0.42, 0.95]
    for k, t0 in enumerate(starts):
        ln = 0.16 if k < 3 else 0.42
        u = t - t0
        m = (u >= 0) & (u < ln)
        uu = u[m]
        env = np.sin(np.pi * uu / ln) ** (0.7 if k < 3 else 1.3)
        noise = rng.normal(0, 1, len(uu))
        out[m] += env * noise * (1.0 if k < 3 else 0.8)
    out = spectrum_filter(out, chain(hp(250, 2), lp(3200, 2), peak(900, 2.5, 3.0), peak(2100, 4, 1.5)))
    # nat: kleine knappende belletjes
    for _ in range(14):
        i = rng.integers(0, n - 400)
        ln = 300
        tt = np.arange(ln) / SR
        out[i:i + ln] += np.sin(TAU * rng.uniform(1500, 3500) * tt) * np.exp(-tt * 900) * rng.uniform(0.2, 0.6) * np.std(out)
    # een lage grom die er doorheen rommelt
    f0 = 52 * (1 + 0.1 * smooth_rand(rng, n, 4))
    ph = np.cumsum(TAU * f0 / SR)
    growl = (np.sin(ph) + 0.6 * np.sign(np.sin(ph * 2))) * (0.5 + 0.5 * np.abs(smooth_rand(rng, n, 25)))
    growl = spectrum_filter(growl, lp(400, 2)) * env_shape(n, 0.15, 1.6)
    return out / (np.std(out) + 1e-9) + growl * 0.5 / (np.std(growl) + 1e-9)


def env_shape(n: int, a: float, r: float) -> np.ndarray:
    t = np.arange(n) / SR
    dur = n / SR
    return np.clip(np.minimum(t / a, (dur - t) / r), 0, 1)


def loop_fade(x: np.ndarray, seconds: float) -> np.ndarray:
    """Laat het einde overvloeien in het begin (naadloze lus)."""
    k = int(seconds * SR)
    body = x[:-k].copy()
    tail = x[-k:]
    w = np.linspace(0, 1, k)
    body[:k] = body[:k] * np.sqrt(w) + tail * np.sqrt(1 - w)
    return body


def main() -> None:
    rng = np.random.default_rng(2611)
    write("hart.wav", heartbeat(rng), peak=0.95)
    lengths = {1: (1.5, 2.1), 2: (1.05, 1.45), 3: (0.42, 0.5)}
    for mode in (1, 2, 3):
        li, lo = lengths[mode]
        write(f"adem_in_{mode}.wav", breath(rng, li, True, mode), peak=0.8)
        write(f"adem_uit_{mode}.wav", breath(rng, lo, False, mode), peak=0.8)
    write("regen.wav", loop_fade(rain(rng, 17.0), 1.0), peak=0.8)
    write("wind.wav", wind(rng, 23.0), peak=0.8)
    for k in range(3):
        write(f"druppel_{k + 1}.wav", drip(rng), peak=0.7)
    write("monster_snuif.wav", sniff(rng), peak=0.85)


if __name__ == "__main__":
    main()
