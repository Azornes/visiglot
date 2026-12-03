export {
  type SceneOrigin,
  type CredibilityBlockSpec,
  type CredibilitySceneSpec,
  REAL_WORLD_BENCHMARK_SCENES,
  EMPTY_FRAME_BENCHMARK_SCENES,
  type EmptyFrameFpEvaluation,
  evaluateEmptyFrameFalsePositives,
  type EmptyFrameProfileStats,
  aggregateEmptyFrameStats,
} from './benchmark/credibilityScenes.ts';

export {
  type E2eBlockPipelineDetail,
  type E2ePipelineBenchmarkResult,
  evaluateE2ePipelineRun,
  type ContextualDialogueTurn,
  type ContextualDialoguePack,
  CONTEXTUAL_DIALOGUE_PACKS,
  type ContextualDialogueTurnEval,
  type ContextualDialogueEvaluation,
  evaluateContextualDialoguePack,
  type SplitTranslatorScores,
  computeSplitTranslatorScores,
  type RealWorldOcrEvaluation,
  evaluateRealWorldOcrSceneScores,
} from './benchmark/credibilityPipelines.ts';

export {
  type LlmJudgeEvaluation,
  buildLlmJudgePrompt,
  parseLlmJudgeResponse,
  type PairwiseWinner,
  type PairwiseLlmJudgeResult,
  buildPairwiseLlmJudgePrompt,
  parsePairwiseLlmJudgeResponse,
  evaluatePairwiseSwapConsistency,
} from './benchmark/credibilityJudges.ts';

export {
  type ExtendedCorpusSample,
  DICTIONARY_BENCHMARK_SAMPLES,
  CROSS_LANG_TRANSLATION_SAMPLES,
  type ExecutionProvenanceKind,
  type ExecutionProvenanceInfo,
  classifyExecutionProvenance,
  filterTrustedProfiles,
  type TranslatorCloneAnalysis,
  analyzeTranslatorCloneOverlap,
  type ContrastivePairCategory,
  type ContrastivePairVariant,
  type ContrastiveTranslationPair,
  type ContrastivePairEvaluation,
  type ContrastiveSuiteResult,
  CONTRASTIVE_TRANSLATION_PAIRS,
  evaluateContrastivePairs,
} from './benchmark/credibilityCorpora.ts';
