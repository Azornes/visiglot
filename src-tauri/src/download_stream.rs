use crate::commands::model_commands::integrity::{
    compute_resume_offset, parse_content_range_total, read_sidecar_sha256, resolve_part_path,
    verify_and_commit_part,
};
use futures_util::StreamExt;
use reqwest::header::{AUTHORIZATION, HeaderMap, HeaderValue, USER_AGENT};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;

const DEFAULT_CONNECT_TIMEOUT_SECS: u64 = 20;
const DEFAULT_READ_TIMEOUT_SECS: u64 = 60;
const HF_CONNECT_TIMEOUT_SECS: u64 = 30;
const HF_TOTAL_TIMEOUT_SECS: u64 = 7200;

#[derive(Debug)]
pub(crate) enum StreamTransferError {
    Cancelled,
    StreamOrPremature { message: String, bytes_written: u64 },
    Fatal(String),
}

#[derive(Debug)]
pub(crate) enum DownloadAttemptError {
    Cancelled,
    Retryable {
        message: String,
        retry_after_secs: Option<u64>,
        http_status: Option<reqwest::StatusCode>,
    },
    FatalForUrl {
        message: String,
        http_status: Option<reqwest::StatusCode>,
    },
}

impl DownloadAttemptError {
    pub(crate) fn map_error<E>(
        self,
        on_cancelled: impl FnOnce() -> E,
        on_http_status: impl FnOnce(reqwest::StatusCode) -> E,
        on_message: impl FnOnce(String) -> E,
    ) -> E {
        match self {
            Self::Cancelled => on_cancelled(),
            Self::Retryable {
                http_status: Some(status),
                ..
            }
            | Self::FatalForUrl {
                http_status: Some(status),
                ..
            } => on_http_status(status),
            Self::Retryable { message, .. } | Self::FatalForUrl { message, .. } => {
                on_message(message)
            }
        }
    }
}

pub(crate) struct ResilientDownloadClients {
    pub(crate) primary: reqwest::Client,
    pub(crate) http1: reqwest::Client,
}

impl ResilientDownloadClients {
    pub(crate) fn build(
        default_headers: Option<HeaderMap>,
        connect_timeout: Duration,
        read_timeout: Duration,
        total_timeout: Option<Duration>,
    ) -> Result<Self, String> {
        let make_client = |http1_only: bool| -> Result<reqwest::Client, String> {
            let mut builder = reqwest::Client::builder()
                .connect_timeout(connect_timeout)
                .read_timeout(read_timeout);
            if let Some(total) = total_timeout {
                builder = builder.timeout(total);
            }
            if let Some(headers) = default_headers.as_ref() {
                builder = builder.default_headers(headers.clone());
            }
            if http1_only {
                builder = builder.http1_only();
            }
            builder
                .build()
                .map_err(|e| format!("Błąd tworzenia klienta HTTP: {}", format_error_chain(&e)))
        };

        Ok(Self {
            primary: make_client(false)?,
            http1: make_client(true)?,
        })
    }

    pub(crate) fn browser() -> Result<Self, String> {
        Self::build(
            None,
            Duration::from_secs(DEFAULT_CONNECT_TIMEOUT_SECS),
            Duration::from_secs(DEFAULT_READ_TIMEOUT_SECS),
            None,
        )
    }

    pub(crate) fn with_user_agent(
        user_agent: &str,
        total_timeout: Option<Duration>,
    ) -> Result<Self, String> {
        let mut headers = HeaderMap::new();
        if let Ok(ua) = HeaderValue::from_str(user_agent) {
            headers.insert(USER_AGENT, ua);
        }
        Self::build(
            Some(headers),
            Duration::from_secs(DEFAULT_CONNECT_TIMEOUT_SECS),
            Duration::from_secs(DEFAULT_READ_TIMEOUT_SECS),
            total_timeout,
        )
    }

