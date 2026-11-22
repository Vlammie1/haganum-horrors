"""Berekent de geluiden van het monster en schrijft ze naar assets/sounds (alleen standaardbibliotheek).

Aan de klank hoor je hoe dichtbij het is:
    ver      monster_rommel.wav (lus)   dof gerommel, en monster_stap_1..3.wav: zware stappen die door vloeren dreunen
    middel   monster_adem.wav (lus)     trage, natte ademhaling, en monster_grom_1..3.wav: grommen
    dichtbij monster_klik.wav (lus)     natte klikken en kraken, en monster_rasp.wav (lus): raspende adem vlakbij
    gezien   monster_gil.wav            een gil die overslaat als het je ziet
    gepakt   monster_schrik.wav         klap en gil in je gezicht bij het schrikmoment
    eten     docent_gil.wav             een docent die in paniek gilt, en monster_scheur.wav: scheuren en kraken
    spullen  radar_piep.wav, wekker_tik.wav (lus), wekker_bel.wav (lus), blikje.wav

Alles is hier berekend, dus vrij van rechten. De gillen, grommen, het schrikmoment en het
scheuren worden sindsdien gemaakt uit echte opnames (tools/make_recorded.py); de functies daarvoor
staan hier nog als reserve.
    python tools/make_sounds.py
"""
import array
import math
import random
import wave
from pathlib import Path

RATE = 22050
OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds"
TAU = math.tau


def write(name: str, s: list, loop_fade: float = 0.0, peak_to: float = 0.9) -> None:
    """Normaliseert en schrijft. Met loop_fade loopt het staartje over in het begin (naadloze lus)."""
    if loop_fade > 0.0:
        n_fade = int(loop_fade * RATE)
        body = s[:-n_fade]
        tail = s[-n_fade:]
        for i in range(n_fade):
            t = i / n_fade
            body[i] = body[i] * t + tail[i] * (1.0 - t)
        s = body
    peak = max(1e-6, max(abs(x) for x in s))
    gain = peak_to / peak
    data = array.array("h", (int(max(-1.0, min(1.0, x * gain)) * 32767) for x in s))
    OUT.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT / name), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(data.tobytes())
    print(OUT / name, f"{len(s) / RATE:.1f} s")


class Biquad:
    """Banddoorlaat- of laagdoorlaatfilter (RBJ-kookboek)."""

    def __init__(self, kind: str, freq: float, q: float = 0.7):
        self.kind = kind
        self.q = q
        self.x1 = self.x2 = self.y1 = self.y2 = 0.0
        self.set(freq)

    def set(self, freq: float) -> None:
        freq = max(20.0, min(RATE * 0.45, freq))
        w0 = TAU * freq / RATE
        alpha = math.sin(w0) / (2 * self.q)
        cw = math.cos(w0)
        if self.kind == "band":
            b0, b1, b2 = alpha, 0.0, -alpha
        elif self.kind == "high":
            b0, b1, b2 = (1 + cw) / 2, -(1 + cw), (1 + cw) / 2
        else:
            b0, b1, b2 = (1 - cw) / 2, 1 - cw, (1 - cw) / 2
        a0, a1, a2 = 1 + alpha, -2 * cw, 1 - alpha
        self.b0, self.b1, self.b2 = b0 / a0, b1 / a0, b2 / a0
        self.a1, self.a2 = a1 / a0, a2 / a0

    def __call__(self, x: float) -> float:
        y = self.b0 * x + self.b1 * self.x1 + self.b2 * self.x2 - self.a1 * self.y1 - self.a2 * self.y2
        self.x2, self.x1 = self.x1, x
        self.y2, self.y1 = self.y1, y
        return y


def smooth_noise(rng: random.Random, n: int, rate_hz: float) -> list:
    """Traag veranderende ruis tussen -1 en 1 (voor onregelmatige toonhoogte en sterkte)."""
    out = []
    step = max(1, int(RATE / rate_hz))
    a = rng.uniform(-1, 1)
    b = rng.uniform(-1, 1)
    for i in range(n):
        k = i % step
        if k == 0 and i > 0:
            a, b = b, rng.uniform(-1, 1)
        t = k / step
        t = t * t * (3 - 2 * t)
        out.append(a + (b - a) * t)
    return out


