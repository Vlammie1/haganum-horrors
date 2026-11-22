"""Zet de WAV-geluiden en de muziek in assets/sounds om naar OGG (veel kleiner) voor de
geëxporteerde versies (.exe en website). De WAV-bestanden blijven de bron: tools/make_sounds.py,
make_music.py en make_recorded.py schrijven WAV, en in de editor speelt het spel die af.
Vereist ffmpeg.

    python tools/maak_ogg.py
"""
import subprocess
from pathlib import Path

SOUNDS = Path(__file__).resolve().parent.parent / "assets" / "sounds"


def main() -> None:
    for wav in sorted(SOUNDS.glob("*.wav")):
        ogg = wav.with_suffix(".ogg")
        if ogg.exists() and ogg.stat().st_mtime >= wav.stat().st_mtime:
            continue
        music = wav.name.startswith("muziek_")
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(wav), "-c:a", "libvorbis",
                        "-q:a", "4" if music else "3", str(ogg)], check=True)
        imp = ogg.with_name(ogg.name + ".import")
        imp.write_text('[remap]\n\nimporter="keep"\n', encoding="utf-8")
        print(f"{ogg.name}  {wav.stat().st_size // 1024} kB -> {ogg.stat().st_size // 1024} kB")


if __name__ == "__main__":
    main()
