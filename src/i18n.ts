import { create } from 'zustand';
import { en } from './locales/en.ts';
import type { Messages } from './locales/en.ts';
import { pl } from './locales/pl.ts';

export type Lang = 'en' | 'pl';

/** Available languages; each name is written in its own language so everyone can find theirs. */
export const LANGUAGES: { code: Lang; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'pl', name: 'Polski' },
];

const MESSAGES: Record<Lang, Messages> = { en, pl };
const KEY = 'ns:lang';

/** The saved choice, or on first run the browser language (Polish or English). */
function initialLang(): Lang {
  const saved = localStorage.getItem(KEY);
  if (saved === 'en' || saved === 'pl') return saved;
  const browser = navigator.languages?.[0] ?? navigator.language ?? '';
  return browser.toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

export const useLang = create<{ lang: Lang }>(() => ({ lang: initialLang() }));
document.documentElement.lang = useLang.getState().lang;

export function setLang(lang: Lang) {
  localStorage.setItem(KEY, lang);
  document.documentElement.lang = lang;
  useLang.setState({ lang });
}

/** Texts in the current language; the component re-renders when the language changes. */
export function useT(): Messages {
  return MESSAGES[useLang((s) => s.lang)];
}

/** Texts in the current language outside components (store, helper functions). */
export function tr(): Messages {
  return MESSAGES[useLang.getState().lang];
}
