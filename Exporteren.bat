@echo off
rem Maakt de speelbare versies: export\windows\HaganumsHorrors.exe (volle kwaliteit), export\windows-vr\HaganumsHorrorsVR.exe (VR) en export\web\ (website).
rem De Godot-exportbestanden (export templates 4.7.2) moeten geinstalleerd zijn, zie README.
cd /d "%~dp0"
rem geluid en muziek als kleine OGG-bestanden
python tools\maak_ogg.py
tools\godot\Godot_v4.7.2-stable_win64_console.exe --headless --path . --import
rem navigatienet vooraf berekenen, zodat de website niet hoeft te rekenen bij het laden
tools\godot\Godot_v4.7.2-stable_win64_console.exe --headless --path . -- --bakenav
if not exist export\windows mkdir export\windows
if not exist export\web mkdir export\web
tools\godot\Godot_v4.7.2-stable_win64_console.exe --headless --path . --export-release "Windows" export\windows\HaganumsHorrors.exe
rem uitleg voor spelers naast de .exe
copy /y tools\windows\LEESMIJ.txt export\windows\LEESMIJ.txt
rem VR-versie (Meta Quest 3 en andere pc-VR-brillen): eigen .exe met OpenXR aan
if not exist export\windows-vr mkdir export\windows-vr
tools\godot\Godot_v4.7.2-stable_win64_console.exe --headless --path . --export-release "Windows VR" export\windows-vr\HaganumsHorrorsVR.exe
copy /y tools\windows\LEESMIJ_VR.txt export\windows-vr\LEESMIJ.txt
tools\godot\Godot_v4.7.2-stable_win64_console.exe --headless --path . --export-release "Web" export\web\index.html
rem instellingen voor Vercel (cache en het juiste type voor .wasm)
copy /y tools\web\vercel.json export\web\vercel.json
pause
