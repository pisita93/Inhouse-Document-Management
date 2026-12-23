import path from 'node:path';
import { OFFICE_MIME, type OfficeExt } from '../../../shared/fileTypes.js';

/** What file-type calls the container of .doc, .xls, .ppt and password-protected files. */
const OLD_CONTAINER = 'application/x-cfb';

const PROGRAMS = { doc: 'Word', xls: 'Excel', ppt: 'PowerPoint' } as const;
type Program = keyof typeof PROGRAMS;

const isOfficeExt = (ext: string): ext is OfficeExt => Object.hasOwn(OFFICE_MIME, ext);
/** .doc and .docx belong to the same program. */
const programOf = (ext: OfficeExt): Program => ext.slice(0, 3) as Program;

function officeExt(fileName: string): OfficeExt | null {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return isOfficeExt(ext) ? ext : null;
}

/**
 * The type of an Office file, or null if it isn't one that can be stored. The contents don't
 * tell everything: old formats look alike, and a file with macros looks like one without. So
 * the name has to fit as well.
 */
export function officeType(
  detectedMime: string | undefined,
  originalName: string,
): { mime: string; ext: string } | null {
  const named = officeExt(originalName);
  if (!named) return null;
  if (detectedMime === OLD_CONTAINER) return { mime: OFFICE_MIME[named], ext: named };
  const found = (Object.keys(OFFICE_MIME) as OfficeExt[]).find(
    (ext) => OFFICE_MIME[ext] === detectedMime,
  );
  if (!found || programOf(found) !== programOf(named)) return null;
  return { mime: OFFICE_MIME[found], ext: found };
}

/** Enough of a file to see how a web page begins. */
const BEGINNING_BYTES = 4096;

function isWebPage(buf: Buffer): boolean {
  const beginning = buf
    .subarray(0, BEGINNING_BYTES)
    .toString('latin1')
    .replaceAll('\0', '') // UTF-16
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?xml[^>]*>/, '');
  return (
    /^[^<\w]*<(!doctype html|html|head|meta|title|style|body|table|div)\b/i.test(beginning) ||
    /^[^<\w]*MIME-Version:/i.test(beginning)
  );
}

/** What to do about a web page with an Office name, as some accounting programs export; else null. */
export function webPageAdvice(buf: Buffer, originalName: string): string | null {
  const named = officeExt(originalName);
  if (!named || !isWebPage(buf)) return null;
  const program = programOf(named);
  return `This .${named} file is really a web page. Open it in ${PROGRAMS[program]} and save it as .${program}x.`;
}
