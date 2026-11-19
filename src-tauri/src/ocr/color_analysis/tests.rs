use super::sampling::{parse_hex_color, sample_box_background_color};
use super::*;
use crate::ocr::trait_def::{DetectedLine, DetectedWord, OcrProvider};
use crate::ocr::NativePluginOcr;
use std::path::PathBuf;

fn get_debug_image_path(filename: &str) -> Option<PathBuf> {
    if let Ok(dir) = std::env::var("VISIGLOT_TEST_IMAGE_DIR") {
        let p = std::path::Path::new(&dir).join(filename);
        if p.exists() {
            return Some(p);
        }
    }
    let fallback = std::path::Path::new("tests/fixtures").join(filename);
    if fallback.exists() {
        Some(fallback)
    } else {
        None
    }
}

#[tokio::test]
async fn test_full_pipeline_on_reddit_feed_image() {
    let Some(path) = get_debug_image_path("reddit_feed.png") else {
        return;
    };
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) => {
            println!("Cannot read file: {}", e);
            return;
        }
    };

    let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
    let result = win_ocr.recognize_structured(&bytes, "en").await;
    let structured = match result {
        Ok(s) => s,
        Err(e) => {
            println!("OCR failed: {}", e);
            return;
        }
    };

    println!("\n=== REDDIT FEED RESULT (TOTAL BLOCKS: {}) ===", structured.lines.len());
    for (i, l) in structured.lines.iter().enumerate() {
        println!(
            "[FEED BLOCK {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
            i,
            l.x, l.y, l.width, l.height,
            l.font_size, l.is_bold, l.bg_color, l.text_color,
            if l.text.chars().count() > 60 { format!("{}...", l.text.chars().take(57).collect::<String>()) } else { l.text.clone() }
        );
    }

    // Verify Help/question badge has cyan background
    let badge = structured.lines.iter().find(|l| l.text.contains("Help") || l.text.contains("question"));
    if let Some(b) = badge {
        println!("Found badge: text='{}', bg={:?}, text_col={:?}", b.text, b.bg_color, b.text_color);
        assert!(b.bg_color.is_some(), "Badge must have background color");
        let (r, g, b_col) = parse_hex_color(b.bg_color.as_ref().unwrap()).unwrap();
        // Cyan/teal has high green & blue (> 80), much higher than dark page (< 30)
        assert!(g > 70 && b_col > 70, "Badge background must be cyan/teal, got ({}, {}, {})", r, g, b_col);
    }
}

#[tokio::test]
async fn test_full_pipeline_on_reddit_comments_image() {
    let Some(path) = get_debug_image_path("reddit_comments.png") else {
        return;
    };
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) => {
            println!("Cannot read file: {}", e);
            return;
        }
    };

    let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
    let result = win_ocr.recognize_structured(&bytes, "en").await;
    let structured = match result {
        Ok(s) => s,
        Err(e) => {
            println!("OCR failed: {}", e);
            return;
        }
    };

    println!("\n=== FULL PIPELINE RESULT (TOTAL BLOCKS: {}) ===", structured.lines.len());
    for (i, l) in structured.lines.iter().enumerate() {
        println!(
            "[BLOCK {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
            i,
            l.x, l.y, l.width, l.height,
            l.font_size, l.is_bold, l.bg_color, l.text_color,
            if l.text.chars().count() > 60 { format!("{}...", l.text.chars().take(57).collect::<String>()) } else { l.text.clone() }
        );
    }
}

