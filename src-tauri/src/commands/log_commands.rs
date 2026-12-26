use serde::{Deserialize, Serialize};
use tauri::Manager;

#[derive(Debug, Serialize, Deserialize)]
pub struct SystemDiagnostics {
    pub app_version: String,
    pub os: String,
    pub arch: String,
    pub log_dir: String,
    pub log_file: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProcessResourceMetrics {
    pub rss_mb: f64,
    pub private_mb: f64,
    pub peak_rss_mb: f64,
    pub cpu_time_ms: u64,
    pub source: String,
}

#[cfg(target_os = "windows")]
fn sample_process_resource_metrics() -> ProcessResourceMetrics {
    #[repr(C)]
    #[allow(non_snake_case)]
    struct WinProcessMemoryCountersEx {
        cb: u32,
        PageFaultCount: u32,
        PeakWorkingSetSize: usize,
        WorkingSetSize: usize,
        QuotaPeakPagedPoolUsage: usize,
        QuotaPagedPoolUsage: usize,
        QuotaPeakNonPagedPoolUsage: usize,
        QuotaNonPagedPoolUsage: usize,
        PagefileUsage: usize,
        PeakPagefileUsage: usize,
        PrivateUsage: usize,
    }

    #[repr(C)]
    #[allow(non_snake_case)]
    #[derive(Default, Clone, Copy)]
    struct WinFileTime {
        dwLowDateTime: u32,
        dwHighDateTime: u32,
    }

    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetCurrentProcess() -> *mut core::ffi::c_void;
        fn K32GetProcessMemoryInfo(
            process: *mut core::ffi::c_void,
            ppsmem_counters: *mut WinProcessMemoryCountersEx,
            cb: u32,
        ) -> i32;
        fn GetProcessTimes(
            h_process: *mut core::ffi::c_void,
            lp_creation_time: *mut WinFileTime,
            lp_exit_time: *mut WinFileTime,
            lp_kernel_time: *mut WinFileTime,
            lp_user_time: *mut WinFileTime,
        ) -> i32;
    }

    let mut pmc = WinProcessMemoryCountersEx {
        cb: std::mem::size_of::<WinProcessMemoryCountersEx>() as u32,
        PageFaultCount: 0,
        PeakWorkingSetSize: 0,
        WorkingSetSize: 0,
        QuotaPeakPagedPoolUsage: 0,
        QuotaPagedPoolUsage: 0,
        QuotaPeakNonPagedPoolUsage: 0,
        QuotaNonPagedPoolUsage: 0,
        PagefileUsage: 0,
        PeakPagefileUsage: 0,
        PrivateUsage: 0,
    };

    let mut creation = WinFileTime::default();
    let mut exit = WinFileTime::default();
    let mut kernel = WinFileTime::default();
    let mut user = WinFileTime::default();

    let (mem_ok, time_ok) = unsafe {
        let proc_handle = GetCurrentProcess();
        let m_ok = K32GetProcessMemoryInfo(proc_handle, &mut pmc, pmc.cb) != 0;
        let t_ok = GetProcessTimes(
            proc_handle,
            &mut creation,
            &mut exit,
            &mut kernel,
            &mut user,
        ) != 0;
        (m_ok, t_ok)
    };

    let to_ms = |ft: WinFileTime| -> u64 {
        let ticks = ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64);
        ticks / 10_000
    };

    let round1 =
        |bytes: usize| -> f64 { ((bytes as f64 / (1024.0 * 1024.0)) * 10.0).round() / 10.0 };

    ProcessResourceMetrics {
        rss_mb: if mem_ok {
            round1(pmc.WorkingSetSize)
        } else {
            0.0
        },
        private_mb: if mem_ok {
            round1(pmc.PrivateUsage)
        } else {
            0.0
        },
        peak_rss_mb: if mem_ok {
            round1(pmc.PeakWorkingSetSize)
        } else {
            0.0
        },
        cpu_time_ms: if time_ok {
            to_ms(kernel) + to_ms(user)
        } else {
            0
        },
        source: "win32_kernel".to_string(),
    }
}

