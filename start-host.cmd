@echo off
rem Starts Chaos Club on this laptop for the team. Double-click it, or run: start-host.cmd --min-players 2
rem See start-host.ps1 for what it does.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-host.ps1" %*
if errorlevel 1 pause
