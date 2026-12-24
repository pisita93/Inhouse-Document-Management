import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RotateCcw, Trash2 } from 'lucide-react';
import { binApi } from '../../api.js';
import { useAuth } from '../../auth/AuthProvider.js';
import { Button } from '../../components/ui/Button.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { errorMessage } from '../../lib/errors.js';
import { formatDate, formatTimeLeft } from '../../lib/format.js';
import type { DeletedDocumentDTO } from '../../types.js';
import { IconAction, SettingsSection } from './common.js';

const messageFor = (e: unknown, doc: DeletedDocumentDTO): string =>
  errorMessage(e, { NOT_FOUND: `${doc.documentName} is no longer in the recycle bin.` });

interface Done {
  action: 'restored' | 'removed';
  doc: DeletedDocumentDTO;
}

export function RecycleBinTab() {
  const { isAdmin } = useAuth();
  const [items, setItems] = useState<DeletedDocumentDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [restoringIds, setRestoringIds] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState<DeletedDocumentDTO | null>(null);
  const [isRemoveBusy, setIsRemoveBusy] = useState(false);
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

  // The row that had focus is gone. Leave focus alone if it has already moved on.
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (done && document.activeElement === document.body) statusRef.current?.focus();
  }, [done]);

  const drop = (doc: DeletedDocumentDTO) =>
    setItems((list) => list?.filter((d) => d.id !== doc.id) ?? null);

  async function restore(doc: DeletedDocumentDTO) {
    setError(null);
    setDone(null);
    setRestoringIds((ids) => new Set([...ids, doc.id]));
    try {
      await binApi.restore(doc.id);
      drop(doc);
      setDone({ action: 'restored', doc });
    } catch (e) {
      setError(messageFor(e, doc));
      // Someone else may have restored or removed it.
      await reload();
    } finally {
      setRestoringIds((ids) => new Set([...ids].filter((id) => id !== doc.id)));
    }
  }

  async function removeForever(doc: DeletedDocumentDTO) {
    setRemoveError(null);
    setIsRemoveBusy(true);
    try {
      await binApi.remove(doc.id);
      drop(doc);
      setRemoving(null);
      setDone({ action: 'removed', doc });
    } catch (e) {
      setRemoveError(messageFor(e, doc));
      await reload();
    } finally {
      setIsRemoveBusy(false);
    }
  }

  return (
    <SettingsSection
      title="Recycle bin"
      description="Deleted documents stay here for 30 days. After that they are removed for good."
      error={error}
    >
      <p ref={statusRef} role="status" tabIndex={-1} className="settings-bin__status">
        {done?.action === 'restored' && (
          <>
            Restored <Link to={`/documents/${done.doc.id}`}>{done.doc.documentName}</Link>.
          </>
        )}
        {done?.action === 'removed' && `Deleted ${done.doc.documentName} for good.`}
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
                busy={restoringIds.has(doc.id)}
                onRestore={() => restore(doc)}
                onRemove={
                  isAdmin
                    ? () => {
                        setRemoveError(null);
                        setRemoving(doc);
                      }
                    : undefined
                }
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
        busy={isRemoveBusy}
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
  /** Left out for members: only admins remove a document for good. */
  onRemove?: () => void;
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
        {onRemove && (
          <IconAction
            icon={<Trash2 size={15} aria-hidden />}
            label={`Delete ${doc.documentName} forever`}
            tone="danger-ghost"
            onClick={onRemove}
          />
        )}
      </td>
    </tr>
  );
}
