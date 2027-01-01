import './tauriBrowserPolyfill.ts';
import { invokeTyped } from './generated/ipcCommands.ts';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AppSettings,
  ActivateLoraProfileRequest,
  CloudBundleRequest,
  CloudBundleResult,
  MergedGgufExportRequest,
  MergedGgufExportResult,
  VoiceProfile,
  VoiceTrainingClipMeta,
  VoiceTrainingConfig,
  VoiceTrainingCudaProbeResult,
  VoiceTrainingDatasetConfig,
  VoiceTrainingDatasetReport,
  VoiceTrainingEngineDescriptor,
  VoiceTrainingEnvStatus,
  VoiceTrainingQaCandidateInput,
  VoiceTrainingQaCandidateScore,
  VoiceTrainingQaSweepCandidateResult,
  VoiceTrainingQaSweepRequest,
  VoiceTrainingStatus,
  VoiceShowcaseManifest,
  ChunkTranslationResponse,
  DictationHotkeyActionEvent,
  DictationNotice,
  DictationNoticesChangedEvent,
  DictationOverlayStateEvent,
  DynamicExtensionInfo,
  GgufInspectResult,
  KeyboardDiagnosticReport,
  WebSessionStatus,
  HookProcessInfo,
  HookStatus,
  LlmSettings,
  LlmTestResult,
  ModelListResult,
  MultiOcrResult,
  MultiTranslationResult,
  NativeAudioDevice,
  NativeMicLevelEvent,
  NativePluginInfo,
  NativeRecordingReadyEvent,
  NativeRecordingResult,
  NativeStreamTextEvent,
  NativeVadUtteranceEvent,
  OcrResultPayload,
  DetectedLine,
  TextColorProfile,
  SubtitleEntry,
  SubtitleProject,
  SubtitleTrackInfo,
  SystemDiagnostics,
  ProcessResourceMetrics,
  SystemFontFamily,
  TextCleanSettings,
  TranscribeDeviceInfo,
  TtsAudioResult,
  ModelStatus,
  ModelDownloadProgress,
  PluginTestResult,
  InstallPluginResponse,
  PluginUpdateInfo,
  MarketplaceIndexResponse,
  RoiWatchEvaluation,
  ForegroundWindowInfo,
  SpeechRecordingEntry,
  SpeechTranscriptionJob,
  DubbingRequestSettings,
  ExportDubbedAudioRequest,
  ExportDubbedVideoRequest,
  CleanupOrphanedAudioResult,
  DubExportProgressEvent,
  MediaFileProbeResult,
  TtsGenerationPhaseEvent,
  AudioCppModelStatusEvent,
  DubbingProjectDocument,
  DubbingProjectAssetReport,
  DubbingPackageImport,
  AudiobookCacheCleanupResult,
  AudiobookExportProgressEvent,
  AudiobookExportRequest,
  AudiobookExportResult,
  AudiobookGenerateAssetRequest,
  AudiobookGenerateAssetResult,
  AudiobookGenerateSegmentRequest,
  AudiobookGenerationPhaseEvent,
  AudiobookImportOptions,
  AudiobookProject,
  AudiobookProjectSummary,
  AudiobookSegment,
  SpeakerSegment,
  TurnDetectionResult,
  AppUpdateInfo,
  AppUpdateState,
  WaveformPeaksResult,
} from '../types';
import { registerDynamicTranslatorDetails, registerDynamicOcrDetails } from '../utils/translatorDetails.ts';

