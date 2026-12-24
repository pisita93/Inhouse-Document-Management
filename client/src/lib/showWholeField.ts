import type { FocusEvent } from 'react';

/** For a form's onFocus. A browser is content when part of a field shows, but `.dms-form-actions` covers the rest. */
export function showWholeField({ target }: FocusEvent<HTMLElement>): void {
  if (target.matches('input, select, textarea')) target.scrollIntoView?.({ block: 'nearest' });
}
