@echo off
setlocal
cd /d "%~dp0"
set "PYTHON=.venv\Scripts\python.exe"
set "GOOD=import sys, struct; sys.exit(sys.version_info < (3, 11) or struct.calcsize('P') != 8)"

if not exist %PYTHON% goto :find
%PYTHON% -c "%GOOD%" >nul 2>nul
if %errorlevel%==0 goto :packages
rmdir /s /q .venv

:find
set "FOUND=py -3"
%FOUND% -c "%GOOD%" >nul 2>nul
if %errorlevel%==0 goto :create
set "FOUND=python"
%FOUND% -c "%GOOD%" >nul 2>nul
if not %errorlevel%==0 goto :nopython

:create
%FOUND% -m venv .venv
if not %errorlevel%==0 goto :fail

:packages
%PYTHON% -m pip install --disable-pip-version-check -r requirements.txt
if not %errorlevel%==0 goto :fail
%PYTHON% -m decal_ai setup
if not %errorlevel%==0 goto :fail
if not exist .env copy .env.example .env >nul

echo.
echo Testing your graphics card and the rest. This takes a few seconds...
%PYTHON% -m decal_ai check
if not %errorlevel%==0 goto :fail
echo.
echo Setup finished. Lines that start with FIX need your attention; "--" is optional.
echo   run.bat      opens the window
echo   connect.bat  lets the AI apps on this PC use the decal tools
pause
exit /b 0

:nopython
echo.
echo Python 3.11 or newer, 64-bit, is needed. Get it from https://www.python.org/downloads/
echo Then double-click setup.bat again.
pause
exit /b 1

:fail
echo.
echo Setup failed. The reason is in the lines above. Check your internet connection and try again.
echo If it says that access is denied, close your AI apps and the decal window first.
pause
exit /b 1
