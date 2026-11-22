"""Zet de kelder (verdieping -1) in het gebouw: aula, kantine onder het balkon, kluisjes, trappen.

    python tools/kelder_patch.py

Zo is het in het echt:
- De aula ligt in de kelder. Je komt er via de grote trap, die vanaf de begane grond nog een
  verdieping verder naar beneden gaat, en via de wenteltrap links in de hal.
- De gang links naast de mediatheek is een balkon boven de aula. Aan het eind gaat een gewone
  trap naar beneden. Onder het balkon zit de kantine.
- In de kelder zijn kluisjes (in de aula en in de gang naar de wenteltrap).
- Op de 1e verdieping is dus geen aula meer.

Alles wat dit script toevoegt heeft een id met "kelder_"; opnieuw draaien is veilig.
Er wordt eerst een backup gemaakt in data/.backup/.
"""
import json
import sys
import shutil
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATH = ROOT / "data" / "building.json"

KELDER_ELEV = -4.0
KELDER_H = 3.5            # plafond van de kelder blijft onder de bestrating buiten
AULA_TOP = 4.3            # de aula loopt door tot het plafond van de begane grond

GROTE_TRAP = [7.25, 18.75, 11.5, 7.5]
WENTEL_ROOM = [3.5, 1.75, 3.75, 4.0]
AULA = [7.25, 26.25, 11.5, 9.5]
KANTINE = [18.75, 18.75, 5.0, 12.0]
TRAP_BALKON = [18.75, 30.75, 5.0, 5.0]
KLUISJESGANG = [3.5, 5.75, 3.75, 20.5]
GANG2_NOORD = [18.75, 18.75, 5.0, 7.5]
BALKON = [18.75, 26.25, 5.0, 9.5]


def level(b, lid):
    return next((l for l in b["levels"] if l["id"] == lid), None)


def room(rid, typ, rect, **kw):
    r = {"id": rid, "type": typ, "rect": rect, "wall": kw.pop("wall", "trap_muur"),
         "floor": kw.pop("floor", "trap_vloer"), "ceiling": {"type": "flat", "material": "plafond"}}
    r.update(kw)
    return r


def opening(did, at, axis, width, height=3.0):
    return {"id": did, "label": "", "at": at, "axis": axis, "width": width, "height": height, "opening": True}


