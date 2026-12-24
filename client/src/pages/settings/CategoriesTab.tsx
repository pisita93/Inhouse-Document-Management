import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, FolderTree, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { categoriesApi } from '../../api.js';
import { CategoryName } from '../../components/CategoryName.js';
import { Button } from '../../components/ui/Button.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { EmptyState } from '../../components/ui/EmptyState.js';
import { errorMessage } from '../../lib/errors.js';
import type { CategoryDTO } from '../../types.js';
import { CategoryAccess } from './CategoryAccess.js';
import { IconAction, SettingsSection, StatusCell, nextSortOrder } from './common.js';

const MESSAGES = { NAME_TAKEN: 'A category with this name already exists.' };
const fail = (e: unknown) => errorMessage(e, MESSAGES);

export function CategoriesTab() {
  const [items, setItems] = useState<CategoryDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [sharing, setSharing] = useState<CategoryDTO | null>(null);
  const [deleting, setDeleting] = useState<CategoryDTO | null>(null);

  const reload = useCallback(async () => {
    const res = await categoriesApi.list(true);
    setItems(res.items);
    setLoaded(true);
    return res.items;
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

  /** With the category as it is now: what the dialog says depends on its documents and its list. */
  async function openAccess(id: string) {
    setError(null);
    try {
      const item = (await reload()).find((c) => c.id === id);
      if (item) setSharing(item);
      else setError(errorMessage({ code: 'NOT_FOUND' }));
    } catch (e) {
      setError(fail(e));
    }
  }

  return (
    <SettingsSection
      title="Categories"
      description="Group documents by department or purpose. Disabled categories stay on existing documents but can't be chosen for new uploads."
      error={error}
      action={
        <Button
          variant="primary"
          icon={<Plus size={16} aria-hidden />}
          onClick={() => setCreating(true)}
          disabled={creating}
        >
          New category
        </Button>
      }
    >
      {loaded && items.length === 0 && !creating ? (
        <EmptyState icon={<FolderTree size={28} strokeWidth={1.5} />} title="No categories yet">
          Create one to start grouping documents.
        </EmptyState>
      ) : (
        <table role="table" className="dms-table settings-table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">
                Name
              </th>
              <th role="columnheader" scope="col" className="is-num">
                Sort order
              </th>
              <th role="columnheader" scope="col">
                Status
              </th>
              <th role="columnheader" scope="col" className="is-actions">
                <span className="dms-visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {creating && (
              <NewCategoryRow
                initialSortOrder={nextSortOrder(items)}
                onCancel={() => setCreating(false)}
                onCreate={async (input) => {
                  if (await run(() => categoriesApi.create(input))) setCreating(false);
                }}
              />
            )}
            {items.map((c) => (
              <CategoryRow
                key={c.id}
                item={c}
                onSave={(patch) => run(() => categoriesApi.patch(c.id, patch))}
                onToggle={() =>
                  run(() =>
                    categoriesApi.patch(c.id, {
                      disabledAt: c.disabledAt ? null : new Date().toISOString(),
                    }),
                  )
                }
                onAccess={() => void openAccess(c.id)}
                onDelete={() => setDeleting(c)}
              />
            ))}
          </tbody>
        </table>
      )}

      {sharing && (
        <CategoryAccess
          category={sharing}
          onSaved={() => {
            setSharing(null);
            reload().catch((e) => setError(fail(e)));
          }}
          onClose={() => setSharing(null)}
        />
      )}

      <ConfirmDialog
        open={deleting != null}
        title={`Delete category “${deleting?.name ?? ''}”?`}
        confirmLabel="Delete category"
        tone="danger"
        onCancel={() => setDeleting(null)}
        onConfirm={async () => {
          const target = deleting!;
          setDeleting(null);
          await run(() => categoriesApi.remove(target.id));
        }}
      >
        Documents in this category keep their files but lose the category. To only hide it from
        uploads, disable it instead.
      </ConfirmDialog>
    </SettingsSection>
  );
}

