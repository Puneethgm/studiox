// "May I leave this page?" for navigation that isn't a link click (⌘K). A screen with unsaved input registers its question;
// anything about to navigate programmatically asks `mayLeave()` first. Link clicks and reloads are the screen's own business.
type Question = () => Promise<boolean>;
let current: Question | null = null;

/** Registers the question; call the returned function to remove it. */
export function setLeaveGuard(question: Question): () => void {
  current = question;
  return () => { if (current === question) current = null; };
}

export const mayLeave = (): Promise<boolean> => (current ? current() : Promise.resolve(true));
