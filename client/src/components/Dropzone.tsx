import { useRef, useState, type DragEvent } from 'react';
import { Upload } from 'lucide-react';
import { ACCEPT_ATTRIBUTE, chooseFiles, MAX_FILES } from '../lib/acceptedFiles.js';
import './dropzone.css';

const FORMATS = 'PDF, Word, Excel, PowerPoint, images, text, audio or video · up to 4 GB';

interface DropzoneProps {
  /** The accepted files, and a message about any that were left out (also shown here). */
  onFiles: (files: File[], leftOut: string | null) => void;
  /** id for the drop area itself, so a page can move focus to it. */
  id?: string;
  multiple?: boolean;
  /** How many more files fit. Only used with `multiple`. */
  maxFiles?: number;
  /** id for the hidden file input, so a <label> can point at it. */
  inputId?: string;
  /** Files picked before, which aren't taken a second time. */
  chosen?: File[];
}

export function Dropzone({
  onFiles,
  id,
  multiple = false,
  maxFiles = MAX_FILES,
  inputId = 'dropzone-file',
  chosen,
}: DropzoneProps) {
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleFiles(list: FileList | null) {
    const picked = Array.from(list ?? []);
    const { files, leftOut } = chooseFiles(
      multiple ? picked : picked.slice(0, 1),
      maxFiles,
      chosen,
    );
    setError(leftOut);
    if (files.length > 0) onFiles(files, leftOut);
  }

  function onDragOver(e: DragEvent<HTMLButtonElement>) {
    e.preventDefault();
    if (!dragging) setDragging(true);
  }

  return (
    <div className="dropzone">
      <button
        type="button"
        id={id}
        data-testid="dropzone"
        className={`dropzone__target${dragging ? ' is-dragging' : ''}`}
        aria-describedby={error ? `${inputId}-error` : `${inputId}-hint`}
        onClick={() => inputRef.current?.click()}
        onDragOver={onDragOver}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
      >
        <Upload size={24} strokeWidth={1.75} aria-hidden className="dropzone__icon" />
        <span className="dropzone__title dropzone__title--drag">
          {multiple ? 'Drag & drop files here, or browse' : 'Drag & drop a file here, or browse'}
        </span>
        <span className="dropzone__title dropzone__title--choose">
          {multiple ? 'Choose files' : 'Choose a file'}
        </span>
        <span id={`${inputId}-hint`} className="dropzone__hint">
          {FORMATS}
        </span>
      </button>
      {/* On a phone the tile is too narrow for this line, so it stands below it. */}
      <p className="dropzone__hint dropzone__hint--below" aria-hidden>
        {FORMATS}
      </p>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        multiple={multiple}
        accept={ACCEPT_ATTRIBUTE}
        className="dms-visually-hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
      {error && (
        <p id={`${inputId}-error`} role="alert" className="dms-field__error">
          {error}
        </p>
      )}
    </div>
  );
}
