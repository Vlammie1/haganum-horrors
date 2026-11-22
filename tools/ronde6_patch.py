"""Reparaties aan data/building.json na een speelronde. Opnieuw draaien is veilig.

    python tools/ronde6_patch.py

- Deuropening op de 1e verdieping naast lokaal 101 die naar buiten leidde (een gat in de gevel): weg.
- Ramen op de 1e verdieping zonder ruimte erachter (boven de mediatheek): weg.
- Deuren op de begane grond die rechtstreeks naar buiten gaan (gang bij de bestuurskamers, nooddeur
  bij de garderobe): uitgang, alleen open met alle sleutels, net als de hoofdingang.
- Grote trap: de eerste steekboom aan de andere kant, bredere treden en een dieper bordes.
- Trap van het balkon naar de aula: geen gat meer in het balkon; je loopt het balkon af en bij de
  hoek gaat een rechte trap langs de zuidmuur van de aula naar beneden.
- Gang noord op de 1e en 2e verdieping lag deels over de verbindingsgang (twee vloeren op elkaar).
- De gymzaal krijgt een sportvloer.
- Lokaal 006 wordt het schaaklokaal.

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

ALL_KEYS = ["sleutel_begane_grond", "sleutel_eerste", "sleutel_tweede", "sleutel_kelder"]


def level(d: dict, lid: str) -> dict:
    return next(lv for lv in d["levels"] if lv["id"] == lid)


def main() -> None:
    d = json.loads(BUILDING.read_text(encoding="utf-8"))
    backup = ROOT / "data" / ".backup" / f"voor_ronde6_{time.strftime('%Y%m%d-%H%M%S')}.json"
    backup.parent.mkdir(exist_ok=True)
    shutil.copy(BUILDING, backup)

    eerste = level(d, "eerste")
    eerste["doors"] = [o for o in eerste["doors"] if o.get("id") != "school_1_opening_gang"]
    eerste["windows"] = [o for o in eerste["windows"] if not str(o.get("id", "")).startswith("school_1_raam_aula_")]

    bg = level(d, "begane_grond")
    for o in bg["doors"]:
        if o.get("id") in ("deur_begane_grond_4", "deur_begane_grond_16"):
            o.update({"locked": True, "exit": True, "keys": ALL_KEYS,
                      "locked_message": "Op slot. Je hebt alle sleutels nodig."})

    for st in d["stairs"]:
        if st["id"] in ("kelder_grote_trap", "grote_trap", "route_grote_trap_1"):
            st.update({"mirror": True, "flight_width": 3.4, "landing": 3.0})

    # balkontrap: van een bordestrap in een gat naar een rechte trap langs de aulamuur
    d["stairs"] = [st for st in d["stairs"] if st["id"] != "kelder_trap_balkon"]
    if not any(st["id"] == "aula_trap_balkon" for st in d["stairs"]):
        d["stairs"].append({
            "id": "aula_trap_balkon", "type": "straight", "level": "kelder", "to": "begane_grond",
            "rect": [10.5, 33.5, 8.25, 2.1], "start": "west", "holes": False, "balustrade": True,
            "label": "Trap van het balkon naar de aula",
        })
    kelder = level(d, "kelder")
    kelder["rooms"] = [r for r in kelder["rooms"] if r["id"] != "kelder_trap_balkon"]
    for r in kelder["rooms"]:
        if r["id"] == "kelder_kantine":
            # de kantine loopt nu door tot de zuidmuur, onder het hele balkon
            r["rect"] = [18.75, 18.75, 5, 17]
            r["open_sides"] = ["west"]
    for r in bg["rooms"]:
        if r["id"] == "kelder_balkon":
            r["balustrade_gaps"] = {"west": [[33.5, 35.75]]}

    # gang noord liep 25 cm over de verbindingsgang heen: twee vloeren op elkaar (flikkeren)
    for lid, rid in (("eerste", "v1_school_2_gang_noord"), ("tweede", "school_2_gang_noord")):
        for r in level(d, lid)["rooms"]:
            if r["id"] == rid:
                r["rect"][2] = 11.5

    for r in bg["rooms"]:
        if r.get("type") == "gym":
            r["floor"] = "sportvloer"

    for r in bg["rooms"]:
        if r["id"] == "lokaal_006":
            r["subject"] = "schaken"
            r["name"] = "Schaaklokaal"

    BUILDING.write_text(dump(d), encoding="utf-8")
    print("building.json bijgewerkt; reservekopie in", backup.name)


if __name__ == "__main__":
    main()
