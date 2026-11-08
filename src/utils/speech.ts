import { normalizeLanguageCode } from './languages.ts';

const BCP47_LANG_MAP: Record<string, string> = {
  pl: 'pl-PL',
  en: 'en-US',
  zh: 'zh-CN',
  ja: 'ja-JP',
  ko: 'ko-KR',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
  ru: 'ru-RU',
  uk: 'uk-UA',
  pt: 'pt-PT',
  cs: 'cs-CZ',
  nl: 'nl-NL',
  tr: 'tr-TR',
  sv: 'sv-SE',
  ar: 'ar-SA',
  hi: 'hi-IN',
};

export function isSpeechSynthesisAvailable(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function cancelSpeech(): void {
  if (isSpeechSynthesisAvailable()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}

export function speakText(text: string, langCode?: string): boolean {
  if (!text || !text.trim() || !isSpeechSynthesisAvailable()) {
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.trim());

    if (langCode) {
      const norm = normalizeLanguageCode(langCode);
      const bcp = BCP47_LANG_MAP[norm] || norm;
      if (bcp && bcp !== 'auto') {
        utterance.lang = bcp;
      }
    }

    window.speechSynthesis.speak(utterance);
    return true;
  } catch (err) {
    console.error('Speech synthesis error:', err);
    return false;
  }
}
