import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from './ui/Button.js';

interface FilterSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
}

/** The filter panel: from the bottom on a phone, at the right edge on wider screens. Esc and the backdrop close it. */
export function FilterSheet({
  open,
  onClose,
  title = 'Filters',
  children,
  footer,
}: FilterSheetProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="dms-sheet-backdrop" data-testid="sheet-backdrop" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="dms-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dms-sheet__header">
          <h2>{title}</h2>
          <Button
            ref={closeRef}
            variant="ghost"
            iconOnly
            icon={<X size={18} aria-hidden />}
            aria-label="Close filters"
            onClick={onClose}
          />
        </div>
        <div className="dms-sheet__body">{children}</div>
        {footer && <div className="dms-sheet__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
