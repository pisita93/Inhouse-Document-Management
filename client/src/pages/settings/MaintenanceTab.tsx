import { useState } from 'react';
import { Eraser } from 'lucide-react';
import { maintenanceApi } from '../../api.js';
import { Button } from '../../components/ui/Button.js';
import { errorMessage } from '../../lib/errors.js';
import { formatBytes } from '../../lib/format.js';
import { BackupSection } from './BackupSection.js';
import { SettingsSection } from './common.js';
import { FileNameRepair } from './FileNameRepair.js';

interface Report {
  scanned: number;
  removed: number;
  bytesFreed: number;
}

export function MaintenanceTab() {
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      setReport(await maintenanceApi.sweepOrphans());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <SettingsSection
      title="Maintenance"
      description="Housekeeping tasks for stored files and file names."
      error={error}
    >
      <BackupSection />
      <div className="dms-card__section settings-task">
        <div>
          <h3>Orphan-file cleanup</h3>
          <p className="dms-muted">
            Removes files left on disk that no longer belong to any document, for example after an
            interrupted upload.
          </p>
        </div>
        <Button icon={<Eraser size={16} aria-hidden />} onClick={run} loading={running}>
          Run orphan-file cleanup
        </Button>
      </div>
      {report && (
        <div className="dms-card__section" role="status">
          <h3 className="dms-visually-hidden">Last run</h3>
          <dl className="dms-dl">
            <dt>Files scanned</dt>
            <dd className="dms-mono">{report.scanned}</dd>
            <dt>Orphans removed</dt>
            <dd className="dms-mono">
              {report.removed} {report.removed === 1 ? 'orphan' : 'orphans'}
            </dd>
            <dt>Space freed</dt>
            <dd className="dms-mono">{formatBytes(report.bytesFreed)}</dd>
          </dl>
        </div>
      )}
      <FileNameRepair />
    </SettingsSection>
  );
}
