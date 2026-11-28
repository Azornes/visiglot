@echo off
cd /d "%~dp0.."

where uv >nul 2>nul
if errorlevel 1 (
  echo uv was not found. Install it with: winget install --id astral-sh.uv -e
  exit /b 1
)

if "%VISIGLOT_VENV_DIR%"=="" set "VISIGLOT_VENV_DIR=.venv"
set "VISIGLOT_VENV_PYTHON=%VISIGLOT_VENV_DIR%\Scripts\python.exe"

if not exist "%VISIGLOT_VENV_PYTHON%" (
  call uv venv --python 3.12 "%VISIGLOT_VENV_DIR%"
  if errorlevel 1 exit /b 1
)

exit /b 0