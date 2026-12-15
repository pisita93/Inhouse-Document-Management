import type { UploadProgress as Progress } from '../lib/xhrUpload.js';
import { formatBytes } from '../lib/format.js';
import { Button } from './ui/Button.js';

interface UploadProgressProps {
  fileName: string;
  progress: Progress | null;
  onCancel: () => void;
}

export function UploadProgress({ fileName, progress, onCancel }: UploadProgressProps) {
  const percent = progress?.percent ?? null;
  const done = percent === 100;
  const label = done ? `Processing ${fileName}…` : `Uploading ${fileName}`;

  return (
    <div className="dms-progress upload-progress" role="group" aria-label="Upload progress">
      <div className="dms-progress__meta">
        <span>{label}</span>
        <span className="dms-mono" aria-hidden>
          {percent != null ? `${percent}%` : ''}
        </span>
      </div>
      <progress aria-label={label} max={100} value={percent ?? undefined} />
      <div className="dms-progress__meta">
        <span className="dms-mono">
          {progress
            ? `${formatBytes(progress.loaded)} of ${formatBytes(progress.total)}`
            : 'Starting…'}
        </span>
        {!done && (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel upload
          </Button>
        )}
      </div>
    </div>
  );
}