def formants(x: float, filters: list) -> float:
    return sum(f(x) * g for f, g in filters)


def breath(seconds: float, seed: int, rate: float, rough: float, pitch: float) -> list:
    """Ademhaling: in en uit door een natte keel. rough = rasp, pitch = hoe hoog de keel klinkt."""
    rng = random.Random(seed)
    n = int(seconds * RATE)
    s = [0.0] * n
    filt = [(Biquad("band", 420 * pitch, 2.5), 1.0), (Biquad("band", 1100 * pitch, 3.0), 0.6), (Biquad("band", 2600 * pitch, 4.0), 0.25)]
    low = Biquad("low", 3500)
    jitter = smooth_noise(rng, n, 9)
    period = 1.0 / rate
    phase = 0.0
    for i in range(n):
        t = i / RATE
        cyc = (t % period) / period
        inhale = cyc < 0.42
        u = cyc / 0.42 if inhale else (cyc - 0.42) / 0.58
        env = math.sin(math.pi * u) ** (1.6 if inhale else 1.1)
        env *= 0.55 if inhale else 1.0
        x = rng.uniform(-1, 1)
        # rasp: de keel klappert onregelmatig bij het uitademen
        phase += TAU * (34 + 10 * jitter[i]) / RATE
        flap = 0.5 + 0.5 * math.sin(phase)
        x *= 1.0 - rough + rough * flap ** 3 * 2.2
        if inhale:
            x *= 0.7
        s[i] = low(formants(x, filt)) * env
    return s


def growl(seconds: float, seed: int, base: float) -> list:
    """Grom: lage, onregelmatige keeltoon met ruis, door een holle mond."""
    rng = random.Random(seed)
    n = int(seconds * RATE)
    s = [0.0] * n
    jit = smooth_noise(rng, n, 14)
    amp_n = smooth_noise(rng, n, 5)
    filt = [(Biquad("band", 300, 3.0), 1.0), (Biquad("band", 700, 4.0), 0.7), (Biquad("band", 1800, 5.0), 0.3)]
    low = Biquad("low", 2400)
    ph = ph2 = 0.0
    for i in range(n):
        t = i / RATE
        f = base * (1.0 + 0.18 * jit[i]) * (1.0 - 0.15 * t / seconds)
        ph += TAU * f / RATE
        ph2 += TAU * f * 0.503 / RATE
        saw = (ph / TAU) % 1.0 * 2 - 1
        sub = math.sin(ph2)
        # ruwheid: snelle amplitudemodulatie, zoals een keel die ratelt
        rattle = 0.55 + 0.45 * math.sin(TAU * (27 + 8 * jit[i]) * t)
        x = (saw * 0.7 + sub * 0.5 + rng.uniform(-1, 1) * 0.35) * rattle
        att = min(1.0, t / 0.25)
        rel = min(1.0, (seconds - t) / 0.6)
        env = att * rel * (0.75 + 0.25 * amp_n[i])
        y = formants(x, filt)
        y = math.tanh(y * 2.5)
        s[i] = low(y) * env
    return s


def clicks(seconds: float, seed: int) -> list:
    """Natte klikken, knakkende gewrichten en druppels, onregelmatig verdeeld."""
    rng = random.Random(seed)
    n = int(seconds * RATE)
    s = [0.0] * n
    t = 0.1
    while t < seconds - 0.3:
        start = int(t * RATE)
        kind = rng.random()
        if kind < 0.55:
            # klik: korte resonante tik, vaak twee of drie achter elkaar
            for k in range(rng.choice((1, 2, 3))):
                f = rng.uniform(900, 2600)
                bp = Biquad("band", f, 9.0)
                st = start + int(k * rng.uniform(0.035, 0.08) * RATE)
                for i in range(int(0.05 * RATE)):
                    if st + i >= n:
                        break
                    e = math.exp(-i / (0.004 * RATE))
                    s[st + i] += bp(rng.uniform(-1, 1) * e) * 3.0
        elif kind < 0.8:
            # knak: droog gewricht dat kraakt
            hp = Biquad("high", 1500)
            for i in range(int(0.12 * RATE)):
                if start + i >= n:
                    break
                crack = 1.0 if rng.random() < 0.06 else 0.0
                s[start + i] += hp(rng.uniform(-1, 1) * crack) * 1.4
        else:
            # natte smak: lage plop met een dalende toon
            ph = 0.0
            for i in range(int(0.09 * RATE)):
                if start + i >= n:
                    break
                u = i / RATE
                ph += TAU * (420 - 2600 * u) / RATE
                s[start + i] += math.sin(ph) * math.exp(-u * 45) * 0.8
        t += rng.uniform(0.18, 0.9)
    return s