export const api = {
  // OCR Commands
  async startInteractiveSnipping(
    lang: string = 'auto',
    engine?: string,
    multiEngines?: string[]
  ): Promise<OcrResultPayload | null> {
    return await invokeTyped('start_interactive_snipping', {
      lang,
      engine: engine || null,
      multiEngines: multiEngines && multiEngines.length > 0 ? multiEngines : null,
    });
  },

  async probeRoiChange(
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): Promise<RoiWatchEvaluation> {
    return await invokeTyped('probe_roi_change', { x1, y1, x2, y2 });
  },

  async resetRoiWatchState(): Promise<void> {
    return await invokeTyped('reset_roi_watch_state');
  },

  async getForegroundWindowInfo(): Promise<ForegroundWindowInfo | null> {
    try {
      return await invokeTyped('get_foreground_window_info');
    } catch {
      return null;
    }
  },

  async setGameHudClickThrough(enabled: boolean): Promise<boolean> {
    try {
      return await invokeTyped('set_game_hud_click_through', { enabled });
    } catch {
      return false;
    }
  },

  async ocrLastSavedArea(
    lang: string = 'auto',
    engine?: string,
    multiEngines?: string[]
  ): Promise<OcrResultPayload> {
    return await invokeTyped('ocr_last_saved_area', {
      lang,
      engine: engine || null,
      multiEngines: multiEngines && multiEngines.length > 0 ? multiEngines : null,
    });
  },

  async ocrImageBase64(
    imageBase64: string,
    lang: string = 'auto',
    engine?: string
  ): Promise<string> {
    return await invokeTyped('ocr_image_base64', {
      imageBase64,
      lang,
      engine: engine || null,
    });
  },

  async ocrImageStructured(
    imageBase64: string,
    lang: string = 'auto',
    engine?: string
  ): Promise<OcrResultPayload> {
    return await invokeTyped('ocr_image_structured', {
      imageBase64,
      lang,
      engine: engine || null,
    });
  },

  async ocrImageMulti(
    imageBase64: string,
    lang: string = 'auto',
    engines: string[] = []
  ): Promise<MultiOcrResult[]> {
    return await invokeTyped('ocr_image_multi', {
      imageBase64,
      lang,
      engines,
    });
  },

  async getDynamicOcrEngines(): Promise<DynamicExtensionInfo[]> {
    const list = await invokeTyped('get_dynamic_ocr_engines');
    registerDynamicOcrDetails(list);
    return list;
  },

  async reloadDynamicOcrEngines(): Promise<DynamicExtensionInfo[]> {
    const list = await invokeTyped('reload_dynamic_ocr_engines');
    registerDynamicOcrDetails(list);
    return list;
  },

  async toggleDynamicOcrEngine(id: string, enabled: boolean): Promise<boolean> {
    return await invokeTyped('toggle_dynamic_ocr_engine', { id, enabled });
  },

  async checkOcrEnginesAvailability(): Promise<Record<string, boolean>> {
    return await invokeTyped('check_ocr_engines_availability');
  },

  async openOcrVerificationHelper(pluginId: string, mode?: 'online' | 'local' | string): Promise<void> {
    return await invokeTyped('open_ocr_verification_helper', { pluginId, mode: mode || null });
  },

  async closeOcrVerificationHelper(pluginId: string): Promise<void> {
    return await invokeTyped('close_ocr_verification_helper', { pluginId });
  },

  // Speech-to-Text Commands
  async startChromeSpeech(lang: string = 'pl-PL'): Promise<void> {
    return await invokeTyped('start_chrome_speech', { lang });
  },

  async stopChromeSpeech(): Promise<void> {
    return await invokeTyped('stop_chrome_speech');
  },

  async transcribeAudio(
    audioBase64: string,
    format: string = 'wav',
    lang: string = 'auto',
    provider?: string,
    forceLlmPostProcess?: boolean
  ): Promise<string> {
    return await invokeTyped('transcribe_audio', {
      audioBase64,
      format,
      lang,
      provider: provider || null,
      forceLlmPostProcess: forceLlmPostProcess ?? null,
    });
  },

  async transcribeAudioFile(
    filePath: string,
    lang: string = 'auto',
    provider?: string
  ): Promise<string> {
    return await invokeTyped('transcribe_audio_file', {
      filePath,
      lang,
      provider: provider || null,
    });
  },

  async showDictationOverlay(
    phase: string,
    label?: string,
    noticeCode?: string
  ): Promise<void> {
    return await invokeTyped('show_dictation_overlay', {
      phase,
      label: label || null,
      noticeCode: noticeCode || null,
    });
  },

  async hideDictationOverlay(): Promise<void> {
    return await invokeTyped('hide_dictation_overlay');
  },

  async takePendingDictationAction(): Promise<DictationHotkeyActionEvent | null> {
    return await invokeTyped('take_pending_dictation_action');
  },

  async cancelDictationSession(): Promise<void> {
    return await invokeTyped('cancel_dictation_session');
  },

  async onDictationOverlayState(
    cb: (ev: DictationOverlayStateEvent) => void
  ): Promise<UnlistenFn> {
    return await listen<DictationOverlayStateEvent>('dictation-overlay-state', (event) => {
      cb(event.payload);
    });
  },

  async pasteTextToActiveWindow(text: string): Promise<void> {
    return await invokeTyped('paste_text_to_active_window', { text });
  },

  async listNativeAudioDevices(): Promise<NativeAudioDevice[]> {
    return await invokeTyped('list_native_audio_devices');
  },

  async listLocalAsrDevices(): Promise<TranscribeDeviceInfo[]> {
    return await invokeTyped('list_local_asr_devices');
  },

  async inspectLocalGgufModel(modelId?: string): Promise<GgufInspectResult> {
    return await invokeTyped('inspect_local_gguf_model', {
      modelId: modelId || null,
    });
  },

  async notifyDictationProcessingState(busy: boolean): Promise<void> {
    return await invokeTyped('notify_dictation_processing_state', { busy });
  },

  async startNativeRecording(lang: string, provider?: string): Promise<string> {
    return await invokeTyped('start_native_recording', {
      lang,
      provider: provider || null,
    });
  },

  async stopNativeRecording(
    lang?: string,
    forceLlmPostProcess?: boolean
  ): Promise<NativeRecordingResult> {
    return await invokeTyped('stop_native_recording', {
      lang: lang || null,
      forceLlmPostProcess: forceLlmPostProcess ?? null,
    });
  },

  async cancelNativeRecording(): Promise<void> {
    return await invokeTyped('cancel_native_recording');
  },

  async startNativeMicTest(): Promise<string> {
    return await invokeTyped('start_native_mic_test');
  },

  async stopNativeMicTest(): Promise<void> {
    return await invokeTyped('stop_native_mic_test');
  },

  async startNativeVadContinuous(lang?: string): Promise<string> {
    return await invokeTyped('start_native_vad_continuous', {
      lang: lang || null,
    });
  },

  async stopNativeVadContinuous(): Promise<void> {
    return await invokeTyped('stop_native_vad_continuous');
  },

  async onNativeMicLevel(cb: (ev: NativeMicLevelEvent) => void): Promise<UnlistenFn> {
    return await listen<NativeMicLevelEvent>('native-mic-level', (event) => {
      cb(event.payload);
    });
  },

  async onNativeRecordingReady(cb: (ev: NativeRecordingReadyEvent) => void): Promise<UnlistenFn> {
    return await listen<NativeRecordingReadyEvent>('native-recording-ready', (event) => {
      cb(event.payload);
    });
  },

  async onNativeStreamText(cb: (ev: NativeStreamTextEvent) => void): Promise<UnlistenFn> {
    return await listen<NativeStreamTextEvent>('native-stt-stream-text', (event) => {
      cb(event.payload);
    });
  },

  async onNativeVadUtterance(cb: (ev: NativeVadUtteranceEvent) => void): Promise<UnlistenFn> {
    return await listen<NativeVadUtteranceEvent>('native-vad-utterance', (event) => {
      cb(event.payload);
    });
  },

  async onDictationHotkeyAction(cb: (ev: DictationHotkeyActionEvent) => void): Promise<UnlistenFn> {
    return await listen<DictationHotkeyActionEvent>('dictation-hotkey-action', (event) => {
      cb(event.payload);
    });
  },

  // Text-to-Speech (TTS) Commands
  async synthesizeSpeech(
    text: string,
    lang?: string,
    provider?: string,
    voice?: string,
    speed?: number,
    options?: import('../types').TtsSynthesisOptions
  ): Promise<TtsAudioResult> {
    return (await invokeTyped('synthesize_speech', {
      text,
      lang: lang || null,
      provider: provider || null,
      voice: voice || null,
      speed: speed ?? null,
      options: options ?? null,
    })) as TtsAudioResult;
  },

  async listGeminiTtsModels(apiUrl?: string, apiKey?: string): Promise<string[]> {
    return await invokeTyped('list_gemini_tts_models', {
      apiUrl: apiUrl || null,
      apiKey: apiKey || null,
    });
  },

  async verifyAudioWithWhisper(
    request: import('../types').WhisperVerifyRequest
  ): Promise<import('../types').WhisperVerifyResult> {
    return await invokeTyped('verify_audio_with_whisper', { request });
  },

  async alignAudio(
    request: import('../types').ForcedAlignRequest
  ): Promise<import('../types').ForcedAlignResult> {
    return await invokeTyped('align_audio', { request });
  },

  // Model Downloader & Offline Weights Commands
  async checkModelStatus(engine: string, modelId: string): Promise<ModelStatus> {
    return await invokeTyped('check_model_status', { engine, modelId });
  },

  async downloadModel(engine: string, modelId: string): Promise<ModelStatus> {
    return await invokeTyped('download_model', { engine, modelId });
  },

  async openModelsFolder(engine?: string): Promise<string> {
    return await invokeTyped('open_models_folder', { engine: engine || null });
  },

  async onModelDownloadProgress(
    callback: (progress: ModelDownloadProgress) => void
  ): Promise<UnlistenFn> {
    return await listen<ModelDownloadProgress>('model-download-progress', (event) => {
      callback(event.payload);
    });
  },

  // Stage 1: Model Center, transcribe.cpp & audio.cpp Commands
  async getRuntimeModelBackendStatus(): Promise<import('../types').PythonBackendRuntimeStatus> {
    return await invokeTyped('runtime_model_backend_status');
  },

  async stopModelBackend(): Promise<boolean> {
    return await invokeTyped('stop_model_backend');
  },

  async restartModelBackend(): Promise<import('../types').PythonBackendRuntimeStatus> {
    return await invokeTyped('restart_model_backend');
  },

  async getRuntimeModelInventory(
    models: import('../types').ModelInventoryRequest[]
  ): Promise<import('../types').RuntimeModelInventoryItem[]> {
    return await invokeTyped('runtime_model_inventory', { models });
  },

  async getRuntimeModelCacheSummary(
    models: import('../types').ModelInventoryRequest[]
  ): Promise<import('../types').RuntimeModelCacheSummary> {
    return await invokeTyped('runtime_model_cache_summary', { models });
  },

  async pruneRuntimeModelCache(
    models: import('../types').ModelInventoryRequest[]
  ): Promise<import('../types').RuntimeModelCacheSummary> {
    return await invokeTyped('prune_runtime_model_cache', { models });
  },

  async getRuntimeStorageOverview(): Promise<import('../types').ModelStorageOverview> {
    return await invokeTyped('runtime_storage_overview');
  },

  async revealModelLocation(path: string): Promise<boolean> {
    return await invokeTyped('reveal_model_location', { path });
  },

  async deleteDuplicateModelCopy(path: string): Promise<number> {
    return await invokeTyped('delete_duplicate_model_copy', { path });
  },

  async migrateModelStorage(params: {
    targetRoot: string;
    moveGguf: boolean;
    moveHf: boolean;
    removeSource: boolean;
  }): Promise<import('../types').ModelMigrationResult> {
    return await invokeTyped('migrate_model_storage', params);
  },

  async onModelMigrationProgress(
    callback: (progress: import('../types').ModelMigrationProgress) => void
  ): Promise<UnlistenFn> {
    return await listen<import('../types').ModelMigrationProgress>(
      'model-storage://migrate-progress',
      (event) => {
        callback(event.payload);
      }
    );
  },

  async getRuntimeModelCatalog(): Promise<import('../types').RuntimeModelCatalogItem[]> {
    return await invokeTyped('runtime_model_catalog');
  },

  async startRuntimeModelDownload(
    request: import('../types').ModelManagementRequest
  ): Promise<import('../types').RuntimeBackendJobStart> {
    return await invokeTyped('start_runtime_model_download', { request });
  },

  async installTranscribeRuntime(): Promise<boolean> {
    return await invokeTyped('install_transcribe_runtime');
  },

  async getRuntimeModelDownloadStatus(
    jobId: string
  ): Promise<import('../types').RuntimeBackendJobStatus> {
    return await invokeTyped('runtime_model_download_status', { jobId });
  },

  async cancelRuntimeModelDownload(jobId: string): Promise<boolean> {
    return await invokeTyped('cancel_runtime_model_download', { jobId });
  },

  async deleteRuntimeModel(
    request: import('../types').ModelManagementRequest
  ): Promise<import('../types').RuntimeModelOperationResult> {
    return await invokeTyped('delete_runtime_model', { request });
  },

  async unloadRuntimeModel(backendName?: string | null): Promise<number> {
    return await invokeTyped('unload_runtime_model', { backendName: backendName || null });
  },

  async loadRuntimeModel(
    request: import('../types').ModelLoadRequest
  ): Promise<import('../types').PythonModelBackendStatus> {
    return (await invokeTyped('load_runtime_model', {
      request,
    })) as import('../types').PythonModelBackendStatus;
  },

  async getAudioCppStatus(): Promise<import('../types').AudioCppStatusResponse> {
    return await invokeTyped('audiocpp_status');
  },

  async startAudioCppSetup(
    backend?: string | null,
    force?: boolean
  ): Promise<import('../types').PythonSetupStatus> {
    return await invokeTyped('start_audiocpp_setup', {
      backend: backend || null,
      force: force ?? null,
    });
  },

  async getAudioCppSetupStatus(): Promise<import('../types').PythonSetupStatus> {
    return await invokeTyped('audiocpp_setup_status');
  },

  async stopAudioCppServer(): Promise<boolean> {
    return await invokeTyped('stop_audiocpp_server');
  },

  async listAudioCppModels(): Promise<string[]> {
    return await invokeTyped('list_audiocpp_models');
  },

  async downloadDrama3Gguf(
    filename?: string | null
  ): Promise<import('../types').AudioCppGgufEntry> {
    return await invokeTyped('download_drama3_gguf', { filename: filename || null });
  },

  async onAudioCppDownloadProgress(
    callback: (progress: import('../types').AudioCppDownloadProgress) => void
  ): Promise<UnlistenFn> {
    return await listen<import('../types').AudioCppDownloadProgress>(
      'audiocpp-download-progress',
      (event) => callback(event.payload)
    );
  },

  async checkFfmpeg(): Promise<boolean> {
    return await invokeTyped('check_ffmpeg');
  },

  async listCudaGpus(): Promise<import('../types').CudaGpuInfo[]> {
    return await invokeTyped('list_cuda_gpus');
  },

  // Translation Commands
  async translateText(
    text: string,
    fromLang: string,
    toLang: string,
    provider?: string
  ): Promise<string> {
    return await invokeTyped('translate_text', {
      text,
      fromLang,
      toLang,
      provider: provider || null,
    });
  },

  async translateTextMulti(
    text: string,
    fromLang: string,
    toLang: string,
    providers: string[]
  ): Promise<MultiTranslationResult[]> {
    return await invokeTyped('translate_text_multi', {
      text,
      fromLang,
      toLang,
      providers,
    });
  },

  async hideQuickPopup(): Promise<void> {
    return await invokeTyped('hide_quick_popup');
  },

  async showGameHud(
    text: string,
    x?: number,
    y?: number,
    width?: number,
    height?: number,
    mode?: string,
    lines?: DetectedLine[],
    colorProfile?: TextColorProfile
  ): Promise<void> {
    return await invokeTyped('show_game_hud', {
      text,
      x: x !== undefined ? Math.round(x) : null,
      y: y !== undefined ? Math.round(y) : null,
      width: width !== undefined ? Math.round(width) : null,
      height: height !== undefined ? Math.round(height) : null,
      mode: mode || null,
      lines: lines || null,
      colorProfile: colorProfile || null,
    });
  },

  async hideGameHud(): Promise<void> {
    return await invokeTyped('hide_game_hud');
  },

  async getGameHudState(): Promise<import('../types').GameHudPayload | null> {
    return (await invokeTyped('get_game_hud_state')) as import('../types').GameHudPayload | null;
  },

  async setGameHudPosition(x: number, y: number): Promise<void> {
    return await invokeTyped('set_game_hud_position', {
      x: Math.round(x),
      y: Math.round(y),
    });
  },

  async resizeGameHud(width: number, height: number, x?: number, y?: number): Promise<void> {
    return await invokeTyped('resize_game_hud', {
      width: Math.round(width),
      height: Math.round(height),
      x: x !== undefined ? Math.round(x) : null,
      y: y !== undefined ? Math.round(y) : null,
    });
  },

  async getDynamicTranslators(): Promise<DynamicExtensionInfo[]> {
    const list = await invokeTyped('get_dynamic_translators');
    registerDynamicTranslatorDetails(list);
    return list;
  },

  async reloadDynamicTranslators(): Promise<DynamicExtensionInfo[]> {
    const list = await invokeTyped('reload_dynamic_translators');
    registerDynamicTranslatorDetails(list);
    return list;
  },

  async toggleDynamicTranslator(id: string, enabled: boolean): Promise<boolean> {
    return await invokeTyped('toggle_dynamic_translator', { id, enabled });
  },

  // Native Plugins (.dll via abi_stable) Commands
  async getNativePlugins(): Promise<NativePluginInfo[]> {
    return await invokeTyped('get_native_plugins');
  },

  async reloadNativePlugins(): Promise<NativePluginInfo[]> {
    return await invokeTyped('reload_native_plugins');
  },

  async testPluginHealth(
    kind: 'ocr' | 'translator' | 'speech' | 'tts',
    pluginId: string
  ): Promise<PluginTestResult> {
    return await invokeTyped('test_plugin_health', { kind, pluginId });
  },

  async openPluginsFolder(
    kind?: 'native' | 'dynamic' | 'dynamic_translators' | 'dynamic_ocr'
  ): Promise<string> {
    return await invokeTyped('open_plugins_folder', { kind });
  },

  async scaffoldDynamicExtension(
    category: 'ocr' | 'translator',
    id: string,
    name: string,
    author?: string
  ): Promise<string> {
    return await invokeTyped('scaffold_dynamic_extension', { category, id, name, author });
  },

  async installPluginFile(
    fileName: string,
    fileData?: number[],
    sourcePath?: string
  ): Promise<InstallPluginResponse> {
    return await invokeTyped('install_plugin_file', {
      fileName,
      fileData: fileData || null,
      sourcePath: sourcePath || null,
    });
  },

  async installPluginFromUrl(url: string): Promise<InstallPluginResponse> {
    return await invokeTyped('install_plugin_from_url', { url });
  },

  async checkPluginUpdates(): Promise<PluginUpdateInfo[]> {
    return await invokeTyped('check_plugin_updates');
  },

  async updatePluginFromManifest(manifestUri: string): Promise<InstallPluginResponse> {
    return await invokeTyped('update_plugin_from_manifest', { manifestUri });
  },

  async exportPluginBundle(pluginId: string, category?: string): Promise<string> {
    return await invokeTyped('export_plugin_bundle', {
      pluginId,
      category: category || null,
    });
  },

  async fetchMarketplacePlugins(customUrl?: string): Promise<MarketplaceIndexResponse> {
    return await invokeTyped('fetch_marketplace_plugins', { customUrl: customUrl || null });
  },

  // Subtitle Commands
  async loadSubtitles(filePath: string): Promise<SubtitleProject> {
    return await invokeTyped('load_subtitles', { filePath });
  },

  async checkProgress(filePath: string): Promise<boolean> {
    return await invokeTyped('check_progress', { filePath });
  },

  async loadProgress(filePath: string): Promise<SubtitleProject> {
    return await invokeTyped('load_progress', { filePath });
  },

  async saveProgress(project: SubtitleProject): Promise<void> {
    return await invokeTyped('save_progress', { project });
  },

  async exportSubtitles(params: {
    outputPath: string;
    project: SubtitleProject;
    useTranslated: boolean;
    mergeDual: boolean;
    secondaryOnTop: boolean;
    secondaryScale: number;
    secondaryAlpha: number;
    lineCharLimit: number;
  }): Promise<void> {
    return await invokeTyped('export_subtitles', {
      params: {
        output_path: params.outputPath,
        project: params.project,
        use_translated: params.useTranslated,
        merge_dual: params.mergeDual,
        secondary_on_top: params.secondaryOnTop,
        secondary_scale: params.secondaryScale,
        secondary_alpha: params.secondaryAlpha,
        line_char_limit: params.lineCharLimit,
      },
    });
  },

  async translateSubtitleChunk(
    entries: SubtitleEntry[],
    fromLang: string,
    toLang: string,
    promptProfile: string,
    customPrompt?: string
  ): Promise<ChunkTranslationResponse> {
    return await invokeTyped('translate_subtitle_chunk', {
      entries,
      fromLang,
      toLang,
      promptProfile,
      customPrompt: customPrompt || null,
    });
  },

  async listVideoSubtitleTracks(videoPath: string): Promise<SubtitleTrackInfo[]> {
    return await invokeTyped('list_video_subtitle_tracks', { videoPath });
  },

  async extractVideoSubtitles(
    videoPath: string,
    trackIndex: number,
    outputPath?: string,
    codecName?: string
  ): Promise<string> {
    return await invokeTyped('extract_video_subtitles', {
      videoPath,
      trackIndex,
      outputPath: outputPath || null,
      codecName: codecName || null,
    });
  },

  // Subtitle Dubbing, Audio Export & Project Package Commands
  async generateDubbingAudio(
    entry: SubtitleEntry,
    settings: DubbingRequestSettings
  ): Promise<SubtitleEntry> {
    return await invokeTyped('generate_dubbing_audio', {
      request: { entry, ...settings },
    });
  },

  async postprocessGeneratedDubAudio(
    entry: SubtitleEntry,
    trimAudioSilence?: boolean
  ): Promise<SubtitleEntry> {
    return await invokeTyped('postprocess_generated_dub_audio', {
      entry,
      trimAudioSilence: trimAudioSilence ?? false,
    });
  },

  async generateDubbingAudioBatch(
    entries: SubtitleEntry[],
    settings: DubbingRequestSettings,
    silenceSeconds?: number,
    minSilenceDuration?: number
  ): Promise<SubtitleEntry[]> {
    return await invokeTyped('generate_dubbing_audio_batch', {
      request: {
        entries,
        ...settings,
        silenceSeconds: silenceSeconds ?? null,
        minSilenceDuration: minSilenceDuration ?? null,
      },
    });
  },

  async splitDubBatchAudioSource(
    path: string,
    minSilenceDuration?: number
  ): Promise<string[]> {
    return await invokeTyped('split_dub_batch_audio_source', {
      path,
      minSilenceDuration: minSilenceDuration ?? null,
    });
  },

  async splitDubBatchAudioByTimestamps(
    path: string,
    segments: Array<{ startTime: number; endTime: number }>
  ): Promise<string[]> {
    return await invokeTyped('split_dub_batch_audio_by_timestamps', {
      path,
      segments,
    });
  },

  async fitDubRowAudioToSlot(
    entry: SubtitleEntry,
    maxSpeedup?: number | null
  ): Promise<SubtitleEntry> {
    return await invokeTyped('fit_dub_row_audio_to_slot', {
      entry,
      maxSpeedup: maxSpeedup ?? null,
    });
  },

  async exportDubbedAudio(request: ExportDubbedAudioRequest): Promise<void> {
    return await invokeTyped('export_dubbed_audio', { request });
  },

  async probeMediaStreams(path: string): Promise<MediaFileProbeResult> {
    return await invokeTyped('probe_media_streams', { path });
  },

  async detectMediaBoundaries(
    path: string,
    opts?: { noiseDb?: number; minSilenceSec?: number; sceneThreshold?: number }
  ): Promise<import('../types').MediaBoundariesResult> {
    return await invokeTyped('detect_media_boundaries', {
      path,
      noiseDb: opts?.noiseDb ?? null,
      minSilenceSec: opts?.minSilenceSec ?? null,
      sceneThreshold: opts?.sceneThreshold ?? null,
    });
  },

  async exportDubbedVideo(request: ExportDubbedVideoRequest): Promise<void> {
    return await invokeTyped('export_dubbed_video', { request });
  },

  async cleanupOrphanedDubAudio(
    referencedPaths: string[]
  ): Promise<CleanupOrphanedAudioResult> {
    return await invokeTyped('cleanup_orphaned_dub_audio', {
      referencedPaths,
    });
  },

  async saveDubbingProject(
    path: string,
    document: DubbingProjectDocument
  ): Promise<void> {
    return await invokeTyped('save_dubbing_project', { path, document });
  },

  async loadDubbingProject(path: string): Promise<DubbingProjectDocument> {
    return await invokeTyped('load_dubbing_project', { path });
  },

  async dubbingProjectAssetReport(
    document: DubbingProjectDocument
  ): Promise<DubbingProjectAssetReport> {
    return await invokeTyped('dubbing_project_asset_report', {
      document,
    });
  },

  async exportDubbingPackage(
    path: string,
    document: DubbingProjectDocument
  ): Promise<void> {
    return await invokeTyped('export_dubbing_package', { path, document });
  },

  async importDubbingPackage(path: string): Promise<DubbingPackageImport> {
    return await invokeTyped('import_dubbing_package', { path });
  },

  async readDubbingAudioDataUrl(path: string): Promise<string> {
    return await invokeTyped('read_dubbing_audio_data_url', { path });
  },

  async saveDubbingAutosave(document: DubbingProjectDocument): Promise<void> {
    return await invokeTyped('save_dubbing_autosave', { document });
  },

  async loadDubbingAutosave(): Promise<DubbingProjectDocument | null> {
    return await invokeTyped('load_dubbing_autosave');
  },

  async clearDubbingAutosave(): Promise<void> {
    return await invokeTyped('clear_dubbing_autosave');
  },

  async onTtsGenerationPhase(
    callback: (event: TtsGenerationPhaseEvent) => void
  ): Promise<UnlistenFn> {
    return await listen<TtsGenerationPhaseEvent>('tts-generation-phase', (event) => {
      callback(event.payload);
    });
  },

  async onDubExportProgress(
    callback: (event: DubExportProgressEvent) => void
  ): Promise<UnlistenFn> {
    return await listen<DubExportProgressEvent>('dub-export-progress', (event) => {
      callback(event.payload);
    });
  },

  // Audiobooks Studio Commands
  async listAudiobookProjects(): Promise<AudiobookProjectSummary[]> {
    return await invokeTyped('list_audiobook_projects');
  },

  async loadAudiobookProject(projectId: string): Promise<AudiobookProject> {
    return await invokeTyped('load_audiobook_project', { projectId });
  },

  async saveAudiobookProject(project: AudiobookProject): Promise<AudiobookProjectSummary> {
    return await invokeTyped('save_audiobook_project', { project });
  },

  async deleteAudiobookProject(projectId: string, deleteAudioCache = true): Promise<void> {
    return await invokeTyped('delete_audiobook_project', { projectId, deleteAudioCache });
  },

  async importAudiobookSource(
    path: string,
    options?: AudiobookImportOptions
  ): Promise<AudiobookProject> {
    return await invokeTyped('import_audiobook_source', {
      path,
      options: options ?? null,
    });
  },

  async parseAudiobookText(
    text: string,
    options?: AudiobookImportOptions
  ): Promise<AudiobookProject> {
    return await invokeTyped('parse_audiobook_text', {
      text,
      options: options ?? null,
    });
  },

  async saveAudiobookProjectFile(path: string, project: AudiobookProject): Promise<void> {
    return await invokeTyped('save_audiobook_project_file', { path, project });
  },

  async loadAudiobookProjectFile(path: string): Promise<AudiobookProject> {
    return await invokeTyped('load_audiobook_project_file', { path });
  },

  async importAudiobookCover(projectId: string, sourcePath: string): Promise<string> {
    return await invokeTyped('import_audiobook_cover', { projectId, sourcePath });
  },

  async readAudiobookCoverDataUrl(path: string): Promise<string> {
    return await invokeTyped('read_audiobook_cover_data_url', { path });
  },

  async generateAudiobookSegmentAudio(
    request: AudiobookGenerateSegmentRequest
  ): Promise<AudiobookSegment> {
    return await invokeTyped('generate_audiobook_segment_audio', { request });
  },

  async generateAudiobookAudioAsset(
    request: AudiobookGenerateAssetRequest
  ): Promise<AudiobookGenerateAssetResult> {
    return await invokeTyped('generate_audiobook_audio_asset', { request });
  },

  async reanalyzeAudiobookSegmentAudio(segment: AudiobookSegment): Promise<AudiobookSegment> {
    return await invokeTyped('reanalyze_audiobook_segment_audio', { segment });
  },

  async exportAudiobook(request: AudiobookExportRequest): Promise<AudiobookExportResult> {
    return await invokeTyped('export_audiobook', { request });
  },

  async cancelAudiobookExport(): Promise<void> {
    return await invokeTyped('cancel_audiobook_export');
  },

  async cleanupAudiobookCache(project: AudiobookProject): Promise<AudiobookCacheCleanupResult> {
    return await invokeTyped('cleanup_audiobook_cache', { project });
  },

  async previewAudiobookSpeechText(params: {
    text: string;
    cleanTextForSpeech: boolean;
    normalizePolishText: boolean;
    language?: string | null;
    pronunciationRules?: import('../types').PronunciationRule[];
  }): Promise<string> {
    return await invokeTyped('preview_audiobook_speech_text', {
      text: params.text,
      cleanTextForSpeech: params.cleanTextForSpeech,
      normalizePolishText: params.normalizePolishText,
      language: params.language ?? null,
      pronunciationRules: params.pronunciationRules ?? null,
    });
  },

  async listAudiobookSeries(): Promise<import('../types').AudiobookSeriesRoster[]> {
    return await invokeTyped('list_audiobook_series');
  },

  async saveAudiobookSeries(
    roster: import('../types').AudiobookSeriesRoster
  ): Promise<import('../types').AudiobookSeriesRoster> {
    return await invokeTyped('save_audiobook_series', { roster });
  },

  async deleteAudiobookSeries(seriesId: string): Promise<void> {
    await invokeTyped('delete_audiobook_series', { seriesId });
  },

  async enhanceAudioWithMossformer2(
    audioPath: string,
    mode: 'denoise' | 'superres'
  ): Promise<import('../types').MossFormerEnhanceResult> {
    return await invokeTyped('enhance_audio_with_mossformer2', { audioPath, mode });
  },

  async separateSpeakersWithMossformer2(
    audioPath: string
  ): Promise<import('../types').MossFormerStemOutput[]> {
    return await invokeTyped('separate_speakers_with_mossformer2', { audioPath });
  },

  async separateMediaStemsAudiocpp(
    audioPath: string,
    modelId:
      | 'dbs-tiger-dnr'
      | 'dbs-bsrnn-dnr'
      | 'bs-roformer-ep368'
      | 'mel-band-roformer'
      | 'dialogue-sidon2'
  ): Promise<import('../types').MossFormerStemOutput[]> {
    return await invokeTyped('separate_media_stems_audiocpp', { audioPath, modelId });
  },

  async enhanceAudioWithOvertone(
    audioPath: string,
    variant: 'base' | 'small' = 'base'
  ): Promise<import('../types').MossFormerEnhanceResult> {
    return await invokeTyped('enhance_audio_with_overtone', { audioPath, variant });
  },

  async getAudiocppVersion(): Promise<import('../types').AudioCppVersionInfo> {
    return await invokeTyped('get_audiocpp_version');
  },

  async getAudioSpectrumFrames(
    path: string,
    frames = 72,
    bins = 24
  ): Promise<import('../types').AudioSpectrumResult> {
    return await invokeTyped('get_audio_spectrum_frames', { path, frames, bins });
  },

  async computeSpeakerSimilarityAudiocpp(
    referencePath: string,
    candidatePath: string,
    modelId: 'wespeaker-resnet34-lm' | 'redimnet2-plus-lmft' = 'wespeaker-resnet34-lm'
  ): Promise<import('../types').SpeakerSimilarityResult> {
    return await invokeTyped('compute_speaker_similarity_audiocpp', {
      referencePath,
      candidatePath,
      modelId,
    });
  },

  async restartAudiocppServer(): Promise<boolean> {
    return await invokeTyped('restart_audiocpp_server');
  },

  async extractSurroundCenterChannel(
    mediaPath: string,
    audioStreamIndex?: number | null
  ): Promise<import('../types').CenterChannelExtractResult> {
    return await invokeTyped('extract_surround_center_channel', {
      mediaPath,
      audioStreamIndex: audioStreamIndex ?? null,
    });
  },

  async exportDubbingAudacityZip(params: {
    path: string;
    entries: SubtitleEntry[];
    title?: string | null;
    sampleRate?: number | null;
  }): Promise<AudiobookExportResult> {
    return await invokeTyped('export_dubbing_audacity_zip', {
      path: params.path,
      entries: params.entries,
      title: params.title ?? null,
      sampleRate: params.sampleRate ?? null,
    });
  },

  async getAudioWaveformPeaks(path: string, buckets = 64): Promise<WaveformPeaksResult> {
    return await invokeTyped('get_audio_waveform_peaks', { path, buckets });
  },

  async onAudiobookGenerationPhase(
    callback: (event: AudiobookGenerationPhaseEvent) => void
  ): Promise<UnlistenFn> {
    return await listen<AudiobookGenerationPhaseEvent>('audiobook-generation-phase', (event) => {
      callback(event.payload);
    });
  },

  async onAudioCppModelStatus(
    callback: (event: AudioCppModelStatusEvent) => void
  ): Promise<UnlistenFn> {
    return await listen<AudioCppModelStatusEvent>('audiocpp-model-status', (event) => {
      callback(event.payload);
    });
  },

  async onAudiobookExportProgress(
    callback: (event: AudiobookExportProgressEvent) => void
  ): Promise<UnlistenFn> {
    return await listen<AudiobookExportProgressEvent>('audiobook-export-progress', (event) => {
      callback(event.payload);
    });
  },

  // Generic Browser-Backed Translator Session Hooks
  async launchWebTranslator(pluginId: string): Promise<WebSessionStatus> {
    return await invokeTyped('launch_web_translator', { pluginId });
  },

  async getWebTranslatorStatus(pluginId: string): Promise<WebSessionStatus> {
    return await invokeTyped('get_web_translator_status', { pluginId });
  },

  async testWebTranslator(pluginId: string, text: string, toLang: string): Promise<string> {
    return await invokeTyped('test_web_translator', { pluginId, text, toLang });
  },

  // LLM Commands
  async testLlmConnection(
    apiUrl: string,
    apiKey: string,
    model: string
  ): Promise<LlmTestResult> {
    return await invokeTyped('test_llm_connection', {
      apiUrl,
      apiKey,
      model,
    });
  },

  async fetchLlmModels(
    apiUrl: string,
    apiKey: string
  ): Promise<ModelListResult> {
    return await invokeTyped('fetch_llm_models', {
      apiUrl,
      apiKey,
    });
  },

  async cleanText(text: string, settings?: TextCleanSettings): Promise<string> {
    return await invokeTyped('clean_text', { text, settings: settings || null });
  },

  async evaluateLlmJudge(
    prompt: string,
    llm: LlmSettings
  ): Promise<{ content: string; model: string; durationMs: number }> {
    return (await invokeTyped('evaluate_llm_judge', {
      prompt,
      apiUrl: llm?.api_url || '',
      apiKey: llm?.api_key || '',
      model: (llm?.chat_model || llm?.model || '').trim(),
    })) as { content: string; model: string; durationMs: number };
  },

  async unloadLocalLlm(
    apiUrl: string,
    model: string
  ): Promise<import('../types').LocalLlmUnloadResult> {
    return await invokeTyped('unload_local_llm', { apiUrl, model });
  },

  async getLocalLlmRouterStatus(
    apiUrl: string
  ): Promise<import('../types').LocalLlmRouterStatus> {
    return await invokeTyped('get_local_llm_router_status', { apiUrl });
  },

  async controlLocalLlmRouter(
    apiUrl: string,
    action: 'unload_all' | 'pause' | 'resume' | 'unload_model',
    model?: string | null
  ): Promise<import('../types').LocalLlmUnloadResult> {
    return await invokeTyped('control_local_llm_router', {
      apiUrl,
      action,
      model: model ?? null,
    });
  },

  async getLiveMcpBridgeStatus(): Promise<import('../types').LiveMcpBridgeStatus> {
    return await invokeTyped('get_live_mcp_bridge_status');
  },

  async startLiveMcpBridge(): Promise<import('../types').LiveMcpBridgeStatus> {
    return await invokeTyped('start_live_mcp_bridge');
  },

  async stopLiveMcpBridge(): Promise<import('../types').LiveMcpBridgeStatus> {
    return await invokeTyped('stop_live_mcp_bridge');
  },

  // Game Text Hooker
  async getHookableProcesses(): Promise<HookProcessInfo[]> {
    return await invokeTyped('get_hookable_processes');
  },

  async attachTextHook(pid: number, processName: string, pluginId?: string): Promise<void> {
    return await invokeTyped('attach_text_hook', {
      pid,
      processName,
      pluginId: pluginId || null,
    });
  },

  async detachTextHook(): Promise<void> {
    return await invokeTyped('detach_text_hook');
  },

  async getTextHookStatus(): Promise<HookStatus> {
    return await invokeTyped('get_text_hook_status');
  },

  // Settings Commands
  async getSettings(): Promise<AppSettings> {
    return await invokeTyped('get_settings');
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    return await invokeTyped('save_settings', { settings });
  },

  async importSettingFile(
    sourcePath: string,
    category: 'voices' | 'sounds' | 'model',
    options?: { engineId?: string; allowedExtensions?: string[] }
  ): Promise<string> {
    return await invokeTyped('import_setting_file', {
      sourcePath,
      category,
      engineId: options?.engineId ?? null,
      allowedExtensions: options?.allowedExtensions ?? null,
    });
  },

  async getSystemFontFamilies(): Promise<SystemFontFamily[]> {
    try {
      return await invokeTyped('get_system_font_families');
    } catch {
      return [];
    }
  },

  async setWindowTitle(title: string): Promise<void> {
    try {
      await invokeTyped('set_window_title', { title });
    } catch {
      if (typeof document !== 'undefined') {
        document.title = title;
      }
    }
  },

  async startWindowDragging(): Promise<void> {
    await invokeTyped('start_window_dragging');
  },

  async setWindowThemeColor(params: {
    bgColor: string;
    textColor?: string;
    isDark?: boolean;
  }): Promise<void> {
    try {
      await invokeTyped('set_window_theme_color', {
        bgColor: params.bgColor,
        textColor: params.textColor ?? null,
        isDark: params.isDark ?? null,
      });
    } catch {
      // In browser preview or non-Windows platform, safely ignore
    }
  },

  // Diagnostics and Logging Commands
  async logClientMessage(level: string, source: string, message: string): Promise<void> {
    return await invokeTyped('log_client_message', { level, source, message });
  },

  async openLogsFolder(): Promise<string> {
    return await invokeTyped('open_logs_folder');
  },

  async getRecentBackendLogs(lines?: number): Promise<string[]> {
    return await invokeTyped('get_recent_backend_logs', { lines: lines || null });
  },

  async getSystemDiagnostics(): Promise<SystemDiagnostics> {
    return await invokeTyped('get_system_diagnostics');
  },

  async getProcessResourceMetrics(): Promise<ProcessResourceMetrics> {
    return await invokeTyped('get_process_resource_metrics');
  },

  // Speech Recordings History, Repaste & Audio Cue Helpers
  async listSpeechRecordings(): Promise<SpeechRecordingEntry[]> {
    return await invokeTyped('list_speech_recordings');
  },

  async toggleSpeechRecordingSaved(id: string): Promise<boolean> {
    return await invokeTyped('toggle_speech_recording_saved', { id });
  },

  async getDictationNotices(): Promise<DictationNotice[]> {
    return await invokeTyped('get_dictation_notices');
  },

  async dismissDictationNotice(
    source: DictationNotice['source'],
    code: string
  ): Promise<void> {
    return await invokeTyped('dismiss_dictation_notice', { source, code });
  },

  async onDictationNoticesChanged(
    cb: (ev: DictationNoticesChangedEvent) => void
  ): Promise<UnlistenFn> {
    return await listen<DictationNoticesChangedEvent>('dictation-notices-changed', (event) => {
      cb(event.payload);
    });
  },

  async runKeyboardDiagnostic(durationSecs?: number): Promise<KeyboardDiagnosticReport> {
    return await invokeTyped('run_keyboard_diagnostic', {
      durationSecs: durationSecs ?? null,
    });
  },

  async getSpeechRecordingAudio(id: string): Promise<string> {
    return await invokeTyped('get_speech_recording_audio', { id });
  },

  async retranscribeSpeechRecording(
    id: string,
    options?: { providerOverride?: string; modelOverride?: string; langOverride?: string }
  ): Promise<SpeechRecordingEntry> {
    return await invokeTyped('retranscribe_speech_recording', {
      id,
      providerOverride: options?.providerOverride ?? null,
      modelOverride: options?.modelOverride ?? null,
      langOverride: options?.langOverride ?? null,
    });
  },

  async deleteSpeechRecording(id: string): Promise<void> {
    return await invokeTyped('delete_speech_recording', { id });
  },

  async clearSpeechRecordings(): Promise<void> {
    return await invokeTyped('clear_speech_recordings');
  },

  async searchSpeechRecordings(query: string): Promise<SpeechRecordingEntry[]> {
    return await invokeTyped('search_speech_recordings', { query });
  },

  async exportSpeechRecordings(format: 'txt' | 'srt'): Promise<string> {
    return await invokeTyped('export_speech_recordings', { format });
  },

  async enqueueSpeechFileJob(
    filePath: string,
    lang: string,
    provider?: string,
    modelOverride?: string
  ): Promise<SpeechTranscriptionJob> {
    return await invokeTyped('enqueue_speech_file_job', {
      filePath,
      lang,
      provider: provider || null,
      modelOverride: modelOverride || null,
    });
  },

  async enqueueSpeechRetranscribeJob(
    recordingId: string,
    lang?: string,
    provider?: string,
    modelOverride?: string
  ): Promise<SpeechTranscriptionJob> {
    return await invokeTyped('enqueue_speech_retranscribe_job', {
      recordingId,
      lang: lang || null,
      provider: provider || null,
      modelOverride: modelOverride || null,
    });
  },

  async cancelSpeechJob(jobId: string): Promise<boolean> {
    return await invokeTyped('cancel_speech_job', { jobId });
  },

  async listSpeechJobs(): Promise<SpeechTranscriptionJob[]> {
    return await invokeTyped('list_speech_jobs');
  },

  async onSpeechTranscriptionJob(
    cb: (job: SpeechTranscriptionJob) => void
  ): Promise<UnlistenFn> {
    return await listen<SpeechTranscriptionJob>('speech-transcription-job', (event) => {
      cb(event.payload);
    });
  },

  async captureHotkeyWithHandyKeys(timeoutMs = 5000): Promise<string | null> {
    return await invokeTyped('capture_hotkey_with_handy_keys', { timeoutMs });
  },

  async onSettingsUpdatedFromBackend(cb: (settings: AppSettings) => void): Promise<UnlistenFn> {
    return await listen<AppSettings>('settings-updated-from-backend', (event) => {
      cb(event.payload);
    });
  },

  async readAudioCueDataUrl(filePath: string): Promise<string> {
    return await invokeTyped('read_audio_cue_data_url', { filePath });
  },

  async playNativeSoundCue(kind: 'start' | 'stop' | 'success' | 'error'): Promise<boolean> {
    return await invokeTyped('play_native_sound_cue', { kind });
  },

  async diarizeAudioFile(filePath: string, modelId?: string): Promise<SpeakerSegment[]> {
    return await invokeTyped('diarize_audio_file', {
      filePath,
      modelId: modelId || null,
    });
  },

  async diarizeSpeechRecording(
    recordingId: string,
    modelId?: string
  ): Promise<SpeakerSegment[]> {
    return await invokeTyped('diarize_speech_recording', {
      recordingId,
      modelId: modelId || null,
    });
  },

  async detectSpeechTurn(
    audioBase64: string,
    format: string,
    modelId?: string,
    threshold?: number
  ): Promise<TurnDetectionResult> {
    return await invokeTyped('detect_speech_turn', {
      audioBase64,
      format,
      modelId: modelId || null,
      threshold: threshold ?? null,
    });
  },

  async checkAppUpdate(): Promise<AppUpdateInfo> {
    return await invokeTyped('check_app_update');
  },

  async installAppUpdate(): Promise<boolean> {
    return await invokeTyped('install_app_update');
  },

  async getAppUpdateState(): Promise<AppUpdateState> {
    return await invokeTyped('get_app_update_state');
  },

  async downloadAppUpdate(): Promise<AppUpdateState> {
    return await invokeTyped('download_app_update');
  },

  async restartToApplyUpdate(): Promise<boolean> {
    return await invokeTyped('restart_to_apply_update');
  },

  async dismissAppUpdate(version: string): Promise<void> {
    return await invokeTyped('dismiss_app_update', { version });
  },

  async voiceTrainingListEngines(): Promise<VoiceTrainingEngineDescriptor[]> {
    return (await invokeTyped('voice_training_list_engines')) as VoiceTrainingEngineDescriptor[];
  },

  async voiceTrainingGetEnvStatus(
    engineId?: string,
    torchProfile?: string
  ): Promise<VoiceTrainingEnvStatus> {
    return (await invokeTyped('voice_training_get_env_status', {
      engineId: engineId ?? null,
      torchProfile: torchProfile ?? null,
    })) as VoiceTrainingEnvStatus;
  },

  async voiceTrainingInstallEnv(
    engineId?: string,
    torchProfile?: string
  ): Promise<VoiceTrainingCudaProbeResult> {
    return (await invokeTyped('voice_training_install_env', {
      engineId: engineId ?? null,
      torchProfile: torchProfile ?? null,
    })) as VoiceTrainingCudaProbeResult;
  },

  async voiceTrainingProbeCuda(
    engineId?: string,
    torchProfile?: string
  ): Promise<VoiceTrainingCudaProbeResult> {
    return (await invokeTyped('voice_training_probe_cuda', {
      engineId: engineId ?? null,
      torchProfile: torchProfile ?? null,
    })) as VoiceTrainingCudaProbeResult;
  },

  async voiceTrainingPrepareDataset(
    config: VoiceTrainingDatasetConfig
  ): Promise<VoiceTrainingDatasetReport> {
    return (await invokeTyped('voice_training_prepare_dataset', {
      config,
    })) as VoiceTrainingDatasetReport;
  },

  async voiceTrainingCancelDataset(): Promise<void> {
    await invokeTyped('voice_training_cancel_dataset');
  },

  async voiceTrainingListDatasetClips(datasetDir: string): Promise<VoiceTrainingClipMeta[]> {
    return (await invokeTyped('voice_training_list_dataset_clips', {
      datasetDir,
    })) as VoiceTrainingClipMeta[];
  },

  async voiceTrainingDeleteDatasetClip(
    datasetDir: string,
    clipPath: string
  ): Promise<VoiceTrainingClipMeta[]> {
    return (await invokeTyped('voice_training_delete_dataset_clip', {
      datasetDir,
      clipPath,
    })) as VoiceTrainingClipMeta[];
  },

  async voiceTrainingUpdateDatasetClip(
    datasetDir: string,
    clipPath: string,
    text: string
  ): Promise<VoiceTrainingClipMeta[]> {
    return (await invokeTyped('voice_training_update_dataset_clip', {
      datasetDir,
      clipPath,
      text,
    })) as VoiceTrainingClipMeta[];
  },

  async voiceTrainingBuildVoxcpmYaml(config: VoiceTrainingConfig): Promise<string> {
    return await invokeTyped('voice_training_build_voxcpm_yaml', { config });
  },

  async voiceTrainingBuildEngineConfig(config: VoiceTrainingConfig): Promise<string> {
    return await invokeTyped('voice_training_build_engine_config', { config });
  },

  async voiceTrainingExportMergedGguf(
    request: MergedGgufExportRequest
  ): Promise<MergedGgufExportResult> {
    return (await invokeTyped('voice_training_export_merged_gguf', {
      request,
    })) as MergedGgufExportResult;
  },

  async voiceTrainingExportCloudBundle(
    request: CloudBundleRequest
  ): Promise<CloudBundleResult> {
    return (await invokeTyped('voice_training_export_cloud_bundle', {
      request,
    })) as CloudBundleResult;
  },

  async voiceTrainingStart(config: VoiceTrainingConfig): Promise<VoiceTrainingStatus> {
    return (await invokeTyped('voice_training_start', { config })) as VoiceTrainingStatus;
  },

  async voiceTrainingStop(): Promise<boolean> {
    return await invokeTyped('voice_training_stop');
  },

  async voiceTrainingGetStatus(): Promise<VoiceTrainingStatus> {
    return (await invokeTyped('voice_training_get_status')) as VoiceTrainingStatus;
  },

  async voiceTrainingScoreQa(
    candidates: VoiceTrainingQaCandidateInput[]
  ): Promise<VoiceTrainingQaCandidateScore[]> {
    return (await invokeTyped('voice_training_score_qa', {
      candidates,
    })) as VoiceTrainingQaCandidateScore[];
  },

  async voiceTrainingRunQaSweep(
    request: VoiceTrainingQaSweepRequest
  ): Promise<VoiceTrainingQaSweepCandidateResult[]> {
    return (await invokeTyped('voice_training_run_qa_sweep', {
      request,
    })) as VoiceTrainingQaSweepCandidateResult[];
  },

  async voiceTrainingLoadShowcaseManifest(dir: string): Promise<VoiceShowcaseManifest> {
    return (await invokeTyped('voice_training_load_showcase_manifest', {
      dir,
    })) as VoiceShowcaseManifest;
  },

  async voiceTrainingActivateProfile(
    request: ActivateLoraProfileRequest
  ): Promise<VoiceProfile> {
    return (await invokeTyped('voice_training_activate_profile', { request })) as VoiceProfile;
  },
};
