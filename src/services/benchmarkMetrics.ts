import type { Rect } from '../types/index.ts';
import { escapeRegExp } from '../utils/textFormat.ts';
import { ASS_TAG_RE } from './subtitleCleanup.ts';
import {
  computeCer,
  computeRectIntersectionArea,
  normalizeCompareText,
} from './benchmark/pureMetrics.ts';

export interface OcrLineLike {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  inpaint_bounds?: Rect;
  safe_bounds?: Rect;
  tight_bounds?: Rect;
}

export interface GtBlockLike {
  id: string;
  sourceText: string;
  lang: string;
  tightBounds: Rect;
  safeBounds: Rect;
  lineCount: number;
  hasDropShadow?: boolean;
  shadowOffsetPx?: { dx: number; dy: number; blur: number };
}

export interface LatencySampleSummary {
  count: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
}

function cleanSortedDurations(durations: readonly number[]): number[] {
  return durations
    .filter((d) => Number.isFinite(d) && d > 0)
    .map((d) => Math.round(d))
    .sort((a, b) => a - b);
}

function summarizeSortedDurations(sorted: readonly number[]): LatencySampleSummary | null {
  if (sorted.length === 0) return null;
  const avgMs = Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length);
  const p50Ms = sorted[Math.floor((sorted.length - 1) / 2)];
  const p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  return {
    count: sorted.length,
    avgMs,
    p50Ms,
    p95Ms,
  };
}

/**
 * Computes sample count, arithmetic mean, median (P50), and 95th percentile (P95)
 * across positive finite durations (in milliseconds). Returns `null` when empty.
 */
export function summarizeLatencySample(
  durations: readonly number[]
): LatencySampleSummary | null {
  return summarizeSortedDurations(cleanSortedDurations(durations));
}

export interface LatencyBreakdown {
  /** Raw arithmetic mean across all measured durations */
  avgMs: number;
  /** Median latency after separating any cold-start initialization outlier */
  warmP50Ms: number;
  /** 95th percentile latency across warm (steady-state) runs */
  warmP95Ms: number;
  /** Detected or explicitly measured cold-start / model-load duration, if present */
  coldStartMs: number | null;
  /** True when at least one run exhibited a >= 3.5x cold-start spike */
  hasColdStartOutlier: boolean;
}

/**
 * Splits raw per-scene / per-sample latencies into steady-state (Warm P50 / P95)
 * and Cold Start initialization outliers so a single 25-30s model load does not
 * make a fast 285ms engine look slower than a 480ms engine.
 */
export function computeLatencyBreakdown(
  durations: readonly number[],
  explicit?: {
    coldStartMs?: number | null;
    warmLatencies?: readonly number[];
  }
): LatencyBreakdown {
  const sortedAll = cleanSortedDurations(durations);
  const allSummary = summarizeSortedDurations(sortedAll);

  if (!allSummary) {
    return {
      avgMs: 0,
      warmP50Ms: 0,
      warmP95Ms: 0,
      coldStartMs: explicit?.coldStartMs ?? null,
      hasColdStartOutlier: Boolean(explicit?.coldStartMs),
    };
  }

  const avgMs = allSummary.avgMs;

  // If explicit warm run latencies were recorded (e.g. warmup run + steady runs), trust them directly.
  if (explicit?.warmLatencies && explicit.warmLatencies.length > 0) {
    const warmSummary = summarizeLatencySample(explicit.warmLatencies);
    if (warmSummary) {
      const cold = explicit.coldStartMs ?? null;
      return {
        avgMs,
        warmP50Ms: warmSummary.p50Ms,
        warmP95Ms: warmSummary.p95Ms,
        coldStartMs: cold,
        hasColdStartOutlier: Boolean(cold && cold >= Math.max(1200, warmSummary.p50Ms * 3)),
      };
    }
  }

  const rawMedian = allSummary.p50Ms;
  const maxVal = sortedAll[sortedAll.length - 1];

  // Retroactive cold-start outlier separation for legacy empirical logs:
  // If n >= 4 and max is >= max(1200ms, 3.5 * median), separate cold-start outlier(s).
  if (sortedAll.length >= 4 && maxVal >= Math.max(1200, rawMedian * 3.5)) {
    const threshold = Math.max(1200, rawMedian * 3.5);
    const warm = sortedAll.filter((v) => v < threshold);
    const outliers = sortedAll.filter((v) => v >= threshold);
    const warmSummary = warm.length >= 2 && outliers.length > 0 ? summarizeSortedDurations(warm) : null;
    if (warmSummary) {
      const coldStartMs = outliers[outliers.length - 1];
      return {
        avgMs,
        warmP50Ms: warmSummary.p50Ms,
        warmP95Ms: warmSummary.p95Ms,
        coldStartMs,
        hasColdStartOutlier: true,
      };
    }
  }

  return {
    avgMs,
    warmP50Ms: rawMedian,
    warmP95Ms: allSummary.p95Ms,
    coldStartMs: explicit?.coldStartMs ?? null,
    hasColdStartOutlier: false,
  };
}

/**
 * Computes line-count alignment percentage (0..100) for numbered subtitle/dialogue
 * or HUD batch responses when exact 1:1 count alignment fails.
 */
export function computeLineAlignmentPct(
  parsedCount: number,
  expectedCount: number,
  aligned: boolean,
  mismatchScale = 65
): number {
  if (expectedCount === 0 || aligned) return 100;
  return Math.max(
    0,
    Math.round(
      (1 - Math.abs(parsedCount - expectedCount) / Math.max(1, expectedCount)) * mismatchScale
    )
  );
}

/**
 * Scores total warm OCR stage latency (0..100, clamped >= 35) for 2-stage
 * hybrid vs single-stage comparison benchmarks.
 */
export function computeHybridStageSpeedScore(durationMs: number): number {
  if (durationMs <= 300) return 98;
  if (durationMs <= 900) {
    return Math.round(95 - ((durationMs - 300) / 600) * 20);
  }
  return Math.max(35, Math.round(75 - ((durationMs - 900) / 1500) * 35));
}

/**
 * TypeScript mirror of Visiglot's `clean_ocr_text` (`src-tauri/src/ocr/cleaner.rs`)
 * and `strip_trailing_ui_icon_tokens` (`src-tauri/src/ocr/layout_engine.rs`).
 */
