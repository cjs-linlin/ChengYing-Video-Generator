@echo off
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo Please run npm install and npm run build first. See README.md.
  pause
  exit /b 1
)
call npm.cmd start
if errorlevel 1 pause
