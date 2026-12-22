"""Bouwt het lichaam van De Nablijver: een kind in een ouderwets schooluniform dat zich kan
openvouwen tot een veel te lang lijf. Alles is hier berekend, er is geen echt kind of persoon
als voorbeeld gebruikt.

    "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" -b --factory-startup -P tools/maak_nablijver.py

Schrijft assets/models/nablijver/nablijver.glb (en een kopie voor de webversie in
web/public/models) en data/nablijver.json met per bot de korte en de lange plek.

Hoe het rekken werkt: de huid tussen twee gewrichten hangt met een verloop aan het begin- en het
eindbot van dat stuk. Schuiven de botten uit elkaar, dan rekt de huid mee. Kleren hangen aan één
bot en houden dus hun kindermaat: ze lijken te klein zodra het lijf langer wordt.

Assen zoals in Godot: y omhoog, het gezicht kijkt naar -z. Alle botten staan in rust recht
(geen draaiing), zodat de draaiingen in monster_body.gd en monster_body.ts gewone assen zijn.
Blender is alleen nodig voor openvdb (van volume naar net); tools/uitdunnen.mjs dunt het net uit.
"""
import ast
import hashlib
import json
import math
import struct
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import openvdb as vdb

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "models" / "nablijver" / "nablijver.glb"
OUT_WEB = ROOT / "web" / "public" / "models" / "nablijver.glb"
OUT_JSON = ROOT / "data" / "nablijver.json"
RNG = np.random.default_rng(7)

# ---------------------------------------------------------------- botten

A_DIR = np.array([math.sin(math.radians(22)), -math.cos(math.radians(22)), 0.0])  # rustrichting arm
A_IN = np.array([A_DIR[1], -A_DIR[0], 0.0])  # naar het lijf toe (handpalm)
FWD = np.array([0.0, 0.0, -1.0])

BONES = []      # (naam, ouder, rustplek, lange plek)
IDX = {}


def bone(name, parent, rest, long_offset=None):
    """long_offset: verschuiving ten opzichte van de ouder in de lange stand (None: zoals in rust)."""
    rest = np.array(rest, float)
    if parent is None:
        long = rest if long_offset is None else np.array(long_offset, float)
    else:
        p = BONES[IDX[parent]]
        off = rest - p[2] if long_offset is None else np.array(long_offset, float)
        long = p[3] + off
    IDX[name] = len(BONES)
    BONES.append((name, parent, rest, long))


H = np.array([0.0, 1.09, 0.0])          # schedelbasis
SH = np.array([0.112, 0.995, 0.004])
UP, FO, HA = 0.19, 0.17, 0.062
LUP, LFO, LHA = 0.66, 0.70, 0.10
FINGERS = [  # plek langs de voorkant van de palm (naar voren), lengte, straal, plek langs de hand
    (0.034, 0.046, 0.0066, 0.012, 0.75),   # duim
    (0.024, 0.056, 0.0060, 0.066, 0.06),
    (0.008, 0.063, 0.0061, 0.070, 0.0),
    (-0.008, 0.058, 0.0059, 0.067, -0.05),
    (-0.022, 0.046, 0.0053, 0.061, -0.12),
]
F_LONG = 3.1


def finger_dir(k):
    spread = FINGERS[k][4]
    d = A_DIR * math.cos(spread) + FWD * math.sin(spread)
    return d / np.linalg.norm(d)


def mirror(v, side):
    v = np.array(v, float).copy()
    if side == 0:
        v[0] = -v[0]
    return v


bone("hips", None, (0, 0.64, 0), (0, 1.36, 0))
bone("belly", "hips", (0, 0.72, 0), (0, 0.20, 0))
bone("chest", "belly", (0, 0.86, 0), (0, 0.40, 0))
bone("neck", "chest", (0, 1.035, 0.008), (0, 0.19, 0.008))
bone("head", "neck", H, (0, 0.33, -0.008))
bone("jaw", "head", H + np.array([0, 0.048, -0.012]))
bone("hair_l", "head", H + np.array([-0.012, 0.176, -0.055]))
bone("hair_r", "head", H + np.array([0.012, 0.176, -0.055]))
bone("hair_b", "head", H + np.array([0, 0.165, 0.045]))
for side in (0, 1):
    n = "lr"[side]
    m = lambda v, side=side: mirror(v, side)
    bone(f"thigh_{n}", "hips", m((0.064, 0.62, 0)))
    bone(f"thigh_e_{n}", f"thigh_{n}", m((0.064, 0.35, 0)), (0, -0.63, 0))
    bone(f"shin_{n}", f"thigh_{n}", m((0.064, 0.35, 0)), (0, -0.63, 0))
    bone(f"shin_e_{n}", f"shin_{n}", m((0.064, 0.07, 0)), (0, -0.66, 0))
    bone(f"foot_{n}", f"shin_{n}", m((0.064, 0.07, 0)), (0, -0.66, 0))
    s = SH
    e = s + A_DIR * UP
    w = e + A_DIR * FO
    bone(f"arm_{n}", "chest", m(s), m((0.135, 0.14, 0.004)))
    bone(f"arm_e_{n}", f"arm_{n}", m(e), m(A_DIR * LUP))
    bone(f"fore_{n}", f"arm_{n}", m(e), m(A_DIR * LUP))
    bone(f"fore_e_{n}", f"fore_{n}", m(w), m(A_DIR * LFO))
    bone(f"hand_{n}", f"fore_{n}", m(w), m(A_DIR * LFO))
    for k, (fz, ln, r, along, sp) in enumerate(FINGERS):
        base = w + A_DIR * along + FWD * fz
        d = finger_dir(k)
        grow = np.array(A_DIR * along * (LHA / HA) + FWD * fz * 1.25)
        bone(f"f{k}a_{n}", f"hand_{n}", m(base), m(grow))
        bone(f"f{k}b_{n}", f"f{k}a_{n}", m(base + d * ln * 0.5), m(d * ln * 0.5 * F_LONG))
        bone(f"f{k}c_{n}", f"f{k}b_{n}", m(base + d * ln), m(d * ln * 0.5 * F_LONG))

REST = np.array([b[2] for b in BONES])
LONG = np.array([b[3] for b in BONES])

# ---------------------------------------------------------------- vormen (afstandsvelden)


def length(*c):
    return np.sqrt(sum(x * x for x in c))


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0.0, 1.0)
    return b + (a - b) * h - k * h * (1.0 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def sphere(p, c, r):
    return length(p[0] - c[0], p[1] - c[1], p[2] - c[2]) - r


def ellipsoid(p, c, r):
    q = [(p[i] - c[i]) / r[i] for i in range(3)]
    k0 = length(*q)
    k1 = length(*[q[i] / r[i] for i in range(3)])
    return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)


def cone(p, a, b, ra, rb):
    """Ronde kegel tussen a en b; geeft ook hoe ver je langs de as bent (0..1)."""
    a = np.asarray(a, float)
    b = np.asarray(b, float)
    ab = b - a
    d = [p[i] - a[i] for i in range(3)]
    t = np.clip(sum(d[i] * ab[i] for i in range(3)) / float(ab @ ab), 0.0, 1.0)
    return length(*[d[i] - ab[i] * t for i in range(3)]) - (ra + (rb - ra) * t), t


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def noise(p, freq, seed=0):
    """Goedkope zachte ruis van gestapelde sinussen, ongeveer -1..1."""
    r = np.random.default_rng(seed)
    out = 0.0
    for _ in range(6):
        d = r.normal(size=3)
        d /= np.linalg.norm(d)
        out = out + np.sin((p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) * freq * r.uniform(0.6, 1.6) + r.uniform(0, 6.28))
    return out / 3.2


