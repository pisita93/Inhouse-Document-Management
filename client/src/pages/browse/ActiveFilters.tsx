import { X } from 'lucide-react';
import type { BrowseFilters } from '../../lib/browseQuery.js';
import { formatDate } from '../../lib/format.js';
import type { CategoryDTO } from '../../types.js';

interface ActiveFiltersProps {
  filters: BrowseFilters;
  labelFor: (typeId: string) => string;
  categories: CategoryDTO[];
  onChange: (patch: Partial<BrowseFilters>) => void;
  onClearAll: () => void;
}

interface Pill {
  key: string;
  label: string;
  clear: Partial<BrowseFilters>;
}

function range(name: string, from: string, to: string): string {
  if (from && to) return `${name}: ${formatDate(from)} – ${formatDate(to)}`;
  return from ? `${name} from ${formatDate(from)}` : `${name} until ${formatDate(to)}`;
}

function buildPills(
  f: BrowseFilters,
  labelFor: (id: string) => string,
  cats: CategoryDTO[],
): Pill[] {
  const pills: Pill[] = [];
  if (f.type) pills.push({ key: 'type', label: labelFor(f.type), clear: { type: '' } });
  if (f.categoryId) {
    const name = cats.find((c) => c.id === f.categoryId)?.name ?? 'Category';
    pills.push({ key: 'cat', label: name, clear: { categoryId: '' } });
  }
  for (const t of f.tags) {
    pills.push({ key: `tag-${t}`, label: `#${t}`, clear: { tags: f.tags.filter((x) => x !== t) } });
  }
  if (f.shortNote) {
    pills.push({ key: 'note', label: `Note: ${f.shortNote}`, clear: { shortNote: '' } });
  }
  if (f.invoiceFrom || f.invoiceTo) {
    pills.push({
      key: 'inv',
      label: range('Invoice', f.invoiceFrom, f.invoiceTo),
      clear: { invoiceFrom: '', invoiceTo: '' },
    });
  }
  if (f.uploadFrom || f.uploadTo) {
    pills.push({
      key: 'up',
      label: range('Uploaded', f.uploadFrom, f.uploadTo),
      clear: { uploadFrom: '', uploadTo: '' },
    });
  }
  return pills;
}

export function ActiveFilters({
  filters,
  labelFor,
  categories,
  onChange,
  onClearAll,
}: ActiveFiltersProps) {
  const pills = buildPills(filters, labelFor, categories);
  if (pills.length === 0) return null;

  return (
    <ul className="browse-active" aria-label="Active filters">
      {pills.map((p) => (
        <li key={p.key}>
          <span className="dms-tag browse-active__pill">
            {p.label}
            <button
              type="button"
              className="dms-tag__remove"
              aria-label={`Remove filter ${p.label}`}
              onClick={() => onChange(p.clear)}
            >
              <X size={12} aria-hidden />
            </button>
          </span>
        </li>
      ))}
      <li>
        <button type="button" className="browse-active__clear" onClick={onClearAll}>
          Clear all
        </button>
      </li>
    </ul>
  );
}
