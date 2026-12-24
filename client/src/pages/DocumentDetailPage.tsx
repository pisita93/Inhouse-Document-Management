import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Download, FileX, Pencil, Trash2 } from 'lucide-react';
import { api, categoriesApi } from '../api.js';
import { PageHeader } from '../components/ui/PageHeader.js';
import { Button, buttonClass } from '../components/ui/Button.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { ConfirmDialog } from '../components/ui/ConfirmDialog.js';
import { DocumentPreview } from '../components/DocumentPreview.js';
import { HistoryPanel } from '../components/HistoryPanel.js';
import { FileVersions } from '../components/FileVersions.js';
import { useDocumentTypes } from '../hooks/useDocumentTypes.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';
import { errorMessage } from '../lib/errors.js';
import type { CategoryDTO, DocumentDTO, FileVersionDTO, RevisionDTO } from '../types.js';
import { MetadataList } from './detail/MetadataList.js';
import { EditForm } from './detail/EditForm.js';
import { ReplaceFile } from './detail/ReplaceFile.js';
import './detail/detail.css';

interface LoadError {
  code?: string;
  message: string;
}

export function DocumentDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { all: types, labelFor } = useDocumentTypes();
  const [dto, setDto] = useState<DocumentDTO | null>(null);
  const [revisions, setRevisions] = useState<RevisionDTO[]>([]);
  const [versions, setVersions] = useState<FileVersionDTO[]>([]);
  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const [status, setStatus] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useDocumentTitle(dto?.documentName ?? (loadError ? 'Document not found' : 'Document'));

  const loadRevisions = useCallback(() => {
    api
      .revisions(id)
      .then((r) => setRevisions(r.items))
      .catch(() => setRevisions([]));
  }, [id]);

  const loadVersions = useCallback(() => {
    api
      .listVersions(id)
      .then((r) => setVersions(r.items))
      .catch(() => setVersions([]));
  }, [id]);

  // Closing the form removes the focused button; hand focus back to Edit.
  useEffect(() => {
    if (wasEditing.current && !editing) editButtonRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    api
      .getById(id)
      .then((d) => !cancelled && setDto(d))
      .catch((e: { code?: string }) => {
        if (!cancelled) setLoadError({ code: e.code, message: errorMessage(e) });
      })
      .finally(() => !cancelled && setLoading(false));
    loadRevisions();
    loadVersions();
    categoriesApi
      .list()
      .then((r) => !cancelled && setCategories(r.items))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id, loadRevisions, loadVersions]);

  async function onDelete() {
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.remove(id);
      navigate('/', { replace: true });
    } catch (e) {
      setDeleteError(errorMessage(e));
      setDeleting(false);
    }
  }

  const currentVersionNo = versions.find((v) => v.isCurrent)?.versionNo ?? 1;

  if (loading) {
    return (
      <p className="dms-page dms-muted" role="status">
        Loading document…
      </p>
    );
  }

  if (loadError || !dto) {
    const notFound = loadError?.code === 'NOT_FOUND';
    return (
      <div className="dms-page">
        <div className="dms-card">
          <EmptyState
            icon={<FileX size={32} strokeWidth={1.5} />}
            title={notFound ? 'Document not found' : "Couldn't load this document"}
            action={
              <Link to="/" className={buttonClass('secondary')}>
                Back to documents
              </Link>
            }
          >
            {notFound ? 'It may have been deleted.' : loadError?.message}
          </EmptyState>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={dto.documentName}
        breadcrumb={[{ label: 'Documents', to: '/' }]}
        actions={
          <div className="detail-actions">
            <a
              href={api.fileUrl(dto.id)}
              className={buttonClass(editing ? 'secondary' : 'primary')}
            >
              <Download size={16} aria-hidden />
              Download
            </a>
            {!editing && (
              <Button
                ref={editButtonRef}
                icon={<Pencil size={16} aria-hidden />}
                onClick={() => setEditing(true)}
              >
                Edit
              </Button>
            )}
            <ReplaceFile
              doc={dto}
              currentVersionNo={currentVersionNo}
              onReplaced={(updated) => {
                setDto(updated);
                setStatus(`File replaced. Version ${currentVersionNo + 1} is now current.`);
                loadVersions();
                loadRevisions();
              }}
            />
            <Button
              variant="danger-outline"
              icon={<Trash2 size={16} aria-hidden />}
              onClick={() => setConfirmingDelete(true)}
            >
              Delete
            </Button>
          </div>
        }
      />

      <div className="dms-page detail-layout">
        <section className="dms-card detail-preview" aria-label="Preview">
          <DocumentPreview doc={dto} cacheKey={currentVersionNo} />
        </section>

        <div className="detail-side">
          <section className="dms-card dms-card__section" aria-labelledby="details-heading">
            <h2 id="details-heading" className="dms-section-title">
              {editing ? 'Edit details' : 'Details'}
            </h2>
            {editing ? (
              <EditForm
                dto={dto}
                types={types}
                categories={categories}
                onCancel={() => setEditing(false)}
                onSaved={(updated) => {
                  setDto(updated);
                  setEditing(false);
                  setStatus('Changes saved.');
                  loadRevisions();
                }}
              />
            ) : (
              <MetadataList doc={dto} typeLabel={labelFor(dto.type)} versionNo={currentVersionNo} />
            )}
          </section>

          <FileVersions documentId={dto.id} versions={versions} />

          <section className="dms-card dms-card__section" aria-labelledby="history-heading">
            <h2 id="history-heading" className="dms-section-title">
              History
            </h2>
            <HistoryPanel revisions={revisions} labelForType={labelFor} />
          </section>
        </div>
      </div>

      <p role="status" className="dms-visually-hidden">
        {status}
      </p>

      <ConfirmDialog
        open={confirmingDelete}
        title={`Delete “${dto.documentName}”?`}
        confirmLabel="Delete document"
        tone="danger"
        busy={deleting}
        error={deleteError}
        onConfirm={onDelete}
        onCancel={() => {
          setConfirmingDelete(false);
          setDeleteError(null);
        }}
      >
        It moves to the recycle bin, where you can restore it for 30 days.
      </ConfirmDialog>
    </>
  );
}
