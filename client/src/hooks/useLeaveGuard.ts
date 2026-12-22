import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

/** The address a click would open in this tab, or null if the page stays open. */
function leavesTo(e: MouseEvent, current: string): string | null {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return null;
  const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!link || link.target === '_blank' || link.hasAttribute('download')) return null;
  const url = new URL(link.href, window.location.href);
  if (url.origin !== window.location.origin) return null; // the browser asks for these
  if (url.pathname + url.search === current) return null; // stays on this page
  return url.pathname + url.search + url.hash;
}

/**
 * While active, the browser asks before the tab is closed or reloaded, and links in the app are
 * held back: `leavingTo` is then the address to confirm. The Back button is not held back.
 */
export function useLeaveGuard(active: boolean): { leavingTo: string | null; stay: () => void } {
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  const { pathname, search } = useLocation();
  const current = pathname + search;

  useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true; // for browsers that ignore preventDefault here
    };
    const onClick = (e: MouseEvent) => {
      const to = leavesTo(e, current);
      if (to === null) return;
      e.preventDefault();
      e.stopPropagation(); // before the router sees it
      setLeavingTo(to);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
      setLeavingTo(null);
    };
  }, [active, current]);

  return { leavingTo, stay: () => setLeavingTo(null) };
}
