use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Deserialize;

use std::future::Future;

use crate::download_stream::{
    ResilientDownloadClients, ResilientDownloadOptions, download_url_resilient,
    existing_non_empty_file_size,
};

use super::native_inventory::{
    GgufDownloadSpec, clean_path_string, default_writable_hf_hub_cache_root, resolve_hf_repo_id,
};
use super::protocol_types::{
    ModelManagementRequest, PythonBackendJobStart, PythonBackendJobStatus,
    PythonModelDownloadProgress, PythonModelOperationResult,
};

pub(crate) const HF_USER_AGENT: &str = "Visiglot/3.1 (native-rust-hf-downloader)";

pub type NativeHfDownloadState = Arc<NativeHfDownloadManager>;

pub fn new_hf_download_state() -> NativeHfDownloadState {
    Arc::new(NativeHfDownloadManager::new())
}

#[derive(Debug, Deserialize)]
struct HfModelMetaResponse {
    #[serde(default)]
    sha: Option<String>,
}

#[derive(Debug, Deserialize)]
struct HfLfsMeta {
    #[serde(default)]
    size: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct HfTreeEntry {
    #[serde(rename = "type")]
    entry_type: String,
    path: String,
    #[serde(default)]
    size: Option<u64>,
    #[serde(default)]
    lfs: Option<HfLfsMeta>,
}

#[derive(Debug, Clone)]
struct PlannedHfFile {
    rel_path: String,
    size_bytes: u64,
}

#[derive(Debug)]
struct NativeHfJobRecord {
    status: PythonBackendJobStatus,
    cancel: Arc<AtomicBool>,
    rate_meter: crate::download_stream::RateMeter,
}

#[derive(Debug, Default)]
pub struct NativeHfDownloadManager {
    next_id: AtomicU64,
    jobs: Arc<Mutex<HashMap<String, NativeHfJobRecord>>>,
}

impl NativeHfDownloadManager {
    pub fn new() -> Self {
        Self {
            next_id: AtomicU64::new(1),
            jobs: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn start_download(
        &self,
        request: ModelManagementRequest,
        app_data_dir: PathBuf,
        hf_cache_dir: Option<PathBuf>,
    ) -> Result<PythonBackendJobStart, String> {
        let repo_id =
            resolve_hf_repo_id(&request.backend, &request.model_path).ok_or_else(|| {
                format!(
                    "Model '{}' for backend '{}' is not a valid Hugging Face repository.",
                    request.model_path, request.backend
                )
            })?;
        let hub_root = default_writable_hf_hub_cache_root(hf_cache_dir.as_deref(), &app_data_dir);
        let repo_display = repo_id.clone();
        let backend_clone = request.backend.clone();
        let ref_clone = request.model_path.clone();

        self.spawn_download_task(
            request,
            repo_id.clone(),
            move |job_id, cancel, jobs_map| async move {
                run_hf_snapshot_download(
                    &job_id,
                    &backend_clone,
                    &ref_clone,
                    &repo_id,
                    &hub_root,
                    &cancel,
                    &jobs_map,
                )
                .await
                .map(|res| (repo_display, res))
            },
        )
    }

    pub fn start_gguf_download(
        &self,
        request: ModelManagementRequest,
        spec: GgufDownloadSpec,
        models_root: PathBuf,
    ) -> Result<PythonBackendJobStart, String> {
        let repo_display = format!("{}/{}", spec.repo_id, spec.repo_file_path);
        let repo_display_task = repo_display.clone();
        let backend_clone = request.backend.clone();
        let ref_clone = request.model_path.clone();

        self.spawn_download_task(
            request,
            repo_display,
            move |job_id, cancel, jobs_map| async move {
                run_gguf_file_download(
                    &job_id,
                    &backend_clone,
                    &ref_clone,
                    &spec,
                    &models_root,
                    &cancel,
                    &jobs_map,
                )
                .await
                .map(|res| (repo_display_task, res))
            },
        )
    }

    fn spawn_download_task<F, Fut>(
        &self,
        request: ModelManagementRequest,
        repo_display: String,
        task_fn: F,
    ) -> Result<PythonBackendJobStart, String>
    where
        F: FnOnce(String, Arc<AtomicBool>, Arc<Mutex<HashMap<String, NativeHfJobRecord>>>) -> Fut
            + Send
            + 'static,
        Fut: Future<Output = Result<(String, PythonModelOperationResult), DownloadFailure>>
            + Send
            + 'static,
    {
        let job_num = self.next_id.fetch_add(1, Ordering::Relaxed);
        let job_id = format!("rust-hf-{job_num}");
        let cancel = Arc::new(AtomicBool::new(false));

        let initial_progress = PythonModelDownloadProgress {
            backend: request.backend.clone(),
            configured_reference: request.model_path.clone(),
            repo_id: Some(repo_display),
            status: "queued".to_string(),
            downloaded_bytes: 0,
            total_bytes: None,
            progress: Some(0.0),
            speed_bytes_per_second: None,
            eta_seconds: None,
            current_file: None,
            error: None,
        };

        let initial_status = PythonBackendJobStatus {
            job_id: job_id.clone(),
            operation: "download".to_string(),
            status: "queued".to_string(),
            progress: 0.0,
            progress_payload: Some(initial_progress),
            result: None,
            error: None,
        };

        {
            let mut guard = self
                .jobs
                .lock()
                .map_err(|_| "Native HF downloader mutex poisoned".to_string())?;
            guard.insert(
                job_id.clone(),
                NativeHfJobRecord {
                    status: initial_status,
                    cancel: cancel.clone(),
                    rate_meter: crate::download_stream::RateMeter::new(0),
                },
            );
        }

        let jobs_map = self.jobs.clone();
        let job_id_clone = job_id.clone();
        let backend_clone = request.backend;
        let ref_clone = request.model_path;
        let cancel_clone = cancel.clone();

        tauri::async_runtime::spawn(async move {
            let outcome = task_fn(job_id_clone.clone(), cancel_clone, jobs_map.clone()).await;

            if let Ok(mut guard) = jobs_map.lock()
                && let Some(record) = guard.get_mut(&job_id_clone)
            {
                match outcome {
                    Ok((resolved_repo, op_result)) => {
                        let final_bytes = op_result.size_bytes.unwrap_or(0);
                        record.status.status = "completed".to_string();
                        record.status.progress = 1.0;
                        record.status.error = None;
                        record.status.progress_payload = Some(PythonModelDownloadProgress {
                            backend: backend_clone,
                            configured_reference: ref_clone,
                            repo_id: Some(resolved_repo),
                            status: "completed".to_string(),
                            downloaded_bytes: final_bytes,
                            total_bytes: Some(final_bytes),
                            progress: Some(1.0),
                            speed_bytes_per_second: None,
                            eta_seconds: Some(0.0),
                            current_file: None,
                            error: None,
                        });
                        record.status.result = serde_json::to_value(op_result).ok();
                    }
                    Err(DownloadFailure::Cancelled) => {
                        record.status.status = "cancelled".to_string();
                        record.status.error = Some("Download cancelled".to_string());
                        if let Some(payload) = record.status.progress_payload.as_mut() {
                            payload.status = "cancelled".to_string();
                            payload.error = Some("Download cancelled".to_string());
                        }
                    }
                    Err(DownloadFailure::Error(err)) => {
                        record.status.status = "failed".to_string();
                        record.status.error = Some(err.clone());
                        if let Some(payload) = record.status.progress_payload.as_mut() {
                            payload.status = "failed".to_string();
                            payload.error = Some(err);
                        }
                    }
                }
            }
        });

        Ok(PythonBackendJobStart {
            job_id,
            operation: "download".to_string(),
            status: "queued".to_string(),
            progress: 0.0,
        })
    }

    pub fn job_status(&self, job_id: &str) -> Result<PythonBackendJobStatus, String> {
        let guard = self
            .jobs
            .lock()
            .map_err(|_| "Native HF downloader mutex poisoned".to_string())?;
        guard
            .get(job_id)
            .map(|r| r.status.clone())
            .ok_or_else(|| format!("Unknown native HF download job: {job_id}"))
    }

    pub fn cancel_job(&self, job_id: &str) -> Result<bool, String> {
        let mut guard = self
            .jobs
            .lock()
            .map_err(|_| "Native HF downloader mutex poisoned".to_string())?;
        let Some(record) = guard.get_mut(job_id) else {
            return Ok(false);
        };
        record.cancel.store(true, Ordering::Relaxed);
        if matches!(
            record.status.status.as_str(),
            "queued" | "running" | "downloading"
        ) {
            record.status.status = "cancelled".to_string();
            if let Some(payload) = record.status.progress_payload.as_mut() {
                payload.status = "cancelled".to_string();
            }
        }
        Ok(true)
    }
}

#[derive(Debug)]
pub(crate) enum DownloadFailure {
    Cancelled,
    Error(String),
}

pub(crate) fn repo_cache_folder_name(repo_id: &str) -> String {
    format!("models--{}", repo_id.trim().replace('/', "--"))
}

pub(crate) fn sanitize_hf_relative_path(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\\') || trimmed.starts_with('/') {
        return None;
    }
    let mut out = PathBuf::new();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(seg) => out.push(seg),
            _ => return None,
        }
    }
    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

pub(crate) fn parse_next_link_header(link_header: &str) -> Option<String> {
    for part in link_header.split(',') {
        let mut url_part: Option<&str> = None;
        let mut is_next = false;
        for segment in part.split(';').map(str::trim) {
            if segment.starts_with('<') && segment.ends_with('>') && segment.len() > 2 {
                url_part = Some(&segment[1..segment.len() - 1]);
            } else if segment == r#"rel="next""# || segment == "rel=next" {
                is_next = true;
            }
        }
        if is_next && let Some(url) = url_part {
            return Some(url.to_string());
        }
    }
    None
}

