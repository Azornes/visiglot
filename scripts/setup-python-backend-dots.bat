@echo off
setlocal EnableExtensions EnableDelayedExpansion

call "%~dp0ensure-python-venv.bat"
if errorlevel 1 exit /b 1

call uv pip install --python "%VISIGLOT_VENV_PYTHON%" -r python_backend\requirements-dots-windows.txt
if errorlevel 1 exit /b 1

set "TORCH_VERSION="
set "TORCH_CUDA="
for /f "tokens=1,2 delims=|" %%V in ('"%VISIGLOT_VENV_PYTHON%" -c "import torch; print(torch.__version__.split('+')[0] + chr(124) + (torch.version.cuda or "cpu"))"') do (
  set "TORCH_VERSION=%%V"
  set "TORCH_CUDA=%%W"
)
if not defined TORCH_VERSION (
  echo Could not determine the installed PyTorch version.
  exit /b 1
)

set "TORCHAUDIO_VERSION=!TORCH_VERSION!"
set "TORCHAUDIO_NO_DEPS="
if "!TORCH_VERSION!" == "2.13.0" (
  set "TORCHAUDIO_VERSION=2.11.0"
  set "TORCHAUDIO_NO_DEPS=--no-deps"
)

if "!TORCH_CUDA!" == "cpu" (
  call uv pip install --python "%VISIGLOT_VENV_PYTHON%" "torchaudio==!TORCHAUDIO_VERSION!" !TORCHAUDIO_NO_DEPS!
) else (
  set "TORCH_INDEX="
  if "!TORCH_CUDA!" == "13.0" set "TORCH_INDEX=cu130"
  if "!TORCH_CUDA!" == "12.8" set "TORCH_INDEX=cu128"
  if "!TORCH_CUDA!" == "12.6" set "TORCH_INDEX=cu126"
  if "!TORCH_CUDA!" == "12.4" set "TORCH_INDEX=cu124"
  if "!TORCH_CUDA!" == "12.1" set "TORCH_INDEX=cu121"
  if "!TORCH_CUDA!" == "11.8" set "TORCH_INDEX=cu118"
  if not defined TORCH_INDEX (
    echo Unsupported PyTorch CUDA build: !TORCH_CUDA!.
    echo Install a matching torchaudio wheel manually, then rerun this script.
    exit /b 1
  )
call uv pip install --python "%VISIGLOT_VENV_PYTHON%" "torchaudio==!TORCHAUDIO_VERSION!+!TORCH_INDEX!" !TORCHAUDIO_NO_DEPS! --index-url https://download.pytorch.org/whl/!TORCH_INDEX!
)
if errorlevel 1 exit /b 1

call uv pip install --python "%VISIGLOT_VENV_PYTHON%" python_backend\windows_compat\wetextprocessing_stub
if errorlevel 1 exit /b 1
call uv pip install --python "%VISIGLOT_VENV_PYTHON%" --no-deps dots.tts==0.3.0
if errorlevel 1 exit /b 1

echo Python dots.tts backend is ready in .venv (managed by uv).
