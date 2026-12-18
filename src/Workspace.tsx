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
import { Fragment, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { CardFace, CollapsedFace } from './CardFace.tsx';
import { CardMenu } from './CardMenu.tsx';
import { CardModal } from './CardModal.tsx';
import { Composer } from './Composer.tsx';
import { useT } from './i18n.ts';
import { InlineEdit } from './InlineEdit.tsx';
import { Menu } from './Menu.tsx';
import { useBoard } from './store.ts';
import type { Board, Card, List } from './types.ts';
import { isVisible, onReturn, today } from './util.ts';

type Active = { type: 'list'; list: List } | { type: 'card'; card: Card };

/**
 * For lists: the nearest list of the same board (lists do not move between boards). For cards: first the
 * list under the pointer, then the nearest card in that list (or the list itself when it is empty).
 */
const collisionDetection: CollisionDetection = (args) => {
  const type = args.active.data.current?.type;
  if (type === 'list') {
    const boardId = args.active.data.current?.boardId;
    return closestCenter({
      ...args,
      droppableContainers: args.droppableContainers.filter(
        (d) => d.data.current?.type === 'list' && d.data.current.boardId === boardId,
      ),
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

/** Changes when cards for "Today" are added or removed: the "Today" link counter then refreshes. */
export function dueSignature(cards: Record<string, Card[]>): string {
  const now = today();
  return Object.values(cards)
    .flat()
    .filter((c) => c.due && !c.done && (c.due <= now || (c.start !== null && c.start <= now)))
    .map((c) => c.id)
    .join(',');
}

interface Props {
  /** Search field in the top bar, for the "/" shortcut. */
  search: RefObject<HTMLInputElement | null>;
  /**
   * Lists of all loaded boards, grouped under board names ("All lists"). While searching, only
   * lists with matching cards are shown, and collapsed ones are shown open.
   */
  grouped?: boolean;
  /** Card to open right away (from a link, e.g. in the "Today" view). */
  initialCardId?: string;
}

/**
 * The lists with their cards, as on a board: dragging, the card window and menu, list menus,
 * shortcuts. Used by a board page and by the "All lists" view. Render it only once the data is loaded.
 */
export function Workspace({ search, grouped = false, initialCardId }: Props) {
  const t = useT();
  const { boards, lists, cards, hideDone, query } = useBoard();
  const [active, setActive] = useState<Active | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(() =>
    initialCardId && findListOfCard(initialCardId) ? initialCardId : null,
  );
  const [menu, setMenu] = useState<{ cardId: string; x: number; y: number } | null>(null);
  const [, setDay] = useState(today());
  const snapshot = useRef<{ lists: List[]; cards: Record<string, Card[]> } | null>(null);
  /** After a long press the browser may still send a click: ignore clicks for a moment. */
  const ignoreClicksUntil = useRef(0);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  );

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
  }, [search]);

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

  // Moves a card to another list (also on another board) while it is still being dragged.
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

  const allCards = Object.values(cards).flat();
  const openCard = openCardId ? allCards.find((c) => c.id === openCardId) : undefined;
  const menuCard = menu ? allCards.find((c) => c.id === menu.cardId) : undefined;
  const openCardById = (cardId: string) => {
    if (Date.now() >= ignoreClicksUntil.current) setOpenCardId(cardId);
  };

  const visibleOf = (listId: string) => (cards[listId] ?? []).filter((c) => isVisible(c, hideDone, query));
  const searching = grouped && query.trim() !== '';
  const groups = boards
    .map((board) => ({
      board,
      lists: lists.filter((l) => l.boardId === board.id && (!searching || visibleOf(l.id).length > 0)),
    }))
    .filter((g) => !searching || g.lists.length > 0);

  const columns = (board: Board, boardLists: List[]) => (
    <>
      <SortableContext items={boardLists.map((l) => l.id)} strategy={horizontalListSortingStrategy}>
        {boardLists.map((list) => (
          <ListColumn
            key={list.id}
            list={list}
            collapsed={list.collapsed && !searching}
            cards={cards[list.id] ?? []}
            visible={visibleOf(list.id)}
            onOpenCard={openCardById}
            onCardMenu={(cardId, x, y) => setMenu({ cardId, x, y })}
          />
        ))}
      </SortableContext>
      {!searching && (
        <div className="list add-list">
          <Composer prompt={t.addList} placeholder={t.listName} onAdd={(title) => store.addList(board.id, title)} />
        </div>
      )}
    </>
  );

  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      >
        <div className={grouped ? 'lists all-lists' : 'lists'}>
          {groups.map(({ board, lists: boardLists }) =>
            grouped ? (
              <section key={board.id} className="board-group" aria-label={board.title}>
                <a className="board-group-title" href={`#/b/${board.id}`} title={t.openBoard}>
                  {board.title}
                </a>
                <div className="board-group-lists">{columns(board, boardLists)}</div>
              </section>
            ) : (
              <Fragment key={board.id}>{columns(board, boardLists)}</Fragment>
            ),
          )}
        </div>

        <DragOverlay>
          {active?.type === 'card' && <BoardCard card={active.card} className="dragging" />}
          {active?.type === 'list' && active.list.collapsed && !searching && (
            <div className="list collapsed dragging">
              <CollapsedFace list={active.list} count={(cards[active.list.id] ?? []).length} />
            </div>
          )}
          {active?.type === 'list' && !(active.list.collapsed && !searching) && (
            <div className="list dragging">
              <div className="list-header">
                <span className="inline-edit list-title">{active.list.title}</span>
              </div>
              <div className="cards">
                {visibleOf(active.list.id).map((c) => (
                  <BoardCard key={c.id} card={c} />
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
    </>
  );
}

interface ListColumnProps {
  list: List;
  /** Shown as a narrow strip (in a search in "All lists" collapsed lists are shown open). */
  collapsed: boolean;
  /** All cards of the list (for counting on delete). */
  cards: Card[];
  /** Cards after applying the view filters. */
  visible: Card[];
  onOpenCard: (id: string) => void;
  onCardMenu: (id: string, x: number, y: number) => void;
}

function ListColumn({ list, collapsed, cards, visible, onOpenCard, onCardMenu }: ListColumnProps) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const { renameList, deleteList, addCard, sortListByDue, duplicate, setListCollapsed } = useBoard.getState();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: list.id,
    data: { type: 'list', boardId: list.boardId },
    disabled: editing,
  });

  // Collapsed list: a narrow strip with the card count and the name. A click expands it,
  // dragging still reorders it, and a card dropped on it goes to the end of the list.
  if (collapsed) {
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
      <BoardCard card={card} className={isDragging ? 'placeholder' : ''} />
    </div>
  );
}

/** A card: the attachment count comes from the store, the circle toggles completion. */
function BoardCard({ card, className }: { card: Card; className?: string }) {
  const files = useBoard((s) => s.attachments[card.id]?.length ?? 0);
  return (
    <CardFace
      card={card}
      files={files}
      className={className}
      onToggleDone={() => useBoard.getState().updateCard(card.id, { done: !card.done })}
    />
  );
}
