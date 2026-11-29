// Layout shared by the page and its loading skeleton, so the skeleton always matches the real page.
/** The 04 panel: white, 24px corners, the soft block shadow. */
export const PANEL = 'site-shadow-block rounded-[24px] bg-white p-5 sm:p-6';
/** One column below 1024px (summary, gateway, ledger, link); from 1024px the gateway and link stack on the left and the ledger spans beside them. */
export const GRID = 'grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(280px,1fr)_minmax(0,2fr)] lg:grid-rows-[auto_auto_auto_1fr]';
export const AREA = {
  summary: 'lg:col-span-2',
  gateway: 'lg:col-start-1 lg:row-start-2',
  link: 'lg:col-start-1 lg:row-start-3',
  ledger: 'min-w-0 lg:col-start-2 lg:row-start-2 lg:row-span-3',
};
