import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import type { CollisionDetection, DragEndEvent, DragOverEvent, DragStartEvent } from '@dnd-kit/core';
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useRef, useState } from 'react';
import { api } from './api.ts';
import { CardMenu } from './CardMenu.tsx';
import { CardModal } from './CardModal.tsx';
import { Composer } from './Composer.tsx';
import { confirmDialog } from './confirm.tsx';
import { tr, useT } from './i18n.ts';
import { InlineEdit } from './InlineEdit.tsx';
import { taskProgress } from './markdown.ts';
import { Menu } from './Menu.tsx';
import { useBoard } from './store.ts';
import { TodayLink } from './TodayLink.tsx';
import type { Card, List } from './types.ts';
import { dueStatus, formatDue, isVisible, onReturn, today } from './util.ts';

type Active = { type: 'list'; list: List } | { type: 'card'; card: Card };

/**
 * For lists: the nearest list. For cards: first the list under the pointer,
 * then the nearest card in that list (or the list itself when it is empty).
 */
const collisionDetection: CollisionDetection = (args) => {
  const type = args.active.data.current?.type;
  if (type === 'list') {
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter((d) => d.data.current?.type === 'list'),
    });
  }
  const pointer = pointerWithin(args);
  const first = (pointer.length ? pointer : rectIntersection(args))[0];
  if (!first) return [];
  const hit = args.droppableContainers.find((d) => d.id === first.id);
  const listId = hit?.data.current?.type === 'card' ? hit.data.current.listId : first.id;
  const cardsInList = args.droppableContainers.filter(
    (d) => d.data.current?.type === 'card' && d.data.current.listId === listId,
  );
  if (cardsInList.length === 0) return [{ id: listId }];
  return closestCenter({ ...args, droppableContainers: cardsInList });
};

