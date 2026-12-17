import { useState } from 'react';
import { ScanSearch, Wrench } from 'lucide-react';
import { maintenanceApi } from '../../api.js';
import type { NameRepairDTO, NameRepairReportDTO } from '../../types.js';
import { Button } from '../../components/ui/Button.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { errorMessage } from '../../lib/errors.js';

const PREVIEW_LIMIT = 10;

const fileNames = (n: number): string => `${n} ${n === 1 ? 'file name' : 'file names'}`;

/** Garbled names hold invisible C1 control characters (U+0080–U+009F); show them as marks. */
const showControls = (name: string): string => name.replace(/[\u0080-\u009f]/g, '\uFFFD');

interface Found {
  repairs: readonly NameRepairDTO[];
  count: number;
}

function RepairList({ repairs, count }: Found) {
  const shown = repairs.slice(0, PREVIEW_LIMIT);
  const more = count - shown.length;
  return (
    <>
      <ul className="settings-repairs" aria-label="File names to fix">
        {shown.map((r) => {
          const before = showControls(r.before);
          return (
            <li key={`${r.table}:${r.rowId}:${r.column}`} className="settings-repairs__item">
              <span className="settings-repairs__name">
                <span className="dms-visually-hidden">Current name: </span>
                <del className="dms-muted" title={before}>
                  {before}
                </del>
              </span>
              <span aria-hidden> → </span>
              <span className="settings-repairs__name" title={r.after}>
                <span className="dms-visually-hidden">Fixed name: </span>
                {r.after}
              </span>
            </li>
          );
        })}
      </ul>
      {more > 0 && <p className="dms-muted">and {more} more</p>}
    </>
  );
}

const toFound = (report: NameRepairReportDTO): Found => ({
  repairs: report.repairs,
  count: report.repairCount,
});

/** Settings → Maintenance: find file names stored garbled before Dec 2026, then fix them. */
export function FileNameRepair() {
  const [checking, setChecking] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [status, setStatus] = useState('');
  const [checkError, setCheckError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [fixError, setFixError] = useState<string | null>(null);

  const check = async () => {
    setChecking(true);
    setCheckError(null);
    setStatus('');
    setFound(null);
    try {
      const report = await maintenanceApi.checkFileNames();
      setFound(toFound(report));
      if (report.repairCount === 0) setStatus('No garbled file names found.');
    } catch (e) {
      setCheckError(errorMessage(e));
    } finally {
      setChecking(false);
    }
  };

  const fix = async () => {
    setFixing(true);
    setFixError(null);
    try {
      const report = await maintenanceApi.repairFileNames();
      const backup = report.backupFile ? ` Backup saved as ${report.backupFile}.` : '';
      setStatus(`Fixed ${fileNames(report.repairCount)}.${backup}`);
      setFound(null);
      setConfirming(false);
    } catch (e) {
      setFixError(errorMessage(e));
    } finally {
      setFixing(false);
    }
  };

  const count = found?.count ?? 0;

  return (
    <div className="dms-card__section settings-repair">
      <div className="settings-task">
        <div>
          <h3>Garbled file names</h3>
          <p className="dms-muted">
            Thai and other non-English file names uploaded before December 2026 may show as
            scrambled characters. Check first to see what would change.
          </p>
        </div>
        <Button icon={<ScanSearch size={16} aria-hidden />} onClick={check} loading={checking}>
          Check file names
        </Button>
      </div>
      {checkError && (
        <p role="alert" className="dms-alert dms-alert--danger">
          {checkError}
        </p>
      )}
      {/* Always on the page, so screen readers announce text put into it later. */}
      <p role="status" className="settings-repair__status">
        {status}
      </p>
      {found && count > 0 && (
        <>
          <RepairList repairs={found.repairs} count={count} />
          <div>
            <Button
              variant="primary"
              icon={<Wrench size={16} aria-hidden />}
              onClick={() => {
                setFixError(null);
                setConfirming(true);
              }}
            >
              Fix {fileNames(count)}
            </Button>
          </div>
        </>
      )}
      <ConfirmDialog
        open={confirming}
        title={`Fix ${fileNames(count)}?`}
        confirmLabel="Fix names"
        busy={fixing}
        error={fixError}
        onConfirm={fix}
        onCancel={() => setConfirming(false)}
      >
        A backup of the database is saved first.
      </ConfirmDialog>
    </div>
  );
}
