@echo off
rem Loop rond in de stijltest (gang, lokaal, zolder). F4 wisselt realistisch/eng, F6 dag/nacht, G de bril.
cd /d "%~dp0"
start "" "tools\godot\Godot_v4.7.2-stable_win64.exe" --path . -- --building=res://data/stijltest.json --time=dag
