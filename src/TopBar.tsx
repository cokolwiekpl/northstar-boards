import { useState } from 'react';
import type { ReactNode } from 'react';
import { api, UNAUTHORIZED_EVENT } from './api.ts';
import { LANGUAGES, setLang, useLang, useT } from './i18n.ts';
import { Menu } from './Menu.tsx';
import type { MenuItem } from './Menu.tsx';
import { getTheme, setTheme } from './theme.ts';
import { TodayLink } from './TodayLink.tsx';

interface Props {
  /** Page title: a heading, or the board's editable name. */
  title: ReactNode;
  /** The big "back to all boards" button before the title. */
  back?: boolean;
  /** The page's own controls (search, filters), right before the navigation links. */
  children?: ReactNode;
  /** The navigation link of the current page, shown as selected. */
  current?: 'lists' | 'today';
  /** Any value whose change means the "Today" count may have changed. */
  todayWatch?: unknown;
  /** The ⋯ menu at the right edge: the page's actions, or the settings. */
  menu: { label: string; items: MenuItem[] };
}

/**
 * The same top bar on every page: the back button and the title on the left; the page's controls,
 * the "All lists" and "Today" links and the ⋯ menu on the right, always in the same places.
 */
export function TopBar({ title, back, children, current, todayWatch, menu }: Props) {
  const t = useT();
  return (
    <header className="topbar">
      {back && (
        <a className="back" href="#/" title={t.allBoards}>
          <span className="back-arrow" aria-hidden="true">
            ←
          </span>
          {t.boards}
        </a>
      )}
      {title}
      <span className="topbar-spacer" />
      {children}
      <a
        className="ghost-link topbar-link"
        href="#/lists"
        title={t.allListsHint}
        aria-current={current === 'lists' ? 'page' : undefined}
      >
        {t.allLists}
      </a>
      <TodayLink watch={todayWatch} current={current === 'today'} />
      <Menu label={menu.label} items={menu.items} className="icon topbar-menu" />
    </header>
  );
}

/** Logging out: App listens for the same event as for an expired session and shows the login screen. */
function logOut(everywhere: boolean) {
  void api
    .post(everywhere ? '/logout-all' : '/logout')
    .finally(() => window.dispatchEvent(new Event(UNAUTHORIZED_EVENT)));
}

/** The settings menu (theme, language, logging out), on pages without their own actions. */
export function useSettingsMenu(): Props['menu'] {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const [theme, setThemeState] = useState(getTheme());
  return {
    label: t.settings,
    items: [
      ...(
        [
          ['system', t.themeSystem],
          ['light', t.themeLight],
          ['dark', t.themeDark],
        ] as const
      ).map(([value, label]) => ({
        label,
        checked: theme === value,
        onSelect: () => {
          setTheme(value);
          setThemeState(value);
        },
      })),
      ...LANGUAGES.map((l, i) => ({
        label: l.name,
        checked: lang === l.code,
        onSelect: () => setLang(l.code),
        separated: i === 0,
      })),
      { label: t.logOut, onSelect: () => logOut(false), separated: true },
      { label: t.logOutAll, onSelect: () => logOut(true) },
    ],
  };
}
