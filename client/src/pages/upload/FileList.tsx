import { Link } from 'react-router-dom';
import { CircleCheck, X } from 'lucide-react';
import { Button } from '../../components/ui/Button.js';
import { Field } from '../../components/ui/Field.js';
import { FileTypeIcon } from '../../components/ui/FileTypeIcon.js';
import type { QueueItem, QueuePatch } from '../../hooks/useUploadQueue.js';
import { formatBytes } from '../../lib/format.js';
import type { FileDetails, FileErrors } from './details.js';
import { formatAmountInput } from './FinancialFields.js';

/** The id of a row's input, so the page can move focus to the first one with an error. */
export const fieldId = (key: string, field: keyof FileDetails): string => `${key}-${field}`;

interface FileListProps {
  items: QueueItem[];
  errors: Record<string, FileErrors>;
  needsFinancial: boolean;
  disabled: boolean;
  onUpdate: (key: string, patch: QueuePatch) => void;
  onRemove: (key: string) => void;
}

/** The files to upload, each with its own name (and date and amount) and its progress. */
export function FileList({ items, onUpdate, onRemove, errors, ...rest }: FileListProps) {
  return (
    <ul className="upload-list" aria-label="Files to upload">
      {items.map((item) => (
        <li key={item.key} className="dms-card">
          <div role="group" aria-label={item.file.name} className="upload-row">
            {item.state.kind === 'done' ? (
              <DoneRow item={item} documentId={item.state.documentId} />
            ) : (
              <PendingRow
                item={item}
                errors={errors[item.key] ?? {}}
                onUpdate={(patch) => onUpdate(item.key, patch)}
                onRemove={() => onRemove(item.key)}
                {...rest}
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function DoneRow({ item, documentId }: { item: QueueItem; documentId: string }) {
  return (
    <p className="upload-row__done">
      <CircleCheck size={18} aria-hidden />
      <Link to={`/documents/${documentId}`}>{item.documentName}</Link>
      <span className="dms-muted">Uploaded</span>
    </p>
  );
}

interface PendingRowProps {
  item: QueueItem;
  errors: FileErrors;
  needsFinancial: boolean;
  disabled: boolean;
  onUpdate: (patch: QueuePatch) => void;
  onRemove: () => void;
}

function PendingRow({
  item,
  errors,
  needsFinancial,
  disabled,
  onUpdate,
  onRemove,
}: PendingRowProps) {
  const { file, key } = item;
  const label = (text: string) => (
    <>
      {text}
      <span className="dms-visually-hidden"> for {file.name}</span>
    </>
  );
  return (
    <>
      <div className="upload-row__head">
        <FileTypeIcon mimeType={file.type} size={18} />
        <span className="upload-row__file">{file.name}</span>
        <span className="dms-muted dms-mono">{formatBytes(file.size)}</span>
        {!disabled && (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon={<X size={15} aria-hidden />}
            aria-label={`Remove ${file.name}`}
            title={`Remove ${file.name}`}
            onClick={onRemove}
          />
        )}
      </div>
      <fieldset className="upload-row__fields" disabled={disabled}>
        <Field
          id={fieldId(key, 'documentName')}
          label={label('Document name')}
          error={errors.documentName}
          className="upload-row__name"
        >
          <input
            className="dms-input"
            value={item.documentName}
            onChange={(e) => onUpdate({ documentName: e.target.value })}
            maxLength={200}
          />
        </Field>
        {needsFinancial && (
          <>
            <Field
              id={fieldId(key, 'invoiceDate')}
              label={label('Invoice date')}
              error={errors.invoiceDate}
            >
              <input
                type="date"
                className="dms-input"
                value={item.invoiceDate}
                onChange={(e) => onUpdate({ invoiceDate: e.target.value })}
              />
            </Field>
            <Field
              id={fieldId(key, 'amountMajor')}
              label={label('Amount')}
              error={errors.amountMajor}
            >
              <input
                className="dms-input dms-mono financial-fields__amount"
                inputMode="decimal"
                autoComplete="off"
                value={item.amountMajor}
                onChange={(e) => onUpdate({ amountMajor: e.target.value })}
                onBlur={(e) => onUpdate({ amountMajor: formatAmountInput(e.target.value) })}
                placeholder="0.00"
              />
            </Field>
          </>
        )}
      </fieldset>
      <RowState item={item} />
    </>
  );
}

function RowState({ item }: { item: QueueItem }) {
  const { state, file } = item;
  if (state.kind === 'failed') return <p className="dms-field__error">{state.message}</p>;
  if (state.kind !== 'uploading') return null;
  const isSent = state.percent === 100;
  const label = isSent ? `Processing ${file.name}…` : `Uploading ${file.name}`;
  return (
    <div className="dms-progress">
      <div className="dms-progress__meta" aria-hidden>
        <span>{isSent ? 'Processing…' : 'Uploading'}</span>
        <span className="dms-mono">{state.percent != null ? `${state.percent}%` : ''}</span>
      </div>
      <progress aria-label={label} max={100} value={state.percent ?? undefined} />
    </div>
  );
}
