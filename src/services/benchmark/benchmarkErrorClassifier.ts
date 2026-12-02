import type { BenchmarkErrorClassification } from './benchmarkTypes.ts';

/**
 * Classifies benchmark execution failures, pending states, and configuration blockers
 * into clear diagnosis categories for user filtering and actionable hints.
 */
export function classifyBenchmarkError(
  reason?: string | null,
  failedOnUserPc = false
): BenchmarkErrorClassification {
  const text = (reason || '').trim();

  if (
    !failedOnUserPc &&
    (!text ||
      /^oczekuje na przetestowanie/i.test(text) ||
      text.includes('Wymaga przetestowania na Twoim PC') ||
      text.includes('brak pomiaru na Twoim PC'))
  ) {
    return {
      category: 'pending',
      label: 'Oczekuje na przetestowanie',
      badgeLabel: 'Oczekuje na test',
      shortHint: 'Jeszcze nie przetestowano na Twoim PC',
      description: text || 'Silnik oczekuje na pierwsze uruchomienie testu na Twoim komputerze.',
      actionHint: 'Kliknij przycisk „Testuj”, aby zmierzyć rzeczywistą wydajność.',
      colorClass: 'text-amber-400',
      borderClass: 'border-amber-500/30',
      bgClass: 'bg-amber-500/10',
      badgeClass: 'bg-amber-500/15 text-amber-400 border border-amber-500/30',
      iconName: 'clock',
    };
  }

  const isCloudflareCaptcha =
    /cloudflare|just a moment|recaptcha|captcha|tokena? recaptcha|403 forbidden|\b403\b|status http 403|waf\b|challenge|human verification|hcaptcha|turnstile|ikona tarczy|x-vqd-hash-1|weryfikacji przeglądarkowej/i.test(
      text
    );

  if (isCloudflareCaptcha) {
    return {
      category: 'cloudflare_captcha',
      label: 'Blokada Cloudflare / CAPTCHA',
      badgeLabel: 'Cloudflare / CAPTCHA',
      shortHint: 'Zabezpieczenie antybotowe lub wymagana weryfikacja',
      description: text,
      actionHint: 'Zablokowane przez Cloudflare/WAF lub wymaga rozwiązania reCAPTCHA w przeglądarce.',
      colorClass: 'text-purple-300',
      borderClass: 'border-purple-500/35',
      bgClass: 'bg-purple-500/15',
      badgeClass: 'bg-purple-500/20 text-purple-300 border border-purple-500/40',
      iconName: 'shield',
    };
  }

  const isMissingConfig =
    /jest wyłączona|brak.*klucz|brak.*token|not configured|skonfigurowan|skonfiguruj własny adres serwera|wymaga własnego serwera|brak działającej publicznej instancji libretranslate|wszystkie instancje libretranslate były niedostępne|unauthorized|requires.*key|missing key|api[\s_-]?key|secret[\s_-]?key|access[\s_-]?key|app[\s_-]?id|client[\s_-]?id|podaj.*klucz|podaj.*token|własny token|\btoken\b|nie znaleziono pliku|brak pliku|nie znaleziono binarki|wskaż ścieżkę|brak ścieżki|wymaga obecności.*\.exe|zaloguj|\blog in\b|errno["']?:\s*1022|wykryto zaślepk|stub zamiast tłumaczenia|grok ai|szablon deweloperski|przykładowy szablon|szablon wtyczki|example-template/i.test(
      text
    ) || (/\b401\b/i.test(text) && !/\b(403|404|429)\b/i.test(text));

  if (isMissingConfig) {
    return {
      category: 'missing_config',
      label: 'Brak klucza API / Konfiguracja',
      badgeLabel: 'Wymaga konfiguracji',
      shortHint: 'Brak klucza API, tokenu lub własnego serwera',
      description: text,
      actionHint: 'Wpisz klucz API, adres własnej instancji lub ścieżkę w Ustawieniach Visiglot.',
      colorClass: 'text-amber-300',
      borderClass: 'border-amber-500/35',
      bgClass: 'bg-amber-500/15',
      badgeClass: 'bg-amber-500/20 text-amber-300 border border-amber-500/40',
      iconName: 'key',
    };
  }

  const isRateLimit =
    /\b429\b|too many requests|rate limit|\bquota\b|przekroczono limit|zbyt wiele zapytań/i.test(
      text
    );

  if (isRateLimit) {
    return {
      category: 'rate_limit',
      label: 'Limit zapytań (HTTP 429)',
      badgeLabel: 'Limit zapytań (429)',
      shortHint: 'Tymczasowa blokada częstotliwości zapytań',
      description: text,
      actionHint: 'Serwis nałożył tymczasowy limit (HTTP 429) — odczekaj kilka minut.',
      colorClass: 'text-orange-400',
      borderClass: 'border-orange-500/35',
      bgClass: 'bg-orange-500/15',
      badgeClass: 'bg-orange-500/20 text-orange-400 border border-orange-500/40',
      iconName: 'hourglass',
    };
  }

  const isScriptBug =
    /\b404\b|not found|brak pola .* w odpowiedzi|brak nagłówka|nieoczekiwana odpowiedź|syntaxerror|unexpected token|is not valid json|nie można sparsować|cannot read propert|undefined is not|at (genvqd|getsid|recognize) \(/i.test(
      text
    );

  if (isScriptBug) {
    return {
      category: 'script_bug',
      label: 'Błąd skryptu / API (Do poprawy)',
      badgeLabel: 'Błąd skryptu (Do poprawy)',
      shortHint: 'Zmiana protokołu strony lub 404 — wymaga aktualizacji wtyczki',
      description: text,
      actionHint: 'Serwis zmienił strukturę strony lub endpoint — skrypt wymaga aktualizacji w kodzie.',
      colorClass: 'text-rose-400',
      borderClass: 'border-rose-500/35',
      bgClass: 'bg-rose-500/15',
      badgeClass: 'bg-rose-500/20 text-rose-400 border border-rose-500/40',
      iconName: 'bug',
    };
  }

  return {
    category: 'runtime_error',
    label: 'Błąd wykonania / Pusty wynik',
    badgeLabel: 'Błąd testu na PC',
    shortHint: 'Pusty wynik detekcji tekstu lub błąd połączenia',
    description: text || 'Błąd wykonania na tym PC',
    actionHint: 'Silnik nie zwrócił żadnego tekstu lub wystąpił błąd sieci / timeout.',
    colorClass: 'text-red-400',
    borderClass: 'border-red-500/35',
    bgClass: 'bg-red-500/15',
    badgeClass: 'bg-red-500/20 text-red-400 border border-red-500/40',
    iconName: 'alert',
  };
}

export function isBenchmarkConfigError(reason?: string | null): boolean {
  if (!reason) return false;
  return classifyBenchmarkError(reason, true).category === 'missing_config';
}

export function isWebSessionError(reason?: string | null, engineId?: string): boolean {
  const idLow = (engineId || '').toLowerCase();
  const text = (reason || '').toLowerCase();
  return (
    idLow === 'grokweb' ||
    (idLow.includes('web') && /zaloguj|sesj|pola tekstowego|login/.test(text)) ||
    /zaloguj|sesj[ęe]|webview|cookies|logowanie/.test(text)
  );
}
