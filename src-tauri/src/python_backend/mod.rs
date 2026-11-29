use crate::runtime_utils::{background_command, command_succeeds, unix_timestamp};
use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::{Arc, Mutex};

pub mod native_hf_downloader;
pub mod native_inventory;
mod process;
mod protocol_types;

pub use native_hf_downloader::{new_hf_download_state, NativeHfDownloadState};
pub use protocol_types::*;

pub type PythonBackendState = Arc<Mutex<PythonBackend>>;
pub type PythonSetupState = Arc<Mutex<process::PythonSetupProcess>>;

pub fn new_state() -> PythonBackendState {
    Arc::new(Mutex::new(PythonBackend::default()))
}

pub fn new_setup_state() -> PythonSetupState {
    Arc::new(Mutex::new(process::PythonSetupProcess::default()))
}

#[derive(Debug)]
struct PythonCommand {
    program: String,
    prefix_args: Vec<String>,
}

#[derive(Debug, Default)]
pub struct PythonBackend {
    app_data_dir: Option<PathBuf>,
    models_dir: Option<PathBuf>,
    extra_models_dirs: Vec<PathBuf>,
    hf_cache_dir: Option<PathBuf>,
    child: Option<Child>,
    stdin: Option<BufWriter<std::process::ChildStdin>>,
    stdout: Option<BufReader<std::process::ChildStdout>>,
    next_id: u64,
    restart_count: u32,
    last_error: Option<String>,
    last_started_at: Option<String>,
}

impl PythonBackend {
    pub fn set_paths(&mut self, app_data_dir: Option<PathBuf>, models_dir: Option<PathBuf>) {
        self.app_data_dir = app_data_dir;
        self.models_dir = models_dir.filter(|p| !p.as_os_str().is_empty());
    }

    pub fn set_storage_paths(
        &mut self,
        extra_models_dirs: Vec<PathBuf>,
        hf_cache_dir: Option<PathBuf>,
    ) {
        let next_extra: Vec<PathBuf> = extra_models_dirs
            .into_iter()
            .filter(|p| !p.as_os_str().is_empty())
            .collect();
        let next_hf = hf_cache_dir.filter(|p| !p.as_os_str().is_empty());
        if self.extra_models_dirs != next_extra || self.hf_cache_dir != next_hf {
            self.extra_models_dirs = next_extra;
            self.hf_cache_dir = next_hf;
            // Restart an idle/running worker on the next request so it picks up updated env paths.
            if self.child.is_some() {
                let _ = self.stop();
            }
        }
    }

    pub fn resolved_models_dir(&self) -> Option<PathBuf> {
        if let Some(dir) = &self.models_dir {
            return Some(dir.clone());
        }
        self.app_data_dir.as_ref().map(|d| d.join("models"))
    }

    fn ensure_started(&mut self) -> Result<(), String> {
        if let Some(child) = self.child.as_mut() {
            match child.try_wait() {
                Ok(None) => return Ok(()),
                Ok(Some(status)) => {
                    log::warn!(
                        "Python model backend exited with status {status}; restarting it automatically"
                    );
                    self.restart_count = self.restart_count.saturating_add(1);
                    self.reset_process();
                }
                Err(error) => {
                    self.reset_process();
                    let message = format!("Could not inspect Python model backend: {error}");
                    self.last_error = Some(message.clone());
                    return Err(message);
                }
            }
        }

        let script = find_backend_script().map_err(|error| {
            self.last_error = Some(error.clone());
            error
        })?;
        let python = find_python_command(self.app_data_dir.as_deref()).map_err(|error| {
            self.last_error = Some(error.clone());
            error
        })?;
        log::info!(
            "Starting Python model backend: {} {}",
            python.program,
            script.display()
        );

        let mut command = background_command(&python.program);
        command
            .args(&python.prefix_args)
            .arg(&script)
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8");

        if let Some(app_data) = &self.app_data_dir {
            command.env("VISIGLOT_APP_DATA_DIR", app_data);
        }
        if let Some(models) = self.resolved_models_dir() {
            command.env("VISIGLOT_MODELS_DIR", models);
        }
        if !self.extra_models_dirs.is_empty() {
            if let Ok(joined) = std::env::join_paths(&self.extra_models_dirs) {
                command.env("VISIGLOT_EXTRA_MODELS_DIRS", joined);
            }
        }
        if let Ok(catalog) = find_catalog_path() {
            command.env("VISIGLOT_CATALOG_PATH", catalog);
        }

        if let Some(hf_hub) = native_inventory::resolve_hf_hub_cache_root(self.hf_cache_dir.as_deref()) {
            let hub_str = native_inventory::clean_path_string(&hf_hub);
            command.env("VISIGLOT_HF_CACHE_DIR", &hub_str);
            if self.hf_cache_dir.is_some() || std::env::var("HUGGINGFACE_HUB_CACHE").is_err() {
                command.env("HUGGINGFACE_HUB_CACHE", &hub_str);
                command.env("HF_HUB_CACHE", &hub_str);
            }
            if let Some(parent) = hf_hub.parent() {
                if hf_hub.file_name().and_then(|n| n.to_str()) == Some("hub")
                    && (self.hf_cache_dir.is_some() || std::env::var("HF_HOME").is_err())
                {
                    command.env("HF_HOME", native_inventory::clean_path_string(parent));
                }
            }
        } else if std::env::var("HF_HOME").is_err() {
            let home_candidate = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME"));
            if let Ok(home) = home_candidate {
                let cache = PathBuf::from(home).join(".cache").join("huggingface");
                if let Ok(canonical) = std::fs::canonicalize(&cache) {
                    if canonical.is_dir() {
                        let path_str = canonical.to_string_lossy();
                        let clean_path = path_str.strip_prefix(r"\\?\").unwrap_or(&path_str);
                        command.env("HF_HOME", clean_path);
                    }
                }
            }
        }

        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());
        let mut child = command.spawn().map_err(|error| {
            let message = format!("Could not start Python model backend: {error}");
            self.last_error = Some(message.clone());
            message
        })?;
        let stdin = child.stdin.take().ok_or_else(|| {
            let message = "Python model backend stdin was not created".to_string();
            self.last_error = Some(message.clone());
            message
        })?;
        let stdout = child.stdout.take().ok_or_else(|| {
            let message = "Python model backend stdout was not created".to_string();
            self.last_error = Some(message.clone());
            message
        })?;
        self.stdin = Some(BufWriter::new(stdin));
        self.stdout = Some(BufReader::new(stdout));
        self.child = Some(child);
        self.next_id = 0;
        self.last_started_at = Some(unix_timestamp());
        self.last_error = None;
        Ok(())
    }

