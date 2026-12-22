@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  py -3 -m venv .venv || python -m venv .venv || goto :fail
)
.venv\Scripts\python.exe -m pip install -r requirements.txt || goto :fail
.venv\Scripts\python.exe -m decal_ai setup || goto :fail
if not exist .env copy .env.example .env >nul
echo.
echo Setup finished. Put your API key in .env, then double-click run.bat.
pause
exit /b 0
:fail
echo.
echo Setup failed. Python 3.10 or newer from python.org is required.
pause
exit /b 1
