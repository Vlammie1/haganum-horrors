@echo off
rem Start het spel in VR: Meta Quest 3 via Quest Link, Air Link of Steam Link (of een andere pc-VR-bril).
rem Zet eerst de verbinding met de bril aan; zie docs\VR_INSTALLEREN.md.
cd /d "%~dp0"
start "" "tools\godot\Godot_v4.7.2-stable_win64.exe" --path . --xr-mode on -- --vr
