use app_lib::ocr::{OcrProvider, RapidOcr, WindowsOcr};

#[tokio::test]
async fn test_windows_ocr_engine() {
    let img_bytes = include_bytes!("fixtures/test_code.png");
    let provider = WindowsOcr::new();

    assert!(provider.is_available(), "Windows OCR should be available on Windows");

    let result = provider.recognize(img_bytes, "en-US").await;
    println!("Windows OCR result: {:?}", result);
    assert!(result.is_ok(), "Windows OCR recognition should succeed: {:?}", result.err());

    let text = result.unwrap();
    assert!(!text.is_empty(), "Windows OCR result should not be empty");
    assert!(text.contains("OCR") || text.contains("Windows") || text.contains("windows"),
        "Windows OCR should recognize code text: {}", text);
}

#[tokio::test]
async fn test_rapid_ocr_engine() {
    let img_bytes = include_bytes!("fixtures/test_code.png");
    let provider = RapidOcr::new();

    if provider.is_available() {
        let result = provider.recognize(img_bytes, "auto").await;
        println!("RapidOCR result: {:?}", result);
        assert!(result.is_ok(), "RapidOCR should succeed: {:?}", result.err());

        let text = result.unwrap();
        assert!(!text.is_empty(), "RapidOCR result should not be empty");
        assert!(text.contains("OCR") || text.contains("Windows") || text.contains("windows"),
            "RapidOCR should recognize code text: {}", text);
    } else {
        println!("RapidOCR is not installed or available on PATH, skipping test");
    }
}
