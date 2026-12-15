import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ icon, title, children, action }: EmptyStateProps) {
  return (
    <div className="dms-empty">
      {icon && (
        <div className="dms-empty__icon" aria-hidden>
          {icon}
        </div>
      )}
      <p className="dms-empty__title">{title}</p>
      {children && <div className="dms-empty__body">{children}</div>}
      {action && <div className="dms-empty__action">{action}</div>}
    </div>
  );
}
