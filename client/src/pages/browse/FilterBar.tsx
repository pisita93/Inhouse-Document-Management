import { SlidersHorizontal } from 'lucide-react';
import { Button } from '../../components/ui/Button.js';
import { countMoreFilters } from '../../lib/browseQuery.js';
import { MainFilters, type FilterPanelProps } from './FilterPanel.js';

/** Type, category and tags in one row, and the button for the rest. */
export function FilterBar({ onMore, ...props }: FilterPanelProps & { onMore: () => void }) {
  const more = countMoreFilters(props.filters);
  return (
    <div className="browse-filter-bar" role="group" aria-label="Filters">
      <MainFilters {...props} />
      <Button
        variant="outline"
        className="browse-filter-bar__more"
        icon={<SlidersHorizontal size={16} aria-hidden />}
        onClick={onMore}
      >
        More filters{more > 0 ? ` (${more})` : ''}
      </Button>
    </div>
  );
}