struct JobProgressUpdate<'a> {
    job_id: &'a str,
    backend: &'a str,
    configured_reference: &'a str,
    repo_id: &'a str,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    started_at: Instant,
    current_file: Option<&'a str>,
}

fn update_job_progress(
    jobs_map: &Arc<Mutex<HashMap<String, NativeHfJobRecord>>>,
    update: JobProgressUpdate<'_>,
) {
    let JobProgressUpdate {
        job_id,
        backend,
        configured_reference,
        repo_id,
        downloaded_bytes,
        total_bytes,
        started_at,
        current_file,
    } = update;
    let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
    let bounded = total_bytes
        .map(|t| downloaded_bytes.min(t))
        .unwrap_or(downloaded_bytes);
    let now = Instant::now();
    let progress = total_bytes
        .filter(|t| *t > 0)
        .map(|t| (bounded as f64 / t as f64).clamp(0.0, 1.0));

    if let Ok(mut guard) = jobs_map.lock()
        && let Some(record) = guard.get_mut(job_id)
    {
        let speed = record
            .rate_meter
            .sample(bounded, now)
            .unwrap_or(bounded as f64 / elapsed);
        let eta = total_bytes.and_then(|t| {
            if speed > 0.0 {
                Some(((t.saturating_sub(bounded)) as f64 / speed).max(0.0))
            } else {
                None
            }
        });
        record.status.status = "running".to_string();
        if let Some(p) = progress {
            record.status.progress = p as f32;
        }
        record.status.progress_payload = Some(PythonModelDownloadProgress {
            backend: backend.to_string(),
            configured_reference: configured_reference.to_string(),
            repo_id: Some(repo_id.to_string()),
            status: "downloading".to_string(),
            downloaded_bytes: bounded,
            total_bytes,
            progress,
            speed_bytes_per_second: (speed > 0.0).then_some(speed),
            eta_seconds: eta,
            current_file: current_file.map(ToOwned::to_owned),
            error: None,
        });
    }
}

