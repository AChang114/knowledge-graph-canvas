@echo off
rem Knowledge Graph launcher for Windows.
rem Starts hidden via start.vbs (no console window). Logs go to start.log.
start "" wscript.exe "%~dp0start.vbs"
exit /b 0
