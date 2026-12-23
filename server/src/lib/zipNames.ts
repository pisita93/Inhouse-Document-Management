const MAX_NAME_LENGTH = 150;
/** Not allowed in file names on Windows; the two slashes also mean folders. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;
/** Windows keeps these names for devices, with or without an ending. */
const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

const trimName = (name: string): string => name.trim().replace(/[. ]+$/, '');

function fileNameOf(documentName: string): string {
  const allowed = trimName(documentName.normalize('NFC').replace(FORBIDDEN, '_'));
  const cut = trimName([...allowed].slice(0, MAX_NAME_LENGTH).join(''));
  if (!cut) return 'Document';
  return DEVICE.test(cut) ? `_${cut}` : cut;
}

/** File names for a ZIP, in the same order: after the documents, safe on every system, no two alike. */
export function zipNames(docs: Array<{ documentName: string; ext: string }>): string[] {
  const taken = new Set<string>();
  return docs.map(({ documentName, ext }) => {
    const base = fileNameOf(documentName);
    let name = `${base}.${ext}`;
    // Windows and macOS don't tell capitals apart.
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} (${n}).${ext}`;
    taken.add(name.toLowerCase());
    return name;
  });
}