def scream(seconds: float, seed: int) -> list:
    """Gil: meerdere ontstemde stemmen die omhoog schieten en overslaan."""
    rng = random.Random(seed)
    n = int(seconds * RATE)
    s = [0.0] * n
    voices = [(1.0, 0.0), (1.013, 1.0), (0.497, 2.0), (1.51, 3.0)]
    jit = smooth_noise(rng, n, 22)
    filt = [(Biquad("band", 900, 2.5), 1.0), (Biquad("band", 2200, 3.5), 0.8), (Biquad("band", 3400, 5.0), 0.4)]
    phases = [0.0] * len(voices)
    for i in range(n):
        t = i / RATE
        # toonhoogte: snel omhoog, trillend vasthouden, aan het eind omlaag breken
        contour = 260 + 520 * min(1.0, t / 0.18) - 300 * max(0.0, (t - seconds * 0.7) / (seconds * 0.3))
        x = 0.0
        for k, (mul, _) in enumerate(voices):
            f = contour * mul * (1 + 0.04 * jit[i] + 0.02 * math.sin(TAU * 7.5 * t + k))
            phases[k] += TAU * f / RATE
            x += ((phases[k] / TAU) % 1.0 * 2 - 1) * (0.6 if k == 2 else 0.4)
        x += rng.uniform(-1, 1) * 0.6
        env = min(1.0, t / 0.04) * min(1.0, (seconds - t) / 0.35)
        y = math.tanh(formants(x, filt) * 3.0)
        s[i] = y * env
    return s


def rumble(seconds: float, seed: int) -> list:
    """Dof gerommel ver weg: lage ruis en een zwevende grondtoon."""
    rng = random.Random(seed)
    n = int(seconds * RATE)
    s = [0.0] * n
    lp = Biquad("low", 90, 0.9)
    lp2 = Biquad("low", 160, 0.7)
    amp = smooth_noise(rng, n, 0.6)
    for i in range(n):
        t = i / RATE
        x = lp(rng.uniform(-1, 1)) * 4.0
        tone = math.sin(TAU * 33 * t) * 0.3 + math.sin(TAU * 33.4 * t) * 0.3
        s[i] = lp2(x + tone) * (0.6 + 0.4 * amp[i])
    return s


def heavy_step(seed: int) -> list:
    """Zware stap: een dreun met een knerpend, nat staartje (klinkt door vloeren heen)."""
    rng = random.Random(seed)
    n = int(0.9 * RATE)
    s = [0.0] * n
    lp = Biquad("low", 220, 0.8)
    bp = Biquad("band", rng.uniform(700, 1100), 3.0)
    ph = 0.0
    for i in range(n):
        u = i / RATE
        ph += TAU * (52 + 60 * math.exp(-u * 25)) / RATE
        thump = math.sin(ph) * math.exp(-u * 7.5)
        noise = lp(rng.uniform(-1, 1)) * math.exp(-u * 14) * 2.5
        crunch = bp(rng.uniform(-1, 1) * (1.0 if rng.random() < 0.12 else 0.0)) * math.exp(-max(0.0, u - 0.05) * 18) * 2.0
        s[i] = math.tanh((thump + noise) * 1.6) + crunch * 0.4
    return s


