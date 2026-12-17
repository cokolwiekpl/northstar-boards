import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { useT } from './i18n.ts';
import { useBoard } from './store.ts';
import type { Board, Card } from './types.ts';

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
  const currentBoardId = useBoard((s) => s.board?.id);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  /** null: the board list is collapsed; an array: expanded (empty while loading). */
  const [targets, setTargets] = useState<Board[] | null>(null);

  // Keeps the menu inside the window, also after the board list is expanded.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const margin = 8;
    setPos({
      left: Math.max(margin, Math.min(x, window.innerWidth - el.offsetWidth - margin)),
      top: Math.max(margin, Math.min(y, window.innerHeight - el.offsetHeight - margin)),
    });
  }, [x, y, targets]);

  useEffect(() => {
    const opened = Date.now();
    const onPointer = (e: PointerEvent) => {
      // Right after opening by touch the browser still sends events from the same gesture.
      if (Date.now() - opened < 300) return;
      if (!ref.current?.contains(e.target as Node)) onClose();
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
    if (targets) return setTargets(null);
    setTargets([]);
    try {
      const boards = await api.get<Board[]>('/boards');
      setTargets(boards.filter((b) => b.id !== currentBoardId));
    } catch {
      setTargets(null);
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

      <label className="menu-field">
        {t.dueDate}
        <input
          type="date"
          value={card.due ?? ''}
          onChange={(e) => updateCard(card.id, { due: e.target.value || null })}
        />
      </label>
      {card.due && (
        <button role="menuitem" onClick={act(() => updateCard(card.id, { due: null }))}>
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
          {targets.map((b) => (
            <button key={b.id} role="menuitem" onClick={act(() => void moveCardToBoard(card, b))}>
              {b.title}
            </button>
          ))}
          {targets.length === 0 && <span className="hint">{t.noOtherBoards}</span>}
        </div>
      )}
      <button role="menuitem" className="danger" onClick={act(() => deleteCard(card.id))}>
        {t.deleteCard}
      </button>
    </div>
  );
}
