import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { useT } from './i18n.ts';
import type { TodayCard } from './types.ts';
import { onReturn, today } from './util.ts';

interface Props {
  /** Any value whose change means the count may have changed. */
  watch?: unknown;
  /** This is the "Today" page itself: the link is shown as selected. */
  current?: boolean;
}

/** Link to the "Today" view with the number of cards due today and overdue (from all boards). */
export function TodayLink({ watch, current }: Props) {
  const t = useT();
  const [count, setCount] = useState(0);

  useEffect(() => {
    const load = () => {
      api
        .get<TodayCard[]>(`/today?date=${today()}`)
        .then((cards) => setCount(cards.length))
        .catch(() => {});
    };
    // A short delay: a change on the board has to be saved on the server first.
    const timer = setTimeout(load, 600);
    const stop = onReturn(load);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [watch]);

  return (
    <a
      className="ghost-link topbar-link"
      href="#/today"
      title={t.todayHint}
      aria-current={current ? 'page' : undefined}
    >
      {t.today}
      {count > 0 && <span className="count">{count}</span>}
    </a>
  );
}