interface CategoryInput {
  name: string;
  sortOrder: number;
}

function CategoryFields({
  value,
  onChange,
  autoFocus,
}: {
  value: CategoryInput;
  onChange: (v: CategoryInput) => void;
  autoFocus?: boolean;
}) {
  return (
    <>
      <td role="cell">
        <input
          className="dms-input"
          aria-label="Category name"
          value={value.name}
          autoFocus={autoFocus}
          required
          onChange={(e) => onChange({ ...value, name: e.target.value })}
        />
      </td>
      <td role="cell" className="is-num" data-label="Sort order">
        <input
          type="number"
          className="dms-input settings-sort-input"
          aria-label="Sort order"
          value={value.sortOrder}
          onChange={(e) => onChange({ ...value, sortOrder: Number(e.target.value) })}
        />
      </td>
    </>
  );
}

function NewCategoryRow({
  initialSortOrder,
  onCreate,
  onCancel,
}: {
  initialSortOrder: number;
  onCreate: (v: CategoryInput) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState<CategoryInput>({ name: '', sortOrder: initialSortOrder });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (value.name.trim()) onCreate({ ...value, name: value.name.trim() });
  };
  return (
    <tr role="row" className="settings-row--editing">
      <CategoryFields value={value} onChange={setValue} autoFocus />
      <td role="cell" className="dms-muted">
        New
      </td>
      <td role="cell" className="is-actions">
        <Button size="sm" variant="primary" onClick={() => submit()}>
          Create
        </Button>
        <Button size="sm" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </td>
    </tr>
  );
}

interface CategoryRowProps {
  item: CategoryDTO;
  onSave: (patch: CategoryInput) => Promise<boolean>;
  onToggle: () => void;
  onAccess: () => void;
  onDelete: () => void;
}

function CategoryRow({ item, onSave, onToggle, onAccess, onDelete }: CategoryRowProps) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState<CategoryInput>({ name: item.name, sortOrder: item.sortOrder });

  if (editing) {
    return (
      <tr role="row" className="settings-row--editing">
        <CategoryFields value={value} onChange={setValue} autoFocus />
        <td role="cell">
          <StatusCell disabledAt={item.disabledAt} />
        </td>
        <td role="cell" className="is-actions">
          <Button
            size="sm"
            variant="secondary"
            onClick={async () => {
              if (await onSave(value)) setEditing(false);
            }}
          >
            Save
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setValue({ name: item.name, sortOrder: item.sortOrder });
              setEditing(false);
            }}
          >
            Cancel
          </Button>
        </td>
      </tr>
    );
  }

  return (
    <tr role="row" className={item.disabledAt ? 'settings-row--disabled' : undefined}>
      <td role="cell">
        <CategoryName category={item} />
      </td>
      <td role="cell" className="is-num dms-mono" data-label="Sort order">
        {item.sortOrder}
      </td>
      <td role="cell">
        <StatusCell disabledAt={item.disabledAt} />
      </td>
      <td role="cell" className="is-actions">
        <IconAction
          icon={<Pencil size={15} aria-hidden />}
          label={`Edit ${item.name}`}
          onClick={() => setEditing(true)}
        />
        <IconAction
          icon={<Users size={15} aria-hidden />}
          label={`Who can see ${item.name}`}
          onClick={onAccess}
        />
        <IconAction
          icon={item.disabledAt ? <Eye size={15} aria-hidden /> : <EyeOff size={15} aria-hidden />}
          label={`${item.disabledAt ? 'Enable' : 'Disable'} ${item.name}`}
          onClick={onToggle}
        />
        <IconAction
          icon={<Trash2 size={15} aria-hidden />}
          label={`Delete ${item.name}`}
          tone="danger-ghost"
          onClick={onDelete}
        />
      </td>
    </tr>
  );
}
