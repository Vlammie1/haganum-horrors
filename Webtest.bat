@echo off
rem Test de websiteversie (export\web) in je browser. Sluit dit venster om te stoppen.
cd /d "%~dp0export\web"
start "" "http://127.0.0.1:8811/index.html"
python -m http.server 8811 --bind 127.0.0.1
