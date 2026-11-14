pub mod cdp_browser;

use abi_stable::{
    export_root_module,
    prefix_type::PrefixTypeTrait,
    sabi_extern_fn,
    sabi_trait::TD_Opaque,
    std_types::{RBoxError, ROk, ROption, RResult, RSome, RStr, RString},
};
use cdp_browser::{CdpBrowserManager, GrokWebStatus};
use ocr_translator_sdk::*;
use serde::Deserialize;
use std::sync::OnceLock;
use tokio::runtime::Runtime;

static TOKIO_RT: OnceLock<Runtime> = OnceLock::new();

fn get_runtime() -> &'static Runtime {
    TOKIO_RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("Failed to initialize Tokio runtime for GrokWebTranslator")
    })
}

#[derive(Default, Deserialize)]
struct GrokWebConfig {
    #[serde(default)]
    grok_browser_type: String,
    #[serde(default)]
    grok_chrome_path: String,
    #[serde(default)]
    grok_port: u16,
    #[serde(default)]
    grok_web_url: String,
    #[serde(default)]
    grok_profile_dir: String,
    #[serde(default)]
    system_prompt: Option<String>,
}

pub struct GrokWebTranslatorPlugin {
    config: GrokWebConfig,
}

impl GrokWebTranslatorPlugin {
    pub fn new() -> Self {
        Self {
            config: GrokWebConfig::default(),
        }
    }
}

impl Default for GrokWebTranslatorPlugin {
    fn default() -> Self {
        Self::new()
    }
}

impl TranslatorEngine for GrokWebTranslatorPlugin {
    fn init(&mut self, config_json: RStr<'_>) -> RResult<(), RBoxError> {
        if !config_json.is_empty() {
            if let Ok(cfg) = serde_json::from_str::<GrokWebConfig>(config_json.as_str()) {
                self.config = cfg;
            }
        }
        ROk(())
    }

    fn translate(&self, text: RStr<'_>, from: RStr<'_>, to: RStr<'_>) -> RResult<RString, RBoxError> {
        let rt = get_runtime();
        let btype = self.config.grok_browser_type.clone();
        let cpath = self.config.grok_chrome_path.clone();
        let pdir = self.config.grok_profile_dir.clone();
        let port = if self.config.grok_port == 0 { 9222 } else { self.config.grok_port };
        let target_url = if self.config.grok_web_url.trim().is_empty() {
            "https://grok.com".to_string()
        } else {
            self.config.grok_web_url.clone()
        };

        // Obsługa poleceń specjalnych z interfejsu aplikacji (status lub uruchomienie)
        if from.as_str() == "__ACTION__" {
            let action = text.as_str();
            match action {
                "launch" => {
                    let result = rt.block_on(async {
                        CdpBrowserManager::ensure_browser_running(&btype, &cpath, &pdir, port, &target_url).await?;
                        let _ = CdpBrowserManager::get_or_create_grok_tab_ws(port, &target_url).await;
                        let status = CdpBrowserManager::check_status(port, &pdir, &target_url).await;
                        Ok::<GrokWebStatus, String>(status)
                    });
                    return match result {
                        Ok(st) => {
                            let json_str = serde_json::to_string(&st).unwrap_or_default();
                            ROk(RString::from(json_str))
                        }
                        Err(e) => RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e))),
                    };
                }
                "status" => {
                    let st = rt.block_on(async {
                        CdpBrowserManager::check_status(port, &pdir, &target_url).await
                    });
                    let json_str = serde_json::to_string(&st).unwrap_or_default();
                    return ROk(RString::from(json_str));
                }
                _ => {}
            }
        }

        // Standardowe tłumaczenie tekstu przez sesję Grok Web CDP
        let text_str = text.as_str();
        let from_lang = from.as_str();
        let to_lang = to.as_str();

        let prompt = if let Some(sys) = &self.config.system_prompt {
            format!(
                "{}\n\nTranslate the following numbered lines into {}. Keep the exact same numbering format (1., 2., 3., etc.). Return ONLY the numbered translations, nothing else:\n\n{}",
                sys, to_lang, text_str
            )
        } else if text_str.contains("\n1.") || text_str.starts_with("1.") {
            // Paczka napisów z numeracją linii
            format!(
                "Translate the following numbered lines into {}. Keep the exact same numbering format (1., 2., 3., etc.). Return ONLY the numbered translations, nothing else:\n\n{}",
                to_lang, text_str
            )
        } else {
            // Zwykłe tłumaczenie pojedynczego tekstu / OCR
            format!(
                "Translate the following text accurately from {} to {}. Return ONLY the translation, with no explanation or extra notes:\n\n{}",
                from_lang, to_lang, text_str
            )
        };

        let res = rt.block_on(async {
            CdpBrowserManager::send_prompt_and_wait(
                &btype,
                &cpath,
                &pdir,
                port,
                &target_url,
                &prompt,
                180,
            )
            .await
        });

        match res {
            Ok(translated) => ROk(RString::from(translated)),
            Err(e) => RResult::RErr(RBoxError::new(std::io::Error::new(std::io::ErrorKind::Other, e))),
        }
    }
}

// Rejestracja pliku .dll jako RootModule
#[export_root_module]
pub fn get_library() -> PluginModule_Ref {
    PluginModule {
        plugin_name,
        create_ocr: default_create_ocr,
        create_translator,
        create_speech: default_create_speech,
        create_text_hook: default_create_text_hook,
        create_tts: default_create_tts,
}
    .leak_into_prefix()
}

#[sabi_extern_fn]
pub fn plugin_name() -> RStr<'static> {
    RStr::from("Grok Web (CDP)")
}

#[sabi_extern_fn]
pub fn create_translator() -> ROption<TranslatorEngineBox> {
    RSome(TranslatorEngineBox::from_value(
        GrokWebTranslatorPlugin::new(),
        TD_Opaque,
    ))
}