#[test]
fn test_diagnose_reddit_comments_image() {
    let Some(path) = get_debug_image_path("reddit_comments.png") else {
        return;
    };
    let bytes = match std::fs::read(path) {
        Ok(b) => b,
        Err(e) => {
            println!("Cannot read file: {}", e);
            return;
        }
    };

    // Let's use lines extracted by Windows OCR
    let mut lines = vec![
        DetectedLine {
            text: "• 25 min temu".to_string(),
            x: 86, y: 35, width: 66, height: 9,
            ..Default::default()
        },
        DetectedLine {
            text: "I'm a fan of UBI if it is truly unconditional, however I can easily imagine a scenario where it becomes conditional on".to_string(),
            x: 42, y: 63, width: 623, height: 13,
            ..Default::default()
        },
        DetectedLine {
            text: "'being a good citizen' and for one don't trust the government being the ones who get to decide what a good".to_string(),
            x: 42, y: 81, width: 599, height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "citizen looks like".to_string(),
            x: 42, y: 98, width: 88, height: 10,
            ..Default::default()
        },
        DetectedLine {
            text: "Głosuj Odpowiedz Nagródź Udostępnij".to_string(),
            x: 63, y: 126, width: 314, height: 11,
            ..Default::default()
        },
        DetectedLine {
            text: "Thats exactly what i think its going to happen lol. UBI would be the ultimate control tool.".to_string(),
            x: 63, y: 178, width: 440, height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "Głosuj Odpowiedz Nagródź Udostępnij".to_string(),
            x: 84, y: 206, width: 314, height: 11,
            ..Default::default()
        },
        DetectedLine {
            text: "Even if UBI and asset redistribution did happen, what would you do if you didn't like your life circumstance? What".to_string(),
            x: 42, y: 284, width: 602, height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "if you don't like where you live? What if you don't like the people you're surrounded by? What if you are ambitious".to_string(),
            x: 42, y: 302, width: 610, height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "or striving?".to_string(),
            x: 42, y: 320, width: 60, height: 10,
            ..Default::default()
        },
        DetectedLine {
            text: "The working population will completely lose its leverage and agency in society without work. Not having to work is".to_string(),
            x: 42, y: 348, width: 611, height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "excellent. Not being able to work because robots do everything better is horrible.".to_string(),
            x: 42, y: 366, width: 450, height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "I think the reality may in fact be that this future we are thinking about where robots and AI do all labour and take".to_string(),
            x: 42, y: 394, width: 625, height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "care of absolutely everything that requires any sort of work is fundamentally incompatible with humanity.".to_string(),
            x: 42, y: 412, width: 571, height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "4 Odpowiedz B 1 Udostępnij".to_string(),
            x: 62, y: 443, width: 254, height: 14,
            ..Default::default()
        },
        DetectedLine {
            text: "o".to_string(),
            x: 752, y: 391, width: 28, height: 29,
            ..Default::default()
        },
        DetectedLine {
            text: "u/DnDNecromantic".to_string(),
            x: 787, y: 250, width: 105, height: 10,
            ..Default::default()
        },
    ];

    enrich_lines_with_style(&bytes, &mut lines);

    for (i, l) in lines.iter().enumerate() {
        println!(
            "[LINE {}] text='{}' | x={}, y={}, w={}, h={} | fs={:?}, bold={:?}, bg={:?}, col={:?}",
            i,
            if l.text.chars().count() > 40 { format!("{}...", l.text.chars().take(37).collect::<String>()) } else { l.text.clone() },
            l.x, l.y, l.width, l.height,
            l.font_size, l.is_bold, l.bg_color, l.text_color
        );
    }
}

#[test]
fn test_badge_background_sampling() {
    let mut img = image::RgbaImage::new(100, 50);
    // Fill whole image with dark page color (14, 17, 19)
    for p in img.pixels_mut() {
        *p = image::Rgba([14, 17, 19, 255]);
    }
    // Draw a cyan pill badge from x=20..80, y=15..35 with cyan (45, 130, 137)
    for y in 15..35 {
        for x in 20..80 {
            img.put_pixel(x, y, image::Rgba([45, 130, 137, 255]));
        }
    }
    // Draw white text strokes inside the pill from x=30..70, y=20..30
    for y in 20..30 {
        for x in 30..70 {
            if (x + y) % 3 == 0 {
                img.put_pixel(x, y, image::Rgba([255, 255, 255, 255]));
            }
        }
    }

    let dyn_img = image::DynamicImage::ImageRgba8(img);
    let outer_bg = (14, 17, 19);
    // The text box is [28, 18, 44, 14]
    let bg = sample_box_background_color(&dyn_img, 100, 50, 28, 18, 44, 14, outer_bg);
    assert_eq!(bg, (45, 130, 137), "Must detect cyan pill container background, NOT black page background!");
}

