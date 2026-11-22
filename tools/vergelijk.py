"""Maakt vergelijkingsplaten: referentiefoto naast de realistische en de enge stijl.

    python tools/vergelijk.py            alle scènes
    python tools/vergelijk.py gang       één scène

Uitvoer in docs/vergelijking/<scène>.png (intern, bevat de referentiefoto's).
"""
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
GODOT = ROOT / "tools" / "godot" / "Godot_v4.7.2-stable_win64_console.exe"
OUT = ROOT / "docs" / "vergelijking"
W, H = 1280, 720

SCENES = {
    "gang": {"photo": "05_gang-linkervleugel_x01-x06.png", "pos": "1.9,0.05,0.8", "look": "180,6"},
    "lokaal": {"photo": "06_standaardlokaal.png", "pos": "3.8,0.05,0.6", "look": "-112,4"},
    "zolder": {"photo": "07_examenzolder.png", "pos": "19.5,8.05,5.5", "look": "90,8"},
}
VARIANTS = [
    ("Realistisch, dag", ["--style=realistisch", "--time=dag"]),
    ("Realistisch, nacht, zaklamp", ["--style=realistisch", "--time=nacht", "--lightsoff", "--flash"]),
    ("Eng, nacht, zaklamp", ["--style=eng", "--time=nacht", "--lightsoff", "--flash"]),
]


def font(size):
    for name in ["segoeuib.ttf", "arialbd.ttf"]:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def shot(scene: dict, args: list, path: Path) -> Image.Image:
    cmd = [str(GODOT), "--path", str(ROOT), "--resolution", f"{W}x{H}", "--",
           "--building=res://data/stijltest.json", f"--shot={path.as_posix()}", "--frames=90",
           f"--pos={scene['pos']}", f"--look={scene['look']}", *args]
    subprocess.run(cmd, capture_output=True, timeout=180)
    return Image.open(path).convert("RGB")


def fill(img: Image.Image) -> Image.Image:
    """Bijsnijden en schalen tot 16:9, zonder te vervormen."""
    r = W / H
    w, h = img.size
    if w / h > r:
        nw = int(h * r)
        img = img.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
    else:
        nh = int(w / r)
        img = img.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
    return img.resize((W, H), Image.LANCZOS)


def label(img: Image.Image, text: str) -> None:
    d = ImageDraw.Draw(img)
    f = font(26)
    x0, y0, x1, y1 = d.textbbox((0, 0), text, font=f)
    pad = 12
    d.rounded_rectangle([18, 18, 18 + x1 - x0 + pad * 2, 18 + y1 - y0 + pad * 2], radius=18, fill=(20, 20, 20))
    d.text((18 + pad - x0, 18 + pad - y0), text, font=f, fill=(250, 244, 240))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    names = sys.argv[1:] or list(SCENES)
    with tempfile.TemporaryDirectory() as tmp:
        for name in names:
            scene = SCENES[name]
            tiles = []
            photo = fill(Image.open(ROOT / "docs" / "referentie" / scene["photo"]).convert("RGB"))
            label(photo, "Foto")
            tiles.append(photo)
            for title, args in VARIANTS:
                img = shot(scene, args, Path(tmp) / f"{name}_{len(tiles)}.png")
                label(img, title)
                tiles.append(img)
            sheet = Image.new("RGB", (W * 2 + 12, H * 2 + 12), (57, 14, 13))
            for i, t in enumerate(tiles):
                sheet.paste(t, ((i % 2) * (W + 12), (i // 2) * (H + 12)))
            path = OUT / f"{name}.png"
            sheet.save(path)
            print(path)


if __name__ == "__main__":
    main()
