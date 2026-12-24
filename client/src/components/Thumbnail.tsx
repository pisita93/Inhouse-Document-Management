import { api } from '../api.js';
import { isPreviewableImage } from '../lib/mediaTypes.js';
import { fileKindLabel, fileKindShort } from './ui/FileTypeIcon.js';
import './thumbnail.css';

interface ThumbnailProps {
  id: string;
  mimeType: string;
  originalName: string;
}

/** The kind of a file as letters. */
export function FileBadge({ mimeType }: Pick<ThumbnailProps, 'mimeType'>) {
  return (
    <span className="thumbnail thumbnail--kind" role="img" aria-label={fileKindLabel(mimeType)}>
      {fileKindShort(mimeType)}
    </span>
  );
}

export function Thumbnail({ id, mimeType, originalName }: ThumbnailProps) {
  if (isPreviewableImage(mimeType)) {
    return (
      <img
        className="thumbnail thumbnail--image"
        src={api.fileUrl(id, { inline: true })}
        alt={originalName}
        loading="lazy"
        decoding="async"
      />
    );
  }
  return <FileBadge mimeType={mimeType} />;
}
