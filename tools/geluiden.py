"""Maakt tools/geluiden.html: alle geluidsbestanden van het spel om los te beluisteren.

    python tools/geluiden.py          maakt de pagina en opent hem in de browser

De pagina wordt elke keer opnieuw gemaakt, zodat nieuwe geluiden er vanzelf in staan.
Brom en zoem worden in het spel zelf berekend (scripts/world/sfx.gd) en staan daarom niet
in deze lijst.
"""
import html
import sys
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOUNDS = ROOT / "assets" / "sounds"
OUT = ROOT / "tools" / "geluiden.html"

# groepen in volgorde; elk bestand valt in de eerste groep waarvan het voorvoegsel past
GROUPS = [
    ("Monster", ["monster_"]),
    ("Docenten", ["docent_"]),
    ("Opnames (bronmateriaal)", ["opnames/"]),
    ("Muziek", ["muziek_"]),
    ("Hulpmiddelen", ["radar_", "wekker_", "blikje"]),
    ("Je eigen lichaam", ["hart", "adem_"]),
    ("Weer bij open ramen", ["regen", "wind", "druppel_"]),
    ("Voetstappen", ["kenney/footstep"]),
    ("Deuren en kraken", ["kenney/door", "kenney/creak", "kenney/metal"]),
    ("Klappen en breken", ["kenney/impact"]),
    ("Overig", [""]),
]


def nice(rel: str) -> str:
    name = rel.split("/")[-1].rsplit(".", 1)[0]
    return name.replace("_", " ")


def main() -> None:
    files = sorted(
        p.relative_to(SOUNDS).as_posix()
        for p in SOUNDS.rglob("*")
        if p.suffix.lower() in (".wav", ".ogg", ".mp3")
    )
    groups: dict[str, list[str]] = {g: [] for g, _ in GROUPS}
    for f in files:
        for g, prefixes in GROUPS:
            if any(f.startswith(px) for px in prefixes):
                groups[g].append(f)
                break

    sections = []
    for g, items in groups.items():
        if not items:
            continue
        rows = "\n".join(
            f'<button class="row" data-src="../assets/sounds/{html.escape(f)}">'
            f'<span class="play"></span><span class="name">{html.escape(nice(f))}</span>'
            f'<span class="bar"><span></span></span></button>'
            for f in items
        )
        sections.append(f'<section><h2>{html.escape(g)} <small>{len(items)}</small></h2><div class="list">{rows}</div></section>')

    page = f"""<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<title>Haganum's Horrors: geluiden</title>
<style>
@font-face {{ font-family: "Special Elite"; src: url("../assets/fonts/SpecialElite-Regular.ttf"); }}
:root {{
  --page: #0e0d0c; --card: #181614; --fill: rgba(236, 226, 210, 0.05);
  --text: #ece2d2; --muted: #8d8478; --accent: #b3261e;
}}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: var(--page); color: var(--text); font: 15px/1.4 system-ui, sans-serif; }}
main {{ max-width: 760px; margin: 0 auto; padding: 48px 20px 80px; }}
h1 {{ font: 44px/1.05 "Special Elite", serif; margin: 0 0 8px; letter-spacing: 0.5px; }}
p.lead {{ color: var(--muted); margin: 0 0 36px; }}
kbd {{ font: 12px system-ui; padding: 2px 7px; border-radius: 6px; background: var(--fill); }}
section {{ margin-bottom: 28px; }}
h2 {{ font: 20px "Special Elite", serif; margin: 0 0 10px; }}
h2 small {{ font: 13px system-ui; color: var(--muted); margin-left: 6px; }}
.list {{ background: var(--card); border-radius: 15px; padding: 6px; }}
.row {{ all: unset; box-sizing: border-box; display: grid; grid-template-columns: 30px 1fr 140px; align-items: center; gap: 12px;
  width: 100%; padding: 8px 10px; border-radius: 11px; cursor: pointer; }}
.row:hover, .row:focus-visible {{ background: var(--fill); }}
.play {{ width: 30px; height: 30px; border-radius: 50%; background: var(--fill); position: relative; }}
.play::after {{ content: ""; position: absolute; left: 11px; top: 9px; border-left: 10px solid var(--text);
  border-top: 6px solid transparent; border-bottom: 6px solid transparent; }}
.row.on .play {{ background: var(--accent); }}
.row.on .play::after {{ left: 10px; top: 10px; width: 10px; height: 10px; border: 0; background: var(--text); border-radius: 2px; }}
.name {{ white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}
.bar {{ height: 4px; border-radius: 4px; background: var(--fill); overflow: hidden; }}
.bar span {{ display: block; height: 100%; width: 0; background: var(--accent); }}
</style>
</head>
<body>
<main>
<h1>Haganum's Horrors</h1>
<p class="lead">Alle geluiden van het spel. Klik om af te spelen, nog een keer om te stoppen. <kbd>Spatie</kbd> stopt alles.
Hartslag en brom worden in het spel berekend en staan hier niet bij.</p>
{"".join(sections)}
</main>
<script>
let audio = null, row = null;
function stop() {{
  if (audio) {{ audio.pause(); audio = null; }}
  if (row) {{ row.classList.remove("on"); row.querySelector(".bar span").style.width = "0"; row = null; }}
}}
document.querySelectorAll(".row").forEach(r => r.addEventListener("click", () => {{
  const same = r === row;
  stop();
  if (same) return;
  row = r; r.classList.add("on");
  audio = new Audio(r.dataset.src);
  audio.addEventListener("timeupdate", () => {{
    if (audio && audio.duration) r.querySelector(".bar span").style.width = (100 * audio.currentTime / audio.duration) + "%";
  }});
  audio.addEventListener("ended", stop);
  audio.play();
}}));
document.addEventListener("keydown", e => {{ if (e.code === "Space" && audio) {{ e.preventDefault(); stop(); }} }});
</script>
</body>
</html>
"""
    OUT.write_text(page, encoding="utf-8")
    print(f"{len(files)} geluiden in {OUT}")
    if "--niet-openen" not in sys.argv:
        webbrowser.open(OUT.as_uri())


if __name__ == "__main__":
    main()
