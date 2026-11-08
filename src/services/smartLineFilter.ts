export const DEV_UI_TRANSLATIONS: Record<string, string> = {
  'report': 'Zgłoś',
  'reply': 'Odpowiedz',
  'share': 'Udostępnij',
  'comment': 'Komentuj',
  'comments': 'Komentarze',
  'site news': 'Aktualności serwisu',
  'more articles': 'Więcej artykułów',
  'upload': 'Prześlij',
  'collections': 'Kolekcje',
  'mods': 'Mody',
  'mod': 'Mod',
  'games': 'Gry',
  'game': 'Gra',
  'community': 'Społeczność',
  'supporter': 'Wspierający',
  'member': 'Użytkownik',
  'premium': 'Premium',
  'account closed': 'Konto zamknięte',
  'changelog': 'Historia zmian',
  'downloads': 'Pobieranie',
  'screenshots': 'Zrzuty ekranu',
  'about': 'O projekcie',
  'a bo ut': 'O projekcie',
  'new issue': 'Nowe zgłoszenie',
  'open': 'Otwarte',
  'opm': 'Otwarte',
  'closed': 'Zamknięte',
  'author': 'Autor',
  'labels': 'Etykiety',
  'milestones': 'Kamienie milowe',
  'assignees': 'Przypisani',
  'newest': 'Najnowsze',
  'oldest': 'Najstarsze',
  'dismiss': 'Odrzuć',
  'views': 'Widoki',
  'view': 'Widok',
  'mentioned': 'Wspomniane',
  'assigned to me': 'Przypisane do mnie',
  'created by me': 'Utworzone przeze mnie',
  'recent activity': 'Ostatnia aktywność',
  'fork': 'Fork',
  'forks': 'Forki',
  'pull requests': 'Pull requesty',
  'pull request': 'Pull request',
  'issues': 'Zgłoszenia',
  'issue': 'Zgłoszenie',
  'actions': 'Akcje',
  'insights': 'Statystyki',
  'security': 'Bezpieczeństwo',
  'discussions': 'Dyskusje',
  'projects': 'Projekty',
  'code': 'Kod',
  '<> code': '<> Kod',
  '< code': '< Kod',
  'przeg ląd aj': 'Przeglądaj',
  'przegladaj': 'Przeglądaj',
  'przeglądaj': 'Przeglądaj',
  'public': 'Publiczny',
  'stars': 'Gwiazdki',
  'star': 'Gwiazdka',
  'watching': 'Obserwowane',
  'watch': 'Obserwuj',
  'releases': 'Wydania',
  'release': 'Wydanie',
  'tags': 'Tagi',
  'tag': 'Tag',
  'branches': 'Gałęzie',
  'branch': 'Gałąź',
  'commits': 'Commity',
  'commit': 'Commit',
  'overview': 'Przegląd',
  'packages': 'Pakiety',
  'repositories': 'Repozytoria',
  'repository': 'Repozytorium',
  'add file': 'Dodaj plik',
  'go to file': 'Przejdź do pliku',
  'latest': 'Najnowsze',
};

const POLISH_PROSE_REGEX =
  /\b(?:jestem|jest|nie|jak|ale|oraz|przez|tylko|które|ktore|który|ktory|których|ktorych|będzie|bedzie|może|moze|kiedy|tutaj|teraz|bardzo|został|zostala|zostalo|według|wedlug|pracy|pracować|człowiek|roboty|odpowiedzi|odpowiedź|udostępnij|udostepnij|zgłoś|zglos|obserwuj|wspierający|wspierajacy|użytkownik|uzytkownik|zamknięte|zamkniete|poprawiony|sezon|odcinków|odcinkow|gatunek|premiera|produkcja|malowniczym|miejscu|komisariatu|śmierć|smierc|raju|przeglądaj|przegladaj)\b/i;

export function isPolishProseText(text: string): boolean {
  return POLISH_PROSE_REGEX.test(text);
}

export function isPureHandleOrIdentifier(text: string): boolean {
  return (
    /^r\/\s*[A-Za-z0-9_]+$/i.test(text) ||
    /^u\/\s*[A-Za-z0-9_]+$/i.test(text) ||
    /^@[A-Za-z0-9_]+$/i.test(text) ||
    /^#[A-Za-z0-9_]+$/i.test(text) ||
    /^https?:\/\/\S+$/i.test(text) ||
    /^\.[A-Za-z0-9_-]+$/.test(text) ||
    /^[A-Za-z0-9_.-]+\/$/i.test(text) ||
    /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/i.test(text) ||
    /^(?:https?:\/\/)?(?:[A-Za-z0-9_-]+\.)+[A-Za-z]{2,}(?::\d+)?(?:\/\S*)?$/i.test(text) ||
    /^[A-Za-z0-9_.-]+\s*\.\s*(?:com|org|net|io|rs|ts|tsx|js|py|html|png|jpg|mp4|exe|dll|json|toml|lock|md|txt|svg|css|sh|bat|ya?ml|ini|cfg)$/i.test(text) ||
    /^(?:src|tests|docs|tools|scripts|crates|packages|dist|build|target|bin|lib|src-tauri|tauri|cargo|rustc|handy|cjpais|agents|skills|runners|automations|webhooks|scorers|benchmarks)$/i.test(text) ||
    /^(?:ShareX|Handy|Wikipedia|Google|Asus|ROG|Ryzen|Intel|NVIDIA|CapCut|Pathogenic|Singularity|GeminiPRO|GeminiAI|GitHub|YAML)$/i.test(text) ||
    /^v?\d+\.\d+(?:\.\d+)?(?:-[A-Za-z0-9_.-]+)?$/i.test(text) ||
    /^(?:(?:is|state|author|assignee|label|milestone|type|repo|org|project):[A-Za-z0-9_.-]+\s*)+$/i.test(text) ||
    /^[a-z]+(?:[A-Z][a-z0-9]+)+[.:;]?$/.test(text) ||
    /^[a-z0-9]+(?:-[a-z0-9]+)+[.:;]?$/i.test(text) ||
    /^[A-Z0-9_]{3,}[.:;]?$/.test(text) ||
    /^arn:[a-z0-9-]+:[a-z0-9-]+:.*$/i.test(text) ||
    /^(?:schemaVersion|mcpServers|cloudProviders|roleArn|agentDefaults|warpId|warpld|repositories|secrets|integrations|alias|sentry|aws)[.:;]?$/i.test(text) ||
    /^[-•]?\s*[A-Za-z0-9_.-]+(?:\s*[:;=~•-]\s*|\s+)[A-Za-z0-9_./:-]+$/.test(text)
  );
}