def absx(p):
    return [np.abs(p[0]), p[1], p[2]]


def torso(p):
    d = ellipsoid(p, (0, 0.665, 0.004), (0.092, 0.075, 0.070))
    d = smin(d, ellipsoid(p, (0, 0.765, -0.004), (0.074, 0.12, 0.054)), 0.035)
    d = smin(d, ellipsoid(p, (0, 0.905, 0.004), (0.098, 0.125, 0.068)), 0.035)
    q = absx(p)
    d = smin(d, cone(q, (0.0, 1.012, 0.008), (0.105, 0.998, 0.006), 0.036, 0.033)[0], 0.03)
    # sleutelbeenderen
    d = smin(d, cone(q, (0.012, 1.012, -0.036), (0.10, 1.018, -0.016), 0.006, 0.005)[0], 0.012)
    # ribben: ondiepe golven op de borstkas, dieper aan de zijkant
    band = smooth(0.79, 0.83, p[1]) * (1 - smooth(0.95, 0.98, p[1]))
    d = d + 0.0022 * band * np.sin((p[1] + 0.25 * np.abs(p[2])) * 2 * math.pi / 0.026)
    # wervels
    for k in range(17):
        y = 0.68 + k * 0.0205
        back = 0.052 + 0.016 * math.exp(-((y - 0.92) / 0.08) ** 2) + 0.010 * math.exp(-((y - 0.66) / 0.05) ** 2)
        d = smin(d, sphere(p, (0, y, back), 0.0085), 0.010)
    return d


def neck(p):
    d, _ = cone(p, (0, 1.0, 0.012), (0, 1.125, 0.004), 0.034, 0.031)
    # pezen die door de huid drukken
    q = absx(p)
    d = smin(d, cone(q, (0.010, 1.015, -0.026), (0.036, 1.12, 0.0), 0.0055, 0.0055)[0], 0.010)
    return d


def leg(q):
    """q met |x|."""
    d, _ = cone(q, (0.064, 0.62, 0.0), (0.064, 0.35, 0.0), 0.050, 0.031)
    d2, _ = cone(q, (0.064, 0.35, 0.0), (0.064, 0.06, 0.004), 0.031, 0.021)
    d = smin(d, d2, 0.012)
    d = smin(d, ellipsoid(q, (0.064, 0.27, 0.013), (0.026, 0.07, 0.024)), 0.02)
    d = smin(d, ellipsoid(q, (0.064, 0.353, -0.018), (0.022, 0.026, 0.018)), 0.010)
    return d


def arm(q):
    e = SH + A_DIR * UP
    w = e + A_DIR * FO
    d, _ = cone(q, SH, e, 0.032, 0.0225)
    d2, _ = cone(q, e, w, 0.0225, 0.0155)
    d = smin(d, d2, 0.01)
    d = smin(d, sphere(q, e + np.array([0, 0, 0.010]), 0.0175), 0.008)
    # knobbel van de pols
    d = smin(d, sphere(q, w - A_IN * 0.008 + np.array([0, 0, 0.006]), 0.0095), 0.008)
    return d


def hand(q):
    w = SH + A_DIR * (UP + FO)
    # palm: afgeplat blok langs de arm
    c = w + A_DIR * 0.036
    loc = [q[i] - c[i] for i in range(3)]
    u = sum(loc[i] * A_DIR[i] for i in range(3))
    v = sum(loc[i] * FWD[i] for i in range(3))
    n = sum(loc[i] * A_IN[i] for i in range(3))
    k0 = length(u / 0.042, v / 0.031, n / 0.0125)
    k1 = length(u / 0.042 ** 2, v / 0.031 ** 2, n / 0.0125 ** 2)
    d = k0 * (k0 - 1) / np.maximum(k1, 1e-6)
    d = smin(d, cone(q, w - A_DIR * 0.01, w + A_DIR * 0.02, 0.0155, 0.014)[0], 0.012)
    for k, (fz, ln, r, along, sp) in enumerate(FINGERS):
        base = w + A_DIR * along + FWD * fz
        dr = finger_dir(k)
        mid = base + dr * ln * 0.5
        tip = base + dr * ln
        f = cone(q, base - dr * 0.012, mid, r * 1.08, r * 0.92)[0]
        f = smin(f, cone(q, mid, tip, r * 0.92, r * 0.74)[0], 0.003)
        f = smin(f, sphere(q, mid - A_IN * 0.0010, r * 1.06), 0.003)
        # pees over de rug van de hand
        d = smin(d, cone(q, w + A_DIR * 0.01 - A_IN * 0.0095, base - A_IN * 0.0055, 0.0022, 0.0032)[0], 0.006)
        # nagel: lang en afgebroken
        nail = cone(q, tip - A_IN * r * 0.45, tip + dr * (0.011 + 0.003 * math.sin(k * 2.3)) - A_IN * 0.001, 0.0030, 0.0012)[0]
        f = smin(f, nail, 0.0015)
        d = smin(d, f, 0.0045)
    return d


# --- hoofd: maten in cm vanaf de schedelbasis, f = naar voren
MOUTH_Y = 3.05


def headlocal(p):
    return (p[0] - H[0]) * 100.0, (p[1] - H[1]) * 100.0, -(p[2] - H[2]) * 100.0


def _ell(x, y, f, c, r):
    return ellipsoid([x, y, f], c, r)


def _sph(x, y, f, c, r):
    return sphere([x, y, f], c, r)


EYE = (3.05, 8.15, 6.75)
EYE_R = 1.36


def cavity(x, y, f):
    """Mondholte met een smalle spleet naar buiten (tussen de lippen)."""
    slit = _ell(x, y, f, (0, MOUTH_Y, 7.0), (2.1, 0.27, 5.0))
    room = _ell(x, y, f, (0, MOUTH_Y - 0.15, 4.4), (2.7, 1.75, 3.35))
    throat = _ell(x, y, f, (0, MOUTH_Y - 0.6, 2.2), (1.5, 1.4, 2.6))
    return np.minimum(np.minimum(slit, room), throat)


