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

#[cfg(feature = "cactus_ffi")]
pub type CactusLoadFn = unsafe extern "C" fn(data: *const std::ffi::c_char, size: u64) -> std::ffi::c_int;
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
            let fn_models: CactusModelsFn = *lib
                .get(b"cactus_models\0")
                .map_err(|e| format!("Brak symbolu cactus_models w {}: {}", dll_path.display(), e))?;
            let fn_last_error: CactusLastErrorFn = *lib
                .get(b"cactus_last_error\0")
                .map_err(|e| format!("Brak symbolu cactus_last_error w {}: {}", dll_path.display(), e))?;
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
                return Err(format!("Nie udało się załadować wag {}: {}", weights_label, err_msg));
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
            recursive_find_file(&base, "libcactus.dll", 4).unwrap(),
            Some(target)
        );
        let _ = std::fs::remove_dir_all(&base);
    }
}