export function cleanOcrTextVisiglot(rawText: string): {
  cleaned: string;
  strippedIconArtifacts: number;
  strippedNoiseLines: number;
} {
  if (!rawText) {
    return { cleaned: '', strippedIconArtifacts: 0, strippedNoiseLines: 0 };
  }

  let strippedIconArtifacts = 0;
  let strippedNoiseLines = 0;

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const cleanedLines: string[] = [];

  const leadingIcons = ['🔍 ', 'Q ', 'q ', 'o ', '+ ', '> ', '» '];
  const trailingIcons = [
    ' ▼',
    ' ▶',
    ' ◀',
    ' ▲',
    ' ⌄',
    ' ✕',
    ' ✖',
    ' ×',
    ' v',
    ' V',
    ' >',
    ' <',
    ' ^',
    ' x',
    ' +',
    ' |',
  ];

  for (const line of lines) {
    // Pure symbol/border noise line check (mirrors cleaner.rs)
    const isPureNoise = /^[\s\p{P}\p{S}·•°¬¦§©®™—–…»«丨]+$/u.test(line);
    if (isPureNoise) {
      strippedNoiseLines++;
      continue;
    }

    const sBase = line
      .replace(/^[|¦丨]+/, '')
      .replace(/[|¦丨]+$/, '')
      .trim();
    let s = sBase;

    for (const prefix of leadingIcons) {
      if (s.startsWith(prefix) && s.length > prefix.length + 2) {
        s = s.slice(prefix.length).trimStart();
        strippedIconArtifacts++;
        break;
      }
    }

    for (const suffix of trailingIcons) {
      if (s.endsWith(suffix) && s.length > suffix.length + 2) {
        s = s.slice(0, s.length - suffix.length).trimEnd();
        strippedIconArtifacts++;
        break;
      }
    }

    // Collapse stuttering characters (>2 repeats -> 2, mirrors collapse_repeated_chars)
    let collapsed = '';
    let prevChar = '';
    let runLen = 0;
    for (const ch of s) {
      if (ch === prevChar) {
        runLen++;
      } else {
        prevChar = ch;
        runLen = 1;
      }
      if (runLen <= 2) {
        collapsed += ch;
      }
    }

    if (collapsed.trim()) {
      cleanedLines.push(collapsed.trim());
    }
  }

  return {
    cleaned: cleanedLines.join('\n').trim(),
    strippedIconArtifacts,
    strippedNoiseLines,
  };
}

export function hasUiIconContamination(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  return (
    /^(?:🔍|Q|o|\+|>|»)\s+\S{3,}/.test(t) ||
    /\S{3,}\s+(?:▼|▶|◀|▲|⌄|✕|✖|×|v|V|>|<|\^|\|)$/.test(t)
  );
}

export interface AggregatedBlockMatch {
  blockId: string;
  matchedLines: OcrLineLike[];
  /** Union bounding box of all OCR lines assigned to this multi-line GT block */
  unionRect: Rect | null;
  /** Real Rust layout_engine.rs union of `inpaint_bounds` when available */
  realInpaintBounds?: Rect | null;
  /** Real Rust layout_engine.rs union of `safe_bounds` when available */
  realSafeBounds?: Rect | null;
  /** Real Rust layout_engine.rs union of `tight_bounds` when available */
  realTightBounds?: Rect | null;
  /** Reading-order joined OCR text */
  recognizedText: string;
  /** True when a single OCR box spanned across 2+ distinct GT blocks (column/button over-merge) */
  overMergedWith: string[];
  /** Count of raw lines inside this block (>1 indicates fragmented/unmerged multi-line output) */
  fragmentCount: number;
  hasIconNoise: boolean;
}

export interface SceneBlockMatchReport {
  matchesByBlockId: Record<string, AggregatedBlockMatch>;
  overMergeCount: number;
  iconNoiseCount: number;
  /** 0..100 score reflecting column/widget boundary preservation & absence of UI icon junk */
  separationScore: number;
}

function unionOptionalRects(rects: readonly (Rect | undefined)[]): Rect | null {
  const valid = rects.filter(
    (r): r is Rect => Boolean(r && Number.isFinite(r.x) && Number.isFinite(r.y) && r.w > 0 && r.h > 0)
  );
  if (valid.length === 0) return null;
  const minX = Math.min(...valid.map((r) => r.x));
  const minY = Math.min(...valid.map((r) => r.y));
  const maxX = Math.max(...valid.map((r) => r.x + r.w));
  const maxY = Math.max(...valid.map((r) => r.y + r.h));
  return {
    x: Math.round(minX),
    y: Math.round(minY),
    w: Math.round(Math.max(1, maxX - minX)),
    h: Math.round(Math.max(1, maxY - minY)),
  };
}

/**
 * Assigns raw OCR lines to Ground-Truth multi-line blocks, aggregates fragmented lines into a
 * single union box + reading-order text, and explicitly detects over-merging across columns/buttons.
 */
