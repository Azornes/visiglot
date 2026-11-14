// 2>nul || @goto :batch
/*
:batch
@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"
chcp 65001 >nul
mode con: cols=85 lines=42 >nul 2>&1
title Visiglot Launcher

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

:: 1. Brak parametrów -> natychmiastowe przejście do interaktywnego GUI (ochrona przed błędem "\" w CMD!)
if "%~1"=="" goto :menu

:: 2. Dyspozytor parametrów CLI [błyskawiczne wykonanie bez wchodzenia do GUI]
set "IS_CLI=1"
if /i "%~1"=="dev" goto :dev
if /i "%~1"=="1" goto :dev
if /i "%~1"=="w" goto :dev_alt
if /i "%~1"=="dev_alt" goto :dev_alt
if /i "%~1"=="run" goto :run_prod
if /i "%~1"=="prod" goto :run_prod
if /i "%~1"=="r" goto :run_prod
if /i "%~1"=="build" goto :build
if /i "%~1"=="3" goto :build
if /i "%~1"=="test" goto :tests
if /i "%~1"=="tests" goto :tests
if /i "%~1"=="t" goto :tests
if /i "%~1"=="update" goto :update
if /i "%~1"=="u" goto :update
if /i "%~1"=="diag" goto :diagnostics
if /i "%~1"=="d" goto :diagnostics
if /i "%~1"=="clean" goto :repair_cache
if /i "%~1"=="repair" goto :repair_cache
if /i "%~1"=="c" goto :repair_cache
if /i "%~1"=="classic" (
    set "IS_CLI=0"
    goto :classic_menu
)
if /i "%~1"=="--classic" (
    set "IS_CLI=0"
    goto :classic_menu
)
if /i "%~1"=="help" goto :help
if /i "%~1"=="-h" goto :help
if /i "%~1"=="0" goto :end
if /i "%~1"=="exit" goto :end
if /i "%~1"=="q" goto :end

:: 3. Obsługa przeciągnięcia folderu [Drag-and-Drop] (sprawdzana wyłącznie po wykluczeniu pustego ciągu i poleceń CLI)
if exist "%~1\" (
    set "DROPPED_DIR=%~f1"
    goto :run_dropped_folder
)

:menu
set "IS_CLI=0"
mode con: cols=85 lines=42 >nul 2>&1
title Visiglot Launcher
if "%VISIGLOT_CLASSIC_MENU%"=="1" goto :classic_menu
if "%OCR_TRANSLATOR_CLASSIC_MENU%"=="1" goto :classic_menu

:: Auto-cache silnika w %TEMP% powiązany z rozmiarem pliku (%~z0)
for %%I in ("%~f0") do set "MENU_SIZE=%%~zI"
set "EXE=%TEMP%\hovermenu_visiglot_%MENU_SIZE%.exe"
if exist "%EXE%" goto :run_gui

set "csc=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%csc%" (
    for /r "%SystemRoot%\Microsoft.NET\Framework\" %%# in ("*csc.exe") do set "csc=%%#"
)
if not exist "%csc%" goto :classic_menu

"%csc%" /nologo /w:0 /codepage:65001 /out:"%EXE%" "%~dpsfnx0" >nul 2>&1
if errorlevel 1 goto :classic_menu

:run_gui
"%EXE%"
set "WYBOR=%ERRORLEVEL%"

:: Mapowanie kodów akcji z C# na etykiety CMD
if "%WYBOR%"=="1" goto :dev
if "%WYBOR%"=="2" goto :dev_alt
if "%WYBOR%"=="3" goto :run_prod
if "%WYBOR%"=="4" goto :build
if "%WYBOR%"=="5" goto :tests
if "%WYBOR%"=="6" goto :update
if "%WYBOR%"=="7" goto :diagnostics
if "%WYBOR%"=="8" goto :repair_cache
if "%WYBOR%"=="0" goto :end
goto :classic_menu

:classic_menu
cls
echo.
echo   %C_CYAN%╭────────────────────────────────────────────────────────────────────────╮%C_RESET%
echo   %C_CYAN%│%C_RESET%                           %C_BOLD%%C_WHITE%VISIGLOT LAUNCHER%C_RESET%                            %C_CYAN%│%C_RESET%
echo   %C_CYAN%╰────────────────────────────────────────────────────────────────────────╯%C_RESET%
echo.
echo   %C_CYAN%[1] URUCHAMIANIE PROGRAMU%C_RESET%
echo   %C_GRAY%────────────────────────────────────────────────────────────────────────%C_RESET%
echo     [%C_CYAN%1%C_RESET%]  %C_BOLD%Główny DEV%C_RESET%             %C_GRAY%▸ Uruchom środowisko deweloperskie%C_RESET%
echo     [%C_CYAN%W%C_RESET%]  %C_BOLD%DEV [Tryb lekki]%C_RESET%       %C_GRAY%▸ Uruchomienie bez watchera / headless%C_RESET%
echo     [%C_CYAN%R%C_RESET%]  %C_BOLD%Wersja produkcyjna%C_RESET%     %C_GRAY%▸ Uruchom gotowy plik wykonywalny%C_RESET%
echo.
echo   %C_CYAN%[2] BUDOWANIE I WYDANIA%C_RESET%
echo   %C_GRAY%────────────────────────────────────────────────────────────────────────%C_RESET%
echo     [%C_CYAN%3%C_RESET%]  %C_BOLD%Zbuduj projekt%C_RESET%         %C_GRAY%▸ Pełna kompilacja produkcyjna%C_RESET%
echo.
echo   %C_CYAN%[3] NARZĘDZIA I KONSERWACJA%C_RESET%
echo   %C_GRAY%────────────────────────────────────────────────────────────────────────%C_RESET%
echo     [%C_CYAN%T%C_RESET%]  %C_BOLD%Testy projektu%C_RESET%         %C_GRAY%▸ Uruchomienie testów weryfikacyjnych%C_RESET%
echo     [%C_CYAN%U%C_RESET%]  %C_BOLD%Aktualizacja repo%C_RESET%      %C_GRAY%▸ Git pull + instalacja zależności%C_RESET%
echo     [%C_CYAN%D%C_RESET%]  %C_BOLD%Diagnostyka środowiska%C_RESET% %C_GRAY%▸ Wersje narzędzi, porty, stan GPU%C_RESET%
echo     [%C_CYAN%C%C_RESET%]  %C_BOLD%Czyszczenie cache%C_RESET%      %C_GRAY%▸ Naprawa i reset pamięci podręcznej%C_RESET%
echo.
echo   %C_CYAN%[0] WYJŚCIE%C_RESET%
echo   %C_GRAY%────────────────────────────────────────────────────────────────────────%C_RESET%
echo     [%C_YELLOW%0%C_RESET%]  %C_BOLD%Zamknij launcher%C_RESET%            %C_GRAY%▸ Zakończ działanie programu%C_RESET%
echo.
choice /C 1WR3TUDC0 /N /M "  Wybierz opcję: "
if errorlevel 9 goto :end
if errorlevel 8 goto :repair_cache
if errorlevel 7 goto :diagnostics
if errorlevel 6 goto :update
if errorlevel 5 goto :tests
if errorlevel 4 goto :build
if errorlevel 3 goto :run_prod
if errorlevel 2 goto :dev_alt
if errorlevel 1 goto :dev
goto :menu

:: ============================================================================
:: AKCJE
:: ============================================================================

:dev
cls
echo.
echo %C_CYAN%[1] Uruchamianie środowiska DEV...%C_RESET%
call "%~dp0START_DEV_GUI.bat" %2 %3 %4 %5
set "EXIT_CODE=%ERRORLEVEL%"
goto :end_action

:dev_alt
cls
echo.
echo %C_CYAN%[W] Uruchamianie trybu lekkiego [No-Watch]...%C_RESET%
call "%~dp0START_DEV_GUI.bat" --no-watch
set "EXIT_CODE=%ERRORLEVEL%"
goto :end_action

:run_prod
cls
echo.
echo %C_CYAN%[R] Uruchamianie wersji produkcyjnej...%C_RESET%
set "APP_EXE=%~dp0src-tauri\target\release\visiglot.exe"
if not exist "!APP_EXE!" set "APP_EXE=%~dp0src-tauri\target\release\Visiglot.exe"
if not exist "!APP_EXE!" set "APP_EXE=%~dp0src-tauri\target\release\ocr-subtitle-translator.exe"
if not exist "!APP_EXE!" (
    echo %C_YELLOW%[UWAGA] Brak pliku produkcyjnego: !APP_EXE!%C_RESET%
    echo Skompiluj projekt opcją [3] Buduj.
    set "EXIT_CODE=1"
) else (
    start "" "!APP_EXE!"
    echo %C_GREEN%  ✓ Aplikacja została uruchomiona w tle.%C_RESET%
    set "EXIT_CODE=0"
)
goto :end_action

:build
cls
echo.
echo %C_CYAN%[3] Kompilacja produkcyjna [Tauri 2 + Vite]...%C_RESET%
call npx tauri build %2 %3 %4 %5
set "EXIT_CODE=%ERRORLEVEL%"
if "!EXIT_CODE!"=="0" (
    echo.
    echo %C_GREEN%  ✓ Kompilacja produkcyjna zakończona sukcesem!%C_RESET%
    echo %C_WHITE%  Plik wykonywalny: src-tauri\target\release\visiglot.exe%C_RESET%
) else (
    echo.
    echo %C_RED%  ✗ Błąd podczas kompilacji produkcyjnej [kod: !EXIT_CODE!].%C_RESET%
)
goto :end_action

:tests
cls
echo.
echo %C_CYAN%[T] Uruchamianie testów weryfikacyjnych...%C_RESET%
echo.
echo %C_CYAN%[1/2] Testy jednostkowe Rust [Cargo]...%C_RESET%
call cargo test --manifest-path src-tauri/Cargo.toml
set "EXIT_CODE=%ERRORLEVEL%"
if "!EXIT_CODE!"=="0" (
    echo.
    echo %C_CYAN%[2/2] Weryfikacja typów TypeScript [tsc]...%C_RESET%
    call npx tsc -b --noEmit
    set "EXIT_CODE=!ERRORLEVEL!"
)
if "!EXIT_CODE!"=="0" (
    echo.
    echo %C_GREEN%  ✓ Wszystkie testy i weryfikacje zakończone pomyślnie!%C_RESET%
) else (
    echo.
    echo %C_RED%  ✗ Wykryto błędy w testach lub kodzie [kod: !EXIT_CODE!].%C_RESET%
)
goto :end_action

:update
cls
echo.
echo %C_CYAN%[U] Aktualizacja repozytorium i pakietów...%C_RESET%
call git pull
echo.
echo %C_CYAN%Instalowanie zależności npm...%C_RESET%
call npm install
set "EXIT_CODE=%ERRORLEVEL%"
goto :end_action

:diagnostics
cls
echo.
echo   %C_CYAN%╭────────────────────────────────────────────────────────────────────────╮%C_RESET%
echo   %C_CYAN%│%C_RESET%             %C_BOLD%%C_WHITE%DIAGNOSTYKA ŚRODOWISKA I SPRZĘTU [VISIGLOT]%C_RESET%             %C_CYAN%│%C_RESET%
echo   %C_CYAN%╰────────────────────────────────────────────────────────────────────────╯%C_RESET%
echo.
where git >nul 2>&1 && for /f "tokens=*" %%v in ('git --version') do echo     Git:           %C_GREEN%%%v%C_RESET%
where node >nul 2>&1 && for /f "tokens=*" %%v in ('node --version') do echo     Node.js:       %C_GREEN%%%v%C_RESET%
where npm >nul 2>&1 && for /f "tokens=*" %%v in ('npm --version') do echo     npm:           %C_GREEN%%%v%C_RESET%
where cargo >nul 2>&1 && for /f "tokens=*" %%v in ('cargo --version') do echo     Cargo:         %C_GREEN%%%v%C_RESET%
where rustc >nul 2>&1 && for /f "tokens=*" %%v in ('rustc --version') do echo     Rust Compiler: %C_GREEN%%%v%C_RESET%
call npx tauri --version >nul 2>&1 && for /f "tokens=*" %%v in ('call npx tauri --version 2^>nul') do echo     Tauri CLI:     %C_GREEN%%%v%C_RESET%
where nvidia-smi >nul 2>&1 && for /f "delims=" %%g in ('nvidia-smi "--query-gpu=name,driver_version,memory.total" "--format=csv,noheader"') do echo     GPU NVIDIA:    %C_GREEN%%%g%C_RESET%
for /f "tokens=2,*" %%a in ('reg query "HKLM\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" /v pv 2^>nul ^| findstr "pv"') do echo     WebView2:      %C_GREEN%%%b%C_RESET%
set "EXIT_CODE=0"
goto :end_action

:repair_cache
set "IS_SILENT=0"
if /i "%~1"=="--silent" set "IS_SILENT=1"
if /i "%~2"=="--silent" set "IS_SILENT=1"
if /i "%~1"=="-s" set "IS_SILENT=1"
if /i "%~2"=="-s" set "IS_SILENT=1"

if "%IS_SILENT%"=="0" (
    cls
    echo.
    echo   %C_YELLOW%╭────────────────────────────────────────────────────────────────────────╮%C_RESET%
    echo   %C_YELLOW%│%C_RESET%              %C_BOLD%%C_YELLOW%VISIGLOT - NAPRAWA PAMIĘCI PODRĘCZNEJ%C_RESET%               %C_YELLOW%│%C_RESET%
    echo   %C_YELLOW%╰────────────────────────────────────────────────────────────────────────╯%C_RESET%
    echo.
    echo   %C_WHITE%Procedura przywraca spójność środowiska i zwalnia zablokowane pliki%C_RESET%
    echo   %C_GRAY%bez naruszania procesów innych aplikacji uruchomionych w systemie.%C_RESET%
    echo   %C_GRAY%────────────────────────────────────────────────────────────────────────%C_RESET%
    echo.
    echo   %C_CYAN%[1/4] Zamykanie zablokowanych procesów aplikacji [visiglot]...%C_RESET%
)

taskkill /F /T /IM visiglot.exe >nul 2>&1
taskkill /F /T /IM Visiglot.exe >nul 2>&1
taskkill /F /T /IM ocr-subtitle-translator.exe >nul 2>&1
taskkill /F /T /IM ocr_subtitle_translator.exe >nul 2>&1
for /f "tokens=5" %%p in ('netstat -ano -p tcp ^| findstr /R /C:":5173 .*LISTENING"') do (
    if not "%%p"=="0" taskkill /F /PID %%p >nul 2>&1
)
if exist "%LOCALAPPDATA%\com.azornes.visiglot\EBWebView\Default\LOCK" del /f /q "%LOCALAPPDATA%\com.azornes.visiglot\EBWebView\Default\LOCK" >nul 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Process -Name 'visiglot','Visiglot','ocr-subtitle-translator','ocr_subtitle_translator' -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }" >nul 2>&1
ping 127.0.0.1 -n 2 >nul

if "%IS_SILENT%"=="0" (
    echo   %C_CYAN%[2/4] Czyszczenie uszkodzonej pamięci podręcznej kompilatora i bundlera...%C_RESET%
)
if exist "target\debug\incremental" rd /s /q "target\debug\incremental" >nul 2>&1
if exist "src-tauri\target\debug\incremental" rd /s /q "src-tauri\target\debug\incremental" >nul 2>&1
if exist "node_modules\.vite" rd /s /q "node_modules\.vite" >nul 2>&1
if exist "dist" rd /s /q "dist" >nul 2>&1

if "%IS_SILENT%"=="0" (
    echo   %C_CYAN%[3/4] Resetowanie niespójnych metadanych projektu...%C_RESET%
)
del /f /q "%TEMP%\hovermenu_visiglot_*.exe" >nul 2>&1
del /f /q "%TEMP%\hovermenu_ocr_translator_*.exe" >nul 2>&1

if "%IS_SILENT%"=="0" (
    echo   %C_CYAN%[4/4] Gotowe!%C_RESET%
    echo.
    echo   %C_GREEN%╭────────────────────────────────────────────────────────────────────────╮%C_RESET%
    echo   %C_GREEN%│%C_RESET%            %C_BOLD%%C_GREEN%PAMIĘĆ PODRĘCZNA ZOSTAŁA POMYŚLNIE NAPRAWIONA%C_RESET%            %C_GREEN%│%C_RESET%
    echo   %C_GREEN%╰────────────────────────────────────────────────────────────────────────╯%C_RESET%
    echo.
    echo   %C_WHITE%Możesz teraz bezpiecznie uruchomić lub skompilować projekt.%C_RESET%
    echo.
    pause
    goto :menu
)
exit /b 0

:run_dropped_folder
cls
echo.
echo %C_CYAN%Przetwarzanie folderu przeciągniętego na skrypt: %C_WHITE%!DROPPED_DIR!%C_RESET%
set "APP_EXE=%~dp0src-tauri\target\release\visiglot.exe"
if not exist "!APP_EXE!" set "APP_EXE=%~dp0src-tauri\target\release\Visiglot.exe"
if not exist "!APP_EXE!" set "APP_EXE=%~dp0src-tauri\target\release\ocr-subtitle-translator.exe"
if exist "!APP_EXE!" (
    start "" "!APP_EXE!" "!DROPPED_DIR!"
    echo %C_GREEN%  ✓ Uruchomiono aplikację z przekazanym folderem.%C_RESET%
) else (
    echo %C_YELLOW%[INFO] Wersja produkcyjna nie jest jeszcze zbudowana.%C_RESET%
    echo %C_CYAN%Uruchamianie aplikacji w środowisku deweloperskim...%C_RESET%
    call "%~dp0START_DEV_GUI.bat"
)
set "EXIT_CODE=0"
goto :end_action

:help
cls
echo.
echo   %C_CYAN%╭────────────────────────────────────────────────────────────────────────╮%C_RESET%
echo   %C_CYAN%│%C_RESET%             %C_BOLD%%C_WHITE%VISIGLOT LAUNCHER - POMOC I DYSPOZYTOR CLI%C_RESET%             %C_CYAN%│%C_RESET%
echo   %C_CYAN%╰────────────────────────────────────────────────────────────────────────╯%C_RESET%
echo.
echo   Sposób użycia:
echo     START_MENU.bat [parametr]
echo.
echo   Dostępne parametry CLI:
echo     dev, 1         ▸ Uruchom środowisko deweloperskie
echo     w, dev_alt     ▸ Uruchom tryb lekki [bez watchera]
echo     r, run, prod   ▸ Uruchom wersję produkcyjną
echo     build, 3       ▸ Kompilacja produkcyjna
echo     test, t        ▸ Uruchomienie testów
echo     update, u      ▸ Aktualizacja repozytorium
echo     diag, d        ▸ Diagnostyka narzędzi i sprzętu
echo     repair, c      ▸ Naprawa i reset cache [--silent dla trybu bezgłowego]
echo     classic        ▸ Uruchom klasyczne menu tekstowe CMD
echo     help, -h       ▸ Wyświetlenie pomocy
echo     0, exit, q     ▸ Wyjście
echo.
set "EXIT_CODE=0"
goto :end_action

:end_action
if "!IS_CLI!"=="1" (
    endlocal
    exit /b !EXIT_CODE!
)
echo.
echo %C_GRAY%────────────────────────────────────────────────────────────────────────%C_RESET%
echo Operacja zakończona. Naciśnij dowolny klawisz, aby wrócić do menu...
pause >nul
goto :menu

:end
cls
echo.
echo %C_CYAN%Dziękujemy za korzystanie z Visiglot. Do widzenia!%C_RESET%
echo.
endlocal
exit /b 0
*/

