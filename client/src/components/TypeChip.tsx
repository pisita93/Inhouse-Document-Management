import { humanizeTypeId } from '../hooks/useDocumentTypes.js';

interface TypeChipProps {
  type: string;
  /** Label from the document-types list; falls back to a humanised id. */
  label?: string;
}

/** Neutral by design: document types carry no colour meaning. */
export function TypeChip({ type, label }: TypeChipProps) {
  return <span className="dms-chip">{label ?? humanizeTypeId(type)}</span>;
}