    fn reset_process(&mut self) {
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.stdin = None;
        self.stdout = None;
    }

    fn request(&mut self, command: &str, payload: Value) -> Result<Value, String> {
        self.request_with_handler(command, payload, |_| {})
    }

    fn request_with_handler<F>(
        &mut self,
        command: &str,
        payload: Value,
        mut on_event: F,
    ) -> Result<Value, String>
    where
        F: FnMut(&Value),
    {
        let mut last_error = None;
        for attempt in 0..=1 {
            self.ensure_started()?;
            match self.request_once(command, payload.clone(), &mut on_event) {
                Ok(result) => {
                    self.last_error = None;
                    return Ok(result);
                }
                Err(error) if attempt == 0 && is_recoverable_process_error(&error) => {
                    log::warn!(
                        "Python model backend communication failed; restarting and retrying once: {error}"
                    );
                    self.restart_count = self.restart_count.saturating_add(1);
                    self.last_error = Some(error.clone());
                    self.reset_process();
                    last_error = Some(error);
                }
                Err(error) => {
                    self.last_error = Some(error.clone());
                    return Err(error);
                }
            }
        }
        let error = last_error.unwrap_or_else(|| "Python model backend request failed".to_string());
        self.last_error = Some(error.clone());
        Err(error)
    }

    fn request_once<F>(
        &mut self,
        command: &str,
        payload: Value,
        on_event: &mut F,
    ) -> Result<Value, String>
    where
        F: FnMut(&Value),
    {
        self.next_id += 1;
        let request_id = self.next_id;
        let request = json!({
            "id": request_id,
            "command": command,
            "payload": payload,
        });

        let stdin = self
            .stdin
            .as_mut()
            .ok_or_else(|| "Python model backend stdin is unavailable".to_string())?;
        if let Err(error) = serde_json::to_writer(&mut *stdin, &request) {
            self.reset_process();
            return Err(format!(
                "Could not write Python model backend request: {error}"
            ));
        }
        if let Err(error) = stdin.write_all(b"\n") {
            self.reset_process();
            return Err(format!(
                "Could not write Python model backend request: {error}"
            ));
        }
        if let Err(error) = stdin.flush() {
            self.reset_process();
            return Err(format!(
                "Could not flush Python model backend request: {error}"
            ));
        }

        loop {
            let mut line = String::new();
            let read_result = self
                .stdout
                .as_mut()
                .ok_or_else(|| "Python model backend stdout is unavailable".to_string())
                .and_then(|stdout| {
                    stdout
                        .read_line(&mut line)
                        .map_err(|error| error.to_string())
                });
            let bytes = match read_result {
                Ok(bytes) => bytes,
                Err(error) => {
                    self.reset_process();
                    return Err(format!(
                        "Could not read Python model backend response: {error}"
                    ));
                }
            };
            if bytes == 0 {
                self.reset_process();
                return Err("Python model backend exited without a response".to_string());
            }

            let response: Value = match serde_json::from_str(&line) {
                Ok(response) => response,
                Err(error) => {
                    self.reset_process();
                    return Err(format!(
                        "Invalid response from Python model backend: {error}"
                    ));
                }
            };
            if response["id"] != request_id {
                return Err(
                    "Python model backend returned a response for another request".to_string(),
                );
            }
            if response["event"] == "model_download_progress" {
                if let Some(payload) = response.get("payload") {
                    on_event(payload);
                }
                continue;
            }
            if response["ok"] != true {
                return Err(response["error"]
                    .as_str()
                    .unwrap_or("Python model backend request failed")
                    .to_string());
            }
            return Ok(response["result"].clone());
        }
    }

