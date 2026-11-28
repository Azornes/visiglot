@echo off
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0.."

where nvidia-smi >nul 2>nul
if errorlevel 1 (
  echo NVIDIA CUDA was not detected. Install an NVIDIA driver before using this script.
  exit /b 1
)

call "%~dp0ensure-python-venv.bat"
if errorlevel 1 exit /b 1

call uv pip install --python "%VISIGLOT_VENV_PYTHON%" -r python_backend\requirements-qwen-cuda.txt
if errorlevel 1 exit /b 1

call uv pip install --python "%VISIGLOT_VENV_PYTHON%" --no-deps "torchaudio==2.11.0+cu130" --index-url https://download.pytorch.org/whl/cu130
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

if not "!TORCH_VERSION!" == "2.13.0" (
  echo This acceleration setup expects PyTorch 2.13.0, found !TORCH_VERSION!.
  exit /b 1
)
if not "!TORCH_CUDA!" == "13.0" (
  echo This acceleration setup expects CUDA 13.0, found !TORCH_CUDA!.
  exit /b 1
)

echo Removing old Triton and SageAttention distributions from the project venv...
call uv pip uninstall --python "%VISIGLOT_VENV_PYTHON%" -y triton triton-windows sageattention sageattn3 >nul 2>nul

echo Installing Triton for PyTorch 2.13...
call uv pip install --python "%VISIGLOT_VENV_PYTHON%" "triton-windows<3.8"
if errorlevel 1 exit /b 1

echo Installing SageAttention 2.2.0 for Torch 2.10-2.13 and CUDA 13.0...
call uv pip install --python "%VISIGLOT_VENV_PYTHON%" --no-deps "https://github.com/woct0rdho/SageAttention/releases/download/v2.2.0-windows.post6/sageattention-2.2.0+cu130torch2.10.0andhigher.post6-cp310-abi3-win_amd64.whl"
if errorlevel 1 exit /b 1

echo PyTorch 2.12 and 2.13 do not use SageAttention 3 in this compatibility matrix; SageAttention 3 was skipped.
call "%VISIGLOT_VENV_PYTHON%" -c "import torch, triton, sageattention; assert torch.__version__.startswith('2.13.0+cu130'); assert torch.cuda.is_available(); print('Torch', torch.__version__, 'CUDA', torch.version.cuda, 'Triton/SageAttention imports OK')"
if errorlevel 1 (
  echo The Triton/SageAttention smoke test failed.
  exit /b 1
)

echo Triton and SageAttention are ready in .venv (managed by uv).

echo CUDA Python backend is ready in .venv (managed by uv).
