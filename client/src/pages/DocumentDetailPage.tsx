import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api, categoriesApi, documentTypesApi } from '../api.js';
import { SubBar } from '../components/SubBar.js';
import { TypeChip } from '../components/TypeChip.js';
import { TagChipInput } from '../components/TagChipInput.js';
import { DocumentPreview } from '../components/DocumentPreview.js';
import {
  CURRENCIES,
  type CategoryDTO,
  type Currency,
  type DocumentDTO,
  type DocumentType,
  type DocumentTypeDTO,
  type DocumentUpdate,
  type RevisionDTO,
} from '../types.js';

function errorText(e: unknown): string {
  return (e as { message?: string }).message ?? 'Request failed';
}

export function DocumentDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [dto, setDto] = useState<DocumentDTO | null>(null);
  const [revisions, setRevisions] = useState<RevisionDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [types, setTypes] = useState<DocumentTypeDTO[]>([]);
  const [categories, setCategories] = useState<CategoryDTO[]>([]);

  function loadRevisions() {
    api
      .revisions(id)
      .then((r) => setRevisions(r.items))
      .catch(() => {});
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getById(id)
      .then((d) => !cancelled && setDto(d))
      .catch((e) => !cancelled && setError(errorText(e)))
      .finally(() => !cancelled && setLoading(false));
    api
      .revisions(id)
      .then((r) => !cancelled && setRevisions(r.items))
      .catch(() => {});
    documentTypesApi
      .list()
      .then((r) => !cancelled && setTypes(r.items))
      .catch(() => {});
    categoriesApi
      .list()
      .then((r) => !cancelled && setCategories(r.items))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function onDelete() {
    if (!confirm('Delete this document? This cannot be undone.')) return;
    try {
      await api.remove(id);
      navigate('/browse');
    } catch (e) {
      setError(errorText(e));
    }
  }

  if (loading) return <p style={{ padding: 16 }}>Loading…</p>;
  if (error)
    return (
      <p style={{ padding: 16, color: '#c00' }}>
        {error} (<Link to="/browse">back</Link>)
      </p>
    );
  if (!dto) return null;

  const showFinancials = dto.invoiceDate != null || dto.amount != null || dto.currency != null;

  return (
    <>
      <SubBar
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Link to="/browse">Browse</Link>
            <span>/</span>
            <span>{dto.documentName}</span>
          </span>
        }
      />
      <div
        style={{
          padding: 16,
          maxWidth: 720,
          margin: '24px auto',
          background: 'var(--fi-surface)',
          border: '1px solid var(--fi-line)',
          borderRadius: 'var(--fi-radius)',
        }}
      >
        <h2 style={{ marginTop: 0 }}>
          {dto.documentName} <TypeChip type={dto.type as DocumentType} />
        </h2>
        <DocumentPreview doc={dto} />

        {editing ? (
          <EditForm
            dto={dto}
            types={types}
            categories={categories}
            onCancel={() => setEditing(false)}
            onSaved={(updated) => {
              setDto(updated);
              setEditing(false);
              loadRevisions();
            }}
          />
        ) : (
          <>
            <dl>
              <dt>Type</dt>
              <dd>{dto.type}</dd>
              <dt>Document Date</dt>
              <dd>{dto.documentDate}</dd>
              {showFinancials && (
                <>
                  <dt>Invoice Date</dt>
                  <dd>{dto.invoiceDate}</dd>
                  <dt>Amount</dt>
                  <dd>
                    {dto.amount != null && dto.currency
                      ? `${(dto.amount / 100).toFixed(2)} ${dto.currency}`
                      : '—'}
                  </dd>
                </>
              )}
              {dto.note && (
                <>
                  <dt>Note</dt>
                  <dd>{dto.note}</dd>
                </>
              )}
              <dt>Original file</dt>
              <dd>
                {dto.originalName} ({Math.round(dto.sizeBytes / 1024)} KB)
              </dd>
              <dt>Uploaded</dt>
              <dd>{new Date(dto.createdAt).toLocaleString()}</dd>
            </dl>
            <div style={{ display: 'flex', gap: 12 }}>
              <button className="fi-primary" onClick={() => setEditing(true)}>
                Edit
              </button>
              <a href={api.fileUrl(dto.id)}>Download original</a>
              <button onClick={onDelete} style={{ color: '#c00' }}>
                Delete
              </button>
              <Link to="/browse">Back to list</Link>
            </div>
          </>
        )}

        <HistoryPanel revisions={revisions} />
      </div>
    </>
  );
}