#[cfg(target_os = "linux")]
fn sample_process_resource_metrics() -> ProcessResourceMetrics {
    let mut rss_kb: f64 = 0.0;
    let mut peak_kb: f64 = 0.0;
    let mut private_kb: f64 = 0.0;

    if let Ok(status) = std::fs::read_to_string("/proc/self/status") {
        for line in status.lines() {
            let mut parts = line.split_whitespace();
            let Some(key) = parts.next() else { continue };
            let Some(val_str) = parts.next() else {
                continue;
            };
            let Ok(val) = val_str.parse::<f64>() else {
                continue;
            };
            match key {
                "VmRSS:" => rss_kb = val,
                "VmHWM:" => peak_kb = val,
                "RssAnon:" => private_kb = val,
                _ => {}
            }
        }
    }

    let mut cpu_time_ms: u64 = 0;
    if let Ok(stat) = std::fs::read_to_string("/proc/self/stat") {
        if let Some(rparen) = stat.rfind(')') {
            let fields: Vec<&str> = stat[rparen + 1..].split_whitespace().collect();
            if fields.len() > 12 {
                let utime: u64 = fields[11].parse().unwrap_or(0);
                let stime: u64 = fields[12].parse().unwrap_or(0);
                cpu_time_ms = (utime + stime) * 10;
            }
        }
    }

    let round1 = |kb: f64| -> f64 { ((kb / 1024.0) * 10.0).round() / 10.0 };
    ProcessResourceMetrics {
        rss_mb: round1(rss_kb),
        private_mb: round1(if private_kb > 0.0 { private_kb } else { rss_kb }),
        peak_rss_mb: round1(if peak_kb > 0.0 { peak_kb } else { rss_kb }),
        cpu_time_ms,
        source: "procfs".to_string(),
    }
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn sample_process_resource_metrics() -> ProcessResourceMetrics {
    ProcessResourceMetrics {
        rss_mb: 0.0,
        private_mb: 0.0,
        peak_rss_mb: 0.0,
        cpu_time_ms: 0,
        source: "unsupported".to_string(),
    }
}

#[tauri::command]
pub async fn get_process_resource_metrics() -> Result<ProcessResourceMetrics, String> {
    Ok(sample_process_resource_metrics())
}

#[tauri::command]
pub async fn log_client_message(
    level: String,
    source: String,
    message: String,
) -> Result<(), String> {
    let src = if source.trim().is_empty() {
        "Frontend".to_string()
    } else {
        format!("Frontend::{}", source.trim())
    };

    match level.to_lowercase().as_str() {
        "error" => log::error!("[{}] {}", src, message),
        "warn" | "warning" => log::warn!("[{}] {}", src, message),
        "debug" => log::debug!("[{}] {}", src, message),
        _ => log::info!("[{}] {}", src, message),
    }

    Ok(())
}

#[tauri::command]
pub async fn open_logs_folder(app: tauri::AppHandle) -> Result<String, String> {
    let log_dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
    crate::commands::reveal_path_in_explorer(&log_dir)?;
    Ok(log_dir.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn get_system_diagnostics(app: tauri::AppHandle) -> Result<SystemDiagnostics, String> {
    let log_dir = app
        .path()
        .app_log_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("visiglot").join("logs"));
    let log_file = log_dir.join("Visiglot.log");

    Ok(SystemDiagnostics {
        app_version: app.package_info().version.to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        log_dir: log_dir.to_string_lossy().to_string(),
        log_file: log_file.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn get_recent_backend_logs(
    app: tauri::AppHandle,
    lines: Option<usize>,
) -> Result<Vec<String>, String> {
    let log_dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
    let log_file = log_dir.join("Visiglot.log");

    if !log_file.exists() {
        return Ok(Vec::new());
    }

    let count = lines.unwrap_or(200);
    let content = std::fs::read_to_string(&log_file).map_err(|e| {
        format!(
            "Nie można odczytać pliku logów ({}): {}",
            log_file.display(),
            e
        )
    })?;

    let all_lines: Vec<String> = content.lines().map(|s| s.to_string()).collect();
    let total = all_lines.len();
    if total <= count {
        Ok(all_lines)
    } else {
        Ok(all_lines[total - count..].to_vec())
    }
}
