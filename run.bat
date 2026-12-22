@echo off
rem Start StormAmp (without the tray app). Everyone signs in with their Plex account.
cd /d "%~dp0"
start "" http://127.0.0.1:8765
python app.py
