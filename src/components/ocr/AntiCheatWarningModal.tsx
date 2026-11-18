import React from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { Modal } from '../../shared-ui';
import type { HookProcessInfo } from '../../types';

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
  if (!proc) return null;

  return (
    <Modal
      isOpen={Boolean(proc)}
      onClose={onClose}
      title={
        <div className="flex flex-col">
          <span className="font-bold text-sm text-[var(--fg-heading)] flex items-center gap-1.5">
            Ostrzeżenie: Wykryto system Anti-Cheat!
          </span>
          <span className="text-[11px] font-mono text-amber-400 font-normal">
            {proc.anticheat_name || 'Ochrona procesu pamięci'}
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
            onClick={() => onSwitchToScreenOcr(proc)}
            className="btn-primary w-full py-2 text-xs font-semibold flex items-center justify-center gap-1.5 shadow-md hover:brightness-110 active:scale-98 cursor-pointer"
          >
            <ShieldCheck size={14} />
            <span>Przełącz na bezpieczny tryb Ekran (OCR) [Zalecane]</span>
          </button>

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary text-xs px-3 py-1.5 cursor-pointer"
            >
              Anuluj
            </button>

            <button
              type="button"
              onClick={() => onProceedAttach(proc)}
              className="text-[11px] text-red-400/80 hover:text-red-400 hover:underline px-2 py-1 transition-colors cursor-pointer"
            >
              Rozumiem ryzyko, podłącz hookera mimo to
            </button>
          </div>
        </div>
      }
    >
      <p className="text-[var(--fg)]">
        Gra <strong className="text-[var(--fg-heading)] font-semibold">{proc.title || proc.name}</strong> korzysta z aktywnego systemu ochrony pamięci (<strong>{proc.anticheat_name}</strong>).
      </p>

      <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-[11.5px] text-red-300 flex items-start gap-2">
        <AlertTriangle size={16} className="text-red-400 shrink-0 mt-0.5" />
        <div>
          <strong className="text-red-300 font-semibold">Ryzyko blokady konta (BAN):</strong> Systemy anti-cheat traktują odczyt pamięci RAM oraz wstrzykiwanie bibliotek DLL jako próbę oszustwa (cheat/tampering), nawet jeśli celem jest wyłącznie tłumaczenie dialogów!
        </div>
      </div>

      <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11.5px] text-emerald-300 flex items-start gap-2">
        <ShieldCheck size={16} className="text-emerald-400 shrink-0 mt-0.5" />
        <div>
          <strong className="block text-emerald-300 font-semibold mb-0.5">Zalecane bezpieczne rozwiązanie:</strong>
          <span>
            Przełącz na tryb <strong>Ekran (OCR)</strong>. OCR wykonuje wyłącznie zrzut pikseli z pulpitu Windows – nie ingeruje w proces gry, nie dotyka pamięci RAM i jest w <strong>100% niewykrywalny</strong> i bezpieczny dla Twojego konta.
          </span>
        </div>
      </div>
    </Modal>
  );
};
