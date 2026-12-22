import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import { tidyText } from '@shared/text.js';
import { tagsApi } from '../api.js';
import './tag-chip-input.css';

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
  /** id for the text input, so an external <label htmlFor> can name it. */
  id?: string;
  /** When false, only existing tags can be chosen (used by filters). */
  allowCreate?: boolean;
  placeholder?: string;
}

const DEBOUNCE_MS = 200;

export function TagChipInput({
  value,
  onChange,
  id,
  allowCreate = true,
  placeholder = 'Add tag…',
}: Props) {
  const [input, setInput] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listId = useId();
  const optionId = (i: number) => `${listId}-opt-${i}`;

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (input.trim().length === 0) {
      setSuggestions([]);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      try {
        const { items } = await tagsApi.list(input);
        setSuggestions(items.map((t) => t.name).filter((n) => !value.includes(n)));
        setActive(0);
      } catch {
        // A failed lookup shouldn't break the input — the user can still type a fresh tag.
        setSuggestions([]);
      }
    }, DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [input, value]);

  function addChip(name: string) {
    const normalized = tidyText(name).trim().toLowerCase();
    if (!normalized || value.includes(normalized)) return;
    onChange([...value, normalized]);
    setInput('');
    setSuggestions([]);
  }

  function removeChip(name: string) {
    onChange(value.filter((n) => n !== name));
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && suggestions.length > 0) {
      e.preventDefault();
      setActive((i) => (i + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp' && suggestions.length > 0) {
      e.preventDefault();
      setActive((i) => (i - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === 'Escape' && suggestions.length > 0) {
      e.preventDefault();
      setSuggestions([]);
    } else if (e.key === 'Enter' && input.length > 0) {
      e.preventDefault();
      const pick = suggestions[active] ?? (allowCreate ? input : undefined);
      if (pick) addChip(pick);
    } else if (e.key === 'Backspace' && input.length === 0 && value.length > 0) {
      removeChip(value[value.length - 1]!);
    }
  }

  const open = suggestions.length > 0;

  return (
    <div className="tag-chip-input">
      <div className="tag-chip-input__box">
        {value.map((name) => (
          <span key={name} className="dms-tag">
            {name}
            <button
              type="button"
              className="dms-tag__remove"
              aria-label={`Remove ${name}`}
              onClick={() => removeChip(name)}
            >
              <X size={12} aria-hidden />
            </button>
          </span>
        ))}
        <input
          id={id}
          className="tag-chip-input__input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={open ? optionId(active) : undefined}
          autoComplete="off"
        />
      </div>
      {open && (
        <ul id={listId} role="listbox" className="tag-chip-input__suggestions">
          {suggestions.map((s, i) => (
            <li
              key={s}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'is-active' : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => addChip(s)}
            >
              {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
