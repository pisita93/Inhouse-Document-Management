import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { AppBar } from './AppBar.js';
import { renderSignedIn } from '../test/renderSignedIn.js';

function renderAt(path: string) {
  return renderSignedIn(<AppBar />, { route: path });
}

describe('AppBar', () => {
  it('renders the brand linking to the documents list', () => {
    renderAt('/');
    expect(screen.getByRole('link', { name: /Inhouse DMS/i }).getAttribute('href')).toBe('/');
  });

  it('has Documents and Settings nav links and an Upload action', () => {
    renderAt('/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav.textContent).toContain('Documents');
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe('/settings');
    expect(screen.getByRole('link', { name: 'Upload' }).getAttribute('href')).toBe('/upload');
  });

  it('keeps Documents current on a document detail page', () => {
    renderAt('/documents/abc');
    expect(screen.getByRole('link', { name: 'Documents' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('marks Settings current on the settings page', () => {
    renderAt('/settings/tags');
    expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(screen.getByRole('link', { name: 'Documents' }).getAttribute('aria-current')).toBeNull();
  });

  it('shows no placeholder user avatar', () => {
    renderAt('/');
    expect(screen.queryByText('PS')).toBeNull();
  });

  it('shows the signed-in username and a Sign out button', () => {
    renderAt('/');
    expect(screen.getByText('pisit')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });
});
