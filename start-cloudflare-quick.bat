@echo off
setlocal
title Offorest Cloudflare Quick Tunnel

set "PROJ=%~dp0"
if "%PROJ:~-1%"=="\" set "PROJ=%PROJ:~0,-1%"
set "PORT=3456"
set "CLOUDFLARED=cloudflared"

if exist "C:\Program Files (x86)\cloudflared\cloudflared.exe" (
  set "CLOUDFLARED=C:\Program Files (x86)\cloudflared\cloudflared.exe"
) else if exist "C:\Program Files\cloudflared\cloudflared.exe" (
  set "CLOUDFLARED=C:\Program Files\cloudflared\cloudflared.exe"
)

echo.
echo === Starting Offorest public preview ===
echo Project: %PROJ%
echo Local:   http://localhost:%PORT%/dashboard
echo.

if not exist "%PROJ%\amazon-ads-mcp-v4.js" (
  echo [ERROR] amazon-ads-mcp-v4.js not found in %PROJ%
  pause
  exit /b 1
)

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found in PATH.
  pause
  exit /b 1
)

echo [1/2] Starting local Node server...
start "Offorest Local Server" /D "%PROJ%" cmd /k "node amazon-ads-mcp-v4.js"

echo Waiting 4s for local server...
timeout /t 4 /nobreak >nul

echo [2/2] Starting Cloudflare quick tunnel...
echo.
echo Look for the line: Visit it at https://...trycloudflare.com
echo Share that URL with /dashboard at the end.
echo.
start "Offorest Cloudflare Tunnel" /D "%PROJ%" cmd /k ""%CLOUDFLARED%" tunnel --url http://localhost:%PORT%"

echo.
echo Done. Two windows are running:
echo  - Offorest Local Server
echo  - Offorest Cloudflare Tunnel
echo.
echo Keep both windows open while other people use the web app.
echo.
pause
endlocal
