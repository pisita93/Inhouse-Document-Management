import type { QueueItem } from '../../hooks/useUploadQueue.js';
import type { Currency, DocumentCreate } from '../../types.js';
import { parseAmount } from './FinancialFields.js';

export const AMOUNT_ERROR = 'Enter an amount like 1,250.00';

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
    ...(needsFinancial && !file.invoiceDate ? { invoiceDate: 'Enter a date' } : {}),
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
