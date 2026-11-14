@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
chcp 65001 >nul
title Visiglot - Szybki Start DEV

:: Inicjalizacja kolorów ANSI dla Windows 10/11
for /f "tokens=1,2 delims=#" %%a in ('"prompt #$H#$E# & echo on & for %%b in (1) do rem"') do set "ESC=%%b"
set "C_RESET=%ESC%[0m"
set "C_BOLD=%ESC%[1m"
set "C_CYAN=%ESC%[96m"
set "C_GREEN=%ESC%[92m"
set "C_YELLOW=%ESC%[93m"
set "C_RED=%ESC%[91m"
set "C_WHITE=%ESC%[97m"
set "C_GRAY=%ESC%[90m"

echo.
echo   %C_CYAN%╭────────────────────────────────────────────────────────────────────────╮%C_RESET%
echo   %C_CYAN%│%C_RESET%                 %C_BOLD%%C_WHITE%VISIGLOT - ŚRODOWISKO DEWELOPERSKIE%C_RESET%                  %C_CYAN%│%C_RESET%
echo   %C_CYAN%╰────────────────────────────────────────────────────────────────────────╯%C_RESET%
echo.

:: 1. Pre-flight checks narzędzi systemowych
echo %C_CYAN%[PRE-FLIGHT]%C_RESET% Sprawdzanie wymaganych narzędzi systemowych...

set "MISSING_TOOL=0"

where git >nul 2>&1
if errorlevel 1 (
    echo   %C_RED%  ✗ Brak narzędzia Git w zmiennej PATH.%C_RESET%
    set "MISSING_TOOL=1"
) else (
    echo   %C_GREEN%  ✓ Git jest dostępny.%C_RESET%
)

where node >nul 2>&1
if errorlevel 1 (
    echo   %C_RED%  ✗ Brak środowiska Node.js w zmiennej PATH.%C_RESET%
    set "MISSING_TOOL=1"
) else (
    echo   %C_GREEN%  ✓ Node.js jest dostępny.%C_RESET%
)

where npm >nul 2>&1
if errorlevel 1 (
    echo   %C_RED%  ✗ Brak menedżera npm w zmiennej PATH.%C_RESET%
    set "MISSING_TOOL=1"
) else (
    echo   %C_GREEN%  ✓ npm jest dostępny.%C_RESET%
)

where cargo >nul 2>&1
if errorlevel 1 (
    echo   %C_RED%  ✗ Brak narzędzia Cargo [Rust] w zmiennej PATH.%C_RESET%
    set "MISSING_TOOL=1"
) else (
    echo   %C_GREEN%  ✓ Cargo jest dostępny.%C_RESET%
)

where rustc >nul 2>&1
if errorlevel 1 (
    echo   %C_RED%  ✗ Brak kompilatora rustc w zmiennej PATH.%C_RESET%
    set "MISSING_TOOL=1"
) else (
    echo   %C_GREEN%  ✓ Kompilator rustc jest dostępny.%C_RESET%
)

if "!MISSING_TOOL!"=="1" (
    echo.
    echo %C_RED%[BŁĄD] Zainstaluj brakujące narzędzia i upewnij się, że są dodane do PATH.%C_RESET%
    pause
    exit /b 1
)

:: 2. Sprawdzanie i auto-instalacja zależności
echo %C_CYAN%[DEPENDENCY]%C_RESET% Sprawdzanie zależności projektu...
if not exist "node_modules\" (
    echo %C_YELLOW%[DEPENDENCY] Brak folderu node_modules. Uruchamianie instalacji npm install...%C_RESET%
    call npm install
    if errorlevel 1 (
        echo %C_RED%[BŁĄD] Instalacja zależności npm zakończona niepowodzeniem.%C_RESET%
        pause
        exit /b 1
    )
) else (
    echo   %C_GREEN%  ✓ Zależności Node.js [node_modules] są obecne.%C_RESET%
)

:: 3. Wstępne oczyszczenie środowiska i portu 5173
call :cleanup_dev_session "1"

:: 4. Uruchomienie środowiska deweloperskiego z zabezpieczeniem przed fałszywym ponawianiem
set "DEV_RETRIED=0"

:launch_dev
echo.
echo %C_GREEN%[DEV]%C_RESET% Uruchamianie środowiska deweloperskiego Tauri 2...
if exist "%LOCALAPPDATA%\com.azornes.visiglot\EBWebView\Default\LOCK" del /f /q "%LOCALAPPDATA%\com.azornes.visiglot\EBWebView\Default\LOCK" >nul 2>&1
set "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--proxy-server=direct:// --proxy-bypass-list=* --disable-features=WinHttpProxyResolver,msWebOOUI,msPdfOOUI,msSmartScreenProtection,msSmartScreenPua,msEdgeTranslate --disable-background-networking --disable-component-update --disable-sync --disable-default-apps --no-first-run --no-default-browser-check"
call npx tauri dev %*
set "EXIT_CODE=%ERRORLEVEL%"