def jumpscare(seed: int) -> list:
    """Schrikmoment: een klap, een gil die in je gezicht ontploft en vervormde ruis eronder."""
    rng = random.Random(seed)
    n = int(1.5 * RATE)
    s = [0.0] * n
    yell = scream(1.4, seed + 1)
    lp = Biquad("low", 140, 0.8)
    ph = 0.0
    for i in range(n):
        u = i / RATE
        ph += TAU * (45 + 120 * math.exp(-u * 18)) / RATE
        hit = math.sin(ph) * math.exp(-u * 4.0) * 1.4
        noise = rng.uniform(-1, 1) * (0.9 * math.exp(-u * 6.0) + 0.25)
        rumble_ = lp(rng.uniform(-1, 1)) * 3.0
        v = hit + noise * 0.6 + rumble_ * 0.4
        if i < len(yell):
            v += yell[i] * 1.3
        s[i] = math.tanh(v * 2.2) * min(1.0, (1.5 - u) / 0.25)
    return s


def human_scream(seconds: float, seed: int) -> list:
    """Menselijke gil van paniek: klinker 'aa', trillend, overslaand en ademend."""
    rng = random.Random(seed)
    n = int(seconds * RATE)
    s = [0.0] * n
    jit = smooth_noise(rng, n, 6)
    filt = [(Biquad("band", 850, 6.0), 1.0), (Biquad("band", 1250, 7.0), 0.7), (Biquad("band", 2900, 8.0), 0.35)]
    ph = 0.0
    for i in range(n):
        t = i / RATE
        rise = min(1.0, t / 0.12)
        f = (330 + 260 * rise) * (1 + 0.06 * jit[i] + 0.025 * math.sin(TAU * 6.5 * t))
        if t > seconds * 0.55:
            f *= 1.0 - 0.35 * (t - seconds * 0.55) / (seconds * 0.45)
        ph += TAU * f / RATE
        pulse = ((ph / TAU) % 1.0)
        glottal = (pulse * 2 - 1) - 0.6 * math.sin(ph)
        v = glottal + rng.uniform(-1, 1) * 0.25
        env = min(1.0, t / 0.05) * min(1.0, (seconds - t) / 0.3)
        s[i] = math.tanh(formants(v, filt) * 2.0) * env
    return s


def tearing(seconds: float, seed: int) -> list:
    """Scheuren en kraken: natte smakken, knappende botten en scheurend weefsel."""
    rng = random.Random(seed)
    n = int(seconds * RATE)
    s = [0.0] * n
    tear_bp = Biquad("band", 900, 1.2)
    low = Biquad("low", 600)
    amp = smooth_noise(rng, n, 7)
    for i in range(n):
        t = i / RATE
        rip = tear_bp(rng.uniform(-1, 1)) * max(0.0, amp[i]) * 1.6
        s[i] = rip + low(rng.uniform(-1, 1)) * 0.3
    t = 0.05
    while t < seconds - 0.15:
        start = int(t * RATE)
        if rng.random() < 0.45:
            # bot dat knapt: harde breedbandige tik met een korte nagalm
            hp = Biquad("high", 1200)
            for i in range(int(0.06 * RATE)):
                if start + i < n:
                    s[start + i] += hp(rng.uniform(-1, 1)) * math.exp(-i / (0.006 * RATE)) * 3.0
        else:
            # natte smak
            ph = 0.0
            f0 = rng.uniform(250, 500)
            for i in range(int(0.14 * RATE)):
                if start + i < n:
                    u = i / RATE
                    ph += TAU * (f0 - 1500 * u) / RATE
                    s[start + i] += (math.sin(ph) + rng.uniform(-1, 1) * 0.4) * math.exp(-u * 28) * 1.2
        t += rng.uniform(0.07, 0.3)
    return [math.tanh(x * 1.5) for x in s]


def radar_beep() -> list:
    """Piepje van de radar: kort, elektronisch, met een zacht tikje van de luidspreker."""
    n = int(0.11 * RATE)
    s = [0.0] * n
    for i in range(n):
        t = i / RATE
        env = min(1.0, t / 0.003) * math.exp(-t * 32)
        s[i] = (math.sin(TAU * 1480 * t) + 0.25 * math.sin(TAU * 2960 * t) + 0.08 * math.sin(TAU * 4440 * t)) * env
    return s


