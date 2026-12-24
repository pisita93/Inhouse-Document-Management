import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { KeyRound, UserCheck, UserPlus, UserX } from 'lucide-react';
import { usersApi } from '../../api.js';
import { useAuth } from '../../auth/AuthProvider.js';
import { Button } from '../../components/ui/Button.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { Field } from '../../components/ui/Field.js';
import { errorMessage } from '../../lib/errors.js';
import { formatDate } from '../../lib/format.js';
import { RoleSchema, type Role, type UserDTO } from '../../types.js';
import { IconAction, SettingsSection } from './common.js';
import {
  ChangePasswordDialog,
  isPasswordAllowed,
  NewPasswordField,
  PASSWORD_RULE,
  ResetPasswordDialog,
} from './PasswordDialogs.js';

const USERNAME_HINT = 'Letters a–z, digits, dot, underscore or hyphen. Up to 40 characters.';
const ADD_MESSAGES = {
  VALIDATION:
    "That username isn't allowed. Use letters a–z, digits, dot, underscore or hyphen, up to 40 characters.",
};

interface NewAccount {
  username: string;
  password: string;
  role: Role;
}

interface RunOptions {
  messages?: Record<string, string>;
  after?: () => Promise<void>;
}

type AskedAbout = { kind: 'switchOff' | 'reset'; account: UserDTO } | { kind: 'giveUpRights' };

const ROLE_LABELS: Record<Role, string> = { admin: 'Admin', member: 'Member' };

const isActiveAdmin = (u: UserDTO): boolean => u.role === 'admin' && !u.disabled;

export function AccountsTab() {
  const { user, isAdmin } = useAuth();
  if (!user) return null;
  return isAdmin ? <AllAccounts me={user} /> : <OwnAccount me={user} />;
}

/** For members, who can do nothing here but change their password. */
function OwnAccount({ me }: { me: UserDTO }) {
  const [isChanging, setIsChanging] = useState(false);
  return (
    <SettingsSection
      title="Accounts"
      description="This is your account. To add people or change a role, ask an admin."
    >
      <AccountsTable>
        <AccountRow
          item={me}
          isSelf
          role={ROLE_LABELS[me.role]}
          actions={<ChangeOwnPassword onClick={() => setIsChanging(true)} />}
        />
      </AccountsTable>
      {isChanging && <ChangePasswordDialog onClose={() => setIsChanging(false)} />}
    </SettingsSection>
  );
}

function AllAccounts({ me }: { me: UserDTO }) {
  const { refresh } = useAuth();
  const [items, setItems] = useState<UserDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [asked, setAsked] = useState<AskedAbout | null>(null);
  const [isChangingOwn, setIsChangingOwn] = useState(false);

  const reload = useCallback(async () => setItems(await usersApi.list()), []);

  useEffect(() => {
    reload().catch((e) => setError(errorMessage(e)));
  }, [reload]);

  /** `after` is what to load once it is done: the list, unless given. */
  async function run(
    action: () => Promise<unknown>,
    { messages, after = reload }: RunOptions = {},
  ): Promise<boolean> {
    setError(null);
    try {
      await action();
      await after();
      return true;
    } catch (e) {
      setError(errorMessage(e, messages));
      return false;
    }
  }

  async function add({ username, password, role }: NewAccount): Promise<boolean> {
    if (!isPasswordAllowed(password)) {
      setError(PASSWORD_RULE);
      return false;
    }
    return run(() => usersApi.create(username, password, role), { messages: ADD_MESSAGES });
  }

  function changeRole(account: UserDTO, role: Role) {
    if (account.id === me.id) setAsked({ kind: 'giveUpRights' });
    else void run(() => usersApi.update(account.id, { role }));
  }

  const isOnlyAdmin = items.filter(isActiveAdmin).length === 1;
  const close = () => setAsked(null);
  const switchingOff = asked?.kind === 'switchOff' ? asked.account : null;

  return (
    <SettingsSection
      title="Accounts"
      description="Admins manage the DMS and see every document. Members work with documents."
      error={error}
    >
      <AddAccountForm onAdd={add} />
      <AccountsTable>
        {items.map((u) => (
          <AccountRow
            key={u.id}
            item={u}
            isSelf={u.id === me.id}
            role={
              <RoleSelect
                account={u}
                isLocked={isOnlyAdmin && isActiveAdmin(u)}
                onChange={(role) => changeRole(u, role)}
              />
            }
            actions={
              u.id === me.id ? (
                <ChangeOwnPassword onClick={() => setIsChangingOwn(true)} />
              ) : (
                <OtherAccountActions
                  account={u}
                  onReset={() => setAsked({ kind: 'reset', account: u })}
                  onSwitchOff={() => setAsked({ kind: 'switchOff', account: u })}
                  onSwitchOn={() => void run(() => usersApi.update(u.id, { disabled: false }))}
                />
              )
            }
          />
        ))}
      </AccountsTable>

      <ConfirmDialog
        open={switchingOff !== null}
        title={`Switch off ${switchingOff?.username ?? ''}?`}
        confirmLabel="Switch off"
        tone="danger"
        onCancel={close}
        onConfirm={() => {
          close();
          void run(() => usersApi.update(switchingOff!.id, { disabled: true }));
        }}
      >
        They are signed out everywhere and can&apos;t sign in until switched back on.
      </ConfirmDialog>
      <ConfirmDialog
        open={asked?.kind === 'giveUpRights'}
        title="Give up your admin rights?"
        confirmLabel="Become a member"
        tone="danger"
        onCancel={close}
        onConfirm={() => {
          close();
          // The list of accounts is for admins only from here on.
          void run(() => usersApi.update(me.id, { role: 'member' }), { after: refresh });
        }}
      >
        You can&apos;t undo this yourself: another admin has to make you one again.
      </ConfirmDialog>
      {asked?.kind === 'reset' && <ResetPasswordDialog account={asked.account} onClose={close} />}
      {isChangingOwn && <ChangePasswordDialog onClose={() => setIsChangingOwn(false)} />}
    </SettingsSection>
  );
}