#[test]
fn test_gemini_sidebar_lines() {
    let mut lines = vec![
        DetectedLine {
            text: "GeminiAI".to_string(),
            x: 739,
            y: 24,
            width: 59,
            height: 13,
            ..Default::default()
        },
        DetectedLine {
            text: "Gemini AI is a neural network that has been".to_string(),
            x: 739,
            y: 44,
            width: 243,
            height: 13,
            ..Default::default()
        },
        DetectedLine {
            text: "trained on a massive dataset of text and".to_string(),
            x: 739,
            y: 63,
            width: 238,
            height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "code. This dataset includes books, articles,".to_string(),
            x: 739,
            y: 81,
            width: 241,
            height: 11,
            ..Default::default()
        },
        DetectedLine {
            text: "code repositories, and other forms of text.".to_string(),
            x: 739,
            y: 100,
            width: 240,
            height: 13,
            ..Default::default()
        },
    ];

    group_lines_into_blocks(&mut lines);
    for (idx, l) in lines.iter().enumerate() {
        println!("Block {}: x={}, y={}, w={}, h={}, text={}", idx, l.x, l.y, l.width, l.height, l.text);
    }
    assert_eq!(lines.len(), 2, "GeminiAI title + 1 merged paragraph");
}

#[test]
fn test_group_multiline_paragraph() {
    let mut lines = vec![
        DetectedLine {
            text: "• Translates on-screen text in place: the translation replaces the original, with a matching background and font,".to_string(),
            x: 104,
            y: 121,
            width: 817,
            height: 17,
            words: vec![
                DetectedWord { text: "•".to_string(), x: 104, y: 125, width: 6, height: 7, color: None },
                DetectedWord { text: "Translates".to_string(), x: 121, y: 121, width: 72, height: 13, color: None },
            ],
            ..Default::default()
        },
        DetectedLine {
            text: "instead of appearing in a separate box.".to_string(),
            x: 122,
            y: 146,
            width: 285,
            height: 17,
            words: vec![
                DetectedWord { text: "instead".to_string(), x: 122, y: 146, width: 52, height: 13, color: None },
                DetectedWord { text: "box.".to_string(), x: 377, y: 146, width: 30, height: 13, color: None },
            ],
            ..Default::default()
        },
    ];

    group_lines_into_blocks(&mut lines);
    assert_eq!(lines.len(), 1, "Wrapped bullet lines should merge into a single block");
    assert_eq!(lines[0].x, 104);
    assert_eq!(lines[0].y, 121);
    assert_eq!(lines[0].width, 817);
    assert_eq!(lines[0].height, 42);
    assert!(lines[0].text.contains("instead of appearing"));
}

#[test]
fn test_keep_headers_isolated() {
    let mut lines = vec![
        DetectedLine {
            text: "Features".to_string(),
            x: 90,
            y: 65,
            width: 94,
            height: 28,
            words: vec![
                DetectedWord { text: "Features".to_string(), x: 90, y: 65, width: 94, height: 28, color: None },
            ],
            ..Default::default()
        },
        DetectedLine {
            text: "• Translates on-screen text in place:".to_string(),
            x: 104,
            y: 121,
            width: 300,
            height: 17,
            words: vec![
                DetectedWord { text: "•".to_string(), x: 104, y: 121, width: 6, height: 7, color: None },
            ],
            ..Default::default()
        },
    ];

    group_lines_into_blocks(&mut lines);
    assert_eq!(lines.len(), 2, "Header must never merge with following bullet item");
    assert_eq!(lines[0].text, "Features");
}

#[test]
fn test_keep_separate_bullets_isolated() {
    let mut lines = vec![
        DetectedLine {
            text: "• Item 1 description.".to_string(),
            x: 100,
            y: 100,
            width: 200,
            height: 16,
            ..Default::default()
        },
        DetectedLine {
            text: "• Item 2 description.".to_string(),
            x: 100,
            y: 122,
            width: 200,
            height: 16,
            ..Default::default()
        },
    ];

    group_lines_into_blocks(&mut lines);
    assert_eq!(lines.len(), 2, "Separate bullet points must remain independent blocks");
}

