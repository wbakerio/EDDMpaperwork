@echo off
cd /d "%~dp0"
call npm.cmd run build
if errorlevel 1 exit /b 1
echo The server will show local-network URLs for other computers below.
call npm.cmd start
