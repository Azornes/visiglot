import type { OcrEngineBenchmarkProfile, TranslatorEngineBenchmarkProfile } from './benchmarkEngine.ts';
import i18n from '../i18n/index.ts';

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

interface RawTranslatorMetaSpec {
  id: string;
  name: string;
  category: TranslatorEngineBenchmarkProfile['category'];
  role?: 'translator' | 'dictionary';
  badge: string;
  specKey: string;
  bestForKeys: string[];
  weaknessKeys: string[];
}

interface RawOcrMetaSpec {
  id: string;
  name: string;
  category: OcrEngineBenchmarkProfile['category'];
  badge: string;
  vramOrDiskMb: number;
  supportsWordBoxes: boolean;
  bestForKeys: string[];
  weaknessKeys: string[];
}

const tr = (key: string): string => i18n.t(key) as string;

function makeDynamicTranslatorMeta(spec: RawTranslatorMetaSpec): BundledDynamicTranslatorMeta {
  return {
    id: spec.id,
    name: spec.name,
    category: spec.category,
    ...(spec.role ? { role: spec.role } : {}),
    badge: spec.badge,
    get specialization() {
      return tr(spec.specKey);
    },
    get defaultPendingReason() {
      return tr('bundledMeta.defaultPendingReason');
    },
    get bestFor() {
      return spec.bestForKeys.map((k) => tr(k));
    },
    get weaknesses() {
      return spec.weaknessKeys.map((k) => tr(k));
    },
  };
}

function makeDynamicOcrMeta(spec: RawOcrMetaSpec): BundledDynamicOcrMeta {
  return {
    id: spec.id,
    name: spec.name,
    category: spec.category,
    badge: spec.badge,
    vramOrDiskMb: spec.vramOrDiskMb,
    supportsWordBoxes: spec.supportsWordBoxes,
    get defaultPendingReason() {
      return tr('bundledMeta.defaultPendingReason');
    },
    get bestFor() {
      return spec.bestForKeys.map((k) => tr(k));
    },
    get weaknesses() {
      return spec.weaknessKeys.map((k) => tr(k));
    },
  };
}

const TRANSLATOR_SPECS: RawTranslatorMetaSpec[] = [
  { id: 'caiyun', name: 'Caiyun (ColorfulClouds)', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.caiyun.spec', bestForKeys: ['bundledMeta.caiyun.b0'], weaknessKeys: ['bundledMeta.caiyun.w0'] },
  { id: 'gemini', name: 'Google Gemini REST', category: 'llm', badge: 'JS v1.0.0', specKey: 'bundledMeta.gemini.spec', bestForKeys: ['bundledMeta.gemini.b0', 'bundledMeta.gemini.b1'], weaknessKeys: ['bundledMeta.gemini.w0'] },
  { id: 'hy_mt3', name: 'Tencent Hy-MT3 (Local / OpenAI-API)', category: 'llm', badge: 'JS v1.0.0', specKey: 'bundledMeta.hy_mt3.spec', bestForKeys: ['bundledMeta.hy_mt3.b0', 'bundledMeta.hy_mt3.b1'], weaknessKeys: ['bundledMeta.hy_mt3.w0'] },
  { id: 'libretranslate', name: 'LibreTranslate', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.libretranslate.spec', bestForKeys: ['bundledMeta.libretranslate.b0'], weaknessKeys: ['bundledMeta.libretranslate.w0'] },
  { id: 'mymemory', name: 'MyMemory Translated', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.mymemory.spec', bestForKeys: ['bundledMeta.mymemory.b0'], weaknessKeys: ['bundledMeta.mymemory.w0'] },
  { id: 'niutrans', name: 'NiuTrans', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.niutrans.spec', bestForKeys: ['bundledMeta.niutrans.b0'], weaknessKeys: ['bundledMeta.niutrans.w0'] },
  { id: 'tartunlp', name: 'TartuNLP (Nordic & Baltic)', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.tartunlp.spec', bestForKeys: ['bundledMeta.tartunlp.b0'], weaknessKeys: ['bundledMeta.tartunlp.w0'] },
  { id: 'volcengine', name: 'ByteDance Volcano', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.volcengine.spec', bestForKeys: ['bundledMeta.volcengine.b0'], weaknessKeys: ['bundledMeta.volcengine.w0'] },
];

const OCR_SPECS: RawOcrMetaSpec[] = [];

/**
 * Localized fallback catalog of all bundled QuickJS dynamic translators.
 * Getter properties resolve dynamically against the active i18n locale (EN / PL / DE / AR).
 */
export const BUNDLED_DYNAMIC_TRANSLATORS_META: BundledDynamicTranslatorMeta[] =
  TRANSLATOR_SPECS.map(makeDynamicTranslatorMeta);

export const BUNDLED_DYNAMIC_OCR_META: BundledDynamicOcrMeta[] =
  OCR_SPECS.map(makeDynamicOcrMeta);