#[test]
fn test_reddit_loose_multiline_merging() {
    let mut lines = vec![
        DetectedLine {
            text: "Ill intended fabricated Gemini".to_string(),
            x: 120,
            y: 100,
            width: 250,
            height: 12,
            words: vec![
                DetectedWord { text: "Ill".to_string(), x: 120, y: 100, width: 20, height: 12, color: None },
                DetectedWord { text: "intended".to_string(), x: 145, y: 100, width: 60, height: 12, color: None },
                DetectedWord { text: "Gemini".to_string(), x: 280, y: 100, width: 50, height: 13, color: None },
            ],
            ..Default::default()
        },
        DetectedLine {
            text: "prompts violate rule 2".to_string(),
            x: 120,
            y: 128, // v_gap = 128 - (100 + 12) = 16px (loose Reddit/web line spacing)
            width: 170,
            height: 12,
            words: vec![
                DetectedWord { text: "prompts".to_string(), x: 120, y: 128, width: 55, height: 12, color: None },
                DetectedWord { text: "violate".to_string(), x: 180, y: 128, width: 45, height: 12, color: None },
                DetectedWord { text: "rule 2".to_string(), x: 230, y: 128, width: 40, height: 12, color: None },
            ],
            ..Default::default()
        },
    ];

    group_lines_into_blocks(&mut lines);
    assert_eq!(lines.len(), 1, "Wrapped Reddit rule lines with 16px v_gap must merge into 1 block");
    assert_eq!(lines[0].text, "Ill intended fabricated Gemini prompts violate rule 2");
    assert_eq!(lines[0].height, 40); // 128 + 12 - 100 = 40px
}

#[test]
fn test_interleaved_side_column_does_not_break_paragraph() {
    let mut lines = vec![
        DetectedLine {
            text: "Context and source when".to_string(),
            x: 80,
            y: 95,
            width: 200,
            height: 12,
            ..Default::default()
        },
        DetectedLine {
            text: "v".to_string(), // Dropdown arrow in separate right column at x=400
            x: 400,
            y: 108,
            width: 14,
            height: 14,
            ..Default::default()
        },
        DetectedLine {
            text: "posting some screenshot portraying information.".to_string(),
            x: 80,
            y: 118,
            width: 250,
            height: 12,
            ..Default::default()
        },
    ];

    group_lines_into_blocks(&mut lines);
    assert_eq!(lines.len(), 2, "Paragraph lines in x=80 must merge despite interleaved x=400 arrow");
    let merged_p = lines.iter().find(|l| l.x == 80).expect("Paragraph should exist at x=80");
    assert!(merged_p.text.contains("Context and source when posting some screenshot"));
}

