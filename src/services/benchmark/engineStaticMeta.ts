export interface OcrEngineStaticMeta {
  id: string;
  name: string;
  category: 'offline' | 'web_free' | 'api_key';
  badge: string;
  vramOrDiskMb: number;
  supportsWordBoxes: boolean;
  defaultPendingReason: string;
  bestFor: string[];
  weaknesses: string[];
}

export const OCR_ENGINE_STATIC_META: OcrEngineStaticMeta[] = [
  {
    id: 'pp_ocrv6:tiny',
    name: 'PP-OCRv6 Tiny (~6 MB)',
    category: 'offline',
    badge: 'ULTRASZYBKI ONNX',
    vramOrDiskMb: 6,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — ultralekki model ONNX (~6 MB, minimalne zużycie CPU)',
    bestFor: [
      'Błyskawiczny start i minimalne opóźnienie inferencji na CPU (~12 ms/ramkę)',
      'Optymalny dla dynamicznych gier 120 FPS i słabszych procesorów',
    ],
    weaknesses: [
      'Niższa precyzja na bardzo małych lub ozdobnych czcionkach',
    ],
  },
  {
    id: 'pp_ocrv6',
    name: 'PP-OCRv6 Small (~31 MB)',
    category: 'offline',
    badge: 'LOKALNY ONNX',
    vramOrDiskMb: 31,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — zbalansowany model ONNX (~31 MB)',
    bestFor: [
      'Optymalny kompromis szybkości i precyzji w większości gier i programów',
      'Wysoka precyzja dla znaków CJK i alfabetu łacińskiego',
    ],
    weaknesses: [
      'Wymaga pobrania modelu Small (~31 MB)',
    ],
  },
  {
    id: 'pp_ocrv6:medium',
    name: 'PP-OCRv6 Medium (~139 MB)',
    category: 'offline',
    badge: 'PRECYZJA ONNX',
    vramOrDiskMb: 139,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — serwerowy model ONNX o wysokiej precyzji (~139 MB)',
    bestFor: [
      'Maksymalna precyzja rozpoznawania trudnych, drobnych lub zniekształconych czcionek',
      'Świetny przy akceleracji GPU (DirectML)',
    ],
    weaknesses: [
      'Większy rozmiar pliku (~139 MB) oraz dłuższy czas przetwarzania na CPU',
    ],
  },
  {
    id: 'windows_ocr',
    name: 'Windows Media OCR (WinRT)',
    category: 'offline',
    badge: 'SYSTEMOWY WINRT',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga natywnego API Windows.Media.Ocr (Windows 10/11)',
    bestFor: [
      'Wbudowany w system Windows 10/11 silnik systemowy WinRT (0 MB dodatkowych plików)',
      'Gotowy do natychmiastowego przetestowania przyciskiem „Przetestuj na tym PC” na Windows',
    ],
    weaknesses: [
      'Niedostępny w kontenerze Linux — wymaga uruchomienia na Windows',
    ],
  },
  {
    id: 'one_ocr',
    name: 'Windows OneOCR (Snipping Tool / Photos AI)',
    category: 'offline',
    badge: 'WINDOWS 11 AI',
    vramOrDiskMb: 58,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wykorzystuje model oneocr.onemodel z Windows 11 (Snipping Tool / Zdjęcia)',
    bestFor: [
      'Nowoczesny neuronowy OCR Microsoft OneOCR z pakietów Windows 11 (bez instalowania paczek językowych WinRT)',
      'Pełne ramki linii i słów do trybu In-Place HUD oraz wielojęzyczne rozpoznawanie CJK/łacińskie',
    ],
    weaknesses: [
      'Wymaga systemu Windows 11 z aplikacją Wycinanie lub Zdjęcia (lub ręcznej ścieżki do oneocr.dll)',
    ],
  },
  {
    id: 'rapid_ocr',
    name: 'RapidOCR (Natywny ONNX)',
    category: 'offline',
    badge: 'LOKALNY .DLL',
    vramOrDiskMb: 15,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — lokalna wtyczka natywna (.dll) dla systemu Windows',
    bestFor: [
      'Szybki lokalny silnik ONNX w architekturze wtyczki C-ABI (.dll)',
    ],
    weaknesses: [
      'Wymaga uruchomienia na systemie Windows z załadowaną wtyczką rapid_ocr_plugin.dll',
    ],
  },
  {
    id: 'pp_doclayout',
    name: 'PP-DocLayout-S (Układ i Dymki)',
    category: 'offline',
    badge: 'AI UKŁAD .DLL',
    vramOrDiskMb: 5,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — lokalny detektor układu dokumentu ONNX (.dll) na Windows',
    bestFor: [
      'Analiza wielokolumnowych układów stron, tabel i dymków komiksowych (23 klasy struktury)',
    ],
    weaknesses: [
      'Wymaga uruchomienia na systemie Windows z modelem PP-DocLayout',
    ],
  },
  {
    id: 'mirage_ocr',
    name: 'Mirage OCR (Cactus VLM)',
    category: 'offline',
    badge: 'AI VLM .DLL',
    vramOrDiskMb: 22,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — lokalny model wizyjno-językowy (.dll) na Windows',
    bestFor: [
      'Kompaktowy model wizyjno-językowy VLM do stylizowanych czcionek',
    ],
    weaknesses: [
      'Wymaga uruchomienia na systemie Windows',
    ],
  },
  {
    id: 'google_vision_ocr',
    name: 'Google Cloud Vision API',
    category: 'api_key',
    badge: 'KLUCZ API',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie — wymaga skonfigurowania klucza Google Cloud Vision w Ustawieniach',
    bestFor: [
      'Chmurowy OCR Google Cloud Vision (wymaga klucza API / Service Account)',
    ],
    weaknesses: [
      'Brak klucza API w środowisku testowym — przetestuj po wpisaniu klucza w Ustawieniach',
    ],
  },
  {
    id: 'baidu',
    name: 'Baidu AIP Cloud OCR',
    category: 'api_key',
    badge: 'KLUCZ API',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    defaultPendingReason:
      'Oczekuje na przetestowanie — wymaga klucza API Baidu AIP Cloud w Ustawieniach',
    bestFor: [
      'Chmurowy silnik OCR dla pisma chińskiego (Hanzi)',
    ],
    weaknesses: [
      'Wymaga klucza API Baidu AIP',
    ],
  },
  {
    id: 'tesseract',
    name: 'Tesseract OCR (CLI / .DLL)',
    category: 'offline',
    badge: 'KLASYCZNY CLI',
    vramOrDiskMb: 35,
    supportsWordBoxes: false,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga zainstalowanego programu Tesseract OCR w systemie',
    bestFor: [
      'Klasyczny silnik open-source do prostych czarno-białych skanów dokumentów',
    ],
    weaknesses: [
      'Wymaga zainstalowanej binarki tesseract.exe na komputerze użytkownika',
    ],
  },
  {
    id: 'capture2text',
    name: 'Capture2Text CLI',
    category: 'offline',
    badge: 'NARZĘDZIE CLI',
    vramOrDiskMb: 40,
    supportsWordBoxes: false,
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga narzędzia Capture2Text_CLI.exe na Windows',
    bestFor: [
      'Zewnętrzne narzędzie CLI dla systemu Windows',
    ],
    weaknesses: [
      'Wymaga obecności Capture2Text_CLI.exe na dysku',
    ],
  },
];

