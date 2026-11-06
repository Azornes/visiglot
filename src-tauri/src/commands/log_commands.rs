use tauri::Manager;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct SystemDiagnostics {
    pub app_version: String,
    pub os: String,
    pub arch: String,
    pub log_dir: String,
    pub log_file: String,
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
    std::fs::create_dir_all(&log_dir).map_err(|e| e.to_string())?;

    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer.exe")
            .arg(&log_dir)
            .spawn()
            .map_err(|e| format!("Nie udało się uruchomić Eksploratora Windows: {}", e))?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        // For non-windows platforms, fallback to open
        let _ = open::that(&log_dir).map_err(|e| e.to_string())?;
    }

    Ok(log_dir.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn get_logs_path(app: tauri::AppHandle) -> Result<String, String> {
    let log_dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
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
        format!("Nie można odczytać pliku logów ({}): {}", log_file.display(), e)
    })?;

    let all_lines: Vec<String> = content.lines().map(|s| s.to_string()).collect();
    let total = all_lines.len();
    if total <= count {
        Ok(all_lines)
    } else {
        Ok(all_lines[total - count..].to_vec())
    }
}
