"""Sleutels, uitgangen, de keldertrappen naar de binnenplaats en de witte aula.

    python tools/eindspel_patch.py

- Vier sleutels, één per verdieping: kelder (kantine), begane grond (rector), 1e (betalab),
  2e (lokaal 207). De hoofdingang en de kelderdeuren naar buiten gaan pas open met alle vier.
- Achter de dubbele deuren in de kelder komt een rechte trap omhoog naar de binnenplaats,
  met een balustrade rond het trapgat op het maaiveld.
- Buiten ben je nog niet ontsnapt: dat ben je pas op straat of door de poort.
- De aula heeft witte muren, zonder baksteen boven de kluisjes.

Raakt alleen de genoemde onderdelen aan; opnieuw draaien is veilig. Eerst een backup.
"""
import json
import shutil
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATH = ROOT / "data" / "building.json"

KEYS = {
    # marker-id: (verdieping, sleutel-id, label, plek als de marker nog niet bestaat)
    "route_sleutel_hoofdingang": ("begane_grond", "sleutel_begane_grond", "Sleutel van de rector", None),
    "sleutel_eerste": ("eerste", "sleutel_eerste", "Sleutel van het betalab", None),
    "sleutel_tweede": ("tweede", "sleutel_tweede", "Sleutel van lokaal 207", None),
    "kelder_sleutel": ("kelder", "sleutel_kelder", "Sleutel van de kantine", [20.6, 19.3]),
}
ALL_KEYS = [v[1] for v in KEYS.values()]
EXIT_MSG = "Op slot. Je hebt alle sleutels nodig."

# keldertrappen naar buiten: rechthoek in de kelder, trap loopt van west (deuren) naar oost
OUT_STAIRS = {
    "n": [23.75, 14.75, 8.0, 3.0],
    "z": [23.75, 2.4, 8.0, 3.05],
}


def level(b, lid):
    return next(l for l in b["levels"] if l["id"] == lid)


def main() -> None:
    b = json.loads(PATH.read_text(encoding="utf-8"))
    backup = ROOT / "data" / ".backup" / f"building-voor-eindspel-{time.strftime('%Y%m%d-%H%M%S')}.json"
    shutil.copy(PATH, backup)

    # ---- sleutels
    for mid, (lid, key, label, at) in KEYS.items():
        lv = level(b, lid)
        m = next((x for x in lv["markers"] if x.get("id") == mid), None)
        if m is None:
            if at is None:
                print(f"let op: sleutel {mid} niet gevonden op {lid}")
                continue
            m = {"id": mid, "type": "sleutel", "at": at}
            lv["markers"].append(m)
        m.update({"key": key, "label": label})

    # ---- uitgangen: hoofdingang en de kelderdeuren naar buiten
    bg = level(b, "begane_grond")
    for d in bg["doors"]:
        if d.get("exit"):
            d.update({"locked": True, "keys": ALL_KEYS, "locked_message": EXIT_MSG})
    k = level(b, "kelder")
    for d in k["doors"]:
        x, z = d["at"][:2]
        if abs(x - 23.75) < 0.05 and any(r[1] <= z <= r[1] + r[3] for r in OUT_STAIRS.values()):
            d.update({"locked": True, "exit": True, "keys": ALL_KEYS, "label": "Deur naar buiten",
                      "locked_message": EXIT_MSG})
            d.pop("opening", None)

    # ---- keldertrappen naar de binnenplaats
    k["rooms"] = [r for r in k["rooms"] if not r["id"].startswith("kelder_buitentrap_")]
    bg["rooms"] = [r for r in bg["rooms"] if not r["id"].startswith("kelder_buiten_")]
    b["stairs"] = [s for s in b["stairs"] if not s["id"].startswith("kelder_buitentrap_")]
    for tag, rc in OUT_STAIRS.items():
        k["rooms"].append({"id": f"kelder_buitentrap_{tag}", "type": "stairwell", "rect": rc,
                           "wall": "baksteen", "floor": "trap_vloer", "height": 4.0,
                           "ceiling": {"type": "none"}, "name": "Keldertrap", "furnish": False})
        bg["rooms"].append({"id": f"kelder_buiten_{tag}", "type": "outdoor", "rect": rc,
                            "wall": "baksteen", "floor": "trap_vloer",
                            "open_sides": ["north", "south", "east", "west"],
                            "balustrade": ["north", "south", "west"], "name": "Keldertrap"})
        b["stairs"].append({"id": f"kelder_buitentrap_{tag}", "type": "straight", "level": "kelder",
                            "to": "begane_grond", "rect": rc, "start": "west", "label": "Keldertrap"})

    # ---- aula: witte muren
    for r in k["rooms"]:
        if r.get("type") == "aula":
            r.update({"wall": "hal_muur", "brick": False})

    b.setdefault("meta", {})["kelder_patch_done"] = True
    PATH.write_text(json.dumps(b, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"klaar: {len(ALL_KEYS)} sleutels, keldertrappen naar buiten, backup {backup.name}")


if __name__ == "__main__":
    main()
