import type { MultiOcrResult, MultiTranslationResult } from '../types/index.ts';
import { getOcrDisplayName, getOcrMeta } from './engineCategories.ts';

export interface MultiResultGridItem {
  id: string;
  title: string;
  badgeLabel?: string;
  badgeClass?: string;
  success: boolean;
  durationMs: number;
  text: string;
  error?: string | null;
  isMain?: boolean;
}

export function mapMultiOcrToGridItems(
  results: MultiOcrResult[],
  t: {
    (key: string): string;
    (key: string, defaultValue: string): string;
  },
  mainText: string
): MultiResultGridItem[] {
  return results.map((res) => {
    const cleanEngine = getOcrDisplayName(res.engine);
    const meta = getOcrMeta(res.engine);
    const badgeLabel =
      meta.category === 'offline'
        ? t('ocr.tags.local', 'Lokalny')
        : meta.category === 'api_key'
        ? t('ocr.tags.apiKey', 'Klucz API')
        : meta.category === 'web_free'
        ? t('ocr.tags.webFree', 'Web Free')
        : meta.badgeLabel;

    return {
      id: res.engine,
      title: cleanEngine,
      badgeLabel,
      badgeClass: meta.badgeClass,
      success: res.success,
      durationMs: res.duration_ms,
      text: res.text,
      error: res.error,
      isMain: mainText === res.text,
    };
  });
}

export function mapMultiTranslationToGridItems(
  results: MultiTranslationResult[],
  mainText: string
): MultiResultGridItem[] {
  return results.map((res) => ({
    id: res.provider,
    title: res.provider.replace(/^dynamic:/, ''),
    success: res.success,
    durationMs: res.duration_ms,
    text: res.text,
    error: res.error,
    isMain: mainText === res.text,
  }));
}
