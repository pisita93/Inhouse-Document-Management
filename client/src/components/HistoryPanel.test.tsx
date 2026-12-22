import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HistoryPanel } from './HistoryPanel.js';
import type { RevisionDTO } from '../types.js';

function rev(overrides: Partial<RevisionDTO>): RevisionDTO {
  return {
    id: Math.random().toString(36),
    documentId: 'd1',
    field: 'documentName',
    oldValue: 'Old',
    newValue: 'New',
    changedBy: null,
    changedByName: null,
    changedAt: '2026-12-15T14:02:00.000Z',
    ...overrides,
  };
}

const label = (id: string) => (id === 'invoice' ? 'Invoice' : 'Report');

describe('HistoryPanel', () => {
  it('shows an empty message with no revisions', () => {
    render(<HistoryPanel revisions={[]} labelForType={label} />);
    expect(screen.getByText('No changes since upload.')).toBeTruthy();
  });

  it('describes changes with field labels instead of raw names', () => {
    render(
      <HistoryPanel
        revisions={[
          rev({ field: 'documentName', oldValue: 'Before', newValue: 'After' }),
          rev({ field: 'type', oldValue: 'report', newValue: 'invoice' }),
          rev({ field: 'shortNote', oldValue: null, newValue: 'paid' }),
          rev({ field: 'category', oldValue: 'Finance', newValue: null }),
          rev({ field: 'file', oldValue: 'a.jpg', newValue: 'b.pdf' }),
        ]}
        labelForType={label}
      />,
    );
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toMatch(/^Name changed from Before to After/);
    expect(items[1]).toMatch(/Type changed from Report to Invoice/);
    expect(items[2]).toMatch(/Short note set to paid/);
    expect(items[3]).toMatch(/Category cleared \(was Finance\)/);
    expect(items[4]).toMatch(/File replaced: a\.jpg → b\.pdf/);
    expect(screen.queryByText(/documentName/)).toBeNull();
  });

  it('shows who made a change', () => {
    render(
      <HistoryPanel
        revisions={[rev({ changedBy: 'u1', changedByName: 'pisit' })]}
        labelForType={label}
      />,
    );
    expect(screen.getByRole('listitem').textContent).toContain('by pisit');
  });

  it('shows no name for old entries', () => {
    render(<HistoryPanel revisions={[rev({})]} labelForType={label} />);
    expect(screen.getByRole('listitem').textContent).not.toContain('by ');
  });

  it('collapses after five entries and expands on request', () => {
    const many = Array.from({ length: 7 }, (_, i) => rev({ id: `r${i}` }));
    render(<HistoryPanel revisions={many} labelForType={label} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7 changes' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(7);
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
  });
});
