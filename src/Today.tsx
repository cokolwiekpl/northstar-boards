import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api.ts';
import { useT } from './i18n.ts';
import { TopBar, useSettingsMenu } from './TopBar.tsx';
import type { TodayCard } from './types.ts';
import { dueStatus, formatDue, onReturn, today } from './util.ts';

/** Incomplete cards due today, overdue, or with a date range that includes today, from all boards. */
export function Today() {
  const t = useT();
  const settings = useSettingsMenu();
  const [cards, setCards] = useState<TodayCard[] | null>(null);
  /** A message key rather than ready text, as on the boards page. */
  const [error, setError] = useState<'loadCardsFailed' | 'saveFailed' | null>(null);

  const load = useCallback(() => {
    api
      .get<TodayCard[]>(`/today?date=${today()}`)
      .then(setCards)
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setError('loadCardsFailed');
      });
  }, []);

  useEffect(() => {
    load();
    return onReturn(load);
  }, [load]);

  useEffect(() => {
    document.title = `${t.today} · Northstar Boards`;
    return () => {
      document.title = 'Northstar Boards';
    };
  }, [t]);

  const complete = (card: TodayCard) => {
    setCards((list) => list?.filter((c) => c.id !== card.id) ?? null);
    api.patch(`/cards/${card.id}`, { done: true }).catch(() => {
      setError('saveFailed');
      load();
    });
  };

  const now = today();
  const overdue = cards?.filter((c) => c.due < now) ?? [];
  const dueToday = cards?.filter((c) => c.due === now) ?? [];
  // The rest: the range has started, the due date is still ahead.
  const inProgress = cards?.filter((c) => c.due > now) ?? [];

  const section = (heading: string, items: TodayCard[]) =>
    items.length > 0 && (
      <section>
        <h2>{heading}</h2>
        <ul>
          {items.map((c) => (
            <li key={c.id}>
              {c.label && <span className={`card-label label-${c.label}`} />}
              <a href={`#/b/${c.boardId}/c/${c.id}`}>
                <span className="today-title">{c.title}</span>
                <span className="hint">
                  {c.boardTitle} · {c.listTitle}
                </span>
              </a>
              <span className={`due due-${dueStatus(c.due, false, c.start)}`}>{formatDue(c.due, c.start)}</span>
              <button
                type="button"
                className="card-check"
                role="checkbox"
                aria-checked={false}
                aria-label={t.completedAria(c.title)}
                title={t.markComplete}
                onClick={() => complete(c)}
              />
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <div className="page">
      <TopBar back title={<h1>{t.today}</h1>} current="today" todayWatch={cards?.length} menu={settings} />
      <main className="boards today">
        {error && <p className="form-error">{t[error]}</p>}
        {section(t.overdue, overdue)}
        {section(t.dueToday, dueToday)}
        {section(t.inProgress, inProgress)}
        {cards?.length === 0 && <p className="hint">{t.nothingToday}</p>}
      </main>
    </div>
  );
}
