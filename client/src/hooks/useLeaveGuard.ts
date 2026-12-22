import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/*
 * The router can't hold back the browser's Back button. So while the guard is active, a copy of
 * the page's own history entry sits on top: Back only moves from the copy to the page itself,
 * which is the moment to ask.
 */
interface EntryState {
  isGuardCopy?: boolean;
  /** Set by the router: how many of the app's pages come before this one. */
  idx?: number;
}
const entry = (): EntryState => (window.history.state as EntryState | null) ?? {};

/** True while the history moves because of `dropCopy`, not because the user pressed Back. */
let isDropping = false;

function addCopy(): void {
  if (entry().isGuardCopy) return;
  window.history.pushState({ ...entry(), isGuardCopy: true }, '');
}

function dropCopy(): void {
  if (!entry().isGuardCopy) return;
  isDropping = true;
  const done = () => setTimeout(() => (isDropping = false)); // after every other listener
  window.addEventListener('popstate', done, { once: true });
  window.history.back();
}

type Exit = { kind: 'link'; to: string } | { kind: 'back' } | { kind: 'button'; el: HTMLElement };

/** What a click would leave the page with, or null if the page stays open. */
function exitOf(e: MouseEvent, current: string): Exit | null {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
  const target = e.target as Element | null;
  const el = target?.closest?.<HTMLElement>('[data-leaves-page]');
  if (el) return { kind: 'button', el };
  const link = target?.closest?.<HTMLAnchorElement>('a[href]');
  if (!link || link.target === '_blank' || link.hasAttribute('download')) return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin) return null; // the browser asks for these
  if (url.pathname + url.search === current) return null; // stays on this page
  return { kind: 'link', to: url.pathname + url.search + url.hash };
}

interface LeaveGuard {
  /** True while something that leaves the page is held back, waiting for an answer. */
  isLeaving: boolean;
  stay: () => void;
  leave: () => void;
  /** Goes to another page without asking, and without leaving the copy in the history. */
  exitTo: (to: string) => void;
}

/**
 * While active, asks before the page is left. The browser asks when the tab is closed or
 * reloaded. Links, Back, and buttons marked `data-leaves-page` are held back until `leave`.
 */
export function useLeaveGuard(active: boolean): LeaveGuard {
  const [exit, setExit] = useState<Exit | null>(null);
  const isAllowedRef = useRef(false);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const current = pathname + search;

  useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true; // for browsers that ignore preventDefault here
    };
    const onClick = (e: MouseEvent) => {
      const held = isAllowedRef.current ? null : exitOf(e, current);
      if (!held) return;
      e.preventDefault();
      e.stopPropagation(); // before the router or the button sees it
      setExit(held);
    };
    const onPopState = () => {
      if (isDropping) addCopy();
      else if (!entry().isGuardCopy) setExit({ kind: 'back' });
    };
    addCopy();
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('popstate', onPopState);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('click', onClick, true);
      setExit(null);
      dropCopy();
    };
  }, [active, current]);

  const exitTo = useCallback(
    (to: string) => navigate(to, { replace: entry().isGuardCopy === true }),
    [navigate],
  );

  function stay() {
    if (exit?.kind === 'back') addCopy();
    setExit(null);
  }

  function leave() {
    setExit(null);
    if (exit?.kind === 'link') exitTo(exit.to);
    if (exit?.kind === 'back') {
      if ((entry().idx ?? 0) > 0) navigate(-1);
      else navigate('/', { replace: true });
    }
    if (exit?.kind === 'button') {
      isAllowedRef.current = true;
      exit.el.click();
      isAllowedRef.current = false;
    }
  }

  return { isLeaving: exit !== null, stay, leave, exitTo };
}
