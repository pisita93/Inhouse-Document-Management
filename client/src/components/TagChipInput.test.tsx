import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { TagDTO } from '../types.js';
import { TagChipInput } from './TagChipInput.js';
import { tagsApi } from '../api.js';

vi.mock('../api.js', () => ({
  tagsApi: {
    list: vi.fn(),
  },
}));

const mockApi = vi.mocked(tagsApi);

function tag(name: string): TagDTO {
  return { id: name, name, createdAt: '2026-01-01' };
}

interface HarnessProps {
  initial?: string[];
  onChangeSpy?: (next: string[]) => void;
}

function Harness({ initial = [], onChangeSpy }: HarnessProps) {
  const [value, setValue] = useState<string[]>(initial);
  return (
    <TagChipInput
      value={value}
      onChange={(next) => {
        setValue(next);
        onChangeSpy?.(next);
      }}
    />
  );
}

describe('TagChipInput', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi.list.mockResolvedValue({ items: [] });
  });

  it('renders with empty value and no chips', () => {
    render(<Harness />);
    expect(screen.getByPlaceholderText('Add tag…')).toBeTruthy();
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('debounces a fetch to the tags API as the user types', async () => {
    render(<Harness />);
    fireEvent.change(screen.getByPlaceholderText('Add tag…'), { target: { value: 'fin' } });
    await waitFor(() => expect(mockApi.list).toHaveBeenCalledWith('fin'));
  });

  it('Enter adds the first suggestion as a chip', async () => {
    mockApi.list.mockResolvedValue({ items: [tag('finance')] });
    const onChangeSpy = vi.fn();
    render(<Harness onChangeSpy={onChangeSpy} />);
    const input = screen.getByPlaceholderText('Add tag…');
    fireEvent.change(input, { target: { value: 'fin' } });
    await screen.findByRole('option');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onChangeSpy).toHaveBeenCalledWith(['finance']));
    expect(screen.getByText('finance')).toBeTruthy();
  });

  it('Enter adds a free-typed value when there is no suggestion', async () => {
    const onChangeSpy = vi.fn();
    render(<Harness onChangeSpy={onChangeSpy} />);
    const input = screen.getByPlaceholderText('Add tag…');
    fireEvent.change(input, { target: { value: 'newtag' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onChangeSpy).toHaveBeenCalledWith(['newtag']));
  });

  it('normalizes a free-typed chip to trimmed lowercase', async () => {
    const onChangeSpy = vi.fn();
    render(<Harness onChangeSpy={onChangeSpy} />);
    const input = screen.getByPlaceholderText('Add tag…');
    fireEvent.change(input, { target: { value: '  Finance  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onChangeSpy).toHaveBeenCalledWith(['finance']));
  });

  it('adds a Thai tag, and not a second one that looks the same', async () => {
    const onChangeSpy = vi.fn();
    render(<Harness initial={['ค่าน้ำ']} onChangeSpy={onChangeSpy} />);
    const input = screen.getByPlaceholderText('Add tag…');
    fireEvent.change(input, { target: { value: 'ค่าน\u0E49\u0E4D\u0E32\u200B' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChangeSpy).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'ประกันภัย' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onChangeSpy).toHaveBeenCalledWith(['ค่าน้ำ', 'ประกันภัย']));
  });

  it('Backspace on an empty input removes the last chip', async () => {
    const onChangeSpy = vi.fn();
    render(<Harness initial={['finance', 'hr']} onChangeSpy={onChangeSpy} />);
    const input = screen.getByPlaceholderText('Add tag…');
    fireEvent.keyDown(input, { key: 'Backspace' });
    await waitFor(() => expect(onChangeSpy).toHaveBeenCalledWith(['finance']));
  });

  it('clicking × on a chip removes it', async () => {
    const onChangeSpy = vi.fn();
    render(<Harness initial={['finance']} onChangeSpy={onChangeSpy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove finance' }));
    await waitFor(() => expect(onChangeSpy).toHaveBeenCalledWith([]));
    expect(screen.queryByText('finance')).toBeNull();
  });

  it('does not add a duplicate chip', async () => {
    const onChangeSpy = vi.fn();
    render(<Harness initial={['finance']} onChangeSpy={onChangeSpy} />);
    const input = screen.getByPlaceholderText('Add tag…');
    fireEvent.change(input, { target: { value: 'finance' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it('survives a failing suggestion fetch — input stays usable, no suggestions', async () => {
    mockApi.list.mockRejectedValue(new Error('network down'));
    render(<Harness />);
    const input = screen.getByPlaceholderText('Add tag…');
    fireEvent.change(input, { target: { value: 'fin' } });
    await waitFor(() => expect(mockApi.list).toHaveBeenCalledWith('fin'));
    expect(screen.queryByRole('option')).toBeNull();
    expect((input as HTMLInputElement).value).toBe('fin');
  });
});

describe('TagChipInput keyboard and filter mode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('exposes combobox semantics and moves the active option with arrows', async () => {
    mockApi.list.mockResolvedValue({ items: [tag('finance'), tag('fines')] });
    const onChangeSpy = vi.fn();
    render(<Harness onChangeSpy={onChangeSpy} />);
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'fin' } });
    await screen.findAllByRole('option');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option')[1]!.getAttribute('aria-selected')).toBe('true');
    expect(input.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[1]!.id);
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(screen.getAllByRole('option')[1]!.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(onChangeSpy).toHaveBeenCalledWith(['fines']));
  });

  it('Escape closes the suggestions', async () => {
    mockApi.list.mockResolvedValue({ items: [tag('finance')] });
    render(<Harness />);
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'fin' } });
    await screen.findByRole('option');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByRole('option')).toBeNull();
  });

  it('takes what was typed when the field is left, only if asked to', () => {
    const onChange = vi.fn();
    const { rerender } = render(<TagChipInput value={[]} onChange={onChange} id="t" />);
    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'Paid' } });
    fireEvent.blur(input);
    expect(onChange).not.toHaveBeenCalled();
    rerender(<TagChipInput value={[]} onChange={onChange} id="t" addOnBlur />);
    fireEvent.blur(input);
    expect(onChange).toHaveBeenCalledWith(['paid']);
  });

  it('clicking a suggestion adds it', async () => {
    mockApi.list.mockResolvedValue({ items: [tag('finance')] });
    const onChangeSpy = vi.fn();
    render(<Harness onChangeSpy={onChangeSpy} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'fin' } });
    fireEvent.click(await screen.findByRole('option'));
    await waitFor(() => expect(onChangeSpy).toHaveBeenCalledWith(['finance']));
  });

  it('does not create free-typed tags when allowCreate is false', async () => {
    mockApi.list.mockResolvedValue({ items: [] });
    const onChange = vi.fn();
    render(<TagChipInput value={[]} onChange={onChange} allowCreate={false} id="t" />);
    const input = screen.getByRole('combobox');
    expect(input.id).toBe('t');
    fireEvent.change(input, { target: { value: 'nope' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  });
});
