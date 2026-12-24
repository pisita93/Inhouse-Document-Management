import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { UserDTO } from '../../types.js';
import { AccountsTab } from './AccountsTab.js';
import { authApi, usersApi } from '../../api.js';
import { AuthContext, type AuthState } from '../../auth/AuthProvider.js';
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
const ANN: UserDTO = { ...ME, id: 'u2', username: 'ann' };

const AUTH: AuthState = {
  user: ME,
  isLoading: false,
  signIn: vi.fn(),
  signOut: vi.fn(),
};

function renderTab() {
  return render(
    <AuthContext.Provider value={AUTH}>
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
    expect(mockUsers.create).toHaveBeenCalledWith('bob', ' secret12 ');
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