function findListOfCard(cardId: string): string | undefined {
  const cards = useBoard.getState().cards;
  return Object.keys(cards).find((listId) => cards[listId].some((c) => c.id === cardId));
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

interface Props {
  boardId: string;
  /** Card to open right after loading (coming from the "Today" view). */
  initialCardId?: string;
}

export function BoardView({ boardId, initialCardId }: Props) {
  const t = useT();
  const { board, lists, cards, missing, error, hideDone, query } = useBoard();
  const [active, setActive] = useState<Active | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ cardId: string; x: number; y: number } | null>(null);
  const [, setDay] = useState(today());
  const snapshot = useRef<{ lists: List[]; cards: Record<string, Card[]> } | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const pendingCard = useRef(initialCardId);
  /** After a long press the browser may still send a click: ignore clicks for a moment. */
  const ignoreClicksUntil = useRef(0);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

  useEffect(() => {
    useBoard.setState({
      board: null,
      lists: [],
      cards: {},
      attachments: {},
      missing: false,
      error: null,
      notice: null,
      query: '',
    });
    void useBoard.getState().load(boardId);
  }, [boardId]);

  // Returning to the window: fetch changes made on another device and recompute due date colours.
  useEffect(() => {
    const refresh = () => {
      setDay(today());
      void useBoard.getState().refresh();
    };
    const stop = onReturn(refresh);
    const timer = setInterval(() => setDay(today()), 60_000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    document.title = board ? `${board.title} · Northstar Boards` : 'Northstar Boards';
    return () => {
      document.title = 'Northstar Boards';
    };
  }, [board]);

  // Opens the card given in the URL, then shortens the URL to just the board.
  useEffect(() => {
    if (!board || !pendingCard.current) return;
    const cardId = pendingCard.current;
    pendingCard.current = undefined;
    if (findListOfCard(cardId)) setOpenCardId(cardId);
    history.replaceState(null, '', `#/b/${board.id}`);
  }, [board]);

  // Shortcuts: "/" search, "N" new card, Ctrl+Z undo deletion.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('.overlay, .menu')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        if (useBoard.getState().notice?.action) {
          e.preventDefault();
          useBoard.getState().runNoticeAction();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === '/' && !e.shiftKey) {
        e.preventDefault();
        search.current?.focus();
      } else if (e.key.toLowerCase() === 'n') {
        // New card in the list under the pointer, or in the first list when the pointer is elsewhere.
        const toggle =
          document.querySelector<HTMLElement>('.list:not(.add-list):hover .composer-toggle') ??
          document.querySelector<HTMLElement>('.list:not(.add-list) .composer-toggle');
        if (toggle) {
          e.preventDefault();
          toggle.click();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (missing) {
    return (
      <main className="boards">
        <p className="hint">{t.boardMissing}</p>
        <a href="#/">← {t.allBoards}</a>
      </main>
    );
  }
  if (!board) return null;

  const store = useBoard.getState();

  const onDragStart = ({ active: a }: DragStartEvent) => {
    snapshot.current = { lists, cards };
    useBoard.setState({ dragging: true });
    setMenu(null);
    const id = String(a.id);
    if (a.data.current?.type === 'list') {
      const list = lists.find((l) => l.id === id);
      if (list) setActive({ type: 'list', list });
    } else {
      const card = Object.values(cards)
        .flat()
        .find((c) => c.id === id);
      if (card) setActive({ type: 'card', card });
    }
  };

  // Moves a card to another list while it is still being dragged.
  const onDragOver = ({ active: a, over }: DragOverEvent) => {
    if (!over || a.data.current?.type !== 'card') return;
    const cardId = String(a.id);
    const overId = String(over.id);
    const overIsCard = over.data.current?.type === 'card';
    const from = findListOfCard(cardId);
    const to = overIsCard ? findListOfCard(overId) : overId;
    const current = useBoard.getState().cards;
    if (!from || !to || from === to || !current[to]) return;

    const card = current[from].find((c) => c.id === cardId)!;
    const target = current[to];
    const index = overIsCard ? target.findIndex((c) => c.id === overId) : target.length;
    store.setCards({
      ...current,
      [from]: current[from].filter((c) => c.id !== cardId),
      [to]: [...target.slice(0, index), { ...card, listId: to }, ...target.slice(index)],
    });
  };

  const onDragEnd = ({ active: a, over, delta, activatorEvent }: DragEndEvent) => {
    const start = snapshot.current;
    snapshot.current = null;
    setActive(null);
    useBoard.setState({ dragging: false });
    const id = String(a.id);

    if (a.data.current?.type === 'list') {
      if (!over || over.id === a.id) return;
      const from = lists.findIndex((l) => l.id === id);
      const to = lists.findIndex((l) => l.id === over.id);
      if (from < 0 || to < 0) return;
      store.setLists(arrayMove(lists, from, to));
      store.commitListMove(id);
      return;
    }

    const listId = findListOfCard(id);
    if (!listId) return;
    const current = useBoard.getState().cards;
    if (over && over.data.current?.type === 'card' && over.id !== a.id) {
      const from = current[listId].findIndex((c) => c.id === id);
      const to = current[listId].findIndex((c) => c.id === over.id);
      if (from >= 0 && to >= 0) store.setCards({ ...current, [listId]: arrayMove(current[listId], from, to) });
    }
    const after = useBoard.getState().cards[listId];
    const before = start?.cards[listId];
    const unchanged = before?.findIndex((c) => c.id === id) === after.findIndex((c) => c.id === id);
    if (!unchanged) {
      store.commitCardMove(id);
      return;
    }

    // Touch: pressing and holding a card without moving opens its menu (the equivalent of a right click).
    const touch = typeof TouchEvent !== 'undefined' && activatorEvent instanceof TouchEvent;
    if (touch && Math.hypot(delta.x, delta.y) < 6) {
      const rect = document.querySelector(`[data-card-id="${id}"]`)?.getBoundingClientRect();
      if (rect) {
        ignoreClicksUntil.current = Date.now() + 500;
        setMenu({ cardId: id, x: rect.left + 12, y: rect.bottom - 6 });
      }
    }
  };

  const onDragCancel = () => {
    if (snapshot.current) useBoard.setState(snapshot.current);
    snapshot.current = null;
    setActive(null);
    useBoard.setState({ dragging: false });
  };

  const deleteBoard = async () => {
    const ok = await confirmDialog({
      title: t.deleteBoardConfirm(board.title),
      detail: t.deleteBoardDetail,
      confirmLabel: t.deleteBoard,
    });
    if (!ok) return;
    try {
      await api.delete(`/boards/${board.id}`);
      location.hash = '#/';
    } catch {
      useBoard.setState({ error: tr().deleteBoardFailed });
    }
  };

  const duplicateBoard = async () => {
    try {
      const copy = (await api.post(`/boards/${board.id}/duplicate`, { suffix: t.copySuffix })) as { id: string };
      store.showNotice({
        text: t.boardCopied(board.title),
        actionLabel: t.open,
        action: () => (location.hash = `#/b/${copy.id}`),
      });
    } catch {
      useBoard.setState({ error: tr().duplicateBoardFailed });
    }
  };

  const allCards = Object.values(cards).flat();
  const openCard = openCardId ? allCards.find((c) => c.id === openCardId) : undefined;
  const menuCard = menu ? allCards.find((c) => c.id === menu.cardId) : undefined;
  const doneCount = allCards.filter((c) => c.done).length;
  // Changes when cards due "today" are added to or removed from this board: the link counter then refreshes.
  const now = today();
  const dueSignature = allCards
    .filter((c) => c.due && c.due <= now && !c.done)
    .map((c) => c.id)
    .join(',');
  const openCardById = (cardId: string) => {
    if (Date.now() >= ignoreClicksUntil.current) setOpenCardId(cardId);
  };

  return (
    <div className="board">
      <header className="topbar">
        <a className="back" href="#/" aria-label={t.allBoards} title={t.allBoards}>
          ←
        </a>
        <InlineEdit className="board-title" label={t.boardName} value={board.title} onSave={store.renameBoard} />
        <TodayLink watch={dueSignature} />
        <input
          ref={search}
          className="search"
          type="search"
          placeholder={t.search}
          aria-label={t.searchCards}
          title={t.searchCardsHint}
          value={query}
          onChange={(e) => store.setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              store.setQuery('');
              e.currentTarget.blur();
            }
          }}
        />
        {(doneCount > 0 || hideDone) && (
          <button
            className="ghost"
            aria-pressed={hideDone}
            title={hideDone ? t.showCompletedHint : t.hideCompletedHint}
            onClick={() => store.setHideDone(!hideDone)}
          >
            {hideDone ? t.showCompleted(doneCount) : t.hideCompleted}
          </button>
        )}
        {doneCount > 0 && (
          <button
            className="ghost danger done-action"
            title={t.deleteCompletedHint(doneCount)}
            onClick={store.deleteDoneCards}
          >
            {t.deleteCompleted}
          </button>
        )}
        <Menu
          label={t.boardActions}
          items={[
            { label: t.duplicateBoard, onSelect: duplicateBoard },
            { label: t.deleteBoard, onSelect: deleteBoard, danger: true, separated: true },
          ]}
        />
      </header>

      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        <div className="lists">
          <SortableContext items={lists.map((l) => l.id)} strategy={horizontalListSortingStrategy}>
            {lists.map((list) => (
              <ListColumn
                key={list.id}
                list={list}
                cards={cards[list.id] ?? []}
                visible={(cards[list.id] ?? []).filter((c) => isVisible(c, hideDone, query))}
                onOpenCard={openCardById}
                onCardMenu={(cardId, x, y) => setMenu({ cardId, x, y })}
              />
            ))}
          </SortableContext>
          <div className="list add-list">
            <Composer prompt={t.addList} placeholder={t.listName} onAdd={store.addList} />
          </div>
        </div>

        <DragOverlay>
          {active?.type === 'card' && <CardFace card={active.card} className="dragging" />}
          {active?.type === 'list' && active.list.collapsed && (
            <div className="list collapsed dragging">
              <CollapsedFace list={active.list} count={(cards[active.list.id] ?? []).length} />
            </div>
          )}
          {active?.type === 'list' && !active.list.collapsed && (
            <div className="list dragging">
              <div className="list-header">
                <span className="inline-edit list-title">{active.list.title}</span>
              </div>
              <div className="cards">
                {(cards[active.list.id] ?? [])
                  .filter((c) => isVisible(c, hideDone, query))
                  .map((c) => (
                    <CardFace key={c.id} card={c} />
                  ))}
              </div>
            </div>
          )}
        </DragOverlay>
      </DndContext>

      {openCard && <CardModal key={openCard.id} card={openCard} onClose={() => setOpenCardId(null)} />}

      {menu && menuCard && (
        <CardMenu
          card={menuCard}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onOpen={() => setOpenCardId(menuCard.id)}
        />
      )}
    </div>
  );
}

