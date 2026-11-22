@echo off
rem Open het project in de Godot-editor. Daar start F5 het spel.
cd /d "%~dp0"
start "" "tools\godot\Godot_v4.7.2-stable_win64.exe" --path . --editor