    pub(crate) fn huggingface(user_agent: &str) -> Result<Self, String> {
        let mut headers = HeaderMap::new();
        if let Ok(ua) = HeaderValue::from_str(user_agent) {
            headers.insert(USER_AGENT, ua);
        }
        if let Some(token) = std::env::var("HF_TOKEN")
            .ok()
            .or_else(|| std::env::var("HUGGING_FACE_HUB_TOKEN").ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            && let Ok(val) = HeaderValue::from_str(&format!("Bearer {token}"))
        {
            headers.insert(AUTHORIZATION, val);
        }
        Self::build(
            Some(headers),
            Duration::from_secs(HF_CONNECT_TIMEOUT_SECS),
            Duration::from_secs(DEFAULT_READ_TIMEOUT_SECS),
            Some(Duration::from_secs(HF_TOTAL_TIMEOUT_SECS)),
        )
    }

    pub(crate) fn primary(&self) -> &reqwest::Client {
        &self.primary
    }
}

/// Sliding-window transfer rate meter (5s window, decays gracefully when no bytes arrive).
#[derive(Debug, Clone)]
pub(crate) struct RateMeter {
    start_bytes: u64,
    samples: std::collections::VecDeque<(Instant, u64)>,
}

impl RateMeter {
    const WINDOW: Duration = Duration::from_secs(5);
    const MIN_SPAN: Duration = Duration::from_secs(1);

    pub(crate) fn new(start_bytes: u64) -> Self {
        Self {
            start_bytes,
            samples: std::collections::VecDeque::new(),
        }
    }

    pub(crate) fn sample(&mut self, bytes: u64, now: Instant) -> Option<f64> {
        if bytes <= self.start_bytes && self.samples.is_empty() {
            return None;
        }
        self.samples.push_back((now, bytes));
        while self.samples.len() >= 2
            && now.saturating_duration_since(self.samples[1].0) >= Self::WINDOW
        {
            self.samples.pop_front();
        }
        let (t0, b0) = *self.samples.front()?;
        let span = now.saturating_duration_since(t0);
        if span < Self::MIN_SPAN {
            return None;
        }
        Some(bytes.saturating_sub(b0) as f64 / span.as_secs_f64())
    }
}

pub(crate) fn parse_retry_after_secs(header_val: &str) -> Option<u64> {
    header_val
        .trim()
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v > 0.0)
        .map(|v| (v.ceil() as u64).clamp(1, 10))
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct DownloadProgressEvent {
    pub(crate) downloaded_bytes: u64,
    pub(crate) total_bytes: Option<u64>,
    pub(crate) verifying: bool,
}

pub(crate) struct ResilientDownloadOptions<'a> {
    pub(crate) label: &'a str,
    pub(crate) user_agent: Option<&'a str>,
    pub(crate) cancel: Option<&'a AtomicBool>,
    pub(crate) max_reconnects: usize,
    pub(crate) retry_delay: Duration,
    pub(crate) progress_interval: Option<Duration>,
    pub(crate) verify_sidecar_sha256: bool,
    pub(crate) prefer_http1: bool,
}

pub(crate) async fn existing_non_empty_file_size(final_path: &Path) -> Option<u64> {
    if !final_path.is_file() {
        return None;
    }
    let size = tokio::fs::metadata(final_path)
        .await
        .map(|m| m.len())
        .unwrap_or(0);
    (size > 0).then_some(size)
}

pub(crate) struct StreamToPartOptions<'a> {
    pub label: &'a str,
    pub append: bool,
    pub initial_bytes: u64,
    pub expected_total_bytes: Option<u64>,
    pub cancel: Option<&'a AtomicBool>,
    pub remove_part_on_error: bool,
    pub progress_interval: Option<Duration>,
}

