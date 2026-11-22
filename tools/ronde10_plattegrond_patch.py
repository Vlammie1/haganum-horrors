"""Plattegrond naar de foto's en aanwijzingen van ronde 10. Opnieuw draaien is veilig.

    python tools/ronde10_plattegrond_patch.py

Alles wat dit script toevoegt heeft een id met `r10_`; bestaande ruimtes en deuren krijgen
vaste waarden, dus een tweede keer draaien verandert niets meer.

- Aula (foto 63 tot 66, schets 90): dieper (13,5 m), zonder podium. Het balkon loopt als strook
  over de hele breedte langs de achterkant; de kantine zit eronder, open naar de aula. Rechts
  op het balkon, tegen de achtermuur, daalt de trap naar de aulavloer. Het stuk kelder naast
  het trappenhuis (waar de kantine doorliep) is nu een gang. De oude gevel is de noordmuur
  (`facade`), met de deur in het midden en ramen van de docentenkamer erin.
- Gymzaal (foto 70 tot 72): op kelderniveau, 21 x 11,5 m en 7,5 m hoog. Achter de deur in de
  korte kant gaat de trap naar links omhoog; links in die muur hoog drie ramen op de hoogte van
  de begane grond. Lichtstraat hoog in de lange noordmuur.
- Westvleugel naar de schets: vanaf de grote trap (begane grond) een gang naar links, aan het
  eind het muzieklokaal (buitendeur), eronder de docentenkamer met twee spreekkamers. Boven de
  gang een hoog blok met langs de noordmuur een trap naar de 1e (opstap west, boven oost) en
  een vrij stuk vloer met een vide erboven. Boven een overloop met het tekenlokaal (boven muziek, kap met
  spanten) en het dramalokaal (boven docentenkamer en spreekkamers, zwarte deur).
- De lerarenkamer verhuist naar de westvleugel; de oude plek wordt de conciërge.
- 1e verdieping (foto 01, 86 tot 88): de overloop van de grote trap is vrije ruimte met een
  tegelvloer; de dubbele deur wordt een boog naar de gang met 107 en 108, de opening oost een
  boog van dezelfde maat, en naar links een boog de westvleugel in.
- Frans 008: glazen deur met glazen zijpaneel naar de bankjesruimte.
- 108 is ook scheikunde (foto 39).
- Buitenkant: de examenzolder steekt niet meer uit boven de meisjestuin, onder de toren een
  technische ruimte, de hoofdingang ruim 3 m hoog, ramen aan de straatkant van de begane grond.
- Mediatheek (foto 43 tot 46): 20 x 12 m met glazen pui; ernaast een gang, de sfinxkamer,
  een studiecel en een studieruimte achter glas.

Schrijft het bestand in het formaat van de plattegrond-editor (getallenlijsten op één regel).
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILDING = ROOT / "data" / "building.json"
sys.path.insert(0, str(ROOT / "tools" / "plattegrond"))
from server import dump  # noqa: E402

ALLE_SLEUTELS = ["sleutel_begane_grond", "sleutel_eerste", "sleutel_tweede", "sleutel_kelder"]
FLAT = {"type": "flat", "material": "plafond"}


def level(d: dict, lid: str) -> dict:
    return next(lv for lv in d["levels"] if lv["id"] == lid)


def find_room(d: dict, rid: str):
    for lv in d["levels"]:
        for r in lv["rooms"]:
            if r["id"] == rid:
                return lv, r
    return None, None


def room(rid, typ, rect, wall="gang_muur", floor="gang_vloer", **extra) -> dict:
    r = {"id": rid, "type": typ, "rect": rect, "wall": wall, "floor": floor, "ceiling": dict(FLAT)}
    r.update(extra)
    return r


def door(did, at, axis, width=1.0, label="Deur", **extra) -> dict:
    o = {"id": did, "label": label, "at": at, "axis": axis, "width": width, "locked": False}
    o.update(extra)
    return o


def window(wid, at, axis, width, sill, top) -> dict:
    return {"id": wid, "at": at, "axis": axis, "width": width, "sill": sill, "top": top}


def strip_r10(lv: dict) -> None:
    for key in ("rooms", "doors", "windows", "markers"):
        lv[key] = [o for o in lv.get(key, []) if not str(o.get("id", "")).startswith("r10_")]


def aula(d: dict) -> None:
    """Naar de foto's 63 tot 66 en de schets 90: het balkon loopt als strook over de hele breedte
    langs de achterkant (oost), de kantine zit eronder met de open kant naar de aula. Rechts op
    het balkon (zuid), tegen de achtermuur, daalt de trap van het balkon naar de aulavloer."""
    kelder = level(d, "kelder")
    bg = level(d, "begane_grond")
    _, a = find_room(d, "kelder_aula")
    a["rect"] = [-1.5, 26.25, 20.25, 13.5]
    # de oude bakstenen gevel is de noordmuur (aanwijzing voor de inrichting)
    a["facade"] = "north"
    # baksteen aan: de inrichting bouwt de oude gevel met raampjes en bustes (foto 66)
    a.pop("brick", None)
    _, k = find_room(d, "kelder_kantine")
    k["rect"] = [18.75, 26.25, 5, 13.5]
    k["open_sides"] = ["west"]
    # waar de kantine eerst doorliep naast het trappenhuis: een gang tussen kluisjes en trap
    kelder["rooms"].append(room("r10_kelder_gang", "corridor", [18.75, 18.75, 5, 7.5], name="Gang naar de aula"))
    for o in kelder["doors"]:
        # de deur in het midden van de oude gevel (foto 66, 09)
        if o.get("id") == "deur_kelder_3":
            o["at"] = [6.4, 26.25]
            o["width"] = 1.4
    kelder["doors"] += [
        # tweede ingang vanuit het trappenhuis, vlak bij het balkon
        door("r10_deur_trap_aula", [17.2, 26.25], "x", 1.8, double=True),
        # ramen van de docentenkamer in de oude gevel (de kelderhelft van de aulamuur)
        window("r10_raam_gevel_0", [1.5, 26.25], "x", 1.4, 5.2, 7.0),
        window("r10_raam_gevel_1", [4.5, 26.25], "x", 1.4, 5.2, 7.0),
    ]
    for m in kelder["markers"]:
        if m["id"] == "kelder_sleutel":
            m["at"] = [20.2, 33.6]
        if m["id"] == "kelder_kast_kantine":
            m["at"] = [23.2, 28.5]

    # balkon: noordstuk over de volle diepte, zuidstuk naast het trapgat tegen de achtermuur
    _, b = find_room(d, "kelder_balkon")
    b["rect"] = [18.75, 26.25, 5, 5.2]
    b["open_sides"] = ["west", "south"]
    b["balustrade"] = ["west"]
    b.pop("balustrade_gaps", None)
    bg["rooms"] += [
        room("r10_balkon_zuid", "corridor", [18.75, 31.45, 3.4, 8.3], name="Balkon",
             open_sides=["west", "north", "east"], balustrade=["west", "east"]),
        room("r10_balkon_trapgat", "stairwell", [22.15, 31.45, 1.6, 8.3], "gang_muur", "gang_vloer",
             open_sides=["west", "north"], furnish=False),
    ]
    for st in d["stairs"]:
        if st["id"] == "aula_trap_balkon":
            st.clear()
            st.update({
                "id": "aula_trap_balkon", "type": "straight", "level": "kelder", "to": "begane_grond",
                "rect": [22.15, 31.45, 1.6, 8.15], "start": "south", "balustrade": True,
                "label": "Trap van het balkon naar de aula",
            })


def gymzaal(d: dict) -> None:
    """Naar de foto's 70 tot 72: een zaal van 21 x 11,5 m op kelderniveau, 7,5 m hoog. In de korte
    westmuur rechts de deur, links hoog drie ramen op de hoogte van de begane grond. Achter de
    muur gaat de trap vanaf de deur naar links omhoog; boven kijk je door de ramen de zaal in.
    Lichtstraat hoog in de lange noordmuur."""
    kelder = level(d, "kelder")
    bg = level(d, "begane_grond")
    lv, g = find_room(d, "ruimte_begane_grond_5")
    lv["rooms"].remove(g)
    g["rect"] = [84.5, 27, 21, 11.5]
    g["height"] = 7.5
    kelder["rooms"].append(g)
    kelder["rooms"].append(room("r10_gym_trappenhuis", "stairwell", [82.5, 27, 2, 10], "trap_muur", "trap_vloer",
                                name="Trap gymzaal", height=3.9, furnish=False))
    kelder["doors"].append(door("r10_deur_gymzaal", [84.5, 28.25], "z", 1.8, "Gymzaal", double=True))
    for i, z in enumerate([33.6, 34.8, 36.0]):
        kelder["windows"].append(window(f"r10_raam_gym_hoog_{i}", [84.5, z], "z", 0.8, 5.6, 6.5))
    # lichtstraat; geen raam waar de tuinmuur (x = 98,25) tegen de zaal aan komt
    for i, x in enumerate([86.0, 88.9, 91.8, 94.7, 100.5, 103.4]):
        kelder["windows"].append(window(f"r10_raam_gym_licht_{i}", [x, 27], "x", 2.6, 5.6, 7.1))

    bg["rooms"] = [r for r in bg["rooms"] if r["id"] != "ruimte_begane_grond_5"]
    bg["rooms"] += [
        room("r10_gym_berging", "storage", [82.5, 27, 2, 2.5], "lokaal_muur", "lokaal_vloer", name="Berging", furnish=False),
        room("r10_gym_trapgat", "stairwell", [82.5, 29.5, 2, 7.5], "trap_muur", "trap_vloer", furnish=False),
    ]
    _, gang = find_room(d, "gang_begane_grond_5")
    gang["rect"] = [80.5, 27, 2, 10.25]
    _, wc = find_room(d, "ruimte_begane_grond_10")
    wc["rect"] = [77.5, 35.5, 3, 1.75]
    bg["doors"] = [o for o in bg["doors"] if o.get("id") != "school_0_deur_gymzaal"]
    for o in bg["doors"]:
        if o.get("id") == "school_0_deur_wc":
            o["at"] = [80.5, 36.4]
            o["axis"] = "z"
            o["width"] = 0.9
    bg["doors"] += [
        door("r10_deur_gym_berging", [82.5, 28.25], "z", 0.9),
        door("r10_opening_gymtrap", [82.5, 36.4], "z", 1.0, "", height=2.6, opening=True),
    ]
    # dezelfde drie ramen in de muur van het trapgat op de begane grond (die muur is van die ruimte)
    for i, z in enumerate([33.6, 34.8, 36.0]):
        bg["windows"].append(window(f"r10_raam_gym_trap_{i}", [84.5, z], "z", 0.8, 1.6, 2.5))
    # de twee smalle ramen in de oude gymzaalmuur vervallen
    bg["windows"] = [w for w in bg["windows"] if not (abs(w["at"][0] - 82.5) < 0.01 and 33 < w["at"][1] < 35.5)]
    for m in bg["markers"]:
        if m["id"] == "school_0_kast_gym":
            m["at"] = [81.95, 32.6]

    d["stairs"].append({
        "id": "r10_trap_gymzaal", "type": "straight", "level": "kelder", "to": "begane_grond",
        "rect": [82.5, 29.5, 2, 7.5], "start": "north", "top_landing": 1.2, "label": "Trap naar de gymzaal",
    })


def westvleugel(d: dict) -> None:
    bg = level(d, "begane_grond")
    een = level(d, "eerste")
    alle = {"locked": True, "exit": True, "keys": ALLE_SLEUTELS, "locked_message": "Op slot. Je hebt alle sleutels nodig."}

    # de lerarenkamer verhuist; op de oude plek (naast de rector) komt de conciërge
    _, lk = find_room(d, "ruimte_begane_grond_2")
    lk["rect"] = [-3.25, 19.25, 10.5, 7]
    lk["name"] = "Docentenkamer"
    bg["rooms"] += [
        room("r10_concierge", "office", [-21.25, -8.25, 11.25, 13], "lokaal_muur", "lokaal_vloer", name="Conciërge"),
        # schets 89: het blok boven de gang heeft de trap langs de noordmuur en daartussen een vrij
        # stuk vloer. Boven dat vrije stuk is een vide; de overloop loopt boven de gang terug.
        room("r10_gang_west_trap", "corridor", [-6.75, 12.75, 10.5, 4.0], name="Gang muzieklokaal",
             height=4.6, ceiling={"type": "none"}, open_sides=["south", "east"]),
        room("r10_gang_west_oost", "corridor", [3.75, 12.75, 3.5, 4.0], name="Gang muzieklokaal",
             open_sides=["south", "west"]),
        room("r10_gang_west", "corridor", [-6.75, 16.75, 14, 2.5], name="Gang muzieklokaal", open_sides=["north"]),
        room("r10_muzieklokaal", "classroom", [-15.75, 12.75, 9, 13.5], "lokaal_muur", "lokaal_vloer",
             name="Muzieklokaal", subject="muziek"),
        room("r10_spreekkamer_1", "meeting_room", [-6.75, 19.25, 3.5, 3.5], "lokaal_muur", "lokaal_vloer", name="Spreekkamer"),
        room("r10_spreekkamer_2", "meeting_room", [-6.75, 22.75, 3.5, 3.5], "lokaal_muur", "lokaal_vloer", name="Spreekkamer"),
    ]
    creme = {"style": "glas_2x2"}
    bg["doors"] += [
        door("r10_boog_gang_west", [7.25, 17.25], "z", 2.4, "", height=3.0, opening=True),
        door("r10_deur_muzieklokaal", [-6.75, 18.0], "z", 1.0, **creme),
        door("r10_deur_muziek_buiten", [-15.75, 24.0], "z", 1.0, "Deur naar buiten", swing=-1, **alle),
        door("r10_deur_docentenkamer", [5.6, 19.25], "x", 1.0, **creme),
        door("r10_deur_spreekkamer_1", [-3.25, 21.0], "z", 0.9, **creme),
        door("r10_deur_spreekkamer_2", [-3.25, 24.5], "z", 0.9, **creme),
    ]
    bg["windows"] += [
        window("r10_raam_muziek_w0", [-15.75, 15.0], "z", 1.2, 2.0, 3.6),
        window("r10_raam_muziek_w1", [-15.75, 17.6], "z", 1.2, 2.0, 3.6),
        window("r10_raam_muziek_w2", [-15.75, 20.2], "z", 1.2, 2.0, 3.6),
        window("r10_raam_muziek_z0", [-13.5, 26.25], "x", 1.4, 2.0, 3.6),
        window("r10_raam_muziek_z1", [-10.5, 26.25], "x", 1.4, 2.0, 3.6),
        window("r10_raam_muziek_z2", [-8.0, 26.25], "x", 1.4, 2.0, 3.6),
        window("r10_raam_spreekkamer", [-5.0, 26.25], "x", 1.2, 1.0, 3.2),
        window("r10_raam_docenten_buiten", [-2.4, 26.25], "x", 1.2, 1.0, 3.2),
        # ramen in de oude gevel: de docentenkamer kijkt de aula in
        window("r10_raam_docenten_aula_0", [1.5, 26.25], "x", 1.4, 1.2, 3.0),
        window("r10_raam_docenten_aula_1", [4.5, 26.25], "x", 1.4, 1.2, 3.0),
    ]
    # twee kasten om in te kruipen, tegen de lange muren van de docentenkamer
    bg["markers"] += [
        {"id": "r10_kast_docentenkamer_n", "type": "verstopplek", "at": [2.0, 19.75], "yaw": 180},
        {"id": "r10_kast_docentenkamer_z", "type": "verstopplek", "at": [3.0, 25.75], "yaw": 0},
    ]
    d["stairs"].append({
        "id": "r10_trap_west", "type": "straight", "level": "begane_grond", "to": "eerste",
        # opstappen aan de westkant bij het muzieklokaal, boven uitkomen aan de oostkant; de trap
        # staat in de hoge gang met vide, dus geen gaten in vloer of plafond
        "rect": [-6.25, 12.9, 10.0, 1.7], "start": "west", "balustrade": "right", "top_landing": 1.0, "holes": False,
        "label": "Trap naar tekenen en drama",
    })

    een["rooms"] += [
        # vide boven trap en vrij stuk: muren en plafond, geen vloer
        room("r10_vide_west", "stairwell", [-6.75, 12.75, 10.5, 4.0], name="Vide", open_sides=["south", "east"],
             floor_slab=False, furnish=False),
        room("r10_overloop_kop", "corridor", [3.75, 12.75, 3.5, 4.0], name="Overloop", open_sides=["south", "west"],
             balustrade=["west"], balustrade_gaps={"west": [[12.75, 14.6]]}),
        room("r10_overloop", "corridor", [-6.75, 16.75, 14, 2.5], name="Overloop", open_sides=["north"],
             balustrade=["north"], balustrade_gaps={"north": [[3.75, 7.25]]}),
        room("r10_tekenlokaal", "classroom", [-15.75, 12.75, 8.1, 13.5], "lokaal_muur", "lokaal_vloer",
             name="Tekenlokaal", subject="tekenen"),
        # dikke muur tussen tekenlokaal en overloop: de dakgoot van de kap (0,6 m overstek) valt
        # erin weg in plaats van in de overloop en het dramalokaal te steken; in het midden een doorgang
        room("r10_teken_spouw_n", "stairwell", [-7.65, 12.75, 0.9, 4.45], "lokaal_muur", "lokaal_vloer", furnish=False),
        room("r10_teken_doorgang", "room", [-7.65, 17.2, 0.9, 1.6], "lokaal_muur", "lokaal_vloer", furnish=False),
        room("r10_teken_spouw_z", "stairwell", [-7.65, 18.8, 0.9, 7.45], "lokaal_muur", "lokaal_vloer", furnish=False),
        room("r10_dramalokaal", "classroom", [-6.75, 19.25, 14, 7], "lokaal_muur", "lokaal_vloer",
             name="Dramalokaal", subject="drama"),
    ]
    _, tek = find_room(d, "r10_tekenlokaal")
    # zolderachtig: kap met witte spanten, nok in de lengte van het lokaal
    tek["ceiling"] = {"type": "pitched", "material": "plafond", "ridge_axis": "z", "knee_height": 2.8,
                      "ridge_height": 5.8, "beams": True, "beam_spacing": 2.7, "tie_height": 0.6}
    een["doors"] += [
        door("r10_deur_tekenlokaal", [-7.65, 18.0], "z", 1.0, **creme),
        door("r10_opening_doorgang_teken", [-6.75, 18.0], "z", 1.0, "", height=2.2, opening=True),
        # vanaf de overloop van de grote trap naar links de westvleugel in (foto 88)
        door("r10_boog_overloop_westvleugel", [7.25, 14.8], "z", 1.6, "", height=3.0, opening=True),
        door("r10_deur_dramalokaal", [-4.5, 19.25], "x", 1.0, material="spot_zwart", style="zwart"),
    ]
    een["windows"] += [
        window("r10_raam_teken_z0", [-13.0, 26.25], "x", 1.6, 0.9, 3.6),
        window("r10_raam_teken_z1", [-9.6, 26.25], "x", 1.6, 0.9, 3.6),
        window("r10_raam_teken_n0", [-11.7, 12.75], "x", 2.0, 1.0, 3.8),
        window("r10_raam_drama_0", [-4.0, 26.25], "x", 1.4, 1.0, 3.0),
        window("r10_raam_drama_1", [0.5, 26.25], "x", 1.4, 1.0, 3.0),
        window("r10_raam_drama_2", [5.0, 26.25], "x", 1.4, 1.0, 3.0),
    ]


def eerste_overloop(d: dict) -> None:
    een = level(d, "eerste")
    # geen deur vlak bij de trap: een boog naar de gang met 107 en 108 (foto 86)
    een["doors"] = [o for o in een["doors"] if o.get("id") not in ("v1_deur_tweede", "v1_deur_tweede_2")]
    een["doors"].append(door("r10_boog_overloop_west", [8.75, 12.75], "x", 2.4, "", height=3.0, opening=True))
    # de opening naar de korte gang oost wordt een boog van dezelfde maat (foto 86)
    for o in een["doors"]:
        if o.get("id") == "v1_school_2_opening_noord":
            o["width"] = 2.4
            o["height"] = 3.0
    # de vloer van de overloop is van crème en oker tegels, zoals de gang (foto 86 tot 88)
    _, portaal = find_room(d, "route_trapportaal_1")
    portaal["floor"] = "gang_vloer"
    for m in een["markers"]:
        # het beeld stond in de nieuwe boog naar de westvleugel
        if m["id"] == "v1_beeld_tweede":
            m["at"] = [18.2, 16.3]
    een["markers"].append({"id": "r10_notitie_muurschildering", "type": "notitie", "at": [14.5, 13.3],
                           "text": "Muurschildering met Griekse tekst eronder (foto 01, 88)"})


def mediatheek(d: dict) -> None:
    """Naar de foto's 43 tot 46: 20 x 12 m, met de glazen pui naar buiten (zuid) en de oude
    bakstenen gevel als binnenmuur (noord, naar de gang). In het vrijgekomen oostelijke deel een
    gang naar de bankjesruimte, een glazen kamer met de sfinx (foto 44 rechts), een studiecel en
    een studieruimte achter glas (foto 45 links)."""
    bg = level(d, "begane_grond")
    _, m = find_room(d, "ruimte_begane_grond_4")
    m["rect"] = [23.75, 23.75, 20, 12]
    m["facade"] = "north"
    bg["rooms"] += [
        room("r10_gang_mediatheek", "corridor", [43.75, 23.75, 11, 2.5], name="Gang mediatheek"),
        room("r10_sfinxkamer", "showcase", [43.75, 26.25, 3.5, 3.5], "lokaal_muur", "lokaal_vloer",
             name="Sfinx", furnish=False),
        room("r10_studiecel", "meeting_room", [43.75, 29.75, 3.5, 6], "lokaal_muur", "lokaal_vloer", name="Studiecel"),
        room("r10_studieruimte", "classroom", [47.25, 26.25, 7.5, 9.5], "lokaal_muur", "lokaal_vloer",
             name="Studieruimte", board="east"),
    ]
    bg["doors"] += [
        door("r10_opening_gang_mediatheek", [43.75, 25.0], "z", 1.6, "", height=2.6, opening=True),
        door("r10_deur_sfinxkamer", [45.5, 26.25], "x", 0.9, style="glas"),
        door("r10_deur_studiecel", [43.75, 30.6], "z", 0.9, style="glas"),
        door("r10_deur_studieruimte", [50.5, 26.25], "x", 1.0, style="glas"),
    ]
    bg["windows"] += [
        # glaswand van de sfinxkamer en de studiecel naar de mediatheek
        window("r10_glaswand_sfinx", [43.75, 28.0], "z", 2.6, 0.3, 2.7),
        window("r10_glaswand_studiecel", [43.75, 33.2], "z", 2.4, 0.9, 2.7),
        # ramen in de oude gevel tussen gang en mediatheek (foto 43, 44)
        window("r10_raam_oude_gevel_0", [34.0, 23.75], "x", 1.4, 1.8, 3.6),
        window("r10_raam_oude_gevel_1", [39.5, 23.75], "x", 1.4, 1.8, 3.6),
    ]
    # glazen pui: brede ruiten met smalle stijlen, van laag tot bijna aan het plafond
    for w in bg["windows"]:
        if w.get("id", "").startswith("school_0_raam_mediatheek_"):
            i = int(w["id"].rsplit("_", 1)[1])
            if i <= 6:
                w["width"] = 2.4
                w["sill"] = 0.45
                w["top"] = 4.0
    # twee lampen hingen precies op de nieuwe oostmuur
    for l in bg["lights"]:
        if l["at"][0] in (43.5, 41.5) and l["at"][1] in (27, 32.5):
            l["at"][0] = 41.5


def frans_en_scheikunde(d: dict) -> None:
    bg = level(d, "begane_grond")
    for o in bg["doors"]:
        if o.get("id") == "deur_begane_grond_19":
            o["style"] = "glas"
    # glazen zijpaneel naast de glazen deur (foto 67)
    bg["windows"].append(window("r10_glaswand_008", [66.05, 30.25], "x", 1.3, 0.1, 2.15))
    _, r108 = find_room(d, "v1_lokaal_207_2")
    r108["subject"] = "scheikunde"


def gevels_en_overstekken(d: dict) -> None:
    """Bevindingen van de buitenkant: niets mag zweven, en de straatkant heeft ramen."""
    bg = level(d, "begane_grond")
    zolder = level(d, "zolder")
    # de examenzolder stak 3 m uit boven de meisjestuin (zwevend metselwerk eronder); hij begint
    # nu boven de westvleugel. Knieschot iets hoger, zodat de deuren in de kopgevels blijven passen.
    _, z = find_room(d, "examenzolder")
    z["rect"] = [0, 12.75, 22, 8]
    z["ceiling"]["knee_height"] = 1.5
    _, berg = find_room(d, "route_berging_zolder")
    berg["rect"] = [-4, 12.75, 4, 4]
    for l in zolder["lights"]:
        l["at"][1] = 16.75
    # onder de toiletten van de 1e (en de toren erboven) een dichte technische ruimte naast de
    # keldertrap, zodat de toren niet boven de binnenplaats zweeft
    bg["rooms"].append(room("r10_schacht_toren", "stairwell", [22, 12.75, 6, 2.0], "lokaal_muur", "lokaal_vloer",
                            name="Technische ruimte", furnish=False))
    # hoofdingang: groene dubbele deur van ruim 3 m hoog (foto 51)
    for o in bg["doors"]:
        if o.get("id") == "deur_begane_grond":
            o["width"] = 1.6
            o["height"] = 3.2
            o["double"] = True
    # ramen aan de straatkant van rector, bestuurders, administratie en conciërge (foto 24)
    for i, x in enumerate([-18.5, -13.5, -7.9, -3.6, 0.9, 4.6, 9.0, 12.75, 16.0]):
        bg["windows"].append(window(f"r10_raam_straat_{i}", [x, -8.25], "x", 1.4, 1.0, 3.4))
    for i, zz in enumerate([-5.0, -1.0]):
        bg["windows"].append(window(f"r10_raam_concierge_w{i}", [-21.25, zz], "z", 1.4, 1.0, 3.4))


def main() -> None:
    d = json.loads(BUILDING.read_text(encoding="utf-8"))
    for lv in d["levels"]:
        strip_r10(lv)
    d["stairs"] = [s for s in d["stairs"] if not s["id"].startswith("r10_")]
    # een eerdere run heeft de gymzaal al verplaatst: terug naar de begane grond, dan opnieuw
    lv, g = find_room(d, "ruimte_begane_grond_5")
    if lv["id"] != "begane_grond":
        lv["rooms"].remove(g)
        level(d, "begane_grond")["rooms"].append(g)
    aula(d)
    gymzaal(d)
    westvleugel(d)
    eerste_overloop(d)
    frans_en_scheikunde(d)
    mediatheek(d)
    gevels_en_overstekken(d)
    BUILDING.write_text(dump(d), encoding="utf-8")
    print("building.json bijgewerkt (ronde 10)")


if __name__ == "__main__":
    main()