:: Zawsze czyścimy zawieszone procesy po zakończeniu tauri dev
call :cleanup_dev_session "0"

:: 0 = czyste zamknięcie aplikacji przez użytkownika
if "%EXIT_CODE%"=="0" (
    goto :normal_exit
)

:: Kody zakończenia Ctrl+C / SIGINT / STATUS_CONTROL_C_EXIT
if "%EXIT_CODE%"=="130" goto :user_interrupt
if "%EXIT_CODE%"=="3221225786" goto :user_interrupt
if "%EXIT_CODE%"=="-1073741510" goto :user_interrupt

:: Jeżeli kod błędu wskazuje na problem uruchomieniowy i jeszcze nie ponawialiśmy
if "!DEV_RETRIED!"=="0" (
    set "DEV_RETRIED=1"
    echo.
    echo   %C_YELLOW%[AUTO-NAPRAWA] Wykryto nieoczekiwane zakończenie procesu [kod: %EXIT_CODE%].%C_RESET%
    echo   %C_GRAY%[AUTO-NAPRAWA] Uruchamianie cichej procedury naprawy pamięci podręcznej i zwalniania zasobów...%C_RESET%
    call "%~dp0START_MENU.bat" repair --silent
    call :cleanup_dev_session "0"
    echo.
    echo   %C_CYAN%[AUTO-NAPRAWA] Ponawianie próby uruchomienia [próba 2/2]...%C_RESET%
    ping 127.0.0.1 -n 2 >nul
    goto :launch_dev
) else (
    echo.
    echo   %C_RED%[BŁĄD] Uruchomienie nie powiodło się po zresetowaniu pamięci podręcznej.%C_RESET%
    echo   %C_GRAY%Sprawdź powyższe logi błędów kompilacji lub kodu aplikacji.%C_RESET%
    pause
    endlocal
    exit /b %EXIT_CODE%
)

:user_interrupt
echo.
echo   %C_GRAY%Środowisko deweloperskie zostało zatrzymane przez użytkownika [Ctrl+C].%C_RESET%
goto :normal_exit

:normal_exit
endlocal
exit /b 0

:: ============================================================================
:: Podprogram kompleksowego czyszczenia procesów i portu 5173
:: ============================================================================
:cleanup_dev_session
set "VERBOSE_LOG=%~1"
call :check_running_process "visiglot.exe" "%VERBOSE_LOG%"
call :check_running_process "Visiglot.exe" "%VERBOSE_LOG%"
call :check_running_process "ocr-subtitle-translator.exe" "%VERBOSE_LOG%"
call :check_running_process "ocr_subtitle_translator.exe" "%VERBOSE_LOG%"

set "PORT_IN_USE=0"
for /f "tokens=5" %%p in ('netstat -ano -p tcp ^| findstr /R /C:":5173 .*LISTENING"') do (
    if not "%%p"=="0" (
        set "PORT_IN_USE=1"
        if "%VERBOSE_LOG%"=="1" (
            echo %C_YELLOW%[PORT-CHECK] Wykryto aktywność na porcie 5173 [PID: %%p].%C_RESET%
            echo %C_GRAY%Zwalnianie portu i zamykanie zawieszonych procesów...%C_RESET%
        )
        taskkill /F /T /PID %%p >nul 2>&1
    )
)
if "!PORT_IN_USE!"=="1" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1
    for /l %%w in (1,1,6) do (
        netstat -ano -p tcp | findstr /R /C:":5173 .*LISTENING" >nul 2>&1
        if errorlevel 1 goto :port_freed
        ping 127.0.0.1 -n 2 >nul
    )
    :port_freed
    if "%VERBOSE_LOG%"=="1" (
        echo   %C_GREEN%  ✓ Port 5173 został pomyślnie zwolniony.%C_RESET%
    )
) else (
    if "%VERBOSE_LOG%"=="1" (
        echo   %C_GREEN%  ✓ Port deweloperski 5173 jest wolny.%C_RESET%
    )
)

if exist "%LOCALAPPDATA%\com.azornes.visiglot\EBWebView\Default\LOCK" del /f /q "%LOCALAPPDATA%\com.azornes.visiglot\EBWebView\Default\LOCK" >nul 2>&1
exit /b 0

:check_running_process
set "PNAME=%~1"
set "VLOG=%~2"
tasklist /FI "IMAGENAME eq %PNAME%" 2>nul | find /I /N "%PNAME%">nul
if "%ERRORLEVEL%"=="0" (
    if "%VLOG%"=="1" (
        echo %C_YELLOW%[OSTRZEŻENIE] Proces %PNAME% jest uruchomiony. Zamykanie instancji...%C_RESET%
    )
    taskkill /F /T /IM %PNAME% >nul 2>&1
    ping 127.0.0.1 -n 2 >nul
)
exit /b 0