    fn request_typed<T: DeserializeOwned>(
        &mut self,
        command: &str,
        payload: Value,
    ) -> Result<T, String> {
        let result = self.request(command, payload)?;
        serde_json::from_value(result).map_err(|error| error.to_string())
    }

    fn request_serialized<T, P>(&mut self, command: &str, payload: P) -> Result<T, String>
    where
        T: DeserializeOwned,
        P: Serialize,
    {
        let payload = serde_json::to_value(payload).map_err(|error| error.to_string())?;
        self.request_typed(command, payload)
    }

    fn request_model_inventory<T: DeserializeOwned>(
        &mut self,
        command: &str,
        requests: Vec<ModelInventoryRequest>,
    ) -> Result<T, String> {
        self.request_typed(command, json!({ "models": requests }))
    }

    pub fn status(&mut self, backend: AsrBackend) -> Result<PythonBackendStatus, String> {
        self.request_typed("status", json!({ "backend": backend.model_name() }))
    }

    pub fn list_backends(&mut self) -> Result<Vec<PythonModelBackendInfo>, String> {
        self.request_typed("list_backends", json!({}))
    }

    pub fn backend_manifest(&mut self) -> Result<Vec<PythonBackendManifestItem>, String> {
        self.request_typed("backend_manifest", json!({}))
    }

    pub fn runtime_status(&mut self) -> Result<PythonBackendRuntimeStatus, String> {
        let mut status: PythonBackendRuntimeStatus =
            self.request_typed("runtime_status", json!({}))?;
        status.auto_start = true;
        status.restart_count = self.restart_count;
        status.last_error = self.last_error.clone();
        status.last_started_at = self.last_started_at.clone();
        Ok(status)
    }

    pub fn unavailable_runtime_status(&self, error: String) -> PythonBackendRuntimeStatus {
        PythonBackendRuntimeStatus {
            running: false,
            pid: None,
            loaded_models: 0,
            protocol_version: 1,
            adapters: Vec::new(),
            auto_start: true,
            restart_count: self.restart_count,
            last_error: Some(error),
            last_started_at: self.last_started_at.clone(),
            cuda_memory: None,
            loaded_model_details: Vec::new(),
        }
    }

    pub fn model_inventory(
        &mut self,
        requests: Vec<ModelInventoryRequest>,
    ) -> Result<Vec<PythonModelInventoryItem>, String> {
        self.request_model_inventory("model_inventory", requests)
    }

    pub fn model_cache_summary(
        &mut self,
        requests: Vec<ModelInventoryRequest>,
    ) -> Result<PythonModelCacheSummary, String> {
        self.request_model_inventory("model_cache_summary", requests)
    }

    pub fn prune_model_cache(
        &mut self,
        requests: Vec<ModelInventoryRequest>,
    ) -> Result<PythonModelCacheSummary, String> {
        self.request_model_inventory("prune_model_cache", requests)
    }

    pub fn model_catalog(&mut self) -> Result<Vec<PythonModelCatalogItem>, String> {
        self.request_typed("model_catalog", json!({}))
    }

    fn start_job<T: Serialize>(
        &mut self,
        operation: &str,
        request: T,
        empty_job_id_error: &str,
    ) -> Result<PythonBackendJobStart, String> {
        let payload = json!({
            "operation": operation,
            "request": serde_json::to_value(request).map_err(|error| error.to_string())?,
        });
        let start: PythonBackendJobStart = self.request_typed("start_job", payload)?;
        if start.job_id.trim().is_empty() {
            return Err(empty_job_id_error.to_string());
        }
        Ok(start)
    }

    fn cancel_job(&mut self, job_id: &str, invalid_result_error: &str) -> Result<bool, String> {
        let result = self.request("cancel_job", json!({ "jobId": job_id }))?;
        result["cancelled"]
            .as_bool()
            .ok_or_else(|| invalid_result_error.to_string())
    }

    pub fn start_model_download_job(
        &mut self,
        request: ModelManagementRequest,
    ) -> Result<PythonBackendJobStart, String> {
        self.start_job(
            "download_model",
            request,
            "Python backend returned an empty model download job id",
        )
    }

    pub fn model_download_job_status(
        &mut self,
        job_id: &str,
    ) -> Result<PythonBackendJobStatus, String> {
        self.request_typed("job_status", json!({ "jobId": job_id }))
    }

    pub fn cancel_model_download_job(&mut self, job_id: &str) -> Result<bool, String> {
        self.cancel_job(
            job_id,
            "Python backend returned an invalid model download cancellation result",
        )
    }

    pub fn cancel_synthesis_job(&mut self, job_id: &str) -> Result<bool, String> {
        self.cancel_job(
            job_id,
            "Python backend returned an invalid synthesis job cancellation result",
        )
    }

    pub fn delete_model(
        &mut self,
        request: ModelManagementRequest,
    ) -> Result<PythonModelOperationResult, String> {
        self.request_serialized("delete_model", request)
    }

