import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MaintenanceTab } from './MaintenanceTab.js';

vi.mock('./BackupSection.js', () => ({ BackupSection: () => <h3>Backup</h3> }));

afterEach(() => vi.restoreAllMocks());

describe('MaintenanceTab', () => {
  it('runs the sweep and shows the report', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ scanned: 10, removed: 2, bytesFreed: 2048 }), { status: 200 }),
    );
    render(<MaintenanceTab />);
    fireEvent.click(screen.getByRole('button', { name: /run orphan-file cleanup/i }));
    expect(await screen.findByText('2 orphans')).toBeTruthy();
    expect(screen.getByText('2.0 KB')).toBeTruthy();
  });

  it('shows the backup first', () => {
    render(<MaintenanceTab />);
    expect(screen.getAllByRole('heading', { level: 3 })[0]!.textContent).toBe('Backup');
  });

  it('does not claim the tasks leave existing documents untouched', () => {
    render(<MaintenanceTab />);
    expect(screen.queryByText(/never touch documents/i)).toBeNull();
    expect(screen.getByText('Housekeeping tasks for stored files and file names.')).toBeTruthy();
  });
});
