import './tauriBrowserPolyfill.ts';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AppSettings,
  ChunkTranslationResponse,
  DictationHotkeyActionEvent,
  DictationOverlayStateEvent,
  DynamicExtensionInfo,
  GgufInspectResult,
  GrokWebStatus,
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
} from '../types';
import { registerDynamicTranslatorDetails, registerDynamicOcrDetails } from '../utils/translatorDetails.ts';

export const api = {
  // OCR Commands
  async startInteractiveSnipping(
    lang: string = 'auto',
    engine?: string,
    multiEngines?: string[]
  ): Promise<OcrResultPayload | null> {
    return await invoke<OcrResultPayload | null>('start_interactive_snipping', {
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
    return await invoke<RoiWatchEvaluation>('probe_roi_change', { x1, y1, x2, y2 });
  },

  async resetRoiWatchState(): Promise<void> {
    return await invoke<void>('reset_roi_watch_state');
  },

  async getForegroundWindowInfo(): Promise<ForegroundWindowInfo | null> {
    try {
      return await invoke<ForegroundWindowInfo | null>('get_foreground_window_info');
    } catch {
      return null;
    }
  },

  async setGameHudClickThrough(enabled: boolean): Promise<boolean> {
    try {
      return await invoke<boolean>('set_game_hud_click_through', { enabled });
    } catch {
      return false;
    }
  },

  async ocrLastSavedArea(
    lang: string = 'auto',
    engine?: string,
    multiEngines?: string[]
  ): Promise<OcrResultPayload> {
    return await invoke<OcrResultPayload>('ocr_last_saved_area', {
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
    return await invoke<string>('ocr_image_base64', {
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
    return await invoke<OcrResultPayload>('ocr_image_structured', {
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
    return await invoke<MultiOcrResult[]>('ocr_image_multi', {
      imageBase64,
      lang,
      engines,
    });
  },

  async getDynamicOcrEngines(): Promise<DynamicExtensionInfo[]> {
    const list = await invoke<DynamicExtensionInfo[]>('get_dynamic_ocr_engines');
    registerDynamicOcrDetails(list);
    return list;
  },

  async reloadDynamicOcrEngines(): Promise<DynamicExtensionInfo[]> {
    const list = await invoke<DynamicExtensionInfo[]>('reload_dynamic_ocr_engines');
    registerDynamicOcrDetails(list);
    return list;
  },

  async toggleDynamicOcrEngine(id: string, enabled: boolean): Promise<boolean> {
    return await invoke<boolean>('toggle_dynamic_ocr_engine', { id, enabled });
  },

  async checkOcrEnginesAvailability(): Promise<Record<string, boolean>> {
    return await invoke<Record<string, boolean>>('check_ocr_engines_availability');
  },

  async openGoogleCaptchaResolver(mode?: 'online' | 'local'): Promise<void> {
    return await invoke<void>('open_google_captcha_resolver', { mode: mode || null });
  },

  async closeGoogleCaptchaResolver(): Promise<void> {
    return await invoke<void>('close_google_captcha_resolver');
  },

  // Speech-to-Text Commands
  async startChromeSpeech(lang: string = 'pl-PL'): Promise<void> {
    return await invoke<void>('start_chrome_speech', { lang });
  },

  async stopChromeSpeech(): Promise<void> {
    return await invoke<void>('stop_chrome_speech');
  },

  async transcribeAudio(
    audioBase64: string,
    format: string = 'wav',
    lang: string = 'auto',
    provider?: string,
    forceLlmPostProcess?: boolean
  ): Promise<string> {
    return await invoke<string>('transcribe_audio', {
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
    return await invoke<string>('transcribe_audio_file', {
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
    return await invoke<void>('show_dictation_overlay', {
      phase,
      label: label || null,
      noticeCode: noticeCode || null,
    });
  },

  async hideDictationOverlay(): Promise<void> {
    return await invoke<void>('hide_dictation_overlay');
  },

  async cancelDictationSession(): Promise<void> {
    return await invoke<void>('cancel_dictation_session');
  },

  async onDictationOverlayState(
    cb: (ev: DictationOverlayStateEvent) => void
  ): Promise<UnlistenFn> {
    return await listen<DictationOverlayStateEvent>('dictation-overlay-state', (event) => {
      cb(event.payload);
    });
  },

  async pasteTextToActiveWindow(text: string): Promise<void> {
    return await invoke<void>('paste_text_to_active_window', { text });
  },

  async listNativeAudioDevices(): Promise<NativeAudioDevice[]> {
    return await invoke<NativeAudioDevice[]>('list_native_audio_devices');
  },

  async listLocalAsrDevices(): Promise<TranscribeDeviceInfo[]> {
    return await invoke<TranscribeDeviceInfo[]>('list_local_asr_devices');
  },

  async inspectLocalGgufModel(modelId?: string): Promise<GgufInspectResult> {
    return await invoke<GgufInspectResult>('inspect_local_gguf_model', {
      modelId: modelId || null,
    });
  },

  async notifyDictationProcessingState(busy: boolean): Promise<void> {
    return await invoke<void>('notify_dictation_processing_state', { busy });
  },

  async startNativeRecording(lang: string, provider?: string): Promise<string> {
    return await invoke<string>('start_native_recording', {
      lang,
      provider: provider || null,
    });
  },

  async stopNativeRecording(
    lang?: string,
    forceLlmPostProcess?: boolean
  ): Promise<NativeRecordingResult> {
    return await invoke<NativeRecordingResult>('stop_native_recording', {
      lang: lang || null,
      forceLlmPostProcess: forceLlmPostProcess ?? null,
    });
  },

  async cancelNativeRecording(): Promise<void> {
    return await invoke<void>('cancel_native_recording');
  },

  async startNativeMicTest(): Promise<string> {
    return await invoke<string>('start_native_mic_test');
  },

  async stopNativeMicTest(): Promise<void> {
    return await invoke<void>('stop_native_mic_test');
  },

  async startNativeVadContinuous(lang?: string): Promise<string> {
    return await invoke<string>('start_native_vad_continuous', {
      lang: lang || null,
    });
  },

  async stopNativeVadContinuous(): Promise<void> {
    return await invoke<void>('stop_native_vad_continuous');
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
    return await invoke<TtsAudioResult>('synthesize_speech', {
      text,
      lang: lang || null,
      provider: provider || null,
      voice: voice || null,
      speed: speed ?? null,
      options: options ?? null,
    });
  },

  async listGeminiTtsModels(apiUrl?: string, apiKey?: string): Promise<string[]> {
    return await invoke<string[]>('list_gemini_tts_models', {
      apiUrl: apiUrl || null,
      apiKey: apiKey || null,
    });
  },

  async verifyAudioWithWhisper(
    request: import('../types').WhisperVerifyRequest
  ): Promise<import('../types').WhisperVerifyResult> {
    return await invoke('verify_audio_with_whisper', { request });
  },

  async alignAudio(
    request: import('../types').ForcedAlignRequest
  ): Promise<import('../types').ForcedAlignResult> {
    return await invoke('align_audio', { request });
  },

  // Model Downloader & Offline Weights Commands
  async checkModelStatus(engine: string, modelId: string): Promise<ModelStatus> {
    return await invoke<ModelStatus>('check_model_status', { engine, modelId });
  },

  async downloadModel(engine: string, modelId: string): Promise<ModelStatus> {
    return await invoke<ModelStatus>('download_model', { engine, modelId });
  },

  async openModelsFolder(engine?: string): Promise<string> {
    return await invoke<string>('open_models_folder', { engine: engine || null });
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
    return await invoke('runtime_model_backend_status');
  },

  async stopModelBackend(): Promise<boolean> {
    return await invoke<boolean>('stop_model_backend');
  },

  async restartModelBackend(): Promise<import('../types').PythonBackendRuntimeStatus> {
    return await invoke('restart_model_backend');
  },

  async getRuntimeModelInventory(
    models: import('../types').ModelInventoryRequest[]
  ): Promise<import('../types').RuntimeModelInventoryItem[]> {
    return await invoke('runtime_model_inventory', { models });
  },

  async getRuntimeModelCacheSummary(
    models: import('../types').ModelInventoryRequest[]
  ): Promise<import('../types').RuntimeModelCacheSummary> {
    return await invoke('runtime_model_cache_summary', { models });
  },

  async pruneRuntimeModelCache(
    models: import('../types').ModelInventoryRequest[]
  ): Promise<import('../types').RuntimeModelCacheSummary> {
    return await invoke('prune_runtime_model_cache', { models });
  },

  async getRuntimeModelCatalog(): Promise<import('../types').RuntimeModelCatalogItem[]> {
    return await invoke('runtime_model_catalog');
  },

  async startRuntimeModelDownload(
    request: import('../types').ModelManagementRequest
  ): Promise<import('../types').RuntimeBackendJobStart> {
    return await invoke('start_runtime_model_download', { request });
  },

  async installTranscribeRuntime(): Promise<boolean> {
    return await invoke<boolean>('install_transcribe_runtime');
  },

  async getRuntimeModelDownloadStatus(
    jobId: string
  ): Promise<import('../types').RuntimeBackendJobStatus> {
    return await invoke('runtime_model_download_status', { jobId });
  },

  async cancelRuntimeModelDownload(jobId: string): Promise<boolean> {
    return await invoke<boolean>('cancel_runtime_model_download', { jobId });
  },

  async deleteRuntimeModel(
    request: import('../types').ModelManagementRequest
  ): Promise<import('../types').RuntimeModelOperationResult> {
    return await invoke('delete_runtime_model', { request });
  },

  async unloadRuntimeModel(backendName?: string | null): Promise<number> {
    return await invoke<number>('unload_runtime_model', { backendName: backendName || null });
  },

  async loadRuntimeModel(
    request: import('../types').ModelLoadRequest
  ): Promise<import('../types').PythonModelBackendStatus> {
    return await invoke('load_runtime_model', { request });
  },

  async getAudioCppStatus(): Promise<import('../types').AudioCppStatusResponse> {
    return await invoke('audiocpp_status');
  },

  async startAudioCppSetup(
    backend?: string | null,
    force?: boolean
  ): Promise<import('../types').PythonSetupStatus> {
    return await invoke('start_audiocpp_setup', {
      backend: backend || null,
      force: force ?? null,
    });
  },

  async getAudioCppSetupStatus(): Promise<import('../types').PythonSetupStatus> {
    return await invoke('audiocpp_setup_status');
  },

  async stopAudioCppServer(): Promise<boolean> {
    return await invoke<boolean>('stop_audiocpp_server');
  },

  async listAudioCppModels(): Promise<string[]> {
    return await invoke<string[]>('list_audiocpp_models');
  },

  async downloadDrama3Gguf(
    filename?: string | null
  ): Promise<import('../types').AudioCppGgufEntry> {
    return await invoke('download_drama3_gguf', { filename: filename || null });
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
    return await invoke<boolean>('check_ffmpeg');
  },

  async listCudaGpus(): Promise<import('../types').CudaGpuInfo[]> {
    return await invoke('list_cuda_gpus');
  },

  // Translation Commands
  async translateText(
    text: string,
    fromLang: string,
    toLang: string,
    provider?: string
  ): Promise<string> {
    return await invoke<string>('translate_text', {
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
    return await invoke<MultiTranslationResult[]>('translate_text_multi', {
      text,
      fromLang,
      toLang,
      providers,
    });
  },

  async hideQuickPopup(): Promise<void> {
    return await invoke<void>('hide_quick_popup');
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
    return await invoke<void>('show_game_hud', {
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
    return await invoke<void>('hide_game_hud');
  },

  async getGameHudState(): Promise<import('../types').GameHudPayload | null> {
    return await invoke<import('../types').GameHudPayload | null>('get_game_hud_state');
  },

  async setGameHudPosition(x: number, y: number): Promise<void> {
    return await invoke<void>('set_game_hud_position', {
      x: Math.round(x),
      y: Math.round(y),
    });
  },

  async resizeGameHud(width: number, height: number, x?: number, y?: number): Promise<void> {
    return await invoke<void>('resize_game_hud', {
      width: Math.round(width),
      height: Math.round(height),
      x: x !== undefined ? Math.round(x) : null,
      y: y !== undefined ? Math.round(y) : null,
    });
  },

  async getDynamicTranslators(): Promise<DynamicExtensionInfo[]> {
    const list = await invoke<DynamicExtensionInfo[]>('get_dynamic_translators');
    registerDynamicTranslatorDetails(list);
    return list;
  },

  async reloadDynamicTranslators(): Promise<DynamicExtensionInfo[]> {
    const list = await invoke<DynamicExtensionInfo[]>('reload_dynamic_translators');
    registerDynamicTranslatorDetails(list);
    return list;
  },

  async toggleDynamicTranslator(id: string, enabled: boolean): Promise<boolean> {
    return await invoke<boolean>('toggle_dynamic_translator', { id, enabled });
  },

  // Native Plugins (.dll via abi_stable) Commands
  async getNativePlugins(): Promise<NativePluginInfo[]> {
    return await invoke<NativePluginInfo[]>('get_native_plugins');
  },

  async reloadNativePlugins(): Promise<NativePluginInfo[]> {
    return await invoke<NativePluginInfo[]>('reload_native_plugins');
  },

  async testPluginHealth(
    kind: 'ocr' | 'translator' | 'speech' | 'tts',
    pluginId: string
  ): Promise<PluginTestResult> {
    return await invoke<PluginTestResult>('test_plugin_health', { kind, pluginId });
  },

  async openPluginsFolder(
    kind?: 'native' | 'dynamic' | 'dynamic_translators' | 'dynamic_ocr'
  ): Promise<string> {
    return await invoke<string>('open_plugins_folder', { kind });
  },

  async scaffoldDynamicExtension(
    category: 'ocr' | 'translator',
    id: string,
    name: string,
    author?: string
  ): Promise<string> {
    return await invoke<string>('scaffold_dynamic_extension', { category, id, name, author });
  },

  async installPluginFile(
    fileName: string,
    fileData?: number[],
    sourcePath?: string
  ): Promise<InstallPluginResponse> {
    return await invoke<InstallPluginResponse>('install_plugin_file', {
      fileName,
      fileData: fileData || null,
      sourcePath: sourcePath || null,
    });
  },

  async installPluginFromUrl(url: string): Promise<InstallPluginResponse> {
    return await invoke<InstallPluginResponse>('install_plugin_from_url', { url });
  },

  async checkPluginUpdates(): Promise<PluginUpdateInfo[]> {
    return await invoke<PluginUpdateInfo[]>('check_plugin_updates');
  },

  async updatePluginFromManifest(manifestUri: string): Promise<InstallPluginResponse> {
    return await invoke<InstallPluginResponse>('update_plugin_from_manifest', { manifestUri });
  },

  async exportPluginBundle(pluginId: string, category?: string): Promise<string> {
    return await invoke<string>('export_plugin_bundle', {
      pluginId,
      category: category || null,
    });
  },

  async fetchMarketplacePlugins(customUrl?: string): Promise<MarketplaceIndexResponse> {
    return await invoke<MarketplaceIndexResponse>('fetch_marketplace_plugins', { customUrl: customUrl || null });
  },

  // Subtitle Commands
  async loadSubtitles(filePath: string): Promise<SubtitleProject> {
    return await invoke<SubtitleProject>('load_subtitles', { filePath });
  },

  async checkProgress(filePath: string): Promise<boolean> {
    return await invoke<boolean>('check_progress', { filePath });
  },

  async loadProgress(filePath: string): Promise<SubtitleProject> {
    return await invoke<SubtitleProject>('load_progress', { filePath });
  },

  async saveProgress(project: SubtitleProject): Promise<void> {
    return await invoke<void>('save_progress', { project });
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
    return await invoke<void>('export_subtitles', {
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
    return await invoke<ChunkTranslationResponse>('translate_subtitle_chunk', {
      entries,
      fromLang,
      toLang,
      promptProfile,
      customPrompt: customPrompt || null,
    });
  },

  async listVideoSubtitleTracks(videoPath: string): Promise<SubtitleTrackInfo[]> {
    return await invoke<SubtitleTrackInfo[]>('list_video_subtitle_tracks', { videoPath });
  },

  async extractVideoSubtitles(
    videoPath: string,
    trackIndex: number,
    outputPath?: string,
    codecName?: string
  ): Promise<string> {
    return await invoke<string>('extract_video_subtitles', {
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
    return await invoke<SubtitleEntry>('generate_dubbing_audio', {
      request: { entry, ...settings },
    });
  },

  async postprocessGeneratedDubAudio(
    entry: SubtitleEntry,
    trimAudioSilence?: boolean
  ): Promise<SubtitleEntry> {
    return await invoke<SubtitleEntry>('postprocess_generated_dub_audio', {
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
    return await invoke<SubtitleEntry[]>('generate_dubbing_audio_batch', {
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
    return await invoke<string[]>('split_dub_batch_audio_source', {
      path,
      minSilenceDuration: minSilenceDuration ?? null,
    });
  },

  async splitDubBatchAudioByTimestamps(
    path: string,
    segments: Array<{ startTime: number; endTime: number }>
  ): Promise<string[]> {
    return await invoke<string[]>('split_dub_batch_audio_by_timestamps', {
      path,
      segments,
    });
  },

  async fitDubRowAudioToSlot(
    entry: SubtitleEntry,
    maxSpeedup?: number | null
  ): Promise<SubtitleEntry> {
    return await invoke<SubtitleEntry>('fit_dub_row_audio_to_slot', {
      entry,
      maxSpeedup: maxSpeedup ?? null,
    });
  },

  async exportDubbedAudio(request: ExportDubbedAudioRequest): Promise<void> {
    return await invoke<void>('export_dubbed_audio', { request });
  },

  async probeMediaStreams(path: string): Promise<MediaFileProbeResult> {
    return await invoke<MediaFileProbeResult>('probe_media_streams', { path });
  },

  async exportDubbedVideo(request: ExportDubbedVideoRequest): Promise<void> {
    return await invoke<void>('export_dubbed_video', { request });
  },

  async cleanupOrphanedDubAudio(
    referencedPaths: string[]
  ): Promise<CleanupOrphanedAudioResult> {
    return await invoke<CleanupOrphanedAudioResult>('cleanup_orphaned_dub_audio', {
      referencedPaths,
    });
  },

  async saveDubbingProject(
    path: string,
    document: DubbingProjectDocument
  ): Promise<void> {
    return await invoke<void>('save_dubbing_project', { path, document });
  },

  async loadDubbingProject(path: string): Promise<DubbingProjectDocument> {
    return await invoke<DubbingProjectDocument>('load_dubbing_project', { path });
  },

  async dubbingProjectAssetReport(
    document: DubbingProjectDocument
  ): Promise<DubbingProjectAssetReport> {
    return await invoke<DubbingProjectAssetReport>('dubbing_project_asset_report', {
      document,
    });
  },

  async exportDubbingPackage(
    path: string,
    document: DubbingProjectDocument
  ): Promise<void> {
    return await invoke<void>('export_dubbing_package', { path, document });
  },

  async importDubbingPackage(path: string): Promise<DubbingPackageImport> {
    return await invoke<DubbingPackageImport>('import_dubbing_package', { path });
  },

  async readDubbingAudioDataUrl(path: string): Promise<string> {
    return await invoke<string>('read_dubbing_audio_data_url', { path });
  },

  async saveDubbingAutosave(document: DubbingProjectDocument): Promise<void> {
    return await invoke<void>('save_dubbing_autosave', { document });
  },

  async loadDubbingAutosave(): Promise<DubbingProjectDocument | null> {
    return await invoke<DubbingProjectDocument | null>('load_dubbing_autosave');
  },

  async clearDubbingAutosave(): Promise<void> {
    return await invoke<void>('clear_dubbing_autosave');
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
    return await invoke<AudiobookProjectSummary[]>('list_audiobook_projects');
  },

  async loadAudiobookProject(projectId: string): Promise<AudiobookProject> {
    return await invoke<AudiobookProject>('load_audiobook_project', { projectId });
  },

  async saveAudiobookProject(project: AudiobookProject): Promise<AudiobookProjectSummary> {
    return await invoke<AudiobookProjectSummary>('save_audiobook_project', { project });
  },

  async deleteAudiobookProject(projectId: string, deleteAudioCache = true): Promise<void> {
    return await invoke<void>('delete_audiobook_project', { projectId, deleteAudioCache });
  },

  async importAudiobookSource(
    path: string,
    options?: AudiobookImportOptions
  ): Promise<AudiobookProject> {
    return await invoke<AudiobookProject>('import_audiobook_source', {
      path,
      options: options ?? null,
    });
  },

  async parseAudiobookText(
    text: string,
    options?: AudiobookImportOptions
  ): Promise<AudiobookProject> {
    return await invoke<AudiobookProject>('parse_audiobook_text', {
      text,
      options: options ?? null,
    });
  },

  async saveAudiobookProjectFile(path: string, project: AudiobookProject): Promise<void> {
    return await invoke<void>('save_audiobook_project_file', { path, project });
  },

  async loadAudiobookProjectFile(path: string): Promise<AudiobookProject> {
    return await invoke<AudiobookProject>('load_audiobook_project_file', { path });
  },

  async importAudiobookCover(projectId: string, sourcePath: string): Promise<string> {
    return await invoke<string>('import_audiobook_cover', { projectId, sourcePath });
  },

  async readAudiobookCoverDataUrl(path: string): Promise<string> {
    return await invoke<string>('read_audiobook_cover_data_url', { path });
  },

  async generateAudiobookSegmentAudio(
    request: AudiobookGenerateSegmentRequest
  ): Promise<AudiobookSegment> {
    return await invoke<AudiobookSegment>('generate_audiobook_segment_audio', { request });
  },

  async generateAudiobookAudioAsset(
    request: AudiobookGenerateAssetRequest
  ): Promise<AudiobookGenerateAssetResult> {
    return await invoke<AudiobookGenerateAssetResult>('generate_audiobook_audio_asset', { request });
  },

  async reanalyzeAudiobookSegmentAudio(segment: AudiobookSegment): Promise<AudiobookSegment> {
    return await invoke<AudiobookSegment>('reanalyze_audiobook_segment_audio', { segment });
  },

  async exportAudiobook(request: AudiobookExportRequest): Promise<AudiobookExportResult> {
    return await invoke<AudiobookExportResult>('export_audiobook', { request });
  },

  async cancelAudiobookExport(): Promise<void> {
    return await invoke<void>('cancel_audiobook_export');
  },

  async cleanupAudiobookCache(project: AudiobookProject): Promise<AudiobookCacheCleanupResult> {
    return await invoke<AudiobookCacheCleanupResult>('cleanup_audiobook_cache', { project });
  },

  async previewAudiobookSpeechText(params: {
    text: string;
    cleanTextForSpeech: boolean;
    normalizePolishText: boolean;
    language?: string | null;
  }): Promise<string> {
    return await invoke<string>('preview_audiobook_speech_text', {
      text: params.text,
      cleanTextForSpeech: params.cleanTextForSpeech,
      normalizePolishText: params.normalizePolishText,
      language: params.language ?? null,
    });
  },

  async onAudiobookGenerationPhase(
    callback: (event: AudiobookGenerationPhaseEvent) => void
  ): Promise<UnlistenFn> {
    return await listen<AudiobookGenerationPhaseEvent>('audiobook-generation-phase', (event) => {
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

  // Grok Web (CDP Browser Automation)
  async launchGrokWeb(): Promise<GrokWebStatus> {
    return await invoke<GrokWebStatus>('launch_grok_web');
  },

  async getGrokWebStatus(): Promise<GrokWebStatus> {
    return await invoke<GrokWebStatus>('get_grok_web_status');
  },

  async testGrokWebTranslation(text: string, toLang: string): Promise<string> {
    return await invoke<string>('test_grok_web_translation', { text, toLang });
  },

  async autoDetectGrokProfile(): Promise<string | null> {
    return await invoke<string | null>('auto_detect_grok_profile');
  },

  async copyGrokProfileFromSource(sourcePath?: string): Promise<string> {
    return await invoke<string>('copy_grok_profile_from_source', { sourcePath });
  },

  // LLM Commands
  async testLlmConnection(
    apiUrl: string,
    apiKey: string,
    model: string
  ): Promise<LlmTestResult> {
    return await invoke<LlmTestResult>('test_llm_connection', {
      apiUrl,
      apiKey,
      model,
    });
  },

  async fetchLlmModels(
    apiUrl: string,
    apiKey: string
  ): Promise<ModelListResult> {
    return await invoke<ModelListResult>('fetch_llm_models', {
      apiUrl,
      apiKey,
    });
  },

  async cleanText(text: string, settings?: TextCleanSettings): Promise<string> {
    return await invoke<string>('clean_text', { text, settings: settings || null });
  },

  async evaluateLlmJudge(
    prompt: string,
    llm: LlmSettings
  ): Promise<{ content: string; model: string; durationMs: number }> {
    return await invoke<{ content: string; model: string; durationMs: number }>(
      'evaluate_llm_judge',
      {
        prompt,
        apiUrl: llm?.api_url || '',
        apiKey: llm?.api_key || '',
        model: (llm?.chat_model || llm?.model || '').trim(),
      }
    );
  },

  // Game Text Hooker
  async getHookableProcesses(): Promise<HookProcessInfo[]> {
    return await invoke<HookProcessInfo[]>('get_hookable_processes');
  },

  async attachTextHook(pid: number, processName: string, pluginId?: string): Promise<void> {
    return await invoke<void>('attach_text_hook', {
      pid,
      processName,
      pluginId: pluginId || null,
    });
  },

  async detachTextHook(): Promise<void> {
    return await invoke<void>('detach_text_hook');
  },

  async getTextHookStatus(): Promise<HookStatus> {
    return await invoke<HookStatus>('get_text_hook_status');
  },

  // Settings Commands
  async getSettings(): Promise<AppSettings> {
    return await invoke<AppSettings>('get_settings');
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    return await invoke<void>('save_settings', { settings });
  },

  async importSettingFile(
    sourcePath: string,
    category: 'voices' | 'sounds' | 'model',
    options?: { engineId?: string; allowedExtensions?: string[] }
  ): Promise<string> {
    return await invoke<string>('import_setting_file', {
      sourcePath,
      category,
      engineId: options?.engineId ?? null,
      allowedExtensions: options?.allowedExtensions ?? null,
    });
  },

  async getSystemFontFamilies(): Promise<SystemFontFamily[]> {
    try {
      return await invoke<SystemFontFamily[]>('get_system_font_families');
    } catch {
      return [];
    }
  },

  async setWindowTitle(title: string): Promise<void> {
    try {
      await invoke('set_window_title', { title });
    } catch {
      if (typeof document !== 'undefined') {
        document.title = title;
      }
    }
  },

  async setWindowThemeColor(params: {
    bgColor: string;
    textColor?: string;
    isDark?: boolean;
  }): Promise<void> {
    try {
      await invoke('set_window_theme_color', {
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
    return await invoke<void>('log_client_message', { level, source, message });
  },

  async openLogsFolder(): Promise<string> {
    return await invoke<string>('open_logs_folder');
  },

  async getRecentBackendLogs(lines?: number): Promise<string[]> {
    return await invoke<string[]>('get_recent_backend_logs', { lines: lines || null });
  },

  async getSystemDiagnostics(): Promise<SystemDiagnostics> {
    return await invoke<SystemDiagnostics>('get_system_diagnostics');
  },

  async getProcessResourceMetrics(): Promise<ProcessResourceMetrics> {
    return await invoke<ProcessResourceMetrics>('get_process_resource_metrics');
  },

  // Speech Recordings History, Repaste & Audio Cue Helpers
  async listSpeechRecordings(): Promise<SpeechRecordingEntry[]> {
    return await invoke<SpeechRecordingEntry[]>('list_speech_recordings');
  },

  async getSpeechRecordingAudio(id: string): Promise<string> {
    return await invoke<string>('get_speech_recording_audio', { id });
  },

  async retranscribeSpeechRecording(
    id: string,
    options?: { providerOverride?: string; modelOverride?: string; langOverride?: string }
  ): Promise<SpeechRecordingEntry> {
    return await invoke<SpeechRecordingEntry>('retranscribe_speech_recording', {
      id,
      providerOverride: options?.providerOverride ?? null,
      modelOverride: options?.modelOverride ?? null,
      langOverride: options?.langOverride ?? null,
    });
  },

  async deleteSpeechRecording(id: string): Promise<void> {
    return await invoke<void>('delete_speech_recording', { id });
  },

  async clearSpeechRecordings(): Promise<void> {
    return await invoke<void>('clear_speech_recordings');
  },

  async searchSpeechRecordings(query: string): Promise<SpeechRecordingEntry[]> {
    return await invoke<SpeechRecordingEntry[]>('search_speech_recordings', { query });
  },

  async exportSpeechRecordings(format: 'txt' | 'srt'): Promise<string> {
    return await invoke<string>('export_speech_recordings', { format });
  },

  async enqueueSpeechFileJob(
    filePath: string,
    lang: string,
    provider?: string,
    modelOverride?: string
  ): Promise<SpeechTranscriptionJob> {
    return await invoke<SpeechTranscriptionJob>('enqueue_speech_file_job', {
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
    return await invoke<SpeechTranscriptionJob>('enqueue_speech_retranscribe_job', {
      recordingId,
      lang: lang || null,
      provider: provider || null,
      modelOverride: modelOverride || null,
    });
  },

  async cancelSpeechJob(jobId: string): Promise<boolean> {
    return await invoke<boolean>('cancel_speech_job', { jobId });
  },

  async listSpeechJobs(): Promise<SpeechTranscriptionJob[]> {
    return await invoke<SpeechTranscriptionJob[]>('list_speech_jobs');
  },

  async onSpeechTranscriptionJob(
    cb: (job: SpeechTranscriptionJob) => void
  ): Promise<UnlistenFn> {
    return await listen<SpeechTranscriptionJob>('speech-transcription-job', (event) => {
      cb(event.payload);
    });
  },

  async captureHotkeyWithHandyKeys(timeoutMs = 5000): Promise<string | null> {
    return await invoke<string | null>('capture_hotkey_with_handy_keys', { timeoutMs });
  },

  async onSettingsUpdatedFromBackend(cb: (settings: AppSettings) => void): Promise<UnlistenFn> {
    return await listen<AppSettings>('settings-updated-from-backend', (event) => {
      cb(event.payload);
    });
  },

  async readAudioCueDataUrl(filePath: string): Promise<string> {
    return await invoke<string>('read_audio_cue_data_url', { filePath });
  },
};
