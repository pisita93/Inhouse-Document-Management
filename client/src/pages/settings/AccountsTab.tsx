import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { KeyRound, UserCheck, UserPlus, UserX } from 'lucide-react';
import { authApi, usersApi } from '../../api.js';
import { useAuth } from '../../auth/AuthProvider.js';
import { Button } from '../../components/ui/Button.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { Field } from '../../components/ui/Field.js';
import { errorMessage } from '../../lib/errors.js';
import { formatDate } from '../../lib/format.js';
import type { UserDTO } from '../../types.js';
import { IconAction, SettingsSection } from './common.js';

const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;
const PASSWORD_RULE = `Use ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`;
const USERNAME_HINT = 'Letters a–z, digits, dot, underscore or hyphen. Up to 40 characters.';
const ADD_MESSAGES = {
  VALIDATION:
    "That username isn't allowed. Use letters a–z, digits, dot, underscore or hyphen, up to 40 characters.",
};
const CHANGE_MESSAGES = { BAD_CREDENTIALS: 'Current password is wrong.' };

export function AccountsTab() {
  const { user: me } = useAuth();
  const [items, setItems] = useState<UserDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [switchingOff, setSwitchingOff] = useState<UserDTO | null>(null);
  const [resetting, setResetting] = useState<UserDTO | null>(null);
  const [isChangingOwn, setIsChangingOwn] = useState(false);

  const reload = useCallback(async () => setItems(await usersApi.list()), []);

  useEffect(() => {
    reload().catch((e) => setError(errorMessage(e)));
  }, [reload]);

  async function run(
    action: () => Promise<unknown>,
    messages?: Record<string, string>,
  ): Promise<boolean> {
    setError(null);
    try {
      await action();
      await reload();
      return true;
    } catch (e) {
      setError(errorMessage(e, messages));
      return false;
    }
  }

  async function add(username: string, password: string): Promise<boolean> {
    if (!isPasswordAllowed(password)) {
      setError(PASSWORD_RULE);
      return false;
    }
    return run(() => usersApi.create(username, password), ADD_MESSAGES);
  }

  return (
    <SettingsSection
      title="Accounts"
      description="Everyone with an account can use the DMS and manage accounts."
      error={error}
    >
      <AddAccountForm onAdd={add} />
      <table role="table" className="dms-table settings-table">
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">
              Username
            </th>
            <th role="columnheader" scope="col">
              Status
            </th>
            <th role="columnheader" scope="col">
              Created
            </th>
            <th role="columnheader" scope="col" className="is-actions">
              <span className="dms-visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {items.map((u) => (
            <AccountRow
              key={u.id}
              item={u}
              isSelf={u.id === me?.id}
              onChangeOwn={() => setIsChangingOwn(true)}
              onReset={() => setResetting(u)}
              onSwitchOff={() => setSwitchingOff(u)}
              onSwitchOn={() => run(() => usersApi.update(u.id, { disabled: false }))}
            />
          ))}
        </tbody>
      </table>

      <ConfirmDialog
        open={switchingOff != null}
        title={`Switch off ${switchingOff?.username ?? ''}?`}
        confirmLabel="Switch off"
        tone="danger"
        onCancel={() => setSwitchingOff(null)}
        onConfirm={async () => {
          const target = switchingOff!;
          setSwitchingOff(null);
          await run(() => usersApi.update(target.id, { disabled: true }));
        }}
      >
        They are signed out everywhere and can&apos;t sign in until switched back on.
      </ConfirmDialog>
      {resetting && <ResetPasswordDialog account={resetting} onClose={() => setResetting(null)} />}
      {isChangingOwn && <ChangePasswordDialog onClose={() => setIsChangingOwn(false)} />}
    </SettingsSection>
  );
}

interface AccountRowProps {
  item: UserDTO;
  isSelf: boolean;
  onChangeOwn: () => void;
  onReset: () => void;
  onSwitchOff: () => void;
  onSwitchOn: () => void;
}