#[test]
fn test_full_pipeline_on_torrent_site_image() {
    let mut lines = vec![
        DetectedLine { text: "PARACISE".to_string(), x: 108, y: 142, width: 69, height: 20, ..Default::default() },
        DetectedLine { text: "Doda': AlicjaG".to_string(), x: 75, y: 275, width: 86, height: 11, ..Default::default() },
        DetectedLine { text: "Data".to_string(), x: 75, y: 289, width: 27, height: 8, ..Default::default() },
        DetectedLine { text: "TV/SeriaIe • Kryminalny".to_string(), x: 290, y: 55, width: 140, height: 11, ..Default::default() },
        DetectedLine { text: "Smierć pod palmami - Death in Paradise *2011-2019* [SOI-S07]".to_string(), x: 224, y: 59, width: 482, height: 12, ..Default::default() },
        DetectedLine { text: "W załączonym linku poprawiony sezon 6".to_string(), x: 224, y: 112, width: 223, height: 11, ..Default::default() },
        DetectedLine { text: "...( Info".to_string(), x: 224, y: 139, width: 58, height: 11, ..Default::default() },
        DetectedLine { text: "Produkda: Wielka Brytania".to_string(), x: 224, y: 164, width: 162, height: 12, ..Default::default() },
        DetectedLine { text: "Gatunek: Komedia kryminalna".to_string(), x: 224, y: 177, width: 181, height: 12, ..Default::default() },
        DetectedLine { text: "Premiera: 2011-10-25 (świat), 2012-10-08 (dvd)".to_string(), x: 224, y: 190, width: 268, height: 12, ..Default::default() },
        DetectedLine { text: "Muzyka: Magnus Fiennes".to_string(), x: 224, y: 203, width: 156, height: 12, ..Default::default() },
        DetectedLine { text: "Zdjęcia: Simon Sue Gibson".to_string(), x: 224, y: 216, width: 166, height: 12, ..Default::default() },
        DetectedLine { text: "Liczba serii 8".to_string(), x: 224, y: 229, width: 79, height: 10, ..Default::default() },
        DetectedLine { text: "Liczba odcinków 64".to_string(), x: 224, y: 242, width: 119, height: 11, ..Default::default() },
        DetectedLine { text: "Opis".to_string(), x: 224, y: 268, width: 35, height: 11, ..Default::default() },
        DetectedLine { text: "inspektor Richard Poole (Ben Miller) zostaje wysłany na maleńką wyspę Saint-Maire na".to_string(), x: 224, y: 294, width: 534, height: 12, ..Default::default() },
        DetectedLine { text: "2019-10-01".to_string(), x: 75, y: 301, width: 64, height: 10, ..Default::default() },
        DetectedLine { text: "Karaibach, by rozwikłać zagadkę tajemniczego morderstwa. Policjant nie może zaaklimatyzować się w".to_string(), x: 224, y: 307, width: 578, height: 12, ..Default::default() },
        DetectedLine { text: "Rozmiar: 108.78 GB".to_string(), x: 75, y: 315, width: 118, height: 11, ..Default::default() },
        DetectedLine { text: "nowyrn miejscu, które wydaje się rajem. On jednak nie znosi słońca, morza i piasku. Trafia do".to_string(), x: 224, y: 320, width: 560, height: 12, ..Default::default() },
        DetectedLine { text: "rozpadającego się komisariatu. Nowy zespół Poola ma swoje własne metody, które nie odpowiadają".to_string(), x: 224, y: 333, width: 577, height: 12, ..Default::default() },
        DetectedLine { text: "komisarzowi. Zadziorna i błyskotliwa sierżant Camille Bordey (Sara Martins) kieruje się instynktem.".to_string(), x: 224, y: 346, width: 590, height: 12, ..Default::default() },
        DetectedLine { text: "133 razy".to_string(), x: 134, y: 354, width: 52, height: 10, ..Default::default() },
        DetectedLine { text: "Funkcjonariusz Dwayne Myers (Danny John-)ules) według Richarda za bardzo spoufala się z".to_string(), x: 224, y: 359, width: 555, height: 12, ..Default::default() },
        DetectedLine { text: "przestępcami, a sierżant Fidel Best (Gary Carr) jest uczciwy i szczery do bólu. Tymczasem w".to_string(), x: 224, y: 372, width: 564, height: 12, ..Default::default() },
        DetectedLine { text: "Komentarze: I".to_string(), x: 75, y: 380, width: 87, height: 8, ..Default::default() },
        DetectedLine { text: "malowniczym miejscu".to_string(), x: 224, y: 385, width: 120, height: 11, ..Default::default() },
        DetectedLine { text: "*[Zobacz cały opis]«".to_string(), x: 224, y: 424, width: 114, height: 11, ..Default::default() },
        DetectedLine { text: "Przeg ląd aj".to_string(), x: 409, y: 490, width: 70, height: 12, ..Default::default() },
        DetectedLine { text: "< < Poprzdnia".to_string(), x: 346, y: 535, width: 91, height: 11, ..Default::default() },
        DetectedLine { text: "Następna".to_string(), x: 461, y: 536, width: 58, height: 10, ..Default::default() },
    ];

    let Some(path) = get_debug_image_path("torrent_site.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        enrich_lines_with_style(&bytes, &mut lines);

        // 1. Verify that Key: Value lines are NOT merged together
        let prod = lines.iter().find(|l| l.text.contains("Produkda")).expect("Produkcja should exist");
        assert_eq!(prod.text, "Produkda: Wielka Brytania", "Produkcja must NOT merge with Gatunek");

        let gatunek = lines.iter().find(|l| l.text.contains("Gatunek")).expect("Gatunek should exist");
        assert_eq!(gatunek.text, "Gatunek: Komedia kryminalna", "Gatunek must NOT merge with Premiera");

        let liczba_s = lines.iter().find(|l| l.text.contains("Liczba serii")).expect("Liczba serii should exist");
        assert_eq!(liczba_s.text, "Liczba serii 8", "Liczba serii must remain isolated");

        // 2. Verify that the synopsis paragraph is merged into 1 cohesive block
        let synopsis = lines.iter().find(|l| l.text.contains("inspektor Richard Poole")).expect("Synopsis must exist");
        assert!(synopsis.text.contains("malowniczym miejscu"), "All synopsis lines must form 1 cohesive block");
        assert!(!synopsis.text.contains("Liczba odcinków"), "Synopsis must NOT contain table metadata");
        assert!(!synopsis.text.contains("Zobacz cały opis"), "Synopsis must NOT absorb footer button");

        // 3. Verify that Przeglądaj button background is metallic/grey, NOT white (#ffffff)
        let button = lines.iter().find(|l| l.text.contains("Przeg ląd aj")).expect("Button must exist");
        let btn_bg = button.bg_color.as_deref().unwrap_or("");
        assert_ne!(btn_bg, "#ffffff", "Silver button must NOT sample pure white text as background!");

        println!("Torrent test passed! Remaining blocks count: {}", lines.len());
    }
}

