"""Maakt het schoolgebouw af in data/building.json: lokalen met vak en bordmuur, de 1e en 2e
verdieping, de aula, het oostelijke trappenhuis met een tweede trap, de wenteltrap bij de
bestuursgang (open naar de hal, zonder deur), doorgangen zodat alles bereikbaar is,
verstopplekken en lampen.

Alles wat dit script toevoegt heeft een id die begint met "school_". Bestaande ruimtes die het
aanpast (lokalen 001-009, het oostelijke trappenhuis, typen en namen) krijgen vaste waarden.
Opnieuw draaien is dus veilig. Draai eerst tools/route_patch.py als je die ook draait.
    python tools/school_patch.py
"""
import json
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATH = ROOT / "data" / "building.json"
BACKUP = ROOT / "data" / ".backup"

# Lokalen zijn 7,5 x 7,5 m: vier rijen van acht tafeltjes (2 | 4 | 2) passen dan.
WING_X0 = 35.5          # westkant van lokaal x01
WING_Z0 = 13.25         # buitengevel (noord) van de lokalenvleugel
ROOM_W = 7.5
ROOM_D = 7.5
CORR = [18.75, 20.75, 61.75, 3.0]       # lange gang op de 1e en 2e (x 18.75 tot 80.5)
NORTH = [7.25, 12.75, 17.5, 3.0]        # gang achter het trapportaal
LINK = [24.75, 12.75, 3.0, 8.0]         # verbinding van die gang naar de lange gang
EAST = [80.5, 13.25, 6.5, 10.5]         # oostelijk trappenhuis
EAST_STAIR = [80.5, 13.25, 6.5, 7.75]   # trapgat; zuidelijk blijft een bordes van 2,75 m vrij
AULA = [23.75, 23.75, 31.0, 12.0]       # boven de mediatheek, twee verdiepingen hoog
WEST_WELL = [3.5, 1.75, 3.75, 4.0]      # klein trappenhuis naast de hal, met de wenteltrap
WEST_SPIRAL = [3.625, 2.0, 3.5, 3.5]    # trapgat binnen dat trappenhuis; de ingang ligt aan de halkant (oost)
WEST_HALL = [3.5, -1.25, 6.75, 3.0]     # 1e: overloop boven de bestuursgang, bij de wenteltrap
WEST_LINK = [7.25, 1.75, 3.0, 11.0]     # 1e: gang langs de westkant boven de hal naar de gang achter het portaal
DOOR_X = [41.6, 49.15, 56.65, 64.15, 71.6, 79.0]   # lokaaldeuren in de gangmuur (oostkant van elk lokaal)

SUBJECTS = {
    "001": "nederlands", "002": "frans", "003": "engels", "004": "engels", "005": "duits", "006": "duits",
    "008": "frans", "009": "nederlands",
    "101": "natuurkunde", "102": "klassieke_talen", "103": "klassieke_talen", "104": "klassieke_talen",
    "105": "nederlands", "106": "nederlands", "109": "scheikunde", "111": "natuurkunde",
    "201": "economie", "202": "aardrijkskunde", "203": "aardrijkskunde", "204": "geschiedenis",
    "205": "geschiedenis", "206": "filosofie",
}

EXTRA_MATERIALS = {
    "aula_muur": {"pattern": "paint", "base": "#8a8a8a", "grime": 0.25, "pbr": "Bricks059", "pbr_scale": 1.0, "pbr_mode": "full", "plinth": False},
    "aula_vloer": {"pattern": "paint", "base": "#9a9ea2", "roughness": 0.35, "grime": 0.1, "pbr": "Concrete034", "pbr_scale": 2.0, "pbr_strength": 0.5},
    "tuin_grind": {"pattern": "paint", "base": "#8a8a8a", "roughness": 0.95, "grime": 0.2, "pbr": "Gravel022", "pbr_scale": 1.2, "pbr_mode": "full"},
    "tuin_muur": {"pattern": "paint", "base": "#8a8a8a", "grime": 0.45, "pbr": "Bricks059", "pbr_scale": 1.0, "pbr_mode": "full", "plinth": False},
}


def level(data, lid):
    for l in data["levels"]:
        if l["id"] == lid:
            for k in ("rooms", "doors", "windows", "lights", "markers"):
                l.setdefault(k, [])
            return l
    raise SystemExit(f"verdieping {lid} ontbreekt")


def strip(lst):
    return [x for x in lst if not str(x.get("id", "")).startswith("school_")]


