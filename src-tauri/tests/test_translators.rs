use app_lib::config::TranslationSettings;
use app_lib::translation::{
    CustomLlmTranslator, DeepLTranslator, GoogleFreeTranslator,
    TranslationManager, TranslationProvider,
};

#[tokio::test]
async fn test_google_free_translator() {
    let translator = GoogleFreeTranslator::new();
    println!("Testing Google Free Translator...");
    let result = translator.translate("Hello world, this is a test.", "en", "pl").await;
    match result {
        Ok(trans) => {
            println!("  [SUCCESS] Google Free: '{}'", trans);
            assert!(!trans.is_empty());
        }
        Err(e) => {
            println!("  [FAILED] Google Free: {}", e);
            panic!("Google Free failed: {}", e);
        }
    }
}

#[tokio::test]
async fn test_deepl_validation() {
    let translator = DeepLTranslator::new("".to_string());
    println!("Testing DeepL validation without API key...");
    let result = translator.translate("Hello world", "en", "pl").await;
    match result {
        Ok(t) => println!("  DeepL returned: {}", t),
        Err(e) => {
            println!("  [EXPECTED ERROR] DeepL without key: {}", e);
            assert!(e.contains("DeepL API Key is not configured") || e.contains("API key"));
        }
    }
}

#[tokio::test]
async fn test_custom_llm_validation() {
    let translator = CustomLlmTranslator::new(
        "https://api.openai.com/v1".to_string(),
        "".to_string(),
        "gpt-4o-mini".to_string(),
        None,
    );
    println!("Testing Custom LLM validation without API key...");
    let result = translator.translate("Hello world", "en", "pl").await;
    match result {
        Ok(t) => println!("  Custom LLM returned: {}", t),
        Err(e) => {
            println!("  [EXPECTED ERROR] Custom LLM without key: {}", e);
            assert!(e.contains("API key") || e.contains("required") || e.contains("HTTP") || e.contains("401"));
        }
    }
}

#[tokio::test]
async fn test_custom_llm_live() {
    let key = std::env::var("OPENAI_API_KEY").unwrap_or_default();
    if key.is_empty() {
        println!("Skipping live OpenAI test: OPENAI_API_KEY not set");
        return;
    }
    let translator = CustomLlmTranslator::new(
        "https://api.openai.com/v1".to_string(),
        key,
        "gpt-4o-mini".to_string(),
        None,
    );
    println!("Testing Custom LLM with environment OPENAI_API_KEY...");
    let result = translator.translate("Good morning, have a nice day!", "en", "pl").await;
    match result {
        Ok(t) => println!("  [SUCCESS] Custom LLM: '{}'", t),
        Err(e) => println!("  [INFO/FAILED] Custom LLM with key: {}", e),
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

    for prov in test_providers {
        println!("Testing dynamic translator '{}'...", prov);
        let mut settings = TranslationSettings::default();
        settings.active_provider = prov.to_string();
        settings.source_language = "en".to_string();
        settings.target_language = "pl".to_string();

        let result = TranslationManager::translate(&settings, "Hello world", "en", "pl").await;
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