    pub fn verify(&mut self, request: WhisperVerifyRequest) -> Result<WhisperVerifyResult, String> {
        self.request_serialized("transcribe", request)
    }

    pub fn align(&mut self, request: ForcedAlignRequest) -> Result<ForcedAlignResult, String> {
        self.request_serialized("align", request)
    }

    pub fn start_synthesis_job(&mut self, request: TtsSynthesisRequest) -> Result<String, String> {
        Ok(self
            .start_job(
                "synthesize",
                request,
                "Python backend returned an empty job id",
            )?
            .job_id)
    }

    pub fn poll_synthesis_job(
        &mut self,
        job_id: &str,
    ) -> Result<Option<TtsSynthesisResult>, String> {
        let status: PythonBackendJobStatus =
            self.request_typed("job_status", json!({ "jobId": job_id }))?;
        match status.status.as_str() {
            "running" => Ok(None),
            "completed" => {
                let result = status
                    .result
                    .ok_or_else(|| "Python backend completed a job without a result".to_string())?;
                serde_json::from_value(result)
                    .map(Some)
                    .map_err(|error| error.to_string())
            }
            "cancelled" => Err("Python backend job cancelled".to_string()),
            "failed" => Err(status
                .error
                .unwrap_or_else(|| "Python backend job failed".to_string())),
            other => Err(format!(
                "Python backend returned unknown job status: {other}"
            )),
        }
    }

    fn response_count(result: &Value, error_message: &str) -> Result<usize, String> {
        result["count"]
            .as_u64()
            .map(|count| count as usize)
            .ok_or_else(|| error_message.to_string())
    }

    pub fn cancel_jobs(&mut self) -> Result<usize, String> {
        let result = self.request("cancel_jobs", json!({}))?;
        Self::response_count(
            &result,
            "Python backend returned an invalid job cancellation count",
        )
    }

    pub fn load(&mut self, request: ModelLoadRequest) -> Result<PythonBackendStatus, String> {
        self.request_serialized("load", request)
    }

    pub fn is_running(&mut self) -> bool {
        if let Some(child) = self.child.as_mut() {
            match child.try_wait() {
                Ok(None) => return true,
                _ => self.reset_process(),
            }
        }
        false
    }

    pub fn unload(&mut self, backend: Option<String>) -> Result<usize, String> {
        let result = self.request("unload", json!({ "backend": backend }))?;
        Self::response_count(
            &result,
            "Python model backend returned an invalid unload count",
        )
    }

    pub fn unload_if_running(&mut self, backend: Option<String>) -> Result<usize, String> {
        if !self.is_running() {
            return Ok(0);
        }
        self.unload(backend)
    }

    pub fn stop(&mut self) -> Result<bool, String> {
        let process_state = self.child.as_mut().map(|child| child.try_wait());
        match process_state {
            None => return Ok(false),
            Some(Ok(Some(_))) => {
                self.reset_process();
                return Ok(true);
            }
            Some(Err(error)) => {
                self.reset_process();
                return Err(format!("Could not inspect Python model backend: {error}"));
            }
            Some(Ok(None)) => {}
        }
        let result = self.request("shutdown", json!({}));
        self.reset_process();
        result.map(|_| true)
    }

    pub fn restart(&mut self) -> Result<PythonBackendRuntimeStatus, String> {
        self.stop()?;
        self.runtime_status()
    }
}

impl Drop for PythonBackend {
    fn drop(&mut self) {
        let running = self
            .child
            .as_mut()
            .map(|child| matches!(child.try_wait(), Ok(None)))
            .unwrap_or(false);
        if running {
            let _ = self.request("shutdown", json!({}));
        }
        self.reset_process();
    }
}

fn is_recoverable_process_error(error: &str) -> bool {
    error.contains("Could not write Python model backend request")
        || error.contains("Could not flush Python model backend request")
        || error.contains("Could not read Python model backend response")
        || error.contains("Python model backend stdin is unavailable")
        || error.contains("Python model backend stdout is unavailable")
        || error.contains("Python model backend exited without a response")
        || error.contains("Invalid response from Python model backend")
        || error.contains("Python model backend returned a response for another request")
}

pub(crate) fn find_catalog_path() -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    if let Ok(path) = std::env::var("VISIGLOT_CATALOG_PATH") {
        candidates.push(PathBuf::from(path));
    }
    if let Ok(current) = std::env::current_dir() {
        candidates.push(current.join("catalog.json"));
        candidates.push(current.join("../catalog.json"));
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(manifest.join("../catalog.json"));
    if let Ok(executable) = std::env::current_exe() {
        if let Some(parent) = executable.parent() {
            candidates.push(parent.join("catalog.json"));
            candidates.push(parent.join("resources/catalog.json"));
            candidates.push(parent.join("_up_/catalog.json"));
        }
    }
    candidates
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| "catalog.json was not found".to_string())
}

