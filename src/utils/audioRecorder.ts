/**
 * Audio Recorder Utility for Speech-to-Text
 * Captures microphone input, computes volume levels, and exports 16kHz 16-bit mono WAV.
 */

export function writeString(view: DataView, offset: number, string: string): void {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

export function pcmToWav(samples: Float32Array, sampleRate: number = 16000): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  // RIFF identifier
  writeString(view, 0, 'RIFF');
  // RIFF chunk length
  view.setUint32(4, 36 + samples.length * 2, true);
  // RIFF type
  writeString(view, 8, 'WAVE');

  // format chunk identifier
  writeString(view, 12, 'fmt ');
  // format chunk length
  view.setUint32(16, 16, true);
  // sample format (1 = raw PCM)
  view.setUint16(20, 1, true);
  // channel count (1 = mono)
  view.setUint16(22, 1, true);
  // sample rate
  view.setUint32(24, sampleRate, true);
  // byte rate (sample rate * block align)
  view.setUint32(28, sampleRate * 2, true);
  // block align (channel count * bytes per sample)
  view.setUint16(32, 2, true);
  // bits per sample
  view.setUint16(34, 16, true);

  // data chunk identifier
  writeString(view, 36, 'data');
  // data chunk length
  view.setUint32(40, samples.length * 2, true);

  // write 16-bit PCM samples
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export function downsampleBuffer(
  buffer: Float32Array,
  inputRate: number,
  outputRate: number = 16000
): Float32Array {
  if (inputRate === outputRate) {
    return buffer;
  }
  const ratio = inputRate / outputRate;
  const newLength = Math.round(buffer.length / ratio);
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < buffer.length; i++) {
      accum += buffer[i];
      count++;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }

  return result;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = reader.result as string;
      // Strip data:audio/wav;base64, prefix
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.substring(commaIdx + 1) : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export interface AudioInputDevice {
  deviceId: string;
  label: string;
  groupId: string;
}

export async function getAudioInputDevices(): Promise<AudioInputDevice[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }

  try {
    let devices = await navigator.mediaDevices.enumerateDevices();
    const hasLabels = devices.some((d) => d.kind === 'audioinput' && d.label);

    // If permission hasn't been granted yet, device labels might be empty strings
    if (!hasLabels && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
        devices = await navigator.mediaDevices.enumerateDevices();
      } catch {
        // Fall back to devices without labels if user denies prompt
      }
    }

    return devices
      .filter((d) => d.kind === 'audioinput')
      .map((d, index) => ({
        deviceId: d.deviceId,
        label: d.label || `Mikrofon ${index + 1}`,
        groupId: d.groupId,
      }));
  } catch (err) {
    console.error('Błąd podczas pobierania urządzeń audio:', err);
    return [];
  }
}

export interface VadResult {
  trimmedSamples: Float32Array;
  hasSpeech: boolean;
  rawDurationSec: number;
  trimmedDurationSec: number;
}

/**
 * Intelligent Voice Activity Detection (VAD) & Silence Trimmer.
 * Analyzes audio energy in 20ms frames, detects speech onset and offset,
 * trims dead air while preserving a 200ms padding margin for natural phoneme decay.
 * If entire buffer is silence/background noise below threshold, returns hasSpeech = false.
 */
