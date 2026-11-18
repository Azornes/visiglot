import { useState } from 'react';
import { Search, ChevronUp, ChevronDown } from 'lucide-react';
import { Modal } from '../../shared-ui';

interface FindDialogProps {
  onFind: (query: string, matchCase: boolean, direction: 'forward' | 'backward') => void;
  onClose: () => void;
}

export const FindDialog = ({ onFind, onClose }: FindDialogProps) => {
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
      title="Szukaj w napisach (Find)"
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
            <span>Poprzedni</span>
          </button>
          <button
            type="button"
            onClick={handleNext}
            disabled={!searchText.trim()}
            className="btn-primary"
          >
            <ChevronDown size={14} />
            <span>Znajdź następny</span>
          </button>
        </>
      }
    >
      <div className="search-box">
        <Search size={14} color="var(--fg-dim)" />
        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleNext();
          }}
          placeholder="Wyszukaj frazę w napisach..."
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
          <span className="tile-title">Rozróżniaj wielkość liter (Aa)</span>
        </div>
      </label>
    </Modal>
  );
};
