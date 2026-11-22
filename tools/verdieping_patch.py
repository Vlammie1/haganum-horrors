"""Lijnt de getekende 2e verdieping uit op de begane grond en bouwt de 1e verdieping en de zolder erop af.

    python tools/verdieping_patch.py

Wat het doet (opnieuw draaien is veilig):
1. De westvleugel van de 2e verdieping (alles links van de lokalen 201-206) schuift als één
   geheel zodat de grote trap en de wenteltrap recht boven die van de begane grond staan.
   Onderling blijft alles op dezelfde plek. De lange gang loopt weer door tot de trap.
2. De wenteltrap is één toren van de begane grond tot de 2e verdieping, met een uitgang op
   de 1e. Op de 1e en 2e verdieping staat hij in een eigen trappenhuis naast de gang.
3. De westvleugel van de 1e verdieping wordt een kopie van die van de 2e (zelfde gangen,
   zelfde lokalen, nummers 1xx). Op de plek van de torenkamer komen toiletten.
4. De zolder schuift mee, zodat de zolderdeur weer aan de torenkamer met de wenteltrap ligt.
5. Notities bij lokalen 209 en 210 worden velden die de inrichting begrijpt (board, desk, middle).

Er wordt eerst een backup gemaakt in data/.backup/. Het bestand wordt vlak voor het
wegschrijven opnieuw ingelezen niet nodig: alles gebeurt op één ingelezen versie en wordt in
één keer weggeschreven, zodat een tegelijk draaiende plattegrond-editor hooguit één wijziging mist.
"""
import copy
import sys
import json
import shutil
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATH = ROOT / "data" / "building.json"

# begane grond: grote trap en het trappenhuis van de wenteltrap
GROTE_TRAP_X = 7.25
WENTEL_RECT = [3.625, 2.0, 3.5, 3.5]
WENTEL_ROOM = [3.5, 1.75, 3.75, 4.0]
WEST_LIMIT = 34.0          # alles met x hieronder hoort bij de westvleugel
EAST_GANG_END = 80.5       # de lange gang loopt tot het oostelijke trappenhuis


def level(b, lid):
    return next(l for l in b["levels"] if l["id"] == lid)


def rect_center(rc):
    return rc[0] + rc[2] * 0.5, rc[1] + rc[3] * 0.5


def shift_item(it, dx, dz):
    if "rect" in it:
        it["rect"] = [round(it["rect"][0] + dx, 3), round(it["rect"][1] + dz, 3)] + it["rect"][2:]
    if "at" in it:
        it["at"] = [round(it["at"][0] + dx, 3), round(it["at"][1] + dz, 3)] + it["at"][2:]


def x_of(it):
    if "rect" in it:
        return it["rect"][0]
    return it.get("at", [0])[0]


def in_west(it, kind):
    if kind == "windows" and str(it.get("id", "")).startswith("school_2_raam_gang_z"):
        return False
    if kind == "rooms" and it.get("id") == "school_2_gang":
        return False
    return x_of(it) < WEST_LIMIT


