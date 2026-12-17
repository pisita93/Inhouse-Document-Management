import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { NameRepairReportDTO } from '../../../shared/schemas.js';
import type { NameRepairScan } from '../db/fileNameRepair.js';
import { sweepOrphans } from '../storage/orphanSweep.js';
import { applyNameRepairs, findGarbledNames } from '../db/fileNameRepair.js';
import type { DB } from '../db/connection.js';
import type { FileVersionsRepo } from '../db/fileVersionsRepo.js';

interface Deps {
  db: DB;
  fileVersionsRepo: FileVersionsRepo;
  fileRoot: string;
  backupDir: string;
}

function isDryRun(value: unknown): boolean {
  return value === 'true' || value === '1';
}

/** The response lists only this many repairs; `repairCount` has the full number. */
const REPAIR_LIST_LIMIT = 100;
/** Same-second backups get `-2`, `-3`, … ; give up long before this. */
const MAX_BACKUP_SUFFIX = 1000;

const pad = (n: number): string => String(n).padStart(2, '0');

/** `receipts-YYYYMMDD-HHmmss`, in local time. */
function backupStem(now: Date): string {
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `receipts-${date}-${time}`;
}

/**
 * Creates an empty file under a name nobody else holds (`wx` fails if it exists), so two
 * repairs in the same second never write over each other's backup.
 */
function reserveBackupFile(dir: string, now: Date): string {
  const stem = backupStem(now);
  for (let n = 1; n <= MAX_BACKUP_SUFFIX; n++) {
    const name = n === 1 ? `${stem}.db` : `${stem}-${n}.db`;
    try {
      fs.closeSync(fs.openSync(path.join(dir, name), 'wx'));
      return name;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  throw new Error(`no free backup file name for ${stem}`);
}

function toReport(
  scan: NameRepairScan,
  applied: boolean,
  backupFile: string | null,
): NameRepairReportDTO {
  return {
    scanned: scan.scanned,
    repairCount: scan.repairs.length,
    repairs: scan.repairs.slice(0, REPAIR_LIST_LIMIT),
    applied,
    backupFile,
  };
}

async function repairFileNames(deps: Deps, dryRun: boolean): Promise<NameRepairReportDTO> {
  const preview = findGarbledNames(deps.db);
  if (dryRun) return toReport(preview, false, null);
  if (preview.repairs.length === 0) return toReport(preview, true, null);

  // The backup must exist before any row changes; if it fails, the error aborts the repair.
  fs.mkdirSync(deps.backupDir, { recursive: true });
  const backupFile = reserveBackupFile(deps.backupDir, new Date());
  const backupPath = path.join(deps.backupDir, backupFile);
  try {
    await deps.db.backup(backupPath);
  } catch (e) {
    fs.rmSync(backupPath, { force: true });
    throw e;
  }
  return toReport(applyNameRepairs(deps.db), true, backupFile);
}

export function maintenanceRouter(deps: Deps): Router {
  const r = Router();
  r.post('/orphans/sweep', async (req, res, next) => {
    try {
      const dryRun = isDryRun(req.query.dryRun);
      // Current files and archived versions are all known; only stray files are swept.
      const knownIds = new Set(deps.fileVersionsRepo.allFileStems());
      const minAgeMs = process.env.ORPHAN_SWEEP_MIN_AGE_MS
        ? Number(process.env.ORPHAN_SWEEP_MIN_AGE_MS)
        : undefined;
      const report = await sweepOrphans({ fileRoot: deps.fileRoot, knownIds, dryRun, minAgeMs });
      res.json(report);
    } catch (e) {
      next(e);
    }
  });
  r.post('/file-names/repair', async (req, res, next) => {
    try {
      res.json(await repairFileNames(deps, isDryRun(req.query.dryRun)));
    } catch (e) {
      next(e);
    }
  });
  return r;
}
