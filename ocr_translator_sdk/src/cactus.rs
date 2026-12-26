use std::path::{Path, PathBuf};

/// Wyszukuje plik kolejno w podanej ścieżce jawnej, obok pliku wykonywalnego,
/// w bieżącym katalogu roboczym, w `%LOCALAPPDATA%/visiglot` oraz w cache `~/.cache/cactus`.
pub fn find_file_in_candidates(
    explicit_path: &str,
    file_name: &str,
    subdirs: &[&str],
) -> Option<PathBuf> {
    if !explicit_path.trim().is_empty() {
        let p = PathBuf::from(explicit_path.trim());
        if p.is_file() {
            return Some(p);
        }
    }

    // 1. Sprawdź obok bieżącego pliku wykonywalnego
    if let Some(parent) = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(|p| p.to_path_buf()))
    {
        for sub in subdirs {
            let p = parent.join(sub).join(file_name);
            if p.is_file() {
                return Some(p);
            }
        }
        let p = parent.join(file_name);
        if p.is_file() {
            return Some(p);
        }
    }

    // 2. Sprawdź w bieżącym katalogu roboczym i podfolderach
    for sub in subdirs {
        let p = Path::new(sub).join(file_name);
        if p.is_file() {
            return Some(p);
        }
        let p_parent = Path::new("..").join(sub).join(file_name);
        if p_parent.is_file() {
            return Some(p_parent);
        }
    }

    let p_cwd = PathBuf::from(file_name);
    if p_cwd.is_file() {
        return Some(p_cwd);
    }

    // 3. Sprawdź AppData użytkownika (%LOCALAPPDATA%/visiglot/...)
    if let Some(local_data) = dirs::data_local_dir() {
        for sub in subdirs {
            let p = local_data.join("visiglot").join(sub).join(file_name);
            if p.is_file() {
                return Some(p);
            }
        }
    }

    // 4. Sprawdź cache użytkownika ~/.cache/cactus/
    if let Some(home) = dirs::home_dir() {
        let cache_root = home.join(".cache").join("cactus");
        if let Ok(entries) = std::fs::read_dir(&cache_root) {
            for entry in entries.flatten() {
                if let Ok(Some(p)) = recursive_find_file(&entry.path(), file_name, 4) {
                    return Some(p);
                }
            }
        }
    }

    None
}

/// Rekurencyjnie wyszukuje plik (case-insensitive) do zadanej głębokości katalogów.
pub fn recursive_find_file(
    dir: &Path,
    target_name: &str,
    max_depth: usize,
) -> Result<Option<PathBuf>, std::io::Error> {
    if max_depth == 0 || !dir.is_dir() {
        return Ok(None);
    }
    let entries = std::fs::read_dir(dir)?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_file()
            && path
                .file_name()
                .map(|name| name.to_string_lossy().eq_ignore_ascii_case(target_name))
                .unwrap_or(false)
        {
            return Ok(Some(path));
        } else if path.is_dir()
            && let Ok(Some(found)) = recursive_find_file(&path, target_name, max_depth - 1)
        {
            return Ok(Some(found));
        }
    }
    Ok(None)
}

/// Wyszukuje `libcactus.dll` uwzględniając zmienną `CACTUS_LIB_PATH` i podkatalogi kandydujące.
pub fn find_cactus_dll(explicit_path: &str, subdirs: &[&str]) -> Option<PathBuf> {
    if let Ok(env_path) = std::env::var("CACTUS_LIB_PATH") {
        let p = PathBuf::from(env_path.trim());
        if p.is_file() {
            return Some(p);
        }
    }

    find_file_in_candidates(explicit_path, "libcactus.dll", subdirs)
}

/// Wyszukuje plik wag Cactus kolejno przez zmienną środowiskową oraz listę nazw plików w kandydatach.
pub fn find_cactus_weights(
    env_var: &str,
    explicit_path: &str,
    filenames: &[&str],
    subdirs: &[&str],
) -> Option<PathBuf> {
    if let Ok(env_path) = std::env::var(env_var) {
        let p = PathBuf::from(env_path.trim());
        if p.is_file() {
            return Some(p);
        }
    }

    for name in filenames {
        if let Some(p) = find_file_in_candidates(explicit_path, name, subdirs) {
            return Some(p);
        }
    }

    None
}

#[cfg(feature = "cactus_ffi")]
pub type CactusLoadFn =
    unsafe extern "C" fn(data: *const std::ffi::c_char, size: u64) -> std::ffi::c_int;
#[cfg(feature = "cactus_ffi")]
pub type CactusModelsFn = unsafe extern "C" fn() -> std::ffi::c_int;
#[cfg(feature = "cactus_ffi")]
pub type CactusLastErrorFn = unsafe extern "C" fn() -> *const std::ffi::c_char;
#[cfg(feature = "cactus_ffi")]
pub type CactusSetThreadsFn = unsafe extern "C" fn(threads: std::ffi::c_int);

