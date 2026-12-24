import { useEffect, useState } from 'react';
import { categoriesApi, usersApi } from '../../api.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { countDocuments } from '../../lib/bulkMessages.js';
import { errorMessage } from '../../lib/errors.js';
import type { CategoryDTO, UserDTO } from '../../types.js';

interface CategoryAccessProps {
  category: CategoryDTO;
  onSaved: () => void;
  onClose: () => void;
}

/** Who can see one category: everyone, or the admins and the chosen members. */
export function CategoryAccess({ category, onSaved, onClose }: CategoryAccessProps) {
  const [isRestricted, setIsRestricted] = useState(category.isRestricted);
  const [memberIds, setMemberIds] = useState(category.memberIds ?? []);
  const [users, setUsers] = useState<UserDTO[] | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isCurrent = true;
    usersApi.list().then(
      (all) => isCurrent && setUsers(all),
      (e) => isCurrent && setError(errorMessage(e)),
    );
    return () => {
      isCurrent = false;
    };
  }, []);

  const documentCount = category.documentCount ?? 0;
  // Someone who was switched off can be taken off the list, but not added to it.
  const people = users?.filter(
    (u) => u.role === 'member' && (!u.disabled || category.memberIds?.includes(u.id)),
  );

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await categoriesApi.patch(
        category.id,
        isRestricted ? { isRestricted, memberIds } : { isRestricted },
      );
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  }

  function toggle(id: string) {
    setMemberIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  if (isAsking) {
    return (
      <ConfirmDialog
        key="ask"
        open
        title={`Show ${countDocuments(documentCount)} to everyone?`}
        confirmLabel="Show to everyone"
        busy={busy}
        error={error}
        onConfirm={() => void save()}
        onCancel={() => {
          setError(null);
          setIsAsking(false);
        }}
      >
        Everyone who can sign in will see what is in {category.name}, with its history and old
        versions.
      </ConfirmDialog>
    );
  }

  return (
    <ConfirmDialog
      key="choose"
      open
      title={`Who can see ${category.name}`}
      confirmLabel="Save"
      busy={busy}
      error={error}
      onConfirm={() => {
        if (category.isRestricted && !isRestricted && documentCount > 0) setIsAsking(true);
        else void save();
      }}
      onCancel={onClose}
    >
      <fieldset className="settings-access" disabled={busy}>
        <legend className="dms-visually-hidden">Who can see it</legend>
        <label className="settings-check">
          <input
            type="radio"
            name="category-access"
            checked={!isRestricted}
            onChange={() => setIsRestricted(false)}
          />
          Everyone
        </label>
        <label className="settings-check">
          <input
            type="radio"
            name="category-access"
            checked={isRestricted}
            onChange={() => setIsRestricted(true)}
          />
          Only these people
        </label>
        {isRestricted && people && (
          <div className="settings-access__people" role="group" aria-label="People">
            {people.map((u) => (
              <label key={u.id} className="settings-check">
                <input
                  type="checkbox"
                  checked={memberIds.includes(u.id)}
                  onChange={() => toggle(u.id)}
                />
                <span>
                  {u.username}
                  {u.disabled && <span className="dms-muted"> (switched off)</span>}
                </span>
              </label>
            ))}
            {people.length === 0 && (
              <p>There are no members yet. Add them, or change a role, in Accounts.</p>
            )}
          </div>
        )}
      </fieldset>
      {isRestricted && memberIds.length === 0 && <p>Only admins can see this category.</p>}
      <p>Admins always see everything.</p>
    </ConfirmDialog>
  );
}
