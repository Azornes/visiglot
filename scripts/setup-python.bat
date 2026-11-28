@echo off
setlocal enabledelayedexpansion

cd /d "%~dp0.."

set "TARGET=%~1"
if not "%TARGET%"=="" goto handle_target

:menu
cls
echo =============================================================
echo          Konfiguracja opcjonalnego backendu Python
echo =============================================================
echo.
echo   [1] Podstawowy backend (Qwen ASR CPU)
echo   [2] Akceleracja CUDA (PyTorch + CUDA)
echo   [3] Pelna instalacja wszystkich modeli (Qwen, Dots, Fish, VoxCPM)
echo   [4] Model dots.tts
echo   [5] Model Fish Speech S2 Pro
echo   [6] Model VoxCPM 2
echo   [7] Model CrisperWhisper
echo   [8] Diagnostyka i test srodowiska Python (doctor)
echo   [0] Powrot do menu glownego
echo.
echo =============================================================

set "CHOICE="
set /p "CHOICE=Wybierz opcje [0-8]: "

if "%CHOICE%"=="1" goto opt_basic
if "%CHOICE%"=="2" goto opt_cuda
if "%CHOICE%"=="3" goto opt_full
if "%CHOICE%"=="4" goto opt_dots
if "%CHOICE%"=="5" goto opt_fish
if "%CHOICE%"=="6" goto opt_voxcpm
if "%CHOICE%"=="7" goto opt_crisper
if "%CHOICE%"=="8" goto opt_check
if "%CHOICE%"=="0" exit /b 0

echo.
echo [BLAD] Niepoprawny wybor.
timeout /t 2 >nul
goto menu

:handle_target
if /i "%TARGET%"=="basic" goto opt_basic
if /i "%TARGET%"=="cuda" goto opt_cuda
if /i "%TARGET%"=="full" goto opt_full
if /i "%TARGET%"=="dots" goto opt_dots
if /i "%TARGET%"=="fish" goto opt_fish
if /i "%TARGET%"=="voxcpm" goto opt_voxcpm
if /i "%TARGET%"=="crisper" goto opt_crisper
if /i "%TARGET%"=="check" goto opt_check

echo Nieznana opcja: %TARGET%
echo Dostepne opcje: basic, cuda, full, dots, fish, voxcpm, crisper, check
exit /b 1

:opt_basic
call scripts\setup-python-backend.bat
exit /b %errorlevel%

:opt_cuda
call scripts\setup-python-backend-cuda.bat
exit /b %errorlevel%

:opt_full
call scripts\setup-python-backend-full.bat
exit /b %errorlevel%

:opt_dots
call scripts\setup-python-backend-dots.bat
exit /b %errorlevel%

:opt_fish
call scripts\setup-python-backend-fish.bat
exit /b %errorlevel%

:opt_voxcpm
call scripts\setup-python-backend-voxcpm.bat
exit /b %errorlevel%

:opt_crisper
call scripts\setup-python-backend-crisperwhisper.bat
exit /b %errorlevel%

:opt_check
call scripts\check-python-backend.bat
exit /b %errorlevel%
