@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0.."

set "TARGET_DIR=bin\audio-cpp"
if not "%AUDIOCPP_TARGET_DIR%"=="" set "TARGET_DIR=%AUDIOCPP_TARGET_DIR%"
set "TEMP_WORK_DIR=temp"
if not "%AUDIOCPP_TEMP_DIR%"=="" set "TEMP_WORK_DIR=%AUDIOCPP_TEMP_DIR%"
set "FALLBACK_VERSION=v0.9.2"
set "FORCE=0"
set "BACKEND="
set "REQUESTED_VER="

for %%A in (%*) do (
  if /i "%%A"=="--force" (
    set "FORCE=1"
  ) else if /i "%%A"=="-f" (
    set "FORCE=1"
  ) else if /i "%%A"=="cuda" (
    set "BACKEND=cuda"
  ) else if /i "%%A"=="cpu" (
    set "BACKEND=cpu"
  ) else if /i "%%A"=="vulkan" (
    set "BACKEND=vulkan"
  ) else (
    set "REQUESTED_VER=%%A"
  )
)

if "%BACKEND%"=="" (
  where nvidia-smi >nul 2>nul
  if not errorlevel 1 (
    set "BACKEND=cuda"
  ) else (
    set "BACKEND=cpu"
  )
)

set "INSTALLED_VER="
if exist "%TARGET_DIR%\audiocpp_server.exe" (
  for /f "tokens=2" %%A in ('"%TARGET_DIR%\audiocpp_server.exe" --version 2^>nul') do (
    if not defined INSTALLED_VER set "INSTALLED_VER=%%A"
  )
)

set "VERSION=!REQUESTED_VER!"
if "!VERSION!"=="" set "VERSION=%AUDIOCPP_VERSION%"

if "!VERSION!"=="" (
  echo Checking latest release of audio.cpp on GitHub...
  for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "try { (Invoke-RestMethod -Uri 'https://api.github.com/repos/0xShug0/audio.cpp/releases/latest' -TimeoutSec 5).tag_name } catch {}" 2^>nul`) do set "VERSION=%%i"
)

if "!VERSION!"=="" (
  echo [INFO] Could not fetch latest release automatically, falling back to %FALLBACK_VERSION%
  set "VERSION=%FALLBACK_VERSION%"
) else (
  echo [INFO] Resolved audio.cpp release: !VERSION!
)

set "TARGET_VER_CLEAN=!VERSION!"
if "!TARGET_VER_CLEAN:~0,1!"=="v" set "TARGET_VER_CLEAN=!TARGET_VER_CLEAN:~1!"

if defined INSTALLED_VER (
  if "!INSTALLED_VER!"=="!TARGET_VER_CLEAN!" if "!FORCE!"=="0" (
    echo.
    echo ===================================================
    echo audio.cpp is already up to date ^(version !VERSION!, backend: %BACKEND%^).
    echo Target directory: %TARGET_DIR%
    echo To force re-installation, run: scripts\setup-audiocpp.bat %BACKEND% --force
    echo ===================================================
    exit /b 0
  )
  echo [INFO] Updating audio.cpp from v!INSTALLED_VER! to !VERSION!...
)

echo ===================================================
echo Setting up audio.cpp runtime (!VERSION!) for Windows
echo Target directory: %TARGET_DIR%
echo Selected backend: %BACKEND%
echo ===================================================

tasklist /fi "imagename eq audiocpp_server.exe" 2>nul | find /i "audiocpp_server.exe" >nul
if not errorlevel 1 (
  echo Stopping active audiocpp_server.exe process before update...
  taskkill /f /im audiocpp_server.exe >nul 2>nul
)

if not exist "%TARGET_DIR%" mkdir "%TARGET_DIR%"
if not exist "%TEMP_WORK_DIR%" mkdir "%TEMP_WORK_DIR%"

set "BASE_URL=https://github.com/0xShug0/audio.cpp/releases/download/!VERSION!"

if /i "%BACKEND%"=="cuda" (
  set "BIN_ZIP=audio-!VERSION!-bin-windows-x64-cuda12.4.zip"
  set "CUDART_ZIP=audio-!VERSION!-cudart-windows-x64-cuda12.4.zip"
  
  echo Downloading !BIN_ZIP!...
  curl.exe -L -f -# "!BASE_URL!/!BIN_ZIP!" -o "%TEMP_WORK_DIR%\!BIN_ZIP!"
  if errorlevel 1 (
    echo [ERROR] Failed to download !BIN_ZIP!
    exit /b 1
  )
  
  echo Extracting !BIN_ZIP!...
  tar.exe -xf "%TEMP_WORK_DIR%\!BIN_ZIP!" -C "%TARGET_DIR%"
  if errorlevel 1 (
    echo [ERROR] Failed to extract !BIN_ZIP!
    exit /b 1
  )
  del "%TEMP_WORK_DIR%\!BIN_ZIP!"

  echo Downloading companion CUDA runtime !CUDART_ZIP!...
  curl.exe -L -f -# "!BASE_URL!/!CUDART_ZIP!" -o "%TEMP_WORK_DIR%\!CUDART_ZIP!"
  if errorlevel 1 (
    echo [ERROR] Failed to download !CUDART_ZIP!
    exit /b 1
  )
  
  echo Extracting CUDA runtime DLLs...
  tar.exe -xf "%TEMP_WORK_DIR%\!CUDART_ZIP!" -C "%TARGET_DIR%"
  if errorlevel 1 (
    echo [ERROR] Failed to extract !CUDART_ZIP!
    exit /b 1
  )
  del "%TEMP_WORK_DIR%\!CUDART_ZIP!"
) else if /i "%BACKEND%"=="vulkan" (
  set "BIN_ZIP=audio-!VERSION!-bin-windows-x64-vulkan.zip"
  echo Downloading !BIN_ZIP!...
  curl.exe -L -f -# "!BASE_URL!/!BIN_ZIP!" -o "%TEMP_WORK_DIR%\!BIN_ZIP!"
  if errorlevel 1 (
    echo [ERROR] Failed to download !BIN_ZIP!
    exit /b 1
  )
  echo Extracting !BIN_ZIP!...
  tar.exe -xf "%TEMP_WORK_DIR%\!BIN_ZIP!" -C "%TARGET_DIR%"
  del "%TEMP_WORK_DIR%\!BIN_ZIP!"
) else (
  set "BIN_ZIP=audio-!VERSION!-bin-windows-x64-cpu-portable.zip"
  echo Downloading !BIN_ZIP!...
  curl.exe -L -f -# "!BASE_URL!/!BIN_ZIP!" -o "%TEMP_WORK_DIR%\!BIN_ZIP!"
  if errorlevel 1 (
    echo [ERROR] Failed to download !BIN_ZIP!
    exit /b 1
  )
  echo Extracting !BIN_ZIP!...
  tar.exe -xf "%TEMP_WORK_DIR%\!BIN_ZIP!" -C "%TARGET_DIR%"
  del "%TEMP_WORK_DIR%\!BIN_ZIP!"
)

if exist "%TARGET_DIR%\audiocpp_server.exe" (
  echo.
  echo [SUCCESS] audio.cpp server updated successfully in %TARGET_DIR%!
  "%TARGET_DIR%\audiocpp_server.exe" --version
  echo audio.cpp runtime is ready to use.
) else (
  echo [WARNING] Installation completed, but audiocpp_server.exe was not found directly in %TARGET_DIR%.
  dir "%TARGET_DIR%"
)

exit /b 0
