@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0.."

echo ===================================================
echo Downloading Fish Audio Drama 3 GGUF (15.88 GB)
echo Target: models\Drama-3-GGUF\drama-3-backbone-8bit-experts-Q2_K.gguf
echo ===================================================

if not exist ".venv\Scripts\python.exe" (
    echo [ERROR] Python environment .venv not found. Run scripts\setup-python.bat first.
    exit /b 1
)

.venv\Scripts\python.exe -c "import os; from huggingface_hub import hf_hub_download; os.makedirs('models/Drama-3-GGUF', exist_ok=True); print('Connecting to Hugging Face...'); path = hf_hub_download(repo_id='Jmica/Drama-3-GGUF', filename='drama-3-backbone-8bit-experts-Q2_K.gguf', local_dir='models/Drama-3-GGUF', local_dir_use_symlinks=False); print('Successfully saved model to:', path)"

if errorlevel 1 (
    echo [ERROR] Model download failed.
    exit /b 1
)

echo [SUCCESS] Drama 3 model downloaded successfully.
exit /b 0
