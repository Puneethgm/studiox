'use client';

// The right-hand panel's frame: a card beside the canvas from 1024px, a sheet from the bottom below that. Same title, body and footer.
import { X } from 'lucide-react';
import { useCallback, useRef, type ReactNode } from 'react';
import { IconButton } from '@/components/ui/IconButton';
import { Sheet } from '@/components/ui/Sheet';

export function PanelShell({ sheet, title, onClose, closeDisabled, footer, children }: {
  sheet: boolean; title: string; onClose: () => void; closeDisabled?: boolean; footer?: ReactNode; children: ReactNode;
}) {
  // The sheet keeps its place among open dialogs by the identity of onClose, so it must not change on every keystroke.
  const latest = useRef(onClose);
  latest.current = onClose;
  const close = useCallback(() => latest.current(), []);
  if (sheet) return <Sheet open side="bottom" title={title} onClose={close} footer={footer}>{children}</Sheet>;
  return (
    <aside aria-label={title} className="flex min-h-0 w-[320px] shrink-0 flex-col overflow-hidden rounded-[14px] border border-[var(--border-default)] bg-white xl:w-[360px]">
      <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-1 pt-4">
        <h2 className="font-display text-[22px] font-normal leading-tight tracking-[-0.015em] text-site-ink2">{title}</h2>
        <IconButton label="Close" onClick={close} disabled={closeDisabled} className="-mr-2"><X /></IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">{children}</div>
      {footer && <div className="flex shrink-0 border-t border-site-ink/[0.07] px-5 py-3">{footer}</div>}
    </aside>
  );
}

/** The panel's field labels: 12px grey, sentence case. */
export const FieldName = ({ children }: { children: ReactNode }) => <span className="text-[13px] font-normal text-site-ink/60">{children}</span>;
