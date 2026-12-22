import { useState } from 'react';
import { fieldLabel, formatRevisionValue } from '../lib/fieldLabels.js';
import { formatDateTime } from '../lib/format.js';
import type { RevisionDTO } from '../types.js';

export const HISTORY_PREVIEW_COUNT = 5;

interface HistoryPanelProps {
  revisions: RevisionDTO[];
  labelForType: (id: string) => string;
}

function describe(r: RevisionDTO, labelForType: (id: string) => string) {
  const label = fieldLabel(r.field);
  const from = formatRevisionValue(r.field, r.oldValue, labelForType);
  const to = formatRevisionValue(r.field, r.newValue, labelForType);
  if (r.field === 'file' && from && to) {
    return (
      <>
        File replaced: <q>{from}</q> → <q>{to}</q>
      </>
    );
  }
  if (from == null && to != null) {
    return (
      <>
        {label} set to <q>{to}</q>
      </>
    );
  }
  if (from != null && to == null) {
    return (
      <>
        {label} cleared{' '}
        <span className="dms-muted">
          (was <q>{from}</q>)
        </span>
      </>
    );
  }
  return (
    <>
      {label} changed from <q>{from}</q> to <q>{to}</q>
    </>
  );
}

export function HistoryPanel({ revisions, labelForType }: HistoryPanelProps) {
  const [expanded, setExpanded] = useState(false);

  if (revisions.length === 0) {
    return <p className="dms-muted history__empty">No changes since upload.</p>;
  }

  const visible = expanded ? revisions : revisions.slice(0, HISTORY_PREVIEW_COUNT);
  const hidden = revisions.length - visible.length;

  return (
    <>
      <ol className="history">
        {visible.map((r) => (
          <li key={r.id} className="history__item">
            <span className="history__text">{describe(r, labelForType)}</span>
            <span className="history__meta">
              <time className="history__time" dateTime={r.changedAt}>
                {formatDateTime(r.changedAt)}
              </time>
              {r.changedByName && <span className="history__by"> by {r.changedByName}</span>}
            </span>
          </li>
        ))}
      </ol>
      {hidden > 0 && (
        <button type="button" className="history__more" onClick={() => setExpanded(true)}>
          Show all {revisions.length} changes
        </button>
      )}
    </>
  );
}