/// Załadowana biblioteka `libcactus.dll` wraz z podstawowymi symbolami, maską obsługiwanych modeli i załadowanymi wagami.
#[cfg(feature = "cactus_ffi")]
pub struct CactusLoadedLibrary {
    pub lib: libloading::Library,
    pub fn_last_error: CactusLastErrorFn,
    pub models_mask: std::ffi::c_int,
    pub loaded_weights_path: PathBuf,
    /// Keeps the weight buffer alive for the lifetime of `lib` in case `cactus_load`
    /// retains a pointer to the caller's memory instead of copying the weights internally.
    _weights_bytes: Vec<u8>,
}

#[cfg(feature = "cactus_ffi")]
unsafe impl Send for CactusLoadedLibrary {}
#[cfg(feature = "cactus_ffi")]
unsafe impl Sync for CactusLoadedLibrary {}

#[cfg(feature = "cactus_ffi")]
impl CactusLoadedLibrary {
    /// Ładuje `libcactus.dll`, rozwiązuje bazowe symbole (`cactus_load`, `cactus_models`, `cactus_last_error`,
    /// opcjonalnie `cactus_set_threads(0)`), wczytuje wagi modelu z dysku i weryfikuje maskę bitową modeli.
    pub fn load_with_weights(
        dll_path: &Path,
        weights_path: &Path,
        weights_label: &str,
        required_mask_bits: std::ffi::c_int,
        invalid_mask_msg: &str,
    ) -> Result<Self, String> {
        unsafe {
            let lib = libloading::Library::new(dll_path)
                .map_err(|e| format!("Błąd ładowania {}: {}", dll_path.display(), e))?;
            let fn_load: CactusLoadFn = *lib
                .get(b"cactus_load\0")
                .map_err(|e| format!("Brak symbolu cactus_load w {}: {}", dll_path.display(), e))?;
            let fn_models: CactusModelsFn = *lib.get(b"cactus_models\0").map_err(|e| {
                format!("Brak symbolu cactus_models w {}: {}", dll_path.display(), e)
            })?;
            let fn_last_error: CactusLastErrorFn =
                *lib.get(b"cactus_last_error\0").map_err(|e| {
                    format!(
                        "Brak symbolu cactus_last_error w {}: {}",
                        dll_path.display(),
                        e
                    )
                })?;
            let fn_set_threads: Option<CactusSetThreadsFn> =
                lib.get(b"cactus_set_threads\0").ok().map(|s| *s);

            if let Some(set_threads) = fn_set_threads {
                set_threads(0);
            }

            let weights_bytes = std::fs::read(weights_path)
                .map_err(|e| format!("Błąd odczytu wag {}: {}", weights_path.display(), e))?;

            let load_res = fn_load(
                weights_bytes.as_ptr() as *const std::ffi::c_char,
                weights_bytes.len() as u64,
            );
            if load_res < 0 {
                let err_ptr = fn_last_error();
                let err_msg = if !err_ptr.is_null() {
                    std::ffi::CStr::from_ptr(err_ptr)
                        .to_string_lossy()
                        .to_string()
                } else {
                    format!("Kod błędu {}", load_res)
                };
                return Err(format!(
                    "Nie udało się załadować wag {}: {}",
                    weights_label, err_msg
                ));
            }

            let models_mask = fn_models();
            if required_mask_bits != 0 && (models_mask & required_mask_bits) == 0 {
                return Err(invalid_mask_msg.to_string());
            }

            Ok(Self {
                lib,
                fn_last_error,
                models_mask,
                loaded_weights_path: weights_path.to_path_buf(),
                _weights_bytes: weights_bytes,
            })
        }
    }

    /// Zwraca ostatni komunikat błędu z `cactus_last_error` lub kod zastępczy.
    pub fn last_error_message(&self, fallback_code: std::ffi::c_int) -> String {
        unsafe {
            let err_ptr = (self.fn_last_error)();
            if !err_ptr.is_null() {
                std::ffi::CStr::from_ptr(err_ptr)
                    .to_string_lossy()
                    .to_string()
            } else {
                format!("Kod błędu {}", fallback_code)
            }
        }
    }
}

#[cfg(feature = "cactus_ffi")]
pub struct CactusLoadSpec<'a> {
    pub dll_path: Option<PathBuf>,
    pub missing_dll_msg: &'a str,
    pub weights_path: Option<PathBuf>,
    pub missing_weights_msg: &'a str,
    pub weights_label: &'a str,
    pub required_mask_bits: std::ffi::c_int,
    pub require_nonzero_mask: bool,
    pub invalid_mask_msg: &'a str,
    pub symbol_name: &'a [u8],
    pub symbol_label: &'a str,
}

#[cfg(feature = "cactus_ffi")]
pub struct CachedCactusEngine<F: Copy> {
    pub cactus: CactusLoadedLibrary,
    pub func: F,
}

