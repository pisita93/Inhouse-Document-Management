import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button.js';
import type { StoredCopy } from '../../lib/uploadErrors.js';

interface DuplicateNoticeProps {
  copy: StoredCopy;
  /** Names the file on the button, where several files are on the page. */
  fileName?: string;
  disabled?: boolean;
  onUploadAnyway: () => void;
}

/** Says which document has the file already, and offers to store it again. */
export function DuplicateNotice({
  copy,
  fileName,
  disabled,
  onUploadAnyway,
}: DuplicateNoticeProps) {
  return (
    <div className="dms-alert duplicate-notice">
      <p>
        This file is already stored as “
        <Link to={`/documents/${copy.documentId}`} target="_blank" rel="noopener">
          {copy.documentName}
        </Link>
        ”.
      </p>
      <Button
        size="sm"
        disabled={disabled}
        aria-label={fileName && `Upload anyway: ${fileName}`}
        onClick={onUploadAnyway}
      >
        Upload anyway
      </Button>
    </div>
  );
}
