import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../../api.js';
import { CategoryOptions } from '../../components/CategoryName.js';
import { Field } from '../../components/ui/Field.js';
import { Button } from '../../components/ui/Button.js';
import { TagChipInput } from '../../components/TagChipInput.js';
import { errorMessage } from '../../lib/errors.js';
import { showWholeField } from '../../lib/showWholeField.js';
import { FinancialFields, formatAmountInput, parseAmount } from '../upload/FinancialFields.js';
import {
  CURRENCIES,
  type CategoryDTO,
  type Currency,
  type DocumentDTO,
  type DocumentTypeDTO,
  type DocumentUpdate,
} from '../../types.js';

const SHORT_NOTE_MAX = 30;

interface EditFormProps {
  dto: DocumentDTO;
  types: DocumentTypeDTO[];
  categories: CategoryDTO[];
  onCancel: () => void;
  onSaved: (updated: DocumentDTO) => void;
}

export function EditForm({ dto, types, categories, onCancel, onSaved }: EditFormProps) {
  const [documentName, setDocumentName] = useState(dto.documentName);
  const [type, setType] = useState<string>(dto.type);
  const [categoryId, setCategoryId] = useState(dto.category?.id ?? '');
  const [tagNames, setTagNames] = useState(dto.tags.map((t) => t.name));
  const [invoiceDate, setInvoiceDate] = useState(dto.invoiceDate ?? '');
  const [amount, setAmount] = useState(
    dto.amount != null ? formatAmountInput(String(dto.amount / 100)) : '',
  );
  const [currency, setCurrency] = useState<Currency>((dto.currency as Currency) ?? CURRENCIES[0]);
  const [shortNote, setShortNote] = useState(dto.shortNote ?? '');
  const [note, setNote] = useState(dto.note ?? '');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  // The Edit button that opened the form is gone, so without this the keyboard loses its place.
  useEffect(() => nameRef.current?.focus(), []);

  // Offer active types, plus the document's current type even if it was disabled since.
  const typeOptions = types.filter((t) => t.disabledAt == null || t.id === dto.type);
  const requiresFinancial = types.find((t) => t.id === type)?.requiresFinancial ?? false;

  const showsToEveryone =
    dto.category?.isRestricted &&
    categoryId !== dto.category.id &&
    !categories.find((c) => c.id === categoryId)?.isRestricted;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setServerError(null);
    setAmountError(null);
    const patch: DocumentUpdate = {
      documentName: documentName.trim(),
      type,
      // Only when changed: someone may have moved it into a restricted category meanwhile.
      ...(categoryId !== (dto.category?.id ?? '') && { categoryId: categoryId || null }),
      tagNames,
      shortNote: shortNote || null,
      note: note || null,
      invoiceDate: null,
      amount: null,
      currency: null,
    };
    if (requiresFinancial) {
      const minor = parseAmount(amount);
      if (minor == null) {
        setAmountError('Enter an amount like 1,250.00');
        return;
      }
      patch.invoiceDate = invoiceDate;
      patch.amount = minor;
      patch.currency = currency;
    }
    setSaving(true);
    try {
      onSaved(await api.update(dto.id, patch));
    } catch (err) {
      setServerError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="detail-edit"
      onSubmit={onSubmit}
      onFocus={showWholeField}
      aria-label="Edit details"
    >
      <Field id="edit-document-name" label="Document name">
        <input
          ref={nameRef}
          className="dms-input"
          value={documentName}
          onChange={(e) => setDocumentName(e.target.value)}
          required
          maxLength={200}
        />
      </Field>

      <div className="dms-form-row">
        <Field id="edit-type" label="Type">
          <select className="dms-select" value={type} onChange={(e) => setType(e.target.value)}>
            {typeOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="edit-category"
          label="Category"
          optional
          hint={
            showsToEveryone &&
            'Everyone will be able to see this document, with its history and old versions.'
          }
        >
          <select
            className="dms-select"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">None</option>
            <CategoryOptions categories={categories} />
          </select>
        </Field>
      </div>

      {requiresFinancial && (
        <FinancialFields
          idPrefix="edit"
          invoiceDate={invoiceDate}
          amount={amount}
          currency={currency}
          amountError={amountError}
          onInvoiceDate={setInvoiceDate}
          onAmount={setAmount}
          onCurrency={setCurrency}
        />
      )}

      <div className="dms-field">
        <label className="dms-field__label" htmlFor="edit-tags">
          Tags <span className="dms-field__optional">(optional)</span>
        </label>
        <TagChipInput id="edit-tags" value={tagNames} onChange={setTagNames} />
      </div>

      <Field
        id="edit-short-note"
        label="Short note"
        optional
        hint={`${shortNote.length} / ${SHORT_NOTE_MAX} · shown in the document list`}
      >
        <input
          className="dms-input"
          value={shortNote}
          onChange={(e) => setShortNote(e.target.value.slice(0, SHORT_NOTE_MAX))}
          maxLength={SHORT_NOTE_MAX}
        />
      </Field>

      <Field id="edit-note" label="Note" optional>
        <textarea
          className="dms-textarea"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
        />
      </Field>

      {serverError && (
        <p role="alert" className="dms-alert dms-alert--danger">
          {serverError}
        </p>
      )}

      <div className="dms-form-actions">
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" loading={saving}>
          Save changes
        </Button>
      </div>
    </form>
  );
}
