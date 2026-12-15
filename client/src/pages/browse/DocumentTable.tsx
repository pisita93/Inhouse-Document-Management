import { Link, useNavigate } from 'react-router-dom';
import { Thumbnail } from '../../components/Thumbnail.js';
import { TypeChip } from '../../components/TypeChip.js';
import { formatDate, formatMoney } from '../../lib/format.js';
import type { DocumentDTO } from '../../types.js';

const MAX_TAGS = 3;

interface DocumentTableProps {
  items: DocumentDTO[];
  labelFor: (typeId: string) => string;
  busy: boolean;
}

export function DocumentTable({ items, labelFor, busy }: DocumentTableProps) {
  const navigate = useNavigate();

  return (
    <table className="dms-table browse-table" aria-busy={busy || undefined}>
      <thead>
        <tr>
          <th scope="col">Name</th>
          <th scope="col">Type</th>
          <th scope="col">Short note</th>
          <th scope="col">Invoice date</th>
          <th scope="col">Uploaded</th>
          <th scope="col" className="is-num">
            Amount
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((d) => (
          <tr
            key={d.id}
            className="browse-table__row"
            onClick={(e) => {
              // The name link handles its own clicks (and middle/ctrl-click).
              if ((e.target as HTMLElement).closest('a')) return;
              navigate(`/documents/${d.id}`);
            }}
          >
            <td className="browse-table__name">
              <Thumbnail id={d.id} mimeType={d.mimeType} originalName={d.originalName} />
              <div className="browse-table__name-text">
                <Link to={`/documents/${d.id}`} className="browse-table__link">
                  {d.documentName}
                </Link>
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
            <td data-label="Short note" className={d.shortNote ? undefined : 'dms-muted is-empty'}>
              {d.shortNote ?? '—'}
            </td>
            <td
              data-label="Invoice date"
              className={`dms-mono browse-table__date${d.invoiceDate ? '' : ' is-empty'}`}
            >
              {formatDate(d.invoiceDate)}
            </td>
            <td data-label="Uploaded" className="dms-mono browse-table__date">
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
