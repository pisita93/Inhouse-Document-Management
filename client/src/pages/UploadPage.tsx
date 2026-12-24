import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router-dom';
import { RefreshCw, ScanLine } from 'lucide-react';
import { api, categoriesApi } from '../api.js';
import { Dropzone } from '../components/Dropzone.js';
import { TagChipInput } from '../components/TagChipInput.js';
import { FileBadge } from '../components/Thumbnail.js';
import { UploadProgress } from '../components/UploadProgress.js';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { Field } from '../components/ui/Field.js';
import { Button, buttonClass } from '../components/ui/Button.js';
import { useDocumentTypes } from '../hooks/useDocumentTypes.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { useLeaveGuard } from '../hooks/useLeaveGuard.js';
import { useScanPages } from '../hooks/useScanPages.js';
import {
  useUploadQueue,
  isPending,
  type QueueItem,
  type QueuePatch,
  type ToMeta,
} from '../hooks/useUploadQueue.js';
import { MAX_FILES, stripExtension } from '../lib/acceptedFiles.js';
import { errorMessage } from '../lib/errors.js';
import { showWholeField } from '../lib/showWholeField.js';
import { formatBytes, todayISO } from '../lib/format.js';
import { isAnswerLost, storedCopyFrom, type StoredCopy } from '../lib/uploadErrors.js';
import type { UploadProgress as Progress } from '../lib/xhrUpload.js';
import { CURRENCIES, type CategoryDTO, type Currency } from '../types.js';
import {
  checkFile,
  checkShared,
  toMeta,
  type FileDetails,
  type FileErrors,
} from './upload/details.js';
import { DuplicateNotice } from './upload/DuplicateNotice.js';
import { FileList, fieldId, removeId } from './upload/FileList.js';
import { FinancialFields } from './upload/FinancialFields.js';
import { ADD_PAGE_ID, beginScan, PageScanner } from './upload/PageScanner.js';
import { QueueActions } from './upload/QueueActions.js';
import './upload/upload.css';

const SHORT_NOTE_MAX = 30;
const DROPZONE_ID = 'upload-dropzone';
const SCAN_ID = 'upload-scan';
const ANSWER_LOST =
  "The file may have arrived. Press Upload again to check: a file that is stored already isn't stored twice.";