function AccountRow({
  item,
  isSelf,
  onChangeOwn,
  onReset,
  onSwitchOff,
  onSwitchOn,
}: AccountRowProps) {
  const { username, disabled } = item;
  return (
    <tr role="row" className={disabled ? 'settings-row--disabled' : undefined}>
      <td role="cell">{isSelf ? `${username} (you)` : username}</td>
      <td role="cell">
        <span className={`dms-status dms-status--${disabled ? 'disabled' : 'active'}`}>
          {disabled ? 'Switched off' : 'Active'}
        </span>
      </td>
      <td role="cell" className="dms-mono" data-label="Created">
        {formatDate(item.createdAt)}
      </td>
      <td role="cell" className="is-actions">
        {isSelf ? (
          <IconAction
            icon={<KeyRound size={15} aria-hidden />}
            label="Change password"
            onClick={onChangeOwn}
          />
        ) : (
          <>
            <IconAction
              icon={<KeyRound size={15} aria-hidden />}
              label={`Reset password for ${username}`}
              onClick={onReset}
            />
            <IconAction
              icon={
                disabled ? <UserCheck size={15} aria-hidden /> : <UserX size={15} aria-hidden />
              }
              label={`Switch ${disabled ? 'on' : 'off'} ${username}`}
              onClick={disabled ? onSwitchOn : onSwitchOff}
            />
          </>
        )}
      </td>
    </tr>
  );
}

function AddAccountForm({
  onAdd,
}: {
  onAdd: (username: string, password: string) => Promise<boolean>;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setIsAdding(true);
    if (await onAdd(username, password)) {
      setUsername('');
      setPassword('');
    }
    setIsAdding(false);
  }

  return (
    <form className="settings-new-form" onSubmit={handleSubmit}>
      <Field id="account-username" label="Username" hint={USERNAME_HINT}>
        <input
          className="dms-input"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </Field>
      <NewPasswordField
        id="account-password"
        label="Password"
        value={password}
        onChange={setPassword}
      />
      <div className="settings-new-form__actions">
        <Button
          type="submit"
          variant="primary"
          icon={<UserPlus size={16} aria-hidden />}
          loading={isAdding}
        >
          Add account
        </Button>
      </div>
    </form>
  );
}

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** Checked here, because `maxLength` would cut a longer password short without saying so. */
function isPasswordAllowed(password: string): boolean {
  return password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX;
}

/** A password being chosen; whoever submits it checks the length. */
function NewPasswordField({ id, label, value, onChange }: PasswordFieldProps) {
  return (
    <Field id={id} label={label} hint={PASSWORD_RULE}>
      <input
        className="dms-input"
        type="password"
        autoComplete="new-password"
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

interface PasswordDialogProps {
  title: string;
  confirmLabel: string;
  newPassword: string;
  send: () => Promise<unknown>;
  messages?: Record<string, string>;
  onClose: () => void;
  children: ReactNode;
}

/** A confirmation with password fields; stays open, showing why, if the server refuses. */
function PasswordDialog({
  title,
  confirmLabel,
  newPassword,
  send,
  messages,
  onClose,
  children,
}: PasswordDialogProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function submit() {
    if (isBusy || !formRef.current?.reportValidity()) return;
    if (!isPasswordAllowed(newPassword)) {
      setError(PASSWORD_RULE);
      return;
    }
    setError(null);
    setIsBusy(true);
    try {
      await send();
      onClose();
    } catch (e) {
      setError(errorMessage(e, messages));
      setIsBusy(false);
    }
  }

  return (
    <ConfirmDialog
      open
      title={title}
      confirmLabel={confirmLabel}
      busy={isBusy}
      error={error}
      onCancel={onClose}
      onConfirm={submit}
    >
      <form
        ref={formRef}
        className="settings-dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {children}
        {/* Lets Enter submit; the visible button sits outside the form. */}
        <button type="submit" hidden />
      </form>
    </ConfirmDialog>
  );
}

function ResetPasswordDialog({ account, onClose }: { account: UserDTO; onClose: () => void }) {
  const [password, setPassword] = useState('');
  return (
    <PasswordDialog
      title={`Reset password for ${account.username}`}
      confirmLabel="Reset password"
      newPassword={password}
      send={() => usersApi.update(account.id, { password })}
      onClose={onClose}
    >
      <p>They are signed out everywhere.</p>
      <NewPasswordField
        id="reset-password"
        label="New password"
        value={password}
        onChange={setPassword}
      />
    </PasswordDialog>
  );
}

function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  return (
    <PasswordDialog
      title="Change your password"
      confirmLabel="Change password"
      newPassword={newPassword}
      send={() => authApi.changePassword(currentPassword, newPassword)}
      messages={CHANGE_MESSAGES}
      onClose={onClose}
    >
      <Field id="current-password" label="Current password">
        <input
          className="dms-input"
          type="password"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
      </Field>
      <NewPasswordField
        id="new-password"
        label="New password"
        value={newPassword}
        onChange={setNewPassword}
      />
    </PasswordDialog>
  );
}
