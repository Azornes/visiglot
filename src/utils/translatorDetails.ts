import type { DynamicExtensionInfo } from '../types';
import { SUPPORTED_APP_LANGUAGES } from './languages.ts';

export interface TranslatorLanguageItem {
  code: string;
  name: string;
  flag: string;
}

export interface TranslatorEngineInfo {
  id: string;
  name: string;
  category: 'web_free' | 'api_key' | 'llm' | 'offline' | 'plugin' | 'disabled';
  categoryLabel: string;
  badge: string;
  badgeType: 'dll' | 'free' | 'api' | 'offline' | 'dynamic' | 'default';
  specializationBadge?: string;
  description: string;
  languagesCount: string;
  supportsAutoDetect: boolean;
  supportedLanguages: TranslatorLanguageItem[];
  extraLanguagesNote?: string;
  highlights: string[];
  requirements: string;
  requiresApiKey: boolean;
  proTip?: string;
}

// Helpers to get language items
const lang = (code: string, flag: string, name: string): TranslatorLanguageItem => ({ code, flag, name });

const PL = lang('pl', '🇵🇱', 'Polski');
const EN = lang('en', '🇬🇧', 'Angielski');
const ZH = lang('zh', '🇨🇳', 'Chiński');
const JA = lang('ja', '🇯🇵', 'Japoński');
const KO = lang('ko', '🇰🇷', 'Koreański');
const DE = lang('de', '🇩🇪', 'Niemiecki');
const FR = lang('fr', '🇫🇷', 'Francuski');
const ES = lang('es', '🇪🇸', 'Hiszpański');
const IT = lang('it', '🇮🇹', 'Włoski');
const RU = lang('ru', '🇷🇺', 'Rosyjski');
const UK = lang('uk', '🇺🇦', 'Ukraiński');
const PT = lang('pt', '🇵🇹', 'Portugalski');
const CS = lang('cs', '🇨🇿', 'Czeski');
const NL = lang('nl', '🇳🇱', 'Holenderski');
const TR = lang('tr', '🇹🇷', 'Turecki');
const SV = lang('sv', '🇸🇪', 'Szwedzki');
const AR = lang('ar', '🇸🇦', 'Arabski');
const HI = lang('hi', '🇮🇳', 'Hindi');
const VI = lang('vi', '🇻🇳', 'Wietnamski');
const TH = lang('th', '🇹🇭', 'Tajski');
const ID = lang('id', '🇮🇩', 'Indonezyjski');
const ET = lang('et', '🇪🇪', 'Estoński');
const LV = lang('lv', '🇱🇻', 'Łotewski');
const LT = lang('lt', '🇱🇹', 'Litewski');
const FI = lang('fi', '🇫🇮', 'Fiński');
const NO = lang('no', '🇳🇴', 'Norweski');
const HU = lang('hu', '🇭🇺', 'Węgierski');
const RO = lang('ro', '🇷🇴', 'Rumuński');
const HE = lang('he', '🇮🇱', 'Hebrajski');

const STANDARD_GLOBAL_LANGS: TranslatorLanguageItem[] = [
  PL, EN, ZH, JA, KO, DE, FR, ES, IT, RU, UK, PT, CS, NL, TR, AR, HI, SV,
];

