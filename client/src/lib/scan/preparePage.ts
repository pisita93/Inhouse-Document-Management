/** Sharp enough for A4 on paper, at about 0.5 to 1 MB a page. */
const MAX_SIDE = 2400;
const JPEG_QUALITY = 0.8;

export interface ScanPage {
  key: string;
  /** JPEG, already upright and made smaller. */
  image: Blob;
  width: number;
  height: number;
  /** Quarter turns to the right, chosen by the user. */
  turns: 0 | 1 | 2 | 3;
}

export class UnreadablePhotoError extends Error {
  constructor(readonly fileName: string) {
    super(`${fileName} can't be read as a photo.`);
    this.name = 'UnreadablePhotoError';
  }
}

/** The size of a picture whose long side is at most `max`. Never larger than it was. */
export function fitWithin(
  width: number,
  height: number,
  max: number,
): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  const fit = (side: number) => Math.max(1, Math.round(side * scale));
  return { width: fit(width), height: fit(height) };
}

async function toJpeg(photo: ImageBitmap, width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas');
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff'; // a JPEG shows see-through parts as black
  context.fillRect(0, 0, width, height);
  context.drawImage(photo, 0, 0, width, height);
  const image = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, 'image/jpeg', JPEG_QUALITY),
  );
  canvas.width = 0; // iPhones only have so much memory for canvases, and free it late
  if (!image) throw new Error('No picture');
  return image;
}

/** Makes a photo smaller and upright. Throws UnreadablePhotoError, whatever went wrong. */
export async function preparePage(photo: File): Promise<Omit<ScanPage, 'key' | 'turns'>> {
  let bitmap: ImageBitmap | null = null;
  try {
    // Phones store a photo as the sensor saw it, and separately how the phone was held.
    bitmap = await createImageBitmap(photo, { imageOrientation: 'from-image' });
    const { width, height } = fitWithin(bitmap.width, bitmap.height, MAX_SIDE);
    return { image: await toJpeg(bitmap, width, height), width, height };
  } catch {
    throw new UnreadablePhotoError(photo.name);
  } finally {
    bitmap?.close(); // about 50 MB each
  }
}
