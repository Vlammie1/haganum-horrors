"""Tekent elke verdieping uit data/building.json als PNG in docs/plattegrond/.

Handig om de indeling te bekijken zonder de editor:
    python tools/plattegrond/render_png.py [schaal_px_per_meter] [gebouwbestand]

Alle verdiepingen krijgen dezelfde uitsnede, zodat je ze over elkaar kunt leggen.
"""
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent.parent
OUT = ROOT / "docs" / "plattegrond"
FILLS = {"classroom": "#EBD8C3", "corridor": "#E4DCC9", "hall": "#E8CEC6", "stairwell": "#DCD5CF", "exam_attic": "#EADCC0",
         "library": "#E2DDEA", "aula": "#EAD9C6", "outdoor": "#DCE5D2"}
SUBJECT_NAMES = {"nederlands": "Nederlands", "frans": "Frans", "engels": "Engels", "duits": "Duits",
                 "klassieke_talen": "Klassieke talen", "natuurkunde": "Natuurkunde", "scheikunde": "Scheikunde",
                 "economie": "Economie", "aardrijkskunde": "Aardrijkskunde", "geschiedenis": "Geschiedenis", "filosofie": "Filosofie"}
BOARD_EDGE = {"north": 0, "south": 1, "west": 2, "east": 3}
INK = "#141414"


def font(size):
    for name in ["segoeui.ttf", "arial.ttf"]:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default()


def main():
    s = float(sys.argv[1]) if len(sys.argv) > 1 else 14.0
    src = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "data" / "building.json"
    data = json.loads(src.read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    rects = [r["rect"] for lvl in data["levels"] for r in lvl.get("rooms", [])]
    for lvl in data["levels"]:
        if not lvl.get("rooms"):
            continue
        minx = min(r[0] for r in rects) - 3
        minz = min(r[1] for r in rects) - 3
        maxx = max(r[0] + r[2] for r in rects) + 3
        maxz = max(r[1] + r[3] for r in rects) + 3
        W, H = int((maxx - minx) * s), int((maxz - minz) * s)
        img = Image.new("RGB", (W, H), "#FAF4F0")
        d = ImageDraw.Draw(img)
        P = lambda x, z: ((x - minx) * s, (z - minz) * s)
        for gx in range(int(minx), int(maxx) + 1):
            d.line([P(gx, minz), P(gx, maxz)], fill="#EDE6E1" if gx % 5 else "#DCD3CD")
        for gz in range(int(minz), int(maxz) + 1):
            d.line([P(minx, gz), P(maxx, gz)], fill="#EDE6E1" if gz % 5 else "#DCD3CD")
        f1, f2 = font(max(11, int(s * 0.75))), font(max(9, int(s * 0.55)))
        for r in lvl.get("rooms", []):
            x, z, w, h = r["rect"]
            d.rectangle([P(x, z), P(x + w, z + h)], fill=FILLS.get(r.get("type"), "#EFE7DF"), outline=INK, width=2)
            title = r.get("name") or (f"{r.get('number')}" if r.get("number") else r.get("type", ""))
            cx, cz = P(x + w / 2, z + h / 2)
            d.text((cx, cz - 6), title, fill=INK, font=f1, anchor="mm")
            sub = SUBJECT_NAMES.get(r.get("subject", ""), "")
            d.text((cx, cz + 10), sub or f"{w:g} x {h:g} m", fill="#8C8681", font=f2, anchor="mm")
            if r.get("board") in BOARD_EDGE:
                x0, z0 = P(x, z)
                x1, z1 = P(x + w, z + h)
                edge = [[(x0 + 6, z0 + 5), (x1 - 6, z0 + 5)], [(x0 + 6, z1 - 5), (x1 - 6, z1 - 5)],
                        [(x0 + 5, z0 + 6), (x0 + 5, z1 - 6)], [(x1 - 5, z0 + 6), (x1 - 5, z1 - 6)]][BOARD_EDGE[r["board"]]]
                d.line(edge, fill="#2B2B2B", width=4)
        for st in data.get("stairs", []):
            if st.get("level") != lvl["id"] and st.get("to") != lvl["id"]:
                continue
            x, z, w, h = st["rect"]
            d.rectangle([P(x, z), P(x + w, z + h)], fill="#FFFCFA", outline=INK, width=2)
            label = ("Wenteltrap" if st["type"] == "spiral" else "Grote trap") + f" {st.get('level')} > {st.get('to')}"
            d.text(P(x + w / 2, z + h / 2), label, fill=INK, font=f2, anchor="mm")
        for wi in lvl.get("windows", []):
            x, z = wi["at"]; w = wi.get("width", 1.3)
            a, b = ((x - w / 2, z), (x + w / 2, z)) if wi.get("axis", "x") == "x" else ((x, z - w / 2), (x, z + w / 2))
            d.line([P(*a), P(*b)], fill="#6E8FB3", width=5)
        for dr in lvl.get("doors", []):
            x, z = dr["at"]; w = dr.get("width", 1)
            a, b = ((x - w / 2, z), (x + w / 2, z)) if dr.get("axis", "x") == "x" else ((x, z - w / 2), (x, z + w / 2))
            d.line([P(*a), P(*b)], fill="#F42D05" if dr.get("kickable") else "#2F8F4E", width=6)
            if dr.get("label") and dr["label"] != "Deur":
                d.text(P(x, z - 0.6), dr["label"], fill=INK, font=f2, anchor="mm")
        for m in lvl.get("markers", []):
            x, z = m["at"]
            cx, cz = P(x, z)
            d.ellipse([cx - 6, cz - 6, cx + 6, cz + 6], fill="#C9A17B", outline=INK)
            txt = m.get("label") or m.get("text") or m.get("type")
            d.text((cx + 9, cz), txt, fill=INK, font=f2, anchor="lm")
        path = OUT / f"plan_{lvl['id']}.png"
        img.save(path)
        print(path)


if __name__ == "__main__":
    main()
