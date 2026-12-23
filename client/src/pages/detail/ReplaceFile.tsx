import { useRef, useState, type ChangeEvent } from 'react';
import { ArrowRight, FileUp } from 'lucide-react';
import { api, type UploadProgress as Progress } from '../../api.js';
import { Button } from '../../components/ui/Button.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { FileTypeIcon } from '../../components/ui/FileTypeIcon.js';
import { UploadProgress } from '../../components/UploadProgress.js';
import { ACCEPT_ATTRIBUTE, isAcceptedFileName } from '../../lib/acceptedFiles.js';
import { errorMessage } from '../../lib/errors.js';
import { formatBytes } from '../../lib/format.js';
import type { DocumentDTO } from '../../types.js';

type Phase = 'idle' | 'confirming' | 'uploading';

interface ReplaceFileProps {
  doc: DocumentDTO;
  currentVersionNo: number;
  onReplaced: (updated: DocumentDTO) => void;
}

/** "Scan.JPEG" → "JPG": the format as people name it, so jpg and jpeg count as the same. */
function formatOf(name: string): string {
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot + 1).toUpperCase() : '';
  return ext === 'JPEG' ? 'JPG' : ext;
}

function FileLine({ name, mimeType, size }: { name: string; mimeType: string; size: number }) {
  return (
    <span className="replace-file__line">
      <FileTypeIcon mimeType={mimeType} size={18} />
      <span className="replace-file__name" title={name}>
        {name}
      </span>
      <span className="dms-mono dms-muted">{formatBytes(size)}</span>
    </span>
  );
}

/** The "Replace file" header button, its file picker, and the confirm-and-upload dialog. */
export function ReplaceFile({ doc, currentVersionNo, onReplaced }: ReplaceFileProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const choose = () => inputRef.current?.click();

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0] ?? null;
    e.target.value = ''; // picking the same file again still fires change
    if (!picked) return;
    setFile(picked);
    setProgress(null);
    setNotice(null);
    setError(
      isAcceptedFileName(picked.name) ? null : errorMessage({ code: 'UNSUPPORTED_MEDIA_TYPE' }),
    );
    setPhase('confirming');
  }

  function close() {
    setPhase('idle');
    setFile(null);
    setError(null);
    setNotice(null);
  }

  /**
   * "The document has this file already" also comes after an earlier try whose answer was lost.
   * The page still shows the old file then, so this returns the document as it is now.
   */
  async function findArrived(err: unknown): Promise<DocumentDTO | null> {
    if ((err as { code?: string }).code !== 'SAME_FILE') return null;
    const latest = await api.getById(doc.id).catch(() => null);
    return latest && latest.filename !== doc.filename ? latest : null;
  }

  async function onConfirm() {
    if (!file || !isAcceptedFileName(file.name)) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setNotice(null);
    setProgress(null);
    setPhase('uploading');
    try {
      const updated = await api.replaceFile(doc.id, file, {
        onProgress: setProgress,
        signal: controller.signal,
      });
      close();
      onReplaced(updated);
    } catch (e) {
      if ((e as { code?: string }).code === 'ABORTED') {
        setNotice('Upload cancelled. Nothing was changed.');
      } else {
        const arrived = await findArrived(e);
        if (arrived) {
          close();
          onReplaced(arrived);
          return;
        }
        setError(errorMessage(e));
      }
      setPhase('confirming');
    } finally {
      abortRef.current = null;
    }
  }

  const oldFormat = formatOf(doc.originalName);
  const newFormat = file ? formatOf(file.name) : '';

  return (
    <>
      <Button icon={<FileUp size={16} aria-hidden />} onClick={choose}>
        Replace file
      </Button>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT_ATTRIBUTE}
        className="dms-visually-hidden"
        tabIndex={-1}
        aria-hidden
        onChange={onPick}
      />
      <ConfirmDialog
        open={phase !== 'idle' && file !== null}
        title="Replace file?"
        confirmLabel="Replace"
        busy={phase === 'uploading'}
        error={error}
        onConfirm={onConfirm}
        onCancel={close}
      >
        {file && phase === 'uploading' ? (
          <UploadProgress
            fileName={file.name}
            progress={progress}
            onCancel={() => abortRef.current?.abort()}
          />
        ) : (
          file && (
            <div className="replace-file">
              <p className="replace-file__compare">
                <FileLine name={doc.originalName} mimeType={doc.mimeType} size={doc.sizeBytes} />
                <ArrowRight size={16} aria-label="replaced by" role="img" />
                <FileLine name={file.name} mimeType={file.type} size={file.size} />
              </p>
              <p>The current file is kept as version {currentVersionNo}.</p>
              {oldFormat && newFormat && oldFormat !== newFormat && (
                <p className="dms-muted">
                  The new file is a different format ({oldFormat} → {newFormat}).
                </p>
              )}
              {notice && <p className="dms-alert">{notice}</p>}
              <Button variant="ghost" size="sm" onClick={choose}>
                Choose another file
              </Button>
            </div>
          )
        )}
      </ConfirmDialog>
    </>
  );
}
