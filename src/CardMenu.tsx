import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { DateField } from './DateField.tsx';
import { useT } from './i18n.ts';
import { useBoard } from './store.ts';
import type { Board, Card, List } from './types.ts';
import { duePatch, startPatch } from './util.ts';

interface Props {
  card: Card;
  x: number;
  y: number;
  onClose: () => void;
  onOpen: () => void;
}

/** Card context menu: right mouse button or press and hold. */
export function CardMenu({ card, x, y, onClose, onOpen }: Props) {
  const t = useT();
  const { updateCard, deleteCard, moveCardToBoard, duplicate } = useBoard.getState();
  // The card's own board (in "All lists" several boards are loaded at once).
  const currentBoardId = useBoard((s) => s.lists.find((l) => l.id === card.listId)?.boardId);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  /** null: the board list is collapsed; an array: expanded (empty while loading). */
  const [targets, setTargets] = useState<Board[] | null>(null);
  /** The target board whose lists are shown (`lists` is null while they load). */
  const [expanded, setExpanded] = useState<{ boardId: string; lists: List[] | null } | null>(null);
  const expandedLists = useRef<HTMLDivElement>(null);

  // Keeps the menu inside the window, also after the board list or a board's lists are expanded.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const margin = 8;
    setPos({
      left: Math.max(margin, Math.min(x, window.innerWidth - el.offsetWidth - margin)),
      top: Math.max(margin, Math.min(y, window.innerHeight - el.offsetHeight - margin)),
    });
  }, [x, y, targets, expanded]);

  // The lists of a board near the bottom of the board list are scrolled into view.
  useEffect(() => {
    expandedLists.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded]);

  useEffect(() => {
    const opened = Date.now();
    const onPointer = (e: PointerEvent) => {
      // Right after opening by touch the browser still sends events from the same gesture.
      if (Date.now() - opened < 300) return;
      // The calendar of a date field opens outside the menu, but belongs to it.
      if (!ref.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.calendar')) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const act = (fn: () => void) => () => {
    fn();
    onClose();
  };

  const toggleTargets = async () => {
    setExpanded(null);
    if (targets) return setTargets(null);
    setTargets([]);
    try {
      const boards = await api.get<Board[]>('/boards');
      setTargets(boards.filter((b) => b.id !== currentBoardId));
    } catch {
      setTargets(null);
    }
  };

  /** Shows or hides the lists of a target board; the card is moved only once a list is chosen. */
  const toggleBoard = async (boardId: string) => {
    if (expanded?.boardId === boardId) return setExpanded(null);
    setExpanded({ boardId, lists: null });
    const keep = (lists: List[] | null) => (e: typeof expanded) =>
      e?.boardId === boardId ? (lists ? { boardId, lists } : null) : e;
    try {
      const data = await api.get<{ lists: List[] }>(`/boards/${boardId}`);
      setExpanded(keep(data.lists));
    } catch {
      setExpanded(keep(null));
    }
  };

  return (
    <div
      ref={ref}
      className="menu"
      role="menu"
      aria-label={t.cardAria(card.title)}
      style={pos}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button role="menuitem" onClick={act(() => updateCard(card.id, { done: !card.done }))}>
        {card.done ? t.markIncomplete : t.markComplete}
      </button>

      <hr />

      {/* As in the card window: the start date is always visible, but needs a due date first. */}
      <label className="menu-field" title={card.due ? undefined : t.startNeedsDue}>
        {t.startDate}
        <DateField
          label={t.startDate}
          value={card.start}
          max={card.due}
          rangeStart={card.start}
          rangeEnd={card.due}
          disabled={!card.due}
          title={card.due ? undefined : t.startNeedsDue}
          onChange={(start) => {
            const patch = startPatch(card, start);
            if (patch) updateCard(card.id, patch);
          }}
        />
      </label>
      <label className="menu-field">
        {t.dueDate}
        <DateField
          label={t.dueDate}
          value={card.due}
          min={card.start}
          rangeStart={card.start}
          rangeEnd={card.due}
          onChange={(due) => updateCard(card.id, duePatch(card, due))}
        />
      </label>
      {card.start && (
        <button role="menuitem" className="menu-clear danger" onClick={act(() => updateCard(card.id, { start: null }))}>
          {t.removeStart}
        </button>
      )}
      {card.due && (
        <button role="menuitem" className="menu-clear danger" onClick={act(() => updateCard(card.id, duePatch(card, null)))}>
          {t.removeDue}
        </button>
      )}

      <hr />

      <button role="menuitem" onClick={act(onOpen)}>
        {t.openCard}
      </button>
      <button role="menuitem" onClick={act(() => void duplicate('card', card.id))}>
        {t.duplicateCard}
      </button>
      <button role="menuitem" aria-expanded={targets !== null} onClick={toggleTargets}>
        {t.moveToBoard} {targets ? '▾' : '▸'}
      </button>
      {targets && (
        <div className="menu-sub">
          {targets.map((b) => {
            const open = expanded?.boardId === b.id;
            return (
              <Fragment key={b.id}>
                <button role="menuitem" aria-expanded={open} onClick={() => void toggleBoard(b.id)}>
                  {b.title} {open ? '▾' : '▸'}
                </button>
                {open && expanded.lists && (
                  <div ref={expandedLists} className="menu-sub">
                    {expanded.lists.map((l) => (
                      <button key={l.id} role="menuitem" onClick={act(() => void moveCardToBoard(card, b, l))}>
                        {l.title}
                      </button>
                    ))}
                    {expanded.lists.length === 0 && <span className="hint">{t.noListsOnBoard}</span>}
                  </div>
                )}
              </Fragment>
            );
          })}
          {targets.length === 0 && <span className="hint">{t.noOtherBoards}</span>}
        </div>
      )}
      <button role="menuitem" className="danger" onClick={act(() => deleteCard(card.id))}>
        {t.deleteCard}
      </button>
    </div>
  );
}