export interface TranslatorEngineStaticMeta {
  id: string;
  name: string;
  category: 'web_free' | 'api_key' | 'llm' | 'offline';
  role?: 'translator' | 'dictionary';
  badge: string;
  specialization: string;
  defaultPendingReason: string;
  bestFor: string[];
  weaknesses: string[];
}

export const TRANSLATOR_ENGINE_STATIC_META: TranslatorEngineStaticMeta[] = [
  {
    id: 'GoogleFree',
    name: 'Google Translate (Free .DLL / API)',
    category: 'web_free',
    badge: 'DARMOWY',
    specialization: 'Uniwersalny Tłumacz Wielojęzyczny (100% Skuteczności 24/24 Próbki)',
    defaultPendingReason: 'Oczekuje na przetestowanie',
    bestFor: [
      'Przetestowany na żywo (24/24 próbki): wzorcowa stabilność w parach EN/DE/FR/JA/ZH/KO/RU/UK/AR -> PL',
      '100% zachowania znaczników napisów ASS (1. {\\an8}, {\\i1}) oraz nawiasów klawiszy [SHIFT], [E]',
      'Zwięzłe tłumaczenia przycisków HUD („LISTA ŻYCZEŃ NA STEAM”)',
    ],
    weaknesses: [
      'Średni czas odpowiedzi sieciowej w teście 24 próbek wyniósł ~410 ms (p95 ~1397 ms)',
    ],
  },
  {
    id: 'DeepL',
    name: 'DeepL API',
    category: 'api_key',
    badge: 'KLUCZ API',
    specialization: 'Oficjalne API DeepL (Wymaga Klucza API w Ustawieniach)',
    defaultPendingReason:
      'Oczekuje na przetestowanie — skonfiguruj klucz DeepL API w Ustawieniach i kliknij „Przetestuj na tym PC”',
    bestFor: ['Tłumaczenia literackie, dialogi RPG i języki europejskie po podaniu klucza API'],
    weaknesses: ['Wymaga klucza DeepL API'],
  },
  {
    id: 'CustomLLM',
    name: 'OpenAI & Custom LLM (Ollama / LM Studio)',
    category: 'llm',
    badge: 'AI / LOKALNY',
    specialization: 'Modele LLM z Glosariuszem lub Lokalna Ollama (Wymaga Konfiguracji)',
    defaultPendingReason:
      'Oczekuje na przetestowanie — uruchom lokalny serwer Ollama / LM Studio lub wpisz klucz OpenAI i kliknij „Przetestuj na tym PC”',
    bestFor: ['Tłumaczenie z własnym glosariuszem i promptami kontekstowymi'],
    weaknesses: ['Wymaga działającego endpointu LLM lub klucza API'],
  },
  {
    id: 'opus_mt',
    name: 'OPUS-MT (Marian Offline ONNX)',
    category: 'offline',
    badge: '100% OFFLINE .DLL',
    specialization: 'Lokalny Tłumacz Neuronowy ONNX na Windows',
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga uruchomienia natywnej wtyczki opus_mt_translator.dll na Windows',
    bestFor: ['100% prywatne tłumaczenie offline bez dostępu do sieci'],
    weaknesses: ['Wymaga uruchomienia na systemie Windows z pobranym modelem ONNX'],
  },
  {
    id: 'Grok',
    name: 'Grok API (x.ai)',
    category: 'api_key',
    badge: 'KLUCZ API',
    specialization: 'Model x.ai Grok (Wymaga Klucza API)',
    defaultPendingReason:
      'Oczekuje na przetestowanie — wymaga klucza API x.ai w Ustawieniach',
    bestFor: ['Slang, dialogi RPG i humor'],
    weaknesses: ['Wymaga klucza API x.ai'],
  },
  {
    id: 'GrokWeb',
    name: 'Grok Web (Darmowy CDP)',
    category: 'llm',
    badge: 'WEB CDP',
    specialization: 'Automatyzacja Przeglądarki przez Chrome DevTools Protocol',
    defaultPendingReason:
      'Oczekuje na przetestowanie na Twoim PC — wymaga otwartej sesji przeglądarki z portem CDP',
    bestFor: ['Darmowy dostęp do modelu Grok przez sesję przeglądarki na komputerze'],
    weaknesses: ['Wymaga skonfigurowanego portu CDP na PC'],
  },
];

export function computeSpeedScoreFromLatency(avgLatencyMs: number): number {
  if (avgLatencyMs <= 0) return 0;
  if (avgLatencyMs <= 80) return 99;
  if (avgLatencyMs <= 250) return Math.round(98 - ((avgLatencyMs - 80) / 170) * 10);
  if (avgLatencyMs <= 600) return Math.round(88 - ((avgLatencyMs - 250) / 350) * 16);
  if (avgLatencyMs <= 1200) return Math.round(72 - ((avgLatencyMs - 600) / 600) * 18);
  return Math.max(25, Math.round(54 - ((avgLatencyMs - 1200) / 1500) * 25));
}
