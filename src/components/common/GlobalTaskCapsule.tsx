import React from 'react';
import { Loader2, Pause } from 'lucide-react';
import { useGlobalTasks } from '../../services/globalTaskStore';

export interface GlobalTaskCapsuleProps {
  activeTab: string;
  onJumpToTab: (tab: 'audiobooks' | 'subtitles') => void;
}

/**
 * Compact floating progress pill (Cherry Studio v2 / Voicebox pattern) shown only
 * when a long audiobook or dubbing queue runs while the user is on another tab.
 */
export const GlobalTaskCapsule: React.FC<GlobalTaskCapsuleProps> = ({
  activeTab,
  onJumpToTab,
}) => {
  const tasks = useGlobalTasks().filter((task) => task.targetTab !== activeTab);
  if (tasks.length === 0) return null;

  const primary = tasks[0];
  const pct =
    primary.total > 0 ? Math.min(100, Math.round((primary.current / primary.total) * 100)) : 0;

  return (
    <button
      type="button"
      data-testid="global-task-capsule"
      onClick={() => onJumpToTab(primary.targetTab)}
      className="fixed bottom-4 end-4 z-50 flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-1.5 text-[11px] font-medium text-[var(--fg)] shadow-lg hover:bg-[var(--panel-hover)] transition-colors cursor-pointer"
    >
      {primary.paused ? (
        <Pause size={12} className="text-[var(--c-new)] shrink-0" />
      ) : (
        <Loader2 size={12} className="animate-spin text-[var(--accent)] shrink-0" />
      )}
      <span className="max-w-[160px] truncate">{primary.label}</span>
      <span className="font-mono tabular-nums text-[var(--accent)]">
        {primary.current}/{primary.total} ({pct}%)
      </span>
    </button>
  );
};
