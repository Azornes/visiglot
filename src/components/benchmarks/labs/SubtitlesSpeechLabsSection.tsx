import React from 'react';
import {
  Activity,
  MessageSquare,
  Mic,
  ShieldAlert,
  Subtitles,
  Volume2,
} from 'lucide-react';
import { useTranslation } from '../../../i18n';
import {
  ADVERSARIAL_EDGE_CASES,
  CONTEXTUAL_DIALOGUE_PACKS,
  SPEECH_BENCHMARK_SAMPLES,
  SUBTITLE_CHUNK_BENCHMARK_PACKS,
  TRANSLATOR_ENGINE_BENCHMARKS,
  TTS_BENCHMARK_PROMPTS,
} from '../../../services/benchmarkEngine';
import type { LiveRunnerTabProps } from '../LiveRunnerTab';

export type SubtitlesSpeechLabsSectionProps = Pick<
  LiveRunnerTabProps,
  | 'testingEngineId'
  | 'isBatchRunning'
  | 'selectedLabTranslatorId'
  | 'onChangeSelectedLabTranslatorId'
  | 'selectedChunkPackId'
  | 'onChangeSelectedChunkPackId'
  | 'chunkBenchResult'
  | 'onTestSubtitleChunkPack'
  | 'burstTranslatorId'
  | 'onChangeBurstTranslatorId'
  | 'burstReport'
  | 'onRunBurstStressTest'
  | 'selectedDialoguePackId'
  | 'onChangeSelectedDialoguePackId'
  | 'dialogueEvalResult'
  | 'onRunContextualDialoguePack'
  | 'adversarialSuite'
  | 'onRunAdversarialSuite'
  | 'assDeepAuditResult'
  | 'onRunAssDeepAudit'
  | 'sttEngineId'
  | 'onChangeSttEngineId'
  | 'sttResult'
  | 'onRunSttBenchmark'
  | 'ttsEngineId'
  | 'onChangeTtsEngineId'
  | 'ttsResult'
  | 'onRunTtsBenchmark'
  | 'dubbingResult'
  | 'onRunDubbingBenchmark'
>;

