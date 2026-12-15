import { useCallback, useEffect, useMemo, useState } from 'react';
import { documentTypesApi } from '../api.js';
import type { DocumentTypeDTO } from '../types.js';
import { errorMessage } from '../lib/errors.js';

export interface DocumentTypesState {
  /** Every type, including disabled ones (old documents still need labels). */
  all: DocumentTypeDTO[];
  /** Types offered for new documents. */
  active: DocumentTypeDTO[];
  loading: boolean;
  error: string | null;
  labelFor: (id: string) => string;
}

/** "meeting_minutes" → "Meeting minutes"; used until types have loaded or for unknown ids. */
export function humanizeTypeId(id: string): string {
  const s = id.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function useDocumentTypes(): DocumentTypesState {
  const [all, setAll] = useState<DocumentTypeDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    documentTypesApi
      .list(true)
      .then((r) => !cancelled && setAll(r.items))
      .catch((e) => !cancelled && setError(errorMessage(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const byId = useMemo(() => new Map(all.map((t) => [t.id, t.label])), [all]);
  const active = useMemo(() => all.filter((t) => t.disabledAt == null), [all]);
  const labelFor = useCallback((id: string) => byId.get(id) ?? humanizeTypeId(id), [byId]);

  return { all, active, loading, error, labelFor };
}
