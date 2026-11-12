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