interface ListColumnProps {
  list: List;
  /** All cards of the list (for counting on delete). */
  cards: Card[];
  /** Cards after applying the view filters. */
  visible: Card[];
  onOpenCard: (id: string) => void;
  onCardMenu: (id: string, x: number, y: number) => void;
}

function ListColumn({ list, cards, visible, onOpenCard, onCardMenu }: ListColumnProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const { renameList, deleteList, addCard, sortListByDue, duplicate, setListCollapsed } = useBoard.getState();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: list.id,
    data: { type: 'list' },
    disabled: editing,
  });

  // Collapsed list: a narrow strip with the card count and the name. A click expands it,
  // dragging still reorders it, and a card dropped on it goes to the end of the list.
  if (list.collapsed) {
    const expand = () => setListCollapsed(list.id, false);
    return (
      <section
        ref={setNodeRef}
        className={`list collapsed ${isDragging ? 'placeholder' : ''}`}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        {...attributes}
        {...listeners}
        aria-label={t.expandListAria(list.title, cards.length)}
        title={t.expandList}
        onClick={expand}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === e.currentTarget) expand();
        }}
      >
        <CollapsedFace list={list} count={cards.length} />
      </section>
    );
  }

  return (
    <section
      ref={setNodeRef}
      className={`list ${isDragging ? 'placeholder' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {/* A list is dragged by its header. */}
      <div className="list-header" {...attributes} {...listeners} role={undefined} tabIndex={undefined}>
        <InlineEdit
          className="list-title"
          label={t.listName}
          value={list.title}
          onSave={(t) => renameList(list.id, t)}
          onEditingChange={setEditing}
        />
        <Menu
          label={t.listActions(list.title)}
          items={[
            ...(cards.some((c) => c.due) ? [{ label: t.sortByDue, onSelect: () => sortListByDue(list.id) }] : []),
            { label: t.collapseList, onSelect: () => setListCollapsed(list.id, true) },
            { label: t.duplicateList, onSelect: () => void duplicate('list', list.id) },
            // No confirmation: deleting a list can be undone from the bar at the bottom of the screen.
            { label: t.deleteList, onSelect: () => deleteList(list.id), danger: true, separated: true },
          ]}
        />
      </div>

      <div className="cards">
        <SortableContext items={visible.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          {visible.map((card) => (
            <SortableCard
              key={card.id}
              card={card}
              onOpen={() => onOpenCard(card.id)}
              onMenu={(x, y) => onCardMenu(card.id, x, y)}
            />
          ))}
        </SortableContext>
      </div>

      <Composer prompt={t.addCard} placeholder={t.cardTitle} onAdd={(title) => addCard(list.id, title)} />
    </section>
  );
}

function CollapsedFace({ list, count }: { list: List; count: number }) {
  return (
    <>
      <span className="collapsed-count">{count}</span>
      <span className="collapsed-title">{list.title}</span>
    </>
  );
}

interface SortableCardProps {
  card: Card;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
}

function SortableCard({ card, onOpen, onMenu }: SortableCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    data: { type: 'card', listId: card.listId },
  });
  return (
    <div
      ref={setNodeRef}
      className="card-slot"
      data-card-id={card.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onClick={onOpen}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(e.clientX, e.clientY);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) onOpen();
      }}
    >
      <CardFace card={card} className={isDragging ? 'placeholder' : ''} />
    </div>
  );
}

function CardFace({ card, className }: { card: Card; className?: string }) {
  const t = useT();
  const files = useBoard((s) => s.attachments[card.id]?.length ?? 0);
  const tasks = taskProgress(card.description);
  return (
    <article className={`card ${card.done ? 'done' : ''} ${className ?? ''}`}>
      {card.label && <span className={`card-label label-${card.label}`} />}
      <div className="card-body">
        <span className="card-title">{card.title}</span>
        {(card.due || files > 0 || tasks.total > 0) && (
          <div className="card-meta">
            {card.due && <span className={`due due-${dueStatus(card.due, card.done)}`}>{formatDue(card.due)}</span>}
            {tasks.total > 0 && (
              <span
                className={`card-count ${tasks.done === tasks.total ? 'complete' : ''}`}
                title={t.tasksCount(tasks.done, tasks.total)}
                aria-label={t.tasksCount(tasks.done, tasks.total)}
              >
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                  <rect x="2" y="2" width="12" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.4" />
                  <path
                    d="M5 8.2 7.2 10.400 11 6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {tasks.done}/{tasks.total}
              </span>
            )}
            {files > 0 && (
              <span className="card-count" title={t.attachmentsCount(files)} aria-label={t.attachmentsCount(files)}>
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                  <path
                    d="M13.5 7.5 8 13a3.2 3.2 0 0 1-4.5-4.5l6-6a2.1 2.1 0 0 1 3 3l-6 6a1 1 0 0 1-1.5-1.5L10.5 4.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {files}
              </span>
            )}
          </div>
        )}
      </div>
      {card.description && tasks.total === 0 && (
        <span className="card-note" title={t.hasDescription} aria-label={t.hasDescription}>
          ≡
        </span>
      )}
      <button
        type="button"
        className="card-check"
        role="checkbox"
        aria-checked={card.done}
        aria-label={t.completedAria(card.title)}
        title={card.done ? t.markIncomplete : t.markComplete}
        onClick={(e) => {
          // Clicking the circle does not open the card.
          e.stopPropagation();
          useBoard.getState().updateCard(card.id, { done: !card.done });
        }}
      >
        {card.done && '✓'}
      </button>
    </article>
  );
}
