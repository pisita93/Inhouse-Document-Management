import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useSelection } from './useSelection.js';

const docs = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `id${from + i}`,
    documentName: `Doc ${from + i}`,
  }));
const [A, B, C] = docs(0, 3) as [
  { id: string; documentName: string },
  { id: string; documentName: string },
  { id: string; documentName: string },
];

function setup() {
  return renderHook(({ key }) => useSelection(key), { initialProps: { key: 'all' } });
}

describe('useSelection', () => {
  it('chooses and drops a document, and remembers its name', () => {
    const { result } = setup();
    act(() => result.current.toggle(A));
    act(() => result.current.toggle(B));
    expect([...result.current.chosen]).toEqual([
      [A.id, A.documentName],
      [B.id, B.documentName],
    ]);
    act(() => result.current.toggle(A));
    expect([...result.current.chosen.keys()]).toEqual([B.id]);
  });

  it('adds and removes a page, leaving other pages alone', () => {
    const { result } = setup();
    act(() => result.current.toggle(C));
    act(() => result.current.setPage([A, B], true));
    expect(result.current.chosen.size).toBe(3);
    act(() => result.current.setPage([A, B], false));
    expect([...result.current.chosen.keys()]).toEqual([C.id]);
  });

  it('is empty after the filters change, also when they change back', () => {
    const { result, rerender } = setup();
    act(() => result.current.toggle(A));
    rerender({ key: 'all' });
    expect(result.current.chosen.size).toBe(1);
    rerender({ key: 'type=invoice' });
    expect(result.current.chosen.size).toBe(0);
    rerender({ key: 'all' });
    expect(result.current.chosen.size).toBe(0);
  });

  it('stops at 100 documents', () => {
    const { result } = setup();
    act(() => result.current.setPage(docs(0, 90), true));
    expect(result.current.isFull).toBe(false);
    act(() => result.current.setPage(docs(90, 20), true));
    expect(result.current.chosen.size).toBe(100);
    expect(result.current.isFull).toBe(true);
    act(() => result.current.toggle({ id: 'one more', documentName: 'x' }));
    expect(result.current.chosen.size).toBe(100);
    act(() => result.current.toggle(A));
    expect(result.current.chosen.size).toBe(99);
  });

  it('keeps only some, or none', () => {
    const { result } = setup();
    act(() => result.current.setPage([A, B, C], true));
    act(() => result.current.keepOnly([B.id, 'unknown']));
    expect([...result.current.chosen.keys()]).toEqual([B.id]);
    act(() => result.current.clear());
    expect(result.current.chosen.size).toBe(0);
  });
});