def clock_tick() -> list:
    """Tikkende wekker: tik-tak, vier per seconde, precies een seconde lang (lus)."""
    rng = random.Random(5)
    n = RATE
    s = [0.0] * n
    for k in range(4):
        start = int(k * RATE / 4)
        f = 3100 if k % 2 == 0 else 2600
        bp = Biquad("band", f, 6.0)
        for i in range(int(0.03 * RATE)):
            t = i / RATE
            s[start + i] += bp(rng.uniform(-1, 1)) * math.exp(-t * 260) * 3.0
            s[start + i] += math.sin(TAU * f * 0.37 * t) * math.exp(-t * 400) * 0.3
    return s


def alarm_bell(seconds: float) -> list:
    """Ouderwetse wekker: een hamertje slaat heel snel om en om op twee belletjes."""
    rng = random.Random(9)
    n = int(seconds * RATE)
    s = [0.0] * n
    rate = 17.0
    partials = [(1.0, 1.0, 9.0), (2.32, 0.5, 14.0), (4.25, 0.3, 22.0), (6.63, 0.15, 30.0)]
    k = 0
    t0 = 0.0
    while t0 < seconds:
        base = 2150.0 if k % 2 == 0 else 2480.0
        start = int(t0 * RATE)
        strike = rng.uniform(0.75, 1.0)
        for i in range(int(0.35 * RATE)):
            if start + i >= n:
                break
            t = i / RATE
            v = 0.0
            for ratio, amp, dec in partials:
                v += amp * math.sin(TAU * base * ratio * t) * math.exp(-t * dec)
            v += rng.uniform(-1, 1) * math.exp(-t * 900) * 0.6
            s[start + i] += v * strike
        k += 1
        t0 += 1.0 / rate * rng.uniform(0.96, 1.04)
    # het geratel van de kast van de wekker
    hp = Biquad("high", 1800)
    return [math.tanh(x * 0.9) + hp(rng.uniform(-1, 1)) * 0.04 for x in s]


def can_open() -> list:
    """Blikje open: het lipje knakt, het sist, en twee slokken."""
    rng = random.Random(13)
    n = int(1.6 * RATE)
    s = [0.0] * n
    hp = Biquad("high", 3500)
    bp = Biquad("band", 2400, 1.5)
    for i in range(n):
        t = i / RATE
        crack = rng.uniform(-1, 1) * math.exp(-t * 400) * 1.6 if t < 0.03 else 0.0
        hiss = hp(rng.uniform(-1, 1)) * math.exp(-max(0.0, t - 0.01) * 6.5) * 0.9 if t > 0.01 else 0.0
        fizz = bp(rng.uniform(-1, 1) * (1.0 if rng.random() < 0.03 else 0.0)) * math.exp(-t * 2.0) * 1.2
        s[i] = crack + hiss + fizz
    for g0 in (0.85, 1.25):
        start = int(g0 * RATE)
        ph = 0.0
        for i in range(int(0.22 * RATE)):
            if start + i >= n:
                break
            u = i / RATE
            ph += TAU * (180 + 260 * u) / RATE
            env = math.sin(math.pi * min(1.0, u / 0.22)) ** 2
            s[start + i] += (math.sin(ph) + 0.3 * math.sin(ph * 2.7)) * env * 0.5
    return s


def main() -> None:
    # schrik, gil, grommen, scheuren en de docentgil komen uit echte opnames: tools/make_recorded.py
    write("monster_rommel.wav", rumble(9.0, 11), loop_fade=1.5, peak_to=0.8)
    for k in range(3):
        write(f"monster_stap_{k + 1}.wav", heavy_step(40 + k))
    write("monster_adem.wav", breath(3 / 0.36 + 1.0, 21, rate=0.36, rough=0.45, pitch=0.8), loop_fade=1.0)
    write("monster_rasp.wav", breath(3 / 0.62 + 0.7, 22, rate=0.62, rough=0.9, pitch=1.15), loop_fade=0.7)
    write("monster_klik.wav", clicks(7.0, 51), loop_fade=0.3, peak_to=0.8)
    write("radar_piep.wav", radar_beep(), peak_to=0.7)
    write("wekker_tik.wav", clock_tick(), peak_to=0.6)
    write("wekker_bel.wav", alarm_bell(3.0), loop_fade=0.4, peak_to=0.8)
    write("blikje.wav", can_open(), peak_to=0.8)


if __name__ == "__main__":
    main()
