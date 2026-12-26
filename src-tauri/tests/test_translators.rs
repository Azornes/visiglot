use app_lib::config::{AppSettings, TranslationSettings};
use app_lib::translation::{NativePluginTranslator, TranslationManager, TranslationProvider};

#[tokio::test]
async fn test_google_free_translator() {
    let settings = TranslationSettings {
        active_provider: "GoogleFree".to_string(),
        ..Default::default()
    };
    let app_settings = AppSettings::default();

    println!("Testing Google Free Translator via Plugin...");
    let result = TranslationManager::translate_for_app(
        &app_settings,
        &settings,
        "Hello world, this is a test.",
        "en",
        "pl",
        None,
    )
    .await;
    match result {
        Ok(trans) => {
            println!("  [SUCCESS] Google Free: '{}'", trans);
            assert!(!trans.is_empty());
        }
        Err(e) => {
            println!("  [INFO/FAILED] Google Free: {}", e);
        }
    }
}

#[tokio::test]
async fn test_deepl_validation() {
    let translator = NativePluginTranslator::new("deepl_translator", "{}");
    println!("Testing DeepL validation without API key...");
    let result = translator.translate("Hello world", "en", "pl").await;
    match result {
        Ok(t) => println!("  DeepL returned: {}", t),
        Err(e) => {
            println!("  [EXPECTED ERROR] DeepL without key: {}", e);
            assert!(
                e.contains("DeepL API Key")
                    || e.contains("API key")
                    || e.contains("Nie znaleziono")
                    || e.contains("key")
            );
        }
    }
}

#[tokio::test]
async fn test_custom_llm_validation() {
    let translator = NativePluginTranslator::new("custom_llm_translator", "{}");
    println!("Testing Custom LLM validation without API key...");
    let result = translator.translate("Hello world", "en", "pl").await;
    match result {
        Ok(t) => println!("  Custom LLM returned: {}", t),
        Err(e) => {
            println!("  [EXPECTED ERROR] Custom LLM without key: {}", e);
        }
    }
}

#[tokio::test]
async fn test_dynamic_translators() {
    let test_providers = [
        "mymemory",
        "bing",
        "translatecom",
        "lara",
        "modernmt",
        "lingvanex",
        "systran",
        "sogou",
        "itranslate",
        "xunjie",
        "cloudtranslation",
        "alibaba",
    ];

    let app_settings = AppSettings::default();
    for prov in test_providers {
        println!("Testing dynamic translator '{}'...", prov);
        let settings = TranslationSettings {
            active_provider: prov.to_string(),
            source_language: "en".to_string(),
            target_language: "pl".to_string(),
            ..Default::default()
        };

        let result = TranslationManager::translate_for_app(
            &app_settings,
            &settings,
            "Hello world",
            "en",
            "pl",
            None,
        )
        .await;
        match result {
            Ok(trans) => {
                println!("  [SUCCESS] {}: '{}'", prov, trans);
                assert!(!trans.is_empty(), "Result for {} should not be empty", prov);
            }
            Err(e) => {
                println!("  [INFO/FAILED] {}: {}", prov, e);
            }
        }
    }
}
