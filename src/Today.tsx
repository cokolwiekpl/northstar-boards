import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { CardMenu } from './CardMenu.tsx';
import { useT } from './i18n.ts';
import { ALL_BOARDS, useBoard } from './store.ts';
import { TopBar, useSettingsMenu } from './TopBar.tsx';
import type { Board, Card, List } from './types.ts';
import { dueStatus, formatDue, onReturn, today } from './util.ts';
import { dueSignature } from './Workspace.tsx';

interface Entry {
  card: Card;
  board: Board | undefined;
  list: List;
}

/** How long a finger has to rest on a card before its menu opens. */
const HOLD_MS = 500;

/**
 * Incomplete cards due today, overdue, or with a date range that includes today, from all boards.
 * Works on the same data as "All lists", so the card menu (right click, or press and hold) works here too.
 */
export function Today() {
  const t = useT();
  const settings = useSettingsMenu();
  const { scope, ready, boards, lists, cards } = useBoard();
  // Until the effect below runs, the store may still hold a board.
  const current = scope === ALL_BOARDS && ready;
  const [now, setNow] = useState(today());
  const [menu, setMenu] = useState<{ cardId: string; x: number; y: number } | null>(null);
  /** A touch that may become a press and hold. */
  const press = useRef<{ timer: number; x: number; y: number } | null>(null);
  /** The menu was opened by a press and hold: the click that follows must not open the card. */
  const held = useRef(false);

  useEffect(() => {
    useBoard.getState().open(ALL_BOARDS);
  }, []);

  // Returning to the window: fetch changes made elsewhere; past midnight "today" is another day.
  useEffect(() => {
    const refresh = () => {
      setNow(today());
      void useBoard.getState().refresh();
    };
    const stop = onReturn(refresh);
    const timer = setInterval(() => setNow(today()), 60_000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    document.title = `${t.today} · Northstar Boards`;
    return () => {
      document.title = 'Northstar Boards';
    };
  }, [t]);

  useEffect(() => () => clearTimeout(press.current?.timer), []);

  // Lists come in board order and cards in list order; a stable sort by due date keeps that order within a day.
  const entries: Entry[] = current
    ? lists
        .flatMap((list) => {
          const board = boards.find((b) => b.id === list.boardId);
          return (cards[list.id] ?? [])
            .filter((c) => !c.done && c.due && (c.due <= now || (c.start !== null && c.start <= now)))
            .map((card) => ({ card, board, list }));
        })
        .sort((a, b) => a.card.due!.localeCompare(b.card.due!))
    : [];
  const overdue = entries.filter((e) => e.card.due! < now);
  const dueToday = entries.filter((e) => e.card.due === now);
  // The rest: the range has started, the due date is still ahead.
  const inProgress = entries.filter((e) => e.card.due! > now);

  // The menu stays open when a change from it takes the card off this page (e.g. a later due date).
  const menuCard = menu
    ? Object.values(cards)
        .flat()
        .find((c) => c.id === menu.cardId)
    : undefined;
  const menuBoardId = menuCard && lists.find((l) => l.id === menuCard.listId)?.boardId;

  const cancelPress = () => {
    clearTimeout(press.current?.timer);
    press.current = null;
  };

  // Touch: pressing and holding a card without moving opens its menu, as on a board.
  const startPress = (cardId: string, e: PointerEvent) => {
    held.current = false;
    cancelPress();
    if (e.pointerType !== 'touch') return;
    const { clientX: x, clientY: y } = e;
    const timer = window.setTimeout(() => {
      press.current = null;
      held.current = true;
      setMenu({ cardId, x, y });
    }, HOLD_MS);
    press.current = { timer, x, y };
  };

  const movePress = (e: PointerEvent) => {
    if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 8) cancelPress();
  };

  const section = (heading: string, items: Entry[]) =>
    items.length > 0 && (
      <section>
        <h2>{heading}</h2>
        <ul>
          {items.map(({ card: c, board, list }) => (
            <li
              key={c.id}
              onContextMenu={(e) => {
                e.preventDefault();
                cancelPress();
                setMenu({ cardId: c.id, x: e.clientX, y: e.clientY });
              }}
              onPointerDown={(e) => startPress(c.id, e)}
              onPointerMove={movePress}
              onPointerUp={cancelPress}
              onPointerCancel={cancelPress}
            >
              {c.label && <span className={`card-label label-${c.label}`} />}
              <a
                href={`#/b/${list.boardId}/c/${c.id}`}
                onClick={(e) => {
                  if (!held.current) return;
                  held.current = false;
                  e.preventDefault();
                }}
              >
                <span className="today-title">{c.title}</span>
                <span className="hint">
                  {board?.title} · {list.title}
                </span>
              </a>
              <span className={`due due-${dueStatus(c.due!, false, c.start)}`}>{formatDue(c.due!, c.start)}</span>
              <button
                type="button"
                className="card-check"
                role="checkbox"
                aria-checked={false}
                aria-label={t.completedAria(c.title)}
                title={t.markComplete}
                onClick={() => useBoard.getState().updateCard(c.id, { done: true })}
              />
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <div className="page">
      <TopBar
        back
        title={<h1>{t.today}</h1>}
        current="today"
        todayWatch={current ? dueSignature(cards) : undefined}
        menu={settings}
      />
      <main className="boards today">
        {section(t.overdue, overdue)}
        {section(t.dueToday, dueToday)}
        {section(t.inProgress, inProgress)}
        {current && entries.length === 0 && <p className="hint">{t.nothingToday}</p>}
      </main>

      {menu && menuCard && (
        <CardMenu
          card={menuCard}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onOpen={() => {
            location.hash = `#/b/${menuBoardId}/c/${menuCard.id}`;
          }}
        />
      )}
    </div>
  );
}