#[test]
fn test_full_pipeline_on_github_repo_image() {
    let mut lines = vec![
        DetectedLine { text: "<> Code".to_string(), x: 12, y: 10, width: 45, height: 11, ..Default::default() },
        DetectedLine { text: "Issues 91".to_string(), x: 80, y: 10, width: 50, height: 11, ..Default::default() },
        DetectedLine { text: "Pull requests 101".to_string(), x: 155, y: 10, width: 85, height: 11, ..Default::default() },
        DetectedLine { text: "Actions".to_string(), x: 265, y: 10, width: 40, height: 11, ..Default::default() },
        DetectedLine { text: "Projects".to_string(), x: 330, y: 10, width: 42, height: 11, ..Default::default() },
        DetectedLine { text: "Security and quality".to_string(), x: 395, y: 10, width: 100, height: 11, ..Default::default() },
        DetectedLine { text: "Insights".to_string(), x: 520, y: 10, width: 45, height: 11, ..Default::default() },
        DetectedLine { text: "Handy".to_string(), x: 168, y: 49, width: 40, height: 14, ..Default::default() },
        DetectedLine { text: "Public".to_string(), x: 215, y: 50, width: 35, height: 12, ..Default::default() },
        DetectedLine { text: ".cargo".to_string(), x: 175, y: 177, width: 35, height: 10, ..Default::default() },
        DetectedLine { text: "remove sccache dep".to_string(), x: 407, y: 177, width: 110, height: 10, ..Default::default() },
        DetectedLine { text: "last year".to_string(), x: 725, y: 177, width: 45, height: 10, ..Default::default() },
        DetectedLine { text: ".github".to_string(), x: 175, y: 203, width: 40, height: 10, ..Default::default() },
        DetectedLine { text: "docs/troubleshooting/ubuntu-26-04-gnome-w...".to_string(), x: 175, y: 287, width: 180, height: 10, ..Default::default() },
        DetectedLine { text: "src-tauri".to_string(), x: 175, y: 450, width: 50, height: 10, ..Default::default() },
        DetectedLine { text: "About".to_string(), x: 799, y: 98, width: 35, height: 12, ..Default::default() },
    ];

    let Some(path) = get_debug_image_path("github_repo.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        enrich_lines_with_style(&bytes, &mut lines);

        // 1. Verify that all horizontal navbar items are harmonized to the same body font size (<= 15px)
        let insights = lines.iter().find(|l| l.text == "Insights").expect("Insights must exist");
        let pull_req = lines.iter().find(|l| l.text.contains("Pull requests")).expect("Pull requests must exist");
        assert_eq!(insights.font_size, pull_req.font_size, "Navbar items must have identical font sizes");
        assert_eq!(insights.is_bold, Some(false), "Navbar items must not be bold headers");

        // 2. Verify that Handy is a single-line title (line_count == 1)
        let handy = lines.iter().find(|l| l.text == "Handy").expect("Handy must exist");
        assert_eq!(handy.line_count, Some(1), "Handy must be recognized as line_count = 1");

        // 3. Verify that table filenames and commits do NOT merge together
        let cargo_l = lines.iter().find(|l| l.text == ".cargo").expect(".cargo must exist");
        assert_eq!(cargo_l.text, ".cargo", ".cargo must NOT merge with adjacent row or commit");

        let docs_l = lines.iter().find(|l| l.text.contains("docs/")).expect("docs must exist");
        assert_eq!(docs_l.text, "docs/troubleshooting/ubuntu-26-04-gnome-w...", "File paths must remain standalone");

        println!("GitHub repo test passed!");
    }
}

