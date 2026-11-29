'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Portals into the middle of the top bar, where "Search pages" sits (a page that hides it puts its own search there: Pipeline). */
export function HeaderActionsFill({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const target = mounted ? document.getElementById('topbar-actions-fill') : null;
  return target ? createPortal(children, target) : null;
}

export function HeaderActions({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const target = document.getElementById('topbar-actions');
  if (!target) return null;

  return createPortal(children, target);
}

// Same as HeaderActions, but portals into the Topbar's left-side slot
// (right after the page icon) instead of its right-side one next to the
// profile menu — for pages (Inbox) whose own controls would otherwise end
// up crowded against the profile menu.
export function HeaderActionsLeft({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const target = document.getElementById('topbar-actions-left');
  if (!target) return null;

  return createPortal(children, target);
}

// Portals into the Topbar's dead-centered slot — absolutely positioned at
// the row's true midpoint regardless of how wide the surrounding left/right
// groups are, unlike HeaderActions/HeaderActionsLeft which are just the
// next flex item after something else.
export function HeaderActionsCenter({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const target = document.getElementById('topbar-actions-center');
  if (!target) return null;

  return createPortal(children, target);
}
