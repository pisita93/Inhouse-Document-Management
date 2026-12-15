import type { ReactNode } from 'react';
import { Button } from '../../components/ui/Button.js';

const SORT_STEP = 10;

/** New rows go after the last one, so they never jump ahead of (or replace the default) existing items. */
export function nextSortOrder(items: ReadonlyArray<{ sortOrder: number }>): number {
  if (items.length === 0) return SORT_STEP;
  return Math.max(...items.map((i) => i.sortOrder)) + SORT_STEP;
}

interface IconActionProps {
  icon: ReactNode;
  /** Accessible name, also shown as a tooltip. Include the record name, e.g. "Edit Finance". */
  label: string;
  onClick: () => void;
  tone?: 'ghost' | 'danger-ghost';
}

export function IconAction({ icon, label, onClick, tone = 'ghost' }: IconActionProps) {
  return (
    <Button
      variant={tone}
      size="sm"
      iconOnly
      icon={icon}
      aria-label={label}
      title={label}
      onClick={onClick}
    />
  );
}

export function StatusCell({ disabledAt }: { disabledAt: string | null }) {
  return disabledAt ? (
    <span className="dms-status dms-status--disabled">Disabled</span>
  ) : (
    <span className="dms-status dms-status--active">Active</span>
  );
}

interface SettingsSectionProps {
  title: string;
  description: ReactNode;
  action?: ReactNode;
  error?: string | null;
  children: ReactNode;
}

export function SettingsSection({
  title,
  description,
  action,
  error,
  children,
}: SettingsSectionProps) {
  return (
    <div className="settings-section">
      <div className="settings-section__head">
        <div>
          <h2>{title}</h2>
          <p className="dms-muted">{description}</p>
        </div>
        {action}
      </div>
      {error && (
        <p role="alert" className="dms-alert dms-alert--danger">
          {error}
        </p>
      )}
      <div className="dms-card settings-section__card">{children}</div>
    </div>
  );
}