def head_cm(x, y, f):
    ax = np.abs(x)
    d = _ell(x, y, f, (0, 11.4, 0.3), (7.2, 8.2, 8.9))
    d = smin(d, _ell(x, y, f, (0, 5.2, 3.0), (4.9, 6.2, 5.3)), 2.6)
    # jukbeenderen en ingevallen wangen
    d = smin(d, _sph(ax, y, f, (4.1, 6.4, 5.0), 1.7), 1.6)
    d = smax(d, -_ell(ax, y, f, (5.6, 3.7, 6.2), (1.5, 1.9, 2.2)), 1.7)
    # kin
    d = smin(d, _sph(x, y, f, (0, 0.55, 6.6), 1.45), 1.6)
    # oogkassen
    d = smax(d, -_ell(ax, y, f, (3.05, 8.25, 9.7), (2.15, 1.75, 2.3)), 1.3)
    # wenkbrauwboog, licht
    d = smin(d, cone([ax, y, f], (1.2, 10.0, 8.45), (4.6, 9.7, 6.9), 0.5, 0.4)[0], 1.0)
    # neus: klein en smal
    d = smin(d, cone([x, y, f], (0, 8.4, 8.2), (0, 5.95, 9.55), 0.42, 0.62)[0], 0.9)
    d = smin(d, _sph(ax, y, f, (0.68, 5.65, 8.95), 0.46), 0.45)
    d = smax(d, -_ell(ax, y, f, (0.42, 5.15, 9.15), (0.27, 0.42, 0.36)), 0.18)
    # lippen, smal en gebarsten
    bow = 8.75 - 0.20 * ax * ax
    lx = np.maximum(ax - 2.0, 0.0)
    up = length(lx, y - (MOUTH_Y + 0.40 - 0.05 * ax), f - bow) - (0.46 - 0.10 * np.minimum(ax, 2.2))
    lo = length(lx, y - (MOUTH_Y - 0.44 + 0.07 * ax), f - bow + 0.10) - (0.52 - 0.13 * np.minimum(ax, 2.2))
    d = smin(d, up, 0.55)
    d = smin(d, lo, 0.55)
    # oogleden om de oogbol, met een spleet
    ex, ey, ef = EYE
    lid = _sph(ax, y, f, EYE, EYE_R + 0.24)
    d = smin(d, lid, 0.45)
    open_ = _ell(ax, y + 0.10 * (ax - ex), f, (ex, ey - 0.05, ef + 1.6), (1.18, 0.60, 2.0))
    d = smax(d, -np.maximum(open_, -_sph(ax, y, f, EYE, EYE_R - 0.35)), 0.10)
    d = np.maximum(d, -_sph(ax, y, f, EYE, EYE_R + 0.02))
    # oren
    ear = _ell(ax - 0.18 * (y - 7.4) * 0.6, y, f, (7.25, 7.4, -0.4), (0.55, 2.5, 1.5))
    ear = smax(ear, -_ell(ax, y, f, (8.0, 7.6, 0.1), (0.55, 1.7, 0.95)), 0.35)
    d = smin(d, ear, 0.4)
    return d


def head_solid(p):
    x, y, f = headlocal(p)
    return head_cm(x, y, f) * 0.01


def skin_noise(p):
    return 0.0006 * noise(p, 95.0, 3) + 0.0003 * noise(p, 260.0, 4)


def skin(p, with_hands=False):
    q = absx(p)
    d = torso(p)
    d = smin(d, neck(p), 0.022)
    d = smin(d, leg(q), 0.022)
    d = smin(d, arm(q), 0.018)
    hd = smin(d, head_solid(p), 0.014)
    x, y, f = headlocal(p)
    hd = np.maximum(hd, -cavity(x, y, f) * 0.01)
    d = hd
    if with_hands:
        d = smin(d, hand(q), 0.006)
    return d + skin_noise(p)


# ---------------------------------------------------------------- kleren


def folds(p, amount):
    return amount * (noise([p[0], p[1] * 0.45, p[2]], 60.0, 11) + 0.6 * noise([p[0], p[1] * 0.6, p[2]], 120.0, 12))


def shorts(p):
    q = absx(p)
    lt = smooth(0.60, 0.40, p[1])
    body_ = torso(p) - 0.012
    l = cone(q, (0.064, 0.62, 0.0), (0.068, 0.36, 0.0), 0.060, 0.060)[0]
    d = smin(body_, l, 0.018) + folds(p, 0.0028 * (0.4 + lt))
    hem = 0.405 + 0.006 * noise(p, 40.0, 21)
    d = np.maximum(d, hem - p[1])
    d = np.maximum(d, p[1] - 0.742)
    # hol onder de zoom
    inner = cone(q, (0.064, 0.62, 0.0), (0.068, 0.36, 0.0), 0.054, 0.054)[0]
    return np.maximum(d, -np.maximum(inner, p[1] - 0.45))


def vest(p):
    d = torso(p) - 0.0165 - 0.006 * smooth(0.80, 0.74, p[1]) + folds(p, 0.0020)
    # ribboord onderaan
    d = d + 0.0012 * smooth(0.765, 0.755, p[1]) * np.sin(np.arctan2(p[2], p[0]) * 70.0)
    hem = 0.728 + 0.004 * noise(p, 50.0, 22)
    d = np.maximum(d, hem - p[1])
    d = np.maximum(d, p[1] - 1.052)
    # armsgaten en V-hals
    q = absx(p)
    d = smax(d, -(sphere(q, SH + np.array([0.028, -0.006, 0]), 0.060)), 0.004)
    v = q[0] - (p[1] - 0.925) * 0.42
    d = np.where(p[2] < 0.0, np.maximum(d, -v), d)
    d = np.maximum(d, -(cone(p, (0, 1.0, 0.012), (0, 1.12, 0.004), 0.046, 0.046)[0]))
    inner = torso(p) - 0.010
    return np.maximum(d, -np.maximum(inner, p[1] - 0.765))


def shirt(p):
    q = absx(p)
    d = torso(p) - 0.0085 + folds(p, 0.0016)
    hem = 0.708 + 0.010 * noise(p, 34.0, 23)
    d = np.maximum(d, hem - p[1])
    d = np.maximum(d, -np.maximum(torso(p) - 0.004, p[1] - 0.75))
    # mouwen tot de elleboog, te wijd voor zulke dunne armen
    e = SH + A_DIR * UP
    s, t = cone(q, SH - A_DIR * 0.01, e, 0.040, 0.037)
    along = sum((q[i] - SH[i]) * A_DIR[i] for i in range(3))
    s = s + folds(p, 0.0032)
    cut = along - (0.150 + 0.006 * noise(p, 60.0, 24))
    s = np.maximum(s, cut)
    s = np.maximum(s, -np.maximum(cone(q, SH, e, 0.033, 0.032)[0], 0.095 - along))
    # omgeslagen rand
    d = smin(d, s, 0.012)
    d = np.maximum(d, p[1] - 1.045)
    d = np.maximum(d, -cone(p, (0, 0.99, 0.012), (0, 1.12, 0.004), 0.040, 0.040)[0])
    # kraag: ring om de hals met twee punten
    r = length(p[0], p[2] - 0.010)
    slope = 0.045 + 0.55 * (1.052 - p[1])
    c = np.abs(r - slope) - 0.0032
    low = 1.022 - 0.030 * smooth(0.045, 0.012, np.abs(q[0] - 0.028)) * (p[2] < 0)
    c = np.maximum(c, np.maximum(p[1] - 1.054, low - p[1]))
    gap = np.where(p[2] < 0, 0.006 + (1.05 - p[1]) * 0.35 - q[0], -1.0)
    c = np.maximum(c, gap)
    return np.minimum(d, c)


def socks(p):
    q = absx(p)
    # links netjes op, rechts afgezakt
    top = np.where(p[0] < 0, 0.262, 0.165)
    slack = np.where(p[0] < 0, 0.0, 1.0)
    d = leg(q) - 0.0042 - slack * (0.0025 + 0.0045 * np.maximum(0, np.sin(p[1] * 330.0 + noise(p, 50.0, 31)))) * smooth(0.06, 0.12, p[1])
    cuff = smooth(top - 0.028, top - 0.022, p[1]) * 0.0035
    d = d - cuff
    d = np.maximum(d, p[1] - top)
    d = np.maximum(d, 0.045 - p[1])
    return d


