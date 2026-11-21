import type { TranslationMemoryEntry } from './translationMemory.ts';

export interface TmxExportOptions {
  creationTool?: string;
  creationToolVersion?: string;
  sourceLang?: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function normalizeTmxLang(raw: string | undefined): string {
  const cleaned = (raw || 'und').trim();
  if (!cleaned || cleaned.toLowerCase() === 'auto') return 'und';
  return cleaned;
}

/**
 * Serializes Visiglot Translation Memory entries into a standard TMX 1.4b XML document.
 */
export function serializeTranslationMemoryToTmx(
  entries: readonly TranslationMemoryEntry[],
  options: TmxExportOptions = {}
): string {
  const tool = escapeXml(options.creationTool || 'Visiglot');
  const version = escapeXml(options.creationToolVersion || '2.0');
  const srcLang = escapeXml(normalizeTmxLang(options.sourceLang || '*all*'));
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<tmx version="1.4">',
    `  <header creationtool="${tool}" creationtoolversion="${version}" segtype="sentence" o-tmf="visiglot" adminlang="en-US" srclang="${srcLang}" datatype="PlainText" />`,
    '  <body>',
  ];

  for (const entry of entries) {
    const srcText = entry.sourceText?.trim();
    const tgtText = entry.translatedText?.trim();
    if (!srcText || !tgtText) continue;

    const sLang = escapeXml(normalizeTmxLang(entry.sourceLang));
    const tLang = escapeXml(normalizeTmxLang(entry.targetLang));
    const provider = escapeXml(entry.provider || 'tmx');
    const hits = Math.max(1, Math.round(entry.hits || 1));

    lines.push('    <tu>');
    lines.push(`      <prop type="x-visiglot-provider">${provider}</prop>`);
    lines.push(`      <prop type="x-visiglot-hits">${hits}</prop>`);
    lines.push(`      <tuv xml:lang="${sLang}"><seg>${escapeXml(srcText)}</seg></tuv>`);
    lines.push(`      <tuv xml:lang="${tLang}"><seg>${escapeXml(tgtText)}</seg></tuv>`);
    lines.push('    </tu>');
  }

  lines.push('  </body>');
  lines.push('</tmx>');
  return `${lines.join('\n')}\n`;
}

/**
 * Safely parses TMX 1.4 XML into TranslationMemoryEntry records without using DOMParser or evaluating scripts.
 */
export function parseTmxToTranslationMemory(
  xml: string,
  defaultProvider: string = 'TMX'
): TranslationMemoryEntry[] {
  if (!xml || typeof xml !== 'string') return [];

  const entries: TranslationMemoryEntry[] = [];
  const tuRegex = /<tu\b[^>]*>([\s\S]*?)<\/tu>/gi;
  const tuvRegex = /<tuv\b[^>]*(?:xml:lang|lang)\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?<seg\b[^>]*>([\s\S]*?)<\/seg>[\s\S]*?<\/tuv>/gi;
  const providerRegex = /<prop\b[^>]*type\s*=\s*["']x-visiglot-provider["'][^>]*>([\s\S]*?)<\/prop>/i;
  const hitsRegex = /<prop\b[^>]*type\s*=\s*["']x-visiglot-hits["'][^>]*>([\s\S]*?)<\/prop>/i;

  let tuMatch: RegExpExecArray | null;
  const now = Date.now();
  while ((tuMatch = tuRegex.exec(xml)) !== null) {
    const tuBody = tuMatch[1];
    const tuvs: Array<{ lang: string; text: string }> = [];
    tuvRegex.lastIndex = 0;

    let tuvMatch: RegExpExecArray | null;
    while ((tuvMatch = tuvRegex.exec(tuBody)) !== null) {
      const lang = unescapeXml(tuvMatch[1]).trim() || 'auto';
      // Strip any inline TMX formatting tags (<bpt>, <ept>, <ph>, <hi>) keeping inner text
      const rawSeg = tuvMatch[2].replace(/<[^>]+>/g, '');
      const text = unescapeXml(rawSeg).trim();
      if (text) {
        tuvs.push({ lang: lang.toLowerCase() === 'und' ? 'auto' : lang, text });
      }
    }

    if (tuvs.length < 2) continue;

    const providerMatch = providerRegex.exec(tuBody);
    const hitsMatch = hitsRegex.exec(tuBody);
    const provider = providerMatch ? unescapeXml(providerMatch[1]).trim() || defaultProvider : defaultProvider;
    const parsedHits = hitsMatch ? Number.parseInt(hitsMatch[1].trim(), 10) : 1;
    const hits = Number.isFinite(parsedHits) && parsedHits > 0 ? parsedHits : 1;

    const source = tuvs[0];
    const target = tuvs[1];
    const normalizedSource = source.text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!normalizedSource) continue;

    const sourceLang = source.lang.toLowerCase();
    const targetLang = target.lang.toLowerCase();
    const contextKey = `${sourceLang}|${targetLang}|${provider.trim().toLowerCase()}|`;
    const key = `${contextKey}|${normalizedSource}`;

    entries.push({
      key,
      contextKey,
      sourceText: source.text,
      normalizedSource,
      translatedText: target.text,
      sourceLang,
      targetLang,
      provider,
      updatedAt: now,
      hits,
    });
  }

  return entries;
}
