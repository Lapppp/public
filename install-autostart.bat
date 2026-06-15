@echo off
echo Creating startup shortcut...

:: Create VBS script to make shortcut (Windows native way)
echo Set ws = CreateObject("WScript.Shell") > "%TEMP%\mklink.vbs"
echo Set link = ws.CreateShortcut(ws.SpecialFolders("Startup") ^& "\PPC-Server.lnk") >> "%TEMP%\mklink.vbs"
echo link.TargetPath = "C:\Users\Admin\claude code\project ads\start-server.bat" >> "%TEMP%\mklink.vbs"
echo link.WorkingDirectory = "C:\Users\Admin\claude code\project ads" >> "%TEMP%\mklink.vbs"
echo link.WindowStyle = 7 >> "%TEMP%\mklink.vbs"
echo link.Description = "PPC Dashboard Server" >> "%TEMP%\mklink.vbs"
echo link.Save >> "%TEMP%\mklink.vbs"

cscript //nologo "%TEMP%\mklink.vbs"
del "%TEMP%\mklink.vbs"

echo.
echo Done! Server will auto-start when Windows boots.
echo Shortcut created in: %APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\
echo.
pause
