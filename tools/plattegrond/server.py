"""Lokale server voor de plattegrond-editor.

Serveert de editor en leest/schrijft data/building.json. Alleen bereikbaar vanaf
deze computer (127.0.0.1). Start met Plattegrond.bat of:
    python tools/plattegrond/server.py
"""
import json
import os
import re
import sys
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
BUILDING = ROOT / "data" / "building.json"
BACKUPS = ROOT / "data" / ".backup"
UNDERLAYS = ROOT / "docs" / "plattegrond"
PORT = int(os.environ.get("PLATTEGROND_PORT", "8765"))
KEEP_BACKUPS = 40
_last_backup = 0.0
# Laatste versie die de editor van deze server kreeg of die deze server schreef.
_known_mtime = None


_NUM_ARRAY = re.compile(r"\[\s*(-?[\d.eE+-]+(?:\s*,\s*-?[\d.eE+-]+)*)\s*\]")


def dump(data: dict) -> str:
    """JSON met inspringen, maar lijsten met getallen op één regel ([x, z, b, d])."""
    text = json.dumps(data, ensure_ascii=False, indent=2)
    return _NUM_ARRAY.sub(lambda m: "[" + ", ".join(x.strip() for x in m.group(1).split(",")) + "]", text) + "\n"


def backup_current() -> None:
    """Bewaart de vorige versie, hooguit eens per minuut, zodat je altijd terug kunt."""
    global _last_backup
    if not BUILDING.exists() or time.time() - _last_backup < 60:
        return
    BACKUPS.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y%m%d-%H%M%S")
    (BACKUPS / f"building-{stamp}.json").write_bytes(BUILDING.read_bytes())
    _last_backup = time.time()
    old = sorted(BACKUPS.glob("building-*.json"))
    for f in old[:-KEEP_BACKUPS]:
        f.unlink()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(HERE), **kwargs)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        # altijd de nieuwste editorbestanden laden
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send(self, code: int, body: bytes, ctype: str = "application/json") -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/building":
            global _known_mtime
            _known_mtime = BUILDING.stat().st_mtime
            self._send(200, BUILDING.read_bytes())
            return
        if self.path == "/api/version":
            self._send(200, json.dumps({"mtime": BUILDING.stat().st_mtime}).encode())
            return
        if self.path == "/api/characters":
            self._send(200, (ROOT / "data" / "characters.json").read_bytes())
            return
        m = re.fullmatch(r"/underlays/([A-Za-z0-9_\-]+\.(?:jpg|png))", self.path.split("?")[0])
        if m:
            f = UNDERLAYS / m.group(1)
            if f.exists():
                self._send(200, f.read_bytes(), "image/jpeg" if f.suffix == ".jpg" else "image/png")
            else:
                self._send(404, b"{}")
            return
        super().do_GET()

    def do_PUT(self):
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        if self.path == "/api/building":
            try:
                data = json.loads(body.decode("utf-8"))
                assert isinstance(data, dict) and isinstance(data.get("levels"), list)
            except Exception as exc:  # noqa: BLE001
                self._send(400, json.dumps({"error": str(exc)}).encode())
                return
            # Is het bestand veranderd sinds deze editor het kreeg (bijvoorbeeld door een script)?
            # Dan niet overschrijven: bewaar deze versie apart en laat de editor opnieuw laden.
            global _known_mtime
            base = self.headers.get("X-Base-Mtime")
            base_mtime = float(base) if base is not None else _known_mtime
            if base_mtime is not None and abs(base_mtime - BUILDING.stat().st_mtime) > 0.001:
                BACKUPS.mkdir(parents=True, exist_ok=True)
                (BACKUPS / f"conflict-{time.strftime('%Y%m%d-%H%M%S')}.json").write_text(dump(data), encoding="utf-8")
                self._send(409, json.dumps({"error": "changed", "mtime": BUILDING.stat().st_mtime}).encode())
                return
            backup_current()
            tmp = BUILDING.with_suffix(".json.tmp")
            tmp.write_text(dump(data), encoding="utf-8")
            os.replace(tmp, BUILDING)
            _known_mtime = BUILDING.stat().st_mtime
            self._send(200, json.dumps({"ok": True, "mtime": _known_mtime}).encode())
            return
        m = re.fullmatch(r"/api/underlay/([A-Za-z0-9_\-]+)", self.path)
        if m:
            UNDERLAYS.mkdir(parents=True, exist_ok=True)
            name = f"onderlegger_{m.group(1)}.jpg"
            (UNDERLAYS / name).write_bytes(body)
            self._send(200, json.dumps({"file": name}).encode())
            return
        self._send(404, b"{}")


def main() -> None:
    global _known_mtime
    _known_mtime = BUILDING.stat().st_mtime
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = f"http://127.0.0.1:{PORT}/"
    print(f"Plattegrond-editor draait op {url}")
    print(f"Schrijft naar {BUILDING}")
    print("Sluit dit venster om te stoppen.")
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
