import { useCallback, useEffect, useState } from 'react';
import { maintenanceApi } from '../api.js';
import type { BackupStatusDTO } from '../types.js';
import { errorMessage } from '../lib/errors.js';

const POLL_MS = 2000;

export interface BackupStatusState {
  status: BackupStatusDTO | null;
  error: string | null;
  start: () => Promise<void>;
}

/** The backup's status, asked again every two seconds while a backup is running. */
export function useBackupStatus(): BackupStatusState {
  const [status, setStatus] = useState<BackupStatusDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Counts answers, so that a failed check still schedules the next one.
  const [answers, setAnswers] = useState(0);

  const load = useCallback(async () => {
    try {
      const next = await maintenanceApi.backupStatus();
      setStatus(next);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
    setAnswers((n) => n + 1);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const running = status?.running ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => void load(), POLL_MS);
    return () => clearTimeout(timer);
  }, [running, answers, load]);

  const start = useCallback(async () => {
    try {
      const next = await maintenanceApi.startBackup();
      setStatus(next);
      setError(null);
    } catch (e) {
      // Someone else, or the schedule, started one first: show that run.
      if ((e as { code?: unknown } | null)?.code === 'BACKUP_RUNNING') await load();
      else setError(errorMessage(e));
    }
  }, [load]);

  return { status, error, start };
}
