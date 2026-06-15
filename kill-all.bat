@echo off
setlocal
title Kill Zecom AutoAgents

echo.
echo === Killing all Zecom AutoAgents sessions ===
echo.

echo [1/3] Killing process bound to :3456 (MCP server)...
set "FOUND=0"
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :3456 ^| findstr LISTENING') do (
  echo   - PID %%a
  taskkill /PID %%a /F >nul 2>&1
  set "FOUND=1"
)
if "%FOUND%"=="0" echo   (no process listening on :3456)

echo [2/3] Killing Cloudflared tunnel processes...
tasklist /FI "IMAGENAME eq cloudflared.exe" 2>nul | find /I "cloudflared.exe" >nul
if errorlevel 1 (
  echo   (no cloudflared.exe running)
) else (
  taskkill /F /IM cloudflared.exe >nul 2>&1
  echo   - cloudflared.exe killed
)

echo [3/3] Closing leftover console windows...
taskkill /F /FI "WINDOWTITLE eq MCP Server*" >nul 2>&1
taskkill /F /FI "WINDOWTITLE eq Cloudflare Tunnel*" >nul 2>&1

echo.
echo === All sessions killed ===
echo.
pause
endlocal