pub(crate) fn format_hf_http_error(repo_id: &str, status: reqwest::StatusCode) -> String {
    match status.as_u16() {
        401 | 403 => format!(
            "Access denied ({status}) for Hugging Face repository '{repo_id}'. If this is a gated/Pro model, set the HF_TOKEN environment variable."
        ),
        404 => format!("Hugging Face repository or file not found ({status}): '{repo_id}'."),
        _ => format!("Hugging Face request failed with HTTP {status} for '{repo_id}'."),
    }
}

pub(crate) fn hf_resolve_url(repo_id: &str, repo_file_path: &str) -> String {
    hf_resolve_url_with_revision(repo_id, repo_file_path, None)
}

pub(crate) fn hf_resolve_url_with_revision(
    repo_id: &str,
    repo_file_path: &str,
    revision: Option<&str>,
) -> String {
    let rev = revision
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("main");
    format!("https://huggingface.co/{repo_id}/resolve/{rev}/{repo_file_path}")
}

pub(crate) fn hf_mirror_resolve_url_with_revision(
    repo_id: &str,
    repo_file_path: &str,
    revision: Option<&str>,
) -> String {
    let rev = revision
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("main");
    format!("https://hf-mirror.com/{repo_id}/resolve/{rev}/{repo_file_path}")
}

/// Removes stale `.part` / `.partial` download leftovers older than `max_age`.
pub fn cleanup_stale_partial_files(dir: &Path, max_age: Duration) -> usize {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut removed = 0usize;
    let now = std::time::SystemTime::now();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            removed += cleanup_stale_partial_files(&path, max_age);
            continue;
        }
        let is_partial = path.extension().and_then(|e| e.to_str()).is_some_and(|e| {
            matches!(
                e.to_ascii_lowercase().as_str(),
                "part" | "partial" | "extracting"
            )
        });
        if !is_partial {
            continue;
        }
        let stale = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|mod_time| now.duration_since(mod_time).ok())
            .is_some_and(|age| age >= max_age);
        if stale && std::fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    removed
}

pub(crate) struct HfStreamRequest<'a> {
    pub url: &'a str,
    pub final_path: &'a Path,
    pub repo_id: &'a str,
    pub label: &'a str,
    pub cancel: Option<&'a AtomicBool>,
    pub progress_interval: Option<Duration>,
}

