import { AlignLeft, AudioLines, Cpu, Layers, Mic, Music, Sparkles, Volume2 } from 'lucide-react';
import { downloadTextFile } from '../../../../shared-ui';
import type { ModelRuntimeRequirement } from '../../../../utils/modelCenter';
import type {
  AudioCppStatusResponse,
  CudaGpuInfo,
  PythonBackendRuntimeStatus,
  RuntimeBackendJobStatus,
  RuntimeModelCacheSummary,
  RuntimeModelInventoryItem,
} from '../../../../types';

export interface ActiveDownloadState {
  jobId: string;
  backend: string;
  modelPath: string;
  displayName: string;
  format?: 'gguf' | 'hf';
  job: RuntimeBackendJobStatus | null;
}

export function renderGroupIcon(capabilities: string[]) {
  if (capabilities.includes('synthesize') && capabilities.includes('transcribe')) {
    return <Cpu size={15} className="text-[var(--accent)] shrink-0" />;
  }
  if (capabilities.includes('synthesize')) {
    return <Volume2 size={15} className="text-[var(--accent)] shrink-0" />;
  }
  if (capabilities.includes('transcribe')) {
    return <Mic size={15} className="text-[var(--accent)] shrink-0" />;
  }
  if (capabilities.includes('audio_gen')) {
    return <Music size={15} className="text-[var(--accent)] shrink-0" />;
  }
  if (capabilities.includes('enhance')) {
    return <Sparkles size={15} className="text-[var(--accent)] shrink-0" />;
  }
  if (capabilities.includes('separate')) {
    return <Layers size={15} className="text-[var(--accent)] shrink-0" />;
  }
  if (capabilities.includes('analyze')) {
    return <AudioLines size={15} className="text-[var(--accent)] shrink-0" />;
  }
  if (capabilities.includes('align')) {
    return <AlignLeft size={15} className="text-[var(--accent)] shrink-0" />;
  }
  return <Cpu size={15} className="text-[var(--accent)] shrink-0" />;
}

export function getRequiredRuntimeShortName(kind: ModelRuntimeRequirement): string {
  if (kind === 'audiocpp') return 'audio.cpp (GGUF)';
  return 'transcribe.cpp (GGUF)';
}

export interface RedactedDiagnosticsParams {
  ffmpegOk: boolean | null;
  cudaGpus: CudaGpuInfo[];
  runtimeStatus: PythonBackendRuntimeStatus | null;
  audiocppStatus: AudioCppStatusResponse | null;
  cacheSummary: RuntimeModelCacheSummary | null;
  inventory: RuntimeModelInventoryItem[];
}

export function buildRedactedRuntimeDiagnosticsReport({
  ffmpegOk,
  cudaGpus,
  runtimeStatus,
  audiocppStatus,
  cacheSummary,
  inventory,
}: RedactedDiagnosticsParams) {
  return {
    schemaVersion: 1,
    app: 'Visiglot',
    generatedAt: new Date().toISOString(),
    privacy: {
      includesApiKey: false,
      includesSubtitleText: false,
    },
    runtime: {
      ffmpegAvailable: ffmpegOk,
      cudaGpus: cudaGpus.map((g) => ({
        cudaIndex: g.cudaIndex ?? null,
        name: g.name,
        selectable: g.selectable,
      })),
      nativeRuntime: runtimeStatus
        ? {
            running: runtimeStatus.running,
            pid: runtimeStatus.pid,
            loadedModels: runtimeStatus.loadedModels,
            protocolVersion: runtimeStatus.protocolVersion,
            cudaMemory: runtimeStatus.cudaMemory ?? null,
            adapters: runtimeStatus.adapters.map((a) => ({
              backend: a.backend,
              package: a.package,
              capabilities: a.capabilities,
              available: a.available,
              cuda: a.cuda,
            })),
          }
        : null,
      audiocppStatus: audiocppStatus
        ? {
            installed: audiocppStatus.installed,
            running: audiocppStatus.running,
            drama3ModelsCount: audiocppStatus.drama3Models.length,
            asrReadyCount: audiocppStatus.asrModels.filter((m) => m.localReady).length,
          }
        : null,
      modelCache: cacheSummary ?? null,
      modelInventory: inventory.map((item) => ({
        backend: item.backend,
        displayName: item.displayName,
        configuredReference: item.configuredReference,
        status: item.status,
        downloaded: item.downloaded,
        loaded: item.loaded,
        sizeBytes: item.sizeBytes,
        runtimeAvailable: item.runtimeAvailable,
      })),
    },
  };
}

export function exportRedactedRuntimeDiagnostics(params: RedactedDiagnosticsParams): void {
  const report = buildRedactedRuntimeDiagnosticsReport(params);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  downloadTextFile(
    JSON.stringify(report, null, 2),
    `visiglot-runtime-diagnostics-${stamp}.json`,
    'application/json'
  );
}
