import { createHash } from 'node:crypto';
import { setImmediate as nextTurn } from 'node:timers/promises';

const HASH_CHUNK_BYTES = 64 * 1024 * 1024;

/**
 * SHA-256 (hex) of an uploaded file. Goes in chunks, because Node refuses more than 2 GB in one
 * call, and lets other requests have a turn after each chunk.
 */
export async function hashBuffer(bytes: Buffer, chunkBytes = HASH_CHUNK_BYTES): Promise<string> {
  const hash = createHash('sha256');
  for (let start = 0; start < bytes.length; start += chunkBytes) {
    hash.update(bytes.subarray(start, start + chunkBytes));
    await nextTurn();
  }
  return hash.digest('hex');
}

/** SHA-256 (hex) of a stored file. Rejects when it can't be read. */
export async function hashStream(stream: NodeJS.ReadableStream): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}
