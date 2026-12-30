import { useState } from 'react';
import { Search, ChevronUp, ChevronDown } from 'lucide-react';
import { Modal } from '../../shared-ui';
import { useTranslation } from '../../i18n';

interface FindDialogProps {
  onFind: (query: string, matchCase: boolean, direction: 'forward' | 'backward') => void;
  onClose: () => void;
}

export const FindDialog = ({ onFind, onClose }: FindDialogProps) => {
  const { t } = useTranslation();
  const [searchText, setSearchText] = useState('');
  const [matchCase, setMatchCase] = useState(false);

  const handleNext = () => {
    if (searchText.trim()) {
      onFind(searchText, matchCase, 'forward');
    }
  };

  const handlePrev = () => {
    if (searchText.trim()) {
      onFind(searchText, matchCase, 'backward');
    }
  };

  return (
    <Modal
      onClose={onClose}
      title={t('subtitles.findTitle', { defaultValue: 'Find in Subtitles' })}
      icon={<Search size={17} color="var(--accent)" />}
      maxWidth="440px"
      footer={
        <>
          <button
            type="button"
            onClick={handlePrev}
            disabled={!searchText.trim()}
            className="btn-secondary"
          >
            <ChevronUp size={14} />
            <span>{t('subtitles.findPrev', { defaultValue: 'Previous' })}</span>
          </button>
          <button
            type="button"
            data-testid="subtitles-find-next-btn"
            onClick={handleNext}
            disabled={!searchText.trim()}
            className="btn-primary"
          >
            <ChevronDown size={14} />
            <span>{t('subtitles.findNext', { defaultValue: 'Find next' })}</span>
          </button>
        </>
      }
    >
      <div className="search-box">
        <Search size={14} color="var(--fg-dim)" />
        <input
          type="text"
          data-testid="subtitles-find-input"
          aria-label={t('subtitles.findPlaceholder', { defaultValue: 'Search phrase in subtitles...' })}
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleNext();
          }}
          placeholder={t('subtitles.findPlaceholder', { defaultValue: 'Search phrase in subtitles...' })}
          autoFocus
        />
      </div>

      <label className="checkbox-tile compact">
        <input
          type="checkbox"
          checked={matchCase}
          onChange={(e) => setMatchCase(e.target.checked)}
        />
        <div className="checkbox-tile-content">
          <span className="tile-title">{t('subtitles.matchCase', { defaultValue: 'Match case (Aa)' })}</span>
        </div>
      </label>
    </Modal>
  );
};
