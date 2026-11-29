'use client';

import { useCallback, useEffect, useRef } from 'react';

/**
 * "Run this once the click in progress has landed." A field's message appears when the field is left, and leaving it is
 * often the first half of a click on a button below. A line added right then moves the button from under the pointer and
 * the click is lost. With no click under way (Tab, say) it runs at once.
 */
export function useAfterClick() {
  const pressing = useRef(false);
  useEffect(() => {
    const down = () => { pressing.current = true; };
    const over = () => { setTimeout(() => { pressing.current = false; }); };
    const key = () => { pressing.current = false; };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('click', over, true);
    document.addEventListener('pointercancel', key, true);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('click', over, true);
      document.removeEventListener('pointercancel', key, true);
      document.removeEventListener('keydown', key, true);
    };
  }, []);

  return useCallback((run: () => void) => {
    if (!pressing.current) { run(); return; }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener('click', onClick, true);
      window.clearTimeout(fallback);
      run();
    };
    const onClick = () => { setTimeout(finish); }; // after the button's own handler
    window.addEventListener('click', onClick, true);
    const fallback = window.setTimeout(finish, 1000); // a press that never becomes a click (a drag, a text selection)
  }, []);
}
