import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      {icon && (
        // Bare SiteIcon style: 36px ink line icon, no tile, whatever size/tint the caller passed.
        <div
          aria-hidden="true"
          className="mb-4 flex text-site-ink2 dark:text-zinc-100 [&>svg]:h-9 [&>svg]:w-9 [&>svg]:text-site-ink2 dark:[&>svg]:text-zinc-100 [&>svg]:[filter:url(#site-rough)]"
        >
          {icon}
        </div>
      )}
      <h3 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm text-slate-500 dark:text-slate-400">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