fn find_backend_script() -> Result<PathBuf, String> {
    let mut candidates = Vec::new();
    for env_key in ["VISIGLOT_PYTHON_BACKEND", "SUBTITLES_TO_DUBBING_PYTHON_BACKEND"] {
        if let Ok(path) = std::env::var(env_key) {
            if !path.trim().is_empty() {
                candidates.push(PathBuf::from(path));
            }
        }
    }
    if let Ok(current) = std::env::current_dir() {
        candidates.push(current.join("python_backend/server.py"));
        candidates.push(current.join("../python_backend/server.py"));
    }
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    candidates.push(manifest.join("../python_backend/server.py"));
    if let Ok(executable) = std::env::current_exe() {
        if let Some(parent) = executable.parent() {
            candidates.push(parent.join("python_backend/server.py"));
            candidates.push(parent.join("resources/python_backend/server.py"));
            candidates.push(parent.join("_up_/python_backend/server.py"));
        }
    }

    candidates
        .into_iter()
        .find(|path| path.is_file())
        .ok_or_else(|| {
            "Python model backend script was not found. Set VISIGLOT_PYTHON_BACKEND to python_backend/server.py".to_string()
        })
}

fn find_python_command(app_data_dir: Option<&Path>) -> Result<PythonCommand, String> {
    let env_python = std::env::var("VISIGLOT_PYTHON")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .or_else(|| {
            std::env::var("SUBTITLES_TO_DUBBING_PYTHON")
                .ok()
                .filter(|v| !v.trim().is_empty())
        });

    let candidates = if let Some(path) = env_python {
        vec![PythonCommand {
            program: path,
            prefix_args: Vec::new(),
        }]
    } else {
        let mut candidates = Vec::new();
        let mut roots = Vec::new();
        if let Some(dir) = app_data_dir {
            roots.push(dir.to_path_buf());
        }
        if let Ok(current) = std::env::current_dir() {
            roots.push(current);
        }
        roots.push(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(".."));
        if let Ok(executable) = std::env::current_exe() {
            if let Some(parent) = executable.parent() {
                roots.push(parent.to_path_buf());
                roots.push(parent.join("resources"));
                roots.push(parent.join("_up_"));
            }
        }

        for root in roots {
            let path = root.join(".venv").join("Scripts").join("python.exe");
            if path.is_file() {
                candidates.push(PythonCommand {
                    program: path.to_string_lossy().into_owned(),
                    prefix_args: Vec::new(),
                });
            }
        }

        candidates.extend([
            PythonCommand {
                program: "python".to_string(),
                prefix_args: Vec::new(),
            },
            PythonCommand {
                program: "py".to_string(),
                prefix_args: vec!["-3".to_string()],
            },
        ]);
        candidates
    };

    for candidate in candidates {
        let mut command = background_command(&candidate.program);
        command.args(&candidate.prefix_args).arg("--version");
        if command
            .output()
            .map(|output| output.status.success())
            .unwrap_or(false)
        {
            return Ok(candidate);
        }
    }

    Err("Python 3 was not found. Install Python or set VISIGLOT_PYTHON".to_string())
}

pub fn environment_diagnostics(
    app_data_dir: Option<&Path>,
    models_dir: Option<&Path>,
) -> Result<PythonEnvironmentReport, String> {
    environment_diagnostics_with_storage(app_data_dir, models_dir, &[], None)
}

pub fn environment_diagnostics_with_storage(
    app_data_dir: Option<&Path>,
    models_dir: Option<&Path>,
    extra_models_dirs: &[PathBuf],
    hf_cache_dir: Option<&Path>,
) -> Result<PythonEnvironmentReport, String> {
    let root = find_project_root().or_else(|_| {
        std::env::current_dir()
            .map_err(|error| format!("Could not locate the project directory: {error}"))
    })?;
    let python_command = find_python_command(app_data_dir).ok();
    let python_found = python_command.is_some();
    let python_executable = python_command
        .as_ref()
        .map(|command| command.program.clone());
    let uv_found = command_succeeds("uv", &["--version"]);
    let ffmpeg_available = command_succeeds("ffmpeg", &["-version"]);
    let ffprobe_available = command_succeeds("ffprobe", &["-version"]);

    let doctor_path = root.join("python_backend").join("doctor.py");
    let mut doctor = None;
    let mut doctor_ok = false;
    let mut message = if python_found {
        "Python was found. Run the doctor to verify model adapters and system dependencies."
            .to_string()
    } else {
        "Python 3 was not found. Install Python or run the backend setup with uv."
            .to_string()
    };

    if let Some(command_spec) = python_command {
        if doctor_path.is_file() {
            let mut command = background_command(&command_spec.program);
            command
                .args(command_spec.prefix_args)
                .arg(&doctor_path)
                .current_dir(&root)
                .env("PYTHONUTF8", "1")
                .env("PYTHONIOENCODING", "utf-8");
            if let Some(dir) = app_data_dir {
                command.env("VISIGLOT_APP_DATA_DIR", dir);
            }
            if let Some(mdir) = models_dir {
                command.env("VISIGLOT_MODELS_DIR", mdir);
            }
            if !extra_models_dirs.is_empty() {
                if let Ok(joined) = std::env::join_paths(extra_models_dirs) {
                    command.env("VISIGLOT_EXTRA_MODELS_DIRS", joined);
                }
            }
            if let Some(hf_hub) = native_inventory::resolve_hf_hub_cache_root(hf_cache_dir) {
                let hub_str = native_inventory::clean_path_string(&hf_hub);
                command.env("VISIGLOT_HF_CACHE_DIR", &hub_str);
                if hf_cache_dir.is_some() || std::env::var("HUGGINGFACE_HUB_CACHE").is_err() {
                    command.env("HUGGINGFACE_HUB_CACHE", &hub_str);
                    command.env("HF_HUB_CACHE", &hub_str);
                }
            }
            if let Ok(catalog) = find_catalog_path() {
                command.env("VISIGLOT_CATALOG_PATH", catalog);
            }
            match command.output() {
                Ok(output) => {
                    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
                    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                    doctor = serde_json::from_str(&stdout).ok();
                    doctor_ok = output.status.success() && doctor.is_some();
                    if doctor_ok {
                        message = "Python backend doctor completed successfully.".to_string();
                    } else if !stderr.is_empty() {
                        message = format!("Python backend doctor reported an error: {stderr}");
                    } else {
                        message = "Python backend doctor could not complete. Inspect the environment checks and setup log.".to_string();
                    }
                }
                Err(error) => {
                    message = format!("Could not run the Python backend doctor: {error}");
                }
            }
        } else {
            message = format!(
                "Python backend doctor was not found: {}",
                doctor_path.display()
            );
        }
    }

    Ok(PythonEnvironmentReport {
        python_found,
        python_executable,
        uv_found,
        ffmpeg_available,
        ffprobe_available,
        doctor_ok,
        doctor,
        message,
    })
}

