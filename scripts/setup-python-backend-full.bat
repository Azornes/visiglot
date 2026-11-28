@echo off
setlocal

cd /d "%~dp0.."

where uv >nul 2>nul
if errorlevel 1 (
  echo uv was not found. Install it with: winget install --id astral-sh.uv -e
  exit /b 1
)

where nvidia-smi >nul 2>nul
if errorlevel 1 (
  echo Installing the CPU-compatible Qwen environment...
  call "%~dp0setup-python-backend.bat"
) else (
  echo NVIDIA GPU detected. Installing the tested CUDA Qwen environment...
  call "%~dp0setup-python-backend-cuda.bat"
)
if errorlevel 1 exit /b %errorlevel%

echo Installing dots.tts with the Windows-compatible dependency set...
call "%~dp0setup-python-backend-dots.bat"
if errorlevel 1 exit /b %errorlevel%

echo Installing CrisperWhisper...
call "%~dp0setup-python-backend-crisperwhisper.bat"
if errorlevel 1 exit /b %errorlevel%

echo Installing faster-whisper...
call uv pip install --python .venv\Scripts\python.exe -r python_backend\requirements-whisper.txt
if errorlevel 1 exit /b %errorlevel%

echo Installing local Fish Speech runtime...
call "%~dp0setup-python-backend-fish.bat"
if errorlevel 1 exit /b %errorlevel%

echo Installing local VoxCPM runtime...
call "%~dp0setup-python-backend-voxcpm.bat"
if errorlevel 1 exit /b %errorlevel%

echo Running the backend environment doctor...
call .venv\Scripts\python.exe python_backend\doctor.py
if errorlevel 1 (
  echo Backend installation finished, but the doctor reported missing system dependencies.
  exit /b %errorlevel%
)

echo All Python model backends are ready in .venv (managed by uv).
