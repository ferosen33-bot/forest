@echo off
chcp 65001 >nul
cd /d "%~dp0"
title KI-Streamer

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js fehlt. Bitte von https://nodejs.org die LTS-Version installieren und dann neu starten.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installiere benoetigte Pakete ^(nur beim ersten Start^) ...
  call npm.cmd install
)

if not exist .env (
  copy .env.example .env >nul
  echo.
  echo Die Datei .env wurde angelegt. Trage dort deinen ANTHROPIC_API_KEY und deinen Twitch-Kanal ein.
  echo Danach start.bat noch einmal starten.
  notepad .env
  exit /b 0
)

start "" http://localhost:3000/
node server.js
pause
