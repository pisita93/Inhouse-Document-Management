import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Link, useLocation } from 'react-router-dom';
import { useLeaveGuard } from './useLeaveGuard.js';

function Page({ active }: { active: boolean }) {
  const { leavingTo, stay } = useLeaveGuard(active);
  return (
    <>
      <Link to="/settings/tags?x=1">Away</Link>
      <a href="#main">Skip</a>
      <Link to="/">Here</Link>
      <p>at {useLocation().pathname}</p>
      <p>asked {leavingTo ?? 'no'}</p>
      <button onClick={stay}>Stay</button>
    </>
  );
}
const show = (active: boolean) => render(<Page active={active} />, { wrapper: MemoryRouter });

function closesWithoutAsking(): boolean {
  return window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
}

describe('useLeaveGuard', () => {
  it('does nothing while inactive', () => {
    show(false);
    expect(closesWithoutAsking()).toBe(true);
    fireEvent.click(screen.getByText('Away'));
    expect(screen.getByText('at /settings/tags')).toBeTruthy();
  });

  it('makes the browser ask before the tab is closed', () => {
    const { unmount } = show(true);
    expect(closesWithoutAsking()).toBe(false);
    unmount();
    expect(closesWithoutAsking()).toBe(true);
  });

  it('holds back a link and says where it goes', () => {
    show(true);
    fireEvent.click(screen.getByText('Away'));
    expect(screen.getByText('at /')).toBeTruthy();
    expect(screen.getByText('asked /settings/tags?x=1')).toBeTruthy();
    fireEvent.click(screen.getByText('Stay'));
    expect(screen.getByText('asked no')).toBeTruthy();
  });

  it('leaves links within the page and links to a new tab alone', () => {
    show(true);
    fireEvent.click(screen.getByText('Skip'));
    fireEvent.click(screen.getByText('Here'));
    // jsdom can't open the new tab, so stop it after the guard has had its say.
    window.addEventListener('click', (e) => e.preventDefault(), { once: true });
    fireEvent.click(screen.getByText('Away'), { ctrlKey: true });
    expect(screen.getByText('asked no')).toBeTruthy();
  });
});