export function trimSilence(
  samples: Float32Array,
  sampleRate: number = 16000,
  threshold: number = 0.015,
  marginMs: number = 200
): VadResult {
  const rawDurationSec = samples.length / sampleRate;
  if (samples.length === 0) {
    return {
      trimmedSamples: samples,
      hasSpeech: false,
      rawDurationSec: 0,
      trimmedDurationSec: 0,
    };
  }

  const frameSize = Math.floor((sampleRate * 20) / 1000); // 20ms frame = 320 samples at 16kHz
  const numFrames = Math.floor(samples.length / frameSize);
  const marginFrames = Math.ceil((sampleRate * (marginMs / 1000)) / frameSize);

  let firstActiveFrame = -1;
  let lastActiveFrame = -1;

  for (let f = 0; f < numFrames; f++) {
    const startIdx = f * frameSize;
    let sumSq = 0;
    for (let i = 0; i < frameSize; i++) {
      const val = samples[startIdx + i];
      sumSq += val * val;
    }
    const rms = Math.sqrt(sumSq / frameSize);

    if (rms >= threshold) {
      if (firstActiveFrame === -1) {
        firstActiveFrame = f;
      }
      lastActiveFrame = f;
    }
  }

  // If no speech detected above threshold
  if (firstActiveFrame === -1 || lastActiveFrame === -1) {
    return {
      trimmedSamples: samples,
      hasSpeech: false,
      rawDurationSec,
      trimmedDurationSec: rawDurationSec,
    };
  }

  // Apply padding margins
  const paddedStartFrame = Math.max(0, firstActiveFrame - marginFrames);
  const paddedEndFrame = Math.min(numFrames - 1, lastActiveFrame + marginFrames);

  const startSample = paddedStartFrame * frameSize;
  const endSample = Math.min(samples.length, (paddedEndFrame + 1) * frameSize);

  const trimmed = samples.slice(startSample, endSample);
  const trimmedDurationSec = trimmed.length / sampleRate;

  return {
    trimmedSamples: trimmed,
    hasSpeech: true,
    rawDurationSec,
    trimmedDurationSec,
  };
}

export class AudioRecorder {
  private mediaStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private scriptProcessor: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private recordedChunks: Float32Array[] = [];
  private recording = false;
  private startTime = 0;

  public isRecording(): boolean {
    return this.recording;
  }

  public async start(onVolume?: (volume: number) => void, deviceId?: string): Promise<void> {
    if (this.recording) {
      return;
    }

    const audioConstraints: MediaTrackConstraints = {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    };

    if (deviceId && deviceId !== 'default') {
      audioConstraints.deviceId = { ideal: deviceId };
    }

    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
      });
    } catch (err) {
      if (deviceId && deviceId !== 'default') {
        console.warn(`Nie można otworzyć mikrofonu ${deviceId}, próba domyślnego...`, err);
        this.mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } else {
        throw err;
      }
    }

    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.audioContext = new AudioContextClass();

    if (this.audioContext.state === 'suspended') {
      await this.audioContext.resume();
    }

    this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);
    // Buffer size 4096 gives ~85ms latency per frame
    this.scriptProcessor = this.audioContext.createScriptProcessor(4096, 1, 1);

    this.recordedChunks = [];
    this.recording = true;
    this.startTime = Date.now();

    this.scriptProcessor.onaudioprocess = (event) => {
      if (!this.recording) return;

      const input = event.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.recordedChunks.push(copy);

      if (onVolume) {
        let sum = 0;
        for (let i = 0; i < input.length; i++) {
          sum += input[i] * input[i];
        }
        const rms = Math.sqrt(sum / input.length);
        // Normalize 0 - 100 with sensitivity scaling
        const level = Math.min(100, Math.round(rms * 400));
        onVolume(level);
      }
    };

    this.sourceNode.connect(this.scriptProcessor);
    this.scriptProcessor.connect(this.audioContext.destination);
  }

  public async stop(vadOptions?: {
    enabled?: boolean;
    threshold?: number;
  }): Promise<{
    base64: string;
    blob: Blob;
    durationSec: number;
    hasSpeech: boolean;
    rawDurationSec: number;
  }> {
    if (!this.recording) {
      throw new Error('Nagrywanie nie jest aktywne');
    }

    this.recording = false;
    const durationSec = (Date.now() - this.startTime) / 1000;

    // Disconnect and release audio stream
    if (this.scriptProcessor && this.sourceNode) {
      this.sourceNode.disconnect();
      this.scriptProcessor.disconnect();
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }

    const inputRate = this.audioContext ? this.audioContext.sampleRate : 44100;
    if (this.audioContext && this.audioContext.state !== 'closed') {
      await this.audioContext.close();
      this.audioContext = null;
    }

    // Merge recorded PCM chunks
    let totalLength = 0;
    for (const chunk of this.recordedChunks) {
      totalLength += chunk.length;
    }

    const fullBuffer = new Float32Array(totalLength);
    let offset = 0;
    for (const chunk of this.recordedChunks) {
      fullBuffer.set(chunk, offset);
      offset += chunk.length;
    }

    // Downsample to 16kHz
    const downsampled = downsampleBuffer(fullBuffer, inputRate, 16000);

    const isVadEnabled = vadOptions?.enabled ?? true;
    const vadThreshold = vadOptions?.threshold ?? 0.015;

    let finalSamples = downsampled;
    let hasSpeech = true;
    let finalDuration = durationSec;

    if (isVadEnabled && downsampled.length > 0) {
      const vadResult = trimSilence(downsampled, 16000, vadThreshold);
      finalSamples = vadResult.trimmedSamples;
      hasSpeech = vadResult.hasSpeech;
      finalDuration = vadResult.trimmedDurationSec;
    }

    const wavBlob = pcmToWav(finalSamples, 16000);
    const base64 = await blobToBase64(wavBlob);

    this.recordedChunks = [];
    return {
      base64,
      blob: wavBlob,
      durationSec: finalDuration,
      hasSpeech,
      rawDurationSec: durationSec,
    };
  }

  public cancel(): void {
    this.recording = false;
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => track.stop());
      this.mediaStream = null;
    }
    if (this.audioContext && this.audioContext.state !== 'closed') {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }
    this.recordedChunks = [];
  }
}

