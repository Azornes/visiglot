import { useCallback, useEffect, useRef, useState } from 'react';
import type { EdgeModelStatus } from '../utils/audioRecorder.ts';

export interface EdgeSpeechPackDeps {
  checkStatus: (lang: string, quality: 'dictation' | 'command') => Promise<EdgeModelStatus>;
  installModel: (
    lang: string,
    quality: 'dictation' | 'command'
  ) => Promise<{ success: boolean; message: string }>;
  isLanguageSupported?: (lang: string) => boolean;
}

export interface CheckEdgePackResult {
  status: EdgeModelStatus | null;
  feedback: string;
}

export interface InstallEdgePackResult {
  success: boolean;
  status?: EdgeModelStatus;
  message: string;
}

/**
 * Pure check helper for Edge Speech language pack availability and localized feedback.
 */
export async function checkEdgePackWithFeedback(params: {
  lang: string;
  quality: 'dictation' | 'command';
  deps: EdgeSpeechPackDeps;
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string };
}): Promise<CheckEdgePackResult> {
  const { lang, quality, deps, t } = params;
  try {
    if (deps.isLanguageSupported && !deps.isLanguageSupported(lang)) {
      return {
        status: 'unavailable',
        feedback: t('settings.edgeLangUnsupported', { lang }),
      };
    }
    const status = await deps.checkStatus(lang, quality);
    if (status === 'available') {
      return { status, feedback: t('settings.edgeModelAvailable', { lang }) };
    }
    if (status === 'downloadable') {
      return { status, feedback: t('settings.edgeModelDownloadable', { lang }) };
    }
    return { status, feedback: t('settings.edgeModelUnavailable', { lang }) };
  } catch (e) {
    return {
      status: null,
      feedback: t('settings.edgeStatusCheckError', { error: String(e) }),
    };
  }
}

/**
 * Pure install helper for Edge Speech language packs.
 */
export async function installEdgePackWithFeedback(params: {
  lang: string;
  quality: 'dictation' | 'command';
  deps: EdgeSpeechPackDeps;
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string };
  errorKey?: string;
}): Promise<InstallEdgePackResult> {
  const { lang, quality, deps, t, errorKey = 'settings.edgeModelInstallError' } = params;
  try {
    const res = await deps.installModel(lang, quality);
    return {
      success: res.success,
      status: res.success ? 'available' : undefined,
      message: res.message,
    };
  } catch (e) {
    return {
      success: false,
      message: t(errorKey, { error: String(e) }),
    };
  }
}

export interface UseEdgeSpeechPackOptions {
  language: string;
  quality: 'dictation' | 'command';
  autoCheck?: boolean;
  deps: EdgeSpeechPackDeps;
  t: { (key: string): string; (key: string, opts: Record<string, unknown>): string };
}

/**
 * Shared React hook for checking and installing Microsoft Edge On-Device Speech packs.
 */
export function useEdgeSpeechPack({
  language,
  quality,
  autoCheck = false,
  deps,
  t,
}: UseEdgeSpeechPackOptions) {
  const [status, setStatus] = useState<EdgeModelStatus | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const depsRef = useRef(deps);
  const tRef = useRef(t);

  useEffect(() => {
    depsRef.current = deps;
    tRef.current = t;
  }, [deps, t]);

  useEffect(() => {
    if (!autoCheck) return;
    const lifecycle = { active: true };
    depsRef.current
      .checkStatus(language, quality)
      .then((nextStatus) => {
        if (lifecycle.active) setStatus(nextStatus);
      })
      .catch(() => {});
    return () => {
      lifecycle.active = false;
    };
  }, [autoCheck, language, quality]);

  const checkPack = useCallback(
    async (overrideLang?: string) => {
      const targetLang = overrideLang || language;
      setIsChecking(true);
      setFeedback(null);
      try {
        const res = await checkEdgePackWithFeedback({
          lang: targetLang,
          quality,
          deps: depsRef.current,
          t: tRef.current,
        });
        if (res.status !== null) {
          setStatus(res.status);
        }
        setFeedback(res.feedback);
        return res.status;
      } finally {
        setIsChecking(false);
      }
    },
    [language, quality]
  );

  const installPack = useCallback(
    async (options?: { overrideLang?: string; errorKey?: string; setPendingFeedback?: boolean }) => {
      const targetLang = options?.overrideLang || language;
      setIsInstalling(true);
      if (options?.setPendingFeedback) {
        setFeedback(tRef.current('settings.edgeModelInstalling', { lang: targetLang }));
      }
      try {
        const res = await installEdgePackWithFeedback({
          lang: targetLang,
          quality,
          deps: depsRef.current,
          t: tRef.current,
          errorKey: options?.errorKey,
        });
        if (res.status) {
          setStatus(res.status);
        }
        setFeedback(res.message);
        return res;
      } finally {
        setIsInstalling(false);
      }
    },
    [language, quality]
  );

  return {
    status,
    isChecking,
    isInstalling,
    feedback,
    checkPack,
    installPack,
  };
}
