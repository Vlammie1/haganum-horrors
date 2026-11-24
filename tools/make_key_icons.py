"""Tekent de sleutels bovenin de HUD: een lege (alleen de omtrek) en een gouden (gevonden).
Dezelfde vorm als de sleutel in het spel (scripts/world/pickup.gd): een vierkante kop, een
schacht en twee tanden, hier met een gat in de kop zodat hij als sleutel leest.

    python tools/make_key_icons.py

Schrijft assets/ui/sleutel_leeg.png en sleutel_goud.png (Godot) en web/public/ui/ (website).
Vereist Pillow en numpy.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUTS = [ROOT / "assets" / "ui", ROOT / "web" / "public" / "ui"]
W, H = 72, 36
S = 8  # eerst 8x zo groot tekenen, dan verkleinen: gladde randen


def shape() -> Image.Image:
    """Masker van de sleutel (wit = sleutel), op S keer de eindgrootte."""
    m = Image.new("L", (W * S, H * S), 0)
    d = ImageDraw.Draw(m)
    u = lambda *v: [x * S for x in v]  # noqa: E731
    # kop: afgeronde vierkant met een rond gat
    d.rounded_rectangle(u(3, 6, 27, 30), radius=6 * S, fill=255)
    d.ellipse(u(10.5, 13.5, 19.5, 22.5), fill=0)
    # kraag tussen kop en schacht
    d.rounded_rectangle(u(26, 12, 30, 24), radius=1 * S, fill=255)
    # schacht
    d.rounded_rectangle(u(29, 15, 68, 21), radius=2 * S, fill=255)
    # tanden (baard) onder de schacht, naar het eind toe
    d.rectangle(u(52, 20, 56, 28), fill=255)
    d.rectangle(u(59, 20, 64, 25.5), fill=255)
    return m


def down(img: Image.Image) -> Image.Image:
    return img.resize((W, H), Image.LANCZOS)


def with_shadow(icon: Image.Image, mask: Image.Image, alpha: float) -> Image.Image:
    """Zachte schaduw 2 px eronder (zoals de tekst van de HUD), zodat hij ook op een licht
    plafond leesbaar blijft."""
    sh = Image.new("L", mask.size, 0)
    sh.paste(mask, (0, 2 * S))
    sh = sh.filter(ImageFilter.GaussianBlur(S * 0.8))
    a = (np.asarray(sh, float) * alpha).astype("uint8")
    base = Image.fromarray(np.dstack([np.zeros_like(a)] * 3 + [a]), "RGBA")
    base.alpha_composite(icon)
    return base


def empty(mask: Image.Image) -> Image.Image:
    """Leeg vakje: een lichte omtrek in de inktkleur van de HUD om een donkere vulling."""
    inner = mask.filter(ImageFilter.MinFilter(2 * int(1.6 * S / 2) + 1))
    ring = np.asarray(ImageChops.subtract(mask, inner), float) / 255
    fill = np.asarray(inner, float) / 255
    rgba = np.zeros((H * S, W * S, 4))
    ink = np.array([237, 230, 214], float)
    night = np.array([3, 4, 5], float)
    a_ring = ring * 0.7
    a_fill = fill * 0.38
    a = a_ring + a_fill * (1 - a_ring)
    rgba[..., :3] = (ink * a_ring[..., None] + night * (a_fill * (1 - a_ring))[..., None]) / np.maximum(a, 1e-6)[..., None]
    rgba[..., 3] = a * 255
    icon = Image.fromarray(np.clip(rgba, 0, 255).astype("uint8"), "RGBA")
    return down(with_shadow(icon, mask, 0.45))


def gold(mask: Image.Image) -> Image.Image:
    """Gouden sleutel: licht van boven, donkerder naar onder, een donkere rand en een glans."""
    h, w = H * S, W * S
    y = np.linspace(0, 1, h)[:, None] * np.ones((1, w))
    top = np.array([252, 224, 140], float)
    mid = np.array([214, 160, 62], float)
    low = np.array([138, 92, 28], float)
    t = np.clip(y * 1.6, 0, 1)[..., None]
    col = np.where(y[..., None] < 0.62, top * (1 - t) + mid * t, mid * (1 - (y[..., None] - 0.62) / 0.38) + low * ((y[..., None] - 0.62) / 0.38))
    m = np.asarray(mask, float) / 255
    inner = np.asarray(mask.filter(ImageFilter.MinFilter(2 * int(1.1 * S / 2) + 1)), float) / 255
    edge = np.clip(m - inner, 0, 1)[..., None]
    col = col * (1 - edge) + np.array([96, 62, 18], float) * edge
    # glans: een smalle lichte streep over de bovenkant van de schacht en de kop
    gl = Image.new("L", (w, h), 0)
    gd = ImageDraw.Draw(gl)
    gd.rounded_rectangle([31 * S, 15.8 * S, 66 * S, 17.2 * S], radius=S // 2, fill=255)
    gd.arc([5 * S, 8 * S, 25 * S, 28 * S], 200, 300, fill=255, width=int(1.4 * S))
    g = np.asarray(gl.filter(ImageFilter.GaussianBlur(S * 0.5)), float)[..., None] / 255 * inner[..., None]
    col = col * (1 - g * 0.75) + np.array([255, 246, 214], float) * g * 0.75
    rgba = np.zeros((h, w, 4))
    rgba[..., :3] = np.clip(col, 0, 255)
    rgba[..., 3] = m * 255
    return down(with_shadow(Image.fromarray(rgba.astype("uint8"), "RGBA"), mask, 0.55))


def main() -> None:
    mask = shape()
    for out in OUTS:
        out.mkdir(parents=True, exist_ok=True)
        empty(mask).save(out / "sleutel_leeg.png")
        gold(mask).save(out / "sleutel_goud.png")
        print(out / "sleutel_leeg.png", out / "sleutel_goud.png")


if __name__ == "__main__":
    main()
