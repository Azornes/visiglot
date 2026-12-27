use abi_stable::std_types::{RBoxError, ROk, RResult, RStr, RString};
use ocr_translator_sdk::*;
use std::collections::{HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[cfg(windows)]
use windows::{
    Win32::Foundation::{HWND, INVALID_HANDLE_VALUE, LPARAM},
    Win32::Storage::FileSystem::{PIPE_ACCESS_DUPLEX, ReadFile},
    Win32::System::Pipes::{
        ConnectNamedPipe, CreateNamedPipeW, DisconnectNamedPipe, PIPE_READMODE_MESSAGE,
        PIPE_TYPE_MESSAGE, PIPE_WAIT,
    },
    Win32::System::ProcessStatus::GetModuleFileNameExW,
    Win32::System::Threading::{OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_VM_READ},
    Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
        IsWindowVisible,
    },
    core::BOOL,
};

pub fn detect_anticheat(name: &str, title: &str) -> (bool, Option<String>) {
    let lower_name = name.to_lowercase();
    let lower_title = title.to_lowercase();

    let matches_any = |keywords: &[&str]| {
        keywords
            .iter()
            .any(|k| lower_name.contains(k) || lower_title.contains(k))
    };

    // 1. Riot Vanguard
    if matches_any(&[
        "valorant",
        "vanguard",
        "vgc",
        "vgtray",
        "league of legends",
        "leagueclient",
        "riot vanguard",
    ]) {
        return (true, Some("Riot Vanguard".to_string()));
    }

    // 2. Easy Anti-Cheat (EAC)
    if matches_any(&[
        "easyanticheat",
        "eac",
        "apex",
        "r5apex",
        "fortnite",
        "deadbydaylight",
        "rustclient",
        "eldenring",
        "elden ring",
        "smite",
        "paladins",
        "forhonor",
        "the division",
        "division2",
        "squad",
        "hunt: showdown",
        "huntshowdown",
        "insurgency",
    ]) {
        return (true, Some("Easy Anti-Cheat (EAC)".to_string()));
    }

    // 3. BattlEye
    if matches_any(&[
        "battleye",
        "beservice",
        "rainbowsix",
        "destiny2",
        "pubg",
        "tslgame",
        "escapefromtarkov",
        "tarkov",
        "dayz",
        "arma3",
        "ark: survival",
        "conan exiles",
    ]) {
        return (true, Some("BattlEye".to_string()));
    }

    // 4. HoYoverse Protection (Genshin, Star Rail, ZZZ)
    if matches_any(&[
        "genshinimpact",
        "genshin",
        "starrail",
        "honkaistarrail",
        "zenlesszonezero",
        "zzz",
        "honkai3rd",
        "mhyprot",
        "hoyoverse",
    ]) {
        return (true, Some("HoYoProtect / Anti-Cheat".to_string()));
    }

    // 5. Ricochet (Call of Duty)
    if matches_any(&["cod", "modernwarfare", "warzone", "blackops", "ricochet"]) {
        return (true, Some("Activision Ricochet".to_string()));
    }

    // 6. Valve Anti-Cheat (VAC)
    if matches_any(&[
        "cs2",
        "csgo",
        "counter-strike",
        "dota2",
        "tf2",
        "team fortress",
    ]) {
        return (true, Some("Valve Anti-Cheat (VAC)".to_string()));
    }

    // 7. nProtect GameGuard / Xigncode / ACE / Denuvo Anti-Cheat / EAAC
    if matches_any(&[
        "helldivers2",
        "helldivers",
        "gameguard",
        "nprotect",
        "xigncode",
        "anticheatexpert",
        "denuvo anti-cheat",
        "eaanticheat",
        "ea anti-cheat",
        "fc24",
        "fc25",
    ]) {
        return (
            true,
            Some("Kernel Anti-Cheat (GameGuard/EAAC/ACE)".to_string()),
        );
    }

    // 8. Blizzard Warden / Defense Matrix
    if matches_any(&[
        "overwatch",
        "diablo",
        "world of warcraft",
        "wow.exe",
        "battle.net",
    ]) {
        return (true, Some("Blizzard Warden / Defense Matrix".to_string()));
    }

    // 9. Generic keyword match
    if lower_name.contains("anticheat") || lower_name.contains("anti-cheat") {
        return (true, Some("System Ochrony Anti-Cheat".to_string()));
    }

    (false, None)
}

