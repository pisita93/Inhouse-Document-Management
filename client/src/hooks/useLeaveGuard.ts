import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/*
 * The router can't hold back the browser's Back button. So while the guard is active, a copy of
 * the page's own history entry sits on top: Back only moves from the copy to the page itself,
 * which is the moment to ask. The guard then returns to the copy at once, so that another Back,
 * pressed instead of an answer, doesn't leave the page either. It goes forward to the copy and
 * doesn't add a new one: Chrome's Back skips entries that a page adds without a tap or a click.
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

function dropCopy(then?: () => void): void {
  if (!entry().isGuardCopy) return then?.();
  isDropping = true;
  const done = () =>
    setTimeout(() => {
      isDropping = false; // after every other listener
      then?.();
    });
  window.addEventListener('popstate', done, { once: true });
  window.history.back();
}

type Click = { kind: 'samePage' } | Exit;
type Exit = { kind: 'link'; to: string } | { kind: 'back' } | { kind: 'button'; el: HTMLElement };

/** What a click does to the page, or null if that is no concern of the guard. */
function readClick(e: MouseEvent, current: string): Click | null {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
  const target = e.target as Element | null;
  const el = target?.closest?.<HTMLElement>('[data-leaves-page]');
  if (el) return { kind: 'button', el };
  const link = target?.closest?.<HTMLAnchorElement>('a[href]');
  if (!link || link.target === '_blank' || link.hasAttribute('download')) return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin) return null; // the browser asks for these
  if (url.pathname + url.search === current) return { kind: 'samePage' };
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
  /** True once the user has agreed to leave. */
  const isAllowedRef = useRef(false);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const current = pathname + search;

  // A reload while the guard was active leaves its copy on top.
  useEffect(() => {
    if (!isDropping) dropCopy();
  }, []);

  useEffect(() => {
    if (!active) return;
    isAllowedRef.current = false;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true; // for browsers that ignore preventDefault here
    };
    const onClick = (e: MouseEvent) => {
      const held = isAllowedRef.current ? null : readClick(e, current);
      if (!held) return;
      e.preventDefault();
      // The router would replace the copy, and nobody would know it as one any more.
      if (held.kind === 'samePage') return;
      e.stopPropagation(); // before the router or the button sees it
      setExit(held);
    };
    const onPopState = () => {
      if (isAllowedRef.current || entry().isGuardCopy) return;
      if (window.location.pathname + window.location.search !== current) return; // already left
      if (!isDropping) setExit({ kind: 'back' });
      window.history.forward();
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
      if (!isAllowedRef.current) dropCopy();
    };
  }, [active, current]);

  const exitTo = useCallback(
    (to: string) => navigate(to, { replace: entry().isGuardCopy === true }),
    [navigate],
  );

  function stay() {
    setExit(null);
  }

  function leave() {
    setExit(null);
    if (exit?.kind === 'link') exitTo(exit.to);
    if (exit?.kind === 'back') {
      isAllowedRef.current = true;
      if ((entry().idx ?? 0) > 0)
        navigate(-2); // past the copy and the page
      else dropCopy(() => navigate('/', { replace: true }));
    }
    if (exit?.kind === 'button') {
      isAllowedRef.current = true;
      exit.el.click();
      isAllowedRef.current = false;
    }
  }

  return { isLeaving: exit !== null, stay, leave, exitTo };
}
