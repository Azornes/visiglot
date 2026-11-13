import type { OcrEngineBenchmarkProfile, TranslatorEngineBenchmarkProfile } from './benchmarkEngine.ts';

export interface BundledDynamicTranslatorMeta {
  id: string;
  name: string;
  category: TranslatorEngineBenchmarkProfile['category'];
  role?: 'translator' | 'dictionary';
  badge: string;
  specialization: string;
  defaultPendingReason: string;
  bestFor: string[];
  weaknesses: string[];
}

export interface BundledDynamicOcrMeta {
  id: string;
  name: string;
  category: OcrEngineBenchmarkProfile['category'];
  badge: string;
  vramOrDiskMb: number;
  supportsWordBoxes: boolean;
  defaultPendingReason: string;
  bestFor: string[];
  weaknesses: string[];
}

/**
 * Fallback catalog of all bundled QuickJS dynamic translators from `extensions/translators/`.
 * Guarantees all dynamic translators appear immediately on load (and in browser/offline modes)
 * even before runtime IPC (`get_dynamic_translators`) resolves. Live manifests returned by
 * `registerDynamicExtensionMetadata` still overlay and extend this list seamlessly.
 */
export const BUNDLED_DYNAMIC_TRANSLATORS_META: BundledDynamicTranslatorMeta[] = [
  {
    id: 'alibaba',
    name: 'Alibaba Translate',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'E-Commerce & Tech',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Nazwy przedmiotów i statystyk'],
    weaknesses: ['Blokada WAF dla IP centrum danych — przetestuj na swoim PC'],
  },
  {
    id: 'baidu',
    name: 'Baidu Fanyi',
    category: 'api_key',
    badge: 'JS v1.0.0',
    specialization: 'Chiński Gigant',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Chmurowy silnik tłumaczeń dla języka chińskiego (Hanzi)'],
    weaknesses: ['Wymaga klucza API Baidu Fanyi'],
  },
  {
    id: 'bing',
    name: 'Bing Translator',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Microsoft Neural',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: [
      'Przetestowany na żywo (23/24 próbki): znakomite słownictwo w grach RPG, logach IT i zwięzły HUD („LISTA ŻYCZEŃ NA STEAM”)',
      '100% zachowania znaczników ASS (1. {\\an8}, 2. {\\i1}, 3. {\\an2})',
    ],
    weaknesses: ['Wymaga sesyjnych ciasteczek Bing i odrzucił 1 z 24 próbek kodem 400'],
  },
  {
    id: 'caiyun',
    name: 'Caiyun (ColorfulClouds)',
    category: 'api_key',
    badge: 'JS v1.0.0',
    specialization: 'Web Novels & Manhua',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Chińskie web novele i dialogi'],
    weaknesses: ['Wymaga aktualnego tokenu Caiyun lub własnego klucza'],
  },
  {
    id: 'cambridge',
    name: 'Cambridge Dictionary',
    category: 'web_free',
    role: 'dictionary',
    badge: 'JS v1.0.0',
    specialization: 'Słownik Akademicki',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Pojedyncze słowa, rzadkie terminy RPG, zwroty akademickie'],
    weaknesses: ['Nie nadaje się do długich zdań i całych dialogów filmowych'],
  },
  {
    id: 'cloudtranslation',
    name: 'CloudTranslation',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Wielodomenowy',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Przetestowany na żywo (7/24 próbek): zadziałał na krótkich zdaniach EN i ZH przed blokadą rate-limit'],
    weaknesses: [
      'Przetłumaczył „WISHLIST ON STEAM” dosłownie jako „WISHLIST na parze” oraz „元婴 (Nascent Soul)” jako „dziecko juana”',
      'Blokuje seryjne zapytania kodem 41005 i przekracza timeout na większości próbek',
    ],
  },
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo LLM (Free)',
    category: 'llm',
    badge: 'JS v1.0.0',
    specialization: 'Bez Klucza & Prywatny',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Darmowe tłumaczenie LLM bez klucza API na domowym łączu'],
    weaknesses: ['Blokuje połączenia z IP centrów danych'],
  },
  {
    id: 'fallback',
    name: 'Smart Fallback Pool',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Inteligentny Fallback',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: [
      'Przetestowany na żywo (24/24 próbki): 100% niezawodności we wszystkich 9 językach źródłowych',
      '100% zachowania tagów ASS {\\an8}, {\\i1}, kodów błędów IT (ECONNREFUSED) oraz etykiet przycisków',
    ],
    weaknesses: ['Na dłuższych zdaniach wielojęzycznych średnie opóźnienie wzrosło do ~911 ms'],
  },
  {
    id: 'gemini',
    name: 'Google Gemini REST',
    category: 'llm',
    badge: 'JS v1.0.0',
    specialization: 'Google AI',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: [
      'Złożone dialogi fabularne z gier RPG, slang młodzieżowy, manga',
      'Głębokie zrozumienie dwuznaczności, humoru i stylu wypowiedzi',
    ],
    weaknesses: ['Wymaga skonfigurowanego klucza API z Google AI Studio'],
  },
  {
    id: 'itranslate',
    name: 'iTranslate',
    category: 'api_key',
    badge: 'JS v1.0.0',
    specialization: 'Popularny Mobile',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Przetestowany na żywo (17/24 próbek): niski czas odpowiedzi (~363 ms) i poprawne tłumaczenie ostrzeżeń z RU/UK/DE'],
    weaknesses: [
      'Krytyczny błąd w napisach ASS: zamienia tag {\\an8} na ciąg ukośników, a „ambush” tłumaczy jako „kamienicy”!',
      'Dosłowne kalki w RPG oraz brak tłumaczenia wielkich liter „WISHLIST ON STEAM”',
    ],
  },
  {
    id: 'lara',
    name: 'Lara Translate',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Wierne Tłumaczenie',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: [
      'Przetestowany na żywo (24/24 próbki): niezwykle naturalna polszczyzna w RPG, mandze (tsundere/keigo) i manhwie',
      'Świetny przekład dialogów filmowych EN i FR',
      'Wzorcowa obsługa japońskiego, koreańskiego, ukraińskiego i arabskiego (RTL)',
    ],
    weaknesses: ['Nieco dłuższe rozwinięcie krótkich przycisków HUD („DODAJ DO LISTY ŻYCZEŃ NA STEAMIE”)'],
  },
  {
    id: 'libretranslate',
    name: 'LibreTranslate',
    category: 'api_key',
    badge: 'JS v1.0.0',
    specialization: 'Wolne Oprogramowanie',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Praca na własnym serwerze Docker / localhost'],
    weaknesses: ['Publiczne darmowe mirrory były niedostępne w trakcie testu'],
  },
  {
    id: 'linguee',
    name: 'Linguee Context',
    category: 'web_free',
    role: 'dictionary',
    badge: 'JS v1.0.0',
    specialization: 'Słownik Korpusowy',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Sprawdzanie idiomów, zwrotów wielowyrazowych i autentycznych zdań kontekstowych'],
    weaknesses: ['Zwraca pary zdań przykładowych zamiast bezpośredniego tłumaczenia całego tekstu'],
  },
  {
    id: 'lingva',
    name: 'Lingva Translate',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Otwarty Proxy',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Ochrona prywatności IP'],
    weaknesses: ['Zależność od dostępności publicznych instancji Lingva'],
  },
  {
    id: 'lingvanex',
    name: 'Lingvanex',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Szybki Neuronowy',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: [
      'Przetestowany na żywo (24/24 próbki): 100% skuteczności we wszystkich 24 zadaniach',
      'Poprawnie zachowuje tagi ASS {\\an8}, {\\i1} oraz terminologię RPG i Manhua',
    ],
    weaknesses: ['Umiarkowane opóźnienie (~434 ms)'],
  },
  {
    id: 'modernmt',
    name: 'ModernMT',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Adaptacyjny MT',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: [
      'Przetestowany na żywo (24/24 próbki): rewelacyjne opóźnienie (średnio 285 ms, p95 610 ms!)',
      'Świetnie tłumaczy terminologię kultywacji Xianxia, Murim oraz logi programistyczne IT',
      '100% zachowania znaczników {\\an8}, {\\i1} i naturalne skróty UI',
    ],
    weaknesses: ['W pojedynczych idiomach z mangi używa bardziej dosłownych zwrotów'],
  },
  {
    id: 'mymemory',
    name: 'MyMemory Translated',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Ludzkie Tłumaczenia',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Gotowe frazy z pamięci tłumaczeniowej UE/ONZ'],
    weaknesses: ['Blokada HTTP 403 dla IP serwerowego — przetestuj na swoim PC'],
  },
  {
    id: 'niutrans',
    name: 'NiuTrans',
    category: 'api_key',
    badge: 'JS v1.0.0',
    specialization: '300+ Par Językowych',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Język chiński i azjatycki'],
    weaknesses: ['Wymaga przetestowania na PC'],
  },
  {
    id: 'papago',
    name: 'Naver Papago',
    category: 'api_key',
    badge: 'JS v1.0.0',
    specialization: 'Król Japoński / Koreański',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Język koreański (Manhwa) i japoński (Manga)'],
    weaknesses: ['Wymaga przetestowania z domowego adresu IP na komputerze użytkownika'],
  },
  {
    id: 'pons',
    name: 'PONS Translator',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Europejski Słownik',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Gry w języku niemieckim, francuskim i hiszpańskim, idiomy europejskie'],
    weaknesses: ['Ograniczona baza dla języków wschodnioazjatyckich (CJK)'],
  },
  {
    id: 'reverso',
    name: 'Reverso Context',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Dialogi & Idiomy',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Napisy filmowe i potoczne powiedzonka'],
    weaknesses: ['Ochrona Cloudflare blokuje IP serwerowe — przetestuj na swoim PC'],
  },
  {
    id: 'sogou',
    name: 'Sogou Fanyi',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Tencent Sogou',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Język chiński'],
    weaknesses: ['Wymaga domowego IP na PC'],
  },
  {
    id: 'systran',
    name: 'SYSTRAN',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Przemysłowy / Tech',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Przetestowany na żywo (12/24 próbek): świetna jakość w parach Angielski/Niemiecki/Francuski -> Polski'],
    weaknesses: ['Darmowy profil demonstracyjny SYSTRAN nie posiada tras dla JA/ZH/KO/RU/UK/AR -> PL'],
  },
  {
    id: 'tartunlp',
    name: 'TartuNLP (Nordic & Baltic)',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Kraje Bałtyckie & Nordyckie',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Przetestowany na żywo (24/24 próbki): bardzo szybki akademicki serwer (~258 ms) i zachowuje tagi ASS'],
    weaknesses: ['Nie obsługuje języka polskiego jako docelowego — zwraca tłumaczenie po estońsku i gubi znaki CJK'],
  },
  {
    id: 'translatecom',
    name: 'Translate.com',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Web Portal',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: [
      'Przetestowany na żywo (20/24 próbek): niskie opóźnienie (~313 ms) i bardzo dobre tłumaczenie z japońskiego i chińskiego',
      'Poprawnie zachowuje terminologię Xianxia',
    ],
    weaknesses: ['W napisach ASS potrafi pominąć spację po numerze paczki, a przy szybkiej serii odrzucił 4 próbki'],
  },
  {
    id: 'transmart',
    name: 'Tencent TranSmart',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Donghua & Xianxia Master',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Chińskie komiksy Manhua i nowele Xianxia'],
    weaknesses: ['Niedostępny z IP centrum danych — przetestuj na swoim PC'],
  },
  {
    id: 'volcengine',
    name: 'ByteDance Volcano',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'ByteDance / TikTok',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Slang młodzieżowy i krótkie formy'],
    weaknesses: ['Wymaga przetestowania na komputerze użytkownika'],
  },
  {
    id: 'xunjie',
    name: 'Xunjie Fanyi',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Chiński & Azjatycki',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Przetestowany na żywo (24/24 próbki): 100% skuteczności na całym 24-próbkowym korpusie'],
    weaknesses: ['Wysokie średnie opóźnienie (~1449 ms, p95 2641 ms)'],
  },
  {
    id: 'yandex',
    name: 'Yandex Translate (Public)',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Cyrylica & Wschód',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Język rosyjski, ukraiński i języki słowiańskie'],
    weaknesses: ['Limit zapytań HTTP 429 dla IP serwerowego — przetestuj na swoim PC'],
  },
  {
    id: 'youdao',
    name: 'NetEase Youdao',
    category: 'web_free',
    badge: 'JS v1.0.0',
    specialization: 'Słownik & Gry',
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Terminologia gier mobilnych i RPG'],
    weaknesses: ['Wymaga przetestowania z domowego IP na PC'],
  },
];

export const BUNDLED_DYNAMIC_OCR_META: BundledDynamicOcrMeta[] = [
  {
    id: 'google_vision_free',
    name: 'Google Vision Free Proxy',
    category: 'web_free',
    badge: 'JS v1.0.0',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Manga, Manhua, zrzuty ekranu o wysokiej rozdzielczości'],
    weaknesses: ['Wymaga sesyjnego tokenu reCAPTCHA'],
  },
  {
    id: 'ocr_space',
    name: 'OCR.space Web Engine',
    category: 'web_free',
    badge: 'JS v1.0.0',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    defaultPendingReason: 'Oczekuje na przetestowanie na Twoim PC',
    bestFor: ['Standardowy tekst dialogów i menu gier'],
    weaknesses: ['Limit zapytań dla klucza demo (kod 429)'],
  },
];
