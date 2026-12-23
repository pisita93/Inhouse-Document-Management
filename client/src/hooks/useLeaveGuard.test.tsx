import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter, Link, Route, Routes, useLocation } from 'react-router-dom';
import { useState } from 'react';
import { useLeaveGuard } from './useLeaveGuard.js';

const signOut = vi.fn();

function Page() {
  const [isBusy, setIsBusy] = useState(false);
  const { isLeaving, stay, leave, exitTo } = useLeaveGuard(isBusy);
  return (
    <>
      <button onClick={() => setIsBusy(true)}>Begin</button>
      <button onClick={() => setIsBusy(false)}>Finish</button>
      <button onClick={() => exitTo('/result')}>Open result</button>
      <Link to="/settings?x=1">Away</Link>
      <a href="#main">Skip</a>
      <Link to="/page">Here</Link>
      <button data-leaves-page onClick={signOut}>
        Sign out
      </button>
      {isLeaving && <p>Leave?</p>}
      <button onClick={stay}>Stay</button>
      <button onClick={leave}>Leave</button>
    </>
  );
}

function Where() {
  const { pathname, search } = useLocation();
  return <p>{`at ${pathname}${search}`}</p>;
}

const click = (name: string) => fireEvent.click(screen.getByText(name));
const isAsking = () => screen.queryByText('Leave?') !== null;
/** Waits until the browser has stopped moving through the history. */
const settle = () =>
  act(
    () =>
      new Promise<void>((resolve) => {
        let timer: ReturnType<typeof setTimeout>;
        const wait = () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            window.removeEventListener('popstate', wait);
            resolve();
          }, 40);
        };
        window.addEventListener('popstate', wait);
        wait();
      }),
  );
const back = () => {
  window.history.back();
  return settle();
};
const closesWithoutAsking = () =>
  window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

function open(startAt = '/') {
  window.history.pushState(null, '', startAt);
  const view = render(
    <BrowserRouter>
      <Where />
      <Routes>
        <Route path="/" element={<Link to="/page">Open page</Link>} />
        <Route path="/page" element={<Page />} />
        <Route path="*" element={<p>elsewhere</p>} />
      </Routes>
    </BrowserRouter>,
  );
  if (startAt === '/') click('Open page');
  return view;
}

