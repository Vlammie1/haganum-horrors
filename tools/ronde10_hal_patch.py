"""Ronde 10 (hal, deuren, ramen, trappenhuis): kleine aanpassingen in data/building.json.

Opnieuw draaien is veilig; het script raakt alleen deze velden aan en kan na de
plattegrond-patch draaien.

- Ramen in een muur van de hal krijgen een borstwering van 1,3 m: op de foto's staat de
  vensterbank op de rand van de Delftse tegels, en de tegels lopen in de hal tot 1,3 m.
- Ramen in de hal worden ongeveer 2 m breed, zoals op foto 48. Per stuk muur tussen deuren
  (en het tochtportaal om de hoofdingang) komen zoveel ramen van 2 m als er passen, maar nooit
  meer dan er al zaten, gelijk verdeeld met minstens 0,6 m muur ertussen.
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
HAL_WIDTH = 2.0
PIER = 0.6
WALL_T = 0.25
PORTAL_HALF = 1.25   # halve breedte van het tochtportaal plus wat ruimte


def on_wall(item, rect, tol=0.3):
    x0, z0, w, d = (float(v) for v in rect)
    x, z = float(item["at"][0]), float(item["at"][1])
    if item.get("axis", "x") == "z":
        return (abs(x - x0) < tol or abs(x - x0 - w) < tol) and z0 < z < z0 + d
    return (abs(z - z0) < tol or abs(z - z0 - d) < tol) and x0 < x < x0 + w


def walls(rect):
    """De vier muren als (as, vaste coördinaat, begin, eind)."""
    x0, z0, w, d = (float(v) for v in rect)
    return [("x", z0, x0, x0 + w), ("x", z0 + d, x0, x0 + w), ("z", x0, z0, z0 + d), ("z", x0 + w, z0, z0 + d)]


def along(item, axis):
    return float(item["at"][0] if axis == "x" else item["at"][1])


def on_line(item, axis, line, a0, a1):
    if item.get("axis", "x") != axis:
        return False
    x, z = float(item["at"][0]), float(item["at"][1])
    across = z if axis == "x" else x
    return abs(across - line) < 0.3 and a0 < along(item, axis) < a1


def widen_hall_windows(level, hall):
    changed = 0
    for axis, line, a0, a1 in walls(hall["rect"]):
        wins = [w for w in level.get("windows", []) if int(w.get("count", 1)) == 1 and on_line(w, axis, line, a0, a1)]
        if not wins:
            continue
        blocked = []
        for d in level.get("doors", []):
            if on_line(d, axis, line, a0, a1):
                c = along(d, axis)
                half = PORTAL_HALF if d.get("exit") else float(d.get("width", 1.0)) * 0.5 + 0.25
                blocked.append((c - half, c + half))
        blocked.sort()
        free = []
        cur = a0 + WALL_T + 0.2
        for b0, b1 in blocked:
            if b0 > cur:
                free.append((cur, b0))
            cur = max(cur, b1)
        if a1 - WALL_T - 0.2 > cur:
            free.append((cur, a1 - WALL_T - 0.2))
        keep = []
        for s0, s1 in free:
            inside = sorted((w for w in wins if s0 <= along(w, axis) <= s1), key=lambda w: along(w, axis))
            if not inside:
                continue
            fit = int((s1 - s0 + PIER) // (HAL_WIDTH + PIER))
            n = min(len(inside), fit)
            for i in range(n):
                w = inside[i]
                c = round(s0 + (s1 - s0) * (i + 0.5) / n, 2)
                at = [c, float(w["at"][1])] if axis == "x" else [float(w["at"][0]), c]
                if w.get("at") != at or float(w.get("width", 0)) != HAL_WIDTH:
                    w["at"] = at
                    w["width"] = HAL_WIDTH
                    changed += 1
                keep.append(w)
        for w in wins:
            if w not in keep:
                level["windows"].remove(w)
                changed += 1
    return changed


def main():
    data = json.loads(PATH.read_text(encoding="utf-8"))
    changed = 0
    for level in data.get("levels", []):
        halls = [r for r in level.get("rooms", []) if r.get("type") == "hall"]
        for hall in halls:
            changed += widen_hall_windows(level, hall)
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
    PATH.write_text(dump(data), encoding="utf-8")
    print(f"ronde10_hal_patch: {changed} aanpassingen")


if __name__ == "__main__":
    main()
