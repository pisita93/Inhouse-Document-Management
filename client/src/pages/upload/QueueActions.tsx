import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, buttonClass } from '../../components/ui/Button.js';
import { isPending, type QueueState, type UploadQueue } from '../../hooks/useUploadQueue.js';

function summary({ items }: UploadQueue): string {
  const count = (kind: QueueState['kind']) => items.filter((i) => i.state.kind === kind).length;
  const [failed, unsure, duplicate] = [count('failed'), count('unsure'), count('duplicate')];
  return [
    `${count('done')} of ${items.length} uploaded`,
    failed > 0 ? `${failed} failed` : '',
    unsure > 0 ? `${unsure} to check` : '',
    duplicate > 0 ? `${duplicate} already stored` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

/** What to do next with the list of files, and how far it is. */
export function QueueActions({ queue }: { queue: UploadQueue }) {
  const { items, isRunning } = queue;
  const statusRef = useRef<HTMLParagraphElement>(null);
  const wasRunningRef = useRef(false);
  const [hasStarted, setHasStarted] = useState(false);

  // The button that had focus is disabled or gone. Leave focus alone if it has moved on.
  useEffect(() => {
    if (isRunning) setHasStarted(true);
    const hasStopped = wasRunningRef.current && !isRunning;
    wasRunningRef.current = isRunning;
    if (hasStopped && document.activeElement === document.body) statusRef.current?.focus();
  }, [isRunning]);

  const pending = items.filter(isPending);
  const isAllDone = items.every((i) => i.state.kind === 'done');
  const onlyFailed = pending.length > 0 && pending.every((i) => i.state.kind === 'failed');
  const count = pending.length === 1 ? '1 file' : `${pending.length} files`;

  return (
    <>
      <p ref={statusRef} role="status" tabIndex={-1} className="upload-summary">
        {hasStarted && summary(queue)}
      </p>
      <div className="upload-form__actions">
        {isRunning ? (
          <Button onClick={queue.cancel} loading={queue.isCancelling}>
            {queue.isCancelling ? 'Finishing this file' : 'Cancel upload'}
          </Button>
        ) : (
          <Link to="/" className={buttonClass(isAllDone ? 'primary' : 'outline')}>
            {hasStarted ? 'Go to Documents' : 'Cancel'}
          </Link>
        )}
        {!isRunning && isAllDone && <Button onClick={queue.clear}>Upload more files</Button>}
        {(isRunning || pending.length > 0) && (
          <Button variant="primary" type="submit" loading={isRunning}>
            {isRunning ? 'Uploading' : onlyFailed ? 'Try again' : `Upload ${count}`}
          </Button>
        )}
      </div>
    </>
  );
}
