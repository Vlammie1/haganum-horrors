"""Reparaties aan data/building.json (tweede speelronde). Opnieuw draaien is veilig.

    python tools/ronde7_patch.py

- Wenteltrap: begint in de kelder aan de oostkant, waar de deur van de kluisjesgang zit
  (de opening onderaan wees naar een dichte muur, je kon er niet in).
- Trap naar de kelder: geen bordestrap meer die meteen omlaag gaat. Je loopt eerst over de vloer
  van het trappenhuis en bij de westkant gaat één rechte, steile trap omlaag, zonder bocht.
  De doorgang van de kluisjesgang naar het trappenhuis in de kelder schuift naar de voet van die trap.
- Fietsenstalling op het plein waar de geparkeerde auto bij het oostelijke trappenhuis stond, met een
  paar achtergelaten fietsen.

Schrijft het bestand in het formaat van de plattegrond-editor (getallenlijsten op één regel).
"""
import json
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILDING = ROOT / "data" / "building.json"
sys.path.insert(0, str(ROOT / "tools" / "plattegrond"))
from server import dump  # noqa: E402


def level(d: dict, lid: str) -> dict:
    return next(lv for lv in d["levels"] if lv["id"] == lid)


def main() -> None:
    d = json.loads(BUILDING.read_text(encoding="utf-8"))
    backup = ROOT / "data" / ".backup" / f"voor_ronde7_{time.strftime('%Y%m%d-%H%M%S')}.json"
    backup.parent.mkdir(exist_ok=True)
    shutil.copy(BUILDING, backup)

    for st in d["stairs"]:
        if st["id"] == "school_wenteltrap_west":
            st["start"] = "east"
        if st["id"] == "kelder_grote_trap":
            # rechte trap langs de westmuur van het trappenhuis: onderaan (noord) de kelder,
            # bovenaan (zuid) de vloer van de begane grond
            st.clear()
            st.update({
                "id": "kelder_grote_trap", "type": "straight", "level": "kelder", "to": "begane_grond",
                "rect": [7.25, 18.75, 3.4, 7.5], "start": "north", "balustrade": True, "top_landing": 1.2,
                "label": "Trap naar de kelder",
            })

    kelder = level(d, "kelder")
    for o in kelder["doors"]:
        if o.get("id") == "kelder_open_trap_gang":
            o["at"] = [7.25, 19.45]
            o["width"] = 1.1

    out = d["outside"]
    out["cars"] = [c for c in out.get("cars", []) if not (abs(c[0] - 88) < 0.5 and abs(c[1] - 2) < 0.5)]
    sheds = [s for s in out.get("bike_sheds", []) if s.get("id") != "stalling_oost"]
    sheds.append({"id": "stalling_oost", "at": [88, -1], "length": 9, "depth": 3.4, "axis": "z", "bikes": 5, "abandoned": True})
    out["bike_sheds"] = sheds

    BUILDING.write_text(dump(d), encoding="utf-8")
    print("building.json bijgewerkt; reservekopie in", backup.name)


if __name__ == "__main__":
    main()
