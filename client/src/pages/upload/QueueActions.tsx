import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Button, buttonClass } from '../../components/ui/Button.js';
import { isPending, type UploadQueue } from '../../hooks/useUploadQueue.js';

function summary({ items }: UploadQueue): string {
  const done = items.filter((i) => i.state.kind === 'done').length;
  const failed = items.filter((i) => i.state.kind === 'failed').length;
  return `${done} of ${items.length} uploaded${failed > 0 ? `, ${failed} failed` : ''}`;
}

/** What to do next with the list of files, and how far it is. */
export function QueueActions({ queue }: { queue: UploadQueue }) {
  const { items, isRunning } = queue;
  const statusRef = useRef<HTMLParagraphElement>(null);
  const wasRunningRef = useRef(false);

  // The button that had focus is disabled or gone. Leave focus alone if it has moved on.
  useEffect(() => {
    const hasStopped = wasRunningRef.current && !isRunning;
    wasRunningRef.current = isRunning;
    if (hasStopped && document.activeElement === document.body) statusRef.current?.focus();
  }, [isRunning]);

  const pending = items.filter(isPending);
  const hasStarted = isRunning || items.some((i) => i.state.kind !== 'waiting');
  const onlyFailed = pending.length > 0 && pending.every((i) => i.state.kind === 'failed');
  const count = pending.length === 1 ? '1 file' : `${pending.length} files`;

  return (
    <>
      <p ref={statusRef} role="status" tabIndex={-1} className="upload-summary">
        {hasStarted && summary(queue)}
      </p>
      <div className="upload-form__actions">
        {isRunning ? (
          <Button onClick={queue.cancel}>Cancel upload</Button>
        ) : (
          <Link
            to="/"
            className={buttonClass(hasStarted && pending.length === 0 ? 'primary' : 'ghost')}
          >
            {hasStarted ? 'Go to Documents' : 'Cancel'}
          </Link>
        )}
        {!isRunning && pending.length === 0 && (
          <Button onClick={queue.clear}>Upload more files</Button>
        )}
        {(isRunning || pending.length > 0) && (
          <Button variant="primary" type="submit" loading={isRunning}>
            {isRunning ? 'Uploading' : onlyFailed ? 'Try again' : `Upload ${count}`}
          </Button>
        )}
      </div>
    </>
  );
}