export function isPolishUiBreadcrumb(text: string): boolean {
  return (
    /^t[i|ł]umaczenie strony/i.test(text) ||
    /^wi[e|ę]cej wynik[o|ó]w/i.test(text) ||
    /^wy[s|ś]wietl/i.test(text) ||
    /^do[l|ł][a|ą]cz$/i.test(text) ||
    /^(?:wszystkie|obejrzane|nowość|nowosc)$/i.test(text) ||
    /^\d+[\s\d,.]*\s*(?:tys|mln|mld)\.?\s*(?:wyświetleń|subskrybentów|kontrybucji|gości)?/i.test(text)
  );
}

export function isPunctuationOrNumberOnly(text: string): boolean {
  return (
    !/[A-Za-z\p{L}]/u.test(text) ||
    /^\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}(?::\d{2})?)?$/.test(text) ||
    /^\d{1,2}:\d{2}(?::\d{2})?$/.test(text)
  );
}

export function shouldSkipLineTranslation(rawText: string, targetLang: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return true;

  const isPolishTarget = targetLang.toLowerCase().startsWith('pl');

  // 1. Target is Polish and text has Polish diacritics
  if (isPolishTarget && /[ąćęłńóśźż]/i.test(trimmed)) {
    return true;
  }

  // 1b. Target is Polish and text is Polish prose
  if (isPolishTarget && isPolishProseText(trimmed)) {
    return true;
  }

  // 2. Pure handles, identifiers, repo paths
  if (isPureHandleOrIdentifier(trimmed)) {
    return true;
  }

  // 2b. Already Polish UI strings or search engine breadcrumbs
  if (isPolishUiBreadcrumb(trimmed)) {
    return true;
  }

  // 3. Punctuation, timestamps, numbers
  if (isPunctuationOrNumberOnly(trimmed)) {
    return true;
  }

  return false;
}

export function translateUiKeyword(rawText: string, targetLang: string): string | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  if (targetLang.toLowerCase().startsWith('pl')) {
    const lower = trimmed.toLowerCase();
    if (DEV_UI_TRANSLATIONS[lower]) {
      return DEV_UI_TRANSLATIONS[lower];
    }
    const countMatch = trimmed.match(/^([A-Za-z\s]+)\s+(\d+(?:[.,]\d+)?[kKmM]?)$/);
    if (countMatch) {
      const word = countMatch[1].trim().toLowerCase();
      const num = countMatch[2];
      if (DEV_UI_TRANSLATIONS[word]) {
        return `${DEV_UI_TRANSLATIONS[word]} ${num}`;
      }
    }
  }

  return null;
}

export async function translateLineSmart(
  rawText: string,
  sourceLang: string,
  targetLang: string,
  translateFn: (text: string, src: string, tgt: string) => Promise<string>
): Promise<string> {
  const trimmed = rawText.trim();
  if (!trimmed) return rawText;

  // 1. Check if line can be skipped from translation
  if (shouldSkipLineTranslation(trimmed, targetLang)) {
    return trimmed;
  }

  // 2. Check UI keyword dictionary
  const uiTranslation = translateUiKeyword(trimmed, targetLang);
  if (uiTranslation !== null) {
    return uiTranslation;
  }

  // 3. Handle lines with user/subreddit prefixes followed by text
  const handlePrefixMatch = trimmed.match(/^((?:r|u)\/[A-Za-z0-9_]+|@[A-Za-z0-9_]+)\s+(.+)$/i);
  if (handlePrefixMatch) {
    const handle = handlePrefixMatch[1];
    const rest = handlePrefixMatch[2];
    try {
      const restTrans = await translateFn(rest, sourceLang, targetLang);
      return `${handle} ${restTrans.trim() || rest}`;
    } catch {
      return trimmed;
    }
  }

  // 4. General translation
  try {
    const trans = await translateFn(trimmed, sourceLang, targetLang);
    return trans.trim() || trimmed;
  } catch {
    return trimmed;
  }
}
