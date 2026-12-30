use std::path::PathBuf;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Mutex, broadcast, oneshot};

use crate::audiocpp::AudioCppState;
use crate::config::SettingsManager;

const LIVE_STATE_FILENAME: &str = "mcp-live.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveMcpBridgeStatus {
    pub running: bool,
    pub host: String,
    pub port: Option<u16>,
    pub state_file: Option<String>,
}

struct BridgeRuntime {
    port: u16,
    token: String,
    state_file: PathBuf,
    shutdown_tx: oneshot::Sender<()>,
}

#[derive(Default)]
pub struct LiveMcpBridgeManager {
    inner: Mutex<Option<BridgeRuntime>>,
}

impl LiveMcpBridgeManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn status(&self) -> LiveMcpBridgeStatus {
        let guard = self.inner.lock().await;
        match guard.as_ref() {
            Some(rt) => LiveMcpBridgeStatus {
                running: true,
                host: "127.0.0.1".to_string(),
                port: Some(rt.port),
                state_file: Some(rt.state_file.to_string_lossy().to_string()),
            },
            None => LiveMcpBridgeStatus {
                running: false,
                host: "127.0.0.1".to_string(),
                port: None,
                state_file: None,
            },
        }
    }

    pub async fn start(
        &self,
        app: AppHandle,
        settings_manager: Arc<SettingsManager>,
        audiocpp_state: AudioCppState,
    ) -> Result<LiveMcpBridgeStatus, String> {
        {
            let guard = self.inner.lock().await;
            if let Some(rt) = guard.as_ref() {
                return Ok(LiveMcpBridgeStatus {
                    running: true,
                    host: "127.0.0.1".to_string(),
                    port: Some(rt.port),
                    state_file: Some(rt.state_file.to_string_lossy().to_string()),
                });
            }
        }

        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .map_err(|e| format!("Failed binding live MCP bridge on 127.0.0.1: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed reading live MCP bridge port: {e}"))?
            .port();
        let token = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let state_file = settings_manager.app_data_dir().join(LIVE_STATE_FILENAME);
        let state_payload = serde_json::json!({
            "host": "127.0.0.1",
            "port": port,
            "token": token,
            "pid": std::process::id(),
        });
        if let Some(parent) = state_file.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed creating app data directory: {e}"))?;
        }
        std::fs::write(
            &state_file,
            serde_json::to_string_pretty(&state_payload).unwrap_or_default(),
        )
        .map_err(|e| format!("Failed writing mcp-live.json: {e}"))?;

        let (shutdown_tx, mut shutdown_rx) = oneshot::channel::<()>();
        let (events_tx, _) = broadcast::channel::<String>(64);
        let events_srv = events_tx.clone();
        let token_srv = token.clone();
        let sm_srv = settings_manager.clone();
        let ac_srv = audiocpp_state.clone();
        let app_srv = app.clone();

        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut shutdown_rx => {
                        break;
                    }
                    accepted = listener.accept() => {
                        match accepted {
                            Ok((stream, _)) => {
                                let t = token_srv.clone();
                                let sm = sm_srv.clone();
                                let ac = ac_srv.clone();
                                let ah = app_srv.clone();
                                let ev = events_srv.clone();
                                tokio::spawn(async move {
                                    if let Err(err) = handle_connection(stream, &t, ah, sm, ac, ev).await {
                                        log::debug!("[McpBridge] connection closed: {err}");
                                    }
                                });
                            }
                            Err(err) => {
                                log::warn!("[McpBridge] accept error: {err}");
                                break;
                            }
                        }
                    }
                }
            }
        });

        let mut guard = self.inner.lock().await;
        let state_file_str = state_file.to_string_lossy().to_string();
        *guard = Some(BridgeRuntime {
            port,
            token,
            state_file,
            shutdown_tx,
        });
        Ok(LiveMcpBridgeStatus {
            running: true,
            host: "127.0.0.1".to_string(),
            port: Some(port),
            state_file: Some(state_file_str),
        })
    }

    pub async fn stop(&self) -> LiveMcpBridgeStatus {
        let mut guard = self.inner.lock().await;
        if let Some(rt) = guard.take() {
            let _ = rt.shutdown_tx.send(());
            let _ = std::fs::remove_file(&rt.state_file);
            let _ = rt.token;
        }
        LiveMcpBridgeStatus {
            running: false,
            host: "127.0.0.1".to_string(),
            port: None,
            state_file: None,
        }
    }
}