function AccountsTable({ children }: { children: ReactNode }) {
  return (
    <table role="table" className="dms-table settings-table">
      <thead role="rowgroup">
        <tr role="row">
          {['Username', 'Role', 'Status', 'Created'].map((name) => (
            <th key={name} role="columnheader" scope="col">
              {name}
            </th>
          ))}
          <th role="columnheader" scope="col" className="is-actions">
            <span className="dms-visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">{children}</tbody>
    </table>
  );
}

interface AccountRowProps {
  item: UserDTO;
  isSelf: boolean;
  role: ReactNode;
  actions: ReactNode;
}

function AccountRow({ item, isSelf, role, actions }: AccountRowProps) {
  const { username, disabled } = item;
  return (
    <tr role="row" className={disabled ? 'settings-row--disabled' : undefined}>
      <td role="cell">{isSelf ? `${username} (you)` : username}</td>
      <td role="cell">{role}</td>
      <td role="cell">
        <span className={`dms-status dms-status--${disabled ? 'disabled' : 'active'}`}>
          {disabled ? 'Switched off' : 'Active'}
        </span>
      </td>
      <td role="cell" className="dms-mono" data-label="Created">
        {formatDate(item.createdAt)}
      </td>
      <td role="cell" className="is-actions">
        {actions}
      </td>
    </tr>
  );
}

interface RoleSelectProps {
  account: UserDTO;
  /** The only active admin has to stay one. */
  isLocked: boolean;
  onChange: (role: Role) => void;
}

function RoleSelect({ account, isLocked, onChange }: RoleSelectProps) {
  const hintId = `role-hint-${account.id}`;
  return (
    <>
      <select
        className="dms-select settings-role"
        aria-label={`Role for ${account.username}`}
        aria-describedby={isLocked ? hintId : undefined}
        disabled={isLocked}
        value={account.role}
        onChange={(e) => onChange(e.target.value as Role)}
      >
        <RoleOptions />
      </select>
      {isLocked && (
        <p id={hintId} className="dms-field__hint">
          {errorMessage({ code: 'LAST_ADMIN' })}
        </p>
      )}
    </>
  );
}

function RoleOptions() {
  return (
    <>
      {RoleSchema.options.map((role) => (
        <option key={role} value={role}>
          {ROLE_LABELS[role]}
        </option>
      ))}
    </>
  );
}

function ChangeOwnPassword({ onClick }: { onClick: () => void }) {
  return (
    <IconAction
      icon={<KeyRound size={15} aria-hidden />}
      label="Change password"
      onClick={onClick}
    />
  );
}

interface OtherAccountActionsProps {
  account: UserDTO;
  onReset: () => void;
  onSwitchOff: () => void;
  onSwitchOn: () => void;
}

function OtherAccountActions({
  account: { username, disabled },
  onReset,
  onSwitchOff,
  onSwitchOn,
}: OtherAccountActionsProps) {
  return (
    <>
      <IconAction
        icon={<KeyRound size={15} aria-hidden />}
        label={`Reset password for ${username}`}
        onClick={onReset}
      />
      <IconAction
        icon={disabled ? <UserCheck size={15} aria-hidden /> : <UserX size={15} aria-hidden />}
        label={`Switch ${disabled ? 'on' : 'off'} ${username}`}
        onClick={disabled ? onSwitchOn : onSwitchOff}
      />
    </>
  );
}

function AddAccountForm({ onAdd }: { onAdd: (account: NewAccount) => Promise<boolean> }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<Role>('member');
  const [isAdding, setIsAdding] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setIsAdding(true);
    if (await onAdd({ username, password, role })) {
      setUsername('');
      setPassword('');
      setRole('member');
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
      <Field id="account-role" label="Role">
        <select
          className="dms-select"
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
        >
          <RoleOptions />
        </select>
      </Field>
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
