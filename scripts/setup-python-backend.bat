@echo off
setlocal

call "%~dp0ensure-python-venv.bat"
if errorlevel 1 exit /b 1

call uv pip install --python "%VISIGLOT_VENV_PYTHON%" -r python_backend\requirements-qwen.txt
if errorlevel 1 exit /b 1

echo Python Qwen backend is ready in .venv (managed by uv).
