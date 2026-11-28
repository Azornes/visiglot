@echo off
setlocal EnableExtensions

call "%~dp0ensure-python-venv.bat"
if errorlevel 1 exit /b 1

call uv pip install --python "%VISIGLOT_VENV_PYTHON%" -r python_backend\requirements-crisperwhisper.txt
if errorlevel 1 exit /b 1

echo Python CrisperWhisper backend is ready in .venv (managed by uv).
echo On Windows this uses the pure PyTorch Transformers backend; install CUDA PyTorch separately for GPU inference.
