/** Lets the request helpers tell the app that the session is gone, without importing React. */
const listeners = new Set<() => void>();

/** Returns a function that unsubscribes. */
export function onUnauthenticated(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyUnauthenticated(): void {
  listeners.forEach((listener) => listener());
}