def main() -> None:
    b = json.loads(PATH.read_text(encoding="utf-8"))
    # daarna is de kelder met de hand verder getekend; opnieuw draaien zou dat terugzetten
    if b.get("meta", {}).get("kelder_patch_done") and "--force" not in sys.argv:
        print("Al gedaan. De kelder is daarna met de hand getekend; gebruik --force om toch opnieuw te bouwen.")
        return
    backup = ROOT / "data" / ".backup" / f"building-voor-kelder-{time.strftime('%Y%m%d-%H%M%S')}.json"
    shutil.copy(PATH, backup)

    bg = level(b, "begane_grond")
    e1 = level(b, "eerste")

    # ---- aula weg van de 1e verdieping; het materiaal nemen we mee naar beneden
    old_aula = next((r for r in e1["rooms"] if r.get("type") == "aula"), None)
    aula_wall = old_aula.get("wall", "lokaal_muur") if old_aula else "lokaal_muur"
    aula_floor = old_aula.get("floor", "lokaal_vloer") if old_aula else "lokaal_vloer"
    e1["rooms"] = [r for r in e1["rooms"] if r.get("type") != "aula"]
    e1["doors"] = [d for d in e1["doors"] if "aula" not in str(d.get("id", ""))]
    e1["markers"] = [m for m in e1["markers"] if "aula" not in str(m.get("id", ""))]
    e1["lights"] = [l for l in e1.get("lights", []) if "aula" not in str(l.get("id", ""))]

    # ---- kelder
    k = level(b, "kelder")
    if k is None:
        k = {"id": "kelder", "index": -1, "name": "Kelder", "elevation": KELDER_ELEV, "height": KELDER_H,
             "rooms": [], "doors": [], "windows": [], "lights": [], "markers": []}
        b["levels"].insert(0, k)
    for kind in ("rooms", "doors", "windows", "lights", "markers"):
        k[kind] = [it for it in k.get(kind, []) if not str(it.get("id", "")).startswith("kelder_")]

    aula_h = round(AULA_TOP - KELDER_ELEV, 2)
    k["rooms"] += [
        room("kelder_trappenhuis", "stairwell", GROTE_TRAP, name="Grote trap"),
        room("kelder_aula", "aula", AULA, name="Aula", height=aula_h, wall=aula_wall, floor=aula_floor,
             open_sides=["east"]),
        room("kelder_kantine", "canteen", KANTINE, name="Kantine", wall=aula_wall, floor=aula_floor,
             open_sides=["west", "south"]),
        room("kelder_trap_balkon", "stairwell", TRAP_BALKON, wall=aula_wall, floor=aula_floor,
             open_sides=["west", "north"], furnish=False),
        room("kelder_wenteltrap", "stairwell", WENTEL_ROOM, name="Wenteltrap"),
        room("kelder_kluisjesgang", "lockers", KLUISJESGANG, name="Kluisjesgang", wall="gang_muur",
             floor="gang_vloer"),
    ]
    k["doors"] += [
        opening("kelder_open_trap_aula", [13.0, 26.25], "x", 5.0, 3.0),
        opening("kelder_open_trap_kantine", [18.75, 22.5], "z", 3.0, 3.0),
        opening("kelder_open_trap_gang", [7.25, 22.5], "z", 2.4, 2.8),
        opening("kelder_open_wentel_gang", [5.375, 5.75], "x", 2.4, 2.8),
    ]
    # hoge ramen in de aula boven het maaiveld, zodat er 's nachts maanlicht naar binnen valt
    for i, z in enumerate([28.6, 31.0, 33.4]):
        k["windows"].append({"id": f"kelder_raam_aula_w{i}", "at": [AULA[0], z], "axis": "z", "width": 1.5,
                             "sill": 4.9, "top": 7.6})
    for i, x in enumerate([9.6, 13.0, 16.4]):
        k["windows"].append({"id": f"kelder_raam_aula_z{i}", "at": [x, AULA[1] + AULA[3]], "axis": "x",
                             "width": 1.6, "sill": 4.9, "top": 7.6})
    k["markers"] += [
        {"id": "kelder_kast_gang", "type": "verstopplek", "at": [6.7, 14.0], "yaw": -90},
        {"id": "kelder_kast_kantine", "type": "verstopplek", "at": [23.2, 21.5], "yaw": 90},
    ]

    # ---- begane grond: gang links van de mediatheek wordt deels balkon boven de aula
    bg["rooms"] = [r for r in bg["rooms"] if r["id"] != "kelder_balkon"]
    for r in bg["rooms"]:
        if r["id"] == "gang_begane_grond_2":
            r["rect"] = list(GANG2_NOORD)
    gang = next(r for r in bg["rooms"] if r["id"] == "gang_begane_grond_2")
    bg["rooms"].append(room("kelder_balkon", "corridor", BALKON, name="Balkon", wall=gang.get("wall", "gang_muur"),
                            floor=gang.get("floor", "gang_vloer"), open_sides=["west"], balustrade=["west"]))
    bg["doors"] = [d for d in bg["doors"] if not str(d.get("id", "")).startswith("kelder_")]
    bg["doors"].append(opening("kelder_open_gang_balkon", [21.25, 26.25], "x", 4.5, 3.4))
    # deuren in de muur van het balkon mogen niet boven het trapgat uitkomen
    for d in bg["doors"]:
        x, z = d["at"][:2]
        if abs(x - (BALKON[0] + BALKON[2])) < 0.01 and z > TRAP_BALKON[1] - 0.5:
            d["at"] = [x, round(TRAP_BALKON[1] - 0.3 - d.get("width", 1.0) * 0.5, 2)]

    # ---- trappen
    b["stairs"] = [s for s in b["stairs"] if not str(s.get("id", "")).startswith("kelder_")]
    b["stairs"] += [
        {"id": "kelder_grote_trap", "type": "switchback", "level": "kelder", "to": "begane_grond",
         "rect": GROTE_TRAP, "start": "north", "label": "Grote trap naar de kelder"},
        {"id": "kelder_trap_balkon", "type": "switchback", "level": "kelder", "to": "begane_grond",
         "rect": TRAP_BALKON, "start": "north", "flight_width": 2.3, "label": "Trap van het balkon"},
    ]
    for s in b["stairs"]:
        if s["id"] == "school_wenteltrap_west":
            s.update({"level": "kelder", "start": "south", "mid_exit": "east", "end": "east"})

    PATH.write_text(json.dumps(b, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"kelder klaar, backup {backup.name}")


if __name__ == "__main__":
    main()
