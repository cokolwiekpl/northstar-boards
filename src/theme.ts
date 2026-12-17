export type Theme = 'system' | 'light' | 'dark';

const KEY = 'ns:theme';

export function getTheme(): Theme {
  const saved = localStorage.getItem(KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

/**
 * Saves the theme and applies it to the page. "system" removes the attribute, so the device setting decides.
 * A short script in index.html sets the same attribute on startup, so the page does not flash the wrong theme.
 */
export function setTheme(theme: Theme) {
  if (theme === 'system') {
    localStorage.removeItem(KEY);
    delete document.documentElement.dataset.theme;
  } else {
    localStorage.setItem(KEY, theme);
    document.documentElement.dataset.theme = theme;
  }
}
