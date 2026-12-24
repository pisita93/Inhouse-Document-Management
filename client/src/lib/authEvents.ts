/** Lets the request helpers tell the app about the session, without importing React. */
function createEvent() {
  const listeners = new Set<() => void>();
  return {
    /** Returns a function that unsubscribes. */
    on(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify(): void {
      listeners.forEach((listener) => listener());
    },
  };
}

/** The session is gone. */
export const { on: onUnauthenticated, notify: notifyUnauthenticated } = createEvent();
/** Something was asked that is for admins only: the person may not be one any more. */
export const { on: onForbidden, notify: notifyForbidden } = createEvent();
