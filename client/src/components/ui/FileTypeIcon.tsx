import { File, FileAudio, FileImage, FileText, FileVideo, type LucideIcon } from 'lucide-react';

export type FileKind = 'pdf' | 'image' | 'audio' | 'video' | 'text' | 'other';

export function fileKind(mime: string): FileKind {
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('text/')) return 'text';
  return 'other';
}

const ICONS: Record<FileKind, LucideIcon> = {
  pdf: FileText,
  text: FileText,
  image: FileImage,
  audio: FileAudio,
  video: FileVideo,
  other: File,
};

const LABELS: Record<FileKind, string> = {
  pdf: 'PDF document',
  text: 'Text file',
  image: 'Image',
  audio: 'Audio file',
  video: 'Video file',
  other: 'File',
};

export function fileKindLabel(mime: string): string {
  return LABELS[fileKind(mime)];
}

interface FileTypeIconProps {
  mimeType: string;
  size?: number;
  /** When set, the icon is announced with this label; otherwise it is decorative. */
  label?: string;
}

export function FileTypeIcon({ mimeType, size = 20, label }: FileTypeIconProps) {
  const Icon = ICONS[fileKind(mimeType)];
  return (
    <Icon
      size={size}
      strokeWidth={1.75}
      className={`dms-file-icon dms-file-icon--${fileKind(mimeType)}`}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? 'img' : undefined}
    />
  );
}
