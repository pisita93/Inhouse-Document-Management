import { Link } from 'react-router-dom';
import { useBackupStatus } from '../../hooks/useBackupStatus.js';
import { backupNotice } from '../../lib/backupMessages.js';

/** One line when the backup needs attention; nothing otherwise, or if its status can't be read. */
export function BackupNotice() {
  const { status } = useBackupStatus();
  const text = status && backupNotice(status);
  if (!text) return null;
  return (
    <p className="dms-alert dms-alert--danger browse-notice">
      <Link to="/settings/maintenance">{text}</Link>
    </p>
  );
}
