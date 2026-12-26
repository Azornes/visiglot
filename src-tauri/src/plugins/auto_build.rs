use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

/// Aktualizuje czas modyfikacji pliku na bieżący czas systemowy, zapobiegając fałszywym rekompilacjom
pub fn touch_file(path: &Path) {
    if let Ok(file) = fs::OpenOptions::new().write(true).open(path) {
        let times = std::fs::FileTimes::new().set_modified(std::time::SystemTime::now());
        let _ = file.set_times(times);
    }
}

/// Zwraca `true` w środowisku testowym Cargo, gdzie auto-kompilacja wtyczek powinna być pomijana.
pub fn should_skip_auto_build() -> bool {
    cfg!(test)
        || std::env::var_os("RUST_TEST_THREADS").is_some()
        || std::env::var_os("CARGO_TARGET_TMPDIR").is_some()
}

/// Sprawdza (z cache'owaniem w procesie), czy kompilator cargo jest dostępny w zmiennej PATH.
pub fn is_cargo_available() -> bool {
    static CARGO_AVAILABLE: OnceLock<bool> = OnceLock::new();
    *CARGO_AVAILABLE.get_or_init(|| {
        Command::new("cargo")
            .arg("--version")
            .output()
            .map(|out| out.status.success())
            .unwrap_or(false)
    })
}

/// Sprawdza, czy plik docelowy (.dll) wymaga rekompilacji względem źródeł
pub fn needs_recompile(src_path: &Path, dll_file: &Path) -> bool {
    if !dll_file.exists() {
        return true;
    }

    let dll_time = match fs::metadata(dll_file).and_then(|m| m.modified()) {
        Ok(t) => t,
        Err(_) => return true,
    };

    // Jeśli ścieżka źródłowa to pojedynczy plik .rs lub Cargo.toml
    if src_path.is_file() {
        if let Ok(src_time) = fs::metadata(src_path).and_then(|m| m.modified()) {
            return src_time > dll_time;
        }
        return false;
    }

    // Jeśli to folder wtyczki, rekursywnie sprawdzamy Cargo.toml oraz pliki w folderze src
    let cargo_toml = src_path.join("Cargo.toml");
    if let Ok(t) = fs::metadata(&cargo_toml).and_then(|m| m.modified())
        && t > dll_time
    {
        return true;
    }

    let src_dir = src_path.join("src");
    if src_dir.exists()
        && let Ok(entries) = fs::read_dir(&src_dir)
    {
        for entry in entries.flatten() {
            if let Ok(t) = fs::metadata(entry.path()).and_then(|m| m.modified())
                && t > dll_time
            {
                return true;
            }
        }
    }

    false
}

/// Znajduje ścieżkę do ocr_translator_sdk w projekcie
pub fn resolve_sdk_path() -> Option<PathBuf> {
    let candidates = [
        PathBuf::from("ocr_translator_sdk"),
        PathBuf::from("../ocr_translator_sdk"),
    ];

    for c in candidates {
        if c.exists() && c.join("Cargo.toml").exists() {
            if let Ok(canon) = fs::canonicalize(&c) {
                return Some(canon);
            }
            return Some(c);
        }
    }

    // Sprawdź obok pliku wykonywalnego
    if let Ok(exe) = std::env::current_exe()
        && let Some(parent) = exe.parent()
    {
        let p = parent.join("ocr_translator_sdk");
        if p.exists() {
            return Some(p);
        }
    }

    None
}

fn strip_windows_verbatim_prefix(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let raw = path.to_string_lossy();
        if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = raw.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    path
}

fn resolve_abs_dir(dir: &Path) -> PathBuf {
    let resolved = fs::canonicalize(dir).unwrap_or_else(|_| {
        if dir.is_relative() {
            std::env::current_dir().unwrap_or_default().join(dir)
        } else {
            dir.to_path_buf()
        }
    });
    strip_windows_verbatim_prefix(resolved)
}

fn summarize_cargo_stderr(stderr: &[u8]) -> String {
    let text = String::from_utf8_lossy(stderr);
    let tail: Vec<&str> = text
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .rev()
        .take(8)
        .collect();
    tail.into_iter().rev().collect::<Vec<_>>().join(" | ")
}

fn run_cargo_release_build(project_dir: &Path, cache_dir: &Path) -> Result<(), String> {
    let clean_project_dir = strip_windows_verbatim_prefix(project_dir.to_path_buf());
    let clean_cache_dir = strip_windows_verbatim_prefix(cache_dir.to_path_buf());

    let output = Command::new("cargo")
        .args(["build", "--release"])
        .current_dir(&clean_project_dir)
        .env("CARGO_TARGET_DIR", &clean_cache_dir)
        // Gdy aplikacja działa pod `cargo run` (`tauri dev`), usuwamy zmienne bieżącego crate'a rodzica
        .env_remove("CARGO_MANIFEST_DIR")
        .env_remove("CARGO_PKG_NAME")
        .env_remove("CARGO_PKG_VERSION")
        .env_remove("CARGO_CRATE_NAME")
        .env_remove("CARGO_BIN_NAME")
        .output()
        .map_err(|e| format!("Uruchomienie cargo nie powiodło się: {e}"))?;

    if output.status.success() {
        return Ok(());
    }

    let detail = summarize_cargo_stderr(&output.stderr);
    if detail.is_empty() {
        Err(format!("kod {:?}", output.status.code()))
    } else {
        Err(format!("kod {:?}: {}", output.status.code(), detail))
    }
}

