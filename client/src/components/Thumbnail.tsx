import { api } from '../api.js';
import { isPreviewableImage } from '../lib/mediaTypes.js';
import { FileTypeIcon, fileKindLabel } from './ui/FileTypeIcon.js';
import './thumbnail.css';

interface ThumbnailProps {
  id: string;
  mimeType: string;
  originalName: string;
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
  return (
    <span className="thumbnail thumbnail--icon">
      <FileTypeIcon mimeType={mimeType} size={20} label={fileKindLabel(mimeType)} />
    </span>
  );
}