#[cfg(feature = "cactus_ffi")]
unsafe impl<F: Copy + Send> Send for CachedCactusEngine<F> {}
#[cfg(feature = "cactus_ffi")]
unsafe impl<F: Copy + Sync> Sync for CachedCactusEngine<F> {}

#[cfg(feature = "cactus_ffi")]
pub struct CactusEngineSlot<F: Copy> {
    inner: std::sync::OnceLock<std::sync::Mutex<Option<CachedCactusEngine<F>>>>,
}

#[cfg(feature = "cactus_ffi")]
impl<F: Copy> CactusEngineSlot<F> {
    pub const fn new() -> Self {
        Self {
            inner: std::sync::OnceLock::new(),
        }
    }

    pub fn with_loaded<R>(
        &self,
        spec: &CactusLoadSpec<'_>,
        run: impl FnOnce(&CachedCactusEngine<F>) -> Result<R, (std::io::ErrorKind, String)>,
    ) -> Result<R, (std::io::ErrorKind, String)> {
        let mutex = self.inner.get_or_init(|| std::sync::Mutex::new(None));
        let mut lock = match mutex.lock() {
            Ok(guard) => guard,
            Err(poisoned) => poisoned.into_inner(),
        };

        let dll_path = spec.dll_path.as_ref().ok_or_else(|| {
            (
                std::io::ErrorKind::NotFound,
                spec.missing_dll_msg.to_string(),
            )
        })?;
        let weights_path = spec.weights_path.as_ref().ok_or_else(|| {
            (
                std::io::ErrorKind::NotFound,
                spec.missing_weights_msg.to_string(),
            )
        })?;

        let needs_load = lock
            .as_ref()
            .map(|e| &e.cactus.loaded_weights_path != weights_path)
            .unwrap_or(true);

        if needs_load {
            let cactus = CactusLoadedLibrary::load_with_weights(
                dll_path,
                weights_path,
                spec.weights_label,
                spec.required_mask_bits,
                spec.invalid_mask_msg,
            )
            .map_err(|msg| (std::io::ErrorKind::NotFound, msg))?;

            if spec.require_nonzero_mask && cactus.models_mask == 0 {
                return Err((
                    std::io::ErrorKind::NotFound,
                    spec.invalid_mask_msg.to_string(),
                ));
            }

            let func: F = unsafe {
                *cactus.lib.get::<F>(spec.symbol_name).map_err(|e| {
                    (
                        std::io::ErrorKind::NotFound,
                        format!(
                            "Brak symbolu {} w {}: {}",
                            spec.symbol_label,
                            dll_path.display(),
                            e
                        ),
                    )
                })?
            };

            *lock = Some(CachedCactusEngine { cactus, func });
        }

        let engine = lock.as_ref().ok_or_else(|| {
            (
                std::io::ErrorKind::Other,
                "Silnik Cactus nie jest zainicjalizowany".to_string(),
            )
        })?;
        run(engine)
    }
}

#[cfg(feature = "cactus_ffi")]
impl<F: Copy> Default for CactusEngineSlot<F> {
    fn default() -> Self {
        Self::new()
    }
}

/// Wywołuje funkcję C Cactus zapisującą wynik do bufora CStr, konwertując błędy `code < 0`
/// przez `cactus_last_error`.
#[cfg(feature = "cactus_ffi")]
pub fn call_cactus_cstring(
    out_buffer_len: usize,
    cactus: &CactusLoadedLibrary,
    invoke: impl FnOnce(*mut std::ffi::c_char, std::ffi::c_int) -> std::ffi::c_int,
) -> Result<String, String> {
    let mut out_buffer = vec![0u8; out_buffer_len];
    let code = invoke(
        out_buffer.as_mut_ptr() as *mut std::ffi::c_char,
        out_buffer.len() as std::ffi::c_int,
    );
    if code < 0 {
        return Err(cactus.last_error_message(code));
    }
    let c_str = unsafe { std::ffi::CStr::from_ptr(out_buffer.as_ptr() as *const std::ffi::c_char) };
    Ok(c_str.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_cactus_find_explicit_and_recursive() {
        let base = std::env::temp_dir().join(format!("sdk_cactus_test_{}", std::process::id()));
        let nested = base.join("a").join("b");
        std::fs::create_dir_all(&nested).unwrap();
        let target = nested.join("LibCactus.dll");
        std::fs::write(&target, b"dll").unwrap();

        assert_eq!(
            find_file_in_candidates(&target.to_string_lossy(), "LibCactus.dll", &[]),
            Some(target.clone())
        );
        assert_eq!(
            find_cactus_weights(
                "VISIGLOT_TEST_NONEXISTENT_CACTUS_ENV",
                &target.to_string_lossy(),
                &["missing.cact", "LibCactus.dll"],
                &[],
            ),
            Some(target.clone())
        );
        assert_eq!(
            recursive_find_file(&base, "libcactus.dll", 4).unwrap(),
            Some(target)
        );
        let _ = std::fs::remove_dir_all(&base);
    }
}