// ============================================================================
// SILNIK INTERAKTYWNEGO MENU (C# polyglot - Win32 Console API)
// Odporny na przewijanie (scroll-immune), z 2-liniowymi nagłówkami sekcji
// ============================================================================
using System;
using System.IO;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

class MenuItem {
    public string Key; public string Title; public string Desc;
    public string Badge; public int ActionId; public int LineY;
    public MenuItem(string key, string title, string desc, string badge, int actionId) {
        Key = key; Title = title; Desc = desc; Badge = badge; ActionId = actionId;
    }
}
class SectionHeader { public string Title; public int LineY; public SectionHeader(string title) { Title = title; } }

class InteractiveMenu {
    const uint ENABLE_MOUSE_INPUT = 0x0010;
    const uint ENABLE_EXTENDED_FLAGS = 0x0080;
    const uint ENABLE_QUICK_EDIT_MODE = 0x0040;
    const uint ENABLE_WINDOW_INPUT = 0x0008;
    const uint GENERIC_READ = 0x80000000;
    const uint GENERIC_WRITE = 0x40000000;
    const uint FILE_SHARE_READ = 1;
    const uint FILE_SHARE_WRITE = 2;
    const uint OPEN_EXISTING = 3;

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Auto)]
    static extern IntPtr CreateFile(string lpFileName, uint dwDesiredAccess, uint dwShareMode,
        IntPtr lpSecurityAttributes, uint dwCreationDisposition, uint dwFlagsAndAttributes, IntPtr hTemplateFile);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr GetStdHandle(int nStdHandle);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetConsoleMode(IntPtr hConsoleHandle, out uint lpMode);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetConsoleMode(IntPtr hConsoleHandle, uint dwMode);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool ReadConsoleInputW(IntPtr hConsoleInput, [Out] INPUT_RECORD[] lpBuffer, uint nLength, out uint lpNumberOfEventsRead);

    [StructLayout(LayoutKind.Explicit)]
    struct INPUT_RECORD {
        [FieldOffset(0)] public ushort EventType;
        [FieldOffset(4)] public KEY_EVENT_RECORD KeyEvent;
        [FieldOffset(4)] public MOUSE_EVENT_RECORD MouseEvent;
    }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct KEY_EVENT_RECORD {
        public int bKeyDown; public ushort wRepeatCount; public ushort wVirtualKeyCode;
        public ushort wVirtualScanCode; public char UnicodeChar; public uint dwControlKeyState;
    }
    [StructLayout(LayoutKind.Sequential)] struct COORD { public short X; public short Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct MOUSE_EVENT_RECORD {
        public COORD dwMousePosition; public uint dwButtonState;
        public uint dwControlKeyState; public uint dwEventFlags;
    }
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd, uint gaFlags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }

    static int Main(string[] args) {
        IntPtr hIn = IntPtr.Zero; uint origMode = 0; bool origCursor = true; int currentY = 0;
        try {
            if (!Environment.UserInteractive) return 255;
            try { Console.OutputEncoding = System.Text.Encoding.UTF8; } catch {}

            hIn = CreateFile("CONIN$", GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, IntPtr.Zero, OPEN_EXISTING, 0, IntPtr.Zero);
            if (hIn == IntPtr.Zero || hIn.ToInt64() == -1) hIn = GetStdHandle(-10);
            if (!GetConsoleMode(hIn, out origMode)) return 255;

            // Sprawdzenie stanu gotowości binarek projektu
            string curDir = Directory.GetCurrentDirectory();
            bool buildReady = File.Exists(Path.Combine(curDir, @"src-tauri\target\release\visiglot.exe")) || File.Exists(Path.Combine(curDir, @"src-tauri\target\release\Visiglot.exe")) || File.Exists(Path.Combine(curDir, @"src-tauri\target\release\ocr-subtitle-translator.exe"));
            string buildBadge = buildReady ? "[● GOTOWY]" : "[○ BRAK]";

            List<object> layout = new List<object>();
            List<MenuItem> options = new List<MenuItem>();
            Action<string> addHeader = (h) => layout.Add(new SectionHeader(h));
            Action<string, string, string, string, int> addOpt = (k, t, d, b, id) => {
                var item = new MenuItem(k, t, d, b, id);
                layout.Add(item); options.Add(item);
            };

            addHeader("[1] URUCHAMIANIE PROGRAMU");
            addOpt("1", "Główny DEV", "Uruchom środowisko deweloperskie", "", 1);
            addOpt("W", "DEV [Tryb lekki]", "Uruchomienie bez watchera / headless", "", 2);
            addOpt("R", "Wersja produkcyjna", "Uruchom gotowy plik wykonywalny", buildBadge, 3);

            addHeader("[2] BUDOWANIE I WYDANIA");
            addOpt("3", "Zbuduj projekt", "Pełna kompilacja produkcyjna", "", 4);

            addHeader("[3] NARZĘDZIA I KONSERWACJA");
            addOpt("T", "Testy projektu", "Uruchomienie testów weryfikacyjnych", "", 5);
            addOpt("U", "Aktualizacja repo", "Git pull + instalacja zależności", "", 6);
            addOpt("D", "Diagnostyka środowiska", "Wersje narzędzi, porty, stan GPU", "", 7);
            addOpt("C", "Czyszczenie cache", "Naprawa i reset pamięci podręcznej", "", 8);

            addHeader("[0] WYJŚCIE");
            addOpt("0", "Zamknij launcher", "Zakończ działanie programu", "", 0);

            // Obliczenie wymaganych linii bufora (ochrona przed scrollem)
            int totalLinesNeeded = 4 /* ramka */ + 1;
            foreach (var item in layout) {
                if (item is SectionHeader) totalLinesNeeded += 3;
                else if (item is MenuItem) totalLinesNeeded += 1;
            }
            totalLinesNeeded += 4; // stopka + zapas

            int targetWidth = 85;
            int targetHeight = Math.Max(42, totalLinesNeeded);

            // 1. Aktywne powiększenie fizycznego okna konsoli
            try { Console.Write("\x1b[8;42;85t"); } catch {}
            try {
                IntPtr con = GetConsoleWindow();
                if (con != IntPtr.Zero) {
                    IntPtr root = GetAncestor(con, 2 /* GA_ROOT */);
                    IntPtr target = (root != IntPtr.Zero) ? root : con;
                    RECT r;
                    if (GetWindowRect(target, out r)) {
                        int curW = r.Right - r.Left;
                        int curH = r.Bottom - r.Top;
                        int minW = 760;
                        int minH = 820;
                        if (curW < minW || curH < minH) {
                            SetWindowPos(target, IntPtr.Zero, 0, 0, Math.Max(curW, minW), Math.Max(curH, minH), 0x0002 /* SWP_NOMOVE */ | 0x0004 /* SWP_NOZORDER */);
                        }
                    }
                }
            } catch {}

            // 2. KLUCZOWA SYNCHRONIZACJA: Czekamy aż Windows Terminal i ConPTY przetworzą WM_SIZE
            Thread.Sleep(120);

            // 3. Ustawienie bufora konsoli
            try {
                if (Console.BufferWidth < targetWidth) Console.BufferWidth = targetWidth;
                if (Console.WindowWidth < targetWidth) Console.WindowWidth = Math.Min(targetWidth, Console.LargestWindowWidth);
                if (Console.BufferHeight < targetHeight) Console.BufferHeight = targetHeight;
                if (Console.WindowHeight < targetHeight) Console.WindowHeight = Math.Min(targetHeight, Console.LargestWindowHeight);
            } catch {}

            uint targetMode = (origMode | ENABLE_MOUSE_INPUT | ENABLE_EXTENDED_FLAGS | ENABLE_WINDOW_INPUT) & ~ENABLE_QUICK_EDIT_MODE;
            SetConsoleMode(hIn, targetMode);
            try { origCursor = Console.CursorVisible; Console.CursorVisible = false; } catch {}

            try { Console.SetWindowPosition(0, 0); } catch {}
            Console.Clear();
            int contentWidth = 76;
            int btnWidth = Math.Min(contentWidth - 2, Math.Max(20, Console.WindowWidth - 4));

            Console.ForegroundColor = ConsoleColor.Cyan;
            Console.WriteLine("  ╭" + "".PadRight(contentWidth - 2, '─') + "╮");
            Console.Write("  │                            ");
            Console.ForegroundColor = ConsoleColor.White;
            Console.Write("VISIGLOT LAUNCHER");
            Console.ForegroundColor = ConsoleColor.Cyan;
            Console.WriteLine("                             │");
            Console.WriteLine("  ╰" + "".PadRight(contentWidth - 2, '─') + "╯");
            Console.ResetColor();

            int startY = Console.CursorTop;
            currentY = startY;

            // Rysowanie sekcji (elegancki 2-liniowy nagłówek z odstępem wzorem Veyriku)
            foreach (var item in layout) {
                if (item is SectionHeader) {
                    if (currentY > startY) currentY++;
                    var sh = (SectionHeader)item;
                    sh.LineY = currentY;
                    Console.SetCursorPosition(2, currentY++);
                    Console.ForegroundColor = ConsoleColor.Cyan;
                    Console.Write(sh.Title);
                    Console.ResetColor();

                    Console.SetCursorPosition(2, currentY++);
                    Console.ForegroundColor = ConsoleColor.DarkGray;
                    Console.Write("".PadRight(btnWidth, '─'));
                    Console.ResetColor();
                } else if (item is MenuItem) {
                    ((MenuItem)item).LineY = currentY++;
                }
            }

            Action<int, bool> drawOption = (idx, isHover) => {
                var mi = options[idx];
                Console.SetCursorPosition(2, mi.LineY);
                if (isHover) {
                    Console.BackgroundColor = ConsoleColor.Cyan;
                    Console.ForegroundColor = ConsoleColor.Black;
                    string line = string.Format(" ► [{0}]  {1,-24} ▸ {2}", mi.Key, mi.Title, mi.Desc);
                    if (!string.IsNullOrEmpty(mi.Badge)) line += "  " + mi.Badge;
                    if (line.Length > btnWidth) line = line.Substring(0, btnWidth);
                    else line = line.PadRight(btnWidth);
                    Console.Write(line);
                } else {
                    Console.BackgroundColor = ConsoleColor.Black;
                    Console.ForegroundColor = ConsoleColor.Cyan;
                    Console.Write("   [");
                    Console.ForegroundColor = (mi.Key == "0") ? ConsoleColor.Yellow : ConsoleColor.White;
                    Console.Write(mi.Key);
                    Console.ForegroundColor = ConsoleColor.Cyan;
                    Console.Write("]  ");

                    Console.ForegroundColor = ConsoleColor.White;
                    Console.Write(string.Format("{0,-24}", mi.Title));
                    Console.ForegroundColor = ConsoleColor.DarkGray;
                    Console.Write(" ▸ ");
                    Console.ForegroundColor = ConsoleColor.Gray;
                    Console.Write(mi.Desc);

                    int written = 3 + 1 + mi.Key.Length + 1 + 2 + 24 + 3 + mi.Desc.Length;
                    if (!string.IsNullOrEmpty(mi.Badge)) {
                        Console.Write("  "); written += 2;
                        if (mi.Badge.Contains("GOTOWY")) Console.ForegroundColor = ConsoleColor.Green;
                        else Console.ForegroundColor = ConsoleColor.Yellow;
                        Console.Write(mi.Badge); written += mi.Badge.Length;
                    }
                    if (btnWidth > written) {
                        Console.BackgroundColor = ConsoleColor.Black;
                        Console.Write("".PadRight(btnWidth - written));
                    }
                }
                Console.ResetColor();
            };

            for (int i = 0; i < options.Count; i++) drawOption(i, i == 0);

            Console.SetCursorPosition(2, currentY++);
            Console.ForegroundColor = ConsoleColor.DarkGray;
            Console.Write("".PadRight(btnWidth, '─'));
            Console.ResetColor();

            Console.SetCursorPosition(2, currentY++);
            Console.ForegroundColor = ConsoleColor.DarkGray;
            // Write zamiast WriteLine zapobiega niepożądanemu scrollowi przy dolnej krawędzi
            Console.Write(" [Myszka: klik | Strzałki: ↑ ↓ + Enter | Klawisze: skróty | Esc/Q: wyjście]".PadRight(btnWidth));
            Console.ResetColor();

            INPUT_RECORD[] record = new INPUT_RECORD[1];
            uint read = 0; int selected = -1; int currentHover = 0;
            int lastMouseX = -1; int lastMouseY = -1; int consecutiveErrors = 0;

            while (true) {
                if (!ReadConsoleInputW(hIn, record, 1, out read) || read == 0) {
                    consecutiveErrors++;
                    if (consecutiveErrors > 10) return 255;
                    Thread.Sleep(20);
                    continue;
                }
                consecutiveErrors = 0;
                var evt = record[0];

                // Obsługa myszy (LPM + ruch kursora)
                if (evt.EventType == 0x0002) {
                    var m = evt.MouseEvent;
                    int mx = m.dwMousePosition.X; int my = m.dwMousePosition.Y;
                    if ((m.dwButtonState & 1) != 0 && m.dwEventFlags == 0) {
                        for (int i = 0; i < options.Count; i++) {
                            if (my == options[i].LineY && mx >= 2 && mx < 2 + btnWidth) {
                                drawOption(currentHover, false); drawOption(i, true);
                                Thread.Sleep(80); selected = options[i].ActionId; break;
                            }
                        }
                        if (selected >= 0) break;
                    }
                    if (m.dwEventFlags == 1 && (mx != lastMouseX || my != lastMouseY)) {
                        lastMouseX = mx; lastMouseY = my;
                        int hoverIdx = -1;
                        for (int i = 0; i < options.Count; i++) {
                            if (my == options[i].LineY && mx >= 2 && mx < 2 + btnWidth) { hoverIdx = i; break; }
                        }
                        if (hoverIdx >= 0 && hoverIdx != currentHover) {
                            drawOption(currentHover, false); drawOption(hoverIdx, true); currentHover = hoverIdx;
                        }
                    }
                }
                // Obsługa klawiatury (Strzałki, Enter, Spacja, Esc, Hotkeye)
                else if (evt.EventType == 0x0001 && evt.KeyEvent.bKeyDown != 0) {
                    var key = (ConsoleKey)evt.KeyEvent.wVirtualKeyCode;
                    char ch = evt.KeyEvent.UnicodeChar;
                    char upCh = char.ToUpper(ch);

                    if (key == ConsoleKey.UpArrow) {
                        int next = (currentHover - 1 + options.Count) % options.Count;
                        drawOption(currentHover, false); drawOption(next, true); currentHover = next;
                    } else if (key == ConsoleKey.DownArrow) {
                        int next = (currentHover + 1) % options.Count;
                        drawOption(currentHover, false); drawOption(next, true); currentHover = next;
                    } else if (key == ConsoleKey.Enter || key == ConsoleKey.Spacebar) {
                        selected = options[currentHover].ActionId;
                        drawOption(currentHover, true); Thread.Sleep(80); break;
                    } else if (key == ConsoleKey.Escape || upCh == 'Q') {
                        selected = 0; break;
                    } else {
                        for (int i = 0; i < options.Count; i++) {
                            if (options[i].Key.Equals(upCh.ToString(), StringComparison.OrdinalIgnoreCase)) {
                                drawOption(currentHover, false); drawOption(i, true);
                                currentHover = i; Thread.Sleep(80); selected = options[i].ActionId; break;
                            }
                        }
                        if (selected >= 0) break;
                    }
                }
            }
            return selected;
        } catch {
            return 255;
        } finally {
            if (hIn != IntPtr.Zero && origMode != 0) SetConsoleMode(hIn, origMode);
            try { Console.CursorVisible = origCursor; } catch {}
            Console.ResetColor();
            try { Console.SetCursorPosition(0, Math.Min(Console.BufferHeight - 1, currentY + 1)); } catch {}
        }
    }
}
