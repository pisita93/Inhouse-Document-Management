import { Link, useNavigate } from 'react-router-dom';
import { CategoryName } from '../../components/CategoryName.js';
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

const Label = ({ children }: { children: string }) => (
  <span className="dms-visually-hidden">{children}: </span>
);

/** One line under the name: type, category and note on a phone, only the note in a narrow table. */
function Summary({ doc, typeLabel }: { doc: DocumentDTO; typeLabel: string }) {
  return (
    <p className={`browse-table__summary${doc.shortNote ? '' : ' has-no-note'}`}>
      <span className="browse-table__summary-type">
        <Label>Type</Label>
        <span>{typeLabel}</span>
        {doc.category && (
          <>
            {' · '}
            <Label>Category</Label>
            <span>
              <CategoryName category={doc.category} />
            </span>
          </>
        )}
        {doc.shortNote && ' · '}
      </span>
      {doc.shortNote && (
        <>
          <Label>Short note</Label>
          <span>{doc.shortNote}</span>
        </>
      )}
    </p>
  );
}

/** The last line of a row on a phone. */
function DateAndAmount({ doc }: { doc: DocumentDTO }) {
  return (
    <p className="browse-table__last">
      <span>
        <Label>{doc.invoiceDate ? 'Invoice date' : 'Uploaded'}</Label>
        <span className="browse-table__day">{formatDate(doc.invoiceDate ?? doc.documentDate)}</span>
      </span>
      {doc.amount != null && (
        <span className="dms-mono">
          <Label>Amount</Label>
          <span>{formatMoney(doc.amount, doc.currency)}</span>
        </span>
      )}
    </p>
  );
}

export function DocumentTable({ items, labelFor, busy, selection }: DocumentTableProps) {
  const navigate = useNavigate();

  return (
    // The roles are written out because a phone lays the rows out as a grid, and a browser then
    // no longer reports a table by itself.
    <table role="table" className="dms-table browse-table" aria-busy={busy || undefined}>
      <thead role="rowgroup">
        <tr role="row">
          <th role="columnheader" scope="col" className="browse-table__select">
            <SelectPage items={items} selection={selection} />
          </th>
          <th role="columnheader" scope="col" className="browse-table__name-head">
            Name
          </th>
          <th role="columnheader" scope="col">
            Type
          </th>
          <th role="columnheader" scope="col" className="browse-table__wide">
            Short note
          </th>
          <th role="columnheader" scope="col">
            Invoice date
          </th>
          <th role="columnheader" scope="col" className="browse-table__wide">
            Uploaded
          </th>
          <th role="columnheader" scope="col" className="is-num">
            Amount
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {items.map((d) => (
          <tr
            role="row"
            key={d.id}
            className={`browse-table__row${selection.chosen.has(d.id) ? ' is-selected' : ''}`}
            onClick={(e) => {
              // The name link handles its own clicks (and middle/ctrl-click).
              if ((e.target as HTMLElement).closest('a, .browse-table__select')) return;
              navigate(`/documents/${d.id}`);
            }}
          >
            <td role="cell" className="browse-table__select">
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
            <td role="cell" className="browse-table__name">
              <Thumbnail id={d.id} mimeType={d.mimeType} originalName={d.originalName} />
              <div className="browse-table__name-text">
                <Link to={`/documents/${d.id}`} className="browse-table__link">
                  <span>{d.documentName}</span>
                </Link>
                <Summary doc={d} typeLabel={labelFor(d.type)} />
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
                <DateAndAmount doc={d} />
              </div>
            </td>
            <td role="cell">
              <div className="browse-table__type">
                <TypeChip type={d.type} label={labelFor(d.type)} />
                {d.category && (
                  <span className="dms-chip dms-chip--subtle browse-category">
                    <CategoryName category={d.category} />
                  </span>
                )}
              </div>
            </td>
            <td role="cell" className={`browse-table__wide${d.shortNote ? '' : ' dms-muted'}`}>
              {d.shortNote ?? '—'}
            </td>
            <td role="cell" className="dms-mono browse-table__date">
              {formatDate(d.invoiceDate)}
            </td>
            <td role="cell" className="dms-mono browse-table__date browse-table__wide">
              {formatDate(d.documentDate)}
            </td>
            <td role="cell" className="is-num dms-mono">
              {formatMoney(d.amount, d.currency)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