/// Szybko wyznacza nazwy plików `.dll` wymagających rekompilacji względem źródeł (bez uruchamiania `cargo`).
pub fn collect_pending_dll_names(src_dir: &Path, bin_dir: &Path) -> HashSet<String> {
    let mut pending = HashSet::new();
    if should_skip_auto_build() || !src_dir.exists() {
        return pending;
    }

    let abs_bin_dir = resolve_abs_dir(bin_dir);
    let Ok(entries) = fs::read_dir(src_dir) else {
        return pending;
    };

    for entry in entries.flatten() {
        let item_path = entry.path();
        if item_path.is_dir() {
            let cargo_toml = item_path.join("Cargo.toml");
            let src_lib = item_path.join("src").join("lib.rs");
            if cargo_toml.exists() && src_lib.exists() {
                let folder_name = item_path.file_name().unwrap_or_default().to_string_lossy();
                let dll_name = format!("{}.dll", folder_name.replace('-', "_"));
                if needs_recompile(&item_path, &abs_bin_dir.join(&dll_name)) {
                    pending.insert(dll_name.to_ascii_lowercase());
                }
            }
        } else if item_path.is_file()
            && item_path.extension().and_then(|s| s.to_str()) == Some("rs")
        {
            let file_stem = item_path.file_stem().unwrap_or_default().to_string_lossy();
            let dll_name = format!("{}.dll", file_stem.replace('-', "_"));
            if needs_recompile(&item_path, &abs_bin_dir.join(&dll_name)) {
                pending.insert(dll_name.to_ascii_lowercase());
            }
        }
    }

    pending
}

/// Automatycznie kompiluje wtyczki ze źródeł (foldery z Cargo.toml lub pojedyncze pliki .rs)
pub fn auto_compile_plugins(src_dir: &Path, bin_dir: &Path, cache_dir: &Path) {
    let _ = auto_compile_plugins_with_callback(src_dir, bin_dir, cache_dir, &mut |_| {});
}

/// Automatycznie kompiluje wtyczki ze źródeł i powiadamia callbackiem po każdym pomyślnie skopiowanym `.dll`.
pub fn auto_compile_plugins_with_callback(
    src_dir: &Path,
    bin_dir: &Path,
    cache_dir: &Path,
    on_compiled: &mut dyn FnMut(&Path),
) -> usize {
    if should_skip_auto_build() || !src_dir.exists() {
        return 0;
    }

    if !is_cargo_available() {
        log::debug!("Kompilator cargo nie jest dostępny. Pomijanie auto-kompilacji wtyczek.");
        return 0;
    }

    let _ = fs::create_dir_all(bin_dir);
    let _ = fs::create_dir_all(cache_dir);

    let abs_cache_dir = resolve_abs_dir(cache_dir);
    let abs_bin_dir = resolve_abs_dir(bin_dir);
    let sdk_path = resolve_sdk_path();

    let entries = match fs::read_dir(src_dir) {
        Ok(e) => e,
        Err(err) => {
            log::warn!(
                "Nie można odczytać folderu wtyczek {}: {}",
                src_dir.display(),
                err
            );
            return 0;
        }
    };

    let mut compiled_count = 0usize;

    for entry in entries.flatten() {
        let item_path = entry.path();

        // SCENARIUSZ A: Folder z projektem wtyczki (posiada Cargo.toml oraz src/lib.rs)
        if item_path.is_dir() {
            let cargo_toml = item_path.join("Cargo.toml");
            let src_lib = item_path.join("src").join("lib.rs");

            if cargo_toml.exists() && src_lib.exists() {
                let folder_name = item_path
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string();
                let dll_name = format!("{}.dll", folder_name.replace('-', "_"));
                let target_dll = abs_bin_dir.join(&dll_name);

                if needs_recompile(&item_path, &target_dll) {
                    log::info!(
                        "Wykryto zmiany w kodzie wtyczki '{}'. Kompilowanie...",
                        folder_name
                    );

                    match run_cargo_release_build(&item_path, &abs_cache_dir) {
                        Ok(()) => {
                            let compiled_dll = abs_cache_dir.join("release").join(&dll_name);
                            if compiled_dll.exists() {
                                if let Err(e) = fs::copy(&compiled_dll, &target_dll) {
                                    log::warn!(
                                        "Nie można nadpisać {} (prawdopodobnie wtyczka jest już załadowana w pamięci — zrestartuj aplikację): {}",
                                        dll_name,
                                        e
                                    );
                                } else {
                                    touch_file(&target_dll);
                                    log::info!("Wtyczka '{}' skompilowana pomyślnie!", folder_name);
                                    compiled_count += 1;
                                    on_compiled(&target_dll);
                                }
                            }
                        }
                        Err(err) => {
                            log::error!("Błąd kompilacji wtyczki '{}': {}", folder_name, err)
                        }
                    }
                }
            }
        }
        // SCENARIUSZ B: Pojedynczy plik .rs (np. plugins_src/echo_translator.rs)
        else if item_path.is_file()
            && item_path.extension().and_then(|s| s.to_str()) == Some("rs")
        {
            let file_stem = item_path
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .to_string();
            let dll_name = format!("{}.dll", file_stem.replace('-', "_"));
            let target_dll = abs_bin_dir.join(&dll_name);

            if needs_recompile(&item_path, &target_dll) {
                if let Some(sdk) = &sdk_path {
                    log::info!(
                        "Wykryto pojedynczy plik wtyczki '{}.rs'. Kompilowanie...",
                        file_stem
                    );
                    match compile_single_rs_file(
                        &item_path,
                        &file_stem,
                        &target_dll,
                        &abs_cache_dir,
                        sdk,
                    ) {
                        Ok(()) => {
                            compiled_count += 1;
                            on_compiled(&target_dll);
                        }
                        Err(e) => {
                            log::error!("Błąd kompilacji pliku {}: {}", item_path.display(), e)
                        }
                    }
                } else {
                    log::warn!(
                        "Nie znaleziono ocr_translator_sdk, nie można skompilować {}.rs",
                        file_stem
                    );
                }
            }
        }
    }

    compiled_count
}