pub(crate) async fn stream_hf_file_resilient<F>(
    clients: &ResilientDownloadClients,
    req: &HfStreamRequest<'_>,
    on_progress: F,
) -> Result<u64, DownloadFailure>
where
    F: FnMut(crate::download_stream::DownloadProgressEvent),
{
    let opts = ResilientDownloadOptions {
        label: req.label,
        user_agent: None,
        cancel: req.cancel,
        max_reconnects: 2,
        retry_delay: Duration::from_millis(500),
        progress_interval: req.progress_interval,
        verify_sidecar_sha256: false,
        prefer_http1: false,
    };

    download_url_resilient(clients, req.url, req.final_path, &opts, on_progress)
        .await
        .map_err(|err| {
            err.map_error(
                || DownloadFailure::Cancelled,
                |status| DownloadFailure::Error(format_hf_http_error(req.repo_id, status)),
                |message| {
                    DownloadFailure::Error(format!("Download failed for {}: {message}", req.label))
                },
            )
        })
}

async fn fetch_repo_revision_and_files(
    client: &reqwest::Client,
    repo_id: &str,
    cancel: &AtomicBool,
) -> Result<(String, Vec<PlannedHfFile>), DownloadFailure> {
    if cancel.load(Ordering::Relaxed) {
        return Err(DownloadFailure::Cancelled);
    }

    let meta_url = format!("https://huggingface.co/api/models/{repo_id}");
    let meta_resp =
        client.get(&meta_url).send().await.map_err(|e| {
            DownloadFailure::Error(format!("Failed to query Hugging Face API: {e}"))
        })?;

    if !meta_resp.status().is_success() {
        return Err(DownloadFailure::Error(format_hf_http_error(
            repo_id,
            meta_resp.status(),
        )));
    }

    let meta = meta_resp
        .json::<HfModelMetaResponse>()
        .await
        .map_err(|e| DownloadFailure::Error(format!("Invalid Hugging Face metadata JSON: {e}")))?;
    let revision = meta
        .sha
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && !s.contains('/') && !s.contains('\\') && !s.contains(".."))
        .unwrap_or_else(|| "main".to_string());

    let mut files = Vec::new();
    let mut next_url = Some(format!(
        "https://huggingface.co/api/models/{repo_id}/tree/{revision}?recursive=true"
    ));

    while let Some(url) = next_url.take() {
        if cancel.load(Ordering::Relaxed) {
            return Err(DownloadFailure::Cancelled);
        }
        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| DownloadFailure::Error(format!("Failed to list repo files: {e}")))?;
        if !resp.status().is_success() {
            return Err(DownloadFailure::Error(format_hf_http_error(
                repo_id,
                resp.status(),
            )));
        }

        next_url = resp
            .headers()
            .get(reqwest::header::LINK)
            .and_then(|h| h.to_str().ok())
            .and_then(parse_next_link_header);

        let entries = resp
            .json::<Vec<HfTreeEntry>>()
            .await
            .map_err(|e| DownloadFailure::Error(format!("Invalid Hugging Face tree JSON: {e}")))?;

        for entry in entries {
            if entry.entry_type != "file" {
                continue;
            }
            if sanitize_hf_relative_path(&entry.path).is_none() {
                continue;
            }
            let size_bytes = entry
                .lfs
                .as_ref()
                .and_then(|l| l.size)
                .or(entry.size)
                .unwrap_or(0);
            files.push(PlannedHfFile {
                rel_path: entry.path,
                size_bytes,
            });
        }
    }

    if files.is_empty() {
        return Err(DownloadFailure::Error(format!(
            "No downloadable files found in Hugging Face repository '{repo_id}'."
        )));
    }

    Ok((revision, files))
}

struct StreamDownloadContext<'a> {
    job_id: &'a str,
    backend: &'a str,
    configured_reference: &'a str,
    repo_id: &'a str,
    label: &'a str,
    started_at: Instant,
    base_offset: u64,
    total_bytes_override: Option<u64>,
    cancel: &'a AtomicBool,
    jobs_map: &'a Arc<Mutex<HashMap<String, NativeHfJobRecord>>>,
}

async fn stream_http_file_with_progress(
    clients: &ResilientDownloadClients,
    url: &str,
    final_path: &Path,
    ctx: &StreamDownloadContext<'_>,
) -> Result<u64, DownloadFailure> {
    let known_total_override = ctx.total_bytes_override;
    let req = HfStreamRequest {
        url,
        final_path,
        repo_id: ctx.repo_id,
        label: ctx.label,
        cancel: Some(ctx.cancel),
        progress_interval: Some(Duration::from_millis(120)),
    };
    stream_hf_file_resilient(clients, &req, |evt| {
        update_job_progress(
            ctx.jobs_map,
            JobProgressUpdate {
                job_id: ctx.job_id,
                backend: ctx.backend,
                configured_reference: ctx.configured_reference,
                repo_id: ctx.repo_id,
                downloaded_bytes: ctx.base_offset.saturating_add(evt.downloaded_bytes),
                total_bytes: known_total_override.or(evt.total_bytes),
                started_at: ctx.started_at,
                current_file: Some(ctx.label),
            },
        );
    })
    .await
}