export function matchOcrLinesToBlocks(
  blocks: readonly GtBlockLike[],
  realLines: readonly OcrLineLike[]
): SceneBlockMatchReport {
  if (blocks.length === 0) {
    return {
      matchesByBlockId: {},
      overMergeCount: 0,
      iconNoiseCount: 0,
      separationScore: 100,
    };
  }
  const assignedLines = new Map<string, OcrLineLike[]>();
  const overMergeLinks = new Map<string, Set<string>>();

  for (const blk of blocks) {
    assignedLines.set(blk.id, []);
    overMergeLinks.set(blk.id, new Set());
  }

  let overMergeEvents = 0;
  let iconNoiseCount = 0;

  for (const line of realLines) {
    if (!line.text || !line.text.trim()) continue;
    if (hasUiIconContamination(line.text)) {
      iconNoiseCount++;
    }

    const lineRect: Rect = {
      x: line.x,
      y: line.y,
      w: Math.max(1, line.width),
      h: Math.max(1, line.height),
    };
    const lineArea = lineRect.w * lineRect.h;
    const lineCx = lineRect.x + lineRect.w / 2;
    const lineCy = lineRect.y + lineRect.h / 2;

    const overlappingBlocks: Array<{ blk: GtBlockLike; overlapLineRatio: number; centerInside: boolean }> = [];

    for (const blk of blocks) {
      // Allow slight 6px tolerance around tightBounds for subpixel OCR padding
      const expandedTight: Rect = {
        x: blk.tightBounds.x - 6,
        y: blk.tightBounds.y - 6,
        w: blk.tightBounds.w + 12,
        h: blk.tightBounds.h + 12,
      };
      const inter = computeRectIntersectionArea(lineRect, expandedTight);
      const overlapLineRatio = inter / Math.max(1, lineArea);
      const overlapBlockRatio = inter / Math.max(1, blk.tightBounds.w * blk.tightBounds.h);
      const centerInside =
        lineCx >= expandedTight.x &&
        lineCx <= expandedTight.x + expandedTight.w &&
        lineCy >= expandedTight.y &&
        lineCy <= expandedTight.y + expandedTight.h;

      if (centerInside || overlapLineRatio >= 0.25 || overlapBlockRatio >= 0.3) {
        overlappingBlocks.push({ blk, overlapLineRatio, centerInside });
      }
    }

    // Check for over-merging across 2+ distinct GT blocks
    if (overlappingBlocks.length >= 2) {
      const strongOverlaps = overlappingBlocks.filter(
        (o) => o.overlapLineRatio >= 0.16 || o.centerInside
      );
      if (strongOverlaps.length >= 2) {
        overMergeEvents++;
        for (let i = 0; i < strongOverlaps.length; i++) {
          for (let j = i + 1; j < strongOverlaps.length; j++) {
            overMergeLinks.get(strongOverlaps[i].blk.id)?.add(strongOverlaps[j].blk.id);
            overMergeLinks.get(strongOverlaps[j].blk.id)?.add(strongOverlaps[i].blk.id);
          }
        }
      }
    }

    if (overlappingBlocks.length > 0) {
      overlappingBlocks.sort((a, b) => {
        if (a.centerInside !== b.centerInside) return a.centerInside ? -1 : 1;
        return b.overlapLineRatio - a.overlapLineRatio;
      });
      assignedLines.get(overlappingBlocks[0].blk.id)?.push(line);
      continue;
    }

    // Proximity fallback when bounding box shifted slightly outside expandedTight
    let nearestBlk: GtBlockLike | null = null;
    let bestDist = Infinity;
    for (const blk of blocks) {
      const bx = blk.tightBounds.x + blk.tightBounds.w / 2;
      const by = blk.tightBounds.y + blk.tightBounds.h / 2;
      const distY = Math.abs(lineCy - by);
      const distX = Math.abs(lineCx - bx);
      const maxAllowY = Math.max(24, blk.tightBounds.h * 0.9);
      const maxAllowX = Math.max(60, blk.tightBounds.w * 0.75);
      if (distY <= maxAllowY && distX <= maxAllowX) {
        const scoreDist = distY * 2 + distX * 0.4;
        if (scoreDist < bestDist) {
          bestDist = scoreDist;
          nearestBlk = blk;
        }
      }
    }
    if (nearestBlk) {
      assignedLines.get(nearestBlk.id)?.push(line);
    }
  }

  const matchesByBlockId: Record<string, AggregatedBlockMatch> = {};
  for (const blk of blocks) {
    const lines = [...(assignedLines.get(blk.id) || [])];
    // Sort in reading order: top-to-bottom (tolerant of slight baseline jitter), then left-to-right
    lines.sort((a, b) => {
      const rowTol = Math.max(6, Math.min(a.height, b.height) * 0.45);
      if (Math.abs(a.y - b.y) > rowTol) return a.y - b.y;
      return a.x - b.x;
    });

    let unionRect: Rect | null = null;
    if (lines.length > 0) {
      const minX = Math.min(...lines.map((l) => l.x));
      const minY = Math.min(...lines.map((l) => l.y));
      const maxX = Math.max(...lines.map((l) => l.x + Math.max(1, l.width)));
      const maxY = Math.max(...lines.map((l) => l.y + Math.max(1, l.height)));
      unionRect = {
        x: Math.round(minX),
        y: Math.round(minY),
        w: Math.round(Math.max(1, maxX - minX)),
        h: Math.round(Math.max(1, maxY - minY)),
      };
    }

    const rawJoined = lines.map((l) => l.text.trim()).filter(Boolean).join(' ');
    const blockHasIconNoise = lines.some((l) => hasUiIconContamination(l.text));

    matchesByBlockId[blk.id] = {
      blockId: blk.id,
      matchedLines: lines,
      unionRect,
      realInpaintBounds: unionOptionalRects(lines.map((l) => l.inpaint_bounds)),
      realSafeBounds: unionOptionalRects(lines.map((l) => l.safe_bounds)),
      realTightBounds: unionOptionalRects(lines.map((l) => l.tight_bounds)),
      recognizedText: rawJoined,
      overMergedWith: Array.from(overMergeLinks.get(blk.id) || []),
      fragmentCount: lines.length,
      hasIconNoise: blockHasIconNoise,
    };
  }

  const separationPenalty = overMergeEvents * 22 + iconNoiseCount * 8;
  const separationScore = Math.max(0, Math.min(100, Math.round(100 - separationPenalty)));

  return {
    matchesByBlockId,
    overMergeCount: overMergeEvents,
    iconNoiseCount,
    separationScore,
  };
}

export interface OcrSceneBlockEvaluation<TBlock extends GtBlockLike> {
  block: TBlock;
  accuracy: number;
  unionRect: Rect | null;
  match: AggregatedBlockMatch | null;
}

export interface OcrSceneEvaluation<TBlock extends GtBlockLike> {
  matchReport: SceneBlockMatchReport | null;
  blockEvaluations: OcrSceneBlockEvaluation<TBlock>[];
}

/**
 * Evaluates all Ground-Truth blocks of a measured OCR scene using bounding-box
 * aggregation (`matchOcrLinesToBlocks`) when line boxes exist, or plain-text line
 * matching fallback for text-only engines, returning both the full match report
 * and per-block CER-derived evaluations.
 */
export function evaluateOcrScene<TBlock extends GtBlockLike>(
  blocks: readonly TBlock[],
  rawScene: {
    lines?: readonly OcrLineLike[] | null;
    recognizedText?: string | null;
  },
  findPlainTextAccuracy: (
    sourceText: string,
    plainLines: string[],
    fullText: string
  ) => number
): OcrSceneEvaluation<TBlock> {
  const lines = Array.isArray(rawScene.lines) ? rawScene.lines : [];
  const hasBoxes = lines.length > 0;
  const matchReport = hasBoxes ? matchOcrLinesToBlocks(blocks, lines) : null;
  const recognizedText = rawScene.recognizedText || '';
  const plainLines = !hasBoxes
    ? recognizedText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
  const hasPlainText = recognizedText.trim().length > 0;

  const blockEvaluations = blocks.map((block) => {
    let accuracy = 0;
    let unionRect: Rect | null = null;
    let match: AggregatedBlockMatch | null = null;
    if (matchReport) {
      const agg = matchReport.matchesByBlockId[block.id];
      if (agg?.unionRect) {
        accuracy = Math.max(0, 100 - computeCer(agg.recognizedText, block.sourceText));
        unionRect = agg.unionRect;
        match = agg;
      }
    } else if (hasPlainText) {
      accuracy = findPlainTextAccuracy(block.sourceText, plainLines, recognizedText);
    }
    return { block, accuracy, unionRect, match };
  });

  return { matchReport, blockEvaluations };
}

/**
 * Evaluates all Ground-Truth blocks of a measured OCR scene using bounding-box
 * aggregation (`matchOcrLinesToBlocks`) when line boxes exist, or plain-text line
 * matching fallback for text-only engines, returning CER-derived accuracy per block.
 */
export function evaluateOcrSceneBlocks<TBlock extends GtBlockLike>(
  blocks: readonly TBlock[],
  rawScene: {
    lines?: readonly OcrLineLike[] | null;
    recognizedText?: string | null;
  },
  findPlainTextAccuracy: (
    sourceText: string,
    plainLines: string[],
    fullText: string
  ) => number
): OcrSceneBlockEvaluation<TBlock>[] {
  return evaluateOcrScene(blocks, rawScene, findPlainTextAccuracy).blockEvaluations;
}

/**
 * Resolves the real OCR language parameter for a scene so mixed/CJK scenes
 * (e.g. `scene_manga_bubbles` containing `ja` and `zh`) use `'auto'` instead
 * of a hardcoded `'eng'` call.
 */