def room(rid, typ, rect, **kw):
    kinds = {
        "stairwell": ("trap_muur", "trap_vloer"),
        "corridor": ("gang_muur", "gang_vloer"),
    }
    wall, floor = kinds.get(typ, ("lokaal_muur", "lokaal_vloer"))
    r = {"id": rid, "type": typ, "rect": [round(v, 3) for v in rect], "wall": wall, "floor": floor,
         "ceiling": {"type": "flat", "material": "plafond"}}
    r.update(kw)
    return r


def classroom(rid, number, rect, board, **kw):
    r = room(rid, "classroom", rect, number=number, name=f"Lokaal {number}", board=board, **kw)
    if number in SUBJECTS:
        r["subject"] = SUBJECTS[number]
    else:
        r.pop("subject", None)
    return r


def door(did, at, axis, width=1.0, **kw):
    d = {"id": did, "label": kw.pop("label", "Deur"), "at": [round(at[0], 3), round(at[1], 3)], "axis": axis, "width": width, "locked": False}
    d.update(kw)
    return d


def opening(did, at, axis, width, height=2.9):
    return {"id": did, "label": "", "at": [round(at[0], 3), round(at[1], 3)], "axis": axis, "width": width, "height": height, "opening": True}


def window(wid, at, axis, width=1.4, sill=1.0, top=3.4, **kw):
    w = {"id": wid, "at": [round(at[0], 3), round(at[1], 3)], "axis": axis, "width": width, "sill": sill, "top": top}
    w.update(kw)
    return w


def hide(hid, at, yaw):
    return {"id": hid, "type": "verstopplek", "at": [round(at[0], 3), round(at[1], 3)], "yaw": yaw}


def wing_windows(prefix, top):
    """Drie hoge ramen per lokaal in de noordgevel, zoals op de foto van het standaardlokaal."""
    out = []
    for i in range(6):
        x0 = WING_X0 + ROOM_W * i
        for j, f in enumerate((0.2, 0.5, 0.8)):
            out.append(window(f"{prefix}_raam_{i}_{j}", [x0 + ROOM_W * f, WING_Z0], "x", 1.5, 0.95, top))
    return out


def wing(lv, prefix, digit, top):
    """Zes lokalen x01-x06 met hun deur in de gangmuur. Het bord hangt aan de oostmuur (bij de deur)."""
    for i in range(6):
        num = f"{digit}0{i + 1}"
        lv["rooms"].append(classroom(f"{prefix}_lokaal_{num}", num, [WING_X0 + ROOM_W * i, WING_Z0, ROOM_W, ROOM_D], "east"))
        lv["doors"].append(door(f"{prefix}_deur_{num}", [DOOR_X[i], CORR[1]], "x"))
    lv["windows"].extend(wing_windows(prefix, top))


def upper_common(lv, prefix):
    """Gangen op de 1e en 2e: lange gang, gang achter het trapportaal en de verbinding ertussen."""
    lv["rooms"].insert(0, room(f"{prefix}_gang", "corridor", CORR))
    lv["rooms"].append(room(f"{prefix}_gang_noord", "corridor", NORTH))
    lv["rooms"].append(room(f"{prefix}_gang_verbinding", "corridor", LINK))
    lv["rooms"].append(room(f"{prefix}_trappenhuis_oost", "stairwell", EAST))
    lv["doors"] += [
        opening(f"{prefix}_opening_portaal", [13.0, NORTH[1] + NORTH[3]], "x", 2.6),
        opening(f"{prefix}_opening_noord", [LINK[0], NORTH[1] + 1.5], "z", 2.4),
        opening(f"{prefix}_opening_gang", [LINK[0] + 1.5, CORR[1]], "x", 2.4),
        door(f"{prefix}_deur_trappenhuis_oost", [EAST[0], 22.2], "z", 1.3),
    ]
    # ramen: noordgevel van de gang achter het portaal en de stukken gang zonder lokaal ernaast
    for i, x in enumerate((10.0, 14.0, 18.0, 22.0)):
        lv["windows"].append(window(f"{prefix}_raam_noord_{i}", [x, NORTH[1]], "x", 1.3, 1.0, 3.3))
    for i, x in enumerate((29.6, 32.6)):
        lv["windows"].append(window(f"{prefix}_raam_gang_n_{i}", [x, CORR[1]], "x", 1.4, 1.0, 3.3))
    for i, z in enumerate((15.6, 18.8)):
        lv["windows"].append(window(f"{prefix}_raam_trap_oost_{i}", [EAST[0] + EAST[2], z], "z", 1.3, 1.2, 3.4))
    # verstopplekken in de lange gang, tegen de lokaalmuur tussen de deuren
    for i, x in enumerate((38.0, 60.5, 75.5)):
        lv["markers"].append(hide(f"{prefix}_kast_gang_{i}", [x, CORR[1] + 0.55], 180))
    lv["markers"].append(hide(f"{prefix}_kast_noord", [NORTH[0] + 4.0, NORTH[1] + 0.55], 180))


