import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { categoriesApi, usersApi } from '../../api.js';
import { TEST_ADMIN, TEST_MEMBER } from '../../test/renderSignedIn.js';
import type { CategoryDTO, UserDTO } from '../../types.js';
import { CategoryAccess } from './CategoryAccess.js';

vi.mock('../../api.js', () => ({
  categoriesApi: { patch: vi.fn() },
  usersApi: { list: vi.fn() },
}));
const patch = vi.mocked(categoriesApi.patch);
const listUsers = vi.mocked(usersApi.list);

const person = (id: string, more: Partial<UserDTO> = {}): UserDTO => ({
  ...TEST_MEMBER,
  id,
  username: id,
  ...more,
});
const PAYROLL: CategoryDTO = {
  id: 'c1',
  name: 'Payroll',
  sortOrder: 0,
  disabledAt: null,
  createdAt: '2026-01-01',
  isRestricted: true,
  memberIds: ['ann', 'former'],
  documentCount: 12,
};
const OPEN: CategoryDTO = { ...PAYROLL, isRestricted: false, memberIds: [] };

const onSaved = vi.fn();
const onClose = vi.fn();
async function open(category = PAYROLL) {
  render(<CategoryAccess category={category} onSaved={onSaved} onClose={onClose} />);
  await waitFor(() => expect(listUsers).toHaveBeenCalled());
  await screen.findByText('Admins always see everything.');
}
const radio = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });
const boxes = () =>
  screen
    .queryAllByRole<HTMLInputElement>('checkbox')
    .map((b) => `${b.labels![0]!.textContent}${b.checked ? ' ✓' : ''}`);
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  patch.mockResolvedValue(PAYROLL);
  onSaved.mockResolvedValue(undefined);
  listUsers.mockResolvedValue([
    TEST_ADMIN,
    person('ann'),
    person('bob'),
    person('former', { disabled: true }),
    person('gone', { disabled: true }),
  ]);
});

describe('CategoryAccess', () => {
  it('shows who is on the list, admins left out, switched-off people only if they are on it', async () => {
    await open();
    expect(screen.getByRole('alertdialog', { name: 'Who can see Payroll' })).toBeTruthy();
    expect(radio('Only these people').checked).toBe(true);
    await waitFor(() => expect(boxes()).toEqual(['ann ✓', 'bob', 'former (switched off) ✓']));
  });

  it('changes the list', async () => {
    await open();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'bob' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'former (switched off)' }));
    // Still there, so that it can be put back.
    expect(boxes()).toEqual(['ann ✓', 'bob ✓', 'former (switched off)']);
    click('Save');
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith('c1', { isRestricted: true, memberIds: ['ann', 'bob'] });
  });

  it('restricts a category that everyone sees, and says that nobody chosen means admins', async () => {
    await open(OPEN);
    expect(radio('Everyone').checked).toBe(true);
    expect(boxes()).toEqual([]);
    fireEvent.click(radio('Only these people'));
    await waitFor(() => expect(boxes()).toEqual(['ann', 'bob']));
    expect(screen.getByText('Only admins can see this category.')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'ann' }));
    expect(screen.queryByText('Only admins can see this category.')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'ann' }));
    click('Save');
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('c1', { isRestricted: true, memberIds: [] }),
    );
  });

  it('asks before it shows documents to everyone', async () => {
    await open();
    fireEvent.click(radio('Everyone'));
    click('Save');
    expect(
      screen.getByRole('alertdialog', { name: 'Show 12 documents to everyone?' }),
    ).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();
    click('Cancel');
    expect(screen.getByRole('alertdialog', { name: 'Who can see Payroll' })).toBeTruthy();
    expect(radio('Everyone').checked).toBe(true);
    click('Save');
    click('Show to everyone');
    await waitFor(() => expect(patch).toHaveBeenCalledWith('c1', { isRestricted: false }));
    expect(onSaved).toHaveBeenCalled();
  });

  it('does not ask when there is nothing to show', async () => {
    await open({ ...PAYROLL, documentCount: 0 });
    fireEvent.click(radio('Everyone'));
    click('Save');
    await waitFor(() => expect(patch).toHaveBeenCalledWith('c1', { isRestricted: false }));
  });

  it('says where to make members when there are none', async () => {
    listUsers.mockResolvedValue([TEST_ADMIN]);
    await open({ ...PAYROLL, memberIds: [] });
    expect(
      await screen.findByText('There are no members yet. Add them, or change a role, in Accounts.'),
    ).toBeTruthy();
  });

  it('stays open and says why when saving fails', async () => {
    patch.mockRejectedValue({ code: 'DB_BUSY', message: 'busy' });
    await open();
    click('Save');
    expect((await screen.findByRole('alert')).textContent).toBe(
      'The server is busy. Wait a moment and try again.',
    );
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('keeps the people it could not load', async () => {
    listUsers.mockRejectedValue({ code: 'NETWORK', message: 'x' });
    await open();
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Could not reach the server. Check your connection and try again.',
    );
    click('Save');
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('c1', {
        isRestricted: true,
        memberIds: ['ann', 'former'],
      }),
    );
  });
});
