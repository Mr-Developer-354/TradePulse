@echo off
title TradePulse - Paper Trading
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Opening the download page...
  echo Install the LTS version, then double-click Start.bat again.
  start "" https://nodejs.org/en/download
  pause
  exit /b 1
)

echo Starting TradePulse... keep this window open while you trade.
echo Close this window (or press Ctrl+C) to stop.
echo.
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"
node server.js

echo.
echo Server stopped. If you saw "EADDRINUSE", TradePulse is already running: just open http://localhost:3000
pause
