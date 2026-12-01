import React, { useRef, useLayoutEffect, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Globe,
  Sparkles,
  Lightbulb,
  Key,
  ShieldCheck,
  Check,
  Zap,
  Target,
  Brain,
  Lock,
  Crown,
  BookOpen,
  Search,
  MessageCircle,
  Trees,
  Building2,
  Languages,
  Cloud,
  Users,
  Package,
  Smartphone,
  Gamepad2,
  Compass,
  EyeOff,
  HeartHandshake,
  GraduationCap,
  Cpu,
  BarChart3,
} from 'lucide-react';
import { EngineIcon } from './EngineIcons';
import { LocaleFlagIcon } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import type { TranslatorEngineInfo } from '../../utils/translatorDetails';
import type { TranslatorEngineBenchmarkProfile } from '../../services/benchmarkEngine';

const getSpecializationIcon = (badge: string): React.ReactNode => {
  const b = badge
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0142/g, 'l')
    .replace(/\u0141/g, 'l')
    .toLowerCase();
  if (b.includes('szybki') || b.includes('fast') || b.includes('ultra')) return <Zap size={10} className="shrink-0" />;
  if (b.includes('jakosc') || b.includes('quality') || b.includes('wierne')) return <Target size={10} className="shrink-0" />;
  if (b.includes('llm') || b.includes('adaptacyjny') || b.includes('inteligenc') || b.includes('adaptive')) return <Brain size={10} className="shrink-0" />;
  if (b.includes('offline') || b.includes('lokaln') || b.includes('local')) return <Lock size={10} className="shrink-0" />;
  if (b.includes('krol') || b.includes('crown')) return <Crown size={10} className="shrink-0" />;
  if (b.includes('donghua') || b.includes('google ai')) return <Sparkles size={10} className="shrink-0" />;
  if (b.includes('slownik') || b.includes('dict') || b.includes('novels') || b.includes('manhua') || b.includes('akademick') || b.includes('europejski')) return <BookOpen size={10} className="shrink-0" />;
  if (b.includes('korpusowy') || b.includes('corpus')) return <Search size={10} className="shrink-0" />;
  if (b.includes('dialogi') || b.includes('idiomy') || b.includes('dialogue')) return <MessageCircle size={10} className="shrink-0" />;
  if (b.includes('baltyck') || b.includes('nordyck') || b.includes('baltic') || b.includes('nordic')) return <Trees size={10} className="shrink-0" />;
  if (b.includes('przemysl') || b.includes('tech') || b.includes('gigant') || b.includes('industry')) return <Building2 size={10} className="shrink-0" />;
  if (b.includes('azjatyck') || b.includes('chinsk') || b.includes('asian') || b.includes('chinese')) return <Languages size={10} className="shrink-0" />;
  if (b.includes('wielodomen') || b.includes('chmur') || b.includes('cloud')) return <Cloud size={10} className="shrink-0" />;
  if (b.includes('ludzkie') || b.includes('human')) return <Users size={10} className="shrink-0" />;
  if (b.includes('proxy') || b.includes('fallback') || b.includes('niezawodny') || b.includes('reliable')) return <ShieldCheck size={10} className="shrink-0" />;
  if (b.includes('e-commerce') || b.includes('commerce')) return <Package size={10} className="shrink-0" />;
  if (b.includes('mobile') || b.includes('tiktok') || b.includes('bytedance')) return <Smartphone size={10} className="shrink-0" />;
  if (b.includes('gry') || b.includes('game')) return <Gamepad2 size={10} className="shrink-0" />;
  if (b.includes('cyrylica') || b.includes('wschod') || b.includes('cyrillic')) return <Compass size={10} className="shrink-0" />;
  if (b.includes('prywatny') || b.includes('bez klucza') || b.includes('private') || b.includes('keyless')) return <EyeOff size={10} className="shrink-0" />;
  if (b.includes('wolne') || b.includes('open')) return <HeartHandshake size={10} className="shrink-0" />;
  if (b.includes('par jezykow') || b.includes('language pairs')) return <GraduationCap size={10} className="shrink-0" />;
  if (b.includes('microsoft') || b.includes('neural')) return <Cpu size={10} className="shrink-0" />;
  return <Sparkles size={10} className="shrink-0" />;
};

const cleanBadgeText = (text: string): string => {
  return text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/gu, '').trim();
};

