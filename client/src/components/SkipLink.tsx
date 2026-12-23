import type { MouseEvent } from 'react';

const CONTENT_ID = 'main';

/** Lets keyboard users pass the navigation. */
export function SkipLink() {
  function onClick(e: MouseEvent) {
    // Going to #main would add a step to the history, which the leave guard takes for Back.
    e.preventDefault();
    document.getElementById(CONTENT_ID)?.focus();
  }
  return (
    <a href={`#${CONTENT_ID}`} className="dms-skip-link" onClick={onClick}>
      Skip to content
    </a>
  );
}
