@echo off
rem Opent de plattegrond-editor in de browser. Wijzigingen gaan direct naar data\building.json.
cd /d "%~dp0"
python tools\plattegrond\server.py
pause
