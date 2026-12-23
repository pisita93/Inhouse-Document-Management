export interface ZipEntry {
  name: string;
  bytes: Buffer;
  /** 0: stored without compression. */
  method: number;
}

/** Reads a ZIP of stored files the way unpacking programs do: from the list at its end. */
export function readZip(zip: Buffer): ZipEntry[] {
  const end = zip.lastIndexOf(Buffer.from('504b0506', 'hex'));
  if (end < 0) throw new Error('not a complete ZIP');
  let at = zip.readUInt32LE(end + 16);
  return Array.from({ length: zip.readUInt16LE(end + 10) }, () => {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('damaged list of files');
    const isUtf8 = (zip.readUInt16LE(at + 8) & 0x800) !== 0;
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const entry = {
      name: zip.toString(isUtf8 ? 'utf8' : 'latin1', at + 46, at + 46 + nameLength),
      bytes: zip.subarray(start, start + size),
      method: zip.readUInt16LE(at + 10),
    };
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
    return entry;
  });
}
