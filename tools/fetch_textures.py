"""Haalt CC0-materialen van ambientCG op naar assets/textures/<id>/.

Alleen de kaarten die het spel gebruikt (kleur, normaal, ruwheid, AO) worden uitgepakt.
    python tools/fetch_textures.py
"""
import io
import sys
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEST = ROOT / "assets" / "textures"
UA = "generic-asset-fetcher/1.0"

# id: resolutie
MATERIALS = {
    "PaintedPlaster017": "2K",   # wit geschilderd pleister: muren en plafonds
    "WoodFloor051": "2K",        # lichte houten vloer: examenzolder
    "Concrete034": "1K",         # glad lichtgrijs: lokaalvloer en cementtegels
    "PaintedMetal012": "1K",     # wit geschilderd metaal: radiatoren
    "WoodFloor007": "1K",        # licht glad hout: tafelbladen en stoelen
    "Marble021": "2K",           # wit marmer: hal
    "Marble016": "2K",           # zwart marmer: hal
    "Bricks059": "1K",           # rode baksteen: gevels buiten
    "RoofingTiles013A": "1K",    # donkere leien: daken
    "Asphalt010": "1K",          # asfalt: straat
    "PavingStones070": "1K",     # klinkers: stoep, binnenplaats en poort
    "Gravel022": "1K",           # grind: paden in de meisjestuin
    "Grass004": "1K",            # gras: gazon in de meisjestuin
}
KEEP = ("_Color.", "_NormalGL.", "_Roughness.", "_AmbientOcclusion.")


def fetch(asset: str, res: str) -> None:
    out = DEST / asset
    if out.exists() and any(out.iterdir()):
        print(f"{asset}: al aanwezig")
        return
    url = f"https://ambientcg.com/get?file={asset}_{res}-JPG.zip"
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        blob = r.read()
    out.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        for name in z.namelist():
            base = Path(name).name  # nooit mappen uit het archief volgen
            if base.lower().endswith((".jpg", ".png")) and any(k in base for k in KEEP):
                (out / base).write_bytes(z.read(name))
    print(f"{asset}: {len(list(out.iterdir()))} kaarten")


def main() -> None:
    DEST.mkdir(parents=True, exist_ok=True)
    for asset, res in MATERIALS.items():
        try:
            fetch(asset, res)
        except Exception as exc:  # noqa: BLE001
            print(f"{asset}: mislukt ({exc})", file=sys.stderr)
    (DEST / "CREDITS.md").write_text(
        "# Textures\n\nAlle materialen in deze map komen van ambientCG (https://ambientcg.com) en vallen onder CC0 1.0.\n\n"
        + "\n".join(f"- {a} ({r})" for a, r in MATERIALS.items()) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
