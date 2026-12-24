import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { UserDTO } from '../../types.js';
import { AccountsTab } from './AccountsTab.js';
import { authApi, usersApi } from '../../api.js';
import { AuthContext } from '../../auth/AuthProvider.js';
import { authAs } from '../../test/renderSignedIn.js';
import { ApiClientError } from '../../lib/apiError.js';

vi.mock('../../api.js', () => ({
  usersApi: { list: vi.fn(), create: vi.fn(), update: vi.fn() },
  authApi: { changePassword: vi.fn() },
}));

const mockUsers = vi.mocked(usersApi);
const mockAuth = vi.mocked(authApi);

const ME: UserDTO = {
  id: 'u1',
  username: 'pisit',
  role: 'admin',
  disabled: false,
  createdAt: '2026-01-05T12:00:00.000Z',
};
const ANN: UserDTO = { ...ME, id: 'u2', username: 'ann', role: 'member' };
const refresh = vi.fn();

function renderTab(user = ME) {
  return render(
    <AuthContext.Provider value={authAs(user, { refresh })}>
      <AccountsTab />
    </AuthContext.Provider>,
  );
}

const rowOf = (text: string) => screen.getByText(text).closest('tr')!;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const dialogGone = () => waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

describe('AccountsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsers.list.mockResolvedValue([ME, ANN]);
  });

  it('lists accounts with status and marks your own row "(you)"', async () => {
    mockUsers.list.mockResolvedValue([ME, { ...ANN, disabled: true }]);
    renderTab();

    expect(await screen.findByText('ann')).toBeTruthy();
    expect(within(rowOf('ann')).getByText('Switched off')).toBeTruthy();
    expect(within(rowOf('ann')).getByText('5 Jan 2026')).toBeTruthy();
    expect(within(rowOf('pisit (you)')).getByText('Active')).toBeTruthy();
    expect(screen.queryByText('ann (you)')).toBeNull();
  });

  it('adds an account and shows it in the list', async () => {
    const bob = { ...ME, id: 'u3', username: 'bob' };
    mockUsers.list.mockResolvedValueOnce([ME]).mockResolvedValue([ME, bob]);
    mockUsers.create.mockResolvedValue(bob);
    renderTab();
    await screen.findByText('pisit (you)');

    type('Username', 'bob');
    type('Password', ' secret12 ');
    click('Add account');

    expect(await screen.findByText('bob')).toBeTruthy();
    expect(mockUsers.create).toHaveBeenCalledWith('bob', ' secret12 ', 'member');
    expect(screen.getByLabelText<HTMLInputElement>('Username').value).toBe('');
    expect(screen.getByLabelText<HTMLInputElement>('Password').value).toBe('');
  });

  it('shows "That username is already taken." on USERNAME_TAKEN', async () => {
    mockUsers.create.mockRejectedValue(new ApiClientError('USERNAME_TAKEN', 'x'));
    renderTab();
    await screen.findByText('ann');

    type('Username', 'ann');
    type('Password', 'secret12');
    click('Add account');

    expect((await screen.findByRole('alert')).textContent).toBe('That username is already taken.');
    expect(screen.getByLabelText<HTMLInputElement>('Username').value).toBe('ann');
  });

  it('switching someone off asks first, then shows "Switched off"', async () => {
    mockUsers.list
      .mockResolvedValueOnce([ME, ANN])
      .mockResolvedValue([ME, { ...ANN, disabled: true }]);
    mockUsers.update.mockResolvedValue({ ...ANN, disabled: true });
    renderTab();
    await screen.findByText('ann');

    click('Switch off ann');
    const dialog = screen.getByRole('alertdialog', { name: 'Switch off ann?' });
    expect(dialog.textContent).toContain(
      "They are signed out everywhere and can't sign in until switched back on.",
    );
    expect(mockUsers.update).not.toHaveBeenCalled();
    click('Switch off');

    expect(await screen.findByText('Switched off')).toBeTruthy();
    expect(mockUsers.update).toHaveBeenCalledWith('u2', { disabled: true });
  });

  it('switches an account back on without asking', async () => {
    mockUsers.list.mockResolvedValueOnce([ME, { ...ANN, disabled: true }]);
    mockUsers.update.mockResolvedValue(ANN);
    renderTab();
    await screen.findByText('ann');

    click('Switch on ann');

    await waitFor(() => expect(screen.queryByText('Switched off')).toBeNull());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(mockUsers.update).toHaveBeenCalledWith('u2', { disabled: false });
  });

  it('your own row offers Change password and no Switch off', async () => {
    renderTab();
    await screen.findByText('ann');

    const mine = within(rowOf('pisit (you)')).getAllByRole('button');
    expect(mine.map((b) => b.getAttribute('aria-label'))).toEqual(['Change password']);
    expect(screen.queryByRole('button', { name: 'Switch off pisit' })).toBeNull();
  });

  const roleOf = (name: string) => screen.getByLabelText<HTMLSelectElement>(`Role for ${name}`);
  const choose = (name: string, role: string) =>
    fireEvent.change(roleOf(name), { target: { value: role } });

  it('an admin makes someone an admin', async () => {
    const promoted: UserDTO = { ...ANN, role: 'admin' };
    mockUsers.list.mockResolvedValueOnce([ME, ANN]).mockResolvedValue([ME, promoted]);
    mockUsers.update.mockResolvedValue(promoted);
    renderTab();
    await screen.findByText('ann');
    expect(
      within(roleOf('ann'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Admin', 'Member']);
    expect(roleOf('ann').value).toBe('member');

    choose('ann', 'admin');

    await waitFor(() => expect(roleOf('ann').value).toBe('admin'));
    expect(mockUsers.update).toHaveBeenCalledWith('u2', { role: 'admin' });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('the last active admin stays one', async () => {
    const off: UserDTO = { ...ANN, role: 'admin', disabled: true };
    mockUsers.list.mockResolvedValue([ME, off]);
    renderTab();
    await screen.findByText('ann');

    const mine = roleOf('pisit');
    expect(mine.disabled).toBe(true);
    const hint = document.getElementById(mine.getAttribute('aria-describedby')!);
    expect(hint!.textContent).toBe('There must be at least one admin.');
    expect(roleOf('ann').disabled).toBe(false);
    expect(screen.getAllByText('There must be at least one admin.')).toHaveLength(1);
  });

  it('asks before you give up your own rights, then asks the server who you are', async () => {
    mockUsers.list.mockResolvedValue([ME, { ...ANN, role: 'admin' }]);
    mockUsers.update.mockResolvedValue({ ...ME, role: 'member' });
    renderTab();
    await screen.findByText('ann');

    choose('pisit', 'member');
    expect(screen.getByRole('alertdialog', { name: 'Give up your admin rights?' })).toBeTruthy();
    click('Cancel');
    expect(mockUsers.update).not.toHaveBeenCalled();
    expect(roleOf('pisit').value).toBe('admin');

    choose('pisit', 'member');
    click('Become a member');
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(mockUsers.update).toHaveBeenCalledWith('u1', { role: 'member' });
    // The list is for admins only now.
    expect(mockUsers.list).toHaveBeenCalledTimes(1);
  });

  it('adds an admin when that role is chosen', async () => {
    mockUsers.create.mockResolvedValue({ ...ANN, id: 'u3', username: 'bob', role: 'admin' });
    renderTab();
    await screen.findByText('ann');
    expect(screen.getByLabelText<HTMLSelectElement>('Role').value).toBe('member');

    type('Username', 'bob');
    type('Password', 'secret12');
    type('Role', 'admin');
    click('Add account');

    await waitFor(() => expect(mockUsers.create).toHaveBeenCalledWith('bob', 'secret12', 'admin'));
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLSelectElement>('Role').value).toBe('member'),
    );
  });

  it('a member sees their own row, and can change their password', async () => {
    mockAuth.changePassword.mockResolvedValue(undefined);
    renderTab({ ...ANN });

    const mine = rowOf('ann (you)');
    expect(within(mine).getByText('Member')).toBeTruthy();
    expect(
      within(mine)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Change password']);
    expect(screen.getAllByRole('row')).toHaveLength(2);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add account' })).toBeNull();
    expect(screen.queryByText(/manage accounts/)).toBeNull();

    click('Change password');
    type('Current password', 'old-secret');
    type('New password', 'new-secret');
    fireEvent.submit(screen.getByLabelText('New password').closest('form')!);
    await dialogGone();
    expect(mockAuth.changePassword).toHaveBeenCalledWith('old-secret', 'new-secret');
    expect(mockUsers.list).not.toHaveBeenCalled();
  });

  it('resetting a password sends it for that account', async () => {
    mockUsers.update.mockResolvedValue(ANN);
    renderTab();
    await screen.findByText('ann');

    click('Reset password for ann');
    const dialog = screen.getByRole('alertdialog', { name: 'Reset password for ann' });
    expect(dialog.textContent).toContain('They are signed out everywhere.');
    type('New password', 'new-password');
    click('Reset password');

    await dialogGone();
    expect(mockUsers.update).toHaveBeenCalledWith('u2', { password: 'new-password' });
  });

  it('does not send a reset without a new password', async () => {
    renderTab();
    await screen.findByText('ann');

    click('Reset password for ann');
    click('Reset password');

    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(mockUsers.update).not.toHaveBeenCalled();
  });

  it('changes your own password, and Enter submits the dialog', async () => {
    mockAuth.changePassword.mockResolvedValue(undefined);
    renderTab();
    await screen.findByText('ann');

    click('Change password');
    type('Current password', 'old-secret');
    type('New password', ' new-secret ');
    fireEvent.submit(screen.getByLabelText('New password').closest('form')!);

    await dialogGone();
    expect(mockAuth.changePassword).toHaveBeenCalledWith('old-secret', ' new-secret ');
  });

  it('a wrong current password shows "Current password is wrong."', async () => {
    mockAuth.changePassword.mockRejectedValue(new ApiClientError('BAD_CREDENTIALS', 'x'));
    renderTab();
    await screen.findByText('ann');

    click('Change password');
    screen.getByRole('alertdialog', { name: 'Change your password' });
    type('Current password', 'nope');
    type('New password', 'new-secret');
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Change password' }),
    );

    expect((await screen.findByRole('alert')).textContent).toBe('Current password is wrong.');
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it.each([
    ['Reset password for ann', 'New password'],
    ['Change password', 'Current password'],
  ])('%s opens with focus on the first field', async (action, label) => {
    renderTab();
    await screen.findByText('ann');

    click(action);

    expect(document.activeElement).toBe(screen.getByLabelText(label));
  });

  it.each(['x'.repeat(201), 'x'.repeat(7)])('does not add with password %#', async (password) => {
    renderTab();
    await screen.findByText('ann');

    type('Username', 'bob');
    type('Password', password);
    fireEvent.submit(screen.getByLabelText('Password').closest('form')!);

    expect((await screen.findByRole('alert')).textContent).toBe('Use 8 to 200 characters.');
    expect(screen.getByLabelText<HTMLInputElement>('Password').value).toBe(password);
    expect(mockUsers.create).not.toHaveBeenCalled();
  });

  it('does not reset to an over-long password', async () => {
    renderTab();
    await screen.findByText('ann');

    click('Reset password for ann');
    expect(screen.getByLabelText('New password').hasAttribute('maxlength')).toBe(false);
    type('New password', 'x'.repeat(201));
    click('Reset password');

    expect((await screen.findByRole('alert')).textContent).toBe('Use 8 to 200 characters.');
    expect(mockUsers.update).not.toHaveBeenCalled();
  });

  it('does not change to an over-long password', async () => {
    renderTab();
    await screen.findByText('ann');

    click('Change password');
    type('Current password', 'old-secret');
    type('New password', 'x'.repeat(201));
    fireEvent.submit(screen.getByLabelText('New password').closest('form')!);

    expect((await screen.findByRole('alert')).textContent).toBe('Use 8 to 200 characters.');
    expect(mockAuth.changePassword).not.toHaveBeenCalled();
  });

  it('gives the username rule as a hint', async () => {
    renderTab();
    await screen.findByText('ann');

    const id = screen.getByLabelText('Username').getAttribute('aria-describedby')!;
    expect(document.getElementById(id)!.textContent).toBe(
      'Letters a–z, digits, dot, underscore or hyphen. Up to 40 characters.',
    );
  });

  it('says the username is not allowed when the server refuses it', async () => {
    mockUsers.create.mockRejectedValue(new ApiClientError('VALIDATION', 'Invalid request'));
    renderTab();
    await screen.findByText('ann');

    type('Username', 'john smith');
    type('Password', 'secret12');
    click('Add account');

    expect((await screen.findByRole('alert')).textContent).toBe(
      "That username isn't allowed. Use letters a–z, digits, dot, underscore or hyphen, up to 40 characters.",
    );
  });

  it('Cancel closes a password dialog without sending anything', async () => {
    renderTab();
    await screen.findByText('ann');

    click('Reset password for ann');
    click('Cancel');

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(mockUsers.update).not.toHaveBeenCalled();
  });
});