// Web Speech API & Microsoft Edge On-Device Speech Recognition interface
export interface SpeechRecognitionEventLike extends Event {
  results: {
    length: number;
    [index: number]: {
      [index: number]: {
        transcript: string;
      };
      isFinal: boolean;
    };
  };
}

export interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

export interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  processLocally?: boolean;
  quality?: 'dictation' | 'command';
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

export interface SpeechRecognitionAvailabilityOptions {
  langs?: string[];
  quality?: 'dictation' | 'command';
  processLocally?: boolean;
}

export interface SpeechRecognitionInstallOptions {
  langs?: string[];
  quality?: 'dictation' | 'command';
  processLocally?: boolean;
}

export interface SpeechRecognitionConstructorLike {
  new (): SpeechRecognitionLike;
  available?: (
    options?: SpeechRecognitionAvailabilityOptions | string
  ) => Promise<'available' | 'downloadable' | 'unavailable' | boolean>;
  install?: (
    options?: SpeechRecognitionInstallOptions | string
  ) => Promise<boolean | string | void>;
  prototype: SpeechRecognitionLike;
}

export function isWebSpeechSupported(): boolean {
  return typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
}

export interface EdgeSpeechCapabilities {
  supported: boolean;
  hasOnDeviceSupport: boolean;
  hasInstallMethod: boolean;
  hasAvailableMethod: boolean;
  supportsProcessLocally: boolean;
}

export function getEdgeSpeechCapabilities(): EdgeSpeechCapabilities {
  if (typeof window === 'undefined') {
    return {
      supported: false,
      hasOnDeviceSupport: false,
      hasInstallMethod: false,
      hasAvailableMethod: false,
      supportsProcessLocally: false,
    };
  }

  const SpeechRec = (
    (window as unknown as { SpeechRecognition?: SpeechRecognitionConstructorLike; webkitSpeechRecognition?: SpeechRecognitionConstructorLike }).SpeechRecognition ||
    (window as unknown as { SpeechRecognition?: SpeechRecognitionConstructorLike; webkitSpeechRecognition?: SpeechRecognitionConstructorLike }).webkitSpeechRecognition
  );

  if (!SpeechRec) {
    return {
      supported: false,
      hasOnDeviceSupport: false,
      hasInstallMethod: false,
      hasAvailableMethod: false,
      supportsProcessLocally: false,
    };
  }

  const hasInstallMethod = typeof SpeechRec.install === 'function';
  const hasAvailableMethod = typeof SpeechRec.available === 'function';
  const supportsProcessLocally = 'processLocally' in SpeechRec.prototype;

  return {
    supported: true,
    hasOnDeviceSupport: hasInstallMethod || hasAvailableMethod || supportsProcessLocally,
    hasInstallMethod,
    hasAvailableMethod,
    supportsProcessLocally,
  };
}

export const EDGE_SUPPORTED_LANGUAGES = [
  { code: 'en-US', name: 'Angielski (English - US)' },
  { code: 'de-DE', name: 'Niemiecki (Deutsch)' },
  { code: 'es-ES', name: 'Hiszpański (Español)' },
  { code: 'it-IT', name: 'Włoski (Italiano)' },
  { code: 'pt-PT', name: 'Portugalski (Português)' },
  { code: 'ko-KR', name: 'Koreański (한국어)' },
] as const;

