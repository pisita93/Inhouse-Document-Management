import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { NameRepairReportDTO } from '../../../shared/schemas.js';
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

const pad = (n: number): string => String(n).padStart(2, '0');

/** `receipts-YYYYMMDD-HHmmss.db`, in local time. */
function backupFileName(now: Date): string {
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `receipts-${date}-${time}.db`;
}

async function repairFileNames(deps: Deps, dryRun: boolean): Promise<NameRepairReportDTO> {
  const preview = findGarbledNames(deps.db);
  if (dryRun) return { ...preview, applied: false, backupFile: null };
  if (preview.repairs.length === 0) return { ...preview, applied: true, backupFile: null };

  // The backup must exist before any row changes; if it fails, the error aborts the repair.
  const backupFile = backupFileName(new Date());
  fs.mkdirSync(deps.backupDir, { recursive: true });
  await deps.db.backup(path.join(deps.backupDir, backupFile));
  const applied = applyNameRepairs(deps.db);
  return { ...applied, applied: true, backupFile };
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