describe('useLeaveGuard', () => {
  beforeEach(() => {
    signOut.mockClear();
  });
  afterEach(async () => {
    cleanup();
    await settle(); // the history moves a moment later, and the tests share it
  });

  it('does nothing while inactive', async () => {
    open();
    expect(closesWithoutAsking()).toBe(true);
    click('Sign out');
    expect(signOut).toHaveBeenCalledTimes(1);
    click('Away');
    expect(screen.getByText('at /settings?x=1')).toBeTruthy();
  });

  it('makes the browser ask before the tab is closed', async () => {
    const { unmount } = open();
    click('Begin');
    expect(closesWithoutAsking()).toBe(false);
    unmount();
    await settle();
    expect(closesWithoutAsking()).toBe(true);
  });

  it('holds back a link until the user agrees', async () => {
    open();
    click('Begin');
    click('Away');
    expect(isAsking()).toBe(true);
    expect(screen.getByText('at /page')).toBeTruthy();
    click('Stay');
    expect(isAsking()).toBe(false);
    click('Away');
    click('Leave');
    expect(screen.getByText('at /settings?x=1')).toBeTruthy();
    await back();
    expect(screen.getByText('at /page')).toBeTruthy();
    await back();
    expect(screen.getByText('at /')).toBeTruthy();
  });

  it('leaves links within the page and links to a new tab alone', () => {
    open();
    click('Begin');
    click('Skip');
    click('Here');
    // jsdom can't open the new tab, so stop it after the guard has had its say.
    window.addEventListener('click', (e) => e.preventDefault(), { once: true });
    fireEvent.click(screen.getByText('Away'), { ctrlKey: true });
    expect(isAsking()).toBe(false);
  });

  it('holds back a button that leaves the page, such as Sign out', () => {
    open();
    click('Begin');
    click('Sign out');
    expect(isAsking()).toBe(true);
    expect(signOut).not.toHaveBeenCalled();
    click('Leave');
    expect(signOut).toHaveBeenCalledTimes(1);
    expect(isAsking()).toBe(false);
  });

  it('asks each time Back is pressed, and goes back once the user agrees', async () => {
    open();
    click('Begin');
    for (let i = 0; i < 2; i += 1) {
      await back();
      expect(isAsking()).toBe(true);
      expect(screen.getByText('at /page')).toBeTruthy();
      click('Stay');
      expect(isAsking()).toBe(false);
    }
    await back();
    click('Leave');
    await settle();
    expect(screen.getByText('at /')).toBeTruthy();
  });

  it('keeps asking when Back is pressed again instead of an answer', async () => {
    open();
    click('Begin');
    const addEntry = vi.spyOn(window.history, 'pushState');
    for (let i = 0; i < 3; i += 1) {
      await back();
      expect(screen.getByText('at /page')).toBeTruthy();
      expect(isAsking()).toBe(true);
    }
    // Chrome's Back button skips entries added without a tap, so asking must not add any.
    expect(addEntry).not.toHaveBeenCalled();
    addEntry.mockRestore();
    click('Leave');
    await settle();
    expect(screen.getByText('at /')).toBeTruthy();
    expect(isAsking()).toBe(false);
  });

  it('needs only one Back when it finishes while asking', async () => {
    open();
    click('Begin');
    await back();
    click('Finish');
    await settle();
    expect(isAsking()).toBe(false);
    expect(screen.getByText('at /page')).toBeTruthy();
    await back();
    expect(screen.getByText('at /')).toBeTruthy();
  });

  it('goes to Documents when there is no earlier page to go back to', async () => {
    window.history.pushState(null, '', '/another-site');
    open('/page');
    click('Begin');
    await back();
    click('Leave');
    expect(await screen.findByText('at /')).toBeTruthy();
    await back();
    expect(screen.getByText('at /another-site')).toBeTruthy();
  });

  it('needs only one Back once it is finished', async () => {
    open();
    click('Begin');
    click('Finish');
    await settle();
    expect(isAsking()).toBe(false);
    await back();
    expect(screen.getByText('at /')).toBeTruthy();
  });

  it('still asks when it starts again at once', async () => {
    open();
    click('Begin');
    click('Finish');
    click('Begin');
    await settle();
    expect(isAsking()).toBe(false);
    await back();
    expect(isAsking()).toBe(true);
    expect(screen.getByText('at /page')).toBeTruthy();
  });

  it('needs only one Back after a link to the page itself was used meanwhile', async () => {
    open();
    click('Begin');
    click('Here');
    click('Skip');
    expect(isAsking()).toBe(false);
    click('Finish');
    await settle();
    expect(window.location.hash).toBe('');
    await back();
    expect(screen.getByText('at /')).toBeTruthy();
  });

  it('needs only one Back after the page was reloaded while active', async () => {
    const first = open();
    click('Begin');
    const reloadedAt: unknown = window.history.state;
    first.unmount();
    await settle();
    // A reload keeps the history as it is, with the copy on top.
    window.history.pushState(reloadedAt, '');
    render(
      <BrowserRouter>
        <Where />
        <Routes>
          <Route path="/page" element={<Page />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </BrowserRouter>,
    );
    await settle();
    expect(screen.getByText('at /page')).toBeTruthy();
    expect(isAsking()).toBe(false);
    await back();
    expect(screen.getByText('at /')).toBeTruthy();
  });

  it('opens a result without an extra step in the history', async () => {
    open();
    click('Begin');
    click('Open result');
    expect(screen.getByText('at /result')).toBeTruthy();
    await back();
    expect(screen.getByText('at /page')).toBeTruthy();
    await back();
    expect(screen.getByText('at /')).toBeTruthy();
  });
});
