import { Link, useNavigate } from 'react-router-dom';
import { Thumbnail } from '../../components/Thumbnail.js';
import { TypeChip } from '../../components/TypeChip.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import type { Selection } from '../../hooks/useSelection.js';
import type { DocumentDTO } from '../../types.js';

const MAX_TAGS = 2;

interface DocumentTableProps {
  items: DocumentDTO[];
  labelFor: (typeId: string) => string;
  busy: boolean;
  selection: Selection;
}

function SelectPage({ items, selection }: Pick<DocumentTableProps, 'items' | 'selection'>) {
  const { chosen, isFull, setPage } = selection;
  const count = items.filter((d) => chosen.has(d.id)).length;
  const isAll = count === items.length;
  const isSome = count > 0 && !isAll;
  return (
    <label className="browse-select">
      <input
        type="checkbox"
        ref={(el) => {
          if (el) el.indeterminate = isSome;
        }}
        checked={isAll}
        disabled={isFull && count === 0}
        onChange={() => setPage(items, !isAll && !isFull)}
      />
      <span className="browse-select__text">Select all on this page</span>
    </label>
  );
}

export function DocumentTable({ items, labelFor, busy, selection }: DocumentTableProps) {
  const navigate = useNavigate();

  return (
    <table className="dms-table browse-table" aria-busy={busy || undefined}>
      <thead>
        <tr>
          <th scope="col" className="browse-table__select">
            <SelectPage items={items} selection={selection} />
          </th>
          <th scope="col">Name</th>
          <th scope="col">Type</th>
          <th scope="col" className="browse-table__wide">
            Short note
          </th>
          <th scope="col">Invoice date</th>
          <th scope="col" className="browse-table__wide">
            Uploaded
          </th>
          <th scope="col" className="is-num">
            Amount
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((d) => (
          <tr
            key={d.id}
            className={`browse-table__row${selection.chosen.has(d.id) ? ' is-selected' : ''}`}
            onClick={(e) => {
              // The name link handles its own clicks (and middle/ctrl-click).
              if ((e.target as HTMLElement).closest('a, .browse-table__select')) return;
              navigate(`/documents/${d.id}`);
            }}
          >
            <td className="browse-table__select">
              <label className="browse-select">
                <input
                  type="checkbox"
                  aria-label={`Select ${d.documentName}`}
                  checked={selection.chosen.has(d.id)}
                  disabled={selection.isFull && !selection.chosen.has(d.id)}
                  onChange={() => selection.toggle(d)}
                />
              </label>
            </td>
            <td className="browse-table__name">
              <Thumbnail id={d.id} mimeType={d.mimeType} originalName={d.originalName} />
              <div className="browse-table__name-text">
                <Link to={`/documents/${d.id}`} className="browse-table__link">
                  {d.documentName}
                </Link>
                {d.shortNote && <p className="browse-table__note">{d.shortNote}</p>}
                {d.tags.length > 0 && (
                  <div className="browse-table__tags">
                    {d.tags.slice(0, MAX_TAGS).map((t) => (
                      <span key={t.id} className="dms-tag">
                        {t.name}
                      </span>
                    ))}
                    {d.tags.length > MAX_TAGS && (
                      <span className="dms-muted browse-table__more">
                        +{d.tags.length - MAX_TAGS} more
                      </span>
                    )}
                  </div>
                )}
              </div>
            </td>
            <td data-label="Type">
              <div className="browse-table__type">
                <TypeChip type={d.type} label={labelFor(d.type)} />
                {d.category && (
                  <span className="dms-chip dms-chip--subtle browse-category">
                    {d.category.name}
                  </span>
                )}
              </div>
            </td>
            <td
              data-label="Short note"
              className={`browse-table__wide${d.shortNote ? '' : ' dms-muted is-empty'}`}
            >
              {d.shortNote ?? '—'}
            </td>
            <td
              data-label="Invoice date"
              className={`dms-mono browse-table__date${d.invoiceDate ? '' : ' is-empty'}`}
            >
              {formatDate(d.invoiceDate)}
            </td>
            <td data-label="Uploaded" className="dms-mono browse-table__date browse-table__wide">
              {formatDate(d.documentDate)}
            </td>
            <td
              data-label="Amount"
              className={`is-num dms-mono${d.amount == null ? ' is-empty' : ''}`}
            >
              {formatMoney(d.amount, d.currency)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