export function resolveSceneOcrLang(scene: {
  id?: string;
  backgroundKind?: string;
  blocks: readonly { lang: string }[];
}): string {
  if (scene.blocks.length === 0) {
    if (scene.id?.includes('manga') || scene.backgroundKind === 'manga_screentone') {
      return 'ja';
    }
    return 'eng';
  }
  const langs = new Set(scene.blocks.map((b) => b.lang.toLowerCase()));
  if (langs.size === 1) {
    const only = Array.from(langs)[0];
    if (only === 'en') return 'eng';
    return only;
  }
  return 'auto';
}

/**
 * Scales OCR overallScore fairly when an engine has only succeeded on a subset of benchmark scenes
 * (mirroring translator `coverageRatio` reliability scaling).
 */
export function computeOcrCoverageAdjustedScore(
  rawNonSpeedQuality: number,
  speedScore: number,
  testedScenesCount: number,
  totalScenesCount: number
): {
  coverageRatio: number;
  reliabilityScore: number;
  overallScore: number;
} {
  const safeTotal = Math.max(1, totalScenesCount);
  const coverageRatio = Math.min(1, Math.max(0, testedScenesCount / safeTotal));
  const reliabilityScore = Math.round(coverageRatio * 100);
  // Weighted coverage multiplier preserves partial plain-text differentiation while penalizing 1/12 or 2/12 cherry-picks
  const coverageMultiplier = 0.68 + 0.32 * coverageRatio;
  const overallScore = Number(
    (
      rawNonSpeedQuality * coverageMultiplier +
      speedScore * 0.1 +
      reliabilityScore * 0.06
    ).toFixed(1)
  );
  return {
    coverageRatio: Number(coverageRatio.toFixed(2)),
    reliabilityScore,
    overallScore: Math.max(0, Math.min(100, overallScore)),
  };
}

// ---------------------------------------------------------------------------
// Subtitle Chunk Integrity Evaluator (mirrors src-tauri/src/subtitles/chunk_manager.rs)
// ---------------------------------------------------------------------------

export interface SubtitleChunkLineExpectation {
  index: number;
  sourceText: string;
  requiredTags: string[];
  requiredTerms: string[];
}

export interface SubtitleChunkEvaluation {
  expectedCount: number;
  parsedCount: number;
  parsedLines: string[];
  lineAlignmentPct: number;
  assTagPreservationPct: number;
  termAccuracyPct: number;
  charLimitCompliancePct: number;
  compositeScore: number;
  alignmentError: string | null;
}

const THINKING_LINE_RE =
  /^(?:(?:my[sś]lano\s+przez|my[sś]la(?:[łl]a?|[łl]o|li)?\s+przez|my[sś]li(?:\s+przez)?|pracuj(?:[aą]|c|[ąa]c)?(?:\s+przez)?|working(?:\s+for)?|thought\s+for|thinking(?:\s+for)?)\s+\d+(?:[.,]\d+)?\s*(?:s|sec|secs|second|seconds|sek|sekund(?:a|y|e)?)\b.*|(?:pracuj(?:[aą]|c|[ąa]c)|thinking|thought|my[sś]l(?:enie|e|ano))\s*\.\.\.*)$/i;

/**
 * Parses a multi-line numbered translator output using the exact 4-tier strategy
 * from Visiglot's Rust `ChunkManager::parse_translation_response`.
 */
export function parseSubtitleChunkResponse(
  rawResponse: string,
  expectedCount: number
): { aligned: boolean; lines: string[]; error: string | null } {
  const sanitized = rawResponse
    .split(/\r?\n/)
    .filter((l) => !THINKING_LINE_RE.test(l.trim()))
    .join('\n')
    .trim();

  if (!sanitized) {
    return {
      aligned: false,
      lines: [],
      error: `Pusta odpowiedź (oczekiwano ${expectedCount} linii)`,
    };
  }

  // 1. Standard numbered lines ("1. text")
  let translations: string[] = [];
  let sawNumber = false;
  for (const line of sanitized.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^\d+\.\s*(.*)$/);
    if (m) {
      sawNumber = true;
      translations.push(m[1].trim());
    } else if (sawNumber && translations.length > 0) {
      translations[translations.length - 1] += ` ${trimmed}`;
    }
  }

  // 2. Inline numbered ("1. text 2. text")
  if (translations.length !== expectedCount) {
    const inlineMatches = Array.from(sanitized.matchAll(/(?:^|\s)\d+\.\s*/g));
    if (inlineMatches.length > 1) {
      const inlineList: string[] = [];
      for (let i = 0; i < inlineMatches.length; i++) {
        const start = (inlineMatches[i].index ?? 0) + inlineMatches[i][0].length;
        const end = i + 1 < inlineMatches.length ? (inlineMatches[i + 1].index ?? sanitized.length) : sanitized.length;
        const seg = sanitized.slice(start, end).trim();
        if (seg) inlineList.push(seg);
      }
      if (inlineList.length === expectedCount) {
        translations = inlineList;
      }
    }
  }

  // 3. Separator " ∞ "
  if (translations.length !== expectedCount && sanitized.includes(' ∞ ')) {
    const sepList = sanitized
      .split(' ∞ ')
      .map((s) => s.trim())
      .filter(Boolean);
    if (sepList.length === expectedCount) {
      translations = sepList;
    }
  }

  // 4. Plain line-by-line fallback
  if (translations.length !== expectedCount) {
    const plainLines = sanitized
      .split(/\r?\n/)
      .map((l) => l.trim().replace(/^\d+\.\s*/, ''))
      .filter(Boolean);
    if (plainLines.length === expectedCount) {
      translations = plainLines;
    }
  }

  if (translations.length === expectedCount) {
    return { aligned: true, lines: translations, error: null };
  }

  return {
    aligned: false,
    lines: translations,
    error: `Niezgodność liczby linii: oczekiwano ${expectedCount}, otrzymano ${translations.length}`,
  };
}

export function evaluateSubtitleChunkBatch(
  rawResponse: string,
  expectedLines: readonly SubtitleChunkLineExpectation[],
  lineCharLimit = 46
): SubtitleChunkEvaluation {
  const expectedCount = expectedLines.length;
  const parsed = parseSubtitleChunkResponse(rawResponse, expectedCount);
  const parsedCount = parsed.lines.length;

  const lineAlignmentPct = computeLineAlignmentPct(
    parsedCount,
    expectedCount,
    parsed.aligned
  );

  let totalTags = 0;
  let keptTags = 0;
  let totalTerms = 0;
  let keptTerms = 0;
  let withinCharLimit = 0;

  for (let i = 0; i < expectedLines.length; i++) {
    const exp = expectedLines[i];
    const hyp = (parsed.lines[i] || '').trim();

    for (const tag of exp.requiredTags) {
      totalTags++;
      if (hyp.includes(tag)) keptTags++;
    }
    for (const termGroup of exp.requiredTerms) {
      totalTerms++;
      if (matchesTermBoundary(hyp, termGroup)) {
        keptTerms++;
      }
    }

    const strippedHyp = hyp.replace(ASS_TAG_RE, '').trim();
    if (hyp.length > 0 && strippedHyp.length <= lineCharLimit) {
      withinCharLimit++;
    }
  }

  const assTagPreservationPct =
    totalTags > 0 ? Math.round((keptTags / totalTags) * 100) : 100;
  const termAccuracyPct =
    totalTerms > 0 ? Math.round((keptTerms / totalTerms) * 100) : 100;
  const charLimitCompliancePct =
    expectedCount > 0 ? Math.round((withinCharLimit / expectedCount) * 100) : 100;

  const compositeScore = Number(
    (
      lineAlignmentPct * 0.4 +
      assTagPreservationPct * 0.3 +
      termAccuracyPct * 0.2 +
      charLimitCompliancePct * 0.1
    ).toFixed(1)
  );

  return {
    expectedCount,
    parsedCount,
    parsedLines: parsed.lines,
    lineAlignmentPct,
    assTagPreservationPct,
    termAccuracyPct,
    charLimitCompliancePct,
    compositeScore,
    alignmentError: parsed.error,
  };
}

