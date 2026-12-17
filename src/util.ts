import { tr } from './i18n.ts';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** A random id. Does not use crypto.randomUUID, because that requires HTTPS. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** Today's local date as YYYY-MM-DD. */
export function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export type DueStatus = 'done' | 'future' | 'today' | 'overdue';

export function dueStatus(due: string, done: boolean): DueStatus {
  if (done) return 'done';
  const now = today();
  return due > now ? 'future' : due === now ? 'today' : 'overdue';
}

/** "Dec 12" / "12 gru", and for a year other than the current one "Dec 12, 2027" / "12 gru 2027". */
export function formatDue(due: string): string {
  const [y, m, d] = due.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(tr().locale, {
    day: 'numeric',
    month: 'short',
    year: y === new Date().getFullYear() ? undefined : 'numeric',
  });
}

/** For search: lowercase without diacritics, so that "zolty" finds "Żółty". */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replaceAll('ł', 'l');
}

/** Whether a card passes the view filters (hiding completed cards, search). */
export function isVisible(
  card: { title: string; description: string; done: boolean },
  hideDone: boolean,
  query: string,
): boolean {
  if (hideDone && card.done) return false;
  const q = normalize(query.trim());
  return !q || normalize(card.title).includes(q) || normalize(card.description).includes(q);
}

/** Runs `fn` when the user returns to the browser tab or window. */
export function onReturn(fn: () => void): () => void {
  const onVisible = () => {
    if (document.visibilityState === 'visible') fn();
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('focus', fn);
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('focus', fn);
  };
}

/** File size: "340 B", "12 kB", "3.4 MB" (decimal separator depends on the language). */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  const mb = (bytes / 1_000_000).toLocaleString(tr().locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${mb} MB`;
}

export const STEP = 1024;

/**
 * Position for the item at `index`, computed from its neighbours.
 * Returns null when there is no room left between the neighbours and the list must be renumbered.
 */
export function positionAt(items: { position: number }[], index: number): number | null {
  const prev = items[index - 1]?.position;
  const next = items[index + 1]?.position;
  if (prev === undefined && next === undefined) return STEP;
  if (prev === undefined) return next! - STEP;
  if (next === undefined) return prev + STEP;
  if (next - prev < 1e-6) return null;
  return (prev + next) / 2;
}

export function endPosition(items: { position: number }[]): number {
  return items.length ? items[items.length - 1].position + STEP : STEP;
}