pub struct TextHookPlugin {
    attached_pid: Arc<Mutex<Option<u32>>>,
    text_queue: Arc<Mutex<VecDeque<String>>>,
    pipe_running: Arc<AtomicBool>,
}

impl Default for TextHookPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl TextHookPlugin {
    pub fn new() -> Self {
        Self {
            attached_pid: Arc::new(Mutex::new(None)),
            text_queue: Arc::new(Mutex::new(VecDeque::new())),
            pipe_running: Arc::new(AtomicBool::new(false)),
        }
    }

    #[cfg(windows)]
    fn start_pipe_server(&self) {
        if self.pipe_running.swap(true, Ordering::SeqCst) {
            return; // Już działa
        }

        let running = Arc::clone(&self.pipe_running);
        let queue = Arc::clone(&self.text_queue);

        thread::spawn(move || {
            let pipe_name: Vec<u16> = r"\\.\pipe\ocr_translator_hook"
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();

            while running.load(Ordering::SeqCst) {
                unsafe {
                    let handle = CreateNamedPipeW(
                        windows::core::PCWSTR(pipe_name.as_ptr()),
                        PIPE_ACCESS_DUPLEX,
                        PIPE_TYPE_MESSAGE | PIPE_READMODE_MESSAGE | PIPE_WAIT,
                        1,
                        8192,
                        8192,
                        0,
                        None,
                    );

                    if handle == INVALID_HANDLE_VALUE {
                        thread::sleep(Duration::from_millis(500));
                        continue;
                    }

                    // Oczekiwanie na podłączenie klienta (gry lub Textractora)
                    let connected = ConnectNamedPipe(handle, None);
                    if connected.is_ok() || connected.unwrap_err().code().0 == 0x80070217u32 as i32
                    {
                        // Klient podłączony - odczytujemy pakiety tekstu
                        let mut buffer = [0u8; 8192];
                        let mut bytes_read = 0u32;

                        while running.load(Ordering::SeqCst) {
                            let read_res =
                                ReadFile(handle, Some(&mut buffer), Some(&mut bytes_read), None);

                            if read_res.is_err() || bytes_read == 0 {
                                break;
                            }

                            // Próba dekodowania jako UTF-8 lub UTF-16
                            let raw_slice = &buffer[..bytes_read as usize];
                            let text = if let Ok(s) = std::str::from_utf8(raw_slice) {
                                s.trim().to_string()
                            } else if raw_slice.len() % 2 == 0 {
                                let u16_slice: Vec<u16> = raw_slice
                                    .as_chunks::<2>()
                                    .0
                                    .iter()
                                    .map(|c| u16::from_le_bytes([c[0], c[1]]))
                                    .collect();
                                String::from_utf16_lossy(&u16_slice).trim().to_string()
                            } else {
                                String::from_utf8_lossy(raw_slice).trim().to_string()
                            };

                            if !text.is_empty()
                                && let Ok(mut q) = queue.lock()
                            {
                                q.push_back(text);
                            }
                        }

                        let _ = DisconnectNamedPipe(handle);
                    }

                    let _ = windows::Win32::Foundation::CloseHandle(handle);
                }
            }
        });
    }
}

impl TextHookEngine for TextHookPlugin {
    fn init(&mut self, _config_json: RStr<'_>) -> RResult<(), RBoxError> {
        ROk(())
    }