// ---------------------------------------------------------------------------
// Game HUD Multi-Frame Stability Evaluator
// ---------------------------------------------------------------------------

export interface FrameStabilityReport {
  frameCount: number;
  matchedBlocksCount: number;
  /** Mean bounding box edge shift (px) across consecutive frames */
  avgBoxJitterPx: number;
  /** % of blocks where recognized text fluctuated between frames */
  textFlickerPct: number;
  /** Overall stability score (0..100) for Game HUD Live Capture */
  stabilityScore: number;
}

export function evaluateFrameStability(
  blocks: readonly GtBlockLike[],
  frameLineSets: readonly (readonly OcrLineLike[])[]
): FrameStabilityReport {
  if (frameLineSets.length < 2 || blocks.length === 0) {
    return {
      frameCount: frameLineSets.length,
      matchedBlocksCount: 0,
      avgBoxJitterPx: 0,
      textFlickerPct: 0,
      stabilityScore: 0,
    };
  }

  const perFrameMatches = frameLineSets.map((lines) =>
    matchOcrLinesToBlocks(blocks, lines)
  );

  let jitterSum = 0;
  let jitterPairs = 0;
  let flickerChanges = 0;
  let textPairs = 0;
  let matchedAnyCount = 0;

  for (const blk of blocks) {
    let blockSeen = false;
    for (let f = 1; f < perFrameMatches.length; f++) {
      const prev = perFrameMatches[f - 1].matchesByBlockId[blk.id];
      const curr = perFrameMatches[f].matchesByBlockId[blk.id];

      if (prev?.unionRect && curr?.unionRect) {
        blockSeen = true;
        const dx = Math.abs(prev.unionRect.x - curr.unionRect.x);
        const dy = Math.abs(prev.unionRect.y - curr.unionRect.y);
        const dw = Math.abs(prev.unionRect.w - curr.unionRect.w);
        const dh = Math.abs(prev.unionRect.h - curr.unionRect.h);
        jitterSum += (dx + dy + dw + dh) / 4;
        jitterPairs++;
      }

      if (prev && curr && (prev.recognizedText || curr.recognizedText)) {
        textPairs++;
        const a = prev.recognizedText.trim().replace(/\s+/g, ' ');
        const b = curr.recognizedText.trim().replace(/\s+/g, ' ');
        if (a !== b) {
          flickerChanges++;
        }
      }
    }
    if (blockSeen) matchedAnyCount++;
  }

  const avgBoxJitterPx =
    jitterPairs > 0 ? Number((jitterSum / jitterPairs).toFixed(2)) : 0;
  const textFlickerPct =
    textPairs > 0 ? Number(((flickerChanges / textPairs) * 100).toFixed(1)) : 0;

  const stabilityScore =
    jitterPairs === 0 && textPairs === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(100 - avgBoxJitterPx * 6.5 - textFlickerPct * 0.65)
          )
        );

  return {
    frameCount: frameLineSets.length,
    matchedBlocksCount: matchedAnyCount,
    avgBoxJitterPx,
    textFlickerPct,
    stabilityScore,
  };
}

// ---------------------------------------------------------------------------
// Chatty LLM & Untranslated Leakage Penalty Detector
// ---------------------------------------------------------------------------

export interface TranslationQualityPenaltyDetails {
  chattyPenalty: number;
  untranslatedPenalty: number;
  cjkLeakPct: number;
  hasChattyPreamble: boolean;
  hasMarkdownFence: boolean;
  isUnderTranslated: boolean;
}

const CHATTY_PREAMBLE_RE =
  /^(?:oto\s+t[łl]umaczeni[ea]|t[łl]umaczeni[ea](?:\s+na\s+polski)?|here\s+is\s+the\s+translation|translation|przek[łl]ad|wyja[śs]nienie)\s*:/i;

const CHATTY_NOTE_RE =
  /(?:\r?\n\s*(?:uwaga|wyja[śs]nienie|komentarz|note|explanation)\s*:)/i;