/// Buduje w locie projekt Cargo dla pojedynczego pliku .rs
fn compile_single_rs_file(
    rs_file: &Path,
    plugin_name: &str,
    target_dll: &Path,
    cache_dir: &Path,
    sdk_path: &Path,
) -> Result<(), String> {
    let gen_dir = cache_dir.join("single_rs").join(plugin_name);
    let gen_src = gen_dir.join("src");
    fs::create_dir_all(&gen_src).map_err(|e| e.to_string())?;

    // Formatowanie ścieżki SDK z ukośnikami dla Cargo.toml (działa na Windows)
    let clean_sdk = strip_windows_verbatim_prefix(sdk_path.to_path_buf());
    let sdk_path_str = clean_sdk.to_string_lossy().replace('\\', "/");

    let cargo_toml_content = format!(
        r#"[package]
name = "{name}"
version = "0.1.0"
edition = "2024"

[lib]
crate-type = ["cdylib"]

[dependencies]
abi_stable = "0.11.3"
ocr_translator_sdk = {{ path = "{sdk}" }}
serde = {{ version = "1.0", features = ["derive"] }}
serde_json = "1.0"
"#,
        name = plugin_name,
        sdk = sdk_path_str
    );

    fs::write(gen_dir.join("Cargo.toml"), cargo_toml_content).map_err(|e| e.to_string())?;
    fs::copy(rs_file, gen_src.join("lib.rs")).map_err(|e| e.to_string())?;

    run_cargo_release_build(&gen_dir, cache_dir)
        .map_err(|err| format!("cargo build zakończył się błędem: {err}"))?;

    let dll_name = format!("{}.dll", plugin_name.replace('-', "_"));
    let compiled_dll = cache_dir.join("release").join(&dll_name);
    let fallback_dll = gen_dir.join("target").join("release").join(&dll_name);
    let source_dll = if compiled_dll.exists() {
        compiled_dll
    } else {
        fallback_dll
    };
    if source_dll.exists() {
        fs::copy(&source_dll, target_dll).map_err(|e| e.to_string())?;
        touch_file(target_dll);
        log::info!(
            "Wtyczka pojedynczego pliku '{}.rs' skompilowana pomyślnie!",
            plugin_name
        );
        Ok(())
    } else {
        Err(format!(
            "Nie znaleziono wyjściowego pliku {}",
            source_dll.display()
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strip_windows_verbatim_prefix_normalizes_drive_paths() {
        let regular = PathBuf::from(r"C:\Projects\Visiglot\plugins_cache");
        assert_eq!(strip_windows_verbatim_prefix(regular.clone()), regular);

        #[cfg(windows)]
        {
            let verbatim = PathBuf::from(r"\\?\C:\Projects\Visiglot\plugins_cache");
            assert_eq!(strip_windows_verbatim_prefix(verbatim), regular);

            let unc = PathBuf::from(r"\\?\UNC\server\share\plugins_cache");
            assert_eq!(
                strip_windows_verbatim_prefix(unc),
                PathBuf::from(r"\\server\share\plugins_cache")
            );
        }
    }

    #[test]
    fn summarize_cargo_stderr_keeps_tail_errors() {
        let stderr = b"  line 1 \n\n  error[E0425]: cannot find value `x`\n  error: could not compile `pocket_tts` \n";
        let summary = summarize_cargo_stderr(stderr);
        assert_eq!(
            summary,
            "line 1 | error[E0425]: cannot find value `x` | error: could not compile `pocket_tts`"
        );
    }
}
