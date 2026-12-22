import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { api, categoriesApi } from '../api.js';
import { Dropzone } from '../components/Dropzone.js';
import { TagChipInput } from '../components/TagChipInput.js';
import { UploadProgress } from '../components/UploadProgress.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { Field } from '../components/ui/Field.js';
import { Button, buttonClass } from '../components/ui/Button.js';
import { FileTypeIcon } from '../components/ui/FileTypeIcon.js';
import { useDocumentTypes } from '../hooks/useDocumentTypes.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { stripExtension } from '../lib/acceptedFiles.js';
import { errorMessage } from '../lib/errors.js';
import { formatBytes } from '../lib/format.js';
import type { UploadProgress as Progress } from '../lib/xhrUpload.js';
import { CURRENCIES, type CategoryDTO, type Currency, type DocumentCreate } from '../types.js';
import { FinancialFields, parseAmount } from './upload/FinancialFields.js';
import './upload/upload.css';

const SHORT_NOTE_MAX = 30;
const todayISO = () => new Date().toISOString().slice(0, 10);

interface UploadForm {
  documentName: string;
  type: string;
  categoryId: string;
  invoiceDate: string;
  amountMajor: string;
  currency: Currency;
  shortNote: string;
  note: string;
}

export function UploadPage() {
  useDocumentTitle('Upload');
  const navigate = useNavigate();
  const { active: types, error: typesError } = useDocumentTypes();
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [nameTouched, setNameTouched] = useState(false);
  const [tagNames, setTagNames] = useState<string[]>([]);
  const [form, setForm] = useState<UploadForm>({
    documentName: '',
    type: '',
    categoryId: '',
    invoiceDate: todayISO(),
    amountMajor: '',
    currency: CURRENCIES[0],
    shortNote: '',
    note: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    categoriesApi
      .list()
      .then((r) => setCategories(r.items))
      .catch((e) => setServerError(errorMessage(e)));
  }, []);

  useEffect(() => {
    if (!form.type && types.length > 0) setForm((s) => ({ ...s, type: types[0]!.id }));
  }, [types, form.type]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const showFinancials = types.find((t) => t.id === form.type)?.requiresFinancial ?? false;

  function update<K extends keyof UploadForm>(k: K, v: UploadForm[K]) {
    setForm((s) => ({ ...s, [k]: v }));
  }

  function chooseFile(next: File) {
    setFile(next);
    setNotice(null);
    if (!nameTouched) update('documentName', stripExtension(next.name));
  }

  function buildMeta(): DocumentCreate | null {
    const meta: DocumentCreate = {
      documentName: form.documentName.trim(),
      type: form.type,
      categoryId: form.categoryId || null,
      tagNames,
      shortNote: form.shortNote || undefined,
      note: form.note || undefined,
    };
    if (!showFinancials) return meta;
    const minor = parseAmount(form.amountMajor);
    if (minor == null) {
      setFieldErrors({ amountMajor: 'Enter an amount like 1,250.00' });
      return null;
    }
    return { ...meta, invoiceDate: form.invoiceDate, amount: minor, currency: form.currency };
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setServerError(null);
    setNotice(null);
    setFieldErrors({});
    if (!file) {
      setServerError('Choose a file to upload.');
      return;
    }
    const meta = buildMeta();
    if (!meta) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setSubmitting(true);
    setProgress(null);
    try {
      const dto = await api.upload(file, meta, {
        onProgress: setProgress,
        signal: controller.signal,
      });
      navigate(`/documents/${dto.id}`);
    } catch (err) {
      const apiErr = err as { code?: string; fields?: Record<string, string> };
      if (apiErr.code === 'ABORTED') {
        setNotice('Upload cancelled. Your details are kept, so you can try again.');
      } else {
        if (apiErr.fields) setFieldErrors(apiErr.fields);
        setServerError(errorMessage(err));
      }
    } finally {
      abortRef.current = null;
      setSubmitting(false);
      setProgress(null);
    }
  }

  return (
    <>
      <PageHeader title="Upload document" breadcrumb={[{ label: 'Documents', to: '/' }]} />
      <form className="dms-page upload-layout" onSubmit={onSubmit}>
        <section className="upload-file" aria-label="File">
          {file ? (
            <div className="dms-card upload-file__selected">
              <FileTypeIcon mimeType={file.type} size={28} />
              <div className="upload-file__meta">
                <p className="upload-file__name">{file.name}</p>
                <p className="dms-muted dms-mono">{formatBytes(file.size)}</p>
              </div>
              <Button
                size="sm"
                icon={<RefreshCw size={14} aria-hidden />}
                onClick={() => setFile(null)}
                disabled={submitting}
              >
                Choose another file
              </Button>
            </div>
          ) : (
            <Dropzone onFiles={([first]) => first && chooseFile(first)} />
          )}
          {submitting && file && (
            <UploadProgress
              fileName={file.name}
              progress={progress}
              onCancel={() => abortRef.current?.abort()}
            />
          )}
        </section>

        <section className="dms-card upload-form" aria-label="Details">
          <fieldset className="upload-form__fields" disabled={submitting}>
            <Field id="upload-document-name" label="Document name" error={fieldErrors.documentName}>
              <input
                className="dms-input"
                value={form.documentName}
                onChange={(e) => {
                  setNameTouched(true);
                  update('documentName', e.target.value);
                }}
                required
                maxLength={200}
              />
            </Field>

            <div className="dms-form-row">
              <Field id="upload-type" label="Type" error={typesError}>
                <select
                  className="dms-select"
                  value={form.type}
                  onChange={(e) => update('type', e.target.value)}
                >
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field id="upload-category" label="Category" optional>
                <select
                  className="dms-select"
                  value={form.categoryId}
                  onChange={(e) => update('categoryId', e.target.value)}
                >
                  <option value="">None</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {showFinancials && (
              <FinancialFields
                idPrefix="upload"
                invoiceDate={form.invoiceDate}
                amount={form.amountMajor}
                currency={form.currency}
                amountError={fieldErrors.amountMajor}
                onInvoiceDate={(v) => update('invoiceDate', v)}
                onAmount={(v) => update('amountMajor', v)}
                onCurrency={(v) => update('currency', v)}
              />
            )}

            <div className="dms-field">
              <label className="dms-field__label" htmlFor="upload-tags">
                Tags <span className="dms-field__optional">(optional)</span>
              </label>
              <TagChipInput id="upload-tags" value={tagNames} onChange={setTagNames} />
            </div>

            <Field
              id="upload-short-note"
              label="Short note"
              optional
              hint={`${form.shortNote.length} / ${SHORT_NOTE_MAX} · shown in the document list`}
              error={fieldErrors.shortNote}
            >
              <input
                className="dms-input"
                value={form.shortNote}
                onChange={(e) => update('shortNote', e.target.value.slice(0, SHORT_NOTE_MAX))}
                maxLength={SHORT_NOTE_MAX}
              />
            </Field>

            <Field id="upload-note" label="Note" optional>
              <textarea
                className="dms-textarea"
                value={form.note}
                onChange={(e) => update('note', e.target.value)}
                rows={3}
              />
            </Field>
          </fieldset>

          {serverError && (
            <p role="alert" className="dms-alert dms-alert--danger">
              {serverError}
            </p>
          )}
          {notice && (
            <p role="status" className="dms-muted">
              {notice}
            </p>
          )}

          <div className="upload-form__actions">
            <Link to="/" className={buttonClass('ghost')}>
              Cancel
            </Link>
            <Button variant="primary" type="submit" disabled={!file} loading={submitting}>
              Upload
            </Button>
          </div>
        </section>
      </form>
    </>
  );
}
