use crate::{build_ocr_structured_json_from_quads, rgba_to_rgb_white_bg_bytes};
use rapidocr_core::{
    config::{ExecutionProvider, InferenceOptions, RapidOcrConfig},
    RapidOcr,
};

pub use crate::ocr_detection::is_directml_device;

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

/// Converts a raw RGBA buffer into an `image::RgbImage` composited over a white background.
pub fn rgba_to_rgb_image(rgba: &[u8], width: u32, height: u32) -> Result<image::RgbImage, String> {
    let rgb_vec = rgba_to_rgb_white_bg_bytes(rgba, width, height)?;
    image::RgbImage::from_raw(width, height, rgb_vec)
        .ok_or_else(|| "Niepoprawny bufor obrazu RGB".to_string())
}

/// Runs `RapidOcr` inference on a pre-converted `RgbImage` and serializes lines/words to `OcrStructuredResult` JSON.
pub fn run_rapidocr_image_structured(
    engine: &mut RapidOcr,
    rgb_img: &image::RgbImage,
    err_prefix: &str,
) -> Result<String, String> {
    let output = engine
        .run_image(rgb_img)
        .map_err(|err| format!("{err_prefix}: {err:#}"))?;
    Ok(build_ocr_structured_json_from_quads(
        output
            .lines
            .iter()
            .map(|l| (l.text.as_str(), l.bbox.points.as_slice())),
    ))
}

/// Converts RGBA bytes to RGB on a white background, runs `RapidOcr`, and serializes the structured JSON output.
pub fn run_rapidocr_structured(
    engine: &mut RapidOcr,
    rgba: &[u8],
    width: u32,
    height: u32,
    err_prefix: &str,
) -> Result<String, String> {
    let rgb_img = rgba_to_rgb_image(rgba, width, height)?;
    run_rapidocr_image_structured(engine, &rgb_img, err_prefix)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rgba_to_rgb_white_bg_compositing_and_validation() {
        let rgba = [255u8, 0, 0, 255, 0, 0, 0, 0];
        let rgb = rgba_to_rgb_image(&rgba, 2, 1).unwrap();
        assert_eq!(rgb.get_pixel(0, 0).0, [255, 0, 0]);
        assert_eq!(rgb.get_pixel(1, 0).0, [255, 255, 255]);
        assert!(rgba_to_rgb_image(&rgba[..4], 2, 1).is_err());
    }
}
