import { Download, FolderInput, Tag, Trash2 } from 'lucide-react';
import { bulkApi } from '../../api.js';
import { Button, buttonClass } from '../../components/ui/Button.js';
import type { Selection } from '../../hooks/useSelection.js';
import type { BulkKind } from '../../lib/bulkMessages.js';
import { BULK_MAX } from '../../types.js';

interface SelectionBarProps {
  selection: Pick<Selection, 'chosen' | 'isFull'>;
  onAction: (kind: BulkKind) => void;
  onClear: () => void;
}

/** What can be done with the selected documents. Stays in view at the bottom of the screen. */
export function SelectionBar({ selection, onAction, onClear }: SelectionBarProps) {
  const { chosen, isFull } = selection;
  return (
    <section className="browse-selection" aria-label="Selected documents">
      <div className="browse-selection__count">
        <strong>{chosen.size} selected</strong>
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear
        </Button>
      </div>
      {isFull && (
        <p className="browse-selection__limit">You can select up to {BULK_MAX} documents.</p>
      )}
      <div className="browse-selection__actions">
        <Button icon={<FolderInput size={16} aria-hidden />} onClick={() => onAction('category')}>
          Set category
        </Button>
        <Button icon={<Tag size={16} aria-hidden />} onClick={() => onAction('addTags')}>
          Add tags
        </Button>
        <a href={bulkApi.zipUrl([...chosen.keys()])} download className={buttonClass()}>
          <Download size={16} aria-hidden />
          Download ZIP
        </a>
        <Button
          variant="danger-outline"
          icon={<Trash2 size={16} aria-hidden />}
          onClick={() => onAction('delete')}
        >
          Delete
        </Button>
      </div>
    </section>
  );
}
