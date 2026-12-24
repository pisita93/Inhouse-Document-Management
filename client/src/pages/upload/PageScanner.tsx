import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, Images, RotateCw, X } from 'lucide-react';
import { Button } from '../../components/ui/Button.js';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog.js';
import { MAX_PAGES, type ScanPages } from '../../hooks/useScanPages.js';
import { buildPdf, scanFileName } from '../../lib/scan/buildPdf.js';
import type { ScanPage } from '../../lib/scan/preparePage.js';
import './scanner.css';

const CAMERA_ID = 'scan-camera';
const PHOTOS_ID = 'scan-photos';
export const ADD_PAGE_ID = 'scan-add-page';

const openPicker = (id: string) => document.getElementById(id)?.click();

/** To be called right after the scanner is shown, still during the click that opened it. */
export function beginScan(): void {
  // On a computer this would open a file window that nobody asked for.
  if (window.matchMedia?.('(pointer: coarse)').matches) openPicker(CAMERA_ID);
  else document.getElementById(ADD_PAGE_ID)?.focus();
}

interface PageScannerProps {
  scan: ScanPages;
  onPdf: (pdf: File) => void;
  onCancel: () => void;
}

/** Takes photos of paper, one for each page, and joins them into a PDF. */
export function PageScanner({ scan, onPdf, onCancel }: PageScannerProps) {
  const { pages, waiting, isFull, problem } = scan;
  const [isMaking, setIsMaking] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  /** What gets the focus once the pages have changed. */
  const focusRef = useRef<string | null>(null);

  useEffect(() => {
    if (focusRef.current) document.getElementById(focusRef.current)?.focus();
    focusRef.current = null;
  }, [pages]);

  function move(index: number, by: -1 | 1) {
    const { key } = pages[index]!;
    const to = index + by;
    // At either end the button that was used is off.
    const isAtEnd = to === 0 || to === pages.length - 1;
    const direction = isAtEnd ? -by : by;
    focusRef.current = `${key}-${direction < 0 ? 'up' : 'down'}`;
    scan.move(key, by);
  }

  function remove(index: number) {
    const near = pages[index + 1] ?? pages[index - 1];
    focusRef.current = near ? `${near.key}-remove` : ADD_PAGE_ID;
    scan.remove(pages[index]!.key);
  }

  async function makePdf() {
    setIsMaking(true);
    setHasFailed(false);
    try {
      onPdf(await buildPdf(pages, scanFileName(new Date())));
    } catch {
      setHasFailed(true);
    } finally {
      setIsMaking(false);
    }
  }

  function status(): string {
    if (waiting > 0) return `Reading ${waiting === 1 ? 'a photo' : `${waiting} photos`}…`;
    if (pages.length === 0) return '';
    return pages.length === 1 ? '1 page' : `${pages.length} pages`;
  }

  const picker = (id: string, props: { capture?: 'environment'; multiple?: boolean }) => (
    <input
      id={id}
      type="file"
      accept="image/*"
      {...props}
      className="dms-visually-hidden"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        const photos = Array.from(e.target.files ?? []);
        e.target.value = '';
        if (photos.length > 0) scan.addPhotos(photos);
      }}
    />
  );

  return (
    <div className="dms-card scanner" role="group" aria-label="Scan pages">
      <p className="dms-muted">Take a photo of each page. Together they become one PDF.</p>
      {pages.length > 0 && (
        <ol className="scanner__pages" aria-label="Pages">
          {pages.map((page, index) => (
            <PageRow
              key={page.key}
              page={page}
              number={index + 1}
              isLast={index === pages.length - 1}
              disabled={isMaking}
              onTurn={() => scan.turn(page.key)}
              onMove={(by) => move(index, by)}
              onRemove={() => remove(index)}
            />
          ))}
        </ol>
      )}
      <p role="status" className="scanner__status">
        {status()}
      </p>
      {problem && (
        <p role="alert" className="dms-field__error">
          {problem}
        </p>
      )}
      {isFull && (
        <p className="dms-muted">
          A scan can have {MAX_PAGES} pages. Make the PDF, then scan the rest as another one.
        </p>
      )}
      {picker(CAMERA_ID, { capture: 'environment' })}
      {picker(PHOTOS_ID, { multiple: true })}
      <div className="scanner__actions">
        <Button
          id={ADD_PAGE_ID}
          icon={<Camera size={16} aria-hidden />}
          disabled={isFull || isMaking}
          onClick={() => openPicker(CAMERA_ID)}
        >
          Add page
        </Button>
        <Button
          icon={<Images size={16} aria-hidden />}
          disabled={isFull || isMaking}
          onClick={() => openPicker(PHOTOS_ID)}
        >
          Choose photos
        </Button>
      </div>
      {hasFailed && (
        <p role="alert" className="dms-alert dms-alert--danger">
          The PDF couldn&apos;t be made. Your pages are still here, so you can try again.
        </p>
      )}
      <div className="upload-form__actions">
        <Button
          variant="outline"
          disabled={isMaking}
          onClick={() => (pages.length + waiting > 0 ? setIsCancelling(true) : onCancel())}
        >
          Cancel scan
        </Button>
        <Button
          variant="primary"
          disabled={pages.length === 0 || waiting > 0}
          loading={isMaking}
          onClick={() => void makePdf()}
        >
          Make PDF
        </Button>
      </div>
      <ConfirmDialog
        open={isCancelling}
        title="Discard these pages?"
        confirmLabel="Discard"
        cancelLabel="Keep"
        tone="danger"
        onCancel={() => setIsCancelling(false)}
        onConfirm={onCancel}
      >
        The photos taken here aren&apos;t stored anywhere else.
      </ConfirmDialog>
    </div>
  );
}

interface PageRowProps {
  page: ScanPage;
  number: number;
  isLast: boolean;
  disabled: boolean;
  onTurn: () => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}

function PageRow({ page, number, isLast, disabled, onTurn, onMove, onRemove }: PageRowProps) {
  const { key, turns } = page;
  const iconButton = (label: string, icon: JSX.Element, onClick: () => void, isOff = false) => ({
    variant: 'ghost' as const,
    iconOnly: true,
    icon,
    'aria-label': label,
    title: label,
    disabled: disabled || isOff,
    onClick,
  });
  return (
    <li className="scanner__page" data-turns={turns}>
      <Preview picture={page.preview} />
      <span className="scanner__number">Page {number}</span>
      <div className="scanner__buttons">
        <Button {...iconButton(`Rotate page ${number}`, <RotateCw size={16} />, onTurn)} />
        <Button
          id={`${key}-up`}
          {...iconButton(
            `Move page ${number} up`,
            <ArrowUp size={16} />,
            () => onMove(-1),
            number === 1,
          )}
        />
        <Button
          id={`${key}-down`}
          {...iconButton(
            `Move page ${number} down`,
            <ArrowDown size={16} />,
            () => onMove(1),
            isLast,
          )}
        />
        <Button
          id={`${key}-remove`}
          {...iconButton(`Remove page ${number}`, <X size={16} />, onRemove)}
        />
      </div>
    </li>
  );
}

function Preview({ picture }: { picture: Blob }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(picture);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [picture]);
  return <span className="scanner__preview">{url && <img src={url} alt="" />}</span>;
}
