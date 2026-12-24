import { useCallback, useEffect, useState } from 'react';
import { Pencil, Tags, Trash2 } from 'lucide-react';
import { tagsApi } from '../../api.js';
import { Button } from '../../components/ui/Button.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { errorMessage } from '../../lib/errors.js';
import type { TagDTO } from '../../types.js';
import { IconAction, SettingsSection } from './common.js';

const MESSAGES = { NAME_TAKEN: 'A tag with this name already exists.' };
const fail = (e: unknown) => errorMessage(e, MESSAGES);

const usage = (n: number) => `${n} ${n === 1 ? 'document' : 'documents'}`;

export function TagsTab() {
  const [items, setItems] = useState<TagDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<TagDTO | null>(null);

  const reload = useCallback(async () => {
    const res = await tagsApi.list();
    setItems(res.items);
    setLoaded(true);
  }, []);

  useEffect(() => {
    reload().catch((e) => setError(fail(e)));
  }, [reload]);

  async function run(action: () => Promise<unknown>): Promise<boolean> {
    setError(null);
    try {
      await action();
      await reload();
      return true;
    } catch (e) {
      setError(fail(e));
      return false;
    }
  }

  return (
    <SettingsSection
      title="Tags"
      description="Tags are created from the upload form. Rename one here to fix a typo everywhere it's used."
      error={error}
    >
      {loaded && items.length === 0 ? (
        <EmptyState icon={<Tags size={28} strokeWidth={1.5} />} title="No tags yet">
          Add tags while uploading a document and they will appear here.
        </EmptyState>
      ) : (
        <table role="table" className="dms-table settings-table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">
                Name
              </th>
              <th role="columnheader" scope="col" className="is-num">
                Used by
              </th>
              <th role="columnheader" scope="col" className="is-actions">
                <span className="dms-visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {items.map((t) => (
              <TagRow
                key={t.id}
                item={t}
                onRename={(name) => run(() => tagsApi.rename(t.id, name))}
                onDelete={() => setDeleting(t)}
              />
            ))}
          </tbody>
        </table>
      )}

      <ConfirmDialog
        open={deleting != null}
        title={`Delete tag “${deleting?.name ?? ''}”?`}
        confirmLabel="Delete tag"
        tone="danger"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          const target = deleting!;
          setDeleting(null);
          await run(() => tagsApi.remove(target.id));
        }}
      >
        It will be removed from {usage(deleting?.usageCount ?? 0)}, and from any in the recycle bin.
        The documents themselves are kept.
      </ConfirmDialog>
    </SettingsSection>
  );
}

interface TagRowProps {
  item: TagDTO;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => void;
}

function TagRow({ item, onRename, onDelete }: TagRowProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);

  return (
    <tr role="row" className={editing ? 'settings-row--editing' : undefined}>
      <td role="cell">
        {editing ? (
          <input
            className="dms-input"
            aria-label="Tag name"
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
          />
        ) : (
          <span className="dms-tag">{item.name}</span>
        )}
      </td>
      <td role="cell" className="is-num dms-muted">
        {usage(item.usageCount ?? 0)}
      </td>
      <td role="cell" className="is-actions">
        {editing ? (
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                if (await onRename(name.trim())) setEditing(false);
              }}
            >
              Save
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setName(item.name);
                setEditing(false);
              }}
            >
              Cancel
            </Button>
          </>
        ) : (
          <>
            <IconAction
              icon={<Pencil size={15} aria-hidden />}
              label={`Rename ${item.name}`}
              onClick={() => setEditing(true)}
            />
            <IconAction
              icon={<Trash2 size={15} aria-hidden />}
              label={`Delete ${item.name}`}
              tone="danger-ghost"
              onClick={onDelete}
            />
          </>
        )}
      </td>
    </tr>
  );
}
