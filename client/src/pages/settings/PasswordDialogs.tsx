import { useRef, useState, type ReactNode } from 'react';
import { authApi, usersApi } from '../../api.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { Field } from '../../components/ui/Field.js';
import { errorMessage } from '../../lib/errors.js';
import type { UserDTO } from '../../types.js';

const PASSWORD_MIN = 8;
const PASSWORD_MAX = 200;
export const PASSWORD_RULE = `Use ${PASSWORD_MIN} to ${PASSWORD_MAX} characters.`;
const CHANGE_MESSAGES = { BAD_CREDENTIALS: 'Current password is wrong.' };

interface PasswordFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}

/** Checked here, because `maxLength` would cut a longer password short without saying so. */
export function isPasswordAllowed(password: string): boolean {
  return password.length >= PASSWORD_MIN && password.length <= PASSWORD_MAX;
}

/** A password being chosen; whoever submits it checks the length. */
export function NewPasswordField({ id, label, value, onChange }: PasswordFieldProps) {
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

export function ResetPasswordDialog({
  account,
  onClose,
}: {
  account: UserDTO;
  onClose: () => void;
}) {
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

export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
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
