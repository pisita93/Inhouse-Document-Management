import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

/** Which one to use: docs/design-system.md. At most one `primary` is on the screen. */
export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'danger-outline'
  | 'danger-ghost';
export type ButtonSize = 'md' | 'sm';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Leading icon element, e.g. <Plus size={16} />. */
  icon?: ReactNode;
  /** Square icon-only button. Requires aria-label. */
  iconOnly?: boolean;
  loading?: boolean;
}

/** Class list shared with router links styled as buttons. */
export function buttonClass(
  variant: ButtonVariant = 'secondary',
  size: ButtonSize = 'md',
  iconOnly = false,
  extra?: string,
): string {
  return [
    'dms-btn',
    `dms-btn--${variant}`,
    size === 'sm' ? 'dms-btn--sm' : '',
    iconOnly ? 'dms-btn--icon' : '',
    extra ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    icon,
    iconOnly = false,
    loading = false,
    disabled,
    className,
    type = 'button',
    children,
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass(variant, size, iconOnly, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Loader2 size={16} className="dms-spin" aria-hidden /> : icon}
      {iconOnly ? null : children}
    </button>
  );
});
