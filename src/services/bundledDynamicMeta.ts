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
  { id: 'alibaba', name: 'Alibaba Translate', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.alibaba.spec', bestForKeys: ['bundledMeta.alibaba.b0'], weaknessKeys: ['bundledMeta.alibaba.w0'] },
  { id: 'baidu', name: 'Baidu Fanyi', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.baidu.spec', bestForKeys: ['bundledMeta.baidu.b0'], weaknessKeys: ['bundledMeta.baidu.w0'] },
  { id: 'bing', name: 'Bing Translator', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.bing.spec', bestForKeys: ['bundledMeta.bing.b0', 'bundledMeta.bing.b1'], weaknessKeys: ['bundledMeta.bing.w0'] },
  { id: 'caiyun', name: 'Caiyun (ColorfulClouds)', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.caiyun.spec', bestForKeys: ['bundledMeta.caiyun.b0'], weaknessKeys: ['bundledMeta.caiyun.w0'] },
  { id: 'cambridge', name: 'Cambridge Dictionary', category: 'web_free', role: 'dictionary', badge: 'JS v1.0.0', specKey: 'bundledMeta.cambridge.spec', bestForKeys: ['bundledMeta.cambridge.b0'], weaknessKeys: ['bundledMeta.cambridge.w0'] },
  { id: 'cloudtranslation', name: 'CloudTranslation', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.cloudtranslation.spec', bestForKeys: ['bundledMeta.cloudtranslation.b0'], weaknessKeys: ['bundledMeta.cloudtranslation.w0', 'bundledMeta.cloudtranslation.w1'] },
  { id: 'fallback', name: 'Smart Fallback Pool', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.fallback.spec', bestForKeys: ['bundledMeta.fallback.b0', 'bundledMeta.fallback.b1'], weaknessKeys: ['bundledMeta.fallback.w0'] },
  { id: 'gemini', name: 'Google Gemini REST', category: 'llm', badge: 'JS v1.0.0', specKey: 'bundledMeta.gemini.spec', bestForKeys: ['bundledMeta.gemini.b0', 'bundledMeta.gemini.b1'], weaknessKeys: ['bundledMeta.gemini.w0'] },
  { id: 'hy_mt3', name: 'Tencent Hy-MT3 (Local / OpenAI-API)', category: 'llm', badge: 'JS v1.0.0', specKey: 'bundledMeta.hy_mt3.spec', bestForKeys: ['bundledMeta.hy_mt3.b0', 'bundledMeta.hy_mt3.b1'], weaknessKeys: ['bundledMeta.hy_mt3.w0'] },
  { id: 'itranslate', name: 'iTranslate', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.itranslate.spec', bestForKeys: ['bundledMeta.itranslate.b0'], weaknessKeys: ['bundledMeta.itranslate.w0', 'bundledMeta.itranslate.w1'] },
  { id: 'lara', name: 'Lara Translate', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.lara.spec', bestForKeys: ['bundledMeta.lara.b0', 'bundledMeta.lara.b1', 'bundledMeta.lara.b2'], weaknessKeys: ['bundledMeta.lara.w0'] },
  { id: 'libretranslate', name: 'LibreTranslate', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.libretranslate.spec', bestForKeys: ['bundledMeta.libretranslate.b0'], weaknessKeys: ['bundledMeta.libretranslate.w0'] },
  { id: 'linguee', name: 'Linguee Context', category: 'web_free', role: 'dictionary', badge: 'JS v1.0.0', specKey: 'bundledMeta.linguee.spec', bestForKeys: ['bundledMeta.linguee.b0'], weaknessKeys: ['bundledMeta.linguee.w0'] },
  { id: 'lingva', name: 'Lingva Translate', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.lingva.spec', bestForKeys: ['bundledMeta.lingva.b0'], weaknessKeys: ['bundledMeta.lingva.w0'] },
  { id: 'lingvanex', name: 'Lingvanex', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.lingvanex.spec', bestForKeys: ['bundledMeta.lingvanex.b0', 'bundledMeta.lingvanex.b1'], weaknessKeys: ['bundledMeta.lingvanex.w0'] },
  { id: 'modernmt', name: 'ModernMT', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.modernmt.spec', bestForKeys: ['bundledMeta.modernmt.b0', 'bundledMeta.modernmt.b1', 'bundledMeta.modernmt.b2'], weaknessKeys: ['bundledMeta.modernmt.w0'] },
  { id: 'mymemory', name: 'MyMemory Translated', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.mymemory.spec', bestForKeys: ['bundledMeta.mymemory.b0'], weaknessKeys: ['bundledMeta.mymemory.w0'] },
  { id: 'niutrans', name: 'NiuTrans', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.niutrans.spec', bestForKeys: ['bundledMeta.niutrans.b0'], weaknessKeys: ['bundledMeta.niutrans.w0'] },
  { id: 'papago', name: 'Naver Papago', category: 'api_key', badge: 'JS v1.0.0', specKey: 'bundledMeta.papago.spec', bestForKeys: ['bundledMeta.papago.b0'], weaknessKeys: ['bundledMeta.papago.w0'] },
  { id: 'pons', name: 'PONS Translator', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.pons.spec', bestForKeys: ['bundledMeta.pons.b0'], weaknessKeys: ['bundledMeta.pons.w0'] },
  { id: 'sogou', name: 'Sogou Fanyi', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.sogou.spec', bestForKeys: ['bundledMeta.sogou.b0'], weaknessKeys: ['bundledMeta.sogou.w0'] },
  { id: 'systran', name: 'SYSTRAN', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.systran.spec', bestForKeys: ['bundledMeta.systran.b0'], weaknessKeys: ['bundledMeta.systran.w0'] },
  { id: 'tartunlp', name: 'TartuNLP (Nordic & Baltic)', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.tartunlp.spec', bestForKeys: ['bundledMeta.tartunlp.b0'], weaknessKeys: ['bundledMeta.tartunlp.w0'] },
  { id: 'translatecom', name: 'Translate.com', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.translatecom.spec', bestForKeys: ['bundledMeta.translatecom.b0', 'bundledMeta.translatecom.b1'], weaknessKeys: ['bundledMeta.translatecom.w0'] },
  { id: 'transmart', name: 'Tencent TranSmart', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.transmart.spec', bestForKeys: ['bundledMeta.transmart.b0'], weaknessKeys: ['bundledMeta.transmart.w0'] },
  { id: 'volcengine', name: 'ByteDance Volcano', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.volcengine.spec', bestForKeys: ['bundledMeta.volcengine.b0'], weaknessKeys: ['bundledMeta.volcengine.w0'] },
  { id: 'xunjie', name: 'Xunjie Fanyi', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.xunjie.spec', bestForKeys: ['bundledMeta.xunjie.b0'], weaknessKeys: ['bundledMeta.xunjie.w0'] },
  { id: 'yandex', name: 'Yandex Translate (Public)', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.yandex.spec', bestForKeys: ['bundledMeta.yandex.b0'], weaknessKeys: ['bundledMeta.yandex.w0'] },
  { id: 'youdao', name: 'NetEase Youdao', category: 'web_free', badge: 'JS v1.0.0', specKey: 'bundledMeta.youdao.spec', bestForKeys: ['bundledMeta.youdao.b0'], weaknessKeys: ['bundledMeta.youdao.w0'] },
];

const OCR_SPECS: RawOcrMetaSpec[] = [
  {
    id: 'google_vision_free',
    name: 'Google Vision Free Proxy',
    category: 'web_free',
    badge: 'JS v1.0.0',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    bestForKeys: ['bundledMeta.google_vision_free.b0'],
    weaknessKeys: ['bundledMeta.google_vision_free.w0'],
  },
  {
    id: 'ocr_space',
    name: 'OCR.space Web Engine',
    category: 'web_free',
    badge: 'JS v1.0.0',
    vramOrDiskMb: 0,
    supportsWordBoxes: true,
    bestForKeys: ['bundledMeta.ocr_space.b0'],
    weaknessKeys: ['bundledMeta.ocr_space.w0'],
  },
];

/**
 * Localized fallback catalog of all bundled QuickJS dynamic translators.
 * Getter properties resolve dynamically against the active i18n locale (EN / PL / DE / AR).
 */
export const BUNDLED_DYNAMIC_TRANSLATORS_META: BundledDynamicTranslatorMeta[] =
  TRANSLATOR_SPECS.map(makeDynamicTranslatorMeta);

export const BUNDLED_DYNAMIC_OCR_META: BundledDynamicOcrMeta[] =
  OCR_SPECS.map(makeDynamicOcrMeta);