async fn run_gguf_file_download(
    job_id: &str,
    backend: &str,
    configured_reference: &str,
    spec: &GgufDownloadSpec,
    models_root: &Path,
    cancel: &AtomicBool,
    jobs_map: &Arc<Mutex<HashMap<String, NativeHfJobRecord>>>,
) -> Result<PythonModelOperationResult, DownloadFailure> {
    let clients =
        ResilientDownloadClients::huggingface(HF_USER_AGENT).map_err(DownloadFailure::Error)?;
    let started_at = Instant::now();

    let target_dir = if spec.target_dir_name.eq_ignore_ascii_case("transcribe")
        && models_root
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.eq_ignore_ascii_case("transcribe"))
    {
        models_root.to_path_buf()
    } else {
        models_root.join(&spec.target_dir_name)
    };
    tokio::fs::create_dir_all(&target_dir)
        .await
        .map_err(|e| DownloadFailure::Error(format!("Failed to create model folder: {e}")))?;

    let final_path = target_dir.join(&spec.local_filename);
    let primary_already_present = existing_non_empty_file_size(&final_path).await;
    let mut missing_companions = Vec::new();
    for companion in &spec.companion_files {
        let comp_path = target_dir.join(&companion.local_filename);
        if existing_non_empty_file_size(&comp_path).await.is_none() {
            missing_companions.push(companion);
        }
    }
    if let Some(existing) = primary_already_present
        && missing_companions.is_empty()
    {
        return Ok(PythonModelOperationResult {
            backend: backend.to_string(),
            configured_reference: configured_reference.to_string(),
            resolved_reference: Some(format!("{}/{}", spec.repo_id, spec.repo_file_path)),
            downloaded: true,
            already_present: true,
            deleted: false,
            location: Some(clean_path_string(&final_path)),
            size_bytes: Some(existing),
            message: format!("GGUF {} already downloaded", spec.local_filename),
        });
    }

    let url = hf_resolve_url_with_revision(
        &spec.repo_id,
        &spec.repo_file_path,
        spec.revision.as_deref(),
    );
    let mirror_url = hf_mirror_resolve_url_with_revision(
        &spec.repo_id,
        &spec.repo_file_path,
        spec.revision.as_deref(),
    );
    update_job_progress(
        jobs_map,
        JobProgressUpdate {
            job_id,
            backend,
            configured_reference,
            repo_id: &spec.repo_id,
            downloaded_bytes: 0,
            total_bytes: None,
            started_at,
            current_file: Some(&spec.local_filename),
        },
    );

    // 1-second tick so RateMeter decays gracefully when a transfer pauses/stalls
    let tick_done = Arc::new(AtomicBool::new(false));
    let tick_done_bg = Arc::clone(&tick_done);
    let tick_jobs = Arc::clone(jobs_map);
    let tick_job_id = job_id.to_string();
    let tick_handle = tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(1));
        ticker.tick().await;
        while !tick_done_bg.load(Ordering::Relaxed) {
            ticker.tick().await;
            if tick_done_bg.load(Ordering::Relaxed) {
                break;
            }
            if let Ok(mut guard) = tick_jobs.lock()
                && let Some(record) = guard.get_mut(&tick_job_id)
                && record.status.status == "running"
                && let Some(payload) = record.status.progress_payload.as_mut()
                && let Some(speed) = record
                    .rate_meter
                    .sample(payload.downloaded_bytes, Instant::now())
            {
                payload.speed_bytes_per_second = (speed > 0.0).then_some(speed);
                payload.eta_seconds = payload.total_bytes.and_then(|t| {
                    if speed > 0.0 {
                        Some(((t.saturating_sub(payload.downloaded_bytes)) as f64 / speed).max(0.0))
                    } else {
                        None
                    }
                });
            }
        }
    });

    let ctx = StreamDownloadContext {
        job_id,
        backend,
        configured_reference,
        repo_id: &spec.repo_id,
        label: &spec.local_filename,
        started_at,
        base_offset: 0,
        total_bytes_override: None,
        cancel,
        jobs_map,
    };
    let mut total_size_bytes = 0u64;
    if let Some(existing) = primary_already_present {
        total_size_bytes = total_size_bytes.saturating_add(existing);
    } else {
        let primary_size = match stream_http_file_with_progress(&clients, &url, &final_path, &ctx)
            .await
        {
            Ok(n) => n,
            Err(DownloadFailure::Cancelled) => {
                tick_done.store(true, Ordering::Relaxed);
                tick_handle.abort();
                return Err(DownloadFailure::Cancelled);
            }
            Err(primary_err) => {
                log::warn!(
                    "[HfDownloader] Primary HF URL failed for {} ({}); retrying via hf-mirror.com",
                    spec.local_filename,
                    match &primary_err {
                        DownloadFailure::Error(e) => e.as_str(),
                        DownloadFailure::Cancelled => "cancelled",
                    }
                );
                match stream_http_file_with_progress(&clients, &mirror_url, &final_path, &ctx).await
                {
                    Ok(n) => n,
                    Err(_) => {
                        tick_done.store(true, Ordering::Relaxed);
                        tick_handle.abort();
                        return Err(primary_err);
                    }
                }
            }
        };
        if let Some(expected_sha) = spec.sha256.as_deref() {
            let path_owned = final_path.clone();
            let sha_owned = expected_sha.to_string();
            let verify_res = tokio::task::spawn_blocking(move || {
                crate::commands::model_commands::integrity::verify_file_sha256(
                    &path_owned,
                    Some(&sha_owned),
                )
            })
            .await
            .map_err(|e| {
                tick_done.store(true, Ordering::Relaxed);
                tick_handle.abort();
                DownloadFailure::Error(format!("SHA-256 verification task failed: {e}"))
            })?;
            if let Err(err) = verify_res {
                let _ = tokio::fs::remove_file(&final_path).await;
                tick_done.store(true, Ordering::Relaxed);
                tick_handle.abort();
                return Err(DownloadFailure::Error(err));
            }
        }
        total_size_bytes = total_size_bytes.saturating_add(primary_size);
    }

    for companion in missing_companions {
        let comp_path = target_dir.join(&companion.local_filename);
        let comp_url = hf_resolve_url_with_revision(
            &spec.repo_id,
            &companion.repo_file_path,
            spec.revision.as_deref(),
        );
        let comp_mirror = hf_mirror_resolve_url_with_revision(
            &spec.repo_id,
            &companion.repo_file_path,
            spec.revision.as_deref(),
        );
        let comp_ctx = StreamDownloadContext {
            job_id,
            backend,
            configured_reference,
            repo_id: &spec.repo_id,
            label: &companion.local_filename,
            started_at,
            base_offset: total_size_bytes,
            total_bytes_override: companion
                .size_bytes
                .map(|s| total_size_bytes.saturating_add(s)),
            cancel,
            jobs_map,
        };
        let comp_size = match stream_http_file_with_progress(
            &clients, &comp_url, &comp_path, &comp_ctx,
        )
        .await
        {
            Ok(n) => n,
            Err(DownloadFailure::Cancelled) => {
                tick_done.store(true, Ordering::Relaxed);
                tick_handle.abort();
                return Err(DownloadFailure::Cancelled);
            }
            Err(primary_err) => {
                log::warn!(
                    "[HfDownloader] Primary HF URL failed for companion {} ({}); retrying via hf-mirror.com",
                    companion.local_filename,
                    match &primary_err {
                        DownloadFailure::Error(e) => e.as_str(),
                        DownloadFailure::Cancelled => "cancelled",
                    }
                );
                match stream_http_file_with_progress(&clients, &comp_mirror, &comp_path, &comp_ctx)
                    .await
                {
                    Ok(n) => n,
                    Err(_) => {
                        tick_done.store(true, Ordering::Relaxed);
                        tick_handle.abort();
                        return Err(primary_err);
                    }
                }
            }
        };
        if let Some(expected_sha) = companion.sha256.as_deref() {
            let path_owned = comp_path.clone();
            let sha_owned = expected_sha.to_string();
            let verify_res = tokio::task::spawn_blocking(move || {
                crate::commands::model_commands::integrity::verify_file_sha256(
                    &path_owned,
                    Some(&sha_owned),
                )
            })
            .await
            .map_err(|e| {
                tick_done.store(true, Ordering::Relaxed);
                tick_handle.abort();
                DownloadFailure::Error(format!("SHA-256 verification task failed: {e}"))
            })?;
            if let Err(err) = verify_res {
                let _ = tokio::fs::remove_file(&comp_path).await;
                tick_done.store(true, Ordering::Relaxed);
                tick_handle.abort();
                return Err(DownloadFailure::Error(err));
            }
        }
        total_size_bytes = total_size_bytes.saturating_add(comp_size);
    }

    tick_done.store(true, Ordering::Relaxed);
    tick_handle.abort();
    let size_bytes = total_size_bytes;

    Ok(PythonModelOperationResult {
        backend: backend.to_string(),
        configured_reference: configured_reference.to_string(),
        resolved_reference: Some(format!("{}/{}", spec.repo_id, spec.repo_file_path)),
        downloaded: true,
        already_present: false,
        deleted: false,
        location: Some(clean_path_string(&final_path)),
        size_bytes: Some(size_bytes),
        message: format!("Downloaded {} cleanly in Rust", spec.local_filename),
    })
}

