import { closestCenter, DndContext, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import { arrayMove, rectSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from './api.ts';
import { Menu } from './Menu.tsx';
import { LANGUAGES, setLang, useLang, useT } from './i18n.ts';
import { getTheme, setTheme } from './theme.ts';
import { TodayLink } from './TodayLink.tsx';
import type { Board } from './types.ts';
import { newId, onReturn, positionAt, STEP } from './util.ts';

interface Props {
  onLogout: () => void;
  onLogoutAll: () => void;
}

export function Boards({ onLogout, onLogoutAll }: Props) {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const [theme, setThemeState] = useState(getTheme());
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [title, setTitle] = useState('');
  /** A message key rather than ready text: after a language change the error is translated too. */
  const [error, setError] = useState<'loadBoardsFailed' | 'createBoardFailed' | 'saveBoardOrderFailed' | null>(
    null,
  );

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  const load = useCallback(() => {
    api
      .get<Board[]>('/boards')
      .then(setBoards)
      .catch((e: unknown) => {
        if (!(e instanceof ApiError && e.status === 401)) setError('loadBoardsFailed');
      });
  }, []);

  useEffect(() => {
    load();
    return onReturn(load);
  }, [load]);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    if (!name) return;
    const board = { id: newId(), title: name };
    try {
      await api.post('/boards', board);
      location.hash = `#/b/${board.id}`;
    } catch {
      setError('createBoardFailed');
    }
  };

  // Tiles are links: after a drop the browser would treat the gesture as a click and open the board.
  // So clicks on links are blocked for a moment after dragging.
  const justDragged = useRef(false);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (justDragged.current) e.preventDefault();
    };
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, []);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false), 100);
    if (!boards || !over || active.id === over.id) return;
    const from = boards.findIndex((b) => b.id === active.id);
    const to = boards.findIndex((b) => b.id === over.id);
    if (from < 0 || to < 0) return;

    let moved = arrayMove(boards, from, to);
    const position = positionAt(
      moved.map((b) => ({ position: b.position ?? 0 })),
      to,
    );
    let requests: Promise<unknown>[];
    if (position === null) {
      // No room left between the neighbours: renumber all of them.
      moved = moved.map((b, i) => ({ ...b, position: (i + 1) * STEP }));
      requests = moved.map((b) => api.patch(`/boards/${b.id}`, { position: b.position }));
    } else {
      moved = moved.map((b) => (b.id === active.id ? { ...b, position } : b));
      requests = [api.patch(`/boards/${active.id}`, { position })];
    }
    setBoards(moved);
    Promise.all(requests).catch(() => {
      setError('saveBoardOrderFailed');
      load();
    });
  };

  return (
    <main className="boards">
      <header className="topbar">
        <h1>{t.boards}</h1>
        <TodayLink />
        <Menu
          label={t.settings}
          items={[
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
            { label: t.logOut, onSelect: onLogout, separated: true },
            { label: t.logOutAll, onSelect: onLogoutAll },
          ]}
        />
      </header>

      {error && <p className="form-error">{t[error]}</p>}

      <div className="board-grid">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          onDragCancel={() => (justDragged.current = false)}
        >
          <SortableContext items={boards?.map((b) => b.id) ?? []} strategy={rectSortingStrategy}>
            {boards?.map((b) => (
              <BoardTile key={b.id} board={b} />
            ))}
          </SortableContext>
        </DndContext>
        <form className="board-tile new" onSubmit={create}>
          <input
            placeholder={t.newBoard}
            aria-label={t.newBoardName}
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button className="primary" type="submit" disabled={!title.trim()}>
            {t.create}
          </button>
        </form>
      </div>

      {boards?.length === 0 && <p className="hint">{t.noBoards}</p>}
    </main>
  );
}

/** Board tile: a click opens the board, dragging changes the order. */
function BoardTile({ board }: { board: Board }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: board.id });
  return (
    <a
      ref={setNodeRef}
      className={`board-tile ${isDragging ? 'lifted' : ''}`}
      href={`#/b/${board.id}`}
      draggable={false}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      role={undefined}
    >
      {board.title}
    </a>
  );
}
