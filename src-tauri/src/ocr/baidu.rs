use super::trait_def::OcrProvider;
use base64::Engine;
use reqwest::Client;
use serde::Deserialize;
use std::future::Future;
use std::pin::Pin;

#[allow(dead_code)]
#[derive(Deserialize)]
struct BaiduTokenResponse {
    access_token: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

#[derive(Deserialize)]
struct BaiduWord {
    words: String,
}

#[allow(dead_code)]
#[derive(Deserialize)]
struct BaiduOcrResponse {
    words_result: Option<Vec<BaiduWord>>,
    words_result_num: Option<usize>,
    error_msg: Option<String>,
}

pub struct BaiduAipOcr {
    pub client: Client,
    pub app_id: String,
    pub api_key: String,
    pub secret_key: String,
}

impl BaiduAipOcr {
    pub fn new(app_id: String, api_key: String, secret_key: String) -> Self {
        Self {
            client: Client::new(),
            app_id,
            api_key,
            secret_key,
        }
    }
}

impl OcrProvider for BaiduAipOcr {
    fn name(&self) -> &'static str {
        "Baidu AIP OCR"
    }

    fn is_available(&self) -> bool {
        !self.api_key.trim().is_empty() && !self.secret_key.trim().is_empty()
    }

    fn recognize<'a>(
        &'a self,
        image_bytes: &'a [u8],
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>> {
        Box::pin(async move {
            if !self.is_available() {
                return Err("Baidu API Key or Secret Key is not configured".to_string());
            }

            // 1. Get access token
            let token_url = format!(
                "https://aip.baidubce.com/oauth/2.0/token?grant_type=client_credentials&client_id={}&client_secret={}",
                self.api_key.trim(),
                self.secret_key.trim()
            );

            let token_res = self
                .client
                .post(&token_url)
                .send()
                .await
                .map_err(|e| format!("Baidu auth network error: {}", e))?
                .json::<BaiduTokenResponse>()
                .await
                .map_err(|e| format!("Baidu auth parse error: {}", e))?;

            let access_token = match token_res.access_token {
                Some(tok) => tok,
                None => {
                    return Err(format!(
                        "Baidu token error: {}",
                        token_res
                            .error_description
                            .unwrap_or_else(|| "Unknown error".to_string())
                    ))
                }
            };

            // 2. Call OCR API
            let base64_img = base64::engine::general_purpose::STANDARD.encode(image_bytes);
            let ocr_url = format!(
                "https://aip.baidubce.com/rest/2.0/ocr/v1/general_basic?access_token={}",
                access_token
            );

            let baidu_lang = crate::translation::languages::to_baidu_ocr_code(lang);
            let form_data = [
                ("image", base64_img),
                ("language_type", baidu_lang.to_string()),
            ];

            let ocr_res = self
                .client
                .post(&ocr_url)
                .form(&form_data)
                .send()
                .await
                .map_err(|e| format!("Baidu OCR request error: {}", e))?
                .json::<BaiduOcrResponse>()
                .await
                .map_err(|e| format!("Baidu OCR response error: {}", e))?;

            if let Some(err) = ocr_res.error_msg {
                return Err(format!("Baidu OCR API error: {}", err));
            }

            if let Some(words) = ocr_res.words_result {
                let lines: Vec<String> = words.into_iter().map(|w| w.words).collect();
                if lines.is_empty() {
                    Ok("Nie znaleziono tekstu.".to_string())
                } else {
                    Ok(lines.join("\n"))
                }
            } else {
                Ok("Nie znaleziono tekstu.".to_string())
            }
        })
    }
}
