@echo off
setlocal
title Restart Zecom AutoAgents

set "PROJ=%~dp0"
if "%PROJ:~-1%"=="\" set "PROJ=%PROJ:~0,-1%"
set "TUNNEL_CFG=%USERPROFILE%\.cloudflared\config.yml"
set "TUNNEL_NAME=zaa-image"

echo.
echo === Restarting Zecom AutoAgents ===
echo.

echo [1/4] Killing process bound to :3456 (MCP server)...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3456 ^| findstr LISTENING') do (
  echo   - PID %%a
  taskkill /PID %%a /F >nul 2>&1
)
taskkill /F /FI "WINDOWTITLE eq MCP Server*" >nul 2>&1

echo [2/4] Killing Cloudflared tunnel...
taskkill /F /IM cloudflared.exe >nul 2>&1
taskkill /F /FI "WINDOWTITLE eq Cloudflare Tunnel*" >nul 2>&1

echo Waiting 3s for OS to release sockets...
timeout /t 3 /nobreak >nul

echo [3/4] Starting MCP server in new window...
if not exist "%PROJ%\amazon-ads-mcp-v4.js" (
  echo [ERROR] amazon-ads-mcp-v4.js not found in %PROJ%
  pause
  exit /b 1
)
start "MCP Server (zaa)" /D "%PROJ%" cmd /k "node --max-old-space-size=512 amazon-ads-mcp-v4.js"

timeout /t 4 /nobreak >nul

echo [4/4] Starting Cloudflared tunnel in new window...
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
start "Cloudflare Tunnel (zaa)" /D "%PROJ%" cmd /k ".\cloudflared.exe tunnel --config ""%TUNNEL_CFG%"" run %TUNNEL_NAME%"

echo.
echo === Restart complete ===
echo  - Local:  http://localhost:3456/dashboard
echo  - Public: https://zaa-image.auto-agents.org/dashboard
echo.
pause
endlocal