def main():
    # De plattegrond is daarna in de editor verder getekend (onder meer de 2e verdieping zoals hij
    # echt is). Dit script zet alles met een id "school_" opnieuw neer en zou die tekening
    # terugzetten. Daarom draait het alleen nog met --force, op eigen risico.
    if "--force" not in sys.argv:
        raise SystemExit("school_patch.py zet editorwerk terug; draai alleen met --force als dat de bedoeling is.")
    sys.argv = [a for a in sys.argv if a != "--force"]
    src = Path(sys.argv[1]) if len(sys.argv) > 1 else PATH
    dst = Path(sys.argv[2]) if len(sys.argv) > 2 else src
    data = json.loads(src.read_text(encoding="utf-8"))
    if dst == PATH:
        BACKUP.mkdir(parents=True, exist_ok=True)
        shutil.copy(src, BACKUP / time.strftime("building-voor-school-%Y%m%d-%H%M%S.json"))

    for l in data["levels"]:
        for k in ("rooms", "doors", "windows", "lights", "markers"):
            l[k] = strip(l.get(k, []))
    data["stairs"] = strip(data.get("stairs", []))
    data.setdefault("materials", {}).update(EXTRA_MATERIALS)

    # ------------------------------------------------------------ begane grond
    bg = level(data, "begane_grond")
    by_id = {r["id"]: r for r in bg["rooms"]}
    numbers = {r.get("number"): r for r in bg["rooms"] if r.get("type") == "classroom"}
    for i in range(6):
        num = f"00{i + 1}"
        r = numbers.get(num)
        if r:
            r.update(rect=[WING_X0 + ROOM_W * i, WING_Z0, ROOM_W, ROOM_D], name=f"Lokaal {num}", board="east", subject=SUBJECTS[num])
    # 009 en 008 liggen achter de mediatheek, met hun deur aan de noordkant
    if "009" in numbers:
        numbers["009"].update(rect=[54.75, 30.25, 8.5, 7.5], name="Lokaal 009", board="east", subject=SUBJECTS["009"])
    if "008" in numbers:
        numbers["008"].update(rect=[63.25, 30.25, 8.75, 7.5], name="Lokaal 008", board="west", subject=SUBJECTS["008"])
    if "trappenhuis_begane_grond_2" in by_id:
        by_id["trappenhuis_begane_grond_2"]["rect"] = list(EAST)
    renames = {
        "ruimte_begane_grond_4": ("library", "Mediatheek"),
        "ruimte_begane_grond_2": ("teachers_room", "Lerarenkamer"),
        "ruimte_begane_grond_3": ("office", "Rector"),
        "ruimte_begane_grond_3_2": ("office", "Andere bestuurders"),
        "ruimte_begane_grond_3_2_2": ("office", "Administratie"),
        "ruimte_begane_grond_5": ("gym", "Gymzaal"),
        "ruimte_begane_grond_6": ("commons", "Bankjes"),
        "ruimte_begane_grond_7": ("room", "Garderobe"),
        "ruimte_begane_grond_8": ("changing_room", "Kleedkamer jongens"),
        "ruimte_begane_grond_8_2": ("changing_room", "Kleedkamer meisjes"),
        "ruimte_begane_grond_9": ("storage", "Materiaalhok"),
        "ruimte_begane_grond_10": ("toilet", "WC"),
    }
    for rid, (typ, name) in renames.items():
        if rid in by_id:
            by_id[rid]["type"] = typ
            by_id[rid]["name"] = name
    # de meisjestuin is een ommuurde tuin zonder dak; hij stopt waar de zolder erboven begint,
    # zodat er niets boven de tuin zweeft. De tuindeur schuift mee, het raam ernaast vervalt.
    if "ruimte_begane_grond" in by_id:
        t = by_id["ruimte_begane_grond"]
        t.update(type="outdoor", name="Meisjestuin", wall="tuin_muur", floor="tuin_grind", height=2.6, garden=True,
                 rect=[-14.25, 6.5, 21.5, 6.25])
    for d in bg["doors"]:
        if d.get("id") == "deur_begane_grond_2":
            d["at"] = [7.25, 11.75]
    bg["windows"] = [w for w in bg["windows"] if not (abs(w["at"][0] - 7.25) < 0.05 and abs(w["at"][1] - 12.3) < 0.05)]
    # plafondplaat en de vloer erboven mogen niet samenvallen (dan flikkert de vloertegel in het plafond)
    bg["height"] = 4.3
    # gymzaal is hoger dan de rest
    if "ruimte_begane_grond_5" in by_id:
        by_id["ruimte_begane_grond_5"]["height"] = 6.5

    # oude ramen van de lokalen (stonden op de oude buitengevel) eruit
    def old_window(w):
        x, z = w["at"][0], w["at"][1]
        on_wing = abs(z - 16.0) < 0.05 and WING_X0 <= x <= WING_X0 + 6 * ROOM_W
        on_back = abs(z - 36.0) < 0.05 and 54.0 <= x <= 72.5
        return on_wing or on_back
    bg["windows"] = [w for w in bg["windows"] if not old_window(w)]
    bg["windows"].extend(wing_windows("school_0", 3.9))
    for i, x in enumerate((56.6, 59.0, 61.4, 65.3, 67.65, 70.0)):
        bg["windows"].append(window(f"school_0_raam_zuid_{i}", [x, 37.75], "x", 1.5, 0.95, 3.9))
    for i in range(11):
        bg["windows"].append(window(f"school_0_raam_mediatheek_{i}", [26.0 + 2.7 * i, 35.75], "x", 1.6, 0.95, 3.9))
    for i, x in enumerate((26.5, 29.5, 32.5)):
        bg["windows"].append(window(f"school_0_raam_gang_n_{i}", [x, 20.75], "x", 1.4, 1.0, 3.9))
    for i, z in enumerate((15.6, 18.8)):
        bg["windows"].append(window(f"school_0_raam_trap_oost_{i}", [EAST[0] + EAST[2], z], "z", 1.3, 1.2, 3.6))
    # mediatheek: genoeg tl-balken voor een zaal van 31 x 12 m
    for i, (x, z) in enumerate((x, z) for x in (28.5, 36.0, 43.5, 51.0) for z in (27.0, 32.5)):
        bg["lights"].append({"id": f"school_0_lamp_mediatheek_{i}", "at": [x, z, 4.28], "rot": 0, "state": "flicker" if i == 5 else "on",
                             "group": "blackout", "fixture": "tube", "energy": 1.2, "range": 8, "shadow": i % 3 == 0, "color": "#f3efe6"})
    bg["markers"] += [
        hide("school_0_kast_mediatheek_0", [24.4, 30.0], -90),
        hide("school_0_kast_mediatheek_1", [54.1, 27.0], 90),
        hide("school_0_kast_bankjes", [71.9, 28.5], 90),
        hide("school_0_kast_gym", [81.95, 29.0], 90),
        hide("school_0_kast_lerarenkamer", [-20.6, -2.0], -90),
    ]
    # het kleine trappenhuis naast de hal heeft een wenteltrap naar de 1e verdieping. Het staat
    # zonder deur open naar de hal; vandaar loop je door naar de bestuursgang. Staat er in de
    # editor al een opening in de muur naar de hal, dan blijft die en komt er geen tweede bij.
    if "trappenhuis_begane_grond" in by_id:
        by_id["trappenhuis_begane_grond"]["rect"] = list(WEST_WELL)
        by_id["trappenhuis_begane_grond"]["name"] = "Wenteltrap"
    hall_side = WEST_WELL[0] + WEST_WELL[2]
    if not any(abs(d["at"][0] - hall_side) < 0.2 and d.get("axis") == "z" and WEST_WELL[1] <= d["at"][1] <= WEST_WELL[1] + WEST_WELL[3]
               for d in bg["doors"]):
        bg["doors"].append(opening("school_0_opening_wenteltrap", [hall_side, WEST_WELL[1] + WEST_WELL[3] / 2], "z", 1.65, 2.6))
    data["stairs"].append({"id": "school_wenteltrap_west", "type": "spiral", "level": "begane_grond", "to": "eerste",
                           "rect": list(WEST_SPIRAL), "start": "east", "end": "north", "label": "Wenteltrap"})
    # alles op de begane grond hoort bij één geheel: zonder deze doorgangen lagen de bestuursgang
    # (met de sleutel van de hoofdingang), de gang langs de grote trap en het gymzaaldeel los
    bg["doors"] += [
        door("school_0_deur_hal_bestuur", [13.0, 1.75], "x", 1.6, label="Deur naar de bestuursgang"),
        opening("school_0_opening_gang_trap", [21.25, 18.75], "x", 4.5, 3.4),
        opening("school_0_opening_gang_lang", [23.75, 22.25], "z", 2.8, 3.4),
        opening("school_0_opening_gang_gym", [81.5, 27.0], "x", 1.6, 2.6),
        door("school_0_deur_gymzaal", [82.5, 31.5], "z", 1.8, label="Gymzaal"),
        door("school_0_deur_materiaalhok", [80.5, 27.75], "z", 0.9, label="Materiaalhok"),
        door("school_0_deur_wc", [81.5, 35.5], "x", 1.0, label="WC"),
    ]
    # tweede trap in het oostelijke trappenhuis, zodat je rondjes kunt lopen
    data["stairs"] += [
        {"id": "school_trap_oost_0", "type": "switchback", "level": "begane_grond", "to": "eerste", "rect": list(EAST_STAIR), "start": "south", "label": "Trap oost"},
        {"id": "school_trap_oost_1", "type": "switchback", "level": "eerste", "to": "tweede", "rect": list(EAST_STAIR), "start": "south", "label": "Trap oost"},
    ]

    # ------------------------------------------------------------ 1e verdieping
    e1 = level(data, "eerste")
    e1["height"] = 3.9
    upper_common(e1, "school_1")
    wing(e1, "school_1", "1", 3.5)
    e1["rooms"] += [
        room("school_1_toiletten", "toilet", [18.75, 15.75, 6.0, 4.5], name="Toiletten"),
        room("school_1_gang_practicum", "corridor", [61.25, 23.75, 4.0, 6.5]),
        room("school_1_aula", "aula", AULA, name="Aula", height=7.8, wall="aula_muur", floor="aula_vloer", open_sides=["north"],
             note="Overdekte binnenplaats tegen de oude gevel, twee verdiepingen hoog. De noordmuur zijn de gangmuren van de 1e en 2e."),
        room("school_1_107", "storage", [54.75, 23.75, 6.5, 6.5], number="107", name="Practicumvoorbereiding"),
        classroom("school_1_lokaal_108", "108", [65.25, 23.75, 7.25, 6.5], "north"),
        classroom("school_1_lokaal_109", "109", [54.75, 30.25, 8.5, 7.5], "east"),
        classroom("school_1_lokaal_111", "111", [63.25, 30.25, 8.75, 7.5], "west"),
    ]
    e1["doors"] += [
        door("school_1_deur_toiletten", [LINK[0], 18.2], "z", 0.9, label="Toiletten"),
        door("school_1_deur_aula_w", [30.0, CORR[1] + CORR[3]], "x", 1.8, label="Aula"),
        door("school_1_deur_aula_o", [47.0, CORR[1] + CORR[3]], "x", 1.8, label="Aula"),
        opening("school_1_opening_practicum", [63.25, CORR[1] + CORR[3]], "x", 3.0),
        door("school_1_deur_107", [61.25, 27.0], "z", 0.9, label="Practicumvoorbereiding", locked=True,
             locked_message="Op slot. Op de deur hangt een bordje met een gevarendriehoek."),
        door("school_1_deur_108", [65.25, 27.0], "z"),
        door("school_1_deur_109", [62.2, 30.25], "x"),
        door("school_1_deur_111", [64.3, 30.25], "x"),
    ]
    # binnenramen van de gang naar de aula, hoge ramen in de aula zelf, ramen van 108 tot 111
    for i, x in enumerate((26.0, 34.0, 38.0, 42.0, 51.0)):
        e1["windows"].append(window(f"school_1_raam_aula_binnen_{i}", [x, CORR[1] + CORR[3]], "x", 1.6, 1.0, 3.2))
    for i, x in enumerate((27.0, 32.0, 37.0, 42.0, 47.0, 52.0)):
        e1["windows"].append(window(f"school_1_raam_aula_zuid_{i}", [x, AULA[1] + AULA[3]], "x", 2.0, 1.4, 6.8))
    for i, z in enumerate((27.0, 31.0, 34.0)):
        e1["windows"].append(window(f"school_1_raam_aula_west_{i}", [AULA[0], z], "z", 1.6, 1.4, 6.8))
    for i, x in enumerate((56.6, 59.0, 61.4, 65.3, 67.65, 70.0)):
        e1["windows"].append(window(f"school_1_raam_zuid_{i}", [x, 37.75], "x", 1.5, 0.95, 3.5))
    for i, z in enumerate((25.6, 28.4)):
        e1["windows"].append(window(f"school_1_raam_108_{i}", [72.5, z], "z", 1.4, 0.95, 3.5))
    for i, (x, z) in enumerate((x, z) for x in (28.0, 35.0, 42.0, 49.5) for z in (27.0, 32.0)):
        e1["lights"].append({"id": f"school_1_lamp_aula_{i}", "at": [x, z, 7.6], "rot": 0, "state": "on", "group": "blackout",
                             "fixture": "globe", "energy": 1.6, "range": 11, "shadow": i % 3 == 0, "color": "#fff1dc"})
    # bovenkant van de wenteltrap: trappenhuis, overloop en een gang boven de hal naar de gang noord
    e1["rooms"] += [
        room("school_1_trappenhuis_west", "stairwell", WEST_WELL, name="Wenteltrap"),
        room("school_1_overloop_west", "corridor", WEST_HALL),
        room("school_1_gang_west", "corridor", WEST_LINK),
    ]
    e1["doors"] += [
        opening("school_1_opening_wenteltrap", [WEST_WELL[0] + WEST_WELL[2] / 2, WEST_WELL[1]], "x", 2.2, 2.6),
        opening("school_1_opening_overloop", [WEST_LINK[0] + WEST_LINK[2] / 2, WEST_LINK[1]], "x", 2.4),
        opening("school_1_opening_gang_west", [WEST_LINK[0] + WEST_LINK[2] / 2, NORTH[1]], "x", 2.4),
    ]
    # het raam van de gang noord dat nu op deze gang uitkomt, vervalt
    e1["windows"] = [w for w in e1["windows"] if w.get("id") != "school_1_raam_noord_0"]
    # ramen boven de meisjestuin
    for i, z in enumerate((7.5, 10.0)):
        e1["windows"].append(window(f"school_1_raam_gang_west_{i}", [WEST_LINK[0], z], "z", 1.3, 1.0, 3.3))
    e1["markers"].append(hide("school_1_kast_gang_west", [WEST_LINK[0] + WEST_LINK[2] - 0.55, 6.0], 90))
    e1["markers"] += [
        hide("school_1_kast_aula_0", [24.4, 33.0], -90),
        hide("school_1_kast_aula_1", [54.1, 34.5], 90),
        hide("school_1_kast_109", [55.4, 36.8], -90),
        hide("school_1_kast_toiletten", [19.4, 19.6], -90),
    ]

    # ------------------------------------------------------------ 2e verdieping
    e2 = level(data, "tweede")
    e2["height"] = 3.9
    upper_common(e2, "school_2")
    wing(e2, "school_2", "2", 3.5)
    # zuidgevel van de gang: eerst hoge binnenramen boven de aula, verder naar buiten
    for i in range(19):
        x = 25.5 + 3.0 * i
        if x > CORR[0] + CORR[2] - 1.0:
            break
        e2["windows"].append(window(f"school_2_raam_gang_z_{i}", [x, CORR[1] + CORR[3]], "x", 1.4, 1.0, 3.3))
    e2["markers"].append(hide("school_2_kast_verbinding", [LINK[0] + LINK[2] - 0.55, 14.5], 90))

    # buiten: plein ten noorden van de lokalenvleugel, met muur, poort, fietsenstalling en auto's
    data["outside"] = {
        "street_side": "all", "margin": 22, "lamp_spacing": 18,
        "walls": [[17.0, -8.25, 98.25, -8.25], [98.25, -8.25, 98.25, 27.0]],
        "gate": {"at": [34.0, -8.25], "axis": "x", "width": 4.5, "depth": 7.0},
        "bike_shed": [40.0, -7.9, 36.0, 3.4],
        "cars": [[47.0, 10.4, 0], [52.0, 10.6, 0], [57.5, 10.4, 180], [66.0, 10.5, 0], [72.0, 10.4, 180], [88.0, 2.0, 90]],
    }

    text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    tmp = dst.with_suffix(".json.tmp")
    tmp.write_text(text, encoding="utf-8")
    tmp.replace(dst)
    print("School gezet in", dst)


if __name__ == "__main__":
    main()
