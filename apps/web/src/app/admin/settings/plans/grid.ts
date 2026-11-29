// The preview row: four cards on desktop, two on a tablet, one on a phone (by the space the row has, not the window's width).
// Never three by accident (3 + 1): with fewer plans than that, `columns()` shares the width between the ones there are.

/** Goes on the row's parent, which the breakpoints below measure. */
export const PREVIEW_BOX = '[container-type:inline-size]';

export const PREVIEW_GRID =
  'grid grid-cols-1 gap-4 [@container(min-width:460px)]:[grid-template-columns:repeat(var(--two,2),minmax(0,1fr))] [@container(min-width:880px)]:[grid-template-columns:repeat(var(--four,4),minmax(0,1fr))]';

export const columns = (plans: number) => ({ '--two': Math.min(Math.max(plans, 1), 2), '--four': Math.min(Math.max(plans, 1), 4) }) as React.CSSProperties;
