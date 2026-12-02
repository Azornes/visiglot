use rapidocr_core::{
    config::{ExecutionProvider, InferenceOptions, RapidOcrConfig},
    RapidOcr,
};

/// Returns true if the requested execution device asks for GPU / DirectML acceleration.
pub fn is_directml_device(device: &str) -> bool {
    let trimmed = device.trim();
    trimmed.eq_ignore_ascii_case("gpu") || trimmed.eq_ignore_ascii_case("directml")
}

/// Builds `InferenceOptions` configured for DirectML when `use_gpu` is true, or default CPU otherwise.
pub fn build_rapidocr_inference_options(use_gpu: bool) -> InferenceOptions {
    InferenceOptions {
        execution_provider: if use_gpu {
            ExecutionProvider::DirectMl
        } else {
            ExecutionProvider::Cpu
        },
        ..Default::default()
    }
}

/// Initializes a `RapidOcr` session, falling back automatically to CPU if DirectML GPU setup fails.
pub fn init_rapidocr_with_cpu_fallback(
    cfg: RapidOcrConfig,
    use_gpu: bool,
    log_tag: &str,
    error_prefix: &str,
) -> Result<RapidOcr, String> {
    match RapidOcr::from_config(cfg.clone()) {
        Ok(engine) => Ok(engine),
        Err(e) if use_gpu => {
            eprintln!("[{log_tag}] DirectML GPU init failed ({:?}), falling back to CPU", e);
            let cfg_cpu = cfg.with_inference_options(build_rapidocr_inference_options(false));
            RapidOcr::from_config(cfg_cpu)
                .map_err(|e2| format!("{error_prefix} [CPU fallback]: {e2:#}"))
        }
        Err(e) => Err(format!("{error_prefix}: {e:#}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_directml_device_strings() {
        assert!(is_directml_device("gpu"));
        assert!(is_directml_device(" DirectML "));
        assert!(!is_directml_device("cpu"));
        assert!(!is_directml_device(""));
    }
}
