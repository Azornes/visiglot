use std::future::Future;
use std::pin::Pin;

pub trait SpeechProvider: Send + Sync {
    fn name(&self) -> &str;
    fn is_available(&self) -> bool;
    fn transcribe<'a>(
        &'a self,
        audio_bytes: &'a [u8],
        format: &'a str,
        lang: &'a str,
    ) -> Pin<Box<dyn Future<Output = Result<String, String>> + Send + 'a>>;
}
