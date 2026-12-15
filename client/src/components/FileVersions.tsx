import { useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../api.js';
import { FileTypeIcon } from './ui/FileTypeIcon.js';
import { formatBytes, formatDateTime } from '../lib/format.js';
import type { FileVersionDTO } from '../types.js';
import './file-versions.css';

const PREVIEW_COUNT = 5;

interface FileVersionsProps {
  documentId: string;
  /** Newest first, as GET /api/documents/:id/versions returns them. */
  versions: FileVersionDTO[];
}

/** Every file a document has had. Hidden while there is only one: a list of one is noise. */
export function FileVersions({ documentId, versions }: FileVersionsProps) {
  const [expanded, setExpanded] = useState(false);
  if (versions.length < 2) return null;

  const visible = expanded ? versions : versions.slice(0, PREVIEW_COUNT);
  const hidden = versions.length - visible.length;

  return (
    <section className="dms-card dms-card__section" aria-labelledby="versions-heading">
      <h2 id="versions-heading" className="dms-section-title">
        Versions
      </h2>
      <ul className="versions">
        {visible.map((v) => (
          <li key={v.versionNo} className="versions__row">
            <span className="dms-mono versions__no">v{v.versionNo}</span>
            <FileTypeIcon mimeType={v.mimeType} size={18} />
            <span className="versions__main">
              <span className="versions__name" title={v.originalName}>
                {v.originalName}
              </span>
              <span className="dms-muted versions__meta">
                <span className="dms-mono">{formatBytes(v.sizeBytes)}</span> ·{' '}
                <time dateTime={v.uploadedAt}>{formatDateTime(v.uploadedAt)}</time>
              </span>
            </span>
            {v.isCurrent && <span className="dms-chip">Current</span>}
            <a
              className="dms-btn dms-btn--ghost dms-btn--icon versions__download"
              href={
                v.isCurrent ? api.fileUrl(documentId) : api.versionFileUrl(documentId, v.versionNo)
              }
              aria-label={`Download version ${v.versionNo} (${v.originalName})`}
              title={`Download version ${v.versionNo}`}
            >
              <Download size={16} aria-hidden />
            </a>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" className="history__more" onClick={() => setExpanded(true)}>
          Show all {versions.length} versions
        </button>
      )}
    </section>
  );
}
