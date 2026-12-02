import { useEffect, useState } from 'react';
import { api } from '../api/tauri';
import type { CudaGpuInfo } from '../types';

/**
 * Loads selectable CUDA GPUs from the backend once on mount.
 */
export function useCudaGpus(): CudaGpuInfo[] {
  const [cudaGpus, setCudaGpus] = useState<CudaGpuInfo[]>([]);

  useEffect(() => {
    const lifecycle = { active: true };
    void api
      .listCudaGpus()
      .then((gpus) => {
        if (lifecycle.active && Array.isArray(gpus)) {
          setCudaGpus(gpus);
        }
      })
      .catch(() => {});
    return () => {
      lifecycle.active = false;
    };
  }, []);

  return cudaGpus;
}