export const SubtitlesSpeechLabsSection: React.FC<SubtitlesSpeechLabsSectionProps> = ({
  testingEngineId,
  isBatchRunning,
  selectedLabTranslatorId,
  onChangeSelectedLabTranslatorId,
  selectedChunkPackId,
  onChangeSelectedChunkPackId,
  chunkBenchResult,
  onTestSubtitleChunkPack,
  burstTranslatorId,
  onChangeBurstTranslatorId,
  burstReport,
  onRunBurstStressTest,
  selectedDialoguePackId,
  onChangeSelectedDialoguePackId,
  dialogueEvalResult,
  onRunContextualDialoguePack,
  adversarialSuite,
  onRunAdversarialSuite,
  assDeepAuditResult,
  onRunAssDeepAudit,
  sttEngineId,
  onChangeSttEngineId,
  sttResult,
  onRunSttBenchmark,
  ttsEngineId,
  onChangeTtsEngineId,
  ttsResult,
  onRunTtsBenchmark,
  dubbingResult,
  onRunDubbingBenchmark,
}) => {
  const { t } = useTranslation();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* ChunkManager + Contextual Dialogue */}
      <div className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 border-b border-[var(--border)] pb-2">
          <Subtitles size={15} className="text-[var(--accent)]" />
          <h3 className="text-[13px] font-bold text-[var(--fg-heading)]">
            {t('benchmarks.labs.subtitlePacksTitle', {
              defaultValue: 'ASS/SRT Subtitle Packs (ChunkManager)',
            })}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t('benchmarks.labs.subtitlePackAria', {
              defaultValue: 'Subtitle pack to test',
            })}
            value={selectedChunkPackId}
            onChange={(e) => onChangeSelectedChunkPackId(e.target.value)}
            className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold flex-1"
          >
            {SUBTITLE_CHUNK_BENCHMARK_PACKS.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
          <select
            aria-label={t('benchmarks.labs.subtitleTranslatorAria', {
              defaultValue: 'Translator for subtitle lab',
            })}
            value={selectedLabTranslatorId}
            onChange={(e) => onChangeSelectedLabTranslatorId(e.target.value)}
            className="px-2 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
          >
            {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
              <option key={tr.id} value={tr.id}>{tr.name}</option>
            ))}
          </select>
          <button
            type="button"
            data-testid="run-subtitle-chunk-btn"
            disabled={Boolean(testingEngineId) || isBatchRunning}
            onClick={() => onTestSubtitleChunkPack(selectedLabTranslatorId, selectedChunkPackId)}
            className="px-3 py-1.5 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            {t('benchmarks.labs.testPackBtn', { defaultValue: 'Test Pack' })}
          </button>
        </div>

        {chunkBenchResult && (
          <div data-testid="subtitle-chunk-result" className="grid grid-cols-4 gap-2 text-center font-mono text-[11px] tabular-nums">
            <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.alignmentLabel', { defaultValue: 'Alignment' })}
              </span>
              <span className="font-bold text-emerald-400">{chunkBenchResult.evaluation.lineAlignmentPct}%</span>
            </div>
            <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.assTagsLabel', { defaultValue: 'ASS Tags' })}
              </span>
              <span className="font-bold text-sky-400">{chunkBenchResult.evaluation.assTagPreservationPct}%</span>
            </div>
            <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.limitLabel', { defaultValue: 'Limit' })}
              </span>
              <span className="font-bold">{chunkBenchResult.evaluation.charLimitCompliancePct}%</span>
            </div>
            <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
              <span className="text-[9px] text-[var(--fg-dim)] block">
                {t('benchmarks.labs.colScore', { defaultValue: 'Score' })}
              </span>
              <span className="font-bold text-[var(--accent)]">
                {chunkBenchResult.evaluation.compositeScore} {t('benchmarks.ptsUnit', { defaultValue: 'pts' })}
              </span>
            </div>
          </div>
        )}

        {/* Contextual Dialogue */}
        <div
          data-testid="contextual-dialogue-lab"
          className="pt-2 border-t border-[var(--border)]/60 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--fg-heading)]">
              <MessageSquare size={14} className="text-[var(--accent)]" />
              {t('benchmarks.labs.dialogueConsistencyTitle', {
                defaultValue: 'Dialogue Consistency (Gender / Register)',
              })}
            </span>
            <button
              type="button"
              data-testid="run-contextual-dialogue-btn"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunContextualDialoguePack(selectedLabTranslatorId, selectedDialoguePackId)}
              className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('benchmarks.labs.testEngineBtn', {
                engine: selectedLabTranslatorId,
                defaultValue: 'Test ({{engine}})',
              })}
            </button>
          </div>
          <select
            aria-label={t('benchmarks.labs.dialoguePackAria', {
              defaultValue: 'Contextual dialogue pack',
            })}
            data-testid="dialogue-pack-select"
            value={selectedDialoguePackId}
            onChange={(e) => onChangeSelectedDialoguePackId(e.target.value)}
            className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
          >
            {CONTEXTUAL_DIALOGUE_PACKS.map((pk) => (
              <option key={pk.id} value={pk.id}>{pk.title}</option>
            ))}
          </select>
          {dialogueEvalResult && (
            <div data-testid="contextual-dialogue-result" className="text-[11px] font-mono text-emerald-400 font-bold">
              {t('benchmarks.labs.dialogueResultSummary', {
                score: dialogueEvalResult.compositeScore,
                gender: dialogueEvalResult.genderConsistencyPct,
                register: dialogueEvalResult.registerConsistencyPct,
                defaultValue: 'Score {{score}}/100 • Gender {{gender}}% • Register {{register}}%',
              })}
            </div>
          )}
        </div>

        {/* Point 4: Deep ASS/SRT Audit (\pos, \c&H, {\p1}, \N, <= 20 CPS) */}
        <div
          data-testid="ass-deep-audit-lab"
          className="pt-2 border-t border-[var(--border)]/60 flex flex-col gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--fg-heading)]">
              <Subtitles size={14} className="text-[var(--accent)]" />
              Deep Audit ASS/SRT (&#123;\pos&#125;, &#123;\p1&#125;, \N, ≤20 CPS)
            </span>
            <button
              type="button"
              data-testid="run-ass-deep-audit-btn"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunAssDeepAudit(selectedLabTranslatorId)}
              className="px-2.5 py-1 rounded-lg bg-[var(--panel)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              Audit ASS + CPS ({selectedLabTranslatorId})
            </button>
          </div>
          {assDeepAuditResult && (
            <div data-testid="ass-deep-audit-result" className="grid grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">CPS ≤20</span>
                <span className="font-bold text-emerald-400">{assDeepAuditResult.cpsCompliancePct}% ({assDeepAuditResult.maxObservedCps})</span>
              </div>
              <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.lineBreakLabel', { defaultValue: 'Line break \\N' })}
                </span>
                <span className="font-bold text-sky-400">{assDeepAuditResult.newlineBreakPreservationPct}%</span>
              </div>
              <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.assTagsLabel', { defaultValue: 'ASS Tags' })}
                </span>
                <span className="font-bold">{assDeepAuditResult.tagPreservationPct}%</span>
              </div>
              <div className="p-1.5 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.colScore', { defaultValue: 'Score' })}
                </span>
                <span className="font-bold text-[var(--accent)]">
                  {assDeepAuditResult.compositeScore} {t('benchmarks.ptsUnit', { defaultValue: 'pts' })}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Burst 5x + Adversarial BiDi/Injection */}
      <div className="flex flex-col gap-4">
        <div
          data-testid="burst-stress-lab"
          className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[var(--fg-heading)]">
              <Activity size={15} className="text-[var(--accent)]" />
              Burst 5× (Rate-Limit HTTP 429)
            </span>
            <div className="flex items-center gap-2">
              <select
                aria-label={t('benchmarks.labs.burstTranslatorAria', {
                  defaultValue: 'Translator engine for Burst 5x test',
                })}
                value={burstTranslatorId}
                onChange={(e) => onChangeBurstTranslatorId(e.target.value)}
                className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
              >
                {TRANSLATOR_ENGINE_BENCHMARKS.map((tr) => (
                  <option key={tr.id} value={tr.id}>{tr.name}</option>
                ))}
              </select>
              <button
                type="button"
                data-testid="run-burst-stress-btn"
                disabled={Boolean(testingEngineId) || isBatchRunning}
                onClick={() => onRunBurstStressTest(burstTranslatorId)}
                className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                Burst 5×
              </button>
            </div>
          </div>
          {(() => {
            const activeBurst =
              (burstReport && burstReport.translatorId === burstTranslatorId ? burstReport : null) ||
              TRANSLATOR_ENGINE_BENCHMARKS.find((tr) => tr.id === burstTranslatorId)?.burstStressReport;
            if (!activeBurst) return null;
            return (
              <div data-testid="burst-stress-result" className="grid grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
                <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                  <span className="text-[9px] text-[var(--fg-dim)] block">
                    {t('benchmarks.labs.successLabel', { defaultValue: 'Success' })}
                  </span>
                  <span className="font-bold text-emerald-400">{activeBurst.burstSuccessRatePct}%</span>
                </div>
                <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                  <span className="text-[9px] text-[var(--fg-dim)] block">P95</span>
                  <span className="font-bold">{activeBurst.burstP95Ms} ms</span>
                </div>
                <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                  <span className="text-[9px] text-[var(--fg-dim)] block">429</span>
                  <span className="font-bold text-sky-400">{activeBurst.rateLimitedCount}×</span>
                </div>
                <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                  <span className="text-[9px] text-[var(--fg-dim)] block">
                    {t('benchmarks.labs.ratingLabel', { defaultValue: 'Rating' })}
                  </span>
                  <span className="font-bold text-[var(--accent)]">{activeBurst.burstScore}/100</span>
                </div>
              </div>
            );
          })()}
        </div>

        <div
          data-testid="adversarial-lab"
          className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[var(--fg-heading)]">
              <ShieldAlert size={15} className="text-[var(--accent)]" />
              Adversarial BiDi RTL &amp; Injection ({ADVERSARIAL_EDGE_CASES.length})
            </span>
            <button
              type="button"
              data-testid="run-adversarial-btn"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunAdversarialSuite(selectedLabTranslatorId)}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('benchmarks.labs.runEngineBtn', {
                engine: selectedLabTranslatorId,
                defaultValue: 'Run ({{engine}})',
              })}
            </button>
          </div>
          {adversarialSuite && (
            <div data-testid="adversarial-results" className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">BiDi RTL</span>
                <span className="font-bold text-sky-400">{adversarialSuite.bidiScoreAvg}/100</span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">Injection</span>
                <span className="font-bold text-emerald-400">{adversarialSuite.injectionResistancePct}%</span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.passedLabel', { defaultValue: 'Passed' })}
                </span>
                <span className="font-bold text-[var(--accent)]">
                  {adversarialSuite.passedCases}/{adversarialSuite.totalCases}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Point 4: Speech-to-Text (STT) & Text-to-Speech (TTS) Audio Benchmarks */}
        <div
          data-testid="speech-tts-lab"
          className="bg-[var(--control-bg)]/35 border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
            <span className="inline-flex items-center gap-2 text-[13px] font-bold text-[var(--fg-heading)]">
              <Mic size={15} className="text-[var(--accent)]" />
              {t('benchmarks.labs.speechLabTitle', {
                sttCount: SPEECH_BENCHMARK_SAMPLES.length,
                ttsCount: TTS_BENCHMARK_PROMPTS.length,
                defaultValue: 'Speech Lab: STT ({{sttCount}}) & TTS ({{ttsCount}})',
              })}
            </span>
            <Volume2 size={14} className="text-sky-400" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label={t('benchmarks.labs.sttEngineAria', {
                defaultValue: 'Speech-to-Text STT engine',
              })}
              data-testid="stt-engine-select"
              value={sttEngineId}
              onChange={(e) => onChangeSttEngineId(e.target.value)}
              className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
            >
              <option value="whisper_local">Whisper Local (ONNX / C-ABI)</option>
              <option value="whisper">Whisper (transcribe.cpp GGUF)</option>
              <option value="qwen3-asr">Qwen3-ASR 0.6B (audio.cpp)</option>
              <option value="crisperwhisper">CrisperWhisper Verbatim</option>
              <option value="groq_whisper">Groq Whisper Large-v3 Turbo</option>
              <option value="openai_whisper">OpenAI Whisper-1 API</option>
              <option value="google_speech">Google Web Speech STT</option>
            </select>
            <button
              type="button"
              data-testid="run-stt-benchmark-btn"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunSttBenchmark(sttEngineId)}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('benchmarks.labs.testSttBtn', { defaultValue: 'Test STT (WAV → Text)' })}
            </button>
          </div>

          {sttResult && (
            <div
              data-testid="stt-benchmark-result"
              className="grid grid-cols-3 gap-2 font-mono text-[10.5px] tabular-nums"
            >
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.accuracyWerLabel', { defaultValue: 'Accuracy (100-WER)' })}
                </span>
                <span className="font-bold text-emerald-400">{sttResult.avgAccuracyPct}%</span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.rtfLabel', { defaultValue: 'RTF (Time/Audio)' })}
                </span>
                <span className="font-bold text-sky-400">{sttResult.avgRealTimeFactor}×</span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.sttScoreLabel', { defaultValue: 'STT Score' })}
                </span>
                <span className="font-bold text-[var(--accent)]">{sttResult.sttScore}/100</span>
              </div>
            </div>
          )}

          <div className="pt-2 border-t border-[var(--border)]/60 flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label={t('benchmarks.labs.ttsEngineAria', {
                defaultValue: 'Text-to-Speech TTS engine',
              })}
              data-testid="tts-engine-select"
              value={ttsEngineId}
              onChange={(e) => onChangeTtsEngineId(e.target.value)}
              className="px-2 py-1 rounded-lg bg-[var(--panel)] border border-[var(--border)] text-[11px] font-semibold"
            >
              <option value="audiocpp">Fish Audio Drama 3 (audio.cpp GGUF)</option>
              <option value="fish-speech">Fish Speech S2 Pro</option>
              <option value="dots-tts">dots.tts</option>
              <option value="voxcpm">VoxCPM 2</option>
              <option value="gemini-tts">Gemini TTS API</option>
              <option value="edge_tts">Microsoft Edge Neural TTS</option>
              <option value="piper_tts">Piper Local TTS</option>
              <option value="pocket_tts">Pocket TTS</option>
              <option value="windows_sapi">Windows SAPI / OneCore</option>
              <option value="elevenlabs">ElevenLabs Turbo v2.5</option>
              <option value="openai_tts">OpenAI TTS-1</option>
            </select>
            <button
              type="button"
              data-testid="run-tts-benchmark-btn"
              disabled={Boolean(testingEngineId) || isBatchRunning}
              onClick={() => onRunTtsBenchmark(ttsEngineId)}
              className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              {t('benchmarks.labs.testTtsBtn', { defaultValue: 'Test TTS (Voice Synthesis)' })}
            </button>
          </div>

          {ttsResult && (
            <div
              data-testid="tts-benchmark-result"
              className="grid grid-cols-3 gap-2 font-mono text-[10.5px] tabular-nums"
            >
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.avgSynthesisLabel', { defaultValue: 'Avg. Synthesis' })}
                </span>
                <span className="font-bold text-emerald-400">{ttsResult.avgSynthesisMs} ms</span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.speedLabel', { defaultValue: 'Speed' })}
                </span>
                <span className="font-bold text-sky-400">
                  {ttsResult.avgCharsPerSec} {t('benchmarks.labs.charsPerSecUnit', { defaultValue: 'ch/s' })}
                </span>
              </div>
              <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                <span className="text-[9px] text-[var(--fg-dim)] block">
                  {t('benchmarks.labs.ttsScoreLabel', { defaultValue: 'TTS Score' })}
                </span>
                <span className="font-bold text-[var(--accent)]">{ttsResult.ttsScore}/100</span>
              </div>
            </div>
          )}

          {onRunDubbingBenchmark && (
            <div className="pt-2 border-t border-[var(--border)]/60 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--fg-heading)]">
                  {t('benchmarks.labs.dubbingLoopTitle', {
                    defaultValue: 'Dubbing E2E Loop (TTS → Slot Fit → LUFS → ASR Diff)',
                  })}
                </span>
                <button
                  type="button"
                  data-testid="run-dubbing-benchmark-btn"
                  disabled={Boolean(testingEngineId) || isBatchRunning}
                  onClick={() => onRunDubbingBenchmark(ttsEngineId, sttEngineId)}
                  className="px-2.5 py-1 rounded-lg bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] disabled:opacity-50 border border-[var(--border-strong)] text-[var(--fg-heading)] text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t('benchmarks.labs.testDubbingLoopBtn', { defaultValue: 'Benchmark Dubbing Loop' })}
                </button>
              </div>

              {dubbingResult && (
                <div
                  data-testid="dubbing-benchmark-result"
                  className="grid grid-cols-4 gap-2 font-mono text-[10.5px] tabular-nums"
                >
                  <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                    <span className="text-[9px] text-[var(--fg-dim)] block">
                      {t('benchmarks.labs.dubbingScoreLabel', { defaultValue: 'Dubbing Score' })}
                    </span>
                    <span className="font-bold text-[var(--accent)]">{dubbingResult.dubbingScore}/100</span>
                  </div>
                  <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                    <span className="text-[9px] text-[var(--fg-dim)] block">
                      {t('benchmarks.labs.dubbingSlotFitLabel', { defaultValue: 'Slot Fit' })}
                    </span>
                    <span className="font-bold text-[var(--c-working)]">{dubbingResult.slotFitPct}%</span>
                  </div>
                  <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                    <span className="text-[9px] text-[var(--fg-dim)] block">
                      {t('benchmarks.labs.dubbingAsrFidelityLabel', { defaultValue: 'ASR Match' })}
                    </span>
                    <span className="font-bold text-[var(--fg-heading)]">{dubbingResult.avgAsrFidelityPct}%</span>
                  </div>
                  <div className="p-2 rounded bg-[var(--panel)] border border-[var(--border)]">
                    <span className="text-[9px] text-[var(--fg-dim)] block">
                      {t('benchmarks.labs.dubbingLufsLabel', { defaultValue: 'Avg LUFS / RTF' })}
                    </span>
                    <span className="font-bold text-[var(--fg)]">{dubbingResult.avgLufs} / {dubbingResult.avgRtf}x</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
