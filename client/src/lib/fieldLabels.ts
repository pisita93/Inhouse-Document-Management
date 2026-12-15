import { formatDate } from './format.js';

const FIELD_LABELS: Record<string, string> = {
  documentName: 'Name',
  type: 'Type',
  categoryId: 'Category',
  category: 'Category',
  tags: 'Tags',
  tagNames: 'Tags',
  invoiceDate: 'Invoice date',
  documentDate: 'Document date',
  amount: 'Amount',
  currency: 'Currency',
  shortNote: 'Short note',
  note: 'Note',
  file: 'File',
};

/** Human label for a document field name as stored in document_revisions. */
export function fieldLabel(field: string): string {
  if (FIELD_LABELS[field]) return FIELD_LABELS[field];
  const spaced = field
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const DATE_FIELDS = new Set(['invoiceDate', 'documentDate']);

/** Renders a stored revision value the way the rest of the UI shows that field. */
export function formatRevisionValue(
  field: string,
  value: string | null,
  labelForType: (id: string) => string,
): string | null {
  if (value == null || value === '') return null;
  if (field === 'type') return labelForType(value);
  if (DATE_FIELDS.has(field)) return formatDate(value);
  if (field === 'amount') {
    const n = Number(value);
    return Number.isFinite(n)
      ? (n / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : value;
  }
  return value;
}
