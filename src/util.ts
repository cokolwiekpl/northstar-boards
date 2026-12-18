import { tr } from './i18n.ts';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** A random id. Does not use crypto.randomUUID, because that requires HTTPS. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** A local date as YYYY-MM-DD. */
export function dayString(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Today's local date as YYYY-MM-DD. */
export function today(): string {
  return dayString(new Date());
}

/** A YYYY-MM-DD day as a local date (midnight). */
export function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** The day `n` days later (or earlier, for a negative `n`). */
export function addDays(day: string, n: number): string {
  const d = parseDay(day);
  d.setDate(d.getDate() + n);
  return dayString(d);
}

/** `active`: today is within the card's date range, but before its due date. */
export type DueStatus = 'done' | 'future' | 'active' | 'today' | 'overdue';

export function dueStatus(due: string, done: boolean, start: string | null = null): DueStatus {
  if (done) return 'done';
  const now = today();
  if (due < now) return 'overdue';
  if (due === now) return 'today';
  return start !== null && start <= now ? 'active' : 'future';
}

/**
 * "Dec 12" / "12 gru", for a year other than the current one "Dec 12, 2027" / "12 gru 2027".
 * With a start date it is a range: "Dec 10 – 12" / "10–12 gru".
 */
export function formatDue(due: string, start: string | null = null): string {
  const end = parseDay(due);
  const from = start ? parseDay(start) : end;
  const thisYear = new Date().getFullYear();
  const format = new Intl.DateTimeFormat(tr().locale, {
    day: 'numeric',
    month: 'short',
    year: from.getFullYear() === thisYear && end.getFullYear() === thisYear ? undefined : 'numeric',
  });
  return start && start !== due ? format.formatRange(from, end) : format.format(end);
}

/** A due date change that keeps the range valid: without a due date, or before the start, the start is dropped. */
export function duePatch(card: { start: string | null }, due: string | null) {
  return card.start !== null && (due === null || card.start > due) ? { due, start: null } : { due };
}

/** A start date change, or null when it would make no sense (no due date, or a start after it). */
export function startPatch(card: { due: string | null }, start: string | null) {
  if (start === null) return { start };
  return card.due !== null && start <= card.due ? { start } : null;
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