export function normalizeEdgeLanguage(lang: string): string {
  if (!lang) return 'en-US';
  const clean = lang.trim();
  const lower = clean.toLowerCase();
  if (lower === 'auto') return 'auto';
  if (lower === 'en' || lower === 'en-us') return 'en-US';
  if (lower === 'de' || lower === 'de-de') return 'de-DE';
  if (lower === 'es' || lower === 'es-es') return 'es-ES';
  if (lower === 'it' || lower === 'it-it') return 'it-IT';
  if (lower === 'pt' || lower === 'pt-pt') return 'pt-PT';
  if (lower === 'ko' || lower === 'ko-kr') return 'ko-KR';
  return clean;
}

export function isEdgeLanguageSupported(lang: string): boolean {
  if (!lang || lang === 'auto') return false;
  const target = normalizeEdgeLanguage(lang).toLowerCase();
  return EDGE_SUPPORTED_LANGUAGES.some((item) => item.code.toLowerCase() === target);
}

export type EdgeModelStatus = 'available' | 'downloadable' | 'unavailable' | 'unsupported';

export async function checkEdgeModelStatus(
  lang: string,
  quality: 'dictation' | 'command' = 'dictation'
): Promise<EdgeModelStatus> {
  const caps = getEdgeSpeechCapabilities();
  if (!caps.supported) return 'unsupported';

  const targetLang = normalizeEdgeLanguage(lang);
  if (!isEdgeLanguageSupported(targetLang)) {
    return 'unavailable';
  }

  const SpeechRec = (
    (window as unknown as { SpeechRecognition?: SpeechRecognitionConstructorLike; webkitSpeechRecognition?: SpeechRecognitionConstructorLike }).SpeechRecognition ||
    (window as unknown as { SpeechRecognition?: SpeechRecognitionConstructorLike; webkitSpeechRecognition?: SpeechRecognitionConstructorLike }).webkitSpeechRecognition
  );
  if (!SpeechRec) return 'unsupported';

  if (typeof SpeechRec.available === 'function') {
    try {
      const res = await SpeechRec.available({
        langs: [targetLang],
        quality,
        processLocally: true,
      }).catch(async () => {
        return await (SpeechRec.available as (l: string) => Promise<'available' | 'downloadable' | 'unavailable' | boolean>)(targetLang);
      });

      if (res === 'available' || res === true) return 'available';
      if (res === 'downloadable') return 'downloadable';
      if (res === 'unavailable' || res === false) return 'unavailable';
      return String(res) as EdgeModelStatus;
    } catch (err) {
      console.warn('[Edge Speech] checkEdgeModelStatus error:', err);
    }
  }

  if (caps.supportsProcessLocally) {
    return 'available';
  }

  return 'unsupported';
}