const omit = (errors: FileErrors, fields: Array<keyof FileDetails>): FileErrors =>
  Object.fromEntries(
    Object.entries(errors).filter(([f]) => !fields.includes(f as keyof FileDetails)),
  );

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
  const { active: types, error: typesError } = useDocumentTypes();
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [nameTouched, setNameTouched] = useState(false);
  const [tagNames, setTagNames] = useState<string[]>([]);
  const [typed, setForm] = useState<UploadForm>({
    documentName: '',
    type: '',
    categoryId: '',
    invoiceDate: todayISO(),
    amountMajor: '',
    currency: CURRENCIES[0],
    shortNote: '',
    note: '',
  });
  /** What was typed, with the first type until another one is chosen. */
  const form: UploadForm = { ...typed, type: typed.type || (types[0]?.id ?? '') };
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<StoredCopy | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  // One file keeps the short form; the list is for two or more.
  const queue = useUploadQueue();
  const [rowErrors, setRowErrors] = useState<Record<string, FileErrors>>({});
  const isBatch = queue.items.length > 0;
  const isBusy = submitting || queue.isRunning;
  const scan = useScanPages();
  const [isScanning, setIsScanning] = useState(false);
  /** PDFs made here. Unlike other files, they exist nowhere else until they are uploaded. */
  const [scans, setScans] = useState<File[]>([]);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const hasPages = scan.pages.length + scan.waiting > 0;
  const isScan = file !== null && scans.includes(file);
  const hasUnsavedScan =
    hasPages ||
    isScan ||
    queue.items.some((i) => i.state.kind !== 'done' && scans.includes(i.file));
  const { isLeaving, stay, leave, exitTo } = useLeaveGuard(isBusy || hasUnsavedScan);

  useEffect(() => {
    categoriesApi
      .list()
      .then((r) => setCategories(r.items))
      .catch((e) => setServerError(errorMessage(e)));
  }, []);

  useEffect(() => () => abortRef.current?.abort(), []);

  const showFinancials = types.find((t) => t.id === form.type)?.requiresFinancial ?? false;

  /** Until there is a file, choosing or scanning one is all there is to do. */
  const isStart = !isBatch && !file;
  const layout = isBatch ? ' upload-layout--list' : isStart ? ' upload-layout--start' : '';
  const isAllDone = isBatch && queue.items.every((i) => i.state.kind === 'done');
  /** Without errors in fields that this type doesn't have. */
  const shownErrors: Record<string, FileErrors> = showFinancials
    ? rowErrors
    : Object.fromEntries(
        Object.entries(rowErrors).map(([key, e]) => [key, omit(e, ['invoiceDate', 'amountMajor'])]),
      );
  const needsDetails = queue.items.some((i) => Object.keys(shownErrors[i.key] ?? {}).length > 0);
  const canAddFiles = !isBusy && !isAllDone && queue.items.length < MAX_FILES;

  function update<K extends keyof UploadForm>(k: K, v: UploadForm[K]) {
    setForm((s) => ({ ...s, [k]: v }));
  }

  function chooseFiles(files: File[], leftOut: string | null) {
    setServerError(null);
    if (isBatch || files.length > 1) {
      // The drop area shows the message, but it goes away once the list is full.
      setNotice(queue.items.length + files.length >= MAX_FILES ? leftOut : null);
      addToList(files);
      return;
    }
    const next = files[0]!;
    setFile(next);
    setNotice(leftOut);
    if (!nameTouched) update('documentName', stripExtension(next.name));
  }

  function addToList(files: File[]) {
    // What was typed before the list opened can only be meant for its first file.
    const typed: QueuePatch = {
      ...(nameTouched && form.documentName.trim() ? { documentName: form.documentName } : {}),
      amountMajor: form.amountMajor,
    };
    queue.add(files, (index) => ({
      invoiceDate: form.invoiceDate,
      ...(!isBatch && index === 0 ? typed : {}),
    }));
    setForm((s) => ({ ...s, documentName: '', amountMajor: '' }));
    setNameTouched(false);
  }

  function updateRow(key: string, patch: QueuePatch) {
    const item = queue.items.find((i) => i.key === key);
    const fields = Object.keys(patch) as Array<keyof FileDetails>;
    const changed = fields.filter((f) => item?.[f] !== patch[f]);
    if (changed.length === 0) return; // leaving a field also ends up here
    queue.update(key, patch);
    setRowErrors((all) => ({ ...all, [key]: omit(all[key] ?? {}, changed) }));
  }

  function removeRow(key: string) {
    const { items } = queue;
    const at = items.findIndex((i) => i.key === key);
    // Move focus before the button that has it is gone.
    const near = [...items.slice(at + 1), ...items.slice(0, at).reverse()];
    const target = near.map((i) => document.getElementById(removeId(i.key))).find(Boolean);
    const addMore = document.getElementById(isScanning ? ADD_PAGE_ID : DROPZONE_ID);
    (target ?? addMore)?.focus();
    queue.remove(key);
  }

  /** Checks the details of these rows and the shared ones, and sends them if all is well. */
  async function sendRows(rows: QueueItem[], send: (rowToMeta: ToMeta) => Promise<void>) {
    if (hasPages) {
      setServerError('Make the PDF first, or cancel the scan.');
      return;
    }
    const shared = { ...form, tagNames };
    const errors = Object.fromEntries(rows.map((i) => [i.key, checkFile(i, showFinancials)]));
    setRowErrors(errors);
    for (const { key } of rows) {
      const [field] = Object.keys(errors[key]!) as Array<keyof FileDetails>;
      if (!field) continue;
      document.getElementById(fieldId(key, field))?.focus();
      return;
    }
    const problem = checkShared(shared);
    if (problem) {
      setServerError(problem);
      return;
    }
    await send((item) => toMeta(shared, item, showFinancials));
  }

  async function uploadRowAnyway(key: string) {
    setServerError(null);
    const rows = queue.items.filter((i) => i.key === key);
    await sendRows(rows, (rowToMeta) => queue.uploadAnyway(key, rowToMeta));
  }

  /** Enter in a text box would send the whole list, before its other names are filled in. */
  function onKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (isBatch && e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (isBatch) {
      setServerError(null);
      setNotice(null);
      await sendRows(queue.items.filter(isPending), queue.start);
      return;
    }
    await uploadOne(false);
  }

  async function uploadOne(allowDuplicate: boolean) {
    setServerError(null);
    setNotice(null);
    setFieldErrors({});
    setDuplicate(null);
    if (!file) {
      setServerError('Choose a file to upload.');
      return;
    }
    const { amountMajor } = checkFile(form, showFinancials);
    if (amountMajor) {
      setFieldErrors({ amountMajor });
      return;
    }
    const details = toMeta({ ...form, tagNames }, form, showFinancials);
    const meta = allowDuplicate ? { ...details, allowDuplicate } : details;

    const controller = new AbortController();
    abortRef.current = controller;
    setSubmitting(true);
    setProgress(null);
    let isSent = false;
    try {
      const dto = await api.upload(file, meta, {
        onProgress: (p) => {
          isSent = p.percent === 100;
          setProgress(p);
        },
        signal: controller.signal,
      });
      if (dto?.id) exitTo(`/documents/${dto.id}`);
      else setServerError(ANSWER_LOST);
    } catch (err) {
      const apiErr = err as { code?: string; fields?: Record<string, string> };
      const copy = storedCopyFrom(err);
      if (apiErr.code === 'ABORTED') {
        setNotice('Upload cancelled. Your details are kept, so you can try again.');
      } else if (copy) {
        setDuplicate(copy);
      } else if (isAnswerLost(err, isSent)) {
        setServerError(ANSWER_LOST);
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

  function uploadOneAnyway() {
    // The details may have been changed since; the browser only checks them on Upload.
    if (formRef.current?.reportValidity()) void uploadOne(true);
  }

  function dropFile() {
    setFile(null);
    setDuplicate(null);
    setServerError(null);
    setIsDiscarding(false);
  }

  function openScanner() {
    flushSync(() => setIsScanning(true));
    beginScan();
  }

  function closeScanner() {
    flushSync(() => {
      scan.clear();
      setIsScanning(false);
    });
    document.getElementById(SCAN_ID)?.focus();
  }

  function takeScan(pdf: File) {
    setScans((all) => [...all, pdf]);
    scan.clear();
    setIsScanning(false);
    chooseFiles([pdf], null);
  }

  return (
    <>
      <PageHeader title="Upload document" breadcrumb={[{ label: 'Documents', to: '/' }]} />
      <form
        ref={formRef}
        className={`dms-page upload-layout${layout}`}
        onSubmit={onSubmit}
        onKeyDown={onKeyDown}
        onFocus={showWholeField}
      >
        <section className="upload-file" aria-label={isBatch ? 'Files' : 'File'}>
          {isBatch && (
            <FileList
              items={queue.items}
              errors={shownErrors}
              needsFinancial={showFinancials}
              disabled={queue.isRunning}
              onUpdate={updateRow}
              onRemove={removeRow}
              onSendAgain={queue.sendAgain}
              onUploadAnyway={(key) => void uploadRowAnyway(key)}
            />
          )}
          {file ? (
            <div className="dms-card upload-file__selected">
              <FileBadge mimeType={file.type} />
              <div className="upload-file__meta">
                <p className="upload-file__name">{file.name}</p>
                <p className="dms-muted dms-mono">{formatBytes(file.size)}</p>
              </div>
              <Button
                size="sm"
                icon={<RefreshCw size={14} aria-hidden />}
                onClick={() => (isScan ? setIsDiscarding(true) : dropFile())}
                disabled={submitting}
              >
                Choose another file
              </Button>
            </div>
          ) : isScanning && (canAddFiles || hasPages) ? (
            <PageScanner scan={scan} onPdf={takeScan} onCancel={closeScanner} />
          ) : (
            canAddFiles && (
              <div className="upload-tiles">
                <Dropzone
                  id={DROPZONE_ID}
                  multiple
                  maxFiles={MAX_FILES - queue.items.length}
                  chosen={queue.items.map((i) => i.file)}
                  onFiles={chooseFiles}
                />
                <button
                  type="button"
                  id={SCAN_ID}
                  className="upload-tiles__scan"
                  aria-describedby={`${SCAN_ID}-hint`}
                  onClick={openScanner}
                >
                  <ScanLine size={24} strokeWidth={1.75} aria-hidden className="dropzone__icon" />
                  <span className="upload-tiles__name">Scan pages</span>
                  <span id={`${SCAN_ID}-hint`} className="upload-tiles__hint" aria-hidden>
                    Take photos and make a PDF
                  </span>
                </button>
              </div>
            )
          )}
          {submitting && file && (
            <UploadProgress
              fileName={file.name}
              progress={progress}
              onCancel={() => abortRef.current?.abort()}
            />
          )}
        </section>

        {isStart && serverError && (
          <p role="alert" className="dms-alert dms-alert--danger">
            {serverError}
          </p>
        )}
        {!isStart && (
          <section className="dms-card upload-form" aria-label="Details">
            <fieldset className="upload-form__fields" disabled={isBusy}>
              {isBatch && <p className="dms-muted">These details are used for every file.</p>}
              {!isBatch && (
                <Field
                  id="upload-document-name"
                  label="Document name"
                  error={fieldErrors.documentName}
                >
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
              )}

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

              {showFinancials && isBatch && (
                <Field id="upload-currency" label="Currency">
                  <select
                    className="dms-select"
                    value={form.currency}
                    onChange={(e) => update('currency', e.target.value as Currency)}
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {showFinancials && !isBatch && (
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

            {needsDetails && (
              <p role="alert" className="dms-alert dms-alert--danger">
                Some files need more details.
              </p>
            )}
            {serverError && (
              <p role="alert" className="dms-alert dms-alert--danger">
                {serverError}
              </p>
            )}
            {duplicate && (
              <div role="alert">
                <DuplicateNotice
                  copy={duplicate}
                  disabled={submitting}
                  onUploadAnyway={uploadOneAnyway}
                />
              </div>
            )}
            {notice && (
              <p role="status" className="dms-muted">
                {notice}
              </p>
            )}

            {isBatch ? (
              <QueueActions queue={queue} />
            ) : (
              <div className="dms-form-actions">
                <Link to="/" className={buttonClass('outline')}>
                  Cancel
                </Link>
                <Button variant="primary" type="submit" loading={submitting}>
                  Upload
                </Button>
              </div>
            )}
          </section>
        )}
      </form>
      <ConfirmDialog
        open={isLeaving}
        title={isBusy ? 'Leave while uploading?' : 'Leave without saving these pages?'}
        confirmLabel="Leave"
        cancelLabel="Stay"
        onCancel={stay}
        onConfirm={leave}
      >
        {isBusy
          ? "Files that haven't finished won't be uploaded."
          : "The pages you scanned haven't been uploaded and will be lost."}
      </ConfirmDialog>
      <ConfirmDialog
        open={isDiscarding}
        title="Discard this scan?"
        confirmLabel="Discard"
        cancelLabel="Keep"
        tone="danger"
        onCancel={() => setIsDiscarding(false)}
        onConfirm={dropFile}
      >
        The pages you scanned haven&apos;t been uploaded and will be lost.
      </ConfirmDialog>
    </>
  );
}
