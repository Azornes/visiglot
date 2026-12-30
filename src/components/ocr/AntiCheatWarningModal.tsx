import React from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { Modal } from '../../shared-ui';
import type { HookProcessInfo } from '../../types';
import { useTranslation } from '../../i18n';

export interface AntiCheatWarningModalProps {
  proc: HookProcessInfo | null;
  onClose: () => void;
  onSwitchToScreenOcr: (proc: HookProcessInfo) => void;
  onProceedAttach: (proc: HookProcessInfo) => void;
}

export const AntiCheatWarningModal: React.FC<AntiCheatWarningModalProps> = ({
  proc,
  onClose,
  onSwitchToScreenOcr,
  onProceedAttach,
}) => {
  const { t } = useTranslation();
  if (!proc) return null;

  return (
    <Modal
      isOpen={Boolean(proc)}
      onClose={onClose}
      title={
        <div className="flex flex-col">
          <span className="font-bold text-sm text-[var(--fg-heading)] flex items-center gap-1.5">
            {t('antiCheat.title', { defaultValue: 'Warning: Anti-Cheat System Detected!' })}
          </span>
          <span className="text-[11px] font-mono text-amber-400 font-normal">
            {proc.anticheat_name ||
              t('antiCheat.memoryProtectionFallback', { defaultValue: 'Process memory protection' })}
          </span>
        </div>
      }
      icon={
        <div className="w-8 h-8 rounded-full bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0">
          <AlertTriangle size={18} className="text-amber-400" />
        </div>
      }
      maxWidth="460px"
      cardClassName="border-2 border-amber-500/60"
      bodyClassName="p-4 space-y-3 text-xs leading-relaxed"
      footer={
        <div className="p-1 flex flex-col gap-2 w-full">
          <button
            type="button"
            data-testid="anti-cheat-switch-ocr-btn"
            onClick={() => onSwitchToScreenOcr(proc)}
            className="btn-primary w-full py-2 text-xs font-semibold flex items-center justify-center gap-1.5 shadow-md hover:brightness-110 active:scale-98 cursor-pointer"
          >
            <ShieldCheck size={14} />
            <span>
              {t('antiCheat.switchToOcr', {
                defaultValue: 'Switch to safe Screen (OCR) mode [Recommended]',
              })}
            </span>
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary text-xs px-3 py-1.5 cursor-pointer"
            >
              {t('common.cancel', { defaultValue: 'Cancel' })}
            </button>

            <button
              type="button"
              data-testid="anti-cheat-proceed-btn"
              onClick={() => onProceedAttach(proc)}
              className="text-[11px] text-red-400/80 hover:text-red-400 hover:underline px-2 py-1 transition-colors cursor-pointer"
            >
              {t('antiCheat.proceedAnyway', {
                defaultValue: 'I understand the risk, attach hooker anyway',
              })}
            </button>
          </div>
        </div>
      }
    >
      <p data-testid="anti-cheat-warning-body" className="text-[var(--fg)]">
        {t('antiCheat.gameUsesProtection', {
          game: proc.title || proc.name,
          system: proc.anticheat_name || 'Anti-Cheat',
          defaultValue: 'Game {{game}} uses an active memory protection system ({{system}}).',
        })}
      </p>

      <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[11.5px] text-red-300 flex items-start gap-2">
        <AlertTriangle size={16} className="text-red-400 shrink-0 mt-0.5" />
        <div>
          <strong className="text-red-300 font-semibold">
            {t('antiCheat.banRiskTitle', { defaultValue: 'Account ban risk (BAN):' })}
          </strong>{' '}
          {t('antiCheat.banRiskBody', {
            defaultValue:
              'Anti-cheat systems treat RAM reading and DLL injection as cheating/tampering, even if the only purpose is translating dialogue!',
          })}
        </div>
      </div>

      <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11.5px] text-emerald-300 flex items-start gap-2">
        <ShieldCheck size={16} className="text-emerald-400 shrink-0 mt-0.5" />
        <div>
          <strong className="block text-emerald-300 font-semibold mb-0.5">
            {t('antiCheat.safeAlternativeTitle', { defaultValue: 'Recommended safe alternative:' })}
          </strong>
          <span>
            {t('antiCheat.safeAlternativeBody', {
              defaultValue:
                'Switch to Screen (OCR) mode. OCR only captures desktop pixels without touching game processes or RAM, making it 100% undetectable and safe for your account.',
            })}
          </span>
        </div>
      </div>
    </Modal>
  );
};