export async function installEdgeSpeechModel(
  lang: string,
  quality: 'dictation' | 'command' = 'dictation'
): Promise<{ success: boolean; message: string }> {
  const caps = getEdgeSpeechCapabilities();
  if (!caps.supported) {
    return { success: false, message: 'Web Speech API nie jest dostępne w tym oknie aplikacji.' };
  }

  const SpeechRec = (
    (window as unknown as { SpeechRecognition?: SpeechRecognitionConstructorLike; webkitSpeechRecognition?: SpeechRecognitionConstructorLike }).SpeechRecognition ||
    (window as unknown as { SpeechRecognition?: SpeechRecognitionConstructorLike; webkitSpeechRecognition?: SpeechRecognitionConstructorLike }).webkitSpeechRecognition
  );
  if (!SpeechRec) {
    return { success: false, message: 'Brak klasy SpeechRecognition w środowisku.' };
  }

  if (typeof SpeechRec.install !== 'function') {
    return {
      success: false,
      message: 'Silnik WebView2 nie udostępnia metody SpeechRecognition.install(). Wymagany jest Microsoft Edge z flagą On-Device.',
    };
  }

  const targetLang = normalizeEdgeLanguage(lang);
  if (!isEdgeLanguageSupported(targetLang)) {
    return {
      success: false,
      message: `Język '${lang}' nie jest wspierany przez silnik Microsoft Edge On-Device. Obsługiwane języki lokalne: en-US, de-DE, es-ES, it-IT, pt-PT, ko-KR. Dla języka polskiego lub trybu auto skorzystaj z dostawcy Groq Whisper (darmowy).`,
    };
  }

  try {
    const res = await SpeechRec.install({
      langs: [targetLang],
      quality,
      processLocally: true,
    }).catch(async () => {
      return await (SpeechRec.install as (l: string) => Promise<boolean | void>)(targetLang);
    });

    const ok = res === true || res === undefined || (res as unknown) === 'available';
    return {
      success: ok,
      message: ok
        ? `Model Microsoft Edge dla języka ${targetLang} (${quality}) został pomyślnie zainstalowany i jest gotowy do pracy offline!`
        : `Instalacja dla ${targetLang} zakończona statusem: ${JSON.stringify(res)}`,
    };
  } catch (err: unknown) {
    return {
      success: false,
      message: `Błąd instalacji modelu mowy: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export interface WebSpeechStartOptions {
  processLocally?: boolean;
  quality?: 'dictation' | 'command';
}

export function startWebSpeechRecognition(
  lang: string,
  onInterim: (text: string) => void,
  onFinal: (text: string) => void,
  onError: (err: string) => void,
  options?: WebSpeechStartOptions
): () => void {
  const SpeechRec = (
    (window as unknown as { SpeechRecognition?: SpeechRecognitionConstructorLike; webkitSpeechRecognition?: SpeechRecognitionConstructorLike }).SpeechRecognition ||
    (window as unknown as { SpeechRecognition?: SpeechRecognitionConstructorLike; webkitSpeechRecognition?: SpeechRecognitionConstructorLike }).webkitSpeechRecognition
  );

  if (!SpeechRec) {
    onError('Web Speech API nie jest obsługiwane w tym środowisku.');
    return () => {};
  }

  const recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;

  let cleanLang = lang;
  if (options?.processLocally) {
    cleanLang = normalizeEdgeLanguage(lang);
    if (!isEdgeLanguageSupported(cleanLang)) {
      onError(`Język '${lang}' nie jest obsługiwany przez model lokalny Microsoft Edge. Obsługiwane języki on-device: en-US, de-DE, es-ES, it-IT, pt-PT, ko-KR. Dla języka polskiego zalecamy dostawcę Groq Whisper.`);
      return () => {};
    }
  } else {
    const raw = lang === 'auto' || !lang ? 'pl-PL' : lang;
    cleanLang = raw === 'pl' ? 'pl-PL'
      : raw === 'en' ? 'en-US'
      : raw === 'de' ? 'de-DE'
      : raw === 'zh' ? 'zh-CN'
      : raw === 'ja' ? 'ja-JP'
      : raw === 'ko' ? 'ko-KR'
      : raw === 'fr' ? 'fr-FR'
      : raw === 'es' ? 'es-ES'
      : raw;
  }

  recognition.lang = cleanLang;

  if (options?.processLocally !== undefined) {
    try {
      recognition.processLocally = options.processLocally;
    } catch (err) {
      console.warn('[Edge Speech] Nie udało się ustawić processLocally:', err);
    }
  }

  if (options?.quality) {
    try {
      recognition.quality = options.quality;
    } catch (err) {
      console.warn('[Edge Speech] Nie udało się ustawić quality:', err);
    }
  }

  recognition.onresult = (event: SpeechRecognitionEventLike) => {
    let interim = '';
    let final = '';

    for (let i = 0; i < event.results.length; i++) {
      const res = event.results[i];
      if (res.isFinal) {
        final += res[0].transcript + ' ';
      } else {
        interim += res[0].transcript;
      }
    }

    if (final.trim()) {
      onFinal(final.trim());
    }
    if (interim) {
      onInterim(interim);
    }
  };

  recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
    onError(event.error || event.message || 'unknown');
  };

  try {
    recognition.start();
  } catch (err) {
    onError(String(err));
  }

  return () => {
    try {
      recognition.stop();
    } catch {
      // Ignored
    }
  };
}