def main() -> None:
    b = json.loads(PATH.read_text(encoding="utf-8"))
    # na de eerste keer is de 1e verdieping met de hand verder getekend; opnieuw draaien zou
    # die tekening overschrijven
    if b.get("meta", {}).get("verdieping_patch_done") and "--force" not in sys.argv:
        print("Al gedaan. De 1e verdieping is daarna met de hand getekend; gebruik --force om toch opnieuw te kopieren.")
        return
    backup = ROOT / "data" / ".backup" / f"building-voor-verdieping-{time.strftime('%Y%m%d-%H%M%S')}.json"
    backup.parent.mkdir(exist_ok=True)
    shutil.copy(PATH, backup)

    stairs = {s["id"]: s for s in b["stairs"]}
    t2 = level(b, "tweede")
    t1 = level(b, "eerste")
    zo = level(b, "zolder")

    # ---- 1. westvleugel van de 2e verdieping uitlijnen op de grote trap
    dx = round(GROTE_TRAP_X - stairs["route_grote_trap_1"]["rect"][0], 3)
    if abs(dx) > 0.001:
        for kind in ("rooms", "doors", "windows", "markers", "lights"):
            for it in t2.get(kind, []):
                if in_west(it, kind):
                    shift_item(it, dx, 0.0)
        for sid in ("route_grote_trap_1", "route_wenteltrap"):
            shift_item(stairs[sid], dx, 0.0)
    for r in t2["rooms"]:
        if r["id"] == "school_2_gang":
            # de lange gang begint weer bij de verbindingsgang
            verb = next(x for x in t2["rooms"] if x["id"] == "school_2_gang_verbinding")
            x0 = verb["rect"][0]
            r["rect"] = [x0, r["rect"][1], round(EAST_GANG_END - x0, 3), r["rect"][3]]

    # ---- 2. wenteltrap: één toren met een uitgang op de 1e
    w = stairs["school_wenteltrap_west"]
    w.update({"level": "begane_grond", "to": "tweede", "rect": WENTEL_RECT, "start": "east",
              "end": "east", "mid_exit": "east", "label": "Wenteltrap"})
    if not any(r["id"] == "school_2_trappenhuis_west" for r in t2["rooms"]):
        t2["rooms"].append({"id": "school_2_trappenhuis_west", "type": "stairwell", "rect": WENTEL_ROOM,
                            "wall": "trap_muur", "floor": "trap_vloer",
                            "ceiling": {"type": "flat", "material": "plafond"}, "name": "Wenteltrap"})
    # de getekende opening naar de wenteltrap komt midden op de muur van het trappenhuis
    for d in t2["doors"]:
        if d.get("id") == "deur_tweede_8":
            d["at"] = [WENTEL_ROOM[0] + WENTEL_ROOM[2], WENTEL_ROOM[1] + WENTEL_ROOM[3] * 0.5]
            d["width"] = 1.8
            d["opening"] = True

    # ---- 5. notities bij de lokalen als velden
    for r in t2["rooms"]:
        num = str(r.get("number", ""))
        if num == "209":
            r.update({"board": "west", "desk": "north"})
        elif num == "210":
            r.update({"board": "east", "desk": "north", "middle": 3})
        elif num == "208":
            r.setdefault("board", "south")
        elif num == "207":
            r.setdefault("board", "north")

    # ---- 3. westvleugel van de 1e verdieping = kopie van die van de 2e
    toren = next(r for r in t2["rooms"] if r["id"] == "route_toren_2")
    tx0, tz0, tw, td = toren["rect"]

    def west_region(x, z):
        return (x < tx0 and z < 26.3) or (x < tx0 + tw and z < 20.7)

    keep_ids = {"school_1_trappenhuis_west"}
    for kind in ("rooms", "doors", "windows", "markers", "lights"):
        items = []
        for it in t1.get(kind, []):
            if it.get("id") in keep_ids:
                items.append(it)
                continue
            if "rect" in it:
                x, z = rect_center(it["rect"])
            else:
                x, z = it.get("at", [0, 0])[:2]
            if west_region(x, z) and it.get("id") != "school_1_gang":
                continue
            items.append(it)
        t1[kind] = items

    skip = {"route_toren_2", "route_grote_deur", "sleutel_tweede", "school_2_gang", "school_2_trappenhuis_west"}
    for kind in ("rooms", "doors", "windows", "markers", "lights"):
        for it in t2.get(kind, []):
            if it.get("id") in skip:
                continue
            if kind == "windows" and str(it.get("id", "")).startswith("school_2_raam_gang_z"):
                continue
            if "rect" in it:
                x, z = rect_center(it["rect"])
            else:
                x, z = it.get("at", [0, 0])[:2]
            if not west_region(x, z):
                continue
            c = copy.deepcopy(it)
            if it.get("id") == "route_trapportaal_2":
                c["id"] = "route_trapportaal_1"
            elif "id" in c:
                c["id"] = "v1_" + str(c["id"])
            num = str(c.get("number", ""))
            if len(num) == 3 and num.startswith("2"):
                c["number"] = "1" + num[1:]
                if c.get("name", "").startswith("Lokaal"):
                    c["name"] = "Lokaal " + c["number"]
            if c.get("number") == "109":
                c["subject"] = "scheikunde"
            t1[kind].append(c)
    # toiletten op de plek van de torenkamer, met een deur waar boven de grote deur zit
    t1["rooms"].append({"id": "school_1_toiletten", "type": "toilet", "rect": [tx0, tz0, tw, td],
                        "wall": "lokaal_muur", "floor": "trap_vloer",
                        "ceiling": {"type": "flat", "material": "plafond"}, "name": "Toiletten"})
    grote = next(d for d in t2["doors"] if d["id"] == "route_grote_deur")
    t1["doors"].append({"id": "school_1_deur_toiletten", "label": "Toiletten", "at": list(grote["at"]),
                        "axis": grote.get("axis", "z"), "width": 1.0, "locked": False})
    # lokalen in het zuidblok die nu dubbel genummerd zouden zijn
    for r in t1["rooms"]:
        if r["id"] == "school_1_107":
            r.pop("number", None)
        elif r["id"] == "school_1_lokaal_108":
            r.update({"number": "112", "name": "Lokaal 112"})
        elif r["id"] == "school_1_lokaal_109":
            r.update({"number": "113", "name": "Lokaal 113"})
            r.pop("subject", None)

    # ---- 4. zolder mee laten schuiven met de torenkamer
    zt = next(r for r in zo["rooms"] if r["id"] == "route_toren_zolder")
    zdx = round(tx0 - zt["rect"][0], 3)
    zdz = round(tz0 - zt["rect"][1], 3)
    if abs(zdx) > 0.001 or abs(zdz) > 0.001:
        for kind in ("rooms", "doors", "windows", "markers", "lights"):
            for it in zo.get(kind, []):
                shift_item(it, zdx, zdz)
        if b.get("spawn", {}).get("level") == "zolder":
            shift_item(b["spawn"], zdx, zdz)
    # de zolderdeur komt op dezelfde hoogte langs de torenmuur als de grote deur eronder
    for d in zo["doors"]:
        if d["id"] == "zolderdeur":
            d["at"] = [tx0, round(min(max(grote["at"][1] - 1.0, tz0 + 0.8), tz0 + td - 0.8), 3)]

    PATH.write_text(json.dumps(b, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"klaar: 2e verdieping {dx:+.2f} m, zolder {zdx:+.2f}/{zdz:+.2f} m, backup {backup.name}")


if __name__ == "__main__":
    main()
