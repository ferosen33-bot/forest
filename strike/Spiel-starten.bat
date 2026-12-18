@echo off
rem PROJECT STRIKE - Spiel fuer Freunde starten (Doppelklick).
rem Prueft Node.js, installiert beim ersten Mal die Pakete und startet den Gameserver.
title PROJECT STRIKE - Server
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js ist nicht installiert.
  echo  Bitte die LTS-Version von https://nodejs.org installieren ^(Standardeinstellungen^)
  echo  und danach diese Datei erneut doppelklicken.
  echo.
  start "" https://nodejs.org
  pause
  exit /b 1
)

node -e "process.exit(Number(process.versions.node.split('.')[0]) < 22 ? 1 : 0)"
if errorlevel 1 (
  echo.
  echo  Node.js ist zu alt. Bitte die aktuelle LTS-Version von https://nodejs.org installieren.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\tsx\dist\cli.mjs" (
  echo.
  echo  Erster Start: Pakete werden installiert. Das dauert ein paar Minuten ...
  echo.
  call npm.cmd ci --include=dev --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo  Installation fehlgeschlagen. Bitte die roten Zeilen oben kopieren und melden.
    pause
    exit /b 1
  )
)

echo.
echo  Fragt die Windows-Firewall nach Node.js: "Private Netzwerke" erlauben,
echo  damit Freunde im selben WLAN mitspielen koennen.
echo  Dieses Fenster offen lassen, solange ihr spielt. Beenden: Fenster schliessen.
echo.
node scripts\host.mjs --open %*
pause
