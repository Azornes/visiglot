import type { SubtitleChunkLineExpectation } from '../benchmarkMetrics.ts';
import type { BenchmarkUseCaseId } from './benchmarkTypes.ts';

export interface SubtitleChunkPack {
  id: string;
  title: string;
  sourceLang: string;
  targetLang: string;
  lineCharLimit: number;
  lines: SubtitleChunkLineExpectation[];
}

export const SUBTITLE_CHUNK_BENCHMARK_PACKS: SubtitleChunkPack[] = [
  {
    id: 'pack_anime_ass_batch',
    title: 'Paczka Napisów Anime ASS (5 linii z tagami {\\an8}, {\\i1})',
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 48,
    lines: [
      {
        index: 1,
        sourceText: '{\\an8}[Watch out! The ambush begins right now!]',
        requiredTags: ['{\\an8}'],
        requiredTerms: ['zasadzk'],
      },
      {
        index: 2,
        sourceText: '{\\i1}Do not look back until the crimson dawn.{\\i0}',
        requiredTags: ['{\\i1}', '{\\i0}'],
        requiredTerms: ['świt'],
      },
      {
        index: 3,
        sourceText: 'Hold the gate! We only have thirty seconds left.',
        requiredTags: [],
        requiredTerms: ['bram|wrot', 'trzydzieści|30'],
      },
      {
        index: 4,
        sourceText: '{\\c&H00FFFF&}[Skill Activated: Crimson Tempest]{\\r}',
        requiredTags: ['{\\c&H00FFFF&}', '{\\r}'],
        requiredTerms: ['umiejętność|zdolność|skill'],
      },
      {
        index: 5,
        sourceText: 'Retreat to the lower sanctuary immediately!',
        requiredTags: [],
        requiredTerms: ['sanktuarium|kryjówk|świątyn'],
      },
    ],
  },
  {
    id: 'pack_srt_dialogue_fast',
    title: 'Dialogi Filmowe SRT (4 krótkie kwestie — limit szerokości)',
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 44,
    lines: [
      {
        index: 1,
        sourceText: 'Wait—did you hear that footsteps echo upstairs?',
        requiredTags: [],
        requiredTerms: ['krok'],
      },
      {
        index: 2,
        sourceText: 'Kill the flashlight and stay below the window.',
        requiredTags: [],
        requiredTerms: ['latark'],
      },
      {
        index: 3,
        sourceText: 'Nobody leaves this sector without clearance.',
        requiredTags: [],
        requiredTerms: ['sektor'],
      },
      {
        index: 4,
        sourceText: 'Copy that, moving to extraction point Alpha.',
        requiredTags: [],
        requiredTerms: ['alpha|alfa'],
      },
    ],
  },
  {
    id: 'pack_rpg_gender_context',
    title: 'Spójność Płci i Kontekstu Dialogu RPG (5 linii z pamięcią paczki)',
    sourceLang: 'en',
    targetLang: 'pl',
    lineCharLimit: 54,
    lines: [
      {
        index: 1,
        sourceText: 'Commander Elena stepped forward and drew her silver blade.',
        requiredTags: [],
        requiredTerms: ['elen'],
      },
      {
        index: 2,
        sourceText: '"I am ready to hold the northern gate alone."',
        requiredTags: [],
        requiredTerms: ['gotowa'],
      },
      {
        index: 3,
        sourceText: '"Do you think I came this far just to retreat?"',
        requiredTags: [],
        requiredTerms: ['wycof|uciec|cofn'],
      },
      {
        index: 4,
        sourceText: 'Wait—she has already broken through the iron barrier!',
        requiredTags: [],
        requiredTerms: ['przebi|przełama'],
      },
      {
        index: 5,
        sourceText: '"Tell my brother that I kept the oath."',
        requiredTags: [],
        requiredTerms: ['dotrzymała|spełniła'],
      },
    ],
  },
];

export interface NoisyOcrSample {
  id: string;
  title: string;
  sourceLang: string;
  targetLang: string;
  dirtyOcrInput: string;
  cleanGroundTruth: string;
  referenceTranslation: string;
  requiredTerms: string[];
}

export const NOISY_OCR_E2E_SAMPLES: NoisyOcrSample[] = [
  {
    id: 'noisy_ui_search_pill',
    title: 'Brudny OCR: Pasek Szukania + Ikony UI + Szum Ramek',
    sourceLang: 'en',
    targetLang: 'pl',
    dirtyOcrInput: '| Q Search plugins & models... ▼\n| ====\n| Helllllo Commander!',
    cleanGroundTruth: 'Search plugins & models..\nHello Commander!',
    referenceTranslation: 'Szukaj wtyczek i modeli..\nWitaj Dowódco!',
    requiredTerms: ['wtycz', 'dowódc'],
  },
  {
    id: 'noisy_rpg_dialog_stutter',
    title: 'Brudny OCR: Zająknięcia Znaków + Artefakty Krawędzi [|丨]',
    sourceLang: 'en',
    targetLang: 'pl',
    dirtyOcrInput: '丨 Critical Hittttt! Deal 250% fire damage ▼',
    cleanGroundTruth: 'Critical Hit! Deal 250% fire damage',
    referenceTranslation: 'Trafienie Krytyczne! Zadaj 250% obrażeń od ognia',
    requiredTerms: ['250%', 'ogni'],
  },
  {
    id: 'noisy_hud_keybind_scramble',
    title: 'Brudny OCR: Klawisze [SHIFT] + [E] i literówki l/I na ciemnym HUD',
    sourceLang: 'en',
    targetLang: 'pl',
    dirtyOcrInput: '| Hold [SHIFT] + [E] t0 open Ancienttt Vault (%s sec) ✕',
    cleanGroundTruth: 'Hold [SHIFT] + [E] to open Ancient Vault (%s sec)',
    referenceTranslation: 'Przytrzymaj [SHIFT] + [E], aby otworzyć Starożytną Kryptę (%s s)',
    requiredTerms: ['[shift]', '[e]', '%s'],
  },
];

export interface HybridPipelineCombo {
  layoutDetectorId: string;
  layoutDetectorName: string;
  recognizerId: string;
  recognizerName: string;
  estimatedWarmMs: number;
  projectedSeparationScore: number;
  projectedBoundsIoU: number;
  projectedGhostingFree: number;
  recommendedUseCases: BenchmarkUseCaseId[];
  rationale: string;
}
