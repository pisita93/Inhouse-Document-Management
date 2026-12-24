import {
  File,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  type LucideIcon,
} from 'lucide-react';
import { OFFICE_MIME } from '@shared/fileTypes.js';

export type FileKind =
  | 'pdf'
  | 'word'
  | 'excel'
  | 'powerpoint'
  | 'image'
  | 'audio'
  | 'video'
  | 'text'
  | 'other';

const OFFICE_KINDS = new Map<string, FileKind>([
  [OFFICE_MIME.doc, 'word'],
  [OFFICE_MIME.docx, 'word'],
  [OFFICE_MIME.xls, 'excel'],
  [OFFICE_MIME.xlsx, 'excel'],
  [OFFICE_MIME.ppt, 'powerpoint'],
  [OFFICE_MIME.pptx, 'powerpoint'],
]);

export function fileKind(mime: string): FileKind {
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('text/')) return 'text';
  return OFFICE_KINDS.get(mime) ?? 'other';
}

const ICONS: Record<FileKind, LucideIcon> = {
  pdf: FileText,
  word: FileText,
  excel: FileSpreadsheet,
  powerpoint: Presentation,
  text: FileText,
  image: FileImage,
  audio: FileAudio,
  video: FileVideo,
  other: File,
};

const LABELS: Record<FileKind, string> = {
  pdf: 'PDF document',
  word: 'Word document',
  excel: 'Excel workbook',
  powerpoint: 'PowerPoint presentation',
  text: 'Text file',
  image: 'Image',
  audio: 'Audio file',
  video: 'Video file',
  other: 'File',
};

export function fileKindLabel(mime: string): string {
  return LABELS[fileKind(mime)];
}

const SHORT: Record<FileKind, string> = {
  pdf: 'PDF',
  word: 'DOC',
  excel: 'XLS',
  powerpoint: 'PPT',
  text: 'TXT',
  image: 'IMG',
  audio: 'AUD',
  video: 'VID',
  other: 'FILE',
};

/** The kind of a file in at most four letters, for its badge. */
export function fileKindShort(mime: string): string {
  return SHORT[fileKind(mime)];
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
