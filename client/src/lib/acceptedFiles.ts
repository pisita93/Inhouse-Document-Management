import { OFFICE_MIME } from '@shared/fileTypes.js';

const OFFICE_EXTENSIONS = Object.keys(OFFICE_MIME).map((ext) => `.${ext}`);

export const ACCEPTED_EXTENSIONS: readonly string[] = [
  '.pdf',
  ...OFFICE_EXTENSIONS,
  '.jpg',
  '.jpeg',
  '.png',
  '.txt',
  // audio
  '.mp3',
  '.m4a',
  '.aac',
  '.wav',
  '.ogg',
  '.oga',
  '.opus',
  '.flac',
  '.aif',
  '.aiff',
  '.wma',
  '.amr',
  // video
  '.mp4',
  '.m4v',
  '.mov',
  '.webm',
  '.ogv',
  '.mpg',
  '.mpeg',
  '.avi',
  '.mkv',
  '.flv',
  '.3gp',
  '.3g2',
  '.ts',
  '.wmv',
];

// List every extension explicitly (plus wildcards for desktop). iOS greys out
// audio/video files when accept relies on bare audio/*/video/* wildcards, so the
// explicit extensions are what keep .m4a/.wav/.mov selectable there.
export const ACCEPT_ATTRIBUTE = [
  ...ACCEPTED_EXTENSIONS,
  'image/*',
  'audio/*',
  'video/*',
  'application/pdf',
  ...Object.values(OFFICE_MIME),
].join(',');

export function isAcceptedFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export const MAX_FILES = 50;

const NAMES_SHOWN = 5;
const USE_THESE = 'Use PDF, Word, Excel, PowerPoint, JPG, PNG, TXT, or an audio or video file.';

/** "a.pdf, b.pdf and 3 more", so that a message stays short. */
export function listNames(names: string[]): string {
  const more = names.length - NAMES_SHOWN;
  return names.slice(0, NAMES_SHOWN).join(', ') + (more > 0 ? ` and ${more} more` : '');
}

function refusedMessage(names: string[]): string {
  const count = names.length === 1 ? '1 file was' : `${names.length} files were`;
  return `${count} left out: ${listNames(names)}. ${USE_THESE}`;
}

function repeatedMessage(names: string[]): string {
  const count = names.length === 1 ? '1 file is' : `${names.length} files are`;
  return `${count} in the list already: ${listNames(names)}.`;
}

const isSameFile = (a: File, b: File): boolean =>
  a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

export interface FileChoice {
  files: File[];
  /** What was left out and why, ready to show. Null when every file was taken. */
  leftOut: string | null;
}

/**
 * Splits picked or dropped files into those to upload and a message about the rest.
 * `chosen` are the files picked before.
 */
export function chooseFiles(picked: File[], maxFiles: number, chosen: File[] = []): FileChoice {
  const accepted = picked.filter((f) => isAcceptedFileName(f.name));
  if (picked.length === 1 && accepted.length === 0) {
    return { files: [], leftOut: `Unsupported file type. ${USE_THESE}` };
  }
  const isChosen = (f: File) => chosen.some((c) => isSameFile(c, f));
  const fresh = accepted.filter((f) => !isChosen(f));
  const files = fresh.slice(0, maxFiles);
  const repeated = accepted.filter(isChosen).map((f) => f.name);
  const refused = picked.filter((f) => !isAcceptedFileName(f.name)).map((f) => f.name);
  const extra = fresh.length - files.length;
  const messages = [
    refused.length > 0 ? refusedMessage(refused) : '',
    repeated.length > 0 ? repeatedMessage(repeated) : '',
    extra > 0
      ? `You can upload ${MAX_FILES} files at a time, so ${extra} ${extra === 1 ? 'was' : 'were'} left out.`
      : '',
  ].filter(Boolean);
  return { files, leftOut: messages.join(' ') || null };
}

/** "Q3 invoice.final.pdf" → "Q3 invoice.final" */
export function stripExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}
