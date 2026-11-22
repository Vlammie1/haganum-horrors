@echo off
rem Webversie (three.js, map web\) bouwen en openen in je browser. Naast het Godot-spel, om te vergelijken.
rem Nodig: Node.js (https://nodejs.org) en Python 3. Sluit dit venster om te stoppen.
cd /d "%~dp0web"
if not exist node_modules (
  echo Eerste keer: onderdelen installeren...
  call npm install || goto :fout
)
call npm run build || goto :fout
cd dist
start "" "http://127.0.0.1:8812/"
python -m http.server 8812 --bind 127.0.0.1
goto :eof
:fout
echo Er ging iets mis. Staat Node.js geinstalleerd?
pause
