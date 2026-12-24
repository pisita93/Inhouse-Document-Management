import { DatabaseBackup } from 'lucide-react';
import { Button } from '../../components/ui/Button.js';
import { useBackupStatus } from '../../hooks/useBackupStatus.js';
import { backupProblem } from '../../lib/backupMessages.js';
import { formatBytes, formatDateTime } from '../../lib/format.js';
import type { BackupStatusDTO } from '../../types.js';

function BackupDetails({ status }: { status: BackupStatusDTO }) {
  const { lastSuccessAt, fileCount, totalBytes } = status;
  return (
    <>
      <dl className="dms-dl">
        <dt>Last backup</dt>
        <dd className={lastSuccessAt ? 'dms-mono' : undefined}>
          {lastSuccessAt ? formatDateTime(lastSuccessAt) : 'None yet'}
        </dd>
        {lastSuccessAt && (
          <>
            <dt>Contents</dt>
            <dd className="dms-mono">
              {`${fileCount} ${fileCount === 1 ? 'file' : 'files'}, ${formatBytes(totalBytes)}`}
            </dd>
          </>
        )}
      </dl>
      <p className="dms-muted settings-backup__note">
        This copy is on the same NAS. If the NAS is lost, so is the copy.
      </p>
    </>
  );
}

export function BackupSection() {
  const { status, error, start } = useBackupStatus();
  const problem = error ?? (status && backupProblem(status));

  return (
    <div className="dms-card__section settings-backup">
      <div className="settings-task">
        <div>
          <h3>Backup</h3>
          <p className="dms-muted">
            A copy of every document and its details, made each night at 02:00.
          </p>
        </div>
        {status?.configured && (
          <Button
            icon={<DatabaseBackup size={16} aria-hidden />}
            onClick={start}
            loading={status.running}
          >
            Back up now
          </Button>
        )}
      </div>
      {problem && (
        <p role="alert" className="dms-alert dms-alert--danger">
          {problem}
        </p>
      )}
      {status && !status.configured && <p>Backup isn&apos;t set up on this server.</p>}
      {status?.configured && <BackupDetails status={status} />}
    </div>
  );
}
