import { memo, useMemo, useState } from 'react';
import { BookMarked, Bot, User } from 'lucide-react';
import type { ChatMessage } from '../../types';
import { CopyButton } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import { parseChatMessageSegments } from './chatHelpers';

interface ChatMessageBubbleProps {
  msg: ChatMessage;
  fallbackAssistantName: string;
  canAddGlossary: boolean;
  isGlossaryOpen: boolean;
  onToggleGlossaryDraft: (msgId: string) => void;
  onSaveGlossary: (source: string, target: string) => void;
}

function renderMessageContent(content: string) {
  const segments = parseChatMessageSegments(content);
  if (segments.length <= 1 && segments[0]?.kind === 'text') {
    return (
      <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] select-text content-font leading-relaxed">
        {content}
      </div>
    );
  }

  return (
    <div className="select-text space-y-1.5 leading-relaxed min-w-0">
      {segments.map((seg, i) => {
        if (seg.kind === 'code-block') {
          return (
            <div key={i} className="my-1.5 rounded-md border border-[var(--border)] overflow-hidden bg-[var(--control-bg)]/80 max-w-full">
              {seg.lang && (
                <div className="px-3 py-1 bg-[var(--card-bg)] text-[10px] font-mono text-[var(--fg-dim)] border-b border-[var(--border)] uppercase select-none">
                  {seg.lang}
                </div>
              )}
              <pre className="p-2.5 overflow-x-auto code-font whitespace-pre leading-normal">
                <code>{seg.code}</code>
              </pre>
            </div>
          );
        }
        if (seg.kind === 'inline-code') {
          return (
            <code
              key={i}
              className="px-1.5 py-0.5 rounded bg-[var(--control-bg)] border border-[var(--border)] code-font font-semibold break-words [overflow-wrap:anywhere]"
            >
              {seg.code}
            </code>
          );
        }
        return (
          <span key={i} className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] content-font">
            {seg.text}
          </span>
        );
      })}
    </div>
  );
}

export const ChatMessageBubble = memo(({
  msg,
  fallbackAssistantName,
  canAddGlossary,
  isGlossaryOpen,
  onToggleGlossaryDraft,
  onSaveGlossary,
}: ChatMessageBubbleProps) => {
  const { t } = useTranslation();
  const [glossarySource, setGlossarySource] = useState('');
  const [glossaryTarget, setGlossaryTarget] = useState('');

  const renderedContent = useMemo(() => renderMessageContent(msg.content), [msg.content]);

  const handleToggle = () => {
    setGlossarySource('');
    setGlossaryTarget('');
    onToggleGlossaryDraft(msg.id);
  };

  const handleSave = () => {
    if (!glossarySource.trim() || !glossaryTarget.trim()) return;
    onSaveGlossary(glossarySource.trim(), glossaryTarget.trim());
    setGlossarySource('');
    setGlossaryTarget('');
  };

  return (
    <div
      className={`flex gap-2.5 max-w-3xl min-w-0 ${
        msg.sender === 'user' ? 'ms-auto flex-row-reverse' : ''
      }`}
    >
      <div
        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-white font-bold text-xs ${
          msg.sender === 'user'
            ? 'bg-[var(--accent)] shadow-md'
            : 'bg-[var(--control-bg)] border border-[var(--border-strong)] text-[var(--fg-heading)]'
        }`}
      >
        {msg.sender === 'user' ? <User size={13} /> : <Bot size={13} color="var(--accent)" />}
      </div>

      <div
        className={`min-w-0 rounded-xl p-2.5 text-xs leading-relaxed shadow-sm relative group border ${
          msg.sender === 'user'
            ? 'bg-[var(--accent)] text-white border-transparent rounded-se-none'
            : 'bg-[var(--panel)] border-[var(--border)] text-[var(--fg)] rounded-ss-none'
        }`}
      >
        <div
          className={`flex items-center justify-between text-[10.5px] mb-1.5 gap-4 ${
            msg.sender === 'user' ? 'text-white/80' : 'text-[var(--fg-dim)]'
          }`}
        >
          <span className="font-semibold">
            {msg.sender === 'user' ? t('chat.senderYou') : msg.provider || fallbackAssistantName}
          </span>
          <span>{msg.timestamp}</span>
        </div>
        {renderedContent}

        <div className="absolute top-2 end-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 flex items-center gap-1 transition">
          {msg.sender === 'assistant' && canAddGlossary && (
            <button
              type="button"
              onClick={handleToggle}
              className="p-1 hover:bg-[var(--panel-hover)] rounded text-[var(--fg-dim)] hover:text-[var(--accent)] cursor-pointer"
              title={t('chat.addGlossaryFromMsgTooltip')}
              aria-label={t('chat.addGlossaryFromMsgTooltip')}
            >
              <BookMarked size={12} />
            </button>
          )}
          <CopyButton
            text={msg.content}
            size={13}
            copiedIconClassName="text-[var(--c-new)]"
            className="p-1 hover:bg-[var(--panel-hover)] rounded text-[var(--fg-dim)] hover:text-[var(--fg)] cursor-pointer"
            title={t('common.copy')}
          />
        </div>

        {isGlossaryOpen && (
          <div className="mt-2 pt-2 border-t border-[var(--border)] flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={glossarySource}
              onChange={(e) => setGlossarySource(e.target.value)}
              placeholder={t('quickGlossary.sourcePlaceholder')}
              className="flex-1 min-w-[110px] px-2 py-1 text-[11px] rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none focus:border-[var(--accent)]"
            />
            <input
              type="text"
              value={glossaryTarget}
              onChange={(e) => setGlossaryTarget(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
              }}
              placeholder={t('quickGlossary.targetPlaceholder')}
              className="flex-1 min-w-[110px] px-2 py-1 text-[11px] rounded bg-[var(--control-bg)] border border-[var(--border)] text-[var(--fg)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={handleSave}
              disabled={!glossarySource.trim() || !glossaryTarget.trim()}
              className="px-2 py-1 rounded bg-[var(--accent)] text-white text-[11px] font-medium cursor-pointer disabled:opacity-40"
            >
              {t('common.save')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
});
