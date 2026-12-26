use app_lib::ocr::{NativePluginOcr, OcrProvider};

#[tokio::test]
async fn test_windows_ocr_engine() {
    let img_bytes = include_bytes!("fixtures/test_code.png");
    let provider = NativePluginOcr::new("windows_ocr", "{}");

    if provider.is_available() {
        let result = provider.recognize(img_bytes, "en-US").await;
        println!("Windows OCR result: {:?}", result);
        assert!(
            result.is_ok(),
            "Windows OCR recognition should succeed: {:?}",
            result.err()
        );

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
            Err(e) => {
                panic!("RapidOCR failed with unexpected error: {}", e);
            }
        }
    } else {
        println!("RapidOCR is not installed or available on PATH, skipping test");
    }
}

#[tokio::test]
async fn test_one_ocr_engine() {
    let img_bytes = include_bytes!("fixtures/test_code.png");
    let provider = NativePluginOcr::new("one_ocr", "{}");

    if provider.is_available() {
        let result = provider.recognize_structured(img_bytes, "auto").await;
        println!("OneOCR structured result: {:?}", result);
        assert!(
            result.is_ok(),
            "OneOCR recognition should succeed: {:?}",
            result.err()
        );

        let structured = result.unwrap();
        assert!(
            !structured.text.is_empty(),
            "OneOCR result should not be empty"
        );
        assert!(
            !structured.lines.is_empty(),
            "OneOCR should return line bounding boxes"
        );
        assert!(
            structured.text.contains("OCR")
                || structured.text.contains("Windows")
                || structured.text.contains("windows"),
            "OneOCR should recognize code text: {}",
            structured.text
        );
    } else {
        println!("Windows OneOCR not found on this machine, skipping test");
    }
}

#[tokio::test]
async fn test_pp_doclayout_engine() {
    let img_bytes = include_bytes!("fixtures/test_code.png");
    let provider = NativePluginOcr::new("pp_doclayout", "{}");

    if provider.is_available() {
        let result = provider.recognize_structured(img_bytes, "auto").await;
        println!("PP-DocLayout structured result: {:?}", result);
        assert!(
            result.is_ok(),
            "PP-DocLayout recognition should succeed: {:?}",
            result.err()
        );

        let structured = result.unwrap();
        assert!(
            !structured.lines.is_empty(),
            "PP-DocLayout should detect layout lines in test_code.png"
        );
        assert!(
            !structured.text.is_empty(),
            "PP-DocLayout should return layout text"
        );
    } else {
        println!("PP-DocLayout is not installed or available, skipping test");
    }
}
