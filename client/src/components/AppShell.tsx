import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FileText, LogOut, Settings, Trash2, Upload, type LucideIcon } from 'lucide-react';
import { CategoryName } from './CategoryName.js';
import { Button, buttonClass } from './ui/Button.js';
import { useAuth } from '../auth/AuthProvider.js';
import { APP_NAME } from '../hooks/useDocumentTitle.js';
import { useNavCategories } from '../hooks/useNavCategories.js';
import { categoryPath } from '../lib/browseQuery.js';
import { errorMessage } from '../lib/errors.js';
import type { CategoryDTO } from '../types.js';

const RECYCLE_BIN = '/settings/recycle-bin';

type Section = 'documents' | 'upload' | 'settings' | null;

function sectionOf(pathname: string): Section {
  if (pathname === '/' || pathname.startsWith('/documents')) return 'documents';
  if (pathname === '/upload') return 'upload';
  return pathname.startsWith('/settings') ? 'settings' : null;
}

/** Address of the one menu item that is current, or null on a page outside the menu. */
function currentItem(pathname: string, search: string, categories: CategoryDTO[]): string | null {
  const section = sectionOf(pathname);
  if (section === 'upload') return '/upload';
  if (section === 'settings') return pathname === RECYCLE_BIN ? RECYCLE_BIN : '/settings';
  if (section === null) return null;
  const categoryId = pathname === '/' ? new URLSearchParams(search).get('categoryId') : null;
  const category = categories.find((c) => c.id === categoryId);
  return category ? categoryPath(category.id) : '/';
}

interface NavItemProps {
  to: string;
  current: string | null;
  label: ReactNode;
  icon?: LucideIcon;
  /** True while the page belongs to this item of the bottom bar, which has only three. */
  isSection?: boolean;
  className?: string;
}

function NavItem({ to, current, label, icon: Icon, isSection, className = '' }: NavItemProps) {
  return (
    <Link
      to={to}
      className={`app-nav__item ${className}${isSection ? ' is-section' : ''}`}
      aria-current={to === current ? 'page' : undefined}
    >
      {Icon && <Icon size={18} aria-hidden />}
      <span>{label}</span>
    </Link>
  );
}

/** One menu for both sizes: at the side on a computer, along the bottom on a phone. */
function MainNav() {
  const { pathname, search } = useLocation();
  const categories = useNavCategories();
  const section = sectionOf(pathname);
  const current = currentItem(pathname, search, categories);
  // Only the document list leaves the black button to the menu: the other pages have their own.
  const uploadVariant = pathname === '/' ? 'primary' : 'outline';

  return (
    <nav className="app-nav" aria-label="Main">
      <NavItem
        to="/upload"
        current={current}
        label="Upload"
        icon={Upload}
        isSection={section === 'upload'}
        className={buttonClass(uploadVariant, 'md', false, 'app-nav__upload')}
      />
      <div className="app-nav__items">
        <NavItem
          to="/"
          current={current}
          label="Documents"
          icon={FileText}
          isSection={section === 'documents'}
          className="app-nav__documents"
        />
        {categories.length > 0 && (
          <div className="app-nav__more" role="group" aria-labelledby="nav-categories">
            <p id="nav-categories" className="app-nav__heading">
              Categories
            </p>
            {categories.map((c) => (
              <NavItem
                key={c.id}
                to={categoryPath(c.id)}
                current={current}
                label={<CategoryName category={c} />}
              />
            ))}
          </div>
        )}
        <NavItem
          to={RECYCLE_BIN}
          current={current}
          label="Recycle bin"
          icon={Trash2}
          className="app-nav__more app-nav__bin"
        />
        <NavItem
          to="/settings"
          current={current}
          label="Settings"
          icon={Settings}
          isSection={section === 'settings'}
        />
      </div>
    </nav>
  );
}

function Account() {
  const { user, signOut } = useAuth();
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    setSignOutError(null);
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err) {
      // The session still exists on the server, so don't pretend otherwise.
      setSignOutError(errorMessage(err));
      setIsSigningOut(false);
    }
  }

  return (
    <>
      <div className="app-account">
        <span className="app-account__name">{user?.username}</span>
        <Button
          variant="ghost"
          size="sm"
          icon={<LogOut size={16} aria-hidden />}
          loading={isSigningOut}
          data-leaves-page
          onClick={handleSignOut}
        >
          Sign out
        </Button>
      </div>
      {signOutError && (
        <p role="alert" className="dms-alert dms-alert--danger app-side__error">
          {signOutError}
        </p>
      )}
    </>
  );
}

/** The menu and the account around each page. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <header className="app-side">
        <Link to="/" className="app-side__brand">
          {APP_NAME}
        </Link>
        <MainNav />
        <Account />
      </header>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
