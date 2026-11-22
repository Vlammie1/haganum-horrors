"""Buitenkant van ronde 10 in data/building.json. Opnieuw draaien is veilig; draai het na de
plattegrond-patch van dezelfde ronde.

    python tools/ronde10_buiten_patch.py

Raakt alleen de volgende dingen aan:

- Torentje: de ruimtes van het trappenhuis met de wenteltrap aan de meisjestuin (van de kelder
  tot de 2e) krijgen "round": true en geen eigen rechte muren (open_sides). De ronde muur, de
  toren boven het dak en het koepeltje maakt scripts/building/tower_builder.gd
  (instelbaar met outside.tower).
- Meisjestuin: de tuin krijgt geen eigen muren en vloer meer (de muur van 2,6 m stond dubbel
  op de gevel van de hal en flikkerde); grind, zitblokken, haag, tuinmuren en trapjes maakt
  outside_builder.gd uit outside.garden.
- Straatkant: rechts van de poort (gezien vanaf het plein, op straat links) staan woonhuizen in
  de rooilijn, met een tuinmuur erachter (outside.houses en outside.walls). De fietsenstallingen
  schuiven daarom naar die tuinmuur.
- Hek: het hele terrein is omheind (outside.fence), alleen de poort leidt naar de straat.
- Bovenleiding van de tram en zwarte hekken rond de keldertrappen (outside.tram, outside.railings).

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

TOWER_STAIR = "school_wenteltrap_west"
GARDEN_ROOM = "ruimte_begane_grond"
ALL_SIDES = ["north", "south", "west", "east"]


def inside(rect, x, z):
    return rect[0] < x < rect[0] + rect[2] and rect[1] < z < rect[1] + rect[3]


def main() -> None:
    d = json.loads(BUILDING.read_text(encoding="utf-8"))
    backup = ROOT / "data" / ".backup" / f"voor_ronde10_buiten_{time.strftime('%Y%m%d-%H%M%S')}.json"
    backup.parent.mkdir(exist_ok=True)
    shutil.copy(BUILDING, backup)

    # --- torentje: alle trappenhuizen waar de wenteltrap doorheen loopt, worden rond
    stair = next((s for s in d["stairs"] if s.get("id") == TOWER_STAIR), None)
    if stair is None:
        stair = next((s for s in d["stairs"] if s.get("type") == "spiral" and s.get("level") == "kelder"), None)
    if stair is not None:
        rc = stair["rect"]
        cx, cz = rc[0] + rc[2] / 2, rc[1] + rc[3] / 2
        elev = {lv["id"]: lv.get("elevation", 0) for lv in d["levels"]}
        lo, hi = elev.get(stair["level"], 0), elev.get(stair["to"], 0)
        for lv in d["levels"]:
            if not (lo - 0.01 <= lv.get("elevation", 0) <= hi + 0.01):
                continue
            for room in lv["rooms"]:
                if room.get("type") == "stairwell" and inside(room["rect"], cx, cz):
                    room["round"] = True
                    room["open_sides"] = list(ALL_SIDES)
        d.setdefault("outside", {})["tower"] = {"stair": stair["id"], "radius": 2.8, "top": 20.5}

    # --- meisjestuin: geen eigen muren of vloer, de buitenbouwer maakt de tuin
    for lv in d["levels"]:
        for room in lv["rooms"]:
            if room.get("id") == GARDEN_ROOM or (room.get("type") == "outdoor" and room.get("garden")):
                room["open_sides"] = list(ALL_SIDES)
                room["floor_slab"] = False
                room["garden"] = True

    out = d.setdefault("outside", {})
    out["garden"] = {
        "room": GARDEN_ROOM,
        # het grind loopt door tot de gevel van de gang erboven (de zij-uitgang komt hier uit)
        "extra": [[-10, 1.75, 17.25, 4.75]],
        "sunken": 0.3,
        "walls": [[-14.25, 4.75, -14.25, 12.75], [-14.25, 12.75, 7.25, 12.75]],
        # doorgang in de zuidmuur naar het pad (met een trapje omhoog)
        "gaps": [[2.0, 12.75, 4.0, 12.75]],
        # midden van de groep zitblokken (de opstelling zelf staat in outside_builder.gd)
        "blocks_at": [-4.5, 7.6],
    }

    # --- straatkant: woonhuizen rechts van de poort, tuinmuur erachter
    gate = out.get("gate", {"at": [34, -8.25], "axis": "x", "width": 4.5, "depth": 7})
    gx, gz = gate["at"]
    g_half = (gate.get("width", 4.5) + 5.0) / 2
    g_depth = gate.get("depth", 7)
    east = 98.25
    back = -1.0
    out["walls"] = [
        [17, gz, gx + g_half, gz],
        [gx + g_half, gz + g_depth / 2, gx + g_half, back],
        [gx + g_half, back, east, back],
        [east, gz, east, 27],
    ]
    out["wall_doors"] = [[40.4, back, "x"]]
    out["houses"] = [{"from": [gx + g_half, gz], "to": [east, gz], "depth": 5.5, "seed": 24}]
    out["bike_shed"] = [42, back + 0.15, 34, 3.4]
    for sd in out.get("bike_sheds", []):
        if sd.get("id") == "stalling_oost":
            sd["at"] = [90, 6]

    # --- hek om het terrein: aan de straatkant vlak voor de gevel, verder op 3,5 m van het gebouw
    out["fence"] = {"offset": 3.5, "front": gz - 2.0}
    out["tram"] = {"side": "north", "pole_spacing": 24}
    # zwarte stalen hekjes rond de keldertrappen (foto 54) in plaats van de stenen balustrade
    out["railings"] = ["kelder_buiten_n", "kelder_buiten_z"]
    for lv in d["levels"]:
        for room in lv["rooms"]:
            if room.get("id") in out["railings"] and room.get("type") == "outdoor":
                room.pop("balustrade", None)

    BUILDING.write_text(dump(d), encoding="utf-8")
    print("building.json bijgewerkt; reservekopie in", backup.name)


if __name__ == "__main__":
    main()
