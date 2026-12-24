import { CategoryName } from '../../components/CategoryName.js';
import { TypeChip } from '../../components/TypeChip.js';
import { fileKindLabel } from '../../components/ui/FileTypeIcon.js';
import { formatBytes, formatDate, formatDateTime, formatMoney } from '../../lib/format.js';
import type { DocumentDTO } from '../../types.js';

interface MetadataListProps {
  doc: DocumentDTO;
  typeLabel: string;
  /** Current file version; shown as "v3 ·" once there is more than one. */
  versionNo?: number;
}

export function MetadataList({ doc, typeLabel, versionNo = 1 }: MetadataListProps) {
  return (
    <dl className="dms-dl">
      {doc.amount != null && (
        <>
          <dt className="detail-key">Amount</dt>
          <dd className="detail-key dms-mono">{formatMoney(doc.amount, doc.currency)}</dd>
        </>
      )}
      {doc.invoiceDate != null && (
        <>
          <dt className="detail-key">Invoice date</dt>
          <dd className="detail-key dms-mono">{formatDate(doc.invoiceDate)}</dd>
        </>
      )}

      <dt>Type</dt>
      <dd>
        <TypeChip type={doc.type} label={typeLabel} />
      </dd>

      <dt>Category</dt>
      <dd className={doc.category ? undefined : 'dms-muted'}>
        {doc.category ? <CategoryName category={doc.category} /> : 'None'}
      </dd>

      <dt>Tags</dt>
      <dd>
        {doc.tags.length > 0 ? (
          <span className="detail-tags">
            {doc.tags.map((t) => (
              <span key={t.id} className="dms-tag">
                {t.name}
              </span>
            ))}
          </span>
        ) : (
          <span className="dms-muted">None</span>
        )}
      </dd>

      {doc.shortNote && (
        <>
          <dt>Short note</dt>
          <dd>{doc.shortNote}</dd>
        </>
      )}
      {doc.note && (
        <>
          <dt>Note</dt>
          <dd className="detail-note">{doc.note}</dd>
        </>
      )}

      {/* The day of the upload, unless it was set to another one. */}
      {formatDate(doc.documentDate) !== formatDate(doc.createdAt) && (
        <>
          <dt>Document date</dt>
          <dd className="dms-mono">{formatDate(doc.documentDate)}</dd>
        </>
      )}

      <dt>File</dt>
      <dd>
        <span className="detail-file-name">
          {versionNo > 1 && <span className="dms-mono dms-muted">v{versionNo} · </span>}
          {doc.originalName}
        </span>
        <span className="dms-muted detail-file-meta">
          {fileKindLabel(doc.mimeType)} ·{' '}
          <span className="dms-mono">{formatBytes(doc.sizeBytes)}</span>
        </span>
      </dd>

      <dt>Uploaded</dt>
      <dd className="dms-mono">{formatDateTime(doc.createdAt)}</dd>
    </dl>
  );
}
