import React from 'react';
import type { LucideIcon } from 'lucide-react';

export interface DesktopPageHeaderProps {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  iconSize?: number;
  /** e.g. back button — sits before the brand icon */
  leading?: React.ReactNode;
  /** Right / secondary row (search, tabs, production finder, etc.) */
  tail?: React.ReactNode;
  /**
   * Wrapper for `tail`. Default: end-aligned actions.
   * Use `flex w-full min-w-0 flex-1 flex-col gap-3 lg:flex-row lg:items-center lg:gap-4` for Παραγωγή-style toolbars.
   */
  tailClassName?: string;
  /** Second row inside the same card (border-top), e.g. μητρώο search row */
  below?: React.ReactNode;
  /** Override spacing for `below` (default: `mt-4`). */
  belowClassName?: string;
  padding?: 'compact' | 'comfortable';
  className?: string;
}

// lg:flex-1 (basis 0) lets the title keep its natural width; a 100% basis made the title shrink and truncate while free space remained.
const DEFAULT_TAIL =
  'flex w-full flex-wrap items-center gap-3 lg:ml-auto lg:max-w-none lg:flex-1 lg:justify-end';

type HeaderPrimaryButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon;
  /** `blue` is used where a page already colour-codes a mode (e.g. LSTX molds). */
  tone?: 'dark' | 'blue';
};

/** The one main action of a page ("Νέο …"). Solid laurel, the same everywhere. */
export function HeaderPrimaryButton({ icon: ActionIcon, tone = 'dark', className = '', children, type = 'button', ...rest }: HeaderPrimaryButtonProps) {
  const surface = tone === 'blue' ? 'bg-blue-700 hover:bg-blue-800' : 'bg-laurel-600 hover:bg-laurel-700';
  return (
    <button
      type={type}
      className={`flex h-10 max-md:min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold text-white transition-colors disabled:pointer-events-none disabled:opacity-50 ${surface} ${className}`}
      {...rest}
    >
      <ActionIcon size={17} strokeWidth={2.5} className={tone === 'blue' ? 'text-blue-200' : 'text-white/85'} />
      {children}
    </button>
  );
}

const DesktopPageHeader = React.forwardRef<HTMLDivElement, DesktopPageHeaderProps>(function DesktopPageHeader(
  {
    icon: Icon,
    title,
    subtitle,
    iconSize = 20,
    leading,
    tail,
    tailClassName,
    below,
    belowClassName,
    padding = 'comfortable',
    className = '',
  },
  ref
) {
  // The header sits directly on the page, without a card: the content below is what gets the frame.
  return (
    <div ref={ref} className={`relative shrink-0 ${padding === 'compact' ? 'pb-0' : 'pb-1'} ${className}`}>
      <div className={`flex flex-col gap-3 ${tail ? 'lg:flex-row lg:items-center lg:justify-between lg:gap-6' : ''}`}>
        <div className="flex min-w-0 items-center gap-3">
          {leading}
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-laurel-100 text-laurel-700">
            <Icon size={iconSize} strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <h1 className="truncate font-display text-2xl font-bold leading-tight text-slate-900">{title}</h1>
            {subtitle ? <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p> : null}
          </div>
        </div>
        {tail != null ? <div className={tailClassName ?? DEFAULT_TAIL}>{tail}</div> : null}
      </div>
      {below ? <div className={belowClassName ?? 'mt-4'}>{below}</div> : null}
    </div>
  );
});

export default DesktopPageHeader;
