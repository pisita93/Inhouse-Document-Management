import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { Search, X } from 'lucide-react';

export const SEARCH_DEBOUNCE_MS = 250;

interface DebouncedInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
> {
  value: string;
  /** Called with the latest text once typing pauses, or immediately on Enter/clear. */
  onCommit: (value: string) => void;
  delay?: number;
  /** Adds a leading search icon and a clear button. */
  search?: boolean;
}

export function DebouncedInput({
  value,
  onCommit,
  delay = SEARCH_DEBOUNCE_MS,
  search = false,
  className,
  onKeyDown,
  ...rest
}: DebouncedInputProps) {
  const [text, setText] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;

  // Follow external changes (e.g. "Clear filters" or browser back).
  useEffect(() => setText(value), [value]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  function schedule(next: string) {
    setText(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commitRef.current(next), delay);
  }

  function commitNow(next: string) {
    if (timer.current) clearTimeout(timer.current);
    setText(next);
    commitRef.current(next);
  }

  const input = (
    <input
      {...rest}
      type={search ? 'search' : 'text'}
      className={['dms-input', search ? 'dms-search__input' : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      value={text}
      onChange={(e) => schedule(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commitNow(text);
        onKeyDown?.(e);
      }}
    />
  );

  if (!search) return input;

  return (
    <div className="dms-search">
      <Search size={16} aria-hidden className="dms-search__icon" />
      {input}
      {text && (
        <button
          type="button"
          className="dms-search__clear"
          aria-label="Clear search"
          onClick={() => commitNow('')}
        >
          <X size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}