async fn run_hf_snapshot_download(
    job_id: &str,
    backend: &str,
    configured_reference: &str,
    repo_id: &str,
    hub_root: &Path,
    cancel: &AtomicBool,
    jobs_map: &Arc<Mutex<HashMap<String, NativeHfJobRecord>>>,
) -> Result<PythonModelOperationResult, DownloadFailure> {
    let clients =
        ResilientDownloadClients::huggingface(HF_USER_AGENT).map_err(DownloadFailure::Error)?;
    let started_at = Instant::now();

    update_job_progress(
        jobs_map,
        JobProgressUpdate {
            job_id,
            backend,
            configured_reference,
            repo_id,
            downloaded_bytes: 0,
            total_bytes: None,
            started_at,
            current_file: Some("Fetching file list..."),
        },
    );

    let (revision, files) =
        fetch_repo_revision_and_files(clients.primary(), repo_id, cancel).await?;
    let total_sum: u64 = files.iter().map(|f| f.size_bytes).sum();
    let total_bytes = (total_sum > 0).then_some(total_sum);

    let repo_dir = hub_root.join(repo_cache_folder_name(repo_id));
    let snapshot_dir = repo_dir.join("snapshots").join(&revision);
    let refs_dir = repo_dir.join("refs");

    tokio::fs::create_dir_all(&snapshot_dir)
        .await
        .map_err(|e| DownloadFailure::Error(format!("Failed to create HF snapshot folder: {e}")))?;
    tokio::fs::create_dir_all(&refs_dir)
        .await
        .map_err(|e| DownloadFailure::Error(format!("Failed to create HF refs folder: {e}")))?;

    let mut downloaded_total = 0u64;

    for file in &files {
        if cancel.load(Ordering::Relaxed) {
            return Err(DownloadFailure::Cancelled);
        }

        let Some(safe_rel) = sanitize_hf_relative_path(&file.rel_path) else {
            continue;
        };
        let final_path = snapshot_dir.join(&safe_rel);
        if let Some(parent) = final_path.parent() {
            tokio::fs::create_dir_all(parent).await.map_err(|e| {
                DownloadFailure::Error(format!(
                    "Failed to create directory for {}: {e}",
                    file.rel_path
                ))
            })?;
        }

        if final_path.is_file() {
            let existing_len = tokio::fs::metadata(&final_path)
                .await
                .map(|m| m.len())
                .unwrap_or(0);
            if file.size_bytes == 0 || existing_len == file.size_bytes {
                downloaded_total = downloaded_total.saturating_add(existing_len);
                update_job_progress(
                    jobs_map,
                    JobProgressUpdate {
                        job_id,
                        backend,
                        configured_reference,
                        repo_id,
                        downloaded_bytes: downloaded_total,
                        total_bytes,
                        started_at,
                        current_file: Some(&file.rel_path),
                    },
                );
                continue;
            }
        }

        let url = format!(
            "https://huggingface.co/{repo_id}/resolve/{revision}/{}",
            file.rel_path
        );
        let ctx = StreamDownloadContext {
            job_id,
            backend,
            configured_reference,
            repo_id,
            label: &file.rel_path,
            started_at,
            base_offset: downloaded_total,
            total_bytes_override: total_bytes,
            cancel,
            jobs_map,
        };
        let written = stream_http_file_with_progress(&clients, &url, &final_path, &ctx).await?;
        downloaded_total = downloaded_total.saturating_add(written);
    }

    tokio::fs::write(refs_dir.join("main"), format!("{revision}\n"))
        .await
        .map_err(|e| DownloadFailure::Error(format!("Failed to write refs/main: {e}")))?;

    let final_size = total_bytes.unwrap_or(downloaded_total);
    let location_str = clean_path_string(&repo_dir);

    Ok(PythonModelOperationResult {
        backend: backend.to_string(),
        configured_reference: configured_reference.to_string(),
        resolved_reference: Some(repo_id.to_string()),
        downloaded: true,
        already_present: false,
        deleted: false,
        location: Some(location_str),
        size_bytes: Some(final_size),
        message: format!("Downloaded {repo_id} natively via Rust"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_relative_paths_and_blocks_traversal() {
        assert_eq!(
            sanitize_hf_relative_path("model.safetensors"),
            Some(PathBuf::from("model.safetensors"))
        );
        assert_eq!(
            sanitize_hf_relative_path("speech_tokenizer/config.json"),
            Some(PathBuf::from("speech_tokenizer").join("config.json"))
        );
        assert_eq!(sanitize_hf_relative_path("../escape.bin"), None);
        assert_eq!(sanitize_hf_relative_path("/etc/passwd"), None);
        assert_eq!(sanitize_hf_relative_path(r"sub\win.bin"), None);
        assert_eq!(sanitize_hf_relative_path(""), None);
    }

    #[test]
    fn parses_link_next_header() {
        let header = r#"<https://huggingface.co/api/models/a/b/tree/main?cursor=abc>; rel="next", <https://huggingface.co/last>; rel="last""#;
        assert_eq!(
            parse_next_link_header(header).as_deref(),
            Some("https://huggingface.co/api/models/a/b/tree/main?cursor=abc")
        );
        assert_eq!(
            parse_next_link_header(r#"<https://example.com>; rel="prev""#),
            None
        );
    }

    #[test]
    fn formats_repo_cache_folder_name() {
        assert_eq!(
            repo_cache_folder_name("Qwen/Qwen3-ASR-0.6B"),
            "models--Qwen--Qwen3-ASR-0.6B"
        );
    }

    #[test]
    fn formats_hf_http_errors_with_auth_and_not_found_hints() {
        assert_eq!(
            hf_resolve_url("owner/repo", "weights/model.gguf"),
            "https://huggingface.co/owner/repo/resolve/main/weights/model.gguf"
        );
        let err_401 = format_hf_http_error("owner/repo", reqwest::StatusCode::UNAUTHORIZED);
        assert!(err_401.contains("401") && err_401.contains("HF_TOKEN"));

        let err_404 = format_hf_http_error("owner/repo", reqwest::StatusCode::NOT_FOUND);
        assert!(err_404.contains("404") && err_404.contains("owner/repo"));

        let err_500 =
            format_hf_http_error("owner/repo", reqwest::StatusCode::INTERNAL_SERVER_ERROR);
        assert!(err_500.contains("500") && err_500.contains("owner/repo"));
    }

    async fn spawn_mock_http_server(
        content_len: usize,
        body: &'static [u8],
        delay_after_first_chunk: Option<Duration>,
    ) -> std::net::SocketAddr {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut req_buf = [0u8; 2048];
            let mut total_read = 0usize;
            while total_read < req_buf.len() {
                let n = socket.read(&mut req_buf[total_read..]).await.unwrap_or(0);
                if n == 0 {
                    break;
                }
                total_read += n;
                if req_buf[..total_read].windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
            }
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {content_len}\r\nConnection: close\r\n\r\n"
            );
            let _ = socket.write_all(header.as_bytes()).await;
            let _ = socket.write_all(body).await;
            let _ = socket.flush().await;
            if let Some(delay) = delay_after_first_chunk {
                tokio::time::sleep(delay).await;
            }
        });

        addr
    }

    #[tokio::test]
    async fn streams_http_response_to_part_and_commits_target() {
        let payload = b"hello-gguf-stream-payload-1234567890";
        let addr = spawn_mock_http_server(payload.len(), payload, None).await;

        let dir = std::env::temp_dir().join(format!("visiglot_stream_ok_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let final_path = dir.join("model.bin");

        let clients = ResilientDownloadClients::browser().unwrap();
        let opts = ResilientDownloadOptions {
            label: "model.bin",
            user_agent: None,
            cancel: None,
            max_reconnects: 0,
            retry_delay: Duration::from_millis(0),
            progress_interval: None,
            verify_sidecar_sha256: false,
            prefer_http1: false,
        };
        let mut updates = Vec::new();
        let written = download_url_resilient(
            &clients,
            &format!("http://{addr}/model.bin"),
            &final_path,
            &opts,
            |evt| updates.push((evt.downloaded_bytes, evt.total_bytes)),
        )
        .await
        .expect("stream download should succeed");

        assert_eq!(written, payload.len() as u64);
        assert_eq!(std::fs::read(&final_path).unwrap(), payload);
        assert!(!dir.join("model.bin.part").exists());
        assert_eq!(
            updates.last().copied(),
            Some((payload.len() as u64, Some(payload.len() as u64)))
        );

        let via_hf = dir.join("hf-model.gguf");
        let addr2 = spawn_mock_http_server(payload.len(), payload, None).await;
        let url2 = format!("http://{addr2}/hf-model.gguf");
        let req2 = HfStreamRequest {
            url: &url2,
            final_path: &via_hf,
            repo_id: "owner/repo",
            label: "hf-model.gguf",
            cancel: None,
            progress_interval: None,
        };
        let written2 = stream_hf_file_resilient(&clients, &req2, |_| {})
            .await
            .expect("stream_hf_file_resilient should succeed");
        assert_eq!(written2, payload.len() as u64);
        assert_eq!(std::fs::read(&via_hf).unwrap(), payload);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn cancels_stream_and_removes_part_file() {
        let dir =
            std::env::temp_dir().join(format!("visiglot_stream_cancel_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let final_path = dir.join("cancelled.bin");

        let cancel = AtomicBool::new(true);
        let clients = ResilientDownloadClients::browser().unwrap();
        let opts = ResilientDownloadOptions {
            label: "cancelled.bin",
            user_agent: None,
            cancel: Some(&cancel),
            max_reconnects: 0,
            retry_delay: Duration::from_millis(0),
            progress_interval: None,
            verify_sidecar_sha256: false,
            prefer_http1: false,
        };
        let res = download_url_resilient(
            &clients,
            "http://127.0.0.1:9/cancelled.bin",
            &final_path,
            &opts,
            |_| {},
        )
        .await;

        assert!(matches!(
            res,
            Err(crate::download_stream::DownloadAttemptError::Cancelled)
        ));
        assert!(!final_path.exists());
        assert!(!dir.join("cancelled.bin.part").exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
