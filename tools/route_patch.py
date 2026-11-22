"""Zet de speelroute in data/building.json, zonder de rest van de tekening aan te raken.

Route: examenzolder -> zolderdeur intrappen -> torenkamer -> wenteltrap -> 2e verdieping ->
grote deur -> trapportaal -> grote trap via de 1e naar de begane grond -> gang -> hal ->
hoofdingang (op slot, sleutel ligt bij de rector) -> buiten.

Alles wat dit script toevoegt heeft een id die begint met "route_" (plus de zolderverdieping,
die helemaal van de route is). Opnieuw draaien vervangt die onderdelen, de rest blijft staan.
    python tools/route_patch.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATH = ROOT / "data" / "building.json"

# Plek van de grote trap op de begane grond (zoals getekend) en de torenkamer ernaast.
STAIR = [7.25, 18.75, 11.5, 7.5]
PORTAL = [7.25, 15.75, 11.5, 10.5]
TOWER = [18.75, 15.75, 6.0, 4.5]
SPIRAL = [21.0, 16.25, 3.5, 3.5]
ATTIC = [-3.25, 12.75, 22.0, 11.0]
DX, DZ = ATTIC[0], ATTIC[1]


def level(data, lid):
    for l in data["levels"]:
        if l["id"] == lid:
            for k in ("rooms", "doors", "windows", "lights", "markers"):
                l.setdefault(k, [])
            return l
    raise SystemExit(f"verdieping {lid} ontbreekt")


def strip(lst):
    return [x for x in lst if not str(x.get("id", "")).startswith("route_")]


def room(rid, typ, rect, **kw):
    kinds = {
        "stairwell": ("trap_muur", "trap_vloer"),
        "corridor": ("gang_muur", "gang_vloer"),
    }
    wall, floor = kinds.get(typ, ("lokaal_muur", "lokaal_vloer"))
    r = {"id": rid, "type": typ, "rect": rect, "wall": wall, "floor": floor, "ceiling": {"type": "flat", "material": "plafond"}}
    r.update(kw)
    return r


def main():
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else PATH
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else src
    data = json.loads(src.read_text(encoding="utf-8"))
    for l in data["levels"]:
        for k in ("rooms", "doors", "windows", "lights", "markers"):
            l[k] = strip(l.get(k, []))
    data["stairs"] = strip(data.get("stairs", []))

    # --- begane grond: trappenhuis rond de getekende grote trap, opening naar de gang
    bg = level(data, "begane_grond")
    bg["rooms"].append(room("route_trappenhuis_0", "stairwell", STAIR))
    bg["doors"].append({"id": "route_opening_trap_0", "label": "", "at": [STAIR[0] + STAIR[2] / 2, STAIR[1]], "axis": "x", "width": STAIR[2] - 0.5, "height": 3.4, "opening": True})
    for st in data["stairs"]:
        if st.get("level") == "begane_grond" and st.get("to") == "eerste":
            st["rect"] = STAIR
            st["start"] = "north"
    if not any(st.get("level") == "begane_grond" and st.get("to") == "eerste" for st in data["stairs"]):
        data["stairs"].append({"id": "route_grote_trap_0", "type": "switchback", "level": "begane_grond", "to": "eerste", "rect": STAIR, "start": "north"})

    # hoofdingang: de deur in de oostgevel van de hal
    hall = next((r for r in bg["rooms"] if r.get("type") == "hall"), None)
    if hall:
        hx1 = hall["rect"][0] + hall["rect"][2]
        for d in bg["doors"]:
            if d.get("axis") == "z" and abs(d["at"][0] - hx1) < 0.3:
                d.update({"label": "Hoofdingang", "locked": True, "exit": True, "key": "sleutel_hoofdingang", "material": "deur_groen",
                          "locked_message": "De hoofdingang zit van binnen op slot. Ergens ligt een sleutel.", "width": max(d.get("width", 1.0), 1.4)})
                break
    if hall:
        # open boog van de gang achter de trap naar de hal (op de foto's lopen hal en trappenhuis in elkaar over)
        hx, hz, hw, hd = hall["rect"]
        bg["doors"].append({"id": "route_boog_hal", "label": "", "at": [round(hx + hw / 2, 2), round(hz + hd, 2)], "axis": "x", "width": 3.0, "height": 3.2, "opening": True})
    rector = next((r for r in bg["rooms"] if str(r.get("name", "")).lower().startswith("rector")), None)
    if rector:
        x, z, w, d = rector["rect"]
        bg["markers"].append({"id": "route_sleutel_hoofdingang", "type": "sleutel", "at": [round(x + w * 0.7, 2), round(z + d * 0.35, 2)],
                              "key": "sleutel_hoofdingang", "label": "Sleutel van de hoofdingang"})
    long_corr = max((r for r in bg["rooms"] if r.get("type") == "corridor"), key=lambda r: max(r["rect"][2], r["rect"][3]), default=None)
    if long_corr:
        x, z, w, d = long_corr["rect"]
        for i, f in enumerate((0.3, 0.7)):
            if w >= d:
                bg["markers"].append({"id": f"route_kast_0_{i}", "type": "verstopplek", "at": [round(x + w * f, 2), round(z + d - 0.55, 2)], "yaw": 0})
            else:
                bg["markers"].append({"id": f"route_kast_0_{i}", "type": "verstopplek", "at": [round(x + w - 0.55, 2), round(z + d * f, 2)], "yaw": 90})

    # --- 1e verdieping: trapportaal (aankomst van onderen, opstap naar boven)
    e1 = level(data, "eerste")
    e1["rooms"].append(room("route_trapportaal_1", "stairwell", PORTAL))
    e1["markers"].append({"id": "route_kast_1", "type": "verstopplek", "at": [PORTAL[0] + 0.6, PORTAL[1] + 1.5], "yaw": -90})
    data["stairs"].append({"id": "route_grote_trap_1", "type": "switchback", "level": "eerste", "to": "tweede", "rect": STAIR, "start": "north"})

    # --- 2e verdieping: trapportaal en rechts de grote deur naar de wenteltrap
    e2 = level(data, "tweede")
    e2["rooms"].append(room("route_trapportaal_2", "stairwell", PORTAL))
    e2["rooms"].append(room("route_toren_2", "stairwell", TOWER, note="Torenkamer met de wenteltrap naar de examenzolder"))
    e2["doors"].append({"id": "route_grote_deur", "label": "Grote deur", "at": [TOWER[0], TOWER[1] + 1.5], "axis": "z", "width": 1.6, "height": 2.7})
    data["stairs"].append({"id": "route_wenteltrap", "type": "spiral", "level": "tweede", "to": "zolder", "rect": SPIRAL, "start": "west", "end": "west"})

    # --- zolder: examenzolder naast de torenkamer
    z = level(data, "zolder")
    z["rooms"] = [
        {
            "id": "examenzolder", "type": "exam_attic", "rect": ATTIC, "wall": "zolder_muur", "floor": "zolder_vloer",
            "ceiling": {"type": "pitched", "ridge_axis": "x", "knee_height": 1.0, "ridge_height": 5.0, "material": "dak", "beam_material": "balk",
                        "beams": True, "beam_spacing": 2.5, "tie_height": 0.4,
                        "skylights": {"sides": ["north", "south"], "every": 2, "size": [0.9, 1.4], "at": 0.4}},
            "props": [{"type": "exam_desks", "area": [DX + 2.2, DZ + 2.4, 15.0, 6.0], "spacing": [1.6, 2.0], "jitter": 0.05, "fallen": 0.03, "seed": 1907, "facing": "east"}],
        },
        room("route_toren_zolder", "stairwell", TOWER, height=3.2),
        # bergruimte achter de achterdeur: daar zit later een docent
        room("route_berging_zolder", "room", [ATTIC[0] - 4.0, DZ + 2.4, 4.0, 4.0], height=2.6, floor="zolder_vloer", note="Bergruimte achter de achterdeur"),
    ]
    z["doors"] = [
        {"id": "zolderdeur", "label": "Zolderdeur", "at": [ATTIC[0] + ATTIC[2], TOWER[1] + 1.5], "axis": "z", "locked": True, "kickable": True, "kicks": 4},
        {"id": "achterdeur", "label": "Achterdeur", "at": [ATTIC[0], DZ + 4.4], "axis": "z", "locked": True,
         "locked_message": "De achterdeur zit op slot. Het is stil erachter. Te stil."},
    ]
    z["windows"] = []
    z["lights"] = [
        {"at": [DX + x, DZ + 5.5, 2.44], "rot": 90, "state": s, "group": "blackout", "fixture": "tube", "energy": 1.6, "color": "#eef2ff"}
        for x, s in ((3.5, "on"), (8.5, "flicker"), (13.5, "on"), (18.5, "on"))
    ]
    z["markers"] = [{"id": "route_kast_zolder", "type": "verstopplek", "at": [DX + 0.7, DZ + 8.0], "yaw": -90}]
    data["spawn"] = {"level": "zolder", "at": [DX + 1.6, DZ + 4.4], "yaw": -90}
    data.setdefault("outside", {"street_side": "east"})

    text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    dst.write_text(text, encoding="utf-8")
    print("Route gezet in", dst)


if __name__ == "__main__":
    main()