interface EditFormProps {
  dto: DocumentDTO;
  types: DocumentTypeDTO[];
  categories: CategoryDTO[];
  onCancel: () => void;
  onSaved: (updated: DocumentDTO) => void;
}

function EditForm({ dto, types, categories, onCancel, onSaved }: EditFormProps) {
  const [documentName, setDocumentName] = useState(dto.documentName);
  const [type, setType] = useState<string>(dto.type);
  const [categoryId, setCategoryId] = useState(dto.category?.id ?? '');
  const [tagNames, setTagNames] = useState(dto.tags.map((t) => t.name));
  const [invoiceDate, setInvoiceDate] = useState(dto.invoiceDate ?? '');
  const [amountMajor, setAmountMajor] = useState(
    dto.amount != null ? String(dto.amount / 100) : '',
  );
  const [currency, setCurrency] = useState<Currency>((dto.currency as Currency) ?? 'THB');
  const [shortNote, setShortNote] = useState(dto.shortNote ?? '');
  const [note, setNote] = useState(dto.note ?? '');
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const requiresFinancial = types.find((t) => t.id === type)?.requiresFinancial ?? false;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setServerError(null);
    const patch: DocumentUpdate = {
      documentName,
      type,
      categoryId: categoryId || null,
      tagNames,
      shortNote: shortNote || null,
      note: note || null,
    };
    if (requiresFinancial) {
      patch.invoiceDate = invoiceDate;
      patch.amount = Math.round(Number(amountMajor) * 100);
      patch.currency = currency;
    } else {
      patch.invoiceDate = null;
      patch.amount = null;
      patch.currency = null;
    }
    setSaving(true);
    try {
      onSaved(await api.update(dto.id, patch));
    } catch (err) {
      setServerError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <label htmlFor="edit-document-name">Document Name</label>
      <input
        id="edit-document-name"
        aria-label="Document Name"
        value={documentName}
        onChange={(e) => setDocumentName(e.target.value)}
        required
        style={{ width: '100%' }}
      />

      <label htmlFor="edit-type">Type</label>
      <select
        id="edit-type"
        aria-label="Type"
        value={type}
        onChange={(e) => setType(e.target.value)}
        style={{ width: '100%' }}
      >
        {types.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>

      <label htmlFor="edit-category">Category</label>
      <select
        id="edit-category"
        aria-label="Category"
        value={categoryId}
        onChange={(e) => setCategoryId(e.target.value)}
        style={{ width: '100%' }}
      >
        <option value="">— None —</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>

      {requiresFinancial && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 12,
            marginTop: 12,
          }}
        >
          <div>
            <label htmlFor="edit-invoice-date">Invoice Date</label>
            <input
              id="edit-invoice-date"
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="edit-amount">Amount</label>
            <input
              id="edit-amount"
              value={amountMajor}
              onChange={(e) => setAmountMajor(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>
          <div>
            <label htmlFor="edit-currency">Currency</label>
            <select
              id="edit-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      <label>Tags</label>
      <TagChipInput value={tagNames} onChange={setTagNames} />

      <label htmlFor="edit-short-note">Short Note</label>
      <input
        id="edit-short-note"
        value={shortNote}
        onChange={(e) => setShortNote(e.target.value.slice(0, 30))}
        maxLength={30}
        style={{ width: '100%' }}
      />

      <label htmlFor="edit-note">Note</label>
      <textarea
        id="edit-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        style={{ width: '100%' }}
      />

      {serverError && <p style={{ color: '#c00' }}>{serverError}</p>}

      <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
        <button className="fi-primary" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function HistoryPanel({ revisions }: { revisions: RevisionDTO[] }) {
  return (
    <section style={{ marginTop: 24, borderTop: '1px solid var(--fi-line)', paddingTop: 12 }}>
      <h3 style={{ fontSize: 13, textTransform: 'uppercase', color: 'var(--fi-ink-soft)' }}>
        History
      </h3>
      {revisions.length === 0 ? (
        <p style={{ color: 'var(--fi-ink-soft)' }}>No edits yet.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {revisions.map((r) => (
            <li key={r.id} style={{ padding: '4px 0' }}>
              <strong>{r.field}</strong>: {r.oldValue ?? '(none)'} → {r.newValue ?? '(none)'}{' '}
              <span style={{ color: 'var(--fi-ink-soft)', fontSize: 12 }}>
                {new Date(r.changedAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
