@echo off
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe (
  echo Run setup.bat first.
  pause
  exit /b 1
)
echo AI apps on this PC can use the decal tools at http://127.0.0.1:8765/mcp
echo as long as this window is open.
.venv\Scripts\python.exe -m decal_ai serve --http %*
pause