#[test]
fn test_sidebar_menu_items_do_not_merge() {
    let mut lines = vec![
        DetectedLine { text: "Views".to_string(), x: 28, y: 435, width: 40, height: 12, ..Default::default() },
        DetectedLine { text: "Projects".to_string(), x: 28, y: 455, width: 55, height: 12, ..Default::default() },
        DetectedLine { text: "Milestones".to_string(), x: 28, y: 475, width: 65, height: 12, ..Default::default() },
        DetectedLine { text: "Labels".to_string(), x: 28, y: 495, width: 45, height: 12, ..Default::default() },
    ];

    group_lines_into_blocks(&mut lines);
    assert_eq!(lines.len(), 4, "Sidebar menu items must NEVER merge into each other!");
    assert_eq!(lines[0].text, "Views");
    assert_eq!(lines[1].text, "Projects");
    assert_eq!(lines[2].text, "Milestones");
    assert_eq!(lines[3].text, "Labels");
}

#[test]
fn test_full_pipeline_on_github_issues_image() {
    let mut lines = vec![
        DetectedLine { text: "Views".to_string(), x: 28, y: 435, width: 40, height: 12, ..Default::default() },
        DetectedLine { text: "Projects".to_string(), x: 28, y: 455, width: 55, height: 12, ..Default::default() },
        DetectedLine { text: "Milestones".to_string(), x: 28, y: 475, width: 65, height: 12, ..Default::default() },
        DetectedLine { text: "Labels".to_string(), x: 28, y: 495, width: 45, height: 12, ..Default::default() },
        DetectedLine { text: "New issue".to_string(), x: 915, y: 165, width: 75, height: 28, ..Default::default() },
        DetectedLine { text: "Preparing the game failed (???)".to_string(), x: 218, y: 480, width: 220, height: 14, ..Default::default() },
    ];

    let Some(path) = get_debug_image_path("github_issues.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        enrich_lines_with_style(&bytes, &mut lines);

        // 1. Verify that sidebar items remain discrete
        assert_eq!(lines.iter().filter(|l| l.x == 28).count(), 4, "Sidebar items must stay separate");

        // 2. Verify that New issue button is detected with single line_count
        let new_issue = lines.iter().find(|l| l.text == "New issue").expect("New issue must exist");
        assert_eq!(new_issue.line_count, Some(1));

        println!("GitHub issues test passed!");
    }
}

#[tokio::test]
async fn test_diagnose_reddit_sidebar_image() {
    let Some(path) = get_debug_image_path("reddit_sidebar.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
        if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
            println!("\n=== CLEAN REDDIT RESULT ({} blocks) ===", res.lines.len());
            for (i, l) in res.lines.iter().enumerate() {
                println!(
                    "[REDDIT {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                    i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.bg_color, l.text_color,
                    if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() }
                );
            }
        }
    }
}

#[tokio::test]
async fn test_diagnose_wikipedia_image() {
    let Some(path) = get_debug_image_path("wikipedia.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
        if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
            println!("\n=== WIKIPEDIA RESULT ({} blocks) ===", res.lines.len());
            for (i, l) in res.lines.iter().enumerate() {
                println!(
                    "[WIKI {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                    i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.bg_color, l.text_color,
                    if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() }
                );
            }
        }
    }
}

#[tokio::test]
async fn test_diagnose_sharex_image() {
    let Some(path) = get_debug_image_path("sharex.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
        if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
            println!("\n=== SHAREX RESULT ({} blocks) ===", res.lines.len());
            for (i, l) in res.lines.iter().enumerate() {
                println!(
                    "[SHAREX {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                    i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.bg_color, l.text_color,
                    if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() }
                );
            }
        }
    }
}

