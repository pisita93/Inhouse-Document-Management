import { Field } from '../../components/ui/Field.js';
import { TagChipInput } from '../../components/TagChipInput.js';
import { DebouncedInput } from '../../components/DebouncedInput.js';
import type { BrowseFilters, TagMatch } from '../../lib/browseQuery.js';
import type { CategoryDTO, DocumentTypeDTO } from '../../types.js';

export interface FilterPanelProps {
  /** Prefix for element ids; the filter bar and the panel are there together. */
  idPrefix: string;
  filters: BrowseFilters;
  onChange: (patch: Partial<BrowseFilters>) => void;
  types: DocumentTypeDTO[];
  categories: CategoryDTO[];
}

interface DateRangeProps {
  idPrefix: string;
  legend: string;
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
}

function DateRange({ idPrefix, legend, from, to, onFrom, onTo }: DateRangeProps) {
  return (
    <fieldset className="browse-filters__range">
      <legend className="dms-field__label">{legend}</legend>
      <div className="browse-filters__range-row">
        <input
          id={`${idPrefix}-from`}
          type="date"
          className="dms-input"
          aria-label={`${legend} from`}
          value={from}
          max={to || undefined}
          onChange={(e) => onFrom(e.target.value)}
        />
        <span aria-hidden className="dms-muted">
          –
        </span>
        <input
          id={`${idPrefix}-to`}
          type="date"
          className="dms-input"
          aria-label={`${legend} to`}
          value={to}
          min={from || undefined}
          onChange={(e) => onTo(e.target.value)}
        />
      </div>
    </fieldset>
  );
}

/** Type, category and tags: in the filter bar, and at the top of the panel. */
export function MainFilters({ idPrefix, filters, onChange, types, categories }: FilterPanelProps) {
  const id = (name: string) => `${idPrefix}-${name}`;

  return (
    <>
      <Field id={id('type')} label="Type">
        <select
          className="dms-select"
          value={filters.type}
          onChange={(e) => onChange({ type: e.target.value })}
        >
          <option value="">All types</option>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </Field>

      <Field id={id('category')} label="Category">
        <select
          className="dms-select"
          value={filters.categoryId}
          onChange={(e) => onChange({ categoryId: e.target.value })}
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>

      <div className="dms-field">
        <label className="dms-field__label" htmlFor={id('tags')}>
          Tags
        </label>
        <TagChipInput
          id={id('tags')}
          value={filters.tags}
          onChange={(tags) => onChange({ tags })}
          allowCreate={false}
          placeholder="Filter by tag…"
        />
        {filters.tags.length > 1 && (
          <div
            className="dms-segmented browse-filters__match"
            role="radiogroup"
            aria-label="Tag match"
          >
            {(['all', 'any'] as TagMatch[]).map((m) => (
              <label key={m}>
                <input
                  type="radio"
                  name={id('tag-match')}
                  checked={filters.tagMatch === m}
                  onChange={() => onChange({ tagMatch: m })}
                />
                {m === 'all' ? 'Match all' : 'Match any'}
              </label>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

/** Every filter. */
export function FilterPanel(props: FilterPanelProps) {
  const { idPrefix, filters, onChange } = props;
  const id = (name: string) => `${idPrefix}-${name}`;

  return (
    <div className="browse-filters">
      {/* Hidden where the filter bar has them already. */}
      <div className="browse-filters__main">
        <MainFilters {...props} />
      </div>

      <Field id={id('short-note')} label="Short note" hint="Use * as a wildcard">
        <DebouncedInput
          value={filters.shortNote}
          onCommit={(shortNote) => onChange({ shortNote })}
        />
      </Field>

      <DateRange
        idPrefix={id('invoice')}
        legend="Invoice date"
        from={filters.invoiceFrom}
        to={filters.invoiceTo}
        onFrom={(invoiceFrom) => onChange({ invoiceFrom })}
        onTo={(invoiceTo) => onChange({ invoiceTo })}
      />
      <DateRange
        idPrefix={id('upload')}
        legend="Upload date"
        from={filters.uploadFrom}
        to={filters.uploadTo}
        onFrom={(uploadFrom) => onChange({ uploadFrom })}
        onTo={(uploadTo) => onChange({ uploadTo })}
      />
    </div>
  );
}