fn parse_auth_bearer(headers: &str) -> Option<&str> {
    for line in headers.lines() {
        if let Some((name, val)) = line.split_once(':')
            && name.trim().eq_ignore_ascii_case("authorization")
        {
            return val.trim().strip_prefix("Bearer ").map(str::trim);
        }
    }
    None
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

async fn write_json_response(
    stream: &mut TcpStream,
    status: &str,
    body: &serde_json::Value,
) -> Result<(), String> {
    let json = serde_json::to_string(body).unwrap_or_else(|_| "{}".to_string());
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{json}",
        json.len()
    );
    stream
        .write_all(resp.as_bytes())
        .await
        .map_err(|e| format!("write error: {e}"))
}

async fn read_http_request(
    stream: &mut TcpStream,
) -> Result<(String, String, String, Vec<u8>), String> {
    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 2048];
    let header_end = loop {
        let n = stream
            .read(&mut tmp)
            .await
            .map_err(|e| format!("read error: {e}"))?;
        if n == 0 {
            return Err("empty request".to_string());
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break pos;
        }
        if buf.len() > 65_536 {
            return Err("headers too large".to_string());
        }
    };

    let header_str = String::from_utf8_lossy(&buf[..header_end]).to_string();
    let mut lines = header_str.lines();
    let request_line = lines.next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let path = parts.next().unwrap_or("").to_string();

    let mut content_len = 0usize;
    for line in lines {
        if let Some((name, val)) = line.split_once(':')
            && name.trim().eq_ignore_ascii_case("content-length")
            && let Ok(parsed) = val.trim().parse::<usize>()
        {
            content_len = parsed.min(2 * 1024 * 1024);
        }
    }

    let mut body = buf[(header_end + 4)..].to_vec();
    while body.len() < content_len {
        let n = stream
            .read(&mut tmp)
            .await
            .map_err(|e| format!("body read error: {e}"))?;
        if n == 0 {
            break;
        }
        body.extend_from_slice(&tmp[..n]);
    }
    body.truncate(content_len);
    Ok((method, path, header_str, body))
}

