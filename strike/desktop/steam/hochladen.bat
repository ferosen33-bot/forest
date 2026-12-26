@echo off
rem PROJECT STRIKE - fertiges Spiel zu Steam hochladen (Doppelklick auf dem eigenen PC).
rem Vorher: Steamworks SDK entpacken und im Partnerportal App und Depot anlegen (docs\STEAM.md, Schritt 5).
setlocal
title PROJECT STRIKE - zu Steam hochladen
cd /d "%~dp0.."

set "BUILD="
for %%F in ("%~dp0..\dist\steam\app_build_*.vdf") do set "BUILD=%%~fF"
if not defined BUILD (
  echo  Es gibt noch keinen fertigen Stand. Trage zuerst deine Steam-Nummer in desktop\strike.json ein
  echo  und baue das Spiel: node build.mjs
  pause
  exit /b 1
)
if not defined STEAMCMD set /p "STEAMCMD=Pfad zu steamcmd.exe (im SDK unter tools\ContentBuilder\builder): "
set "STEAMCMD=%STEAMCMD:"=%"
if not exist "%STEAMCMD%" (
  echo  steamcmd.exe nicht gefunden: %STEAMCMD%
  pause
  exit /b 1
)
set /p "STEAMUSER=Steam-Name des Kontos fuer Uploads: "
echo.
echo  Das Passwort und den Code von Steam Guard fragt gleich Steam selbst ab. Beides wird hier nicht gespeichert.
echo.
"%STEAMCMD%" +login "%STEAMUSER%" +run_app_build "%BUILD%" +quit
if errorlevel 1 (echo  Hochladen fehlgeschlagen, siehe Meldung oben.) else (echo  Fertig. Der Stand liegt jetzt im Partnerportal unter SteamPipe, Builds. Freigeben musst du ihn dort selbst.)
pause
