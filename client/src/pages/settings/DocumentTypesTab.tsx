import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Pencil, Plus } from 'lucide-react';
import { documentTypesApi } from '../../api.js';
import { Button } from '../../components/ui/Button.js';
import { Field } from '../../components/ui/Field.js';
import { errorMessage } from '../../lib/errors.js';
import type { DocumentTypeDTO } from '../../types.js';
import { IconAction, SettingsSection, StatusCell, nextSortOrder } from './common.js';

const MESSAGES = { NAME_TAKEN: 'A document type with this ID already exists.' };
const fail = (e: unknown) => errorMessage(e, MESSAGES);
const LOCKED_HINT = "Set when the type is created; can't be changed";

/** "Tax Form (2026)" → "tax_form_2026", matching the server's id rule. */
export function suggestTypeId(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[0-9_]+/, '');
  return slug.slice(0, 40);
}

export function DocumentTypesTab() {
  const [items, setItems] = useState<DocumentTypeDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const reload = useCallback(async () => {
    const res = await documentTypesApi.list(true);
    setItems(res.items);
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
      title="Document types"
      description="Types decide which fields the upload form asks for. Types can be disabled but not deleted, because existing documents use them."
      error={error}
      action={
        <Button
          variant="primary"
          icon={<Plus size={16} aria-hidden />}
          onClick={() => setCreating(true)}
          disabled={creating}
        >
          New type
        </Button>
      }
    >
      {creating && (
        <NewTypeForm
          initialSortOrder={nextSortOrder(items)}
          onCancel={() => setCreating(false)}
          onCreate={async (input) => {
            if (await run(() => documentTypesApi.create(input))) setCreating(false);
          }}
        />
      )}
      <table role="table" className="dms-table settings-table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">
              Type
            </th>
            <th role="columnheader" scope="col">
              Financial fields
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
          {items.map((t) => (
            <TypeRow
              key={t.id}
              item={t}
              onSave={(label) => run(() => documentTypesApi.patch(t.id, { label }))}
              onToggle={() =>
                run(() =>
                  documentTypesApi.patch(t.id, {
                    disabledAt: t.disabledAt ? null : new Date().toISOString(),
                  }),
                )
              }
            />
          ))}
        </tbody>
      </table>
    </SettingsSection>
  );
}

interface TypeRowProps {
  item: DocumentTypeDTO;
  onSave: (label: string) => Promise<boolean>;
  onToggle: () => void;
}

function TypeRow({ item, onSave, onToggle }: TypeRowProps) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(item.label);

  const viewClass = item.disabledAt ? 'settings-row--disabled' : undefined;
  const rowClass = editing ? 'settings-row--editing' : viewClass;

  return (
    <tr role="row" className={rowClass}>
      <td role="cell">
        {editing ? (
          <input
            className="dms-input"
            aria-label="Type label"
            value={label}
            autoFocus
            onChange={(e) => setLabel(e.target.value)}
          />
        ) : (
          <span className="settings-type">
            <span>{item.label}</span>
            <span className="dms-mono dms-muted settings-type__id">{item.id}</span>
          </span>
        )}
      </td>
      <td role="cell" data-label="Financial fields">
        <span className="settings-locked" title={LOCKED_HINT}>
          {item.requiresFinancial ? 'Yes' : 'No'}
          <Lock size={12} aria-hidden />
          <span className="dms-visually-hidden">({LOCKED_HINT})</span>
        </span>
      </td>
      <td role="cell" className="is-num dms-mono" data-label="Sort order">
        {item.sortOrder}
      </td>
      <td role="cell">
        <StatusCell disabledAt={item.disabledAt} />
      </td>
      <td role="cell" className="is-actions">
        {editing ? (
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                if (await onSave(label.trim())) setEditing(false);
              }}
            >
              Save
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setLabel(item.label);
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
              label={`Rename ${item.label}`}
              onClick={() => setEditing(true)}
            />
            <IconAction
              icon={
                item.disabledAt ? <Eye size={15} aria-hidden /> : <EyeOff size={15} aria-hidden />
              }
              label={`${item.disabledAt ? 'Enable' : 'Disable'} ${item.label}`}
              onClick={onToggle}
            />
          </>
        )}
      </td>
    </tr>
  );
}

interface NewTypeInput {
  id: string;
  label: string;
  requiresFinancial: boolean;
  sortOrder: number;
}

function NewTypeForm({
  initialSortOrder,
  onCreate,
  onCancel,
}: {
  initialSortOrder: number;
  onCreate: (v: NewTypeInput) => void;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState('');
  const [id, setId] = useState('');
  const [idTouched, setIdTouched] = useState(false);
  const [requiresFinancial, setRequiresFinancial] = useState(false);
  const [sortOrder, setSortOrder] = useState(initialSortOrder);

  function submit(e: FormEvent) {
    e.preventDefault();
    onCreate({ id, label: label.trim(), requiresFinancial, sortOrder });
  }

  return (
    <form className="settings-new-form" onSubmit={submit} aria-label="New document type">
      <Field id="new-type-label" label="Label">
        <input
          className="dms-input"
          value={label}
          autoFocus
          required
          onChange={(e) => {
            setLabel(e.target.value);
            if (!idTouched) setId(suggestTypeId(e.target.value));
          }}
        />
      </Field>
      <Field
        id="new-type-id"
        label="ID"
        hint="Lowercase letters, digits and _. Can't be changed later."
      >
        <input
          className="dms-input dms-mono"
          value={id}
          required
          pattern="[a-z][a-z0-9_]{0,39}"
          onChange={(e) => {
            setIdTouched(true);
            setId(e.target.value);
          }}
        />
      </Field>
      <Field id="new-type-sort" label="Sort order">
        <input
          type="number"
          className="dms-input settings-sort-input"
          value={sortOrder}
          onChange={(e) => setSortOrder(Number(e.target.value))}
        />
      </Field>
      <label className="settings-check">
        <input
          type="checkbox"
          checked={requiresFinancial}
          onChange={(e) => setRequiresFinancial(e.target.checked)}
        />
        <span>
          Requires financial details
          <span className="dms-field__hint">
            Asks for invoice date, amount and currency. Can&apos;t be changed later.
          </span>
        </span>
      </label>
      <div className="settings-new-form__actions">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" type="submit">
          Create type
        </Button>
      </div>
    </form>
  );
}
