@echo off
rem Installs the Deen Leather print helper for this Windows user and starts it.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0DeenLeatherPrintHelper.ps1" -Install
pause