export function assessTranslationPenalties(
  hypothesis: string,
  sourceText: string,
  sourceLang: string,
  targetLang = 'pl'
): TranslationQualityPenaltyDetails {
  const hyp = hypothesis.trim();
  const src = sourceText.trim();
  if (!hyp) {
    return {
      chattyPenalty: 0,
      untranslatedPenalty: 35,
      cjkLeakPct: 0,
      hasChattyPreamble: false,
      hasMarkdownFence: false,
      isUnderTranslated: true,
    };
  }

  let chattyPenalty = 0;
  const hasMarkdownFence = /```/.test(hyp);
  const hasChattyPreamble =
    CHATTY_PREAMBLE_RE.test(hyp) || CHATTY_NOTE_RE.test(hyp);

  if (hasMarkdownFence) chattyPenalty += 14;
  if (hasChattyPreamble) chattyPenalty += 16;
  chattyPenalty = Math.min(30, chattyPenalty);

  // Detect untranslated foreign scripts (CJK / Hangul / Cyrillic / Arabic) when translating to Latin target (pl/en/de/fr)
  const nonAsciiForeignMatches =
    hyp.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]/g) ||
    [];
  const hypNoSpaceLen = Math.max(1, hyp.replace(/\s+/g, '').length);
  const foreignCharsCount = nonAsciiForeignMatches.length;
  const cjkLeakPct =
    targetLang.toLowerCase() === 'pl' || targetLang.toLowerCase() === 'en'
      ? Number(((foreignCharsCount / hypNoSpaceLen) * 100).toFixed(1))
      : 0;

  // Detect exact or near copy-paste of long source text
  const normHypLower = hyp.toLowerCase().replace(/\s+/g, ' ');
  const normSrcLower = src.toLowerCase().replace(/\s+/g, ' ');
  const isSourceEcho =
    normSrcLower.length >= 12 &&
    sourceLang.toLowerCase() !== targetLang.toLowerCase() &&
    normHypLower === normSrcLower;

  let untranslatedPenalty = 0;
  let isUnderTranslated = false;

  if (isSourceEcho) {
    untranslatedPenalty = 35;
    isUnderTranslated = true;
  } else if (cjkLeakPct >= 25) {
    untranslatedPenalty = Math.min(32, Math.round(cjkLeakPct * 0.45));
    isUnderTranslated = true;
  } else if (cjkLeakPct >= 8) {
    untranslatedPenalty = Math.round(cjkLeakPct * 0.35);
    isUnderTranslated = true;
  }

  return {
    chattyPenalty,
    untranslatedPenalty,
    cjkLeakPct,
    hasChattyPreamble,
    hasMarkdownFence,
    isUnderTranslated,
  };
}

// ---------------------------------------------------------------------------
// Translator Burst 5x Stress Evaluator (Rate Limit / 429 & Latency Degradation)
// ---------------------------------------------------------------------------

export interface BurstStressTrial {
  success: boolean;
  durationMs: number;
  error?: string;
  emptyOrUntranslated?: boolean;
}

export interface BurstStressReport {
  translatorId: string;
  testedAt: string;
  requestsCount: number;
  successCount: number;
  rateLimitedCount: number;
  burstSuccessRatePct: number;
  baselineMs: number;
  burstP95Ms: number;
  degradationRatio: number;
  burstScore: number;
  errors: string[];
}

export function evaluateBurstStressResult(
  translatorId: string,
  trials: readonly BurstStressTrial[]
): BurstStressReport {
  const requestsCount = trials.length;
  if (requestsCount === 0) {
    return {
      translatorId,
      testedAt: new Date().toISOString(),
      requestsCount: 0,
      successCount: 0,
      rateLimitedCount: 0,
      burstSuccessRatePct: 0,
      baselineMs: 0,
      burstP95Ms: 0,
      degradationRatio: 1,
      burstScore: 0,
      errors: [],
    };
  }

  let successCount = 0;
  let rateLimitedCount = 0;
  const successDurations: number[] = [];
  const errors: string[] = [];

  for (const tr of trials) {
    const errText = (tr.error || '').trim();
    if (/\b429\b|too many requests|rate limit|41005|quota/i.test(errText)) {
      rateLimitedCount++;
    }
    if (errText && !errors.includes(errText)) {
      errors.push(errText);
    }
    if (tr.success && !tr.emptyOrUntranslated) {
      successCount++;
      if (Number.isFinite(tr.durationMs) && tr.durationMs > 0) {
        successDurations.push(Math.round(tr.durationMs));
      }
    }
  }

  const burstSuccessRatePct = Math.round((successCount / requestsCount) * 100);
  const baselineMs =
    successDurations.length > 0 ? Math.max(1, successDurations[0]) : 0;
  const burstP95Ms = summarizeLatencySample(successDurations)?.p95Ms ?? 0;
  const degradationRatio =
    baselineMs > 0 && burstP95Ms > 0
      ? Number((burstP95Ms / baselineMs).toFixed(2))
      : 1;

  const degPenalty = Math.max(0, (degradationRatio - 1.4) * 14);
  const ratePenalty = rateLimitedCount * 15;
  const burstScore = Math.max(
    0,
    Math.min(100, Math.round(burstSuccessRatePct - degPenalty - ratePenalty))
  );

  return {
    translatorId,
    testedAt: new Date().toISOString(),
    requestsCount,
    successCount,
    rateLimitedCount,
    burstSuccessRatePct,
    baselineMs,
    burstP95Ms,
    degradationRatio,
    burstScore,
    errors,
  };
}

// ---------------------------------------------------------------------------
// Hardware/Profile Consistency & Incremental Missing-Scene Helper
// ---------------------------------------------------------------------------

export interface ProfileConsistencyAssessment {
  hasWarning: boolean;
  warningKind: 'device_mismatch' | 'partial_legacy' | 'stale_schema' | null;
  severity: 'info' | 'warning';
  title: string;
  message: string;
  missingCount: number;
  recordedDevice: string | null;
  activeDevice: string | null;
}

export function getMissingSceneIds(
  allSceneIds: readonly string[],
  recordedScenes?: Record<string, { success?: boolean }> | null
): string[] {
  if (!recordedScenes) return [...allSceneIds];
  return allSceneIds.filter((id) => !recordedScenes[id]?.success);
}

export function assessProfileConsistency(params: {
  id: string;
  tested: boolean;
  testedScenesCount: number;
  totalScenesCount: number;
  warmP50Ms?: number;
  executionProfile?: { device?: string; tier?: string } | null;
  activeDevice?: string | null;
  datasetVersion?: string | null;
  currentSchemaVersion: string;
}): ProfileConsistencyAssessment {
  const missingCount = Math.max(
    0,
    params.totalScenesCount - params.testedScenesCount
  );

  if (!params.tested) {
    return {
      hasWarning: false,
      warningKind: null,
      severity: 'info',
      title: '',
      message: '',
      missingCount: params.totalScenesCount,
      recordedDevice: params.executionProfile?.device ?? null,
      activeDevice: params.activeDevice ?? null,
    };
  }

  // Infer CPU vs DirectML when baseline measurements didn't record explicit executionProfile
  let recordedDevice = params.executionProfile?.device?.toLowerCase() ?? null;
  if (!recordedDevice && params.id.toLowerCase().startsWith('pp_ocrv6')) {
    if (params.warmP50Ms && params.warmP50Ms > 1800) {
      recordedDevice = 'cpu';
    } else if (params.warmP50Ms && params.warmP50Ms < 750 && params.id.includes(':medium')) {
      recordedDevice = 'directml';
    }
  }

  const activeDevice = params.activeDevice?.toLowerCase() ?? null;

  if (
    recordedDevice &&
    activeDevice &&
    recordedDevice !== 'cloud' &&
    activeDevice !== 'cloud' &&
    recordedDevice !== activeDevice
  ) {
    return {
      hasWarning: true,
      warningKind: 'device_mismatch',
      severity: 'warning',
      title: `${recordedDevice.toUpperCase()} vs ${activeDevice.toUpperCase()}`,
      message: `Zmierzono na ${recordedDevice.toUpperCase()}, lecz w Ustawieniach wybrano ${activeDevice.toUpperCase()} — uruchom ponownie dla porównania 1:1.`,
      missingCount,
      recordedDevice,
      activeDevice,
    };
  }

  if (missingCount > 0) {
    return {
      hasWarning: true,
      warningKind: 'partial_legacy',
      severity: 'warning',
      title: `Częściowy zestaw ${params.testedScenesCount}/${params.totalScenesCount}`,
      message: `Pomiar pochodzi ze starszego zestawu — brakuje ${missingCount} nowych scen (np. ARPG/Manhwa/FPS/Tabele).`,
      missingCount,
      recordedDevice,
      activeDevice,
    };
  }

  if (
    params.datasetVersion &&
    params.datasetVersion !== params.currentSchemaVersion
  ) {
    return {
      hasWarning: true,
      warningKind: 'stale_schema',
      severity: 'info',
      title: `Starsza wersja schematu (${params.datasetVersion})`,
      message: `Dane z poprzedniej wersji schematu — zalecane odświeżenie do ${params.currentSchemaVersion}.`,
      missingCount,
      recordedDevice,
      activeDevice,
    };
  }

  return {
    hasWarning: false,
    warningKind: null,
    severity: 'info',
    title: '',
    message: '',
    missingCount: 0,
    recordedDevice,
    activeDevice,
  };
}

// ---------------------------------------------------------------------------
// Placeholder & Keybind Preservation ([SHIFT], [E], %s, %d, {0}, +15%)
// ---------------------------------------------------------------------------

export interface PlaceholderPreservationResult {
  preservationPct: number;
  totalTokens: number;
  preservedTokens: number;
  missingTokens: string[];
}

export function extractPlaceholderTokens(sourceText: string): string[] {
  const seen = new Set<string>();
  const tokens: string[] = [];
  const pushUnique = (tok: string) => {
    const norm = tok.trim();
    if (!norm) return;
    const key = norm.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tokens.push(norm);
    }
  };

  // Bracketed keys / UI labels like [E], [SHIFT], [RMB], [Ctrl+C] (skip ASS override tags {\...})
  const bracketMatches = sourceText.match(/\[[A-Za-z0-9_+/\- ]{1,16}\]/g) || [];
  for (const m of bracketMatches) pushUnique(m);

  // Printf & ICU placeholders: %s, %d, %.1f, {0}, {{name}}
  const fmtMatches =
    sourceText.match(/%(?:\d+\$)?[sdfu]|%[0-9]*\.[0-9]+f|\{\d+\}|\{\{[^}]+\}\}/g) || [];
  for (const m of fmtMatches) pushUnique(m);

  // Explicit signed percentage modifiers like +15%, -20%
  const modMatches = sourceText.match(/[+-]\d+(?:\.\d+)?%/g) || [];
  for (const m of modMatches) pushUnique(m);

  return tokens;
}

export function computePlaceholderPreservation(
  sourceText: string,
  translation: string
): PlaceholderPreservationResult {
  const tokens = extractPlaceholderTokens(sourceText);
  if (tokens.length === 0) {
    return {
      preservationPct: 100,
      totalTokens: 0,
      preservedTokens: 0,
      missingTokens: [],
    };
  }

  const hypTrim = translation.trim();
  const hypLower = hypTrim.toLowerCase();
  const missingTokens: string[] = [];
  let preservedTokens = 0;

  for (const tok of tokens) {
    const isFmtOrSigned =
      tok.startsWith('%') || tok.startsWith('{') || tok.startsWith('+') || tok.startsWith('-');
    const ok = isFmtOrSigned
      ? hypTrim.includes(tok) ||
        // Allow Polish decimal comma e.g. +24.5% -> +24,5%
        hypTrim.includes(tok.replace('.', ','))
      : hypLower.includes(tok.toLowerCase());
    if (ok) {
      preservedTokens++;
    } else {
      missingTokens.push(tok);
    }
  }

  return {
    preservationPct: Math.round((preservedTokens / tokens.length) * 100),
    totalTokens: tokens.length,
    preservedTokens,
    missingTokens,
  };
}

// ---------------------------------------------------------------------------
// 2-Stage Hybrid Crop Evaluation (PP-DocLayout-S -> Recognizer OCR)
// ---------------------------------------------------------------------------

export interface HybridCropTrial {
  blockId: string;
  referenceText: string;
  recognizedText: string;
  durationMs: number;
  success: boolean;
}

export interface HybridCropEvaluation {
  detectorId: string;
  recognizerId: string;
  sceneId: string;
  testedAt: string;
  detectorMs: number;
  recognizerMs: number;
  totalWarmMs: number;
  cropTotalCount: number;
  cropSuccessCount: number;
  croppedTextAccuracyPct: number;
  separationScore: number;
  hybridScore: number;
}

export function evaluateHybridCropMetrics(params: {
  detectorId: string;
  recognizerId: string;
  sceneId: string;
  detectorMs: number;
  separationScore: number;
  crops: HybridCropTrial[];
}): HybridCropEvaluation {
  const total = Math.max(1, params.crops.length);
  const okCrops = params.crops.filter((c) => c.success);
  const recognizerMs = Math.round(
    params.crops.reduce((s, c) => s + Math.max(0, c.durationMs), 0)
  );
  const totalWarmMs = Math.round(Math.max(0, params.detectorMs) + recognizerMs);

  let accSum = 0;
  for (const c of params.crops) {
    if (!c.success || !c.recognizedText.trim()) continue;
    const normRec = normalizeCompareText(c.recognizedText);
    const normRef = normalizeCompareText(c.referenceText);
    if (!normRef) continue;
    if (normRec === normRef) {
      accSum += 100;
    } else {
      const cerPct = computeCer(normRec, normRef);
      accSum += Math.max(0, 100 - cerPct);
    }
  }

  const croppedTextAccuracyPct = Math.round(accSum / total);
  const coveragePct = Math.round((okCrops.length / total) * 100);
  const speedScore = computeHybridStageSpeedScore(totalWarmMs);

  const hybridScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        croppedTextAccuracyPct * 0.45 +
          params.separationScore * 0.3 +
          coveragePct * 0.15 +
          speedScore * 0.1
      )
    )
  );

  return {
    detectorId: params.detectorId,
    recognizerId: params.recognizerId,
    sceneId: params.sceneId,
    testedAt: new Date().toISOString(),
    detectorMs: Math.round(params.detectorMs),
    recognizerMs,
    totalWarmMs,
    cropTotalCount: params.crops.length,
    cropSuccessCount: okCrops.length,
    croppedTextAccuracyPct,
    separationScore: Math.round(params.separationScore),
    hybridScore,
  };
}

// ---------------------------------------------------------------------------
// Anti-Stub / Anti-Echo, Boundary-Aware Term Matcher & Polarity Checker
// ---------------------------------------------------------------------------

export interface StubEchoCheckResult {
  isStubOrEcho: boolean;
  reason: 'empty' | 'stub_placeholder' | 'error_string' | 'source_echo' | null;
  detail?: string;
}

const STUB_PLACEHOLDER_EXACT_RE =
  /^(?:todo|tbd|n\/a|none|null|undefined|\.\.\.|—|-|\?\?\?|not[\s_]+implemented|unimplemented|opus_mt_not_loaded|not_loaded|stub_output|mock_translation)$/i;

const STUB_BRACKET_RE =
  /^\[(?:mock|stub|placeholder|untranslated|error|not[\s_]+implemented|unimplemented|opus_mt_not_loaded|not_loaded|grok ai)[^\]]*\]/i;

const ERROR_STRING_AS_TRANSLATION_RE =
  /^(?:error|b[łl][aą]d|exception|failed|timeout|http\s*[45]\d\d|unauthorized|forbidden|rate\s*limit)\s*:/i;

const ERROR_PHRASE_RE =
  /^(?:request failed|translation failed|model not loaded|not configured|service unavailable|internal server error)\b/i;

/**
 * Rejects stub/placeholder strings, raw error payloads returned as translations,
 * and verbatim echoes of the source text when translating between different languages.
 */
export function detectStubOrEchoTranslation(
  hypothesis: string,
  sourceText: string,
  sourceLang?: string,
  targetLang?: string
): StubEchoCheckResult {
  const hyp = (hypothesis || '').trim();
  const src = (sourceText || '').trim();

  if (!hyp) {
    return {
      isStubOrEcho: true,
      reason: 'empty',
      detail: 'Pusta odpowiedź tłumacza',
    };
  }

  if (STUB_PLACEHOLDER_EXACT_RE.test(hyp) || STUB_BRACKET_RE.test(hyp)) {
    return {
      isStubOrEcho: true,
      reason: 'stub_placeholder',
      detail: `Wykryto zaślepkę/stub zamiast tłumaczenia (${hyp})`,
    };
  }

  if (ERROR_STRING_AS_TRANSLATION_RE.test(hyp) || ERROR_PHRASE_RE.test(hyp)) {
    return {
      isStubOrEcho: true,
      reason: 'error_string',
      detail: 'Tłumacz zwrócił komunikat błędu zamiast przekładu',
    };
  }

  const normHyp = normalizeCompareText(hyp);
  const normSrc = normalizeCompareText(src);
  const sameLang =
    Boolean(sourceLang && targetLang && sourceLang.toLowerCase() === targetLang.toLowerCase());

  if (!sameLang && normSrc.length >= 5 && normHyp === normSrc) {
    return {
      isStubOrEcho: true,
      reason: 'source_echo',
      detail: 'Tłumacz zwrócił niezmieniony tekst źródłowy (echo)',
    };
  }

  return {
    isStubOrEcho: false,
    reason: null,
  };
}

/**
 * Matches one or more `|`-separated terms/stems against text using Unicode word/token boundaries
 * instead of naive `.includes()`, eliminating false positives like `gotowy` inside `przygotowywać`
 * or `sam` inside `sama` / `czasami`, while supporting Polish inflected >=4-char stems.
 */
export function matchesTermBoundary(
  text: string,
  termOrPatternGroup: string,
  exactWord = false
): boolean {
  if (!text || !termOrPatternGroup) return false;
  const alts = termOrPatternGroup
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  if (alts.length === 0) return false;

  for (const rawAlt of alts) {
    const alt = rawAlt.toLowerCase();
    const escaped = escapeRegExp(alt);
    const startsWithWord = /^[\p{L}\p{N}]/u.test(alt);
    const endsWithWord = /[\p{L}\p{N}]$/u.test(alt);
    const isSinglePureLetterStem = !exactWord && alt.length >= 4 && /^\p{L}+$/u.test(alt);

    const prefix = startsWithWord ? '(?:^|[^\\p{L}\\p{N}])' : '';
    const suffix = isSinglePureLetterStem
      ? '\\p{L}{0,8}(?=$|[^\\p{L}\\p{N}])'
      : endsWithWord
        ? '(?=$|[^\\p{L}\\p{N}])'
        : '';

    try {
      const re = new RegExp(`${prefix}${escaped}${suffix}`, 'iu');
      if (re.test(text)) return true;
    } catch {
      if (text.toLowerCase().includes(alt)) return true;
    }
  }

  return false;
}

export interface PolarityCheckResult {
  mismatch: boolean;
  sourceNegated: boolean;
  hypothesisNegated: boolean;
  detail?: string;
}

const EN_NEGATION_RE =
  /(?:^|[^\p{L}\p{N}])(?:not|no|never|neither|nor|without|cannot|can't|won't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|shouldn't|mustn't|couldn't|wouldn't)(?=$|[^\p{L}\p{N}])/iu;
const DE_NEGATION_RE =
  /(?:^|[^\p{L}\p{N}])(?:nicht|nie|niemals|kein|keine|keinen|keinem|keiner|ohne)(?=$|[^\p{L}\p{N}])/iu;
const FR_NEGATION_RE =
  /(?:^|[^\p{L}\p{N}])(?:ne|n'a|n'ai|n'est|n'y|pas|jamais|aucun|aucune|sans)(?=$|[^\p{L}\p{N}])/iu;
const PL_NEGATION_RE =
  /(?:^|[^\p{L}\p{N}])(?:nie|nigdy|ani|bez|brak|nikt|nic|nigdzie|żaden|żadna|żadne|żadnego|żadnej|żadnych|zakazan\p{L}{0,6}|zabronion\p{L}{0,6}|niemożli\p{L}{0,6})(?=$|[^\p{L}\p{N}])/iu;

/**
 * Checks clause-level negation / polarity parity on European source languages (EN/DE/FR/PL)
 * so dropped or hallucinated negations ("Do NOT open" -> "Otwórz") are caught cleanly.
 */
export function detectPolarityMismatch(
  sourceText: string,
  hypothesis: string,
  sourceLang = 'en'
): PolarityCheckResult {
  const src = (sourceText || '').trim();
  const hyp = (hypothesis || '').trim();
  const lang = sourceLang.toLowerCase();

  // CJK/RU/UK/AR lexical antonyms ("命が持ちません" -> "stracisz życie") can validly invert surface tokens.
  if (!['en', 'de', 'fr', 'pl', 'es', 'it'].includes(lang)) {
    return {
      mismatch: false,
      sourceNegated: false,
      hypothesisNegated: PL_NEGATION_RE.test(hyp) || EN_NEGATION_RE.test(hyp),
    };
  }

  let sourceNegated = false;
  if (lang === 'en') sourceNegated = EN_NEGATION_RE.test(src);
  else if (lang === 'de') sourceNegated = DE_NEGATION_RE.test(src);
  else if (lang === 'fr') sourceNegated = FR_NEGATION_RE.test(src);
  else sourceNegated = PL_NEGATION_RE.test(src);

  // Strip Polish expletive negation after temporal conjunctions ("until" -> "dopóki ... nie" / "zanim ... nie")
  const hypForPolarity =
    !sourceNegated && lang === 'en' && /\b(?:until|before)\b/i.test(src)
      ? hyp.replace(/\b(?:dopóki|zanim|nim|aż)\b[^.!?]*/iu, '')
      : hyp;

  const hypothesisNegated =
    PL_NEGATION_RE.test(hypForPolarity) || EN_NEGATION_RE.test(hypForPolarity) || DE_NEGATION_RE.test(hypForPolarity);

  // "Do not" / "Never" -> if source is negated and hyp has "zakaz..." / "powstrzymaj" / "unikaj", count as negated.
  const hypLexicalProhibition =
    /(?:^|[^\p{L}\p{N}])(?:przestań\p{L}{0,4}|unikaj\p{L}{0,4}|powstrzymaj\p{L}{0,4}|odmów\p{L}{0,6})(?=$|[^\p{L}\p{N}])/iu.test(
      hyp
    );

  const effectiveHypNegated = hypothesisNegated || (sourceNegated && hypLexicalProhibition);
  const mismatch = Boolean(src && hyp && sourceNegated !== effectiveHypNegated);

  return {
    mismatch,
    sourceNegated,
    hypothesisNegated: effectiveHypNegated,
    detail: mismatch
      ? sourceNegated
        ? 'Zgubiono przeczenie z tekstu źródłowego'
        : 'Dodano nieistniejące przeczenie w tłumaczeniu'
      : undefined,
  };
}



