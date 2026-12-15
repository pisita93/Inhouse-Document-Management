import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Button, buttonClass } from './Button.js';
import { Field } from './Field.js';
import { PageHeader } from './PageHeader.js';
import { EmptyState } from './EmptyState.js';
import { FileTypeIcon, fileKind, fileKindLabel } from './FileTypeIcon.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { Tabs } from './Tabs.js';

describe('Button', () => {
  it('defaults to a secondary type=button', () => {
    render(<Button>Go</Button>);
    const btn = screen.getByRole('button', { name: 'Go' });
    expect(btn.getAttribute('type')).toBe('button');
    expect(btn.className).toContain('dms-btn--secondary');
  });

  it('renders an icon-only button that keeps its accessible name', () => {
    render(<Button iconOnly icon={<Plus aria-hidden />} aria-label="Add" variant="ghost" />);
    const btn = screen.getByRole('button', { name: 'Add' });
    expect(btn.className).toContain('dms-btn--icon');
    expect(btn.textContent).toBe('');
  });

  it('disables itself and marks busy while loading', () => {
    render(<Button loading>Save</Button>);
    const btn = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
  });

  it('buttonClass composes variant, size and extra classes', () => {
    expect(buttonClass('primary', 'sm', true, 'x')).toBe(
      'dms-btn dms-btn--primary dms-btn--sm dms-btn--icon x',
    );
  });
});

describe('Field', () => {
  it('labels the control and links the hint', () => {
    render(
      <Field id="f-name" label="Name" hint="Shown in lists" required>
        <input />
      </Field>,
    );
    const input = screen.getByLabelText(/Name/);
    expect(input.id).toBe('f-name');
    expect(input.getAttribute('aria-describedby')).toBe('f-name-hint');
    expect(screen.getByText('Shown in lists').id).toBe('f-name-hint');
  });

  it('shows the error instead of the hint and marks the control invalid', () => {
    render(
      <Field id="f-amt" label="Amount" hint="hint" error="Must be a number">
        <input />
      </Field>,
    );
    const input = screen.getByLabelText('Amount');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('f-amt-error');
    expect(screen.queryByText('hint')).toBeNull();
  });
});

describe('PageHeader', () => {
  it('renders breadcrumb, title, meta and actions', () => {
    render(
      <MemoryRouter>
        <PageHeader
          title="Q3 invoice"
          breadcrumb={[{ label: 'Documents', to: '/' }]}
          meta="3 items"
          actions={<button>Edit</button>}
        >
          <input aria-label="search" />
        </PageHeader>
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Q3 invoice' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Documents' }).getAttribute('href')).toBe('/');
    expect(screen.getByText('3 items')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.getByLabelText('search')).toBeTruthy();
  });

  it('omits the breadcrumb when none is given', () => {
    render(
      <MemoryRouter>
        <PageHeader title="Settings" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('EmptyState', () => {
  it('renders title, body and action', () => {
    render(
      <EmptyState title="No documents yet" action={<button>Upload</button>}>
        Add your first file.
      </EmptyState>,
    );
    expect(screen.getByText('No documents yet')).toBeTruthy();
    expect(screen.getByText('Add your first file.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload' })).toBeTruthy();
  });
});

describe('FileTypeIcon', () => {
  it('classifies mime types', () => {
    expect(fileKind('application/pdf')).toBe('pdf');
    expect(fileKind('image/png')).toBe('image');
    expect(fileKind('audio/mpeg')).toBe('audio');
    expect(fileKind('video/mp4')).toBe('video');
    expect(fileKind('text/plain')).toBe('text');
    expect(fileKind('application/zip')).toBe('other');
    expect(fileKindLabel('audio/mpeg')).toBe('Audio file');
  });

  it('is decorative by default and labelled when asked', () => {
    const { container } = render(<FileTypeIcon mimeType="application/pdf" />);
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    render(<FileTypeIcon mimeType="video/mp4" label="Video file" />);
    expect(screen.getByRole('img', { name: 'Video file' })).toBeTruthy();
  });
});

describe('ConfirmDialog', () => {
  interface HarnessProps {
    onConfirm?: () => void;
    busy?: boolean;
  }

  function Harness({ onConfirm = vi.fn(), busy = false }: HarnessProps) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Open</button>
        <ConfirmDialog
          open={open}
          title="Delete document?"
          confirmLabel="Delete"
          tone="danger"
          busy={busy}
          onConfirm={onConfirm}
          onCancel={() => setOpen(false)}
        >
          This cannot be undone.
        </ConfirmDialog>
      </>
    );
  }

  it('renders nothing while closed', () => {
    render(<Harness />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('opens with focus on Cancel and describes itself', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('Open'));
    const dialog = screen.getByRole('alertdialog', { name: 'Delete document?' });
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('calls onConfirm', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    fireEvent.click(screen.getByText('Open'));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('closes on Escape and returns focus to the opener', () => {
    render(<Harness />);
    const opener = screen.getByText('Open');
    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('ignores Escape while busy', () => {
    render(<Harness busy />);
    fireEvent.click(screen.getByText('Open'));
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  });

  it('traps Tab focus inside the dialog', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('Open'));
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const confirm = screen.getByRole('button', { name: 'Delete' });
    confirm.focus();
    fireEvent.keyDown(confirm, { key: 'Tab' });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirm);
  });

  it('shows an inline error', () => {
    render(
      <ConfirmDialog
        open
        title="t"
        confirmLabel="ok"
        error="It failed"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByRole('alert').textContent).toBe('It failed');
  });
});

describe('Tabs', () => {
  const items = [
    { id: 'a', label: 'Alpha' },
    { id: 'b', label: 'Beta' },
    { id: 'c', label: 'Gamma' },
  ] as const;

  function Harness() {
    const [value, setValue] = useState<'a' | 'b' | 'c'>('a');
    return <Tabs items={[...items]} value={value} onChange={setValue} label="Sections" />;
  }

  it('marks the selected tab and uses a roving tabindex', () => {
    render(<Harness />);
    const alpha = screen.getByRole('tab', { name: 'Alpha' });
    expect(alpha.getAttribute('aria-selected')).toBe('true');
    expect(alpha.getAttribute('aria-controls')).toBe('tabpanel-a');
    expect(screen.getByRole('tab', { name: 'Beta' }).tabIndex).toBe(-1);
  });

  it('moves selection with arrow keys, wrapping, and Home/End', () => {
    render(<Harness />);
    const alpha = screen.getByRole('tab', { name: 'Alpha' });
    fireEvent.keyDown(alpha, { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Gamma' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Gamma' }), { key: 'Home' });
    expect(alpha.getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(alpha, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Gamma' }));
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Gamma' }), { key: 'x' });
    expect(screen.getByRole('tab', { name: 'Gamma' }).getAttribute('aria-selected')).toBe('true');
  });

  it('selects on click', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('tab', { name: 'Beta' }));
    expect(screen.getByRole('tab', { name: 'Beta' }).getAttribute('aria-selected')).toBe('true');
  });
});

describe('Field optional marker', () => {
  it('appends a muted optional marker to the label', () => {
    render(
      <Field id="f-cat" label="Category" optional>
        <select />
      </Field>,
    );
    expect(screen.getByLabelText(/^Category/).id).toBe('f-cat');
    expect(screen.getByText('(optional)')).toBeTruthy();
  });
});
