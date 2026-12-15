import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

export interface Crumb {
  label: string;
  to: string;
}

export interface PageHeaderProps {
  title: ReactNode;
  breadcrumb?: Crumb[];
  actions?: ReactNode;
  /** Small line under the title, e.g. a count. */
  meta?: ReactNode;
  /** Full-width row under the title, e.g. a search box. */
  children?: ReactNode;
}

export function PageHeader({ title, breadcrumb, actions, meta, children }: PageHeaderProps) {
  return (
    <div className="dms-page-header">
      <div className="dms-page-header__inner">
        {breadcrumb && breadcrumb.length > 0 && (
          <nav aria-label="Breadcrumb" className="dms-breadcrumb">
            <ol>
              {breadcrumb.map((c) => (
                <li key={c.to}>
                  <Link to={c.to}>{c.label}</Link>
                  <ChevronRight size={14} aria-hidden />
                </li>
              ))}
            </ol>
          </nav>
        )}
        <div className="dms-page-header__row">
          <div className="dms-page-header__titles">
            <h1>{title}</h1>
            {meta && <p className="dms-page-header__meta">{meta}</p>}
          </div>
          {actions && <div className="dms-page-header__actions">{actions}</div>}
        </div>
        {children && <div className="dms-page-header__extra">{children}</div>}
      </div>
    </div>
  );
}