// Curated dictionary of translator engine metadata
const TRANSLATOR_CATALOG: Record<string, Partial<TranslatorEngineInfo>> = {
  // Built-in & DLL engines
  googlefree: {
    id: 'GoogleFree',
    name: 'Google Translate',
    category: 'web_free',
    categoryLabel: 'Darmowy Web (Bez Klucza API)',
    badge: 'DARMOWY .DLL',
    badgeType: 'dll',
    specializationBadge: 'Ultra-szybki',
    description: 'Darmowy oficjalny endpoint webowy Google Translate. Najpopularniejszy tłumacz świata o błyskawicznym czasie odpowiedzi.',
    languagesCount: '130+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: '+ ponad 110 kolejnych języków świata z pełną automatyczną detekcją',
    highlights: [
      'Błyskawiczny czas odpowiedzi (często < 80 ms) — idealny do tłumaczeń na żywo',
      'Zero opłat, brak limitów konta i brak konieczności rejestracji',
      'Precyzyjne automatyczne wykrywanie języka źródłowego (Auto)',
      'Najszersza baza słownictwa i uniwersalność dla dowolnego tekstu',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Najlepszy uniwersalny wybór do natychmiastowego tłumaczenia tekstu z gier, komiksów i stron.',
  },
  google: {
    id: 'google',
    name: 'Google Translate',
    category: 'web_free',
    categoryLabel: 'Darmowy Web (Bez Klucza API)',
    badge: 'DARMOWY .DLL',
    badgeType: 'dll',
    specializationBadge: 'Ultra-szybki',
    description: 'Darmowy oficjalny endpoint webowy Google Translate. Najpopularniejszy tłumacz świata o błyskawicznym czasie odpowiedzi.',
    languagesCount: '130+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: '+ ponad 110 kolejnych języków świata z pełną automatyczną detekcją',
    highlights: [
      'Błyskawiczny czas odpowiedzi (często < 80 ms) — idealny do tłumaczeń na żywo',
      'Zero opłat, brak limitów konta i brak konieczności rejestracji',
      'Precyzyjne automatyczne wykrywanie języka źródłowego (Auto)',
      'Najszersza baza słownictwa i uniwersalność dla dowolnego tekstu',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Najlepszy uniwersalny wybór do natychmiastowego tłumaczenia tekstu z gier, komiksów i stron.',
  },
  deepl: {
    id: 'DeepL',
    name: 'DeepL API',
    category: 'api_key',
    categoryLabel: 'Oficjalne API (Wymaga Klucza)',
    badge: 'OFICJALNE API .DLL',
    badgeType: 'api',
    specializationBadge: 'Najwyższa Jakość',
    description: 'Wiodący na świecie neuronowy silnik translacji DeepL. Zapewnia naturalnie brzmiące tłumaczenia zachowujące kontekst i styl.',
    languagesCount: '32 języki',
    supportsAutoDetect: true,
    supportedLanguages: [PL, EN, DE, FR, ES, IT, PT, NL, RU, UK, CS, SV, ZH, JA, KO, AR, TR],
    extraLanguagesNote: '+ pozostałe języki europejskie, w tym odmiany regionalne (EN-US/GB, PT-PT/BR)',
    highlights: [
      'Bezkonkurencyjna jakość gramatyczna i stylistyczna dla języków europejskich',
      'Naturalnie brzmiące idiomy, związki frazeologiczne i metafory',
      'Obsługa tonu formalnego i nieformalnego wypowiedzi',
      'Oficjalne stabilne API REST o wysokiej niezawodności',
    ],
    requirements: 'Wymaga darmowego klucza DeepL API Free (500 tys. znaków/miesiąc) lub Pro',
    requiresApiKey: true,
    proTip: 'Niezastąpiony do dialogów fabularnych, napisów filmowych i literatury.',
  },
  grok: {
    id: 'Grok',
    name: 'Grok API (x.ai)',
    category: 'api_key',
    categoryLabel: 'Oficjalne API (Wymaga Klucza)',
    badge: 'API KEY .DLL',
    badgeType: 'api',
    specializationBadge: 'Inteligentny LLM',
    description: 'Zaawansowany model językowy xAI. Znakomicie rozumie skomplikowany kontekst kulturowy, gry słowne i slang.',
    languagesCount: 'Wielojęzyczny (Dowolny)',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Wspiera dowolne języki świata rozumiane przez model Grok',
    highlights: [
      'Wysoka inteligencja językowa nowoczesnego modelu LLM od xAI',
      'Świetne radzenie sobie ze slangiem, sarkazmem i humorem dialogowym',
      'Precyzyjne zachowywanie formatowania, znaczników i linii',
    ],
    requirements: 'Wymaga skonfigurowanego klucza API w x.ai Console',
    requiresApiKey: true,
    proTip: 'Świetny do gier RPG, żargonu internetowego i trudnych dialogów komediowych.',
  },
  grokweb: {
    id: 'GrokWeb',
    name: 'Grok Web (Darmowy CDP)',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM)',
    badge: 'WEB CDP',
    badgeType: 'dynamic',
    specializationBadge: 'Darmowy AI',
    description: 'Darmowa automatyzacja Grok.com przez przeglądarkę bez opłat za tokeny i bez klucza API.',
    languagesCount: 'Wielojęzyczny (Dowolny)',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Wspiera dowolny język obsługiwany przez interfejs Grok.com',
    highlights: [
      '100% bezpłatny dostęp do modeli Grok bez opłat za tokeny API',
      'Nie wymaga karty płatniczej ani subskrypcji deweloperskiej',
      'Łączy się automatycznie z Twoją przeglądarką przez protokół CDP',
    ],
    requirements: 'Wymaga uruchomionej przeglądarki z aktywną sesją na grok.com',
    requiresApiKey: false,
    proTip: 'Idealny, gdy chcesz mieć potęgę AI bez ponoszenia kosztów za API.',
  },
  customllm: {
    id: 'CustomLLM',
    name: 'OpenAI & Custom LLM',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM & Offline)',
    badge: 'AI / LLM .DLL',
    badgeType: 'offline',
    specializationBadge: '100% Offline / Cloud',
    description: 'Wspiera lokalne modele Ollama i LM Studio (100% prywatności offline) oraz chmurę OpenAI (GPT-4o), Anthropic Claude i OpenRouter.',
    languagesCount: 'Uniwersalny (Wszystkie)',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Dowolne języki świata obsługiwane przez załadowany model LLM',
    highlights: [
      '100% prywatności przy lokalnym Ollama / LM Studio (zero danych wychodzi w sieć)',
      'Możliwość użycia dedykowanych promptów (Anime, Donghua, Literal, General)',
      'Obsługa glosariusza pojęć i stałych nazw własnych postaci',
      'Wsparcie dla najpotężniejszych modeli chmurowych (GPT-4o, Claude 3.5 Sonnet)',
    ],
    requirements: 'Lokalny serwer Ollama/LM Studio lub klucz OpenAI/OpenRouter',
    requiresApiKey: false,
    proTip: 'Najlepszy wybór do czytania japońskich nowel, chińskich manhua oraz pełnej prywatności offline.',
  },
  custom_llm: {
    id: 'CustomLLM',
    name: 'OpenAI & Custom LLM',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM & Offline)',
    badge: 'AI / LLM .DLL',
    badgeType: 'offline',
    specializationBadge: '100% Offline / Cloud',
    description: 'Wspiera lokalne modele Ollama i LM Studio (100% prywatności offline) oraz chmurę OpenAI (GPT-4o), Anthropic Claude i OpenRouter.',
    languagesCount: 'Uniwersalny (Wszystkie)',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Dowolne języki świata obsługiwane przez załadowany model LLM',
    highlights: [
      '100% prywatności przy lokalnym Ollama / LM Studio (zero danych wychodzi w sieć)',
      'Możliwość użycia dedykowanych promptów (Anime, Donghua, Literal, General)',
      'Obsługa glosariusza pojęć i stałych nazw własnych postaci',
      'Wsparcie dla najpotężniejszych modeli chmurowych (GPT-4o, Claude 3.5 Sonnet)',
    ],
    requirements: 'Lokalny serwer Ollama/LM Studio lub klucz OpenAI/OpenRouter',
    requiresApiKey: false,
    proTip: 'Najlepszy wybór do czytania japońskich nowel, chińskich manhua oraz pełnej prywatności offline.',
  },
  multi: {
    id: 'Multi',
    name: 'Multi-Translators Pool',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM & Offline)',
    badge: 'PULA AGREGATOR',
    badgeType: 'default',
    specializationBadge: 'Niezawodny Fallback',
    description: 'Agregator kaskadowy. Automatycznie przełącza na kolejny silnik w razie błędu sieci lub limitu zapytań.',
    languagesCount: 'Wielojęzyczny',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: 'Języki zależne od aktywnych silników w puli',
    highlights: [
      'Maksymalna stabilność — tłumacz nigdy nie zatrzyma pracy przy błędzie jednego serwera',
      'Równoległe lub sekwencyjne odpytywanie wielu źródeł',
      'Świetne do maratonów czytania i długich sesji',
    ],
    requirements: 'Korzysta z aktywnych darmowych i skonfigurowanych translatorów',
    requiresApiKey: false,
    proTip: 'Wybierz, gdy zależy Ci na 100% stabilności bez przerw na błędy sieci.',
  },

  // Dynamic Scrapers & Specialized Translators
  papago: {
    id: 'papago',
    name: 'Naver Papago',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Król Japoński / Koreański',
    description: 'Stworzony przez koreańskiego giganta Naver. Uważany za najlepszy na świecie silnik dla języka japońskiego i koreańskiego.',
    languagesCount: '16 języków (Wysoka specjalizacja)',
    supportsAutoDetect: true,
    supportedLanguages: [KO, JA, ZH, EN, PL, ES, FR, VI, TH, ID, RU, DE, IT],
    highlights: [
      'Bezkonkurencyjna jakość dla par Japoński → Polski/Angielski oraz Koreański → Polski',
      'Genialnie oddaje formy honoryfikatywne (keigo), okrzyki bitewne z mangi i slang',
      'Automatyczne pobieranie sesji web bez konieczności podawania klucza API',
      'Błyskawiczny czas odpowiedzi',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Absolutny numer 1 do czytania Mangi, Manhwy oraz oglądania japońskich Anime.',
  },
  transmart: {
    id: 'transmart',
    name: 'Tencent TranSmart',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Donghua & Xianxia Master',
    description: 'Zaawansowany neuronowy system tłumaczeń Tencent AI Lab. Wyspecjalizowany w terminologii chińskiej i kultywacji.',
    languagesCount: '16+ języków',
    supportsAutoDetect: true,
    supportedLanguages: [ZH, EN, PL, JA, KO, FR, ES, DE, RU],
    highlights: [
      'Niezrównany w terminologii kultywacji (xianxia, wuxia, donghua, dantian, qi)',
      'Doskonale tłumaczy 4-znakowe przysłowia chińskie (chengyu)',
      'Nie gubi podmiotu w złożonych zdaniach chińskich',
      'Darmowy endpoint webowy bez rejestracji',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Najlepszy darmowy wybór do chińskich komiksów (Manhua) i animacji (Donghua).',
  },
  bing: {
    id: 'bing',
    name: 'Bing Translator',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Microsoft Neural',
    description: 'Oficjalny silnik translacji neuronowej Microsoft Translator z automatycznym pobieraniem tokenów sesyjnych.',
    languagesCount: '100+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    extraLanguagesNote: '+ ponad 80 kolejnych języków świata',
    highlights: [
      'Oficjalna sieć neuronowa Microsoftu o wysokiej precyzji gramatycznej',
      'Dynamiczne generowanie bezpiecznych tokenów sesyjnych — wysoka stabilność',
      'Świetny w słownictwie technicznym, grach i interfejsach oprogramowania',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Znakomita alternatywa dla Google Translate o nieco innym, bardziej stonowanym stylu zdań.',
  },
  caiyun: {
    id: 'caiyun',
    name: 'Caiyun (ColorfulClouds)',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Web Novels & Manhua',
    description: 'Wyspecjalizowany neuronowy silnik tłumaczeń popularny wśród czytelników azjatyckich nowel i manhua.',
    languagesCount: 'Chiński, Angielski, Japoński, Polski',
    supportsAutoDetect: true,
    supportedLanguages: [ZH, EN, JA, PL],
    highlights: [
      'Kultowy silnik w społeczności tłumaczy chińskich web novel',
      'Zoptymalizowany pod kątem dynamicznych dialogów i języka potocznego',
      'Bardzo dobrze zachowuje imiona postaci i relacje rodzinne',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Wyspecjalizowany pod czytanie chińskich nowel w tandemie ZH → EN / PL.',
  },
  cambridge: {
    id: 'cambridge',
    name: 'Cambridge Dictionary',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Słownik Akademicki',
    description: 'Oficjalny słownik definicyjny i translacyjny Cambridge University (angielski -> polski i inne języki).',
    languagesCount: '12 języków',
    supportsAutoDetect: false,
    supportedLanguages: [EN, PL, ZH, ES, FR, DE, IT, JA, KO, RU],
    highlights: [
      'Autentyczne definicje akademickie z Cambridge University Press',
      'Precyzyjnie dobrane odpowiedniki zamiast luźnych domysłów maszynowych',
      'Idealny do nauki języka, sprawdzania trudnych słówek i definicji',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Świetny do sprawdzania pojedynczych trudnych wyrazów i terminologii w grach fabularnych.',
  },
  linguee: {
    id: 'linguee',
    name: 'Linguee Context',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Słownik Korpusowy',
    description: 'Dwujęzyczny słownik korpusowy Linguee. Pokazuje słowa i zwroty w autentycznych kontekstach przetłumaczonych tekstów.',
    languagesCount: '10 języków',
    supportsAutoDetect: false,
    supportedLanguages: [EN, PL, DE, FR, ES, IT, PT, RU, JA, ZH],
    highlights: [
      'Baza milionów profesjonalnie przetłumaczonych zdań dwujęzycznych',
      'Pozwala zobaczyć, jak dane słowo funkcjonuje w realnym kontekście',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Wybierz, gdy tłumacz maszynowy podaje dziwne znaczenie i chcesz zobaczyć przykłady użycia frazy.',
  },
  reverso: {
    id: 'reverso',
    name: 'Reverso Context',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Dialogi & Idiomy',
    description: 'Kontekstowy silnik tłumaczeń Reverso oparty o bazę napisów filmowych i literatury współczesnej.',
    languagesCount: '18 języków',
    supportsAutoDetect: false,
    supportedLanguages: [EN, PL, DE, FR, ES, IT, RU, ZH, JA, AR, NL, HE, PT, RO, TR, UK, SV],
    highlights: [
      'Niezrównany w tłumaczeniu idiomów, powiedzonek i slangu filmowego',
      'Zbudowany na bazie dialogów z filmów i seriali',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Świetny do dialogów potocznych i gier z ciętym językiem.',
  },
  pons: {
    id: 'pons',
    name: 'PONS Translator',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Europejski Słownik',
    description: 'Renomowany europejski słownik i tłumacz kontekstowy wydawnictwa PONS.',
    languagesCount: '8 języków',
    supportsAutoDetect: false,
    supportedLanguages: [PL, EN, DE, FR, ES, IT, RU],
    highlights: [
      'Wyjątkowo wysoka dokładność dla par PL-DE, PL-EN i języków romańskich',
      'Drobiazgowa redakcja leksykograficzna',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Polecany do gier w języku niemieckim i francuskim.',
  },
  tartunlp: {
    id: 'tartunlp',
    name: 'TartuNLP (Nordic & Baltic)',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Kraje Bałtyckie & Nordyckie',
    description: 'Neuronowy tłumacz Uniwersytetu w Tartu. Specjalizuje się w językach bałtyckich i nordyckich.',
    languagesCount: '12 języków',
    supportsAutoDetect: false,
    supportedLanguages: [ET, LV, LT, FI, EN, DE, RU, UK, NO, HU, SV],
    highlights: [
      'Wyższa dokładność niż Google w estońskim, fińskim, łotewskim i litewskim',
      'Model akademicki opracowany dla języków ugrofińskich',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Najlepszy silnik do gier i tekstów w języku fińskim, estońskim i łotewskim.',
  },
  qcri: {
    id: 'qcri',
    name: 'QCRI Arabic MT',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Język Arabski (Archiwalny)',
    description: 'Archiwalny instytut translacji neuronowej Qatar Computing Research Institute. Uwaga: oficjalny endpoint mt.qcri.org został wyłączony przez instytut.',
    languagesCount: 'Arabski, Angielski (Serwer offline)',
    supportsAutoDetect: false,
    supportedLanguages: [AR, EN],
    highlights: [
      'Dawny autorytet naukowy w dialektach arabskich i Modern Standard Arabic',
      'Status: serwer API mt.qcri.org zlikwidowany (brak rekordu DNS NXDOMAIN)',
    ],
    requirements: 'Wyłączony (serwer mt.qcri.org nie istnieje)',
    requiresApiKey: false,
    proTip: 'Wtyczka archiwalna — serwis mt.qcri.org został zlikwidowany przez HBKU/QCRI.',
  },
  modernmt: {
    id: 'modernmt',
    name: 'ModernMT',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Adaptacyjny MT',
    description: 'Wiodący neuronowy silnik tłumaczeniowy ModernMT z dynamiczną weryfikacją podpisu.',
    languagesCount: '200+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Bardzo szeroka baza par językowych (>200 języków)',
      'Nowoczesna sieć neuronowa z dynamiczną adaptacją kontekstu',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Wszechstronny tłumacz z czystym, profesjonalnym stylem.',
  },
  lingvanex: {
    id: 'lingvanex',
    name: 'Lingvanex',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Szybki Neuronowy',
    description: 'Zaawansowany neuronowy tłumacz Lingvanex z dynamicznym pobieraniem tokenu sesji.',
    languagesCount: '109 języków',
    supportsAutoDetect: true,
    supportedLanguages: [PL, EN, DE, FR, ES, IT, RU, UK, JA, KO, ZH, PT, CS, NL, SV, TR, AR],
    highlights: [
      'Błyskawiczne pobieranie tokenu sesji i stabilny endpoint webowy',
      'Dobra dokładność w językach słowiańskich i germańskich',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Świetny zamiennik Google Translate.',
  },
  systran: {
    id: 'systran',
    name: 'SYSTRAN',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Przemysłowy / Tech',
    description: 'Profesjonalny silnik neuronowy SYSTRAN z automatycznym uwierzytelnianiem sesji OIDC.',
    languagesCount: '130+ par',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Legendarny pionier tłumaczeń maszynowych',
      'Wysoka dokładność terminologii technicznej i naukowej',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Doskonały do instrukcji, opisów technicznych i gier sci-fi.',
  },
  lara: {
    id: 'lara',
    name: 'Lara Translate',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Wierne Tłumaczenie',
    description: 'Nowoczesny, szybki silnik neuronowy Lara Translate z wiernym stylem tłumaczenia.',
    languagesCount: '50+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Wierne oddanie struktury zdań złożonych',
      'Krótki czas oczekiwania na odpowiedź',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Wybierz, gdy inne translatory zbytnio parafrazują tekst.',
  },
  xunjie: {
    id: 'xunjie',
    name: 'Xunjie Fanyi',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Chiński & Azjatycki',
    description: 'Szybki silnik OCR i tłumaczeń Xunjie Fanyi z podpisem kryptograficznym.',
    languagesCount: '16+ języków',
    supportsAutoDetect: true,
    supportedLanguages: [ZH, EN, PL, DE, FR, ES, IT, JA, KO, RU, PT, VI, TH, AR],
    highlights: [
      'Wysoka spójność ze znakami chińskimi uproszczonymi i tradycyjnymi',
      'Szybki chiński serwer brzegowy',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Dobry do chińskich gier i interfejsów.',
  },
  cloudtranslation: {
    id: 'cloudtranslation',
    name: 'CloudTranslation',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Wielodomenowy',
    description: 'Profesjonalny wielodomenowy silnik tłumaczeń CloudTranslation.',
    languagesCount: '16+ języków',
    supportsAutoDetect: true,
    supportedLanguages: [ZH, EN, PL, DE, FR, ES, IT, JA, KO, RU, PT, AR, VI, TH],
    highlights: [
      'Dobre wyważenie stylu między językami europejskimi a azjatyckimi',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
  },
  mymemory: {
    id: 'mymemory',
    name: 'MyMemory Translated',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Ludzkie Tłumaczenia',
    description: 'Darmowe otwarte API pamięci tłumaczeniowej MyMemory — największa baza zdań przetłumaczonych przez ludzi.',
    languagesCount: '100+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Zawiera miliony autentycznych tłumaczeń z archiwów Unii Europejskiej i ONZ',
      'Często trafia na idealne gotowe tłumaczenia całych fraz',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Świetny w dokumentach, oficjalnych komunikatach i grach fabularnych.',
  },
  lingva: {
    id: 'lingva',
    name: 'Lingva Translate',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Otwarty Proxy',
    description: 'Otwarty serwer proxy tłumaczeń Lingva (bezpłatny, bez logowania i bez śledzenia użytkownika).',
    languagesCount: '130+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Darmowy proxy do bazy Google Translate bez cookies i telemetrii',
      'Wysoka ochrona prywatności',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Wybierz, jeśli cenisz prywatność, ale lubisz jakość Google Translate.',
  },
  translatecom: {
    id: 'translatecom',
    name: 'Translate.com',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Web Portal',
    description: 'Szybki webowy silnik Translate.com z automatycznym wykrywaniem języka źródłowego.',
    languagesCount: '90+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Szybkie przetwarzanie krótkich zapytań',
      'Automatyczne rozpoznawanie języka',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
  },
  baidu: {
    id: 'baidu',
    name: 'Baidu Fanyi',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Chiński Gigant',
    description: 'Największy chiński silnik translacji neuronowej Baidu (odpowiednik Google Translate w Chinach).',
    languagesCount: '12+ języków',
    supportsAutoDetect: true,
    supportedLanguages: [ZH, EN, PL, JA, KO, FR, ES, RU, DE, IT],
    highlights: [
      'Największa baza korpusowa języka chińskiego na świecie',
      'Znakomite tłumaczenie idiomów i pojęć kulturowych',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Niezbędny do chińskich gier i literatury.',
  },
  sogou: {
    id: 'sogou',
    name: 'Sogou Fanyi',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Tencent Sogou',
    description: 'Chiński silnik tłumaczeń Tencent Sogou Fanyi z dynamicznymi ciasteczkami sesyjnymi i podpisem MD5.',
    languagesCount: '11 języków',
    supportsAutoDetect: true,
    supportedLanguages: [ZH, EN, PL, JA, KO, FR, DE, ES, RU, IT],
    highlights: [
      'Wysoka płynność stylu w parze Chiński → Angielski / Polski',
      'Pochodzi z ekosystemu Tencent',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
  },
  alibaba: {
    id: 'alibaba',
    name: 'Alibaba Translate',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'E-Commerce & Tech',
    description: 'Silnik tłumaczeń e-commerce i dokumentacji wielojęzycznej grupy Alibaba.',
    languagesCount: '100+ języków',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Świetny w opisach przedmiotów, ekwipunku w grach i nazwach materiałów',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Polecany do gier MMO i RPG z bogatym systemem przedmiotów.',
  },
  volcengine: {
    id: 'volcengine',
    name: 'ByteDance Volcano',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'ByteDance / TikTok',
    description: 'Nowoczesny silnik neuronowy ByteDance (twórców TikToka).',
    languagesCount: '50+ języków',
    supportsAutoDetect: true,
    supportedLanguages: [ZH, EN, PL, JA, KO, FR, ES, DE, RU],
    highlights: [
      'Nowatorskie podejście do slangu internetowego i młodzieżowego',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
  },
  youdao: {
    id: 'youdao',
    name: 'NetEase Youdao',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Słownik & Gry',
    description: 'Popularny silnik słownikowo-translacyjny NetEase Youdao (od wydawcy popularnych gier).',
    languagesCount: '11 języków',
    supportsAutoDetect: true,
    supportedLanguages: [ZH, EN, PL, JA, KO, FR, ES, RU, DE],
    highlights: [
      'Bardzo popularny w środowisku graczy i fanów anime w Azji',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
  },
  yandex: {
    id: 'yandex',
    name: 'Yandex Translate',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS V1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Cyrylica & Wschód',
    description: 'Publiczny widget tłumaczeń Yandex z automatycznym pobieraniem tokenu sesji SID.',
    languagesCount: '100+ języków',
    supportsAutoDetect: true,
    supportedLanguages: [RU, UK, PL, EN, DE, FR, ES, CS, TR, AR],
    highlights: [
      'Najwyższa jakość dla języków słowiańskich, cyrylicy i Europy Wschodniej',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Najlepszy do gier tworzonych w Europie Wschodniej i rosyjskojęzycznych forów.',
  },
  duckduckgo: {
    id: 'duckduckgo',
    name: 'DuckDuckGo LLM (Free)',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM)',
    badge: 'DARMOWE AI',
    badgeType: 'dynamic',
    specializationBadge: 'Bez Klucza & Prywatny',
    description: 'Darmowe tłumaczenia oparte o modele językowe LLM przez interfejs DuckDuckGo Chat (bez klucza API).',
    languagesCount: 'Wielojęzyczny',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Całkowicie darmowy model LLM bez limitów zapytań i bez rejestracji',
      'Płynne zdania generowane przez model sztucznej inteligencji',
    ],
    requirements: 'Darmowy (brak klucza API)',
    requiresApiKey: false,
    proTip: 'Doskonałe darmowe AI, gdy chcesz mieć naturalny styl wypowiedzi.',
  },
  libretranslate: {
    id: 'libretranslate',
    name: 'LibreTranslate',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'OPEN SOURCE',
    badgeType: 'dynamic',
    specializationBadge: 'Wolne Oprogramowanie',
    description: 'Wolny, otwartoźródłowy silnik LibreTranslate (obsługuje instancje publiczne oraz self-hosted na localhost).',
    languagesCount: '30+ języków',
    supportsAutoDetect: true,
    supportedLanguages: [PL, EN, DE, FR, ES, IT, RU, ZH, JA, AR, PT],
    highlights: [
      '100% wolne i otwarte oprogramowanie',
      'Możliwość uruchomienia własnego serwera na localhost',
    ],
    requirements: 'Darmowy (instancja publiczna lub lokalna)',
    requiresApiKey: false,
  },
  gemini: {
    id: 'gemini',
    name: 'Google Gemini REST',
    category: 'api_key',
    categoryLabel: 'Oficjalne API (Wymaga Klucza)',
    badge: 'API KEY',
    badgeType: 'api',
    specializationBadge: 'Google AI',
    description: 'Natywny tłumacz Google Gemini API (używa oficjalnego endpointu generateContent).',
    languagesCount: 'Wielojęzyczny (Dowolny)',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Potężny model Google Gemini z głębokim rozumieniem kontekstu',
      'Darmowy limit w Google AI Studio dla deweloperów',
    ],
    requirements: 'Wymaga klucza Google Gemini API z Google AI Studio',
    requiresApiKey: true,
  },
  itranslate: {
    id: 'itranslate',
    name: 'iTranslate',
    category: 'web_free',
    categoryLabel: 'Darmowe Silniki Web (Bez Klucza API)',
    badge: 'JS v1.0.0',
    badgeType: 'dynamic',
    specializationBadge: 'Popularny Mobile',
    description: 'Popularny europejski silnik tłumaczeń iTranslate z wielojęzycznym słownikiem.',
    languagesCount: '15+ języków',
    supportsAutoDetect: true,
    supportedLanguages: [EN, PL, DE, FR, ES, IT, JA, KO, RU, PT, UK, ZH],
    highlights: [
      'Wysoka dokładność europejskiego korpusu językowego',
    ],
    requirements: 'Darmowy (publiczny token webowy)',
    requiresApiKey: false,
  },
  niutrans: {
    id: 'niutrans',
    name: 'NiuTrans',
    category: 'api_key',
    categoryLabel: 'Oficjalne API (Wymaga Klucza)',
    badge: 'API KEY',
    badgeType: 'api',
    specializationBadge: '300+ Par Językowych',
    description: 'Wielojęzyczny neuronowy silnik tłumaczeń Northeastern University (ponad 300 par językowych).',
    languagesCount: '300+ par językowych',
    supportsAutoDetect: true,
    supportedLanguages: [ZH, EN, PL, JA, KO, DE, FR, ES, RU],
    highlights: [
      'Olbrzymia liczba rzadkich dialektów i języków mniejszościowych Azji',
    ],
    requirements: 'Wymaga klucza API NiuTrans',
    requiresApiKey: true,
  },
  fallback: {
    id: 'fallback',
    name: 'Smart Fallback Pool',
    category: 'llm',
    categoryLabel: 'Sztuczna Inteligencja (LLM & Offline)',
    badge: 'KASKADA',
    badgeType: 'default',
    specializationBadge: 'Inteligentny Fallback',
    description: 'Inteligentny kaskadowy agregator tłumaczeń: automatycznie przełącza na kolejny silnik w razie błędu sieci.',
    languagesCount: 'Wielojęzyczny',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS,
    highlights: [
      'Gwarancja ciągłości tłumaczenia bez przestojów',
    ],
    requirements: 'Darmowy (używa dostępnych translatorów)',
    requiresApiKey: false,
  },
  disabled: {
    id: 'Disabled',
    name: 'Wyłączone (Tylko OCR)',
    category: 'disabled',
    categoryLabel: 'Wyłączone',
    badge: 'OCR ONLY',
    badgeType: 'default',
    specializationBadge: 'Tylko Rozpoznawanie',
    description: 'Wyłącza automatyczne tłumaczenie tekstu. Aplikacja rozpoznaje tekst z ekranu lub schowka bez zmiany języka.',
    languagesCount: 'Brak tłumaczenia',
    supportsAutoDetect: false,
    supportedLanguages: [],
    highlights: [
      'Pobiera oryginalny tekst bezpośrednio do edytora i schowka',
      'Zerowe zużycie transferu sieciowego i zasobów procesora',
    ],
    requirements: 'Brak wymagań',
    requiresApiKey: false,
    proTip: 'Wybierz, gdy chcesz wyłącznie skopiować japoński, chiński lub angielski tekst z ekranu.',
  },
};

/**
 * Normalizes any translator ID (stripping dynamic: and plugin: prefixes)
 */
export function normalizeTranslatorId(id: string): string {
  return id.trim().toLowerCase().replace(/^dynamic:/, '').replace(/^plugin:/, '');
}

/**
 * Returns comprehensive structured info for a translator by ID.
 * Supports built-in engines, known dynamic scrapers, and dynamic plugins.
 */
export function getTranslatorInfo(id: string, extInfo?: DynamicExtensionInfo): TranslatorEngineInfo {
  const normId = normalizeTranslatorId(id);
  const catalogEntry = TRANSLATOR_CATALOG[normId];

  if (catalogEntry) {
    return {
      id,
      name: catalogEntry.name || id,
      category: catalogEntry.category || 'web_free',
      categoryLabel: catalogEntry.categoryLabel || 'Darmowy Silnik Web',
      badge: catalogEntry.badge || 'DARMOWY',
      badgeType: catalogEntry.badgeType || 'free',
      specializationBadge: catalogEntry.specializationBadge,
      description: catalogEntry.description || 'Silnik translacji neuronowej',
      languagesCount: catalogEntry.languagesCount || 'Wielojęzyczny',
      supportsAutoDetect: catalogEntry.supportsAutoDetect ?? true,
      supportedLanguages: catalogEntry.supportedLanguages || STANDARD_GLOBAL_LANGS,
      extraLanguagesNote: catalogEntry.extraLanguagesNote,
      highlights: catalogEntry.highlights || [
        'Automatyczna translacja tekstu',
        'Wysoka stabilność i szybkość',
      ],
      requirements: catalogEntry.requirements || 'Darmowy',
      requiresApiKey: catalogEntry.requiresApiKey ?? false,
      proTip: catalogEntry.proTip,
    };
  }

  // Dynamic extension fallback if not explicitly in catalog
  if (extInfo) {
    const rawLangs = extInfo.supportedLanguages || [];
    const mappedLangs: TranslatorLanguageItem[] = rawLangs.length > 0
      ? rawLangs.map((c) => {
          const found = SUPPORTED_APP_LANGUAGES.find((l) => l.code.toLowerCase() === c.toLowerCase());
          return found
            ? { code: found.code, name: found.name, flag: found.flagEmoji }
            : { code: c.toUpperCase(), name: c.toUpperCase(), flag: '' };
        })
      : STANDARD_GLOBAL_LANGS.slice(0, 8);

    return {
      id,
      name: extInfo.name || id,
      category: 'web_free',
      categoryLabel: 'Dynamiczny Skrypt QuickJS',
      badge: `JS v${extInfo.version || '1.0'}`,
      badgeType: 'dynamic',
      specializationBadge: 'Wtyczka Społeczności',
      description: extInfo.description || 'Dynamiczna wtyczka tłumaczeniowa QuickJS ładowana w czasie rzeczywistym.',
      languagesCount: rawLangs.length > 0 ? `${rawLangs.length} języków` : 'Wielojęzyczny',
      supportsAutoDetect: true,
      supportedLanguages: mappedLangs,
      highlights: [
        `Wersja wtyczki: v${extInfo.version || '1.0.0'}`,
        extInfo.author ? `Autor: ${extInfo.author}` : 'Otwarta wtyczka QuickJS',
        'Działa w bezpiecznym środowisku sandbox bez rekompilacji aplikacji',
      ],
      requirements: 'Darmowy skrypt QuickJS',
      requiresApiKey: false,
    };
  }

  // Generic fallback for unknown external plugins
  const isPlugin = id.startsWith('plugin:');
  return {
    id,
    name: id.replace(/^plugin:/, ''),
    category: isPlugin ? 'plugin' : 'web_free',
    categoryLabel: isPlugin ? 'Zewnętrzna Wtyczka C-ABI' : 'Silnik Tłumaczenia',
    badge: isPlugin ? '.DLL' : 'MODUŁ',
    badgeType: isPlugin ? 'dll' : 'default',
    specializationBadge: 'Zewnętrzny Moduł',
    description: 'Zewnętrzny moduł tłumaczący Visiglot.',
    languagesCount: 'Wielojęzyczny',
    supportsAutoDetect: true,
    supportedLanguages: STANDARD_GLOBAL_LANGS.slice(0, 10),
    highlights: [
      'Wielojęzyczna translacja tekstu',
      'Natywny moduł C-ABI ładowany dynamicznie z folderu plugins/',
    ],
    requirements: 'Zależne od wtyczki',
    requiresApiKey: false,
  };
}
