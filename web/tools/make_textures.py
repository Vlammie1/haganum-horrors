"""Maakt kleine webversies van de CC0-textures en kopieert de geluiden voor de webversie.

assets/textures/<id>/*_2K-JPG_{Color,NormalGL,Roughness}.jpg  ->  public/tex/<id>/{color,normal,rough}.webp (512 px)
assets/sounds/*.ogg en kenney/*.ogg                          ->  public/snd/

Opnieuw draaien is veilig: bestaande bestanden die nieuwer zijn dan de bron worden overgeslagen.
"""
import os
import shutil
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parents[1] / "public"
SIZE = 512
KINDS = {"Color": "color", "NormalGL": "normal", "Roughness": "rough"}


def fresh(src: Path, dst: Path) -> bool:
    return dst.exists() and dst.stat().st_mtime >= src.stat().st_mtime


def textures() -> int:
    n = 0
    for d in sorted((ROOT / "assets" / "textures").iterdir()):
        if not d.is_dir():
            continue
        for f in d.glob("*.jpg"):
            for kind, short in KINDS.items():
                if f"_{kind}." not in f.name:
                    continue
                dst = OUT / "tex" / d.name / f"{short}.webp"
                if fresh(f, dst):
                    continue
                dst.parent.mkdir(parents=True, exist_ok=True)
                img = Image.open(f)
                img = img.convert("L" if short == "rough" else "RGB")
                w, h = img.size
                scale = SIZE / max(w, h)
                img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
                img.save(dst, "WEBP", quality=82 if short != "normal" else 90, method=6)
                n += 1
    return n


def sounds() -> int:
    n = 0
    src_dir = ROOT / "assets" / "sounds"
    for f in list(src_dir.glob("*.ogg")) + list((src_dir / "kenney").glob("*.ogg")):
        dst = OUT / "snd" / f.name
        if fresh(f, dst):
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(f, dst)
        n += 1
    return n


if __name__ == "__main__":
    t = textures()
    s = sounds()
    print(f"textures: {t} nieuw, geluiden: {s} nieuw -> {OUT}")
    sys.exit(0)
