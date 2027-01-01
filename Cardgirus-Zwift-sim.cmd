@echo off
rem Simulated bike, with its data in a separate folder so that it does not mix with real sessions.
start "" powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0app\start.ps1" --zwift --sim --data "%TEMP%\cardgirus-zwift-sim" %*
