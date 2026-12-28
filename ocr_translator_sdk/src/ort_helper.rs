use ort::environment::Environment;
use ort::session::{Session, builder::GraphOptimizationLevel};
use std::path::Path;
use std::sync::OnceLock;

fn shared_ort_environment() -> Result<&'static Environment, String> {
    static ENV: OnceLock<Result<Environment, String>> = OnceLock::new();
    ENV.get_or_init(|| ort::init().build().map_err(|e| e.to_string()))
        .as_ref()
        .map_err(Clone::clone)
}

/// Builds and commits an ONNX Runtime [`Session`] with the requested optimization level and
/// optional intra-op thread count, automatically falling back to CPU when `use_gpu` (DirectML)
/// initialization or model commit fails.
pub fn commit_ort_session_with_dml_fallback(
    model_path: &Path,
    opt_level: GraphOptimizationLevel,
    intra_threads: Option<usize>,
    use_gpu: bool,
    log_tag: &str,
) -> Result<Session, String> {
    let env = shared_ort_environment()?;
    let make_builder = |level: GraphOptimizationLevel| {
        let mut builder = Session::builder(env).map_err(|e| e.to_string())?;
        builder = builder
            .with_optimization_level(level)
            .map_err(|e| e.to_string())?;
        if let Some(threads) = intra_threads {
            builder = builder
                .with_intra_threads(threads)
                .map_err(|e| e.to_string())?;
        }
        Ok::<_, String>(builder)
    };

    #[cfg_attr(not(windows), allow(unused_mut))]
    let mut builder = make_builder(opt_level)?;
    #[cfg(windows)]
    if use_gpu {
        match builder.with_execution_providers([ort::ep::DirectML::default().build()]) {
            Ok(mut gpu_builder) => match gpu_builder.commit_from_file(model_path) {
                Ok(session) => return Ok(session),
                Err(err) => {
                    eprintln!(
                        "[{log_tag}] DirectML GPU load failed ({err:?}), falling back to CPU"
                    );
                }
            },
            Err(err) => {
                eprintln!("[{log_tag}] DirectML GPU EP init failed ({err:?}), falling back to CPU");
            }
        }
        return make_builder(opt_level)?
            .commit_from_file(model_path)
            .map_err(|e| e.to_string());
    }
    #[cfg(not(windows))]
    if use_gpu {
        eprintln!(
            "[{log_tag}] DirectML GPU acceleration is Windows-only; using CPU execution provider"
        );
    }

    builder
        .commit_from_file(model_path)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_model_file_returns_error_on_cpu_and_gpu_fallback() {
        let missing = Path::new("definitely_missing_visiglot_test_model.onnx");

        let cpu_res = commit_ort_session_with_dml_fallback(
            missing,
            GraphOptimizationLevel::Level1,
            None,
            false,
            "TestORT",
        );
        assert!(cpu_res.is_err());

        let gpu_res = commit_ort_session_with_dml_fallback(
            missing,
            GraphOptimizationLevel::Level3,
            Some(4),
            true,
            "TestORT",
        );
        assert!(gpu_res.is_err());
    }
}
