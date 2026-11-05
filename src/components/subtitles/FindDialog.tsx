import { useState } from 'react';
import { X, Search, ChevronUp, ChevronDown } from 'lucide-react';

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
    <div className="modal-overlay">
      <div className="modal-card" style={{ maxWidth: '440px' }}>
        <div className="modal-header">
          <h3>
            <Search size={17} color="var(--accent)" />
            Szukaj w napisach (Find)
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn"
            style={{ width: '28px', height: '28px' }}
          >
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div className="search-box">
            <Search size={14} color="var(--fg-dim)" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleNext();
                if (e.key === 'Escape') onClose();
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
        </div>

        <div className="modal-footer">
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
        </div>
      </div>
    </div>
  );
};
