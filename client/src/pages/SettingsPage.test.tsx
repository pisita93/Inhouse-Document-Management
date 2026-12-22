import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SettingsPage } from './SettingsPage.js';
import { categoriesApi, documentTypesApi, tagsApi } from '../api.js';

vi.mock('../api.js', () => ({
  categoriesApi: { list: vi.fn() },
  documentTypesApi: { list: vi.fn() },
  tagsApi: { list: vi.fn() },
  maintenanceApi: { sweepOrphans: vi.fn() },
  binApi: { list: vi.fn(() => Promise.resolve({ items: [] })) },
}));

let path = '';
function Spy() {
  path = useLocation().pathname;
  return null;
}

function renderAt(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/:tab" element={<SettingsPage />} />
      </Routes>
      <Spy />
    </MemoryRouter>,
  );
}

describe('SettingsPage', () => {
  beforeEach(() => {
    vi.mocked(categoriesApi.list).mockResolvedValue({ items: [] });
    vi.mocked(documentTypesApi.list).mockResolvedValue({ items: [] });
    vi.mocked(tagsApi.list).mockResolvedValue({ items: [] });
  });

  it('opens document types by default with a labelled tab panel', () => {
    renderAt('/settings');
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    const tab = screen.getByRole('tab', { name: 'Document types' });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: 'Document types' })).toBeTruthy();
  });

  it('opens the tab named in the URL and navigates on selection', () => {
    renderAt('/settings/tags');
    expect(screen.getByRole('tab', { name: 'Tags' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Categories' }));
    expect(path).toBe('/settings/categories');
    fireEvent.click(screen.getByRole('tab', { name: 'Document types' }));
    expect(path).toBe('/settings');
  });

  it('has a recycle bin between Maintenance and Accounts', async () => {
    renderAt('/settings/recycle-bin');
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs.slice(-3)).toEqual(['Maintenance', 'Recycle bin', 'Accounts']);
    expect(await screen.findByText('The recycle bin is empty.')).toBeTruthy();
  });

  it('redirects an unknown tab to the default', () => {
    renderAt('/settings/nope');
    expect(path).toBe('/settings');
  });
});
