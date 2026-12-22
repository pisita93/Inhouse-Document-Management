import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, Trash2 } from 'lucide-react';
import { binApi } from '../../api.js';
import { Button } from '../../components/ui/Button.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { errorMessage } from '../../lib/errors.js';
import { formatDate, formatTimeLeft } from '../../lib/format.js';
import type { DeletedDocumentDTO } from '../../types.js';
import { IconAction, SettingsSection } from './common.js';

const messageFor = (e: unknown, doc: DeletedDocumentDTO): string =>
  errorMessage(e, { NOT_FOUND: `${doc.documentName} is no longer in the recycle bin.` });

export function RecycleBinTab() {
  const [items, setItems] = useState<DeletedDocumentDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState<DeletedDocumentDTO | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<DeletedDocumentDTO | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      binApi
        .list()
        .then((res) => setItems(res.items))
        .catch((e) => setError(errorMessage(e))),
    [],
  );
  useEffect(() => {
    void reload();
  }, [reload]);

  const drop = (doc: DeletedDocumentDTO) =>
    setItems((list) => list?.filter((d) => d.id !== doc.id) ?? null);

  async function restore(doc: DeletedDocumentDTO) {
    setError(null);
    setRestored(null);
    setBusyId(doc.id);
    try {
      await binApi.restore(doc.id);
      drop(doc);
      setRestored(doc);
    } catch (e) {
      setError(messageFor(e, doc));
      // Someone else may have restored or removed it.
      await reload();
    } finally {
      setBusyId(null);
    }
  }

  async function removeForever(doc: DeletedDocumentDTO) {
    setRemoveError(null);
    setBusyId(doc.id);
    try {
      await binApi.remove(doc.id);
      drop(doc);
      setRemoving(null);
    } catch (e) {
      setRemoveError(messageFor(e, doc));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <SettingsSection
      title="Recycle bin"
      description="Deleted documents stay here for 30 days. After that they are removed for good."
      error={error}
    >
      <p role="status" className="settings-bin__status">
        {restored && (
          <>
            Restored <Link to={`/documents/${restored.id}`}>{restored.documentName}</Link>.
          </>
        )}
      </p>
      {items?.length === 0 && (
        <EmptyState
          icon={<Trash2 size={28} strokeWidth={1.5} />}
          title="The recycle bin is empty."
        />
      )}
      {items && items.length > 0 && (
        <table className="dms-table">
          <thead>
            <tr>
              <th scope="col">Document</th>
              <th scope="col" className="is-actions">
                <span className="dms-visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((doc) => (
              <BinRow
                key={doc.id}
                doc={doc}
                busy={busyId === doc.id && removing === null}
                onRestore={() => restore(doc)}
                onRemove={() => {
                  setRemoveError(null);
                  setRemoving(doc);
                }}
              />
            ))}
          </tbody>
        </table>
      )}

      <ConfirmDialog
        open={removing !== null}
        title={`Delete “${removing?.documentName ?? ''}” forever?`}
        confirmLabel="Delete forever"
        tone="danger"
        busy={removing !== null && busyId === removing.id}
        error={removeError}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && void removeForever(removing)}
      >
        The file, its earlier versions and its history are removed. This can&apos;t be undone.
      </ConfirmDialog>
    </SettingsSection>
  );
}

interface BinRowProps {
  doc: DeletedDocumentDTO;
  busy: boolean;
  onRestore: () => void;
  onRemove: () => void;
}

function BinRow({ doc, busy, onRestore, onRemove }: BinRowProps) {
  const by = doc.deletedByName ? ` by ${doc.deletedByName}` : '';
  return (
    <tr>
      <td>
        <p className="settings-bin__name">{doc.documentName}</p>
        <p className="dms-muted">{`Deleted${by} on ${formatDate(doc.deletedAt)}`}</p>
        <p className="dms-muted">{formatTimeLeft(doc.expiresAt)}</p>
      </td>
      <td className="is-actions">
        <Button
          size="sm"
          icon={<RotateCcw size={15} aria-hidden />}
          aria-label={`Restore ${doc.documentName}`}
          loading={busy}
          onClick={onRestore}
        >
          Restore
        </Button>
        <IconAction
          icon={<Trash2 size={15} aria-hidden />}
          label={`Delete ${doc.documentName} forever`}
          tone="danger-ghost"
          onClick={onRemove}
        />
      </td>
    </tr>
  );
}
