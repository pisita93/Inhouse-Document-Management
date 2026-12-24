import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import { categoriesApi } from '../api.js';
import { renderSignedIn } from '../test/renderSignedIn.js';
import type { CategoryDTO } from '../types.js';
import { AppShell } from './AppShell.js';

const CATEGORIES = [
  { id: 'c1', name: 'Finance' },
  { id: 'c2', name: 'สัญญาเช่าและทรัพย์สิน' },
] as CategoryDTO[];

async function renderAt(route: string) {
  renderSignedIn(<AppShell>page</AppShell>, { route });
  await act(async () => {}); // the categories
  return screen.getByRole('navigation', { name: 'Main' });
}

const currentLinks = () =>
  screen
    .getAllByRole('link')
    .filter((a) => a.getAttribute('aria-current') === 'page')
    .map((a) => a.textContent);

describe('AppShell', () => {
  beforeEach(() => {
    vi.spyOn(categoriesApi, 'list').mockResolvedValue({ items: CATEGORIES });
  });
  afterEach(() => vi.restoreAllMocks());

  it('has the app name, the menu, the page and the account', async () => {
    const nav = await renderAt('/');
    expect(screen.getByRole('link', { name: 'Inhouse DMS' }).getAttribute('href')).toBe('/');
    expect(
      within(nav)
        .getAllByRole('link')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      ['Upload', '/upload'],
      ['Documents', '/'],
      ['Finance', '/?categoryId=c1'],
      ['สัญญาเช่าและทรัพย์สิน', '/?categoryId=c2'],
      ['Recycle bin', '/settings/recycle-bin'],
      ['Settings', '/settings'],
    ]);
    const main = screen.getByRole('main');
    expect(main.textContent).toBe('page');
    expect(main.id).toBe('main');
    expect(screen.getByText('pisit')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it('marks a restricted category', async () => {
    vi.mocked(categoriesApi.list).mockResolvedValue({
      items: [...CATEGORIES, { id: 'c3', name: 'Payroll', isRestricted: true } as CategoryDTO],
    });
    const nav = within(await renderAt('/'));
    expect(nav.getAllByRole('img', { name: 'Restricted' })).toHaveLength(1);
    expect(nav.getByRole('link', { name: 'Payroll Restricted' })).toBeTruthy();
  });

  it.each([
    ['/', 'Documents'],
    ['/?q=lease', 'Documents'],
    ['/documents/abc', 'Documents'],
    ['/?categoryId=c1', 'Finance'],
    ['/?categoryId=c1&q=lease&page=2', 'Finance'],
    ['/?categoryId=disabled', 'Documents'],
    ['/upload', 'Upload'],
    ['/settings/recycle-bin', 'Recycle bin'],
    ['/settings', 'Settings'],
    ['/settings/categories', 'Settings'],
  ])('at %s only %s is current', async (route, name) => {
    await renderAt(route);
    expect(currentLinks()).toEqual([name]);
  });

  it('nothing is current on a page that is not in the menu', async () => {
    await renderAt('/nowhere');
    expect(currentLinks()).toEqual([]);
  });

  // The bottom bar has no categories and no recycle bin, so it is drawn from this class.
  it.each([
    ['/?categoryId=c1', 'Documents'],
    ['/documents/abc', 'Documents'],
    ['/upload', 'Upload'],
    ['/settings/recycle-bin', 'Settings'],
  ])('at %s the bottom bar shows %s as the section', async (route, name) => {
    const nav = await renderAt(route);
    const sections = [...nav.querySelectorAll('.is-section')].map((el) => el.textContent);
    expect(sections).toEqual([name]);
  });

  it.each([
    ['/', true],
    ['/?categoryId=c1', true],
    ['/upload', false],
    ['/documents/abc', false],
    ['/settings', false],
  ])('at %s the black Upload button: %s', async (route, isBlack) => {
    await renderAt(route);
    const upload = screen.getByRole('link', { name: 'Upload' });
    expect(upload.classList.contains('dms-btn--primary')).toBe(isBlack);
  });

  it('has no Categories heading without categories', async () => {
    vi.spyOn(categoriesApi, 'list').mockResolvedValue({ items: [] });
    await renderAt('/');
    expect(screen.queryByText('Categories')).toBeNull();
    expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
  });

  it('works without the categories when they cannot be loaded', async () => {
    vi.spyOn(categoriesApi, 'list').mockRejectedValue(new Error('offline'));
    await renderAt('/');
    expect(screen.queryByText('Categories')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(currentLinks()).toEqual(['Documents']);
  });
});
