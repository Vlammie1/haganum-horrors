@echo off
rem Loop door het gebouw zonder docenten of monster. Licht aan, alle sleutels, F3 vliegen.
cd /d "%~dp0"
start "" "tools\godot\Godot_v4.7.2-stable_win64.exe" --path . -- --verkennen
