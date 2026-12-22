import type { QueueItem } from '../../hooks/useUploadQueue.js';
import { fieldLabel } from '../../lib/fieldLabels.js';
import { DocumentCreateSchema, type Currency, type DocumentCreate } from '../../types.js';
import { parseAmount } from './FinancialFields.js';

const AMOUNT_ERROR = 'Enter an amount like 1,250.00';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Entered once, for every file. */
export interface SharedDetails {
  type: string;
  categoryId: string;
  tagNames: string[];
  currency: Currency;
  shortNote: string;
  note: string;
}

/** Entered for each file. */
export type FileDetails = Pick<QueueItem, 'documentName' | 'invoiceDate' | 'amountMajor'>;

export type FileErrors = Partial<Record<keyof FileDetails, string>>;

export function checkFile(file: FileDetails, needsFinancial: boolean): FileErrors {
  return {
    ...(file.documentName.trim() ? {} : { documentName: 'Enter a name' }),
    ...(needsFinancial && !DATE_PATTERN.test(file.invoiceDate)
      ? { invoiceDate: 'Enter a date' }
      : {}),
    ...(needsFinancial && parseAmount(file.amountMajor) == null
      ? { amountMajor: AMOUNT_ERROR }
      : {}),
  };
}

/** Expects details that `checkFile` finds no errors in. */
export function toMeta(
  shared: SharedDetails,
  file: FileDetails,
  needsFinancial: boolean,
): DocumentCreate {
  const meta: DocumentCreate = {
    documentName: file.documentName.trim(),
    type: shared.type,
    categoryId: shared.categoryId || null,
    tagNames: shared.tagNames,
    shortNote: shared.shortNote || undefined,
    note: shared.note || undefined,
  };
  if (!needsFinancial) return meta;
  return {
    ...meta,
    invoiceDate: file.invoiceDate,
    amount: parseAmount(file.amountMajor) ?? undefined,
    currency: shared.currency,
  };
}

const VALID_FILE: FileDetails = { documentName: 'x', invoiceDate: '2026-01-01', amountMajor: '0' };

/** What is wrong with the shared details, by the server's own rules. Null when all is well. */
export function checkShared(shared: SharedDetails): string | null {
  const result = DocumentCreateSchema.safeParse(toMeta(shared, VALID_FILE, true));
  if (result.success) return null;
  const { path, code } = result.error.issues[0]!;
  const field = String(path[0]);
  if (field === 'type') return 'Choose a type.';
  if (field === 'note') return 'The note can have up to 2,000 characters.';
  if (field === 'tagNames') {
    if (path.length === 1) return 'Use up to 20 tags.';
    if (code === 'too_big') return 'A tag can have up to 40 characters.';
    return 'Tags can only have letters, digits, spaces, _ and -.';
  }
  return `Check this field: ${fieldLabel(field)}.`;
}
