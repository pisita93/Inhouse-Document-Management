import { useState } from 'react';
import { bulkApi } from '../../api.js';
import { CategoryOptions } from '../../components/CategoryName.js';
import { TagChipInput } from '../../components/TagChipInput.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { Field } from '../../components/ui/Field.js';
import { countDocuments, type BulkKind } from '../../lib/bulkMessages.js';
import { errorMessage } from '../../lib/errors.js';
import type { BulkChange, BulkResultDTO, CategoryDTO } from '../../types.js';

interface BulkDialogProps {
  kind: BulkKind;
  ids: string[];
  categories: CategoryDTO[];
  /** True when a document among them is in a restricted category. */
  hasRestricted: boolean;
  onDone: (result: BulkResultDTO) => void;
  onClose: () => void;
}

const NO_CATEGORY = 'none';

const ERRORS: Record<string, string> = {
  VALIDATION:
    'A tag can have letters, digits, spaces, _ and -, and up to 40 characters. Add up to 20 tags.',
};

/** Sends one change to the server, and keeps the dialog open if that fails. */
function useBulkChange({ ids, onDone }: Pick<BulkDialogProps, 'ids' | 'onDone'>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(change: BulkChange['change']) {
    setBusy(true);
    setError(null);
    try {
      onDone(await bulkApi.change(ids, change));
    } catch (e) {
      setError(errorMessage(e, ERRORS));
      setBusy(false);
    }
  }
  return { busy, error, send };
}

function CategoryDialog({ ids, categories, hasRestricted, onDone, onClose }: BulkDialogProps) {
  const { busy, error, send } = useBulkChange({ ids, onDone });
  const [categoryId, setCategoryId] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const showsToEveryone =
    hasRestricted && categoryId && !categories.find((c) => c.id === categoryId)?.isRestricted;

  function confirm() {
    if (!categoryId) return setFieldError('Choose a category.');
    void send({ kind: 'category', categoryId: categoryId === NO_CATEGORY ? null : categoryId });
  }

  return (
    <ConfirmDialog
      open
      title={`Set the category of ${countDocuments(ids.length)}`}
      confirmLabel="Set category"
      busy={busy}
      error={error}
      onConfirm={confirm}
      onCancel={onClose}
    >
      <Field
        id="bulk-category"
        label="Category"
        error={fieldError}
        hint={
          showsToEveryone &&
          'Everyone will be able to see the documents that are restricted now, with their history and old versions.'
        }
      >
        <select
          className="dms-select"
          value={categoryId}
          disabled={busy}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setFieldError(null);
          }}
        >
          <option value="" disabled>
            Choose…
          </option>
          <CategoryOptions categories={categories} />
          <option value={NO_CATEGORY}>No category</option>
        </select>
      </Field>
    </ConfirmDialog>
  );
}

function TagsDialog({ ids, onDone, onClose }: BulkDialogProps) {
  const { busy, error, send } = useBulkChange({ ids, onDone });
  const [tagNames, setTagNames] = useState<string[]>([]);
  const [fieldError, setFieldError] = useState<string | null>(null);

  function confirm() {
    if (tagNames.length === 0) return setFieldError('Add at least one tag.');
    void send({ kind: 'addTags', tagNames });
  }

  return (
    <ConfirmDialog
      open
      title={`Add tags to ${countDocuments(ids.length)}`}
      confirmLabel="Add tags"
      busy={busy}
      error={error}
      onConfirm={confirm}
      onCancel={onClose}
    >
      <Field
        id="bulk-tags"
        label="Tags"
        hint="Press Enter after each one. The tags they have already stay."
        error={fieldError}
      >
        <TagChipInput
          value={tagNames}
          addOnBlur
          onChange={(next) => {
            setTagNames(next);
            setFieldError(null);
          }}
        />
      </Field>
    </ConfirmDialog>
  );
}

function DeleteDialog({ ids, onDone, onClose }: BulkDialogProps) {
  const { busy, error, send } = useBulkChange({ ids, onDone });
  return (
    <ConfirmDialog
      open
      title={`Move ${countDocuments(ids.length)} to the recycle bin?`}
      confirmLabel="Delete"
      tone="danger"
      busy={busy}
      error={error}
      onConfirm={() => void send({ kind: 'delete' })}
      onCancel={onClose}
    >
      You can restore them from there for 30 days.
    </ConfirmDialog>
  );
}

const DIALOGS = { category: CategoryDialog, addTags: TagsDialog, delete: DeleteDialog };

/** The question before a change to several documents. */
export function BulkDialog(props: BulkDialogProps) {
  const Dialog = DIALOGS[props.kind];
  return <Dialog {...props} />;
}
