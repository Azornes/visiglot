use crate::commands::model_commands::integrity::resolve_part_path;
use futures_util::StreamExt;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;

#[derive(Debug)]
pub(crate) enum StreamTransferError {
    Cancelled,
    StreamOrPremature { message: String, bytes_written: u64 },
    Fatal(String),
}

#[derive(Debug)]
pub(crate) enum HttpDownloadError {
    Request(reqwest::Error),
    HttpStatus(reqwest::StatusCode),
    Transfer(StreamTransferError),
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
            .map_err(|e| format!("Błąd otwierania pliku tymczasowego {}: {e}", part_path.display()))
    } else {
        tokio::fs::File::create(part_path)
            .await
            .map_err(|e| format!("Błąd tworzenia pliku tymczasowego {}: {e}", part_path.display()))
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

pub(crate) async fn commit_part_file_async(
    part_path: &Path,
    final_path: &Path,
) -> Result<(), String> {
    crate::runtime_utils::replace_file_atomically_async(part_path, final_path).await
}

pub(crate) async fn stream_response_to_part_and_commit<F>(
    resp: reqwest::Response,
    final_path: &Path,
    cancel: Option<&AtomicBool>,
    label: &str,
    on_progress: F,
) -> Result<u64, StreamTransferError>
where
    F: FnMut(u64, Option<u64>),
{
    let part_path = resolve_part_path(final_path);
    let known_total = resp.content_length();
    let opts = StreamToPartOptions {
        label,
        append: false,
        initial_bytes: 0,
        expected_total_bytes: known_total,
        cancel,
        remove_part_on_error: true,
        progress_interval: None,
    };
    let written = stream_response_to_part_file(resp, &part_path, &opts, on_progress).await?;
    commit_part_file_async(&part_path, final_path)
        .await
        .map_err(StreamTransferError::Fatal)?;
    Ok(written)
}

/// Executes an HTTP GET request, verifies a success status, and streams the body to `final_path`
/// via a `.part` file and atomic commit.
pub(crate) async fn download_http_url_to_path<F>(
    client: &reqwest::Client,
    url: &str,
    final_path: &Path,
    cancel: Option<&AtomicBool>,
    label: &str,
    on_progress: F,
) -> Result<u64, HttpDownloadError>
where
    F: FnMut(u64, Option<u64>),
{
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(HttpDownloadError::Request)?;
    if !resp.status().is_success() {
        return Err(HttpDownloadError::HttpStatus(resp.status()));
    }
    stream_response_to_part_and_commit(resp, final_path, cancel, label, on_progress)
        .await
        .map_err(HttpDownloadError::Transfer)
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
        let resp = reqwest::get(format!("http://{addr}/model.onnx")).await.unwrap();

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
        let resp = reqwest::get(format!("http://{addr}/partial.bin")).await.unwrap();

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
        let dir = std::env::temp_dir().join(format!("visiglot_commit_part_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let part_path = dir.join("model.bin.part");
        let final_path = dir.join("model.bin");

        std::fs::write(&final_path, b"old-bytes").unwrap();
        std::fs::write(&part_path, b"new-bytes").unwrap();

        commit_part_file_async(&part_path, &final_path).await.unwrap();
        assert!(!part_path.exists());
        assert_eq!(std::fs::read(&final_path).unwrap(), b"new-bytes");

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
    async fn download_http_url_to_path_streams_success_and_rejects_http_error() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            for _ in 0..2 {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut req_buf = [0u8; 1024];
                let n = socket.read(&mut req_buf).await.unwrap_or(0);
                let req = String::from_utf8_lossy(&buf_slice(&req_buf, n));
                if req.starts_with("GET /ok.gguf") {
                    let _ = socket
                        .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 8\r\nConnection: close\r\n\r\nggufdata")
                        .await;
                } else {
                    let _ = socket
                        .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 3\r\nConnection: close\r\n\r\n404")
                        .await;
                }
                let _ = socket.flush().await;
            }
        });

        fn buf_slice(buf: &[u8], n: usize) -> &[u8] {
            &buf[..n]
        }

        let dir = std::env::temp_dir().join(format!("visiglot_http_dl_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let ok_path = dir.join("ok.gguf");
        let err_path = dir.join("err.gguf");
        let client = reqwest::Client::new();

        let bytes = download_http_url_to_path(
            &client,
            &format!("http://{addr}/ok.gguf"),
            &ok_path,
            None,
            "ok.gguf",
            |_, _| {},
        )
        .await
        .unwrap();
        assert_eq!(bytes, 8);
        assert_eq!(std::fs::read(&ok_path).unwrap(), b"ggufdata");

        let err = download_http_url_to_path(
            &client,
            &format!("http://{addr}/missing.gguf"),
            &err_path,
            None,
            "missing.gguf",
            |_, _| {},
        )
        .await
        .unwrap_err();
        assert!(matches!(err, HttpDownloadError::HttpStatus(reqwest::StatusCode::NOT_FOUND)));
        assert!(!err_path.exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
