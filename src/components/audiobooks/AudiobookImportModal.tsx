import React, { useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { Modal } from '../../shared-ui';
import { useTranslation } from '../../i18n';
import type { AudiobookImportOptions } from '../../types';

export interface AudiobookImportModalProps {
  isOpen: boolean;
  isBusy: boolean;
  onClose: () => void;
  onSubmitText: (text: string, options: AudiobookImportOptions) => void;
}

export const AudiobookImportModal: React.FC<AudiobookImportModalProps> = ({
  isOpen,
  isBusy,
  onClose,
  onSubmitText,
}) => {
  const { t } = useTranslation();
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [language, setLanguage] = useState('pl');
  const [maxSegmentChars, setMaxSegmentChars] = useState(500);
  const [defaultPauseMs, setDefaultPauseMs] = useState(350);
  const [chapterPauseMs, setChapterPauseMs] = useState(1200);
  const [text, setText] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || isBusy) return;
    onSubmitText(text, {
      titleOverride: title.trim() || undefined,
      authorOverride: author.trim() || undefined,
      languageOverride: language.trim() || undefined,
      maxSegmentChars,
      defaultPauseMs,
      chapterPauseMs,
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('audiobooks.pasteModalTitle', { defaultValue: 'New Audiobook from Text' })}
      icon={<ClipboardPaste size={16} className="text-[var(--accent)]" />}
      maxWidth="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
            <span>{t('audiobooks.metaTitle', { defaultValue: 'Title' })}</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('audiobooks.untitled', { defaultValue: 'Untitled Audiobook' })}
              className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
            <span>{t('audiobooks.metaAuthor', { defaultValue: 'Author' })}</span>
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
            <span>{t('audiobooks.metaLanguage', { defaultValue: 'Language code' })}</span>
            <input
              type="text"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              placeholder="pl / en / de"
              className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px]"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
            <span>{t('audiobooks.maxSegmentChars', { defaultValue: 'Max segment length (chars)' })}</span>
            <input
              type="number"
              min={120}
              max={2500}
              step={50}
              value={maxSegmentChars}
              onChange={(e) => setMaxSegmentChars(Math.max(120, Math.min(2500, Number(e.target.value) || 500)))}
              className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px] tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
            <span>{t('audiobooks.defaultPauseMs', { defaultValue: 'Segment pause (ms)' })}</span>
            <input
              type="number"
              min={0}
              max={10000}
              step={50}
              value={defaultPauseMs}
              onChange={(e) => setDefaultPauseMs(Math.max(0, Math.min(10000, Number(e.target.value) || 0)))}
              className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px] tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
            <span>{t('audiobooks.chapterPauseMs', { defaultValue: 'Chapter pause (ms)' })}</span>
            <input
              type="number"
              min={0}
              max={15000}
              step={100}
              value={chapterPauseMs}
              onChange={(e) => setChapterPauseMs(Math.max(0, Math.min(15000, Number(e.target.value) || 0)))}
              className="h-8 px-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--fg)] text-[12px] tabular-nums"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-[11px] text-[var(--fg-dim)]">
          <span>
            {t('audiobooks.pasteTextHint', {
              defaultValue: 'Paste text (use "# Heading" or "Chapter 1" lines to detect chapters automatically)',
            })}
          </span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={10}
            required
            data-testid="audiobook-paste-textarea"
            placeholder={t('audiobooks.pastePlaceholder', {
              defaultValue: '# Chapter 1\nPaste or write your story here...',
            })}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--fg)] focus:outline-none focus:border-[var(--accent)] resize-y"
          />
        </label>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--control-bg)] hover:bg-[var(--panel-hover)] text-[var(--fg)] text-[12px] cursor-pointer"
          >
            {t('audiobooks.cancel', { defaultValue: 'Cancel' })}
          </button>
          <button
            type="submit"
            disabled={!text.trim() || isBusy}
            data-testid="audiobook-paste-submit-btn"
            className="h-8 px-4 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg,#fff)] text-[12px] font-semibold disabled:opacity-45 cursor-pointer"
          >
            {t('audiobooks.createProject', { defaultValue: 'Create Project' })}
          </button>
        </div>
      </form>
    </Modal>
  );
};