def shoes(p):
    q = absx(p)
    c = 0.064
    up = cone([q[0], (p[1] - 0.0) * 1.15, p[2]], (c, 0.040, 0.030), (c, 0.030, -0.095), 0.033, 0.034)[0]
    up = smin(up, cone(q, (c, 0.05, 0.012), (c, 0.085, 0.006), 0.034, 0.030)[0], 0.02)
    up = np.maximum(up, p[1] - 0.082)
    up = np.maximum(up, -np.maximum(leg(q) - 0.001, 0.06 - p[1]))
    up = np.maximum(up, 0.010 - p[1])
    # zool en hak
    sole = cone([q[0], (p[1]) * 2.2, p[2]], (c, 0.02, 0.030), (c, 0.02, -0.097), 0.035, 0.0365)[0]
    sole = np.maximum(sole, np.maximum(p[1] - 0.014, -p[1]))
    return smin(up, sole, 0.002)


# ---------------------------------------------------------------- net maken


def polygonize(fn, lo, hi, vox):
    lo = np.array(lo, float)
    n = np.ceil((np.array(hi, float) - lo) / vox).astype(int) + 1
    # in blokken: eerst het midden van elk blok, dan alleen de blokken waar het oppervlak kan liggen
    B = 12
    nb = np.ceil(n / B).astype(int)
    mids = np.meshgrid(*[lo[i] + (np.arange(nb[i]) * B + (B - 1) / 2) * vox for i in range(3)], indexing="ij")
    mid = fn(mids)
    out = np.repeat(np.repeat(np.repeat(np.sign(mid), B, 0), B, 1), B, 2).astype(np.float32) * 9 * vox
    near = np.argwhere(np.abs(mid) < B * vox * 0.87 * 1.6 + 0.004)
    o = np.arange(B)
    for part in np.array_split(near, max(1, len(near) // 300)):
        ix = [part[:, i, None] * B + o for i in range(3)]
        g = np.broadcast_arrays(ix[0][:, :, None, None], ix[1][:, None, :, None], ix[2][:, None, None, :])
        out[g[0], g[1], g[2]] = fn([lo[i] + g[i] * vox for i in range(3)])
    print(f"  net: {len(near)} van {mid.size} blokken", flush=True)
    grid = vdb.FloatGrid()
    grid.background = 1.0
    grid.copyFromArray(np.clip(out, -4 * vox, 4 * vox) / vox)
    pts, tris, quads = grid.convertToPolygons(isovalue=0.0, adaptivity=0.0)
    pts = pts.astype(float) * vox + lo
    # openvdb draait de vlakken andersom dan glTF
    faces = [tris] if len(tris) else []
    if len(quads):
        faces += [quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]
    f = np.concatenate(faces).astype(np.int64)
    return pts, f


def gradient(fn, p, h=0.0006):
    g = []
    for i in range(3):
        a = [p[:, 0].copy(), p[:, 1].copy(), p[:, 2].copy()]
        b = [p[:, 0].copy(), p[:, 1].copy(), p[:, 2].copy()]
        a[i] += h
        b[i] -= h
        g.append(fn(a) - fn(b))
    g = np.stack(g, 1)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def orient(pts, faces, normals):
    """Vlakken zo draaien dat ze (linksom) naar buiten kijken."""
    a, b, c = pts[faces[:, 0]], pts[faces[:, 1]], pts[faces[:, 2]]
    fn = np.cross(b - a, c - a)
    s = np.einsum("ij,ij->i", fn, normals[faces[:, 0]] + normals[faces[:, 1]] + normals[faces[:, 2]])
    f = faces.copy()
    f[s < 0] = f[s < 0][:, [0, 2, 1]]
    return f


# ---------------------------------------------------------------- gewichten


def skin_weights(p, hands=False):
    n = len(p)
    W = np.zeros((n, len(BONES)), np.float32)
    y = p[:, 1]
    q = np.abs(p[:, 0])

    # romp, nek en hoofd langs y
    core = np.zeros_like(W)
    b1 = smooth(0.665, 0.73, y)                     # heup naar buik
    b2 = np.clip((y - 0.735) / (0.850 - 0.735), 0, 1)   # buik naar borst: rekt
    b3 = smooth(1.018, 1.036, y)                    # borst naar nek
    x_, yh, f_ = headlocal([p[:, 0], p[:, 1], p[:, 2]])
    # de grens tussen nek en hoofd loopt schuin: laag achter, onder de kin langs
    hy = yh + 0.16 * f_
    b4 = np.clip((hy - (-4.2)) / 5.0, 0, 1)
    b4 = np.where(yh > 1.8, 1.0, b4)
    b4 = np.where((f_ > 4.4) & (yh > -2.2), 1.0, b4)
    # belly en chest delen het rekbare stuk
    core[:, IDX["hips"]] = (1 - b1)
    core[:, IDX["belly"]] = b1 * (1 - b2)
    core[:, IDX["chest"]] = b1 * b2 * (1 - b3)
    core[:, IDX["neck"]] = b1 * b2 * b3 * (1 - b4)
    core[:, IDX["head"]] = b1 * b2 * b3 * b4
    # kaak
    line = MOUTH_Y + np.maximum(7.5 - f_, 0.0) * 0.17
    ax = np.abs(x_)
    band = 0.03 + 0.85 * np.maximum(0.0, ax - 1.75) + 0.10 * np.maximum(0.0, 5.0 - f_)
    j = smooth(-1, 1, (line - yh) / band)
    j = j * smooth(-0.6, 2.4, f_) * smooth(-2.6, -0.4, yh + 0.12 * f_)
    move = core[:, IDX["head"]] * j
    core[:, IDX["jaw"]] += move
    core[:, IDX["head"]] -= move

    for side in (0, 1):
        s = "lr"[side]
        on = (p[:, 0] < 0) if side == 0 else (p[:, 0] >= 0)
        # been
        leg_w = on * smooth(0.665, 0.585, y) * smooth(0.0, 0.028, q)
        leg_w = np.where((y < 0.56) & on, 1.0, leg_w)
        L = np.zeros_like(W)
        u = np.clip((0.585 - y) / (0.585 - 0.385), 0, 1)
        k = smooth(0.372, 0.328, y)
        v = np.clip((0.318 - y) / (0.318 - 0.115), 0, 1)
        a = smooth(0.085, 0.058, y)
        L[:, IDX[f"thigh_{s}"]] = (1 - k) * (1 - u)
        L[:, IDX[f"thigh_e_{s}"]] = (1 - k) * u
        L[:, IDX[f"shin_{s}"]] = k * (1 - v)
        L[:, IDX[f"shin_e_{s}"]] = k * v * (1 - a)
        L[:, IDX[f"foot_{s}"]] = k * v * a
        # arm
        S = mirror(SH, side)
        d = mirror(A_DIR, side)
        al = (p - S) @ d
        # alleen wat buiten de schuine lijn langs de oksel ligt hoort bij de arm; zonder die grens
        # ging de buitenkant van de benen met de handen mee
        arm_w = on * smooth(-0.012, 0.026, al + 0.35 * (q - SH[0])) * smooth(-0.004, 0.010, q - (0.088 + 0.32 * al))
        M = np.zeros_like(W)
        u = np.clip((al - 0.030) / (UP - 0.028 - 0.030), 0, 1)
        k = smooth(UP - 0.018, UP + 0.018, al)
        v = np.clip((al - UP - 0.026) / (FO - 0.018 - 0.026), 0, 1)
        h = smooth(UP + FO - 0.010, UP + FO + 0.010, al)
        M[:, IDX[f"arm_{s}"]] = (1 - k) * (1 - u)
        M[:, IDX[f"arm_e_{s}"]] = (1 - k) * u
        M[:, IDX[f"fore_{s}"]] = k * (1 - v) * (1 - h)
        M[:, IDX[f"fore_e_{s}"]] = k * v * (1 - h)
        M[:, IDX[f"hand_{s}"]] = h
        if hands:
            w0 = SH + A_DIR * (UP + FO)
            pm = p.copy()
            pm[:, 0] = np.abs(pm[:, 0])
            best = np.full(n, 1e9)
            fw = [None] * 5
            own = np.zeros(n, int)
            for kf, (fz, ln, r, along, sp) in enumerate(FINGERS):
                base = w0 + A_DIR * along + FWD * fz
                dr = finger_dir(kf)
                t = (pm - base) @ dr
                tt = np.clip(t, -0.008, ln + 0.02)
                dist = np.linalg.norm(pm - base - np.outer(tt, dr), axis=1)
                fw[kf] = t / ln
                better = dist < best
                best = np.where(better, dist, best)
                own = np.where(better, kf, own)
            base_w = M[:, IDX[f"hand_{s}"]].copy()
            for kf in range(5):
                m_ = (own == kf) * base_w
                t = fw[kf]
                root = smooth(-0.62 if kf else -0.30, 0.10, t)
                a_ = np.clip((t - 0.06) / 0.40, 0, 1)
                b_ = np.clip((t - 0.54) / 0.40, 0, 1)
                M[:, IDX[f"hand_{s}"]] -= m_ * root
                M[:, IDX[f"f{kf}a_{s}"]] += m_ * root * (1 - a_)
                M[:, IDX[f"f{kf}b_{s}"]] += m_ * root * a_ * (1 - b_)
                M[:, IDX[f"f{kf}c_{s}"]] += m_ * root * a_ * b_
        leg_w = leg_w * (1 - arm_w)
        core = core * (1 - leg_w - arm_w)[:, None] + L * leg_w[:, None] + M * arm_w[:, None]
    return core


def only(name_fn, p):
    W = np.zeros((len(p), len(BONES)), np.float32)
    for name, v in name_fn(p):
        W[:, IDX[name]] += v
    return W


def w_shorts(p):
    y = p[:, 1]
    q = np.abs(p[:, 0])
    out = []
    t = smooth(0.625, 0.535, y) * smooth(0.0, 0.03, q)
    t = np.where(y < 0.53, 1.0, t)
    out.append(("hips", 1 - t))
    out.append(("thigh_l", t * (p[:, 0] < 0)))
    out.append(("thigh_r", t * (p[:, 0] >= 0)))
    return out


def w_chest(p):
    return [("chest", np.ones(len(p)))]


def w_shirt(p):
    out = []
    tot = np.zeros(len(p))
    for side in (0, 1):
        s = "lr"[side]
        S = mirror(SH, side)
        d = mirror(A_DIR, side)
        on = (p[:, 0] < 0) if side == 0 else (p[:, 0] >= 0)
        al = (p - S) @ d
        q = np.abs(p[:, 0])
        w = on * smooth(-0.010, 0.030, al + 0.35 * (q - SH[0])) * smooth(-0.006, 0.006, q - (0.090 + 0.21 * al))
        out.append((f"arm_{s}", w))
        tot += w
    out.append(("chest", 1 - tot))
    return out


def w_socks(p):
    a = smooth(0.085, 0.058, p[:, 1])
    out = []
    for side in (0, 1):
        on = ((p[:, 0] < 0) if side == 0 else (p[:, 0] >= 0)).astype(float)
        out += [(f"shin_e_{'lr'[side]}", on * (1 - a)), (f"foot_{'lr'[side]}", on * a)]
    return out


def w_shoes(p):
    return [("foot_l", (p[:, 0] < 0).astype(float)), ("foot_r", (p[:, 0] >= 0).astype(float))]


# ---------------------------------------------------------------- kleuren (sRGB 0..1, later naar lineair)


def mixc(a, b, t):
    t = np.clip(t, 0, 1)[:, None]
    return a * (1 - t) + np.asarray(b, float) * t


def c_skin(p):
    n = len(p)
    v = [p[:, 0], p[:, 1], p[:, 2]]
    c = np.tile(np.array([0.555, 0.545, 0.505]), (n, 1))
    c = mixc(c, (0.445, 0.475, 0.45), 0.5 + 0.5 * noise(v, 22.0, 41))
    c = mixc(c, (0.37, 0.31, 0.34), 0.8 * smooth(0.15, 0.9, noise(v, 48.0, 42)))
    # aders
    vein = np.exp(-(noise(v, 70.0, 43) / 0.055) ** 2) * smooth(0.0, 0.6, noise(v, 18.0, 44))
    c = mixc(c, (0.22, 0.25, 0.32), 0.8 * vein)
    x, y, f = headlocal(v)
    ax = np.abs(x)
    face = smooth(3.0, 6.0, f) * (y > -1)
    # donkere, vochtige oogkassen
    e = np.sqrt(((ax - EYE[0]) / 2.1) ** 2 + ((y - EYE[1] + 0.25) / 1.7) ** 2)
    c = mixc(c, (0.20, 0.13, 0.14), 0.88 * face * smooth(1.25, 0.45, e))
    drip = smooth(0.42, 0.12, np.abs(ax - EYE[0] - 0.12 * np.sin(y * 1.7))) * smooth(3.0, 6.6, y) * (y < 7.6)
    c = mixc(c, (0.16, 0.12, 0.13), 0.55 * face * drip)
    # neus, lippen
    c = mixc(c, (0.50, 0.40, 0.40), 0.5 * face * smooth(1.6, 0.5, np.sqrt(x * x + (y - 5.6) ** 2)))
    lip = face * smooth(1.15, 0.65, np.abs(y - MOUTH_Y) + 0.12 * ax) * smooth(2.6, 2.0, ax) * smooth(7.0, 8.0, f)
    c = mixc(c, (0.34, 0.24, 0.27), 0.9 * lip)
    # binnenkant van de mond: donkerrood naar zwart
    inside = smooth(0.12, 0.04, np.abs(cavity(x, y, f))) * (f < 8.35) * (ax < 2.75) * (np.abs(y - MOUTH_Y) < 2.4) * (y < 5.6)
    c = mixc(c, (0.20, 0.030, 0.030), inside)
    c = mixc(c, (0.03, 0.0, 0.005), inside * smooth(5.8, 3.4, f))
    # knieen: geschaafd
    q = np.abs(p[:, 0])
    knee = np.exp(-(((p[:, 1] - 0.352) / 0.026) ** 2 + ((q - 0.064) / 0.022) ** 2)) * (p[:, 2] < 0)
    c = mixc(c, (0.33, 0.15, 0.14), knee * (0.75 + 0.4 * noise(v, 160.0, 45)))
    # handen en onderarmen: steeds vuiler, zwarte vingertoppen
    pm = p.copy()
    pm[:, 0] = q
    al = (pm - SH) @ A_DIR
    arm_ = (q > 0.14) & (p[:, 1] > 0.4)
    c = mixc(c, (0.36, 0.33, 0.31), arm_ * 0.55 * smooth(0.24, 0.42, al))
    c = mixc(c, (0.05, 0.045, 0.045), arm_ * smooth(0.425, 0.485, al + 0.01 * noise(v, 200.0, 46)))
    c = mixc(c, (0.42, 0.33, 0.36), 0.35 * smooth(0.055, 0.03, np.abs(p[:, 1] - 0.79)) * (q < 0.12))
    return c


def cloth(base, dirt, seed, weave):
    def fn(p):
        v = [p[:, 0], p[:, 1], p[:, 2]]
        c = np.tile(np.asarray(base, float), (len(p), 1))
        c = mixc(c, dirt, 0.65 * smooth(0.0, 0.9, noise(v, 26.0, seed)))
        c = mixc(c, np.asarray(dirt) * 0.5, 0.5 * smooth(0.3, 1.0, noise(v, 70.0, seed + 1)))
        return c * (1.0 + weave * noise(v, 420.0, seed + 2))[:, None]
    return fn


c_shorts = cloth((0.150, 0.150, 0.165), (0.10, 0.09, 0.08), 51, 0.12)
c_vest = cloth((0.120, 0.165, 0.150), (0.07, 0.07, 0.06), 54, 0.22)
c_shirt = cloth((0.50, 0.48, 0.42), (0.30, 0.26, 0.19), 57, 0.05)
c_socks = cloth((0.42, 0.41, 0.38), (0.22, 0.19, 0.16), 60, 0.10)
c_shoes = cloth((0.085, 0.065, 0.055), (0.05, 0.04, 0.035), 63, 0.10)

# ---------------------------------------------------------------- losse delen


class Part:
    def __init__(self, pos, nor, col, wei, tri):
        self.pos, self.nor, self.col, self.wei, self.tri = pos, nor, col, wei, tri


def long_pose(pos, W):
    return pos + W @ (LONG - REST)


def decimate_all(jobs):
    """jobs: [(punten, driehoeken, aantal)]. Geeft per net de overgebleven driehoeken."""
    with tempfile.TemporaryDirectory() as d:
        args = []
        for i, (pts, faces, target) in enumerate(jobs):
            f = [f"{d}/{i}.p", f"{d}/{i}.t", str(target), f"{d}/{i}.u"]
            pts.astype(np.float32).tofile(f[0])
            faces.astype(np.uint32).tofile(f[1])
            args += f
        subprocess.run(["node", str(ROOT / "tools" / "uitdunnen.mjs"), *args], check=True)
        return [np.fromfile(f"{d}/{i}.u", np.uint32).reshape(-1, 3).astype(np.int64) for i in range(len(jobs))]


def shape_source(fn):
    """Broncode van een vorm met alles wat hij gebruikt: de sleutel voor de bewaarde netten."""
    src = Path(__file__).read_text(encoding="utf-8")
    top = {}
    for n in ast.parse(src).body:
        for nm in ([n.name] if isinstance(n, ast.FunctionDef) else [t.id for t in getattr(n, "targets", []) if isinstance(t, ast.Name)]):
            top[nm] = ast.get_source_segment(src, n)
    code = fn.__code__
    todo = list(code.co_names) if fn.__name__ == "<lambda>" else [fn.__name__]
    seen = {}
    while todo:
        nm = todo.pop()
        if nm in top and nm not in seen:
            seen[nm] = top[nm]
            todo += [w.id for w in ast.walk(ast.parse(top[nm])) if isinstance(w, ast.Name)]
    return repr(sorted(seen.items())) + repr(code.co_consts if fn.__name__ == "<lambda>" else "")


def dense(name, fn, lo, hi, vox, wfn, cfn, target, keep=None):
    """Het volle net. Duurt het langst, dus bewaard zolang de vorm gelijk blijft."""
    key = hashlib.sha1((shape_source(fn) + repr((lo, hi, vox))).encode()).hexdigest()[:16]
    cache = Path(tempfile.gettempdir()) / f"nablijver_{name}_{key}.npz"
    if cache.exists():
        z = np.load(cache)
        return z["pts"], z["faces"], z["nor"]
    pts, faces = polygonize(fn, lo, hi, vox)
    if keep is not None:
        ok = keep(pts)
        faces = faces[ok[faces].all(1)]
        used = np.unique(faces)
        remap = -np.ones(len(pts), int)
        remap[used] = np.arange(len(used))
        pts, faces = pts[used], remap[faces]
    nor = gradient(fn, pts)
    # het hele net in een keer omdraaien: per vlak gaat het mis op scherpe randen
    flipped = orient(pts, faces, nor)
    if (flipped != faces).any(1).mean() > 0.5:
        faces = faces[:, [0, 2, 1]]
    np.savez(cache, pts=pts, faces=faces, nor=nor)
    return pts, faces, nor


def finish(name, pts, nor, tri, wfn, cfn):
    used = np.unique(tri)
    remap = -np.ones(len(pts), int)
    remap[used] = np.arange(len(used))
    pos = pts[used]
    W = wfn(pos)
    W = W / np.maximum(W.sum(1, keepdims=True), 1e-6)
    tri = remap[tri]
    e = np.linalg.norm(pos[tri] - pos[tri[:, [1, 2, 0]]], axis=2).max()
    print(f"{name}: {len(tri)} driehoeken, langste rand {e * 1000:.0f} mm", flush=True)
    return Part(pos, nor[used], cfn(pos), W, tri)


def ball(center, radii, bone_name, color, seg=20, rings=14):
    v, t = [], []
    for i in range(rings + 1):
        a = math.pi * i / rings
        for j in range(seg):
            b = 2 * math.pi * j / seg
            v.append((math.sin(a) * math.cos(b), math.cos(a), math.sin(a) * math.sin(b)))
    for i in range(rings):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            c, d = a + seg, b + seg
            t += [(a, b, c), (b, d, c)]
    v = np.array(v)
    pos = v * np.array(radii) + np.array(center)
    nor = v / np.array(radii)
    nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
    W = np.zeros((len(v), len(BONES)), np.float32)
    W[:, IDX[bone_name]] = 1
    col = color(pos) if callable(color) else np.tile(np.array(color, float), (len(v), 1))
    return Part(pos, nor, col, W, orient(pos, np.array(t), nor))


def hcm(x, y, f):
    return H + np.array([x, y, -f]) * 0.01


def eyes():
    out = []
    for sx in (-1, 1):
        c = hcm(sx * EYE[0], EYE[1], EYE[2])

        def col(p, c=c, sx=sx):
            d = (p - c) / (EYE_R * 0.01)
            look = np.array([0.0, -0.02, -1.0])
            r = np.arccos(np.clip(d @ (look / np.linalg.norm(look)), -1, 1))
            k = np.tile(np.array([0.055, 0.045, 0.045]), (len(p), 1))
            # troebele iris in een zwart oog
            k = mixc(k, (0.30, 0.32, 0.31), 0.9 * smooth(0.50, 0.40, r) * smooth(0.10, 0.22, r))
            return k
        out.append(ball(c, [EYE_R * 0.01] * 3, "head", col, 32, 24))
    return out


def teeth():
    out = []
    r = np.random.default_rng(5)
    # drie rijen melktanden: de voorste zie je bij een gewone mond, de rest pas als hij opengaat
    for row, (depth, count, wide) in enumerate([(0.0, 12, 1.95), (1.25, 12, 1.9), (2.5, 10, 1.7)]):
        for k in range(count):
            u = (k + 0.5) / count * 2 - 1
            x = wide * math.sin(u * 1.35) / math.sin(1.35)
            f = 7.15 - depth - 1.75 * (1 - math.cos(u * 1.35))
            for jaw in (0, 1):
                if r.random() < (0.10 if row == 0 else 0.16):
                    continue
                w = (0.155 if row == 0 else 0.13) * r.uniform(0.85, 1.15)
                h = (0.42 if row == 0 else 0.46) * r.uniform(0.75, 1.25)
                y = MOUTH_Y + (0.22 if jaw == 0 else -0.30) + (0.25 * depth / 2.5) * (1 if jaw == 0 else -1)
                shade = r.uniform(0.75, 1.0)
                c = np.array([0.66, 0.60, 0.47]) * shade
                b = ball(hcm(x + r.uniform(-.03, .03), y, f), (w * 0.01, h * 0.01, 0.0011), "head" if jaw == 0 else "jaw", c, 8, 6)
                out.append(b)
    out.append(ball(hcm(0, MOUTH_Y - 1.05, 4.6), (0.0125, 0.0045, 0.022), "jaw", (0.22, 0.05, 0.06), 14, 8))
    return out


# ---------------------------------------------------------------- haar


def scalp(p):
    x, y, f = headlocal(p)
    d = _ell(x, y, f, (0, 11.4, 0.3), (7.2, 8.2, 8.9)) - 0.75
    d = d + 0.10 * noise([x, y * 0.3, f], 5.0, 71)
    # haargrens: hoog op het voorhoofd, laag in de nek
    line = 12.3 - smooth(6.5, 0.5, f) * 7.8
    d = smax(d, line - y, 0.5)
    return d * 0.01


def hair_strands():
    pos, nor, col, wei, tri = [], [], [], [], []
    r = np.random.default_rng(11)
    C = np.array([0, 11.4, 0.3])
    R = np.array([7.2, 8.2, 8.9])
    strands = []
    # hoek rond het hoofd: 0 = recht naar voren
    for k in range(120):
        strands.append((r.uniform(-1.45, 1.45), "front"))
    for k in range(120):
        strands.append((r.uniform(1.3, 2 * math.pi - 1.3), "back"))
    for ang, kind in strands:
        lift = r.uniform(0.70, 1.05)
        start = r.uniform(0.10, 0.55)
        # pad: vanaf de kruin over de schedel naar beneden, daarna recht omlaag
        path = []
        a = start
        dirx, dirf = math.sin(ang), math.cos(ang)
        end_y = r.uniform(-2.8, 3.4) if kind == "front" else r.uniform(-3.5, 0.5)
        if kind == "front" and r.random() < 0.22:
            end_y = r.uniform(5.0, 8.5)
        pt = None
        while a < math.pi * 0.53:
            s = np.array([math.sin(a) * dirx, math.cos(a), math.sin(a) * dirf])
            pt = C + s * (R + lift)
            path.append(pt.copy())
            a += 0.21
        wob = r.uniform(0, 6.28)
        drift = r.normal(0, 0.05)
        while pt[1] > end_y:
            pt = pt + np.array([drift + 0.08 * math.sin(pt[1] * 1.1 + wob), -1.7, 0.05 * math.sin(pt[1] * 0.9 + wob * 2)])
            if kind == "front":
                # tegen het gezicht aan plakken, maar niet erin
                inward = 0.17 if pt[2] > 9.3 else -0.03
                pt[2] -= inward
            path.append(pt.copy())
        path = np.array(path)
        m = len(path)
        width = r.uniform(0.18, 0.46)
        tint = r.uniform(0.6, 1.25)
        side_dir = np.array([dirf, 0, -dirx])
        out_dir = np.array([dirx, 0.25, dirf])
        base = len(pos)
        hb = "hair_b" if kind == "back" else ("hair_l" if dirx * 1.0 + r.normal(0, 0.06) < 0 else "hair_r")
        for i, q in enumerate(path):
            u = i / (m - 1)
            w = width * (0.55 + 0.6 * math.sin(math.pi * min(1.0, u * 0.9 + 0.1))) * (1 - u ** 3) + 0.02
            for off, up_ in ((-1, 0.0), (0, 0.42), (1, 0.0), (0, -0.25)):
                v = q + side_dir * w * off + out_dir * w * up_
                pos.append(hcm(*v))
                nn = side_dir * off * 0.8 + out_dir * (1.0 if up_ >= 0 else -1.0)
                nn = np.array([nn[0], nn[1], -nn[2]])
                nor.append(nn / np.linalg.norm(nn))
                col.append(np.array([0.050, 0.042, 0.038]) * tint)
                ww = np.zeros(len(BONES), np.float32)
                h = float(smooth(0.18, 0.85, np.array(u))) * 0.96
                ww[IDX[hb]] = h
                ww[IDX["head"]] = 1 - h
                wei.append(ww)
            if i:
                o = base + i * 4
                for j in range(4):
                    a_, b_ = o - 4 + j, o - 4 + (j + 1) % 4
                    c_, d_ = o + j, o + (j + 1) % 4
                    tri += [(a_, c_, b_), (b_, c_, d_)]
    pos, nor = np.array(pos), np.array(nor)
    return Part(pos, nor, np.array(col), np.array(wei), orient(pos, np.array(tri), nor))


def merge(parts):
    pos, nor, col, wei, tri, n = [], [], [], [], [], 0
    for p in parts:
        pos.append(p.pos)
        nor.append(p.nor)
        col.append(p.col)
        wei.append(p.wei)
        tri.append(p.tri + n)
        n += len(p.pos)
    return Part(np.concatenate(pos), np.concatenate(nor), np.concatenate(col), np.concatenate(wei), np.concatenate(tri))


# ---------------------------------------------------------------- glb


def to_linear(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def write_glb(groups):
    blob = bytearray()
    views, accs = [], []

    def acc(arr, ctype, kind, target=None, norm=False, mm=False):
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": arr.nbytes, **({"target": target} if target else {})})
        blob.extend(arr.tobytes())
        a = {"bufferView": len(views) - 1, "componentType": ctype, "count": len(arr), "type": kind}
        if norm:
            a["normalized"] = True
        if mm:
            a["min"] = arr.min(0).tolist()
            a["max"] = arr.max(0).tolist()
        accs.append(a)
        return len(accs) - 1

    prims, mats = [], []
    for name, part, rough in groups:
        W = part.wei / part.wei.sum(1, keepdims=True)
        order = np.argsort(-W, axis=1)[:, :4]
        w4 = np.take_along_axis(W, order, 1)
        w4 = w4 / w4.sum(1, keepdims=True)
        q = np.round(w4 * 255).astype(int)
        q[:, 0] += 255 - q.sum(1)
        j4 = np.where(q > 0, order, 0).astype(np.uint8)
        col = np.concatenate([np.round(to_linear(part.col) * 65535), np.full((len(part.col), 1), 65535.0)], 1).astype(np.uint16)
        nor = part.nor / np.maximum(np.linalg.norm(part.nor, axis=1, keepdims=True), 1e-9)
        big = len(part.pos) > 65535
        prims.append({
            "attributes": {
                "POSITION": acc(part.pos.astype(np.float32), 5126, "VEC3", 34962, mm=True),
                "NORMAL": acc(nor.astype(np.float32), 5126, "VEC3", 34962),
                "COLOR_0": acc(col, 5123, "VEC4", 34962, norm=True),
                "JOINTS_0": acc(j4, 5121, "VEC4", 34962),
                "WEIGHTS_0": acc(q.astype(np.uint8), 5121, "VEC4", 34962, norm=True),
            },
            "indices": acc(part.tri.reshape(-1).astype(np.uint32 if big else np.uint16), 5125 if big else 5123, "SCALAR", 34963),
            "material": len(mats),
        })
        mats.append({"name": name, "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0, "roughnessFactor": rough}})

    ibm = np.zeros((len(BONES), 4, 4), np.float32)
    for i in range(len(BONES)):
        ibm[i] = np.eye(4)
        ibm[i][3, :3] = -REST[i]        # kolom-voor-kolom opgeslagen
    nodes = []
    for i, (name, parent, rest, _) in enumerate(BONES):
        off = rest - (REST[IDX[parent]] if parent else 0)
        node = {"name": name, "translation": [float(v) for v in off]}
        kids = [j for j, b in enumerate(BONES) if b[1] == name]
        if kids:
            node["children"] = kids
        nodes.append(node)
    nb = len(BONES)
    nodes.append({"name": "lijf", "mesh": 0, "skin": 0})
    nodes.append({"name": "nablijver", "children": [0, nb]})
    doc = {
        "asset": {"version": "2.0", "generator": "tools/maak_nablijver.py"},
        "scene": 0, "scenes": [{"nodes": [nb + 1]}], "nodes": nodes,
        "meshes": [{"name": "lijf", "primitives": prims}], "materials": mats,
        "skins": [{"joints": list(range(nb)), "skeleton": 0, "inverseBindMatrices": acc(ibm.reshape(-1, 16), 5126, "MAT4")}],
        "accessors": accs, "bufferViews": views, "buffers": [{"byteLength": 0}],
    }
    while len(blob) % 4:
        blob.append(0)
    doc["buffers"][0]["byteLength"] = len(blob)
    js = json.dumps(doc, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    data = struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack("<II", len(js), 0x4E4F534A) + js
    data += struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)
    for path in (OUT, OUT_WEB):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    print(f"{OUT}: {len(data) // 1024} kB, {sum(len(p.tri) for _, p, _ in groups)} driehoeken")


def main():
    wy = SH[1] + A_DIR[1] * (UP + FO)
    wx = SH[0] + A_DIR[0] * (UP + FO)

    def along(v):
        return (np.stack([np.abs(v[:, 0]), v[:, 1], v[:, 2]], 1) - SH) @ A_DIR

    jobs = {}
    jobs["lijf"] = (lambda p: np.maximum(np.maximum(skin(p), 0.045 - p[1]), p[1] - 1.040),
                    (-0.32, 0.03, -0.12), (0.32, 1.06, 0.12), 0.0032, skin_weights, c_skin, 9000,
                    lambda v: ~((np.abs(v[:, 0]) > 0.14) & (along(v) > UP + FO - 0.008)))
    jobs["hoofd"] = (lambda p: np.maximum(skin(p), 1.030 - p[1]),
                     (-0.095, 1.015, -0.115), (0.095, 1.31, 0.10), 0.00150, skin_weights, c_skin, 15000,
                     lambda v: v[:, 1] > 1.0315)
    for sx, nm in ((-1, "hand_l"), (1, "hand_r")):
        lo = [wx - 0.045, wy - 0.17, -0.075]
        hi = [wx + 0.115, wy + 0.035, 0.050]
        if sx < 0:
            lo[0], hi[0] = -hi[0], -lo[0]
        jobs[nm] = (lambda p: smin(arm(absx(p)), hand(absx(p)), 0.006) + 0.5 * skin_noise(p), lo, hi, 0.00125,
                    lambda v: skin_weights(v, True), c_skin, 5200, lambda v: along(v) > UP + FO - 0.014)
    jobs["broek"] = (shorts, (-0.16, 0.38, -0.12), (0.16, 0.76, 0.12), 0.0030, lambda p: only(w_shorts, p), c_shorts, 3200)
    jobs["spencer"] = (vest, (-0.16, 0.70, -0.12), (0.16, 1.07, 0.12), 0.0026, lambda p: only(w_chest, p), c_vest, 4200)
    jobs["overhemd"] = (shirt, (-0.27, 0.68, -0.12), (0.27, 1.07, 0.12), 0.0026, lambda p: only(w_shirt, p), c_shirt, 5200)
    jobs["sokken"] = (socks, (-0.12, 0.03, -0.06), (0.12, 0.28, 0.07), 0.0024, lambda p: only(w_socks, p), c_socks, 2600)
    jobs["schoenen"] = (shoes, (-0.12, -0.012, -0.15), (0.12, 0.10, 0.08), 0.0022, lambda p: only(w_shoes, p), c_shoes, 2200)
    jobs["haarkap"] = (scalp, (-0.09, 1.09, -0.11), (0.09, 1.31, 0.11), 0.0026,
                       lambda p: only(lambda q: [("head", np.ones(len(q)))], p),
                       lambda p: np.tile(np.array([0.040, 0.034, 0.031]), (len(p), 1)), 1600)
    with ThreadPoolExecutor(3) as ex:
        full = list(ex.map(lambda kv: dense(kv[0], *kv[1]), jobs.items()))
    todo = []
    for (pts, faces, _), j in zip(full, jobs.values()):
        W = j[4](pts)
        # uitdunnen in de lange stand, zodat de gerekte huid genoeg punten overhoudt
        todo.append((long_pose(pts, W / np.maximum(W.sum(1, keepdims=True), 1e-6)), faces, j[6]))
    P = {nm: finish(nm, f[0], f[2], t, j[4], j[5]) for (nm, j), f, t in zip(jobs.items(), full, decimate_all(todo))}
    write_glb([
        ("huid", merge([P[k] for k in ("lijf", "hoofd", "hand_l", "hand_r")]), 0.42),
        ("stof", merge([P[k] for k in ("broek", "spencer", "overhemd", "sokken")]), 0.95),
        ("haar", merge([P["haarkap"], hair_strands()]), 0.32),
        ("nat", merge(eyes() + teeth() + [P["schoenen"]]), 0.16),
    ])
    OUT_JSON.write_text(json.dumps({
        "notes": "Botten van De Nablijver (tools/maak_nablijver.py). kort: plek ten opzichte van de ouder als kind, lang: helemaal opengevouwen.",
        "bones": [{
            "name": n, "parent": p,
            "kort": [round(float(v), 5) for v in (r - (REST[IDX[p]] if p else 0))],
            "lang": [round(float(v), 5) for v in (l - (LONG[IDX[p]] if p else 0))],
        } for n, p, r, l in BONES],
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


main()
