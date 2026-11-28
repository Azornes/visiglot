@echo off
setlocal

cd /d "%~dp0.."

call "%~dp0ensure-python-venv.bat"
if errorlevel 1 exit /b 1

where git >nul 2>nul
if errorlevel 1 (
  echo Git was not found. Install Git before installing the Fish Speech runtime.
  exit /b 1
)

where nvidia-smi >nul 2>nul
if errorlevel 1 (
  set "FISH_EXTRA=cpu"
  echo Installing the CPU Fish Speech runtime from the official repository...
) else (
  set "FISH_EXTRA=cu128"
  echo Installing the CUDA 12.8 Fish Speech runtime from the official repository...
)

call uv pip install --python "%VISIGLOT_VENV_PYTHON%" "fish-speech[%FISH_EXTRA%] @ git+https://github.com/fishaudio/fish-speech.git"
if errorlevel 1 exit /b 1

call uv pip install --python "%VISIGLOT_VENV_PYTHON%" -r python_backend\requirements-fish.txt
if errorlevel 1 exit /b 1

where nvidia-smi >nul 2>nul
if not errorlevel 1 (
  echo Restoring the project's pinned CUDA 13.0 Torch stack after Fish Speech dependency resolution...
  call "%~dp0setup-python-backend-cuda.bat"
  if errorlevel 1 exit /b 1
)

echo Fish Speech local runtime is ready in .venv (managed by uv).
echo The app loads S2 Pro directly; no Fish Speech server is required in local mode.
