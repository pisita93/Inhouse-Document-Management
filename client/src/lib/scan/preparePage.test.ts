import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fitWithin, preparePage, UnreadablePhotoError } from './preparePage.js';

describe('fitWithin', () => {
  it('makes a large photo smaller and keeps its shape', () => {
    expect(fitWithin(4032, 3024, 2400)).toEqual({ width: 2400, height: 1800 });
    expect(fitWithin(3024, 4032, 2400)).toEqual({ width: 1800, height: 2400 });
  });

  it('never makes a photo larger', () => {
    expect(fitWithin(800, 600, 2400)).toEqual({ width: 800, height: 600 });
  });

  it('keeps at least one pixel of a very thin picture', () => {
    expect(fitWithin(10_000, 1, 2400)).toEqual({ width: 2400, height: 1 });
  });
});

// jsdom has neither photos nor a canvas; e2e/scan.spec.ts does this with real ones.
describe('preparePage', () => {
  const photo = new File(['x'], 'IMG_1.jpg', { type: 'image/jpeg' });
  const jpeg = new Blob(['smaller'], { type: 'image/jpeg' });
  const context = { fillRect: vi.fn(), drawImage: vi.fn() };
  const bitmap = { width: 4032, height: 3024, close: vi.fn() };
  const readPhoto = vi.fn();
  let encoded: Blob | null;

  beforeEach(() => {
    encoded = jpeg;
    readPhoto.mockReset().mockResolvedValue(bitmap);
    vi.stubGlobal('createImageBitmap', readPhoto);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(encoded));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it('gives a smaller JPEG, turned the way the phone was held', async () => {
    expect(await preparePage(photo)).toMatchObject({ image: jpeg, width: 2400, height: 1800 });
    expect(readPhoto).toHaveBeenCalledWith(photo, { imageOrientation: 'from-image' });
    expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 2400, 1800);
  });

  it('makes a small picture too, because 30 large ones on one page are too much for a phone', async () => {
    expect((await preparePage(photo)).preview).toBe(jpeg);
    expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 320, 240);
  });

  it('lets go of the full-size photo, also when it fails', async () => {
    await preparePage(photo);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    encoded = null;
    await expect(preparePage(photo)).rejects.toThrow(UnreadablePhotoError);
    expect(bitmap.close).toHaveBeenCalledTimes(2);
  });

  it('names a file that is not a photo', async () => {
    readPhoto.mockRejectedValue(new DOMException('no', 'InvalidStateError'));
    const failure = await preparePage(new File(['x'], 'notes.txt')).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(UnreadablePhotoError);
    expect((failure as UnreadablePhotoError).fileName).toBe('notes.txt');
  });
});
