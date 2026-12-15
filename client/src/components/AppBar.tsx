import { Link, NavLink, useLocation } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { buttonClass } from './ui/Button.js';

const navClass = ({ isActive }: { isActive: boolean }) =>
  `app-bar__link${isActive ? ' is-active' : ''}`;

export function AppBar() {
  const { pathname } = useLocation();
  // "Documents" stays highlighted while viewing a single document.
  const documentsActive = pathname === '/' || pathname.startsWith('/documents');

  return (
    <header className="app-bar">
      <div className="app-bar__inner">
        <Link to="/" className="app-bar__brand">
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden className="app-bar__mark">
            <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H10l2 2h7.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" />
          </svg>
          Inhouse DMS
        </Link>
        <nav className="app-bar__nav" aria-label="Main">
          <Link
            to="/"
            className={navClass({ isActive: documentsActive })}
            aria-current={documentsActive ? 'page' : undefined}
          >
            Documents
          </Link>
          <NavLink to="/settings" className={navClass}>
            Settings
          </NavLink>
        </nav>
        <Link to="/upload" className={buttonClass('primary', 'sm', false, 'app-bar__upload')}>
          <Plus size={16} aria-hidden />
          Upload
        </Link>
      </div>
    </header>
  );
}
