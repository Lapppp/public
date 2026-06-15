@echo off
setlocal
title Start Zecom AutoAgents

set "PROJ=%~dp0"
if "%PROJ:~-1%"=="\" set "PROJ=%PROJ:~0,-1%"
set "TUNNEL_CFG=%USERPROFILE%\.cloudflared\config.yml"
set "TUNNEL_NAME=zaa-image"

echo.
echo === Starting Zecom AutoAgents ===
echo Project: %PROJ%
echo.

if not exist "%PROJ%\amazon-ads-mcp-v4.js" (
  echo [ERROR] amazon-ads-mcp-v4.js not found in %PROJ%
  pause
  exit /b 1
)
if not exist "%PROJ%\cloudflared.exe" (
  echo [ERROR] cloudflared.exe not found in %PROJ%
  pause
  exit /b 1
)
if not exist "%TUNNEL_CFG%" (
  echo [ERROR] Tunnel config not found: %TUNNEL_CFG%
  pause
  exit /b 1
)

echo [1/2] Starting MCP server in new window...
start "MCP Server (zaa)" /D "%PROJ%" cmd /k "node --max-old-space-size=512 amazon-ads-mcp-v4.js"

echo Waiting 4s for server to bind port 3456...
timeout /t 4 /nobreak >nul

echo [2/2] Starting Cloudflared tunnel in new window...
start "Cloudflare Tunnel (zaa)" /D "%PROJ%" cmd /k ".\cloudflared.exe tunnel --config ""%TUNNEL_CFG%"" run %TUNNEL_NAME%"

echo.
echo === Both started in separate console windows ===
echo  - Local:  http://localhost:3456/dashboard
echo  - Public: https://zaa-image.auto-agents.org/dashboard
echo.
echo Close those windows, or run kill-all.bat, to stop.
echo.
pause
endlocal
