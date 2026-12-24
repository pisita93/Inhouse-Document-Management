import { useCallback, useMemo, useState } from 'react';
import { BULK_MAX, type DocumentDTO } from '../types.js';

type Item = Pick<DocumentDTO, 'id' | 'documentName'> & Partial<Pick<DocumentDTO, 'category'>>;
type Chosen = ReadonlyMap<string, Item>;

export interface Selection {
  /** The id of each chosen document, with its name for the messages. */
  chosen: ReadonlyMap<string, string>;
  /** True when one of them is in a category that only some people can see. */
  hasRestricted: boolean;
  /** True when no more documents can be chosen. */
  isFull: boolean;
  toggle: (doc: Item) => void;
  /** Chooses or drops a page of documents, as many as fit. */
  setPage: (docs: Item[], isOn: boolean) => void;
  keepOnly: (ids: string[]) => void;
  clear: () => void;
}

const NONE: Chosen = new Map();

function without(chosen: Chosen, ids: string[]): Chosen {
  return new Map([...chosen].filter(([id]) => !ids.includes(id)));
}

function withDocs(chosen: Chosen, docs: Item[]): Chosen {
  const fresh = docs.filter((d) => !chosen.has(d.id)).slice(0, BULK_MAX - chosen.size);
  return new Map([...chosen, ...fresh.map((d) => [d.id, d] as const)]);
}

/** Documents chosen in a list, over several pages. A new `resetKey` starts afresh. */
export function useSelection(resetKey: string): Selection {
  const [state, setState] = useState({ key: resetKey, chosen: NONE });
  // While rendering, so that the old selection is never shown with the new list.
  if (state.key !== resetKey) setState({ key: resetKey, chosen: NONE });

  const change = useCallback(
    (next: (chosen: Chosen) => Chosen) => setState((s) => ({ ...s, chosen: next(s.chosen) })),
    [],
  );
  const toggle = useCallback(
    (doc: Item) => change((c) => (c.has(doc.id) ? without(c, [doc.id]) : withDocs(c, [doc]))),
    [change],
  );
  const setPage = useCallback(
    (docs: Item[], isOn: boolean) =>
      change((c) =>
        isOn
          ? withDocs(c, docs)
          : without(
              c,
              docs.map((d) => d.id),
            ),
      ),
    [change],
  );
  const keepOnly = useCallback(
    (ids: string[]) => change((c) => new Map([...c].filter(([id]) => ids.includes(id)))),
    [change],
  );
  const clear = useCallback(() => change(() => NONE), [change]);

  const chosen = useMemo(
    () => new Map([...state.chosen].map(([id, doc]) => [id, doc.documentName] as const)),
    [state.chosen],
  );

  return {
    chosen,
    hasRestricted: [...state.chosen.values()].some((doc) => doc.category?.isRestricted),
    isFull: chosen.size >= BULK_MAX,
    toggle,
    setPage,
    keepOnly,
    clear,
  };
}