pub(crate) fn format_error_chain(err: &(dyn std::error::Error + 'static)) -> String {
    let mut parts = vec![err.to_string()];
    let mut current = err.source();
    while let Some(cause) = current {
        let msg = cause.to_string();
        if !msg.is_empty() && !parts.iter().any(|existing| existing == &msg) {
            parts.push(msg);
        }
        current = cause.source();
    }
    parts.join(" -> ")
}

async fn open_part_file(part_path: &Path, append: bool) -> Result<tokio::fs::File, String> {
    if append {
        tokio::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(part_path)
            .await
            .map_err(|e| {
                format!(
                    "Błąd otwierania pliku tymczasowego {}: {e}",
                    part_path.display()
                )
            })
    } else {
        tokio::fs::File::create(part_path).await.map_err(|e| {
            format!(
                "Błąd tworzenia pliku tymczasowego {}: {e}",
                part_path.display()
            )
        })
    }
}

/// Streams an HTTP response into `part_path` (creating or appending) and reports progress.
/// Leaves promoting `part_path` to the final destination to the caller (or `commit_part_file_async`).
pub(crate) async fn stream_response_to_part_file<F>(
    resp: reqwest::Response,
    part_path: &Path,
    options: &StreamToPartOptions<'_>,
    mut on_progress: F,
) -> Result<u64, StreamTransferError>
where
    F: FnMut(u64, Option<u64>),
{
    let resp_len = resp.content_length();
    let total_bytes = options.expected_total_bytes.or(resp_len);

    let mut out_file = open_part_file(part_path, options.append)
        .await
        .map_err(StreamTransferError::Fatal)?;

    let mut stream = resp.bytes_stream();
    let mut downloaded_bytes = options.initial_bytes;
    let mut last_emit = Instant::now();
    let mut stream_err: Option<String> = None;

    while let Some(chunk_res) = stream.next().await {
        if options.cancel.is_some_and(|c| c.load(Ordering::Relaxed)) {
            drop(out_file);
            let _ = tokio::fs::remove_file(part_path).await;
            return Err(StreamTransferError::Cancelled);
        }

        match chunk_res {
            Ok(chunk) => {
                if let Err(e) = out_file.write_all(&chunk).await {
                    drop(out_file);
                    if options.remove_part_on_error {
                        let _ = tokio::fs::remove_file(part_path).await;
                    }
                    return Err(StreamTransferError::Fatal(format!(
                        "Błąd zapisu do pliku dla {}: {e}",
                        options.label
                    )));
                }
                downloaded_bytes = downloaded_bytes.saturating_add(chunk.len() as u64);

                let should_emit = match options.progress_interval {
                    None => true,
                    Some(interval) => {
                        last_emit.elapsed() >= interval
                            || total_bytes.is_some_and(|t| t > 0 && downloaded_bytes >= t)
                    }
                };
                if should_emit {
                    on_progress(downloaded_bytes, total_bytes);
                    last_emit = Instant::now();
                }
            }
            Err(e) => {
                stream_err = Some(format!(
                    "Błąd strumienia pobierania dla {}: {}",
                    options.label,
                    format_error_chain(&e)
                ));
                break;
            }
        }
    }

    if stream_err.is_none()
        && let Some(expected) = total_bytes
        && expected > 0
        && downloaded_bytes < expected
    {
        stream_err = Some(format!(
            "Połączenie zostało przerwane przedwcześnie ({} / {} B)",
            downloaded_bytes, expected
        ));
    }

    if let Some(message) = stream_err {
        let _ = out_file.flush().await;
        drop(out_file);
        if options.remove_part_on_error {
            let _ = tokio::fs::remove_file(part_path).await;
        }
        return Err(StreamTransferError::StreamOrPremature {
            message,
            bytes_written: downloaded_bytes,
        });
    }

    out_file.flush().await.map_err(|e| {
        StreamTransferError::Fatal(format!(
            "Nie udało się zapisać bufora {}: {e}",
            part_path.display()
        ))
    })?;
    drop(out_file);

    Ok(downloaded_bytes)
}

pub(crate) async fn verify_and_commit_part_async(
    part_path: &Path,
    final_path: &Path,
    expected_sha256: Option<&str>,
) -> Result<(), String> {
    if let Some(expected) = expected_sha256 {
        let part_owned = part_path.to_path_buf();
        let final_owned = final_path.to_path_buf();
        let expected_owned = expected.to_string();
        tokio::task::spawn_blocking(move || {
            verify_and_commit_part(&part_owned, &final_owned, Some(&expected_owned)).map(|_| ())
        })
        .await
        .map_err(|e| format!("SHA-256 verification task failed: {e}"))?
    } else {
        crate::runtime_utils::replace_file_atomically_async(part_path, final_path).await
    }
}

async fn finalize_part_with_progress<F>(
    part_path: &Path,
    target_path: &Path,
    downloaded_bytes: u64,
    verify_sidecar_sha256: bool,
    on_progress: &mut F,
) -> Result<(), DownloadAttemptError>
where
    F: FnMut(DownloadProgressEvent),
{
    let expected_sha256 = if verify_sidecar_sha256 {
        read_sidecar_sha256(target_path)
    } else {
        None
    };
    if expected_sha256.is_some() {
        on_progress(DownloadProgressEvent {
            downloaded_bytes,
            total_bytes: Some(downloaded_bytes),
            verifying: true,
        });
    }
    verify_and_commit_part_async(part_path, target_path, expected_sha256.as_deref())
        .await
        .map_err(|message| DownloadAttemptError::FatalForUrl {
            message,
            http_status: None,
        })?;
    on_progress(DownloadProgressEvent {
        downloaded_bytes,
        total_bytes: Some(downloaded_bytes),
        verifying: false,
    });
    Ok(())
}

async fn send_download_get(
    client: &reqwest::Client,
    url: &str,
    user_agent: Option<&str>,
    range_start: u64,
) -> Result<reqwest::Response, DownloadAttemptError> {
    let mut req = client
        .get(url)
        .header("Accept", "*/*")
        .header("Accept-Encoding", "identity");

    if let Some(ua) = user_agent {
        req = req.header("User-Agent", ua);
    }
    if range_start > 0 {
        req = req.header("Range", format!("bytes={}-", range_start));
    }

    req.send()
        .await
        .map_err(|e| DownloadAttemptError::Retryable {
            message: format!("Błąd żądania HTTP dla {}: {}", url, format_error_chain(&e)),
            retry_after_secs: None,
            http_status: None,
        })
}

async fn probe_remote_total_size(
    client: &reqwest::Client,
    url: &str,
    user_agent: Option<&str>,
) -> Option<u64> {
    let mut req = client
        .head(url)
        .header("Accept", "*/*")
        .header("Accept-Encoding", "identity");
    if let Some(ua) = user_agent {
        req = req.header("User-Agent", ua);
    }
    let resp = req.send().await.ok()?;
    if resp.status().is_success() {
        resp.content_length().filter(|&n| n > 0)
    } else {
        None
    }
}

/// Resiliently downloads `url` into `target_path` via a `.part` file with HTTP `Range` resume,
/// HTTP `416` validation, stream reconnects with HTTP/1.1 fallback, and optional sidecar SHA-256 verification.
pub(crate) async fn download_url_resilient<F>(
    clients: &ResilientDownloadClients,
    url: &str,
    target_path: &Path,
    options: &ResilientDownloadOptions<'_>,
    mut on_progress: F,
) -> Result<u64, DownloadAttemptError>
where
    F: FnMut(DownloadProgressEvent),
{
    if options.cancel.is_some_and(|c| c.load(Ordering::Relaxed)) {
        return Err(DownloadAttemptError::Cancelled);
    }

    let tmp_path = resolve_part_path(target_path);
    if let Some(parent) = target_path.parent()
        && !parent.as_os_str().is_empty()
    {
        let _ = tokio::fs::create_dir_all(parent).await;
    }

    let client = if options.prefer_http1 {
        &clients.http1
    } else {
        &clients.primary
    };
    let mut existing_size = compute_resume_offset(&tmp_path);

    let mut resp = send_download_get(client, url, options.user_agent, existing_size).await?;

    // HTTP 416 recovery: verify if `.part` already equals the full remote size.
    if existing_size > 0 && resp.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        let mut remote_total = resp
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(parse_content_range_total);
        if remote_total.is_none() {
            remote_total = probe_remote_total_size(client, url, options.user_agent).await;
        }

        if remote_total == Some(existing_size) {
            finalize_part_with_progress(
                &tmp_path,
                target_path,
                existing_size,
                options.verify_sidecar_sha256,
                &mut on_progress,
            )
            .await?;
            return Ok(existing_size);
        }

        let _ = tokio::fs::remove_file(&tmp_path).await;
        existing_size = 0;
        resp = send_download_get(client, url, options.user_agent, 0).await?;
    }

    let status = resp.status();
    if !status.is_success() {
        let code = status.as_u16();
        let message = format!("Błąd pobierania z {}: HTTP {}", url, status);
        if matches!(code, 401 | 403 | 404 | 410) {
            if code == 404 {
                let _ = tokio::fs::remove_file(&tmp_path).await;
            }
            return Err(DownloadAttemptError::FatalForUrl {
                message,
                http_status: Some(status),
            });
        }
        let retry_after_secs = if code == 429 || code == 503 {
            resp.headers()
                .get(reqwest::header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .and_then(parse_retry_after_secs)
        } else {
            None
        };
        return Err(DownloadAttemptError::Retryable {
            message,
            retry_after_secs,
            http_status: Some(status),
        });
    }

    let mut is_resumed = existing_size > 0 && status == reqwest::StatusCode::PARTIAL_CONTENT;
    if existing_size > 0 && !is_resumed {
        existing_size = 0;
    }

    let mut total_bytes = resp
        .headers()
        .get(reqwest::header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(parse_content_range_total)
        .or_else(|| {
            resp.content_length().map(|len| {
                if is_resumed {
                    existing_size.saturating_add(len)
                } else {
                    len
                }
            })
        });

    let mut downloaded_bytes: u64 = existing_size;
    on_progress(DownloadProgressEvent {
        downloaded_bytes,
        total_bytes,
        verifying: false,
    });

    let mut stream_reconnects = 0usize;

    loop {
        let stream_opts = StreamToPartOptions {
            label: options.label,
            append: is_resumed,
            initial_bytes: downloaded_bytes,
            expected_total_bytes: total_bytes.filter(|&t| t > 0),
            cancel: options.cancel,
            remove_part_on_error: false,
            progress_interval: options.progress_interval,
        };

        match stream_response_to_part_file(resp, &tmp_path, &stream_opts, |bytes, total_opt| {
            on_progress(DownloadProgressEvent {
                downloaded_bytes: bytes,
                total_bytes: total_opt,
                verifying: false,
            });
        })
        .await
        {
            Ok(final_bytes) => {
                downloaded_bytes = final_bytes;
                break;
            }
            Err(StreamTransferError::Fatal(message)) => {
                return Err(DownloadAttemptError::FatalForUrl {
                    message,
                    http_status: None,
                });
            }
            Err(StreamTransferError::Cancelled) => {
                return Err(DownloadAttemptError::Cancelled);
            }
            Err(StreamTransferError::StreamOrPremature {
                message,
                bytes_written,
            }) => {
                downloaded_bytes = bytes_written;
                if stream_reconnects >= options.max_reconnects || downloaded_bytes == 0 {
                    return Err(DownloadAttemptError::Retryable {
                        message,
                        retry_after_secs: None,
                        http_status: None,
                    });
                }

                stream_reconnects += 1;
                log::warn!(
                    "{} — wznawianie od bajtu {} (próba {}/{})",
                    message,
                    downloaded_bytes,
                    stream_reconnects,
                    options.max_reconnects
                );
                if !options.retry_delay.is_zero() {
                    tokio::time::sleep(options.retry_delay).await;
                }
                if options.cancel.is_some_and(|c| c.load(Ordering::Relaxed)) {
                    let _ = tokio::fs::remove_file(&tmp_path).await;
                    return Err(DownloadAttemptError::Cancelled);
                }

                let reconnect_client = if stream_reconnects == options.max_reconnects {
                    &clients.http1
                } else {
                    client
                };
                let reconnect_resp =
                    send_download_get(reconnect_client, url, options.user_agent, downloaded_bytes)
                        .await?;
                let reconnect_status = reconnect_resp.status();
                if !reconnect_status.is_success() {
                    return Err(DownloadAttemptError::Retryable {
                        message: format!(
                            "Błąd wznowienia pobierania z {}: HTTP {}",
                            url, reconnect_status
                        ),
                        retry_after_secs: None,
                        http_status: Some(reconnect_status),
                    });
                }

                if reconnect_status == reqwest::StatusCode::PARTIAL_CONTENT {
                    is_resumed = true;
                    if total_bytes.unwrap_or(0) == 0 {
                        total_bytes = reconnect_resp
                            .headers()
                            .get(reqwest::header::CONTENT_RANGE)
                            .and_then(|v| v.to_str().ok())
                            .and_then(parse_content_range_total)
                            .or_else(|| {
                                reconnect_resp
                                    .content_length()
                                    .map(|len| downloaded_bytes.saturating_add(len))
                            });
                    }
                } else {
                    is_resumed = false;
                    downloaded_bytes = 0;
                    total_bytes = reconnect_resp.content_length();
                }
                resp = reconnect_resp;
            }
        }
    }

    finalize_part_with_progress(
        &tmp_path,
        target_path,
        downloaded_bytes,
        options.verify_sidecar_sha256,
        &mut on_progress,
    )
    .await?;
    Ok(downloaded_bytes)
}

/// Resiliently downloads `url` via `download_url_resilient` into a temporary directory and returns its bytes.
pub(crate) async fn download_url_bytes_resilient(
    clients: &ResilientDownloadClients,
    url: &str,
    label: &str,
    user_agent: Option<&str>,
) -> Result<Vec<u8>, DownloadAttemptError> {
    let temp_dir = tempfile::tempdir().map_err(|e| DownloadAttemptError::FatalForUrl {
        message: format!("Błąd tworzenia katalogu tymczasowego dla {label}: {e}"),
        http_status: None,
    })?;
    let target_path = temp_dir.path().join("payload.bin");
    let opts = ResilientDownloadOptions {
        label,
        user_agent,
        cancel: None,
        max_reconnects: 2,
        retry_delay: Duration::from_millis(500),
        progress_interval: None,
        verify_sidecar_sha256: false,
        prefer_http1: false,
    };
    download_url_resilient(clients, url, &target_path, &opts, |_| {}).await?;
    tokio::fs::read(&target_path)
        .await
        .map_err(|e| DownloadAttemptError::FatalForUrl {
            message: format!("Błąd odczytu pobranych danych dla {label}: {e}"),
            http_status: None,
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_bytes_server(content_len: usize, body: &'static [u8]) -> std::net::SocketAddr {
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
        });

        addr
    }

    #[tokio::test]
    async fn appends_to_existing_part_when_resuming() {
        let dir = std::env::temp_dir().join(format!("visiglot_dl_resume_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part_path = dir.join("model.onnx.part");
        std::fs::write(&part_path, b"abc").unwrap();

        let addr = spawn_bytes_server(4, b"defg").await;
        let resp = reqwest::get(format!("http://{addr}/model.onnx"))
            .await
            .unwrap();

        let opts = StreamToPartOptions {
            label: "model.onnx",
            append: true,
            initial_bytes: 3,
            expected_total_bytes: Some(7),
            cancel: None,
            remove_part_on_error: false,
            progress_interval: None,
        };
        let written = stream_response_to_part_file(resp, &part_path, &opts, |_, _| {})
            .await
            .expect("resume append should succeed");

        assert_eq!(written, 7);
        assert_eq!(std::fs::read(&part_path).unwrap(), b"abcdefg");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn preserves_part_file_on_premature_eof_when_requested() {
        let dir = std::env::temp_dir().join(format!("visiglot_dl_eof_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part_path = dir.join("partial.bin.part");

        let addr = spawn_bytes_server(20, b"only-ten!!").await;
        let resp = reqwest::get(format!("http://{addr}/partial.bin"))
            .await
            .unwrap();

        let opts = StreamToPartOptions {
            label: "partial.bin",
            append: false,
            initial_bytes: 0,
            expected_total_bytes: Some(20),
            cancel: None,
            remove_part_on_error: false,
            progress_interval: Some(Duration::from_millis(50)),
        };
        let res = stream_response_to_part_file(resp, &part_path, &opts, |_, _| {}).await;

        assert!(matches!(
            res,
            Err(StreamTransferError::StreamOrPremature {
                bytes_written: 10,
                ..
            })
        ));
        assert_eq!(std::fs::read(&part_path).unwrap(), b"only-ten!!");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn commit_part_file_async_overwrites_existing_target() {
        let dir =
            std::env::temp_dir().join(format!("visiglot_commit_part_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part_path = dir.join("model.bin.part");
        let final_path = dir.join("model.bin");

        std::fs::write(&final_path, b"old-bytes").unwrap();
        std::fs::write(&part_path, b"new-bytes").unwrap();

        verify_and_commit_part_async(&part_path, &final_path, None)
            .await
            .unwrap();
        assert!(!part_path.exists());
        assert_eq!(std::fs::read(&final_path).unwrap(), b"new-bytes");

        let sha_part = dir.join("sha.bin.part");
        let sha_final = dir.join("sha.bin");
        std::fs::write(&sha_part, b"abc").unwrap();
        let err = verify_and_commit_part_async(
            &sha_part,
            &sha_final,
            Some("0000000000000000000000000000000000000000000000000000000000000000"),
        )
        .await
        .unwrap_err();
        assert!(err.contains("SHA-256 checksum mismatch"));
        assert!(!sha_final.exists());

        std::fs::write(&sha_part, b"abc").unwrap();
        verify_and_commit_part_async(
            &sha_part,
            &sha_final,
            Some("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"),
        )
        .await
        .unwrap();
        assert!(!sha_part.exists());
        assert_eq!(std::fs::read(&sha_final).unwrap(), b"abc");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn existing_non_empty_file_size_checks_presence_and_non_zero_length() {
        let dir = std::env::temp_dir().join(format!("visiglot_existing_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let missing = dir.join("missing.gguf");
        let empty = dir.join("empty.gguf");
        let valid = dir.join("valid.gguf");

        std::fs::write(&empty, b"").unwrap();
        std::fs::write(&valid, b"12345").unwrap();

        assert_eq!(existing_non_empty_file_size(&missing).await, None);
        assert_eq!(existing_non_empty_file_size(&empty).await, None);
        assert_eq!(existing_non_empty_file_size(&valid).await, Some(5));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[tokio::test]
    async fn download_url_resilient_handles_200_404_range_resume_416_and_reconnect() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                let mut req_buf = [0u8; 2048];
                let n = socket.read(&mut req_buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&req_buf[..n]);
                let first_line = req.lines().next().unwrap_or("");
                let has_range_3 = req.to_ascii_lowercase().contains("range: bytes=3-");
                let has_range_4 = req.to_ascii_lowercase().contains("range: bytes=4-");
                let has_range_8 = req.to_ascii_lowercase().contains("range: bytes=8-");

                if first_line.starts_with("GET /ok.gguf") {
                    let _ = socket
                        .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\nConnection: close\r\n\r\nggufdata")
                        .await;
                } else if first_line.starts_with("GET /missing.gguf") {
                    let _ = socket
                        .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 3\r\nConnection: close\r\n\r\n404")
                        .await;
                } else if first_line.starts_with("GET /resume.bin") && has_range_3 {
                    let _ = socket
                        .write_all(
                            b"HTTP/1.1 206 Partial Content\r\nContent-Length: 4\r\nContent-Range: bytes 3-6/7\r\nConnection: close\r\n\r\ndefg",
                        )
                        .await;
                } else if first_line.starts_with("GET /416.bin") && has_range_8 {
                    let _ = socket
                        .write_all(
                            b"HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */8\r\nConnection: close\r\n\r\n",
                        )
                        .await;
                } else if first_line.starts_with("GET /flaky.bin") {
                    if has_range_4 {
                        let _ = socket
                            .write_all(
                                b"HTTP/1.1 206 Partial Content\r\nContent-Length: 4\r\nContent-Range: bytes 4-7/8\r\nConnection: close\r\n\r\n5678",
                            )
                            .await;
                    } else {
                        let _ = socket
                            .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\nConnection: close\r\n\r\n1234")
                            .await;
                    }
                }
                let _ = socket.flush().await;
            }
        });

        let dir = std::env::temp_dir().join(format!("visiglot_http_dl_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let clients = ResilientDownloadClients::browser().unwrap();
        let opts = ResilientDownloadOptions {
            label: "test",
            user_agent: None,
            cancel: None,
            max_reconnects: 2,
            retry_delay: Duration::from_millis(10),
            progress_interval: None,
            verify_sidecar_sha256: false,
            prefer_http1: false,
        };

        let ok_path = dir.join("ok.gguf");
        let bytes = download_url_resilient(
            &clients,
            &format!("http://{addr}/ok.gguf"),
            &ok_path,
            &opts,
            |_| {},
        )
        .await
        .unwrap();
        assert_eq!(bytes, 8);
        assert_eq!(std::fs::read(&ok_path).unwrap(), b"ggufdata");

        let err_path = dir.join("err.gguf");
        let err = download_url_resilient(
            &clients,
            &format!("http://{addr}/missing.gguf"),
            &err_path,
            &opts,
            |_| {},
        )
        .await
        .unwrap_err();
        assert!(matches!(
            err,
            DownloadAttemptError::FatalForUrl {
                http_status: Some(reqwest::StatusCode::NOT_FOUND),
                ..
            }
        ));
        assert!(!err_path.exists());

        let resume_path = dir.join("resume.bin");
        std::fs::write(resolve_part_path(&resume_path), b"abc").unwrap();
        let resumed = download_url_resilient(
            &clients,
            &format!("http://{addr}/resume.bin"),
            &resume_path,
            &opts,
            |_| {},
        )
        .await
        .unwrap();
        assert_eq!(resumed, 7);
        assert_eq!(std::fs::read(&resume_path).unwrap(), b"abcdefg");

        let complete_416 = dir.join("416.bin");
        std::fs::write(resolve_part_path(&complete_416), b"12345678").unwrap();
        let len_416 = download_url_resilient(
            &clients,
            &format!("http://{addr}/416.bin"),
            &complete_416,
            &opts,
            |_| {},
        )
        .await
        .unwrap();
        assert_eq!(len_416, 8);
        assert_eq!(std::fs::read(&complete_416).unwrap(), b"12345678");

        let flaky_path = dir.join("flaky.bin");
        let flaky_bytes = download_url_resilient(
            &clients,
            &format!("http://{addr}/flaky.bin"),
            &flaky_path,
            &opts,
            |_| {},
        )
        .await
        .unwrap();
        assert_eq!(flaky_bytes, 8);
        assert_eq!(std::fs::read(&flaky_path).unwrap(), b"12345678");

        let raw_bytes = download_url_bytes_resilient(
            &clients,
            &format!("http://{addr}/ok.gguf"),
            "ok.gguf",
            Some("Visiglot-Test/1.0"),
        )
        .await
        .unwrap();
        assert_eq!(raw_bytes, b"ggufdata");

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn download_attempt_error_maps_cancelled_http_status_and_message() {
        let map = |err: DownloadAttemptError| {
            err.map_error(
                || "cancelled".to_string(),
                |s| format!("http:{}", s.as_u16()),
                |m| format!("msg:{m}"),
            )
        };
        assert_eq!(map(DownloadAttemptError::Cancelled), "cancelled");
        assert_eq!(
            map(DownloadAttemptError::Retryable {
                message: "rate limited".to_string(),
                retry_after_secs: Some(2),
                http_status: Some(reqwest::StatusCode::TOO_MANY_REQUESTS),
            }),
            "http:429"
        );
        assert_eq!(
            map(DownloadAttemptError::FatalForUrl {
                message: "dns error".to_string(),
                http_status: None,
            }),
            "msg:dns error"
        );
    }

    #[test]
    fn rate_meter_smooths_sliding_window_and_decays() {
        let t0 = Instant::now();
        let mut meter = RateMeter::new(0);
        assert!(meter.sample(0, t0).is_none());
        // First non-zero sample anchors the window; span < 1s returns None
        assert!(
            meter
                .sample(1000, t0 + Duration::from_millis(500))
                .is_none()
        );
        // (2000 - 1000) / (2.0 - 0.5) = 666.67 B/s
        let r1 = meter
            .sample(2000, t0 + Duration::from_secs(2))
            .expect("rate");
        assert!((r1 - (1000.0 / 1.5)).abs() < 1.0, "got {r1}");
        // No new bytes by t+6s decays gracefully over the trailing 5s window
        let r2 = meter
            .sample(2000, t0 + Duration::from_secs(6))
            .expect("decayed");
        assert!(r2 < r1, "expected decay: r2={r2} >= r1={r1}");
    }
}
