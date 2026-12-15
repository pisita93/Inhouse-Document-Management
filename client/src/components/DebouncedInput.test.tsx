import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { DebouncedInput } from './DebouncedInput.js';

describe('DebouncedInput', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('commits once typing pauses', () => {
    const onCommit = vi.fn();
    render(<DebouncedInput aria-label="q" value="" onCommit={onCommit} delay={250} />);
    const input = screen.getByLabelText('q');
    fireEvent.change(input, { target: { value: 'b' } });
    fireEvent.change(input, { target: { value: 'be' } });
    act(() => vi.advanceTimersByTime(249));
    expect(onCommit).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith('be');
  });

  it('commits immediately on Enter', () => {
    const onCommit = vi.fn();
    render(<DebouncedInput aria-label="q" value="" onCommit={onCommit} />);
    const input = screen.getByLabelText('q');
    fireEvent.change(input, { target: { value: 'x' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledWith('x');
    act(() => vi.runAllTimers());
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('follows external value changes', () => {
    const { rerender } = render(<DebouncedInput aria-label="q" value="a" onCommit={() => {}} />);
    rerender(<DebouncedInput aria-label="q" value="" onCommit={() => {}} />);
    expect((screen.getByLabelText('q') as HTMLInputElement).value).toBe('');
  });

  it('search mode shows a clear button that commits an empty value', () => {
    const onCommit = vi.fn();
    render(<DebouncedInput aria-label="q" value="abc" onCommit={onCommit} search />);
    expect((screen.getByLabelText('q') as HTMLInputElement).type).toBe('search');
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onCommit).toHaveBeenCalledWith('');
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  });
});
