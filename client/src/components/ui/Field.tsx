import { cloneElement, type ReactElement, type ReactNode } from 'react';

export interface FieldProps {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  /** Adds a muted "(optional)" after the label. */
  optional?: boolean;
  className?: string;
  /** A single form control; Field wires id, aria-describedby and aria-invalid onto it. */
  children: ReactElement;
}

export function Field({
  id,
  label,
  hint,
  error,
  required,
  optional,
  className,
  children,
}: FieldProps) {
  const hintId = hint && !error ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(' ') || undefined;

  const control = cloneElement(children, {
    id,
    'aria-describedby': describedBy,
    'aria-invalid': error ? true : undefined,
  });

  return (
    <div className={['dms-field', className].filter(Boolean).join(' ')}>
      <label className="dms-field__label" htmlFor={id}>
        {label}
        {required && (
          <span className="dms-field__required" aria-hidden>
            {' '}
            *
          </span>
        )}
        {optional && <span className="dms-field__optional"> (optional)</span>}
      </label>
      {control}
      {error && (
        <p id={errorId} className="dms-field__error">
          {error}
        </p>
      )}
      {hintId && (
        <p id={hintId} className="dms-field__hint">
          {hint}
        </p>
      )}
    </div>
  );
}
