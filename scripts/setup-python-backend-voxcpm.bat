@echo off
setlocal

cd /d "%~dp0.."

call "%~dp0ensure-python-venv.bat"
if errorlevel 1 exit /b 1

call uv pip install --python "%VISIGLOT_VENV_PYTHON%" -r python_backend\requirements-voxcpm.txt
if errorlevel 1 exit /b 1

echo VoxCPM local runtime is ready in .venv (managed by uv).
echo The model weights will be downloaded from Hugging Face when selected in Model Center.