#[tokio::test]
async fn test_diagnose_google_search_image() {
    let Some(path) = get_debug_image_path("google_search.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
        if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
            println!("\n=== GOOGLE SEARCH RESULT ({} blocks) ===", res.lines.len());
            for (i, l) in res.lines.iter().enumerate() {
                println!(
                    "[SERP {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, bg={:?}, col={:?} | '{}'",
                    i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.bg_color, l.text_color,
                    if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() }
                );
            }
        }
    }
}

#[tokio::test]
async fn test_diagnose_github_repo_image() {
    let Some(path) = get_debug_image_path("github_repo.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
        if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
            println!("\n=== GITHUB REPO RESULT ({} blocks) ===", res.lines.len());
            for (i, l) in res.lines.iter().enumerate() {
                println!(
                    "[GH {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, cnt={:?}, bg={:?}, col={:?} | '{}'",
                    i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.line_count, l.bg_color, l.text_color,
                    if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() }
                );
            }
        }
    }
}

#[tokio::test]
async fn test_diagnose_torrent_image() {
    let Some(path) = get_debug_image_path("reddit_sidebar.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
        if let Ok(res) = win_ocr.recognize_structured(&bytes, "pl").await {
            println!("\n=== TORRENT RESULT ({} blocks) ===", res.lines.len());
            for (i, l) in res.lines.iter().enumerate() {
                println!(
                    "[TORRENT {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, cnt={:?}, bg={:?}, col={:?} | '{}'",
                    i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.line_count, l.bg_color, l.text_color,
                    if l.text.chars().count() > 60 { l.text.chars().take(55).collect::<String>() } else { l.text.clone() }
                );
            }
        }
    }
}

#[tokio::test]
async fn test_diagnose_code_editor_image() {
    let Some(path) = get_debug_image_path("code_editor.png") else {
        return;
    };
    if let Ok(bytes) = std::fs::read(path) {
        let win_ocr = NativePluginOcr::new("windows_ocr", "{}");
        if let Ok(res) = win_ocr.recognize_structured(&bytes, "en").await {
            println!("\n=== CODE EDITOR RESULT ({} blocks) ===", res.lines.len());
            for (i, l) in res.lines.iter().enumerate() {
                println!(
                    "[CODE {:2}] x={:3}, y={:3}, w={:3}, h={:3} | fs={:?}, bold={:?}, cnt={:?}, bg={:?}, col={:?} | '{}'",
                    i, l.x, l.y, l.width, l.height, l.font_size, l.is_bold, l.line_count, l.bg_color, l.text_color,
                    if l.text.chars().count() > 65 { l.text.chars().take(60).collect::<String>() } else { l.text.clone() }
                );
            }
        }
    }
}

#[test]
fn test_extract_ocr_text_plain_and_json() {
    assert_eq!(extract_ocr_text("Plain recognized text"), "Plain recognized text");

    let json = r#"{"text":"Extracted from structured JSON","lines":[]}"#;
    assert_eq!(extract_ocr_text(json), "Extracted from structured JSON");
}

#[test]
fn test_parse_and_enrich_structured_result_plain_and_json() {
    let dummy_png = [
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48,
        0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
        0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78,
        0x9C, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00,
        0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];

    // 1. Plain text input
    let res_plain = parse_and_enrich_structured_result("Raw text line", &dummy_png);
    assert_eq!(res_plain.text, "Raw text line");
    assert!(res_plain.lines.is_empty());
    assert!(res_plain.color_profile.is_some());

    // 2. Structured JSON input
    let json = r#"{"text":"JSON text","lines":[{"text":"Line 1","x":0,"y":0,"width":1,"height":1,"words":[]}]}"#;
    let res_json = parse_and_enrich_structured_result(json, &dummy_png);
    assert_eq!(res_json.text, "JSON text");
    assert_eq!(res_json.lines.len(), 1);
    assert_eq!(res_json.lines[0].text, "Line 1");
    assert!(res_json.color_profile.is_some());
}
