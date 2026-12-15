export const ACCEPTED_EXTENSIONS = [
  '.pdf',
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
] as const;

// List every extension explicitly (plus wildcards for desktop). iOS greys out
// audio/video files when accept relies on bare audio/*/video/* wildcards, so the
// explicit extensions are what keep .m4a/.wav/.mov selectable there.
export const ACCEPT_ATTRIBUTE = [
  ...ACCEPTED_EXTENSIONS,
  'image/*',
  'audio/*',
  'video/*',
  'application/pdf',
].join(',');

export function isAcceptedFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** "Q3 invoice.final.pdf" → "Q3 invoice.final" */
export function stripExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}
