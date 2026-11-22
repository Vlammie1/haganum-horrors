"""Maakt de enge geluiden van het spel uit echte opnames (CC0 of publiek domein, zie
assets/sounds/opnames/BRONNEN.md) en schrijft ze naar assets/sounds. Overschrijft de berekende
versies van tools/make_sounds.py met dezelfde naam. Vereist numpy.

    docent_gil_vrouw.wav, docent_gil_man.wav   een docent die gegrepen wordt (afgebroken gil)
    docent_gil.wav                             zelfde als de vrouwelijke (oude naam)
    monster_grom_1..3.wav                      beer, tijger en een grommende stem, lager gezet en gelaagd
    monster_gil.wav                            varkensgekrijs, kattengeblaas en uilengesis, lager gezet
    monster_schrik.wav                         schrikmoment: klap, gil en gegrom in je gezicht
    monster_scheur.wav                         vlees dat scheurt, botten die breken
    kast_open.wav                              een metalen kastdeur die wordt opengerukt

    python tools/make_recorded.py
"""
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "sounds" / "opnames"
OUT = ROOT / "assets" / "sounds"
SR = 44100


def load(name: str) -> np.ndarray:
    with wave.open(str(SRC / f"{name}.wav"), "rb") as w:
        assert w.getframerate() == SR and w.getsampwidth() == 2
        data = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float64) / 32768.0
        if w.getnchannels() == 2:
            data = data.reshape(-1, 2).mean(axis=1)
    return data / max(1e-6, np.max(np.abs(data)))


def pitch(x: np.ndarray, semitones: float) -> np.ndarray:
    """Toonhoogte en tempo samen omlaag of omhoog (zoals een bandje langzamer afspelen)."""
    ratio = 2 ** (semitones / 12)
    n = int(len(x) / ratio)
    return np.interp(np.arange(n) * ratio, np.arange(len(x)), x)


def spectrum(x: np.ndarray, gain_fn) -> np.ndarray:
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(np.fft.rfft(x) * gain_fn(f), len(x))


def lowpass(fc: float):
    return lambda f: 1 / np.sqrt(1 + (f / fc) ** 4)


def highpass(fc: float):
    return lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-3)) ** 4)


def fade(x: np.ndarray, fin: float = 0.005, fout: float = 0.08) -> np.ndarray:
    x = x.copy()
    a = max(1, int(fin * SR))
    b = max(1, int(fout * SR))
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b)
    return x


def mix(*parts) -> np.ndarray:
    """parts: (signaal, start in s, versterking)."""
    n = max(int(t * SR) + len(s) for s, t, _ in parts)
    out = np.zeros(n)
    for s, t, g in parts:
        i = int(t * SR)
        out[i:i + len(s)] += s * g
    return out


def cut_short(x: np.ndarray, at: float, tail: float = 0.03) -> np.ndarray:
    """Abrupt afbreken (iemand wordt gegrepen), met een heel korte uitloop zonder klik."""
    n = int(at * SR)
    x = x[:n].copy()
    k = int(tail * SR)
    x[-k:] *= np.linspace(1, 0, k) ** 2
    return x


def saturate(x: np.ndarray, drive: float) -> np.ndarray:
    return np.tanh(x * drive) / np.tanh(drive)


def write(name: str, x: np.ndarray, peak: float = 0.95) -> None:
    x = x - np.mean(x)
    x = x / max(1e-6, np.max(np.abs(x))) * peak
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
    print(f"{OUT / name}  {len(x) / SR:.2f} s")


def main() -> None:
    # docenten: een echte gil die halverwege wordt afgebroken, met een verstikt staartje
    woman = load("scream_woman_2")
    choke = load("choke_man_1")
    gil_v = mix((fade(cut_short(woman, 1.15)), 0.0, 1.0), (fade(pitch(choke, 4)[: int(0.9 * SR)], 0.02, 0.4), 1.12, 0.35))
    write("docent_gil_vrouw.wav", gil_v)
    write("docent_gil.wav", gil_v)
    man = load("scream_man_2")
    gil_m = mix((fade(cut_short(man, 1.5)), 0.0, 1.0), (fade(choke[: int(1.0 * SR)], 0.02, 0.5), 1.45, 0.45))
    write("docent_gil_man.wav", gil_m)

    # grommen: dier lager gezet, met een grommende menselijke stem eronder voor de "keel"
    bear1, bear2 = load("growl_bear_1"), load("growl_bear_2")
    tiger1 = load("growl_tiger_1")
    g1, g2, g3 = load("growl_1"), load("growl_2"), load("growl_3")
    grom = [
        mix((pitch(bear1, -5), 0.0, 1.0), (pitch(g3, -7), 0.05, 0.5)),
        mix((pitch(tiger1, -4), 0.0, 1.0), (pitch(g1, -6)[: int(2.6 * SR)], 0.1, 0.45)),
        mix((pitch(bear2, -6), 0.0, 1.0), (pitch(g2, -5)[: int(1.8 * SR)], 0.0, 0.55)),
    ]
    for k, g in enumerate(grom):
        g = spectrum(g, highpass(40))
        write(f"monster_grom_{k + 1}.wav", fade(saturate(g, 1.8), 0.01, 0.3))

    # gil als het je ziet: gekrijs van een varken en een kat, gesis van een uil, alles lager
    pig = load("squeal_pig_1")
    cat = load("snarl_cat_1")
    owl = load("hiss_owl_1")
    shriek = mix(
        (pitch(pig, -5), 0.0, 1.0),
        (pitch(cat, -3), 0.05, 0.7),
        (pitch(owl, -4), 0.0, 0.5),
        (pitch(load("growl_tiger_2"), -3), 0.15, 0.6),
    )
    write("monster_gil.wav", fade(saturate(spectrum(shriek, highpass(60)), 2.2), 0.005, 0.4))

    # schrikmoment: een droge klap, de gil vlak in je gezicht en een diep gegrom eronder
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    hit = np.sin(2 * np.pi * np.cumsum(45 + 120 * np.exp(-t * 18)) / SR) * np.exp(-t * 5)
    hit += np.random.default_rng(3).uniform(-1, 1, n) * np.exp(-t * 30) * 0.8
    jump = mix(
        (hit, 0.0, 1.0),
        (pitch(pig, -3), 0.02, 0.9),
        (pitch(cat, -2), 0.0, 0.6),
        (pitch(bear1, -4), 0.05, 0.9),
        (pitch(owl, -2), 0.1, 0.5),
    )
    write("monster_schrik.wav", fade(saturate(jump, 2.8)[: int(1.5 * SR)], 0.001, 0.25), 0.98)

    # opeten: scheuren, natte smakken en brekende botten, door elkaar
    tear = mix(
        (load("tear_1"), 0.0, 1.0),
        (load("tear_2"), 0.6, 0.9),
        (load("bone_break_wet_1"), 0.35, 0.9),
        (load("squelch_1"), 0.9, 0.7),
        (load("bone_crack_1"), 1.3, 0.8),
        (load("squelch_3"), 1.7, 0.6),
        (load("bone_break_wet_2"), 2.0, 0.9),
        (pitch(g3, -6), 0.2, 0.35),
    )
    write("monster_scheur.wav", fade(tear, 0.005, 0.4))

    # kastdeur die wordt opengerukt
    kast = mix((load("locker_open_1"), 0.0, 1.0), (load("locker_rattle_1"), 0.08, 0.9), (pitch(load("locker_open_2"), -3)[: int(0.5 * SR)], 0.02, 0.4))
    write("kast_open.wav", fade(kast, 0.001, 0.15))


if __name__ == "__main__":
    main()
