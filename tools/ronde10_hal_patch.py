"""Ronde 10 (hal, deuren, ramen, trappenhuis): kleine aanpassingen in data/building.json.

Opnieuw draaien is veilig; het script raakt alleen deze velden aan en kan na de
plattegrond-patch draaien.

- Ramen in een muur van de hal krijgen een borstwering van 1,3 m: op de foto's staat de
  vensterbank op de rand van de Delftse tegels, en de tegels lopen in de hal tot 1,3 m.
- Buitenruimtes met de trapvloer krijgen buitenklinkers: de trapvloer is nu de crème en okergele
  tegelvloer van binnen, en die hoort niet buiten bij de keldertrappen.

Gebruik: python tools/ronde10_hal_patch.py
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent / "plattegrond"))
from server import dump  # noqa: E402

PATH = pathlib.Path(__file__).resolve().parent.parent / "data" / "building.json"
HAL_SILL = 1.3


def on_wall(win, rect, tol=0.3):
    x0, z0, w, d = (float(v) for v in rect)
    x, z = float(win["at"][0]), float(win["at"][1])
    if win.get("axis", "x") == "z":
        return (abs(x - x0) < tol or abs(x - x0 - w) < tol) and z0 < z < z0 + d
    return (abs(z - z0) < tol or abs(z - z0 - d) < tol) and x0 < x < x0 + w


def main():
    data = json.loads(PATH.read_text(encoding="utf-8"))
    changed = 0
    for level in data.get("levels", []):
        halls = [r for r in level.get("rooms", []) if r.get("type") == "hall"]
        for win in level.get("windows", []):
            if int(win.get("count", 1)) != 1:
                continue
            if any(on_wall(win, h["rect"]) for h in halls) and float(win.get("sill", 1.0)) < HAL_SILL:
                win["sill"] = HAL_SILL
                changed += 1
        for room in level.get("rooms", []):
            if room.get("type") == "outdoor" and room.get("floor") == "trap_vloer":
                room["floor"] = "buiten_grond"
                changed += 1
    text = json.dumps(data, ensure_ascii=False, indent=2)
    # getallenlijsten op één regel, zoals de plattegrond-editor ze schrijft
    import re
    text = re.sub(r"\[\s+([-0-9.,\s]+?)\s+\]", lambda m: "[" + ", ".join(p.strip() for p in m.group(1).split(",")) + "]", text)
    PATH.write_text(text + "\n", encoding="utf-8")
    print(f"ronde10_hal_patch: {changed} aanpassingen")


if __name__ == "__main__":
    main()