    fn list_processes(&self) -> RResult<RString, RBoxError> {
        #[cfg(windows)]
        {
            let list = Vec::new();
            let seen_pids = HashSet::new();

            unsafe extern "system" fn enum_window_callback(hwnd: HWND, lparam: LPARAM) -> BOOL {
                unsafe {
                    if !IsWindowVisible(hwnd).as_bool() {
                        return BOOL(1);
                    }

                    let length = GetWindowTextLengthW(hwnd);
                    if length == 0 {
                        return BOOL(1);
                    }

                    let mut title_buf = vec![0u16; (length + 1) as usize];
                    let read_len = GetWindowTextW(hwnd, &mut title_buf);
                    if read_len == 0 {
                        return BOOL(1);
                    }

                    let title = String::from_utf16_lossy(&title_buf[..read_len as usize])
                        .trim()
                        .to_string();
                    if title.is_empty()
                        || title == "Program Manager"
                        || title == "Default IME"
                        || title == "MSCTFIME UI"
                    {
                        return BOOL(1);
                    }

                    let mut pid = 0u32;
                    GetWindowThreadProcessId(hwnd, Some(&mut pid));
                    if pid == 0 {
                        return BOOL(1);
                    }

                    let ptr = lparam.0 as *mut (Vec<HookProcessInfo>, HashSet<u32>);
                    let (ref mut list, ref mut seen) = *ptr;

                    if seen.insert(pid) {
                        let mut name = String::new();
                        if let Ok(process_handle) =
                            OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, pid)
                        {
                            let mut name_buf = [0u16; 512];
                            let name_len =
                                GetModuleFileNameExW(Some(process_handle), None, &mut name_buf);
                            if name_len > 0 {
                                let full_path =
                                    String::from_utf16_lossy(&name_buf[..name_len as usize]);
                                if let Some(file_name) =
                                    std::path::Path::new(&full_path).file_name()
                                {
                                    name = file_name.to_string_lossy().to_string();
                                }
                            }
                            let _ = windows::Win32::Foundation::CloseHandle(process_handle);
                        }

                        if name.is_empty() {
                            name = format!("Process_{}", pid);
                        }

                        let (is_anticheat_protected, anticheat_name) =
                            detect_anticheat(&name, &title);

                        list.push(HookProcessInfo {
                            pid,
                            name,
                            title,
                            is_anticheat_protected,
                            anticheat_name,
                        });
                    }

                    BOOL(1)
                }
            }

            let mut state: (Vec<HookProcessInfo>, HashSet<u32>) = (list, seen_pids);
            unsafe {
                let _ = EnumWindows(
                    Some(enum_window_callback),
                    LPARAM(&mut state as *mut _ as isize),
                );
            }

            // Sortuj procesy alfabetycznie po tytule okna
            state.0.sort_by_key(|a| a.title.to_lowercase());

            let json = serde_json::to_string(&state.0).unwrap_or_else(|_| "[]".to_string());
            ROk(RString::from(json))
        }

        #[cfg(not(windows))]
        {
            ROk(RString::from("[]"))
        }
    }

    fn attach(&mut self, pid: u32, _hook_params_json: RStr<'_>) -> RResult<(), RBoxError> {
        if let Ok(mut lock) = self.attached_pid.lock() {
            *lock = Some(pid);
        }

        #[cfg(windows)]
        {
            self.start_pipe_server();
        }

        ROk(())
    }

    fn detach(&mut self) -> RResult<(), RBoxError> {
        if let Ok(mut lock) = self.attached_pid.lock() {
            *lock = None;
        }
        self.pipe_running.store(false, Ordering::SeqCst);
        if let Ok(mut q) = self.text_queue.lock() {
            q.clear();
        }
        ROk(())
    }

    fn poll_text(&mut self) -> RResult<RString, RBoxError> {
        if let Ok(mut q) = self.text_queue.lock()
            && let Some(text) = q.pop_front()
        {
            return ROk(RString::from(text));
        }
        ROk(RString::from(""))
    }

    fn is_attached(&self) -> bool {
        self.attached_pid
            .lock()
            .map(|l| l.is_some())
            .unwrap_or(false)
    }
}

export_visiglot_plugin!(name: "Native Game Text Hooker", text_hook: TextHookPlugin::new());