export interface TranslatorInfoCardProps {
  info: TranslatorEngineInfo;
  anchorRect: DOMRect | null;
  menuRect?: DOMRect | null;
  isOpen: boolean;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

export const TranslatorInfoCard: React.FC<TranslatorInfoCardProps> = ({
  info,
  anchorRect,
  menuRect,
  isOpen,
  onMouseEnter,
  onMouseLeave,
}) => {
  const { t } = useTranslation();
  const cardRef = useRef<HTMLDivElement>(null);
  const [benchmark, setBenchmark] = useState<TranslatorEngineBenchmarkProfile | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: 'right' | 'left' | 'bottom' }>({
    top: 0,
    left: 0,
    placement: 'right',
  });

  useLayoutEffect(() => {
    if (!isOpen || !anchorRect) return;

    // Detect browser/WebView2 zoom
    const zoom =
      (typeof document !== 'undefined'
        ? parseFloat(document.documentElement.style.zoom || window.getComputedStyle(document.documentElement).zoom)
        : 1) || 1;

    const cardWidth = 360 * zoom;
    const cardEl = cardRef.current;
    const estimatedHeight = cardEl ? cardEl.offsetHeight * zoom : 320 * zoom;
    const margin = 12 * zoom;

    let placement: 'right' | 'left' | 'bottom' = 'right';
    let targetLeft = 0;
    let targetTop = 0;

    const baseMenu = menuRect || anchorRect;

    // Check if there is enough space on the right of the dropdown menu
    const spaceRight = window.innerWidth - baseMenu.right - margin;
    const spaceLeft = baseMenu.left - margin;

    if (spaceRight >= cardWidth) {
      placement = 'right';
      targetLeft = baseMenu.right + 8 * zoom;
      targetTop = anchorRect.top - 16 * zoom;
    } else if (spaceLeft >= cardWidth) {
      placement = 'left';
      targetLeft = baseMenu.left - cardWidth - 8 * zoom;
      targetTop = anchorRect.top - 16 * zoom;
    } else {
      // Small screen / mobile fallback: place below or above anchor
      placement = 'bottom';
      targetLeft = Math.max(margin, Math.min(anchorRect.left - cardWidth / 2, window.innerWidth - cardWidth - margin));
      targetTop = anchorRect.bottom + 8 * zoom;
    }

    // Clamp vertically within screen
    const minTop = margin;
    const maxTop = window.innerHeight - estimatedHeight - margin;
    targetTop = Math.max(minTop, Math.min(targetTop, Math.max(minTop, maxTop)));

    setCoords({
      top: targetTop / zoom,
      left: targetLeft / zoom,
      placement,
    });
  }, [isOpen, anchorRect, menuRect, benchmark]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void (async () => {
      try {
        const mod = await import('../../services/benchmarkEngine');
        if (!mod.isMeasuredBenchmarkDataLoaded()) {
          await mod.ensureMeasuredBenchmarkDataLoaded();
        }
        if (!cancelled) {
          setBenchmark(mod.getTranslatorBenchmarkById(info.id));
        }
      } catch {
        // Tooltip still displays all static metadata even if benchmark chunk fails to load
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, info.id]);

  if (!isOpen || !anchorRect || typeof document === 'undefined') {
    return null;
  }

  const getBadgeStyle = (type?: TranslatorEngineInfo['badgeType']) => {
    switch (type) {
      case 'dll':
        return 'select-badge-dll';
      case 'free':
        return 'select-badge-free';
      case 'api':
        return 'select-badge-api';
      case 'offline':
        return 'select-badge-offline';
      case 'dynamic':
        return 'select-badge-dynamic';
      default:
        return 'select-badge-default';
    }
  };

  return createPortal(
    <div
      ref={cardRef}
      role="tooltip"
      aria-label={t('translatorInfo.ariaAbout', { name: info.name, defaultValue: `Information about ${info.name}` })}
      data-theme={document.documentElement.getAttribute('data-theme') || undefined}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className="fixed z-[100001] w-[355px] bg-[var(--menu-bg)] border border-[var(--border-strong)] rounded-xl shadow-2xl backdrop-blur-xl p-3.5 flex flex-col gap-2.5 text-[var(--fg)] text-left select-text animate-in fade-in zoom-in-95 duration-150"
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        boxShadow: 'var(--shadow-xl, 0 20px 30px -10px rgba(0, 0, 0, 0.5))',
      }}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5 border-b border-[var(--border)] pb-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 bg-[var(--bg)] border border-[var(--border)] shadow-xs">
            <EngineIcon id={info.id} size={18} />
          </div>
          <div className="flex flex-col min-w-0 flex-1 leading-tight">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-bold text-[13px] text-[var(--fg-heading)] truncate">
                {info.name}
              </span>
            </div>
            <span className="text-[10.5px] text-[var(--fg-dim)] truncate mt-0.5">
              {info.categoryLabel}
            </span>
          </div>
        </div>

        {/* Badges */}
        <div className="flex flex-col items-end gap-1 shrink-0">
          {info.badge && (
            <span
              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border uppercase tracking-wider shrink-0 leading-none ${getBadgeStyle(
                info.badgeType
              )}`}
            >
              {info.badge}
            </span>
          )}
          {info.specializationBadge && (
            <span className="text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30 leading-none inline-flex items-center gap-1">
              {getSpecializationIcon(info.specializationBadge)}
              <span>{cleanBadgeText(info.specializationBadge)}</span>
            </span>
          )}
        </div>
      </div>

      {/* Description */}
      <p className="text-[11px] text-[var(--fg)]/90 leading-relaxed font-normal">
        {info.description}
      </p>

      {/* Benchmark Performance Snapshot */}
      {benchmark && (
        <div className="flex flex-col gap-1.5 bg-[var(--control-bg)]/50 border border-[var(--border)] rounded-lg p-2">
          <div className="flex items-center justify-between text-[10.5px] font-semibold text-[var(--fg-heading)]">
            <span className="flex items-center gap-1.5">
              <BarChart3 size={12} className="text-[var(--accent)]" />
              <span>Benchmark Visiglot</span>
            </span>
            {benchmark.tested ? (
              <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                {t('translatorInfo.measuredScore', {
                  score: benchmark.overallScore,
                  latency: benchmark.avgLatencyMs,
                  defaultValue: `Measured: ${benchmark.overallScore}/100 • ${benchmark.avgLatencyMs} ms`,
                })}
              </span>
            ) : (
              <span className="font-mono font-bold text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30">
                {t('translatorInfo.pendingTest', { defaultValue: 'Pending test' })}
              </span>
            )}
          </div>
          {benchmark.tested ? (
            <div className="grid grid-cols-3 gap-1.5 text-[9.5px]">
              <div className="flex flex-col gap-0.5 bg-[var(--bg)]/70 border border-[var(--border)] rounded px-1.5 py-1">
                <div className="flex justify-between text-[var(--fg-dim)]">
                  <span>{t('translatorInfo.qualityLabel', { defaultValue: 'Quality' })}</span>
                  <span className="font-mono font-bold text-[var(--fg)]">{benchmark.scores.contextualQuality}%</span>
                </div>
                <div className="w-full h-1 rounded-full bg-[var(--border)] overflow-hidden">
                  <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${benchmark.scores.contextualQuality}%` }} />
                </div>
              </div>
              <div className="flex flex-col gap-0.5 bg-[var(--bg)]/70 border border-[var(--border)] rounded px-1.5 py-1">
                <div className="flex justify-between text-[var(--fg-dim)]">
                  <span>{t('translatorInfo.hudFitLabel', { defaultValue: 'HUD Fit' })}</span>
                  <span className="font-mono font-bold text-[var(--fg)]">{benchmark.scores.hudLengthFit}%</span>
                </div>
                <div className="w-full h-1 rounded-full bg-[var(--border)] overflow-hidden">
                  <div className="h-full bg-amber-400 rounded-full" style={{ width: `${benchmark.scores.hudLengthFit}%` }} />
                </div>
              </div>
              <div className="flex flex-col gap-0.5 bg-[var(--bg)]/70 border border-[var(--border)] rounded px-1.5 py-1">
                <div className="flex justify-between text-[var(--fg-dim)]">
                  <span>{t('translatorInfo.tagsLabel', { defaultValue: 'Subs/Tags' })}</span>
                  <span className="font-mono font-bold text-[var(--fg)]">{benchmark.scores.formattingPreservation}%</span>
                </div>
                <div className="w-full h-1 rounded-full bg-[var(--border)] overflow-hidden">
                  <div className="h-full bg-cyan-400 rounded-full" style={{ width: `${benchmark.scores.formattingPreservation}%` }} />
                </div>
              </div>
            </div>
          ) : (
            <p className="text-[10px] text-[var(--fg-dim)] leading-snug">
              {benchmark.pendingReason ||
                t('translatorInfo.pendingDefaultReason', {
                  defaultValue: 'Engine is waiting to be benchmarked on your machine in the Benchmarks tab.',
                })}
            </p>
          )}
        </div>
      )}

      {/* Supported Languages Section */}
      <div className="flex flex-col gap-1.5 bg-[var(--control-bg)]/40 border border-[var(--border)] rounded-lg p-2.5">
        <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[var(--fg-heading)]">
          <span className="flex items-center gap-1.5">
            <Globe size={13} className="text-[var(--accent)]" />
            <span>{t('translatorInfo.supportedLanguages', { defaultValue: 'Supported languages' })}</span>
          </span>
          <div className="flex items-center gap-1">
            <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[var(--accent)] font-bold">
              {info.languagesCount}
            </span>
            {info.supportsAutoDetect && (
              <span
                className="text-[9.5px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-medium"
                title={t('translatorInfo.autoDetectTooltip', { defaultValue: 'Automatically detects source text language' })}
              >
                {t('translatorInfo.autoYes', { defaultValue: 'Auto: Yes' })}
              </span>
            )}
          </div>
        </div>

        {/* Language Pills Wrap */}
        {info.supportedLanguages && info.supportedLanguages.length > 0 ? (
          <div className="flex flex-wrap gap-1 mt-1 max-h-[95px] overflow-y-auto pr-0.5">
            {info.supportedLanguages.map((lang) => (
              <span
                key={lang.code}
                className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg)] hover:bg-[var(--panel-hover)] border border-[var(--border)] text-[var(--fg)] transition-colors select-none"
                title={`${lang.name} (${lang.code.toUpperCase()})`}
              >
                <LocaleFlagIcon code={lang.code} size={12} variant="circle" />
                <span className="font-semibold text-[9.5px] uppercase font-mono text-[var(--fg-heading)]">
                  {lang.code}
                </span>
                <span className="text-[9.5px] text-[var(--fg-dim)]">{lang.name}</span>
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[10.5px] text-[var(--fg-dim)] italic">
            {t('translatorInfo.ocrOnlyNoTranslation', { defaultValue: 'No translation (OCR Only)' })}
          </span>
        )}

        {info.extraLanguagesNote && (
          <span className="text-[9.5px] text-[var(--fg-dim)] italic mt-0.5 leading-tight">
            {info.extraLanguagesNote}
          </span>
        )}
      </div>

      {/* Highlights / Features List */}
      {info.highlights && info.highlights.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-[var(--fg-heading)]">
            <Sparkles size={12} className="text-amber-400" />
            <span>{t('translatorInfo.keyHighlights', { defaultValue: 'Key features & advantages:' })}</span>
          </div>
          <ul className="flex flex-col gap-1 pl-0.5">
            {info.highlights.map((item, idx) => (
              <li key={idx} className="flex items-start gap-1.5 text-[10.5px] text-[var(--fg)] leading-snug">
                <Check size={11} strokeWidth={2.5} className="text-[var(--accent)] shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Requirements Footer */}
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border)]/70 text-[10px]">
        <span className="flex items-center gap-1 text-[var(--fg-dim)]">
          {info.requiresApiKey ? (
            <Key size={11} className="text-amber-400" />
          ) : (
            <ShieldCheck size={11} className="text-emerald-400" />
          )}
          <span className="font-medium text-[var(--fg)]">{info.requirements}</span>
        </span>
      </div>

      {/* Pro Tip Box (if available) */}
      {info.proTip && (
        <div className="flex items-start gap-1.5 bg-[var(--accent)]/10 border border-[var(--accent)]/20 rounded-lg p-2 text-[10px] text-[var(--fg)] leading-snug">
          <Lightbulb size={12} className="text-[var(--accent)] shrink-0 mt-0.5" />
          <div>
            <strong className="text-[var(--accent)] font-semibold">
              {t('translatorInfo.proTipPrefix', { defaultValue: 'Tip: ' })}
            </strong>
            <span>{info.proTip}</span>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};
