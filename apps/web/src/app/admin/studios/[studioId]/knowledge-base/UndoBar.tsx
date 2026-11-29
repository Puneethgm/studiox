'use client';

// The shared toast() has no button slot, so an "Undo" toast is drawn here with the toast's own look (bottom centre, glass pill).
export function UndoBar({ message, onUndo }: { message: string | null; onUndo: () => void }) {
  if (!message) return null;
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-[120] flex justify-center px-4">
      <div className="site-glass animate-in fade-in slide-in-from-bottom-2 pointer-events-auto inline-flex h-11 items-center gap-3 rounded-full bg-white/80 pl-4 pr-2 text-[14px] font-medium text-site-ink2 duration-300">
        {message}
        <button type="button" onClick={onUndo} className="h-8 rounded-full px-3.5 text-[13px] font-medium text-site-ink2 outline-none ring-1 ring-site-ink/15 transition-colors hover:bg-site-ink/[.05] focus-visible:ring-2 focus-visible:ring-site-ink/35">Undo</button>
      </div>
    </div>
  );
}
