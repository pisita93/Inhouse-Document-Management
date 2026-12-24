import { useCallback, useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button.js';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

const FIELD =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])';
const FOCUSABLE = `button:not([disabled]):not([hidden]), [href], ${FIELD}, [tabindex]:not([tabindex="-1"])`;

/** The keyboard stops only at the chosen one of a group of radio buttons. */
const isStop = (el: Element) => !el.matches('[type="radio"]') || el.matches(':checked');

/**
 * Modal confirmation. Focus starts on the first field, or on Cancel (the safe
 * choice) when there is none. It stays inside while busy, Tab is trapped, Esc
 * cancels, and focus returns to the opener on close.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  error,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const bodyId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const wasBusyRef = useRef(false);

  const focusStart = useCallback(() => {
    const fields = panelRef.current?.querySelectorAll<HTMLElement>(FIELD) ?? [];
    const field = Array.from(fields).find(isStop);
    (field ?? cancelRef.current)?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    focusStart();
    return () => opener?.focus?.();
  }, [open, focusStart]);

  useEffect(() => {
    const panel = panelRef.current;
    const wasBusy = wasBusyRef.current;
    wasBusyRef.current = open && busy;
    if (!open || !panel) return;
    const active = document.activeElement;
    const isInside = panel.contains(active);
    if (busy) {
      // A disabled button drops focus, and Esc and the Tab trap stop with it.
      if (!isInside || active?.matches(':disabled')) panel.focus();
    } else if (wasBusy && !(isInside && active?.matches(FIELD))) {
      focusStart();
    }
  }, [open, busy, focusStart]);

  if (!open) return null;

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (!busy) onCancel();
      return;
    }
    if (e.key !== 'Tab' || !panelRef.current) return;
    const nodes = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      isStop,
    );
    if (nodes.length === 0) {
      e.preventDefault();
      return;
    }
    const first = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    // The panel itself holds focus while busy and is not one of the stops.
    const active = document.activeElement as HTMLElement;
    const isOffPath = !nodes.includes(active);
    if (e.shiftKey && (isOffPath || active === first)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (isOffPath || active === last)) {
      e.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div className="dms-overlay" onKeyDown={onKeyDown}>
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={children ? bodyId : undefined}
        tabIndex={-1}
        className="dms-dialog"
      >
        <h2 id={titleId} className="dms-dialog__title">
          {title}
        </h2>
        {children && (
          <div id={bodyId} className="dms-dialog__body">
            {children}
          </div>
        )}
        {error && (
          <p role="alert" className="dms-alert dms-alert--danger">
            {error}
          </p>
        )}
        <div className="dms-dialog__actions">
          <Button ref={cancelRef} variant="outline" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
