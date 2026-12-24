import { api } from '../api.js';
import type { DocumentDTO } from '../types.js';
import { PREVIEWABLE_IMAGE_TYPES } from '../lib/mediaTypes.js';
import { Download, ExternalLink } from 'lucide-react';
import { EmptyState } from './ui/EmptyState.js';
import { FileTypeIcon, fileKindLabel } from './ui/FileTypeIcon.js';
import { buttonClass } from './ui/Button.js';
import './document-preview.css';

const PLAYABLE_AUDIO_TYPES = new Set([
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'audio/ogg',
  'audio/x-flac',
]);

const PLAYABLE_VIDEO_TYPES = new Set([
  'video/mp4',
  'video/x-m4v',
  'video/quicktime',
  'video/webm',
  'video/ogg',
]);

interface Props {
  doc: DocumentDTO;
  /** Appended to the file URL so a replaced file isn't served from cache. */
  cacheKey?: string | number;
}

export function DocumentPreview({ doc, cacheKey }: Props) {
  const base = api.fileUrl(doc.id, { inline: true });
  const inlineSrc = cacheKey == null ? base : `${base}&v=${encodeURIComponent(String(cacheKey))}`;

  if (PREVIEWABLE_IMAGE_TYPES.has(doc.mimeType)) {
    return (
      <div className="document-preview document-preview--image">
        <img src={inlineSrc} alt={doc.originalName} />
      </div>
    );
  }

  if (doc.mimeType === 'application/pdf') {
    const openPdf = (
      <a
        href={inlineSrc}
        target="_blank"
        rel="noreferrer"
        className={buttonClass('secondary', 'md', false, 'document-preview__open')}
      >
        <ExternalLink size={16} aria-hidden />
        Open PDF
      </a>
    );
    // Many phones have no PDF viewer inside a page and would show an empty box.
    if (navigator.pdfViewerEnabled === false) {
      return (
        <div className="document-preview document-preview--fallback">
          <EmptyState
            icon={<FileTypeIcon mimeType={doc.mimeType} size={32} />}
            title="This browser can't show a PDF here"
            action={openPdf}
          />
        </div>
      );
    }
    return (
      <div className="document-preview document-preview--pdf">
        {openPdf}
        <iframe src={inlineSrc} title={doc.originalName || 'PDF preview'} />
      </div>
    );
  }

  if (PLAYABLE_AUDIO_TYPES.has(doc.mimeType)) {
    return (
      <div className="document-preview document-preview--audio">
        <audio controls src={inlineSrc}>
          {doc.originalName}
        </audio>
      </div>
    );
  }

  if (PLAYABLE_VIDEO_TYPES.has(doc.mimeType)) {
    return (
      <div className="document-preview document-preview--video">
        <video controls src={inlineSrc} />
      </div>
    );
  }

  return (
    <div className="document-preview document-preview--fallback">
      <EmptyState
        icon={<FileTypeIcon mimeType={doc.mimeType} size={32} />}
        title="No preview for this file type"
        action={
          <a href={api.fileUrl(doc.id)} className={buttonClass('secondary')}>
            <Download size={16} aria-hidden />
            Download {doc.originalName || 'file'}
          </a>
        }
      >
        {fileKindLabel(doc.mimeType)} · open it in another app after downloading.
      </EmptyState>
    </div>
  );
}
