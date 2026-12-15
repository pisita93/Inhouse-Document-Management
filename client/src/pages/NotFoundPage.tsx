import { Link } from 'react-router-dom';
import { FileQuestion } from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState.js';
import { buttonClass } from '../components/ui/Button.js';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

export function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <div className="dms-page">
      <div className="dms-card">
        <EmptyState
          icon={<FileQuestion size={32} strokeWidth={1.5} />}
          title="Page not found"
          action={
            <Link to="/" className={buttonClass('secondary')}>
              Go to documents
            </Link>
          }
        >
          The address may be mistyped, or the page has moved.
        </EmptyState>
      </div>
    </div>
  );
}