pub(crate) fn find_project_root() -> Result<PathBuf, String> {
    if let Ok(script) = find_backend_script() {
        if let Some(root) = script.parent().and_then(|parent| parent.parent()) {
            return Ok(root.to_path_buf());
        }
    }
    std::env::current_dir().map_err(|error| error.to_string())
}

pub(crate) fn tail_text(value: &str, max_chars: usize) -> String {
    let chars = value.chars().collect::<Vec<_>>();
    if chars.len() <= max_chars {
        return value.to_string();
    }
    chars[chars.len() - max_chars..].iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Mutex, OnceLock};
    use tempfile::tempdir;

    static ENVIRONMENT_LOCK: OnceLock<Mutex<()>> = OnceLock::new();

    struct EnvironmentGuard {
        values: Vec<(&'static str, Option<String>)>,
    }

    impl EnvironmentGuard {
        fn new(entries: &[(&'static str, String)]) -> Self {
            let values = entries
                .iter()
                .map(|(key, value)| {
                    let previous = std::env::var(key).ok();
                    // Safety: guarded by ENVIRONMENT_LOCK across tests in this module.
                    unsafe {
                        std::env::set_var(key, value);
                    }
                    (*key, previous)
                })
                .collect();
            Self { values }
        }
    }

    impl Drop for EnvironmentGuard {
        fn drop(&mut self) {
            for (key, value) in &self.values {
                unsafe {
                    if let Some(value) = value {
                        std::env::set_var(key, value);
                    } else {
                        std::env::remove_var(key);
                    }
                }
            }
        }
    }

    #[test]
    fn restarts_backend_and_retries_after_unexpected_process_exit() {
        let _lock = ENVIRONMENT_LOCK
            .get_or_init(|| Mutex::new(()))
            .lock()
            .expect("backend environment lock should not be poisoned");
        let Ok(python) = find_python_command(None) else {
            return;
        };

        let directory = tempdir().expect("temporary backend directory should be created");
        let script_path = directory.path().join("fake_backend.py");
        let marker_path = directory.path().join("first-process.marker");
        std::fs::write(
            &script_path,
            r#"import json
import os
import pathlib
import sys

marker = pathlib.Path(os.environ["VISIGLOT_TEST_MARKER"])
for line in sys.stdin:
    request = json.loads(line)
    if request["command"] == "runtime_status" and not marker.exists():
        marker.write_text("crashed-once", encoding="utf-8")
        sys.exit(1)
    if request["command"] == "runtime_status":
        result = {
            "running": True,
            "pid": os.getpid(),
            "loadedModels": 0,
            "protocolVersion": 1,
            "adapters": [],
        }
    elif request["command"] == "shutdown":
        result = {"shutdown": True}
    else:
        result = {}
    print(json.dumps({"id": request["id"], "ok": True, "result": result}), flush=True)
"#,
        )
        .expect("fake backend script should be written");

        let _environment = EnvironmentGuard::new(&[
            (
                "VISIGLOT_PYTHON_BACKEND",
                script_path.to_string_lossy().into_owned(),
            ),
            ("VISIGLOT_PYTHON", python.program),
            (
                "VISIGLOT_TEST_MARKER",
                marker_path.to_string_lossy().into_owned(),
            ),
        ]);

        let mut backend = PythonBackend::default();
        let runtime = backend
            .runtime_status()
            .expect("backend should restart and recover");
        assert!(runtime.running);
        assert!(runtime.auto_start);
        assert!(runtime.restart_count >= 1);
        assert!(runtime.last_error.is_none());
        assert!(marker_path.is_file());
        assert!(backend.stop().expect("backend should stop cleanly"));
    }

    #[test]
    fn preserves_polish_text_across_the_utf8_python_protocol() {
        let _lock = ENVIRONMENT_LOCK
            .get_or_init(|| Mutex::new(()))
            .lock()
            .expect("backend environment lock should not be poisoned");
        let Ok(python) = find_python_command(None) else {
            return;
        };

        let directory = tempdir().expect("temporary backend directory should be created");
        let script_path = directory.path().join("utf8_backend.py");
        let marker_path = directory.path().join("received-text.txt");
        std::fs::write(
            &script_path,
            r#"import json
import os
import pathlib
import sys

marker = pathlib.Path(os.environ["VISIGLOT_TEST_MARKER"])
for line in sys.stdin:
    request = json.loads(line)
    command = request["command"]
    if command == "start_job":
        synthesis = request["payload"]["request"]
        marker.write_text(sys.stdin.encoding + "\n" + synthesis["text"], encoding="utf-8")
        result = {"jobId": "synthesis-1", "operation": "synthesize", "status": "running", "progress": 0.0}
    elif command == "job_status":
        result = {
            "jobId": "synthesis-1",
            "operation": "synthesize",
            "status": "completed",
            "progress": 1.0,
            "progressPayload": None,
            "result": {"audioBase64": "", "sampleRate": 48000, "backend": "fake"},
        }
    elif command == "shutdown":
        result = {"shutdown": True}
    else:
        result = {}
    print(json.dumps({"id": request["id"], "ok": True, "result": result}), flush=True)
"#,
        )
        .expect("UTF-8 backend script should be written");

        let _environment = EnvironmentGuard::new(&[
            (
                "VISIGLOT_PYTHON_BACKEND",
                script_path.to_string_lossy().into_owned(),
            ),
            ("VISIGLOT_PYTHON", python.program),
            (
                "VISIGLOT_TEST_MARKER",
                marker_path.to_string_lossy().into_owned(),
            ),
        ]);

        let mut backend = PythonBackend::default();
        let job_id = backend
            .start_synthesis_job(TtsSynthesisRequest {
                backend: "voxcpm".to_string(),
                model_path: "openbmb/VoxCPM2".to_string(),
                text: "Cześć, śniadanie było świeże. Ćma leciała nad źdźbłem trawy, a żółć miała dziwny smak.".to_string(),
                synthesis_options: TtsSynthesisOptions {
                    cfg_value: Some(2.0),
                    inference_timesteps: Some(10),
                    normalize_text: Some(false),
                    use_local: Some(true),
                    use_gpu: Some(true),
                    gpu_device: Some(0),
                    ..Default::default()
                },
                api_url: "http://localhost:7860".to_string(),
                api_key: "test-key".to_string(),
            })
            .expect("synthesis job should start");
        let result = backend
            .poll_synthesis_job(&job_id)
            .expect("synthesis job should poll")
            .expect("synthesis job should complete");

        assert_eq!(result.backend, "fake");
        let received = std::fs::read_to_string(&marker_path).expect("received text marker");
        let (encoding, received_text) = received
            .split_once('\n')
            .expect("received marker should contain the stream encoding");
        assert_eq!(encoding.trim_end_matches('\r'), "utf-8");
        assert_eq!(
            received_text,
            "Cześć, śniadanie było świeże. Ćma leciała nad źdźbłem trawy, a żółć miała dziwny smak."
        );
        assert!(backend.stop().expect("backend should stop cleanly"));
    }

    #[test]
    fn exposes_a_recoverable_status_when_backend_start_fails() {
        let backend = PythonBackend::default();
        let status = backend.unavailable_runtime_status("Python executable missing".to_string());

        assert!(!status.running);
        assert!(status.auto_start);
        assert_eq!(status.restart_count, 0);
        assert_eq!(
            status.last_error.as_deref(),
            Some("Python executable missing")
        );
    }

    #[test]
    fn matches_shared_backend_protocol_contract() {
        let contract: Value = serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/backend-protocol-contract.json"
        )))
        .expect("shared backend protocol contract must be valid JSON");

        macro_rules! decode_and_round_trip {
            ($field:literal, $type:ty) => {{
                let value = contract[$field].clone();
                let decoded: $type =
                    serde_json::from_value(value.clone()).unwrap_or_else(|error| {
                        panic!("failed to decode {field}: {error}", field = $field)
                    });
                let encoded = serde_json::to_value(decoded).unwrap_or_else(|error| {
                    panic!("failed to encode {field}: {error}", field = $field)
                });
                assert_eq!(
                    encoded, value,
                    "contract round-trip mismatch for {}",
                    $field
                );
            }};
        }

        let _: PythonBackendRuntimeStatus =
            serde_json::from_value(contract["runtimeStatus"].clone())
                .expect("runtime status wire contract should decode");
        decode_and_round_trip!("backendStatus", PythonBackendStatus);
        decode_and_round_trip!("environmentReport", PythonEnvironmentReport);
        decode_and_round_trip!("setupStatus", PythonSetupStatus);
        decode_and_round_trip!("loadedModel", PythonLoadedModelInfo);
        decode_and_round_trip!("cudaMemory", PythonCudaMemoryStatus);
        decode_and_round_trip!("backendInfo", PythonModelBackendInfo);
        decode_and_round_trip!("manifestItem", PythonBackendManifestItem);
        decode_and_round_trip!("inventoryRequest", ModelInventoryRequest);
        decode_and_round_trip!("managementRequest", ModelManagementRequest);
        decode_and_round_trip!("downloadProgress", PythonModelDownloadProgress);
        decode_and_round_trip!("inventoryItem", PythonModelInventoryItem);
        decode_and_round_trip!("cacheEntry", PythonModelCacheEntry);
        decode_and_round_trip!("cacheSummary", PythonModelCacheSummary);
        decode_and_round_trip!("operationResult", PythonModelOperationResult);
        decode_and_round_trip!("jobStart", PythonBackendJobStart);
        decode_and_round_trip!("jobStatus", PythonBackendJobStatus);
        decode_and_round_trip!("catalogItem", PythonModelCatalogItem);
        decode_and_round_trip!("whisperVerifyRequest", WhisperVerifyRequest);
        decode_and_round_trip!("forcedAlignRequest", ForcedAlignRequest);
        decode_and_round_trip!("modelLoadRequest", ModelLoadRequest);
        decode_and_round_trip!("ttsSynthesisRequest", TtsSynthesisRequest);
        decode_and_round_trip!("whisperVerifyResult", WhisperVerifyResult);
        decode_and_round_trip!("forcedAlignResult", ForcedAlignResult);
        decode_and_round_trip!("ttsSynthesisResult", TtsSynthesisResult);

        let envelopes = contract["jsonlEnvelopes"]
            .as_array()
            .expect("JSONL envelope contract must be an array");
        assert_eq!(envelopes.len(), 2);
        assert_eq!(envelopes[1]["ok"], false);
        assert_eq!(envelopes[1]["error"], "Unknown command: unknown_command");
    }

    #[test]
    fn serializes_tts_synthesis_request_with_flat_camel_case_options() {
        let request = TtsSynthesisRequest {
            backend: "dots-tts".to_string(),
            model_path: "dots-studio/dots.tts-mf".to_string(),
            text: "Test subtitle".to_string(),
            synthesis_options: TtsSynthesisOptions {
                prompt_audio_path: Some("prompt.wav".to_string()),
                prompt_text: Some("Prompt".to_string()),
                language: Some("pl".to_string()),
                num_steps: Some(12),
                guidance_scale: Some(1.5),
                speaker_scale: Some(0.75),
                use_gpu: Some(true),
                gpu_device: Some(2),
                max_new_tokens: Some(256),
                chunk_length: Some(80),
                top_p: Some(0.9),
                repetition_penalty: Some(1.1),
                temperature: Some(0.8),
                reference_audio_path: Some("reference.wav".to_string()),
                style_prompt: Some("Warm narration".to_string()),
                cfg_value: Some(2.0),
                inference_timesteps: Some(10),
                normalize_text: Some(false),
                use_local: Some(true),
                ..Default::default()
            },
            api_url: "http://localhost:7860".to_string(),
            api_key: "test-key".to_string(),
        };

        let encoded = serde_json::to_value(request).expect("serialize TTS synthesis request");
        assert_eq!(encoded["backend"], "dots-tts");
        assert_eq!(encoded["modelPath"], "dots-studio/dots.tts-mf");
        assert_eq!(encoded["text"], "Test subtitle");
        assert_eq!(encoded["promptAudioPath"], "prompt.wav");
        assert_eq!(encoded["promptText"], "Prompt");
        assert_eq!(encoded["language"], "pl");
        assert_eq!(encoded["numSteps"], 12);
        assert_eq!(encoded["guidanceScale"], 1.5_f32);
        assert_eq!(encoded["speakerScale"], 0.75_f32);
        assert_eq!(encoded["useGpu"], true);
        assert_eq!(encoded["gpuDevice"], 2);
        assert_eq!(encoded["apiUrl"], "http://localhost:7860");
        assert_eq!(encoded["apiKey"], "test-key");
        assert_eq!(encoded["maxNewTokens"], 256);
        assert_eq!(encoded["chunkLength"], 80);
        assert_eq!(encoded["topP"], 0.9_f32);
        assert_eq!(encoded["repetitionPenalty"], 1.1_f32);
        assert_eq!(encoded["temperature"], 0.8_f32);
        assert_eq!(encoded["referenceAudioPath"], "reference.wav");
        assert_eq!(encoded["stylePrompt"], "Warm narration");
        assert_eq!(encoded["cfgValue"], 2.0_f32);
        assert_eq!(encoded["inferenceTimesteps"], 10);
        assert_eq!(encoded["normalizeText"], false);
        assert_eq!(encoded["useLocal"], true);
        assert!(encoded.get("preferAudiocpp").is_none());
    }
}
