use app_lib::ocr::{NativePluginOcr, OcrProvider};

#[tokio::test]
async fn test_windows_ocr_engine() {
    let img_bytes = include_bytes!("fixtures/test_code.png");
    let provider = NativePluginOcr::new("windows_ocr", "{}");

    if provider.is_available() {
        let result = provider.recognize(img_bytes, "en-US").await;
        println!("Windows OCR result: {:?}", result);
        assert!(result.is_ok(), "Windows OCR recognition should succeed: {:?}", result.err());

        let text = result.unwrap();
        assert!(!text.is_empty(), "Windows OCR result should not be empty");
        assert!(
            text.contains("OCR") || text.contains("Windows") || text.contains("windows"),
            "Windows OCR should recognize code text: {}",
            text
        );
    } else {
        println!("Windows OCR plugin not found in search path, skipping test");
    }
}

#[tokio::test]
async fn test_rapid_ocr_engine() {
    let img_bytes = include_bytes!("fixtures/test_code.png");
    let provider = NativePluginOcr::new("rapid_ocr", "{}");

    if provider.is_available() {
        let result = provider.recognize(img_bytes, "auto").await;
        println!("RapidOCR result: {:?}", result);
        match result {
            Ok(text) => {
                assert!(!text.is_empty(), "RapidOCR result should not be empty");
                assert!(
                    text.contains("OCR") || text.contains("Windows") || text.contains("windows"),
                    "RapidOCR should recognize code text: {}",
                    text
                );
            }
            Err(e) if e.contains("rapidocr_onnxruntime") => {
                println!("rapidocr_onnxruntime module not installed in Python, skipping: {}", e);
            }
            Err(e) => {
                panic!("RapidOCR failed with unexpected error: {}", e);
            }
        }
    } else {
        println!("RapidOCR is not installed or available on PATH, skipping test");
    }
}
