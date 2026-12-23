@echo off
rem The command line, usable from any folder: decal.bat list --json
setlocal
set "PYTHONPATH=%~dp0"
"%~dp0.venv\Scripts\python.exe" -m decal_ai %*
