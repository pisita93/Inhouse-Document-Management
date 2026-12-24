import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { preparePage, UnreadablePhotoError } from '../lib/scan/preparePage.js';
import { MAX_PAGES, useScanPages } from './useScanPages.js';

vi.mock('../lib/scan/preparePage.js', async (original) => ({
  ...(await original<object>()),
  preparePage: vi.fn(),
}));
const read = vi.mocked(preparePage);

const photo = (name: string) => new File([name], name, { type: 'image/jpeg' });
const photos = (count: number) => Array.from({ length: count }, (_, i) => photo(`${i + 1}.jpg`));

async function setup(...names: string[]) {
  const { result, unmount } = renderHook(() => useScanPages());
  // Here the picture of a page is the photo itself.
  const order = () => result.current.pages.map((p) => (p.image as File).name);
  const add = async (files: File[]) => {
    act(() => result.current.addPhotos(files));
    await waitFor(() => expect(result.current.waiting).toBe(0));
  };
  if (names.length > 0) await add(names.map(photo));
  const key = (index: number) => result.current.pages[index]!.key;
  return { result, unmount, order, add, key };
}

describe('useScanPages', () => {
  beforeEach(() => {
    read.mockReset();
    read.mockImplementation(async (file) => {
      if (!file.name.endsWith('.jpg')) throw new UnreadablePhotoError(file.name);
      return { image: file, preview: file, width: 4, height: 3 };
    });
  });

  it('adds photos in the order they were chosen', async () => {
    const { result, order, add } = await setup('a.jpg', 'b.jpg');
    await add([photo('c.jpg')]);
    expect(order()).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
    expect(new Set(result.current.pages.map((p) => p.key)).size).toBe(3);
    expect(result.current.pages.map((p) => p.turns)).toEqual([0, 0, 0]);
  });

  it('reads one photo at a time, also when more are added meanwhile', async () => {
    let reading = 0;
    let most = 0;
    read.mockImplementation(async (file) => {
      most = Math.max(most, (reading += 1));
      // The first takes longest, and would come last if they were read together.
      await new Promise((r) => setTimeout(r, file.name === 'a.jpg' ? 20 : 1));
      reading -= 1;
      return { image: file, preview: file, width: 4, height: 3 };
    });
    const { result, order } = await setup();
    act(() => result.current.addPhotos([photo('a.jpg'), photo('b.jpg')]));
    act(() => result.current.addPhotos([photo('c.jpg')]));
    expect(result.current.waiting).toBe(3);
    await waitFor(() => expect(result.current.waiting).toBe(0));
    expect(order()).toEqual(['a.jpg', 'b.jpg', 'c.jpg']);
    expect(most).toBe(1);
  });

  it('turns a page to the right, and back upright after four', async () => {
    const { result, key } = await setup('a.jpg', 'b.jpg');
    act(() => result.current.turn(key(1)));
    expect(result.current.pages.map((p) => p.turns)).toEqual([0, 1]);
    for (let i = 0; i < 3; i += 1) act(() => result.current.turn(key(1)));
    expect(result.current.pages.map((p) => p.turns)).toEqual([0, 0]);
  });

  it('moves and removes pages', async () => {
    const { result, order, key } = await setup('a.jpg', 'b.jpg', 'c.jpg');
    act(() => result.current.move(key(2), -1));
    expect(order()).toEqual(['a.jpg', 'c.jpg', 'b.jpg']);
    act(() => result.current.move(key(0), 1));
    expect(order()).toEqual(['c.jpg', 'a.jpg', 'b.jpg']);
    act(() => result.current.move(key(0), -1)); // already first
    act(() => result.current.remove(key(1)));
    expect(order()).toEqual(['c.jpg', 'b.jpg']);
  });

  it('names photos it cannot read and keeps the others', async () => {
    const { result, order, add } = await setup('a.jpg', 'x.heic', 'b.jpg');
    expect(order()).toEqual(['a.jpg', 'b.jpg']);
    expect(result.current.problem).toBe("x.heic can't be read as a photo.");
    await add([photo('y.txt'), photo('z.txt')]);
    expect(result.current.problem).toBe("y.txt, z.txt can't be read as photos.");
    await add([photo('c.jpg')]);
    expect(result.current.problem).toBeNull();
  });

  it('takes 30 pages and says how many were left out', async () => {
    const { result, add, key } = await setup();
    await add(photos(MAX_PAGES + 2));
    expect(result.current.pages).toHaveLength(30);
    expect(result.current.isFull).toBe(true);
    expect(result.current.problem).toBe('A scan can have 30 pages, so 2 photos were left out.');
    act(() => result.current.remove(key(0)));
    expect(result.current.isFull).toBe(false);
  });

  it('counts photos that are still being read towards the 30', async () => {
    const { result } = await setup();
    act(() => result.current.addPhotos(photos(29)));
    act(() => result.current.addPhotos(photos(2)));
    await waitFor(() => expect(result.current.waiting).toBe(0));
    expect(result.current.pages).toHaveLength(30);
  });

  it('forgets photos that are still being read when it is cleared', async () => {
    let finish = () => {};
    read.mockImplementationOnce(
      (file) =>
        new Promise((done) => {
          finish = () => done({ image: file, preview: file, width: 4, height: 3 });
        }),
    );
    const { result, order, add } = await setup();
    act(() => result.current.addPhotos([photo('a.jpg'), photo('b.jpg')]));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    act(() => result.current.clear());
    expect(result.current.waiting).toBe(0);
    finish();
    await add([photo('c.jpg')]);
    expect(order()).toEqual(['c.jpg']);
    expect(read.mock.calls.map(([file]) => file.name)).toEqual(['a.jpg', 'c.jpg']);
  });
});
