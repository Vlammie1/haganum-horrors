"""Stem en gewrichten van De Nablijver, naar assets/sounds.

    nablijver_tel_1..10   telt fluisterend af, zoals bij verstoppertje
    nablijver_hallo, _iemand, _juf, _huis   roept als een kind uit een leeg lokaal
    nablijver_gezien, _ikkom, _lach         als het klaar is met tellen
    nablijver_knak_1..4   gewrichten die verspringen bij het openvouwen (echte opnames, zie BRONNEN.md)

De stem is een synthetische stem (ElevenLabs, bibliotheekstem "Daantje"), hier hoger gestemd en
in een lege gang gezet: er is geen kind opgenomen. Bronnen: assets/sounds/opnames/nablijver_*.mp3.
Vereist numpy en ffmpeg. Draai daarna tools/maak_ogg.py.

    python tools/make_nablijver_stem.py
"""
import subprocess
import wave
from pathlib import Path

import numpy as np

RATE = 22050
OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds"
SRC = OUT / "opnames"
RNG = np.random.default_rng(3)
# begin en eind van elk woord in de bron (seconden)
TELLEN = [(0.20, 1.25), (1.72, 2.85), (3.30, 4.30), (4.76, 5.78), (6.19, 7.22), (7.55, 8.18), (9.00, 10.02), (10.36, 11.26), (11.56, 12.54), (12.83, 13.44)]
ZINNEN = {"hallo": (0.28, 0.86), "iemand": (1.86, 2.92), "juf": (3.80, 4.38), "huis": (5.30, 6.52),
          "gezien": (7.39, 9.36), "ikkom": (10.20, 11.10), "lach": (11.76, 12.60)}


def load(name: str, up: float) -> np.ndarray:
    """Laadt en stemt hoger: toon en klankkleur samen omhoog, het tempo blijft bijna gelijk."""
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(SRC / name), "-af",
                          f"aresample=44100,asetrate={int(44100 * up)},aresample={RATE},atempo={1 / up * 0.94:.4f}",
                          "-ac", "1", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(float)


def hall(x: np.ndarray, seconds: float, wet: float) -> np.ndarray:
    """Galm van een lange stenen gang."""
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    ir = RNG.normal(size=n) * np.exp(-t * 5.2 / seconds)
    ir = np.convolve(ir, np.ones(5) / 5, "same")
    ir[: int(0.018 * RATE)] = 0
    ir /= np.sqrt((ir ** 2).sum())
    size = len(x) + n
    y = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)
    y[: len(x)] += x / wet
    return y * wet


def write(name: str, x: np.ndarray, peak: float) -> None:
    x = x / max(1e-6, np.abs(x).max()) * peak
    x[-200:] *= np.linspace(1, 0, 200)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((x * 32767).astype("<i2").tobytes())
    print(f"{name}.wav {len(x) / RATE:.1f} s")


def cut(x: np.ndarray, a: float, b: float) -> np.ndarray:
    k = 1 / 0.94
    s = x[int(a * k * RATE):int(b * k * RATE)].copy()
    f = int(0.012 * RATE)
    s[:f] *= np.linspace(0, 1, f)
    s[-3 * f:] *= np.linspace(1, 0, 3 * f)
    return s


def recorded(name: str, up: float) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(SRC / f"{name}.wav"), "-af",
                          f"aresample=44100,asetrate={int(44100 * up)},aresample={RATE}",
                          "-ac", "1", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(float)[: int(0.7 * RATE)].copy()
    x[-400:] *= np.linspace(1, 0, 400)
    return x / max(1e-6, np.abs(x).max())


def crack(k: int) -> np.ndarray:
    """Een gewricht dat verspringt: echte opnames van brekend bot, met een doffe klap eronder."""
    a = recorded(["bone_crack_1", "bone_crack_2", "bone_break_wet_1", "bone_break_wet_2"][k], [0.9, 0.8, 1.0, 0.85][k])
    t = np.arange(len(a)) / RATE
    a += 0.5 * np.sin(2 * np.pi * (95 - 50 * t) * t) * np.exp(-t * 20)
    return hall(a, 0.5, 0.30)


def main() -> None:
    tel = load("nablijver_tellen.mp3", 1.24)
    for i, (a, b) in enumerate(TELLEN):
        write(f"nablijver_tel_{i + 1}", hall(cut(tel, a, b), 1.1, 0.30), 0.55)
    zin = load("nablijver_zinnen.mp3", 1.20)
    for name, (a, b) in ZINNEN.items():
        write(f"nablijver_{name}", hall(cut(zin, a, b), 1.5, 0.42), 0.7)
    for k in range(4):
        write(f"nablijver_knak_{k + 1}", crack(k), 0.9)


main()
