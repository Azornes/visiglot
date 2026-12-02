use ocr_translator_sdk::*;

export_visiglot_plugin!(name: "OpenAI / Custom LLM", translator: GenericChatTranslatorEngine::openai_compatible());