async fn handle_connection(
    mut stream: TcpStream,
    expected_token: &str,
    app: AppHandle,
    settings_manager: Arc<SettingsManager>,
    audiocpp_state: AudioCppState,
    events_tx: broadcast::Sender<String>,
) -> Result<(), String> {
    let (method, path, headers, body) = read_http_request(&mut stream).await?;
    if method == "GET" && path == "/health" {
        return write_json_response(&mut stream, "200 OK", &serde_json::json!({ "ok": true }))
            .await;
    }

    let supplied = parse_auth_bearer(&headers).unwrap_or("");
    if !constant_time_eq(supplied, expected_token) {
        return write_json_response(
            &mut stream,
            "401 Unauthorized",
            &serde_json::json!({ "error": "Unauthorized" }),
        )
        .await;
    }

    match (method.as_str(), path.as_str()) {
        ("GET", "/status") => {
            let s = settings_manager.get();
            let (installed, running) = audiocpp_state
                .lock()
                .map(|mut ac| (ac.is_installed(), ac.is_running()))
                .unwrap_or((false, false));
            write_json_response(
                &mut stream,
                "200 OK",
                &serde_json::json!({
                    "ok": true,
                    "commercialSafeMode": s.ui.commercial_safe_mode,
                    "offlineMode": s.ui.offline_mode,
                    "audiocppInstalled": installed,
                    "audiocppRunning": running,
                    "ttsProvider": s.tts.active_provider,
                }),
            )
            .await
        }
        ("GET", "/projects") => {
            let projects = crate::audiobooks::persistence::list_library_projects(&settings_manager)
                .unwrap_or_default();
            write_json_response(
                &mut stream,
                "200 OK",
                &serde_json::json!({ "projects": projects }),
            )
            .await
        }
        ("GET", "/voices") => {
            let s = settings_manager.get();
            let voices: Vec<serde_json::Value> = s
                .tts
                .voice_profiles
                .iter()
                .map(|vp| {
                    serde_json::json!({
                        "id": vp.id,
                        "name": vp.name,
                        "provider": vp.provider,
                        "model": vp.model,
                        "isAiGenerated": vp.is_ai_generated,
                        "consentHolder": vp.consent_holder,
                        "consentGrantedAt": vp.consent_granted_at,
                    })
                })
                .collect();
            write_json_response(
                &mut stream,
                "200 OK",
                &serde_json::json!({
                    "ok": true,
                    "voices": voices,
                    "agentVoiceBindings": s.tts.agent_voice_bindings,
                }),
            )
            .await
        }
        ("POST", "/voices/bind-agent") => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct BindReq {
                agent_id: String,
                #[serde(default)]
                voice_profile_id: Option<String>,
            }
            let req: BindReq = match serde_json::from_slice(&body) {
                Ok(r) => r,
                Err(err) => {
                    return write_json_response(
                        &mut stream,
                        "400 Bad Request",
                        &serde_json::json!({ "error": format!("Invalid request JSON: {err}") }),
                    )
                    .await;
                }
            };
            let agent_id = req.agent_id.trim().to_string();
            if agent_id.is_empty() {
                return write_json_response(
                    &mut stream,
                    "400 Bad Request",
                    &serde_json::json!({ "error": "agentId cannot be empty" }),
                )
                .await;
            }
            let mut next = settings_manager.get();
            match req
                .voice_profile_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                Some(vp_id) => {
                    if !next.tts.voice_profiles.iter().any(|vp| vp.id == vp_id) {
                        return write_json_response(
                            &mut stream,
                            "404 Not Found",
                            &serde_json::json!({ "error": format!("Voice profile '{vp_id}' not found") }),
                        )
                        .await;
                    }
                    next.tts
                        .agent_voice_bindings
                        .insert(agent_id.clone(), vp_id.to_string());
                }
                None => {
                    next.tts.agent_voice_bindings.remove(&agent_id);
                }
            }
            let bindings = next.tts.agent_voice_bindings.clone();
            if let Err(err) = settings_manager.save(next) {
                return write_json_response(
                    &mut stream,
                    "500 Internal Server Error",
                    &serde_json::json!({ "ok": false, "error": err.to_string() }),
                )
                .await;
            }
            write_json_response(
                &mut stream,
                "200 OK",
                &serde_json::json!({ "ok": true, "agentVoiceBindings": bindings }),
            )
            .await
        }
        ("GET", "/audiobook/series") => {
            let series = crate::audiobooks::persistence::list_series_rosters(&settings_manager)
                .unwrap_or_default();
            write_json_response(
                &mut stream,
                "200 OK",
                &serde_json::json!({ "ok": true, "series": series }),
            )
            .await
        }
        ("POST", "/audiobook/series") => {
            let roster: crate::audiobooks::models::AudiobookSeriesRoster =
                match serde_json::from_slice(&body) {
                    Ok(r) => r,
                    Err(err) => {
                        return write_json_response(
                            &mut stream,
                            "400 Bad Request",
                            &serde_json::json!({ "error": format!("Invalid request JSON: {err}") }),
                        )
                        .await;
                    }
                };
            match crate::audiobooks::persistence::save_series_roster(&settings_manager, roster) {
                Ok(saved) => {
                    write_json_response(
                        &mut stream,
                        "200 OK",
                        &serde_json::json!({ "ok": true, "series": saved }),
                    )
                    .await
                }
                Err(err) => {
                    write_json_response(
                        &mut stream,
                        "500 Internal Server Error",
                        &serde_json::json!({ "ok": false, "error": err }),
                    )
                    .await
                }
            }
        }
        ("POST", "/audiobook/roster") => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct RosterUpdateReq {
                project_id: String,
                #[serde(default)]
                series_id: Option<String>,
                characters: Vec<crate::audiobooks::models::AudiobookCharacterEntry>,
            }
            let req: RosterUpdateReq = match serde_json::from_slice(&body) {
                Ok(r) => r,
                Err(err) => {
                    return write_json_response(
                        &mut stream,
                        "400 Bad Request",
                        &serde_json::json!({ "error": format!("Invalid request JSON: {err}") }),
                    )
                    .await;
                }
            };
            let mut project = match crate::audiobooks::persistence::load_project_from_library(
                &settings_manager,
                &req.project_id,
            ) {
                Ok(p) => p,
                Err(err) => {
                    return write_json_response(
                        &mut stream,
                        "404 Not Found",
                        &serde_json::json!({ "ok": false, "error": err }),
                    )
                    .await;
                }
            };
            project.character_roster = req.characters;
            if req.series_id.is_some() {
                project.series_id = req.series_id;
            }
            match crate::audiobooks::persistence::save_project_to_library(
                &settings_manager,
                &mut project,
            ) {
                Ok(summary) => {
                    write_json_response(
                        &mut stream,
                        "200 OK",
                        &serde_json::json!({ "ok": true, "summary": summary }),
                    )
                    .await
                }
                Err(err) => {
                    write_json_response(
                        &mut stream,
                        "500 Internal Server Error",
                        &serde_json::json!({ "ok": false, "error": err }),
                    )
                    .await
                }
            }
        }
        ("POST", "/audiobook/queue/control") => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct QueueControlReq {
                action: String,
            }
            let req: QueueControlReq = match serde_json::from_slice(&body) {
                Ok(r) => r,
                Err(err) => {
                    return write_json_response(
                        &mut stream,
                        "400 Bad Request",
                        &serde_json::json!({ "error": format!("Invalid request JSON: {err}") }),
                    )
                    .await;
                }
            };
            let action = req.action.trim().to_ascii_lowercase();
            if !matches!(action.as_str(), "pause" | "resume" | "cancel") {
                return write_json_response(
                    &mut stream,
                    "400 Bad Request",
                    &serde_json::json!({ "error": "action must be pause, resume, or cancel" }),
                )
                .await;
            }
            let _ = events_tx.send(
                serde_json::json!({ "event": "queue_control", "action": action }).to_string(),
            );
            write_json_response(
                &mut stream,
                "200 OK",
                &serde_json::json!({ "ok": true, "action": action }),
            )
            .await
        }
        ("POST", "/audiocpp/restart") => {
            let ac = audiocpp_state.clone();
            let stopped = tokio::task::spawn_blocking(move || {
                ac.lock().map(|mut g| g.stop()).unwrap_or(false)
            })
            .await
            .unwrap_or(false);
            write_json_response(
                &mut stream,
                "200 OK",
                &serde_json::json!({ "ok": true, "stoppedPrevious": stopped }),
            )
            .await
        }
        ("GET", "/events") => {
            let mut rx = events_tx.subscribe();
            let hdr = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\ndata: {\"event\":\"connected\"}\n\n";
            stream
                .write_all(hdr.as_bytes())
                .await
                .map_err(|e| e.to_string())?;
            while let Ok(msg) = rx.recv().await {
                let frame = format!("data: {msg}\n\n");
                if stream.write_all(frame.as_bytes()).await.is_err() {
                    break;
                }
            }
            Ok(())
        }
        ("POST", "/dubbing/separate-stems") => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct SepReq {
                audio_path: String,
                model_id: String,
            }
            let req: SepReq = match serde_json::from_slice(&body) {
                Ok(r) => r,
                Err(err) => {
                    return write_json_response(
                        &mut stream,
                        "400 Bad Request",
                        &serde_json::json!({ "error": format!("Invalid request JSON: {err}") }),
                    )
                    .await;
                }
            };
            let _ = events_tx.send(
                serde_json::json!({ "event": "separate_start", "modelId": req.model_id })
                    .to_string(),
            );
            let sm = settings_manager.clone();
            let ac = audiocpp_state.clone();
            let res = tokio::task::spawn_blocking(move || {
                crate::commands::audio_commands::run_separate_media_stems_blocking(
                    &sm,
                    &ac,
                    &req.audio_path,
                    &req.model_id,
                )
            })
            .await
            .map_err(|e| e.to_string())?;
            match res {
                Ok(stems) => {
                    let _ = events_tx.send(
                        serde_json::json!({ "event": "separate_done", "count": stems.len() })
                            .to_string(),
                    );
                    write_json_response(
                        &mut stream,
                        "200 OK",
                        &serde_json::json!({ "ok": true, "stems": stems }),
                    )
                    .await
                }
                Err(err) => {
                    write_json_response(
                        &mut stream,
                        "500 Internal Server Error",
                        &serde_json::json!({ "ok": false, "error": err }),
                    )
                    .await
                }
            }
        }
        ("POST", "/audiobook/qa-summary") => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct QaReq {
                project: crate::audiobooks::models::AudiobookProject,
                #[serde(default)]
                min_asr_score: Option<f32>,
            }
            let req: QaReq = match serde_json::from_slice(&body) {
                Ok(r) => r,
                Err(err) => {
                    return write_json_response(
                        &mut stream,
                        "400 Bad Request",
                        &serde_json::json!({ "error": format!("Invalid request JSON: {err}") }),
                    )
                    .await;
                }
            };
            let min_asr = req.min_asr_score.unwrap_or(0.78);
            let mut total = 0usize;
            let mut ready = 0usize;
            let mut flagged = Vec::new();
            for ch in &req.project.chapters {
                for seg in &ch.segments {
                    total += 1;
                    if seg.audio_file.is_some() {
                        ready += 1;
                    }
                    let low_asr = seg.asr_verification_score.is_some_and(|s| s < min_asr);
                    let bad_q = seg
                        .audio_quality
                        .as_deref()
                        .is_some_and(|q| q == "critical" || q == "warning");
                    if seg.status == "failed"
                        || low_asr
                        || bad_q
                        || !seg.audio_quality_issues.is_empty()
                    {
                        flagged.push(serde_json::json!({
                            "chapterId": ch.id,
                            "segmentId": seg.id,
                            "status": seg.status,
                            "quality": seg.audio_quality,
                            "asrScore": seg.asr_verification_score,
                            "snrDb": seg.audio_snr_db,
                            "issues": seg.audio_quality_issues,
                        }));
                    }
                }
            }
            write_json_response(
                &mut stream,
                "200 OK",
                &serde_json::json!({ "ok": true, "total": total, "ready": ready, "flaggedCount": flagged.len(), "flagged": flagged }),
            )
            .await
        }
        ("POST", "/audiobook/export") => {
            let req: crate::audiobooks::models::AudiobookExportRequest =
                match serde_json::from_slice(&body) {
                    Ok(r) => r,
                    Err(err) => {
                        return write_json_response(
                            &mut stream,
                            "400 Bad Request",
                            &serde_json::json!({ "error": format!("Invalid request JSON: {err}") }),
                        )
                        .await;
                    }
                };
            let _ = events_tx.send(
                serde_json::json!({ "event": "export_start", "format": req.format }).to_string(),
            );
            let cancel = crate::audiobooks::export::AudiobookExportCancel::default();
            let res = tokio::task::spawn_blocking(move || {
                crate::audiobooks::export::export_audiobook_core(&cancel, req, |_, _, _, _, _| {})
            })
            .await
            .map_err(|e| e.to_string())?;
            match res {
                Ok(out) => {
                    let _ = events_tx.send(serde_json::json!({ "event": "export_done", "outputPath": out.output_path }).to_string());
                    write_json_response(
                        &mut stream,
                        "200 OK",
                        &serde_json::json!({ "ok": true, "result": out }),
                    )
                    .await
                }
                Err(err) => {
                    write_json_response(
                        &mut stream,
                        "500 Internal Server Error",
                        &serde_json::json!({ "ok": false, "error": err }),
                    )
                    .await
                }
            }
        }
        ("POST", "/dubbing/regenerate-row") => {
            #[derive(Deserialize)]
            #[serde(rename_all = "camelCase")]
            struct DubRowReq {
                entry: crate::subtitles::models::SubtitleEntry,
                settings: crate::subtitles::models::DubbingRequestSettings,
            }
            let req: DubRowReq = match serde_json::from_slice(&body) {
                Ok(r) => r,
                Err(err) => {
                    return write_json_response(
                        &mut stream,
                        "400 Bad Request",
                        &serde_json::json!({ "error": format!("Invalid request JSON: {err}") }),
                    )
                    .await;
                }
            };
            let _ = events_tx.send(
                serde_json::json!({ "event": "dub_row_start", "index": req.entry.index })
                    .to_string(),
            );
            match crate::tts::dubbing::generate_dubbing_for_entry(
                &app,
                &settings_manager,
                &audiocpp_state,
                req.entry,
                req.settings,
            )
            .await
            {
                Ok(updated) => {
                    let _ = events_tx.send(
                        serde_json::json!({ "event": "dub_row_done", "index": updated.index })
                            .to_string(),
                    );
                    write_json_response(
                        &mut stream,
                        "200 OK",
                        &serde_json::json!({ "ok": true, "entry": updated }),
                    )
                    .await
                }
                Err(err) => {
                    write_json_response(
                        &mut stream,
                        "500 Internal Server Error",
                        &serde_json::json!({ "ok": false, "error": err }),
                    )
                    .await
                }
            }
        }
        ("POST", "/audiobook/regenerate") => {
            let req: crate::audiobooks::models::AudiobookGenerateSegmentRequest =
                match serde_json::from_slice(&body) {
                    Ok(r) => r,
                    Err(err) => {
                        return write_json_response(
                            &mut stream,
                            "400 Bad Request",
                            &serde_json::json!({ "error": format!("Invalid request JSON: {err}") }),
                        )
                        .await;
                    }
                };
            match crate::audiobooks::synthesis::generate_segment_audio(
                &app,
                &settings_manager,
                &audiocpp_state,
                req,
            )
            .await
            {
                Ok(segment) => {
                    write_json_response(
                        &mut stream,
                        "200 OK",
                        &serde_json::json!({ "ok": true, "segment": segment }),
                    )
                    .await
                }
                Err(err) => {
                    write_json_response(
                        &mut stream,
                        "500 Internal Server Error",
                        &serde_json::json!({ "ok": false, "error": err }),
                    )
                    .await
                }
            }
        }
        _ => {
            write_json_response(
                &mut stream,
                "404 Not Found",
                &serde_json::json!({ "error": "Not found" }),
            )
            .await
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auth_bearer_and_constant_time_comparison() {
        let headers =
            "GET /status HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer abc123def\r\n";
        assert_eq!(parse_auth_bearer(headers), Some("abc123def"));
        assert!(constant_time_eq("abc123def", "abc123def"));
        assert!(!constant_time_eq("abc123def", "abc123deg"));
        assert!(!constant_time_eq("abc", "abcd"));
    }
}
