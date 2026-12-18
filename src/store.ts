import { create } from 'zustand';
import { api, ApiError, limits } from './api.ts';
import { tr } from './i18n.ts';
import type { Attachment, Board, Card, List } from './types.ts';
import { endPosition, newId, positionAt, STEP } from './util.ts';

type CardsByList = Record<string, Card[]>;
type CardPatch = Partial<Pick<Card, 'title' | 'description' | 'label' | 'start' | 'due' | 'done'>>;

/** A short message at the bottom of the screen, optionally with one action (e.g. "Undo"). */
export interface Notice {
  text: string;
  actionLabel?: string;
  action?: () => void;
}

/** Instead of a board id: the lists of all boards at once (the "All lists" view). */
export const ALL_BOARDS = '*';

interface BoardData {
  board: Board;
  lists: List[];
  cards: Card[];
  attachments: Attachment[];
}

interface AllData {
  boards: Board[];
  lists: List[];
  cards: Card[];
  attachments: Attachment[];
}

interface BoardState {
  /** What is loaded: a board id, or ALL_BOARDS. */
  scope: string | null;
  /** The data for the scope has arrived. */
  ready: boolean;
  /** The open board; null in the "All lists" view. */
  board: Board | null;
  /** The boards whose lists are loaded, in order (just the open board on a board page). */
  boards: Board[];
  lists: List[];
  cards: CardsByList;
  /** Attachments grouped by card id. */
  attachments: Record<string, Attachment[]>;
  missing: boolean;
  error: string | null;
  notice: Notice | null;
  /** View filters: they do not change data, only which cards are visible. */
  hideDone: boolean;
  query: string;
  /** A drag is in progress: meanwhile the state is not replaced with server data. */
  dragging: boolean;

  /** Clears the state and loads a board, or all boards with ALL_BOARDS. */
  open: (scope: string) => void;
  load: (scope: string) => Promise<void>;
  /** Silent refresh from the server; skipped while saves or a drag are in progress. */
  refresh: () => Promise<void>;
  clearError: () => void;
  showNotice: (notice: Notice) => void;
  clearNotice: () => void;
  runNoticeAction: () => void;
  setHideDone: (hide: boolean) => void;
  setQuery: (query: string) => void;

  renameBoard: (title: string) => void;
  addList: (boardId: string, title: string) => void;
  renameList: (id: string, title: string) => void;
  /** Deletes a list with its cards and shows a message with an undo option. */
  deleteList: (id: string) => void;
  sortListByDue: (id: string) => void;
  setListCollapsed: (id: string, collapsed: boolean) => void;
  /** Creates a copy of a card or list right after the original. */
  duplicate: (kind: 'card' | 'list', id: string) => Promise<void>;
  addCard: (listId: string, title: string) => void;
  updateCard: (id: string, patch: CardPatch) => void;
  /** Deletes a card and shows a message with an undo option. */
  deleteCard: (id: string) => void;
  /** Deletes all completed cards from the board; a single "Undo" restores them all. */
  deleteDoneCards: () => void;
  /** Moves a card to the end of a chosen list on another board. */
  moveCardToBoard: (card: Card, target: Board, list: List) => Promise<void>;

  /** Uploads a file; waits for the server, because only the server assigns the id. */
  uploadAttachment: (cardId: string, file: File) => Promise<void>;
  deleteAttachment: (attachment: Attachment) => void;

  /** Local changes during a drag (not saved). */
  setLists: (lists: List[]) => void;
  setCards: (cards: CardsByList) => void;
  /** Saves the position after a drop. */
  commitListMove: (id: string) => void;
  commitCardMove: (id: string) => void;
}

const HIDE_DONE_KEY = 'ns:hideDone';

// Save counters: a refresh from the server must not overwrite changes that are still in flight.
let pending = 0;
let mutations = 0;

async function fetchScope(scope: string): Promise<AllData & { board: Board | null }> {
  if (scope === ALL_BOARDS) return { ...(await api.get<AllData>('/lists')), board: null };
  const data = await api.get<BoardData>(`/boards/${scope}`);
  return { ...data, boards: [data.board] };
}

function group(data: AllData & { board: Board | null }) {
  const cards: CardsByList = {};
  for (const l of data.lists) cards[l.id] = [];
  for (const c of data.cards) cards[c.listId]?.push(c);
  const attachments: Record<string, Attachment[]> = {};
  for (const a of data.attachments) (attachments[a.cardId] ??= []).push(a);
  return { board: data.board, boards: data.boards, lists: data.lists, cards, attachments, missing: false, ready: true };
}

export const useBoard = create<BoardState>((set, get) => {
  const track = async <T>(request: Promise<T>): Promise<T> => {
    pending++;
    mutations++;
    try {
      return await request;
    } finally {
      pending--;
    }
  };

  const failed = (message: string) => {
    set({ error: message });
    const scope = get().scope;
    if (scope) void get().load(scope);
  };

  /** Sends a change in the background; on error shows a message and reloads the state from the server. */
  const save = (...requests: Promise<unknown>[]) => {
    track(Promise.all(requests)).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 401) return;
      failed(tr().saveFailedRestored);
    });
  };

  const mapCard = (id: string, fn: (c: Card) => Card): CardsByList => {
    const out: CardsByList = {};
    for (const [listId, cards] of Object.entries(get().cards)) {
      out[listId] = cards.map((c) => (c.id === id ? fn(c) : c));
    }
    return out;
  };

  const findCard = (id: string): Card | undefined =>
    Object.values(get().cards)
      .flat()
      .find((c) => c.id === id);

  const removeCardLocally = (id: string) => {
    const cards: CardsByList = {};
    for (const [listId, items] of Object.entries(get().cards)) cards[listId] = items.filter((c) => c.id !== id);
    set({ cards });
  };

  const restoreCard = (card: Card) => {
    const list = get().cards[card.listId];
    if (!list || list.some((c) => c.id === card.id)) return;
    const restored = [...list, card].sort((a, b) => a.position - b.position);
    set({ cards: { ...get().cards, [card.listId]: restored } });
    save(api.post(`/cards/${card.id}/restore`));
  };

  return {
    scope: null,
    ready: false,
    board: null,
    boards: [],
    lists: [],
    cards: {},
    attachments: {},
    missing: false,
    error: null,
    notice: null,
    hideDone: localStorage.getItem(HIDE_DONE_KEY) === '1',
    query: '',
    dragging: false,

    open(scope) {
      set({
        scope,
        ready: false,
        board: null,
        boards: [],
        lists: [],
        cards: {},
        attachments: {},
        missing: false,
        error: null,
        notice: null,
        query: '',
      });
      void get().load(scope);
    },

    async load(scope) {
      try {
        const data = await fetchScope(scope);
        // Meanwhile the user may have gone to another board or view.
        if (get().scope === scope) set(group(data));
      } catch (e) {
        if (get().scope !== scope) return;
        if (e instanceof ApiError && e.status === 404) set({ board: null, missing: true });
        else if (!(e instanceof ApiError && e.status === 401)) {
          set({ error: scope === ALL_BOARDS ? tr().loadListsFailed : tr().loadBoardFailed });
        }
      }
    },

    async refresh() {
      const scope = get().scope;
      if (!scope || !get().ready || pending > 0 || get().dragging) return;
      const seen = mutations;
      try {
        const data = await fetchScope(scope);
        // If something changed locally in the meantime, the response is already stale.
        if (seen !== mutations || pending > 0 || get().dragging || get().scope !== scope) return;
        set(group(data));
      } catch {
        // Silent refresh: a missing network is not worth an error message here.
      }
    },

    clearError: () => set({ error: null }),
    showNotice: (notice) => set({ notice }),
    clearNotice: () => set({ notice: null }),
    runNoticeAction() {
      const action = get().notice?.action;
      set({ notice: null });
      action?.();
    },

    setHideDone(hide) {
      localStorage.setItem(HIDE_DONE_KEY, hide ? '1' : '0');
      set({ hideDone: hide });
    },
    setQuery: (query) => set({ query }),

    renameBoard(title) {
      const board = get().board;
      if (!board) return;
      set({ board: { ...board, title }, boards: get().boards.map((b) => (b.id === board.id ? { ...b, title } : b)) });
      save(api.patch(`/boards/${board.id}`, { title }));
    },

    addList(boardId, title) {
      const list: List = {
        id: newId(),
        boardId,
        title,
        position: endPosition(get().lists.filter((l) => l.boardId === boardId)),
        collapsed: false,
      };
      set({ lists: [...get().lists, list], cards: { ...get().cards, [list.id]: [] } });
      save(api.post('/lists', { id: list.id, boardId: list.boardId, title, position: list.position }));
    },

    setListCollapsed(id, collapsed) {
      set({ lists: get().lists.map((l) => (l.id === id ? { ...l, collapsed } : l)) });
      save(api.patch(`/lists/${id}`, { collapsed }));
    },

    renameList(id, title) {
      set({ lists: get().lists.map((l) => (l.id === id ? { ...l, title } : l)) });
      save(api.patch(`/lists/${id}`, { title }));
    },

    deleteList(id) {
      const list = get().lists.find((l) => l.id === id);
      if (!list) return;
      const { [id]: listCards = [], ...cards } = get().cards;
      set({ lists: get().lists.filter((l) => l.id !== id), cards });
      save(api.delete(`/lists/${id}`));

      const restore = () => {
        // Only while the list's board is still on screen (on its page or in "All lists").
        if (!get().boards.some((b) => b.id === list.boardId) || get().lists.some((l) => l.id === id)) return;
        set({
          lists: [...get().lists, list].sort((a, b) => a.position - b.position),
          cards: { ...get().cards, [id]: listCards },
        });
        save(api.post(`/lists/${id}/restore`));
      };
      set({
        notice: { text: tr().listDeleted(list.title, listCards.length), actionLabel: tr().undo, action: restore },
      });
    },

    sortListByDue(id) {
      const items = get().cards[id] ?? [];
      // Cards with a due date first, earliest first; cards without one keep their order at the end.
      const sorted = [...items].sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
      if (sorted.every((c, i) => c.id === items[i].id)) return;
      const renumbered = sorted.map((c, i) => ({ ...c, position: (i + 1) * STEP }));
      set({ cards: { ...get().cards, [id]: renumbered } });
      save(...renumbered.map((c) => api.patch(`/cards/${c.id}`, { position: c.position })));
    },

    async duplicate(kind, id) {
      const scope = get().scope;
      if (!scope) return;
      try {
        await track(api.post(`/${kind}s/${id}/duplicate`, { suffix: tr().copySuffix }));
        // The copy is made on the server (files included), so simply reload the board.
        await get().load(scope);
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return;
        failed(kind === 'card' ? tr().duplicateCardFailed : tr().duplicateListFailed);
      }
    },

    addCard(listId, title) {
      const current = get().cards[listId] ?? [];
      const card: Card = {
        id: newId(),
        listId,
        title,
        description: '',
        label: null,
        start: null,
        due: null,
        done: false,
        position: endPosition(current),
      };
      set({ cards: { ...get().cards, [listId]: [...current, card] } });
      save(api.post('/cards', { id: card.id, listId, title, position: card.position }));
    },

    updateCard(id, patch) {
      set({ cards: mapCard(id, (c) => ({ ...c, ...patch })) });
      save(api.patch(`/cards/${id}`, patch));
    },

    deleteCard(id) {
      const card = findCard(id);
      if (!card) return;
      removeCardLocally(id);
      save(api.delete(`/cards/${id}`));
      set({
        notice: { text: tr().cardDeleted(card.title), actionLabel: tr().undo, action: () => restoreCard(card) },
      });
    },

    deleteDoneCards() {
      const done = Object.values(get().cards)
        .flat()
        .filter((c) => c.done);
      if (done.length === 0) return;
      const ids = new Set(done.map((c) => c.id));
      const cards: CardsByList = {};
      for (const [listId, items] of Object.entries(get().cards)) cards[listId] = items.filter((c) => !ids.has(c.id));
      set({ cards });
      save(...done.map((c) => api.delete(`/cards/${c.id}`)));
      set({
        notice: {
          text: tr().completedDeleted(done.length),
          actionLabel: tr().undo,
          action: () => done.forEach(restoreCard),
        },
      });
    },

    async moveCardToBoard(card, target, list) {
      removeCardLocally(card.id);
      try {
        await track(api.post(`/cards/${card.id}/move`, { boardId: target.id, listId: list.id }));
        // In "All lists" the target board is on screen too: the card lands at the end of the list.
        const targetCards = get().cards[list.id];
        if (targetCards) {
          const moved = { ...card, listId: list.id, position: endPosition(targetCards) };
          set({ cards: { ...get().cards, [list.id]: [...targetCards, moved] } });
        }
        set({ notice: { text: tr().cardMoved(card.title, list.title, target.title) } });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return;
        failed(tr().moveCardFailed);
      }
    },

    async uploadAttachment(cardId, file) {
      // Check the size before uploading: the server drops the connection for a file that is too large,
      // and the browser would report that as a generic network error.
      if (file.size > limits.maxUploadMb * 1024 * 1024) {
        set({ error: tr().fileTooLarge(file.name, limits.maxUploadMb) });
        return;
      }
      try {
        const attachment = await track(api.upload<Attachment>(`/cards/${cardId}/attachments`, file));
        const all = get().attachments;
        set({ attachments: { ...all, [cardId]: [...(all[cardId] ?? []), attachment] } });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return;
        const tooLarge = e instanceof ApiError && e.status === 413;
        set({ error: tooLarge ? tr().fileTooLarge(file.name, limits.maxUploadMb) : tr().uploadFailed(file.name) });
      }
    },

    deleteAttachment(attachment) {
      const all = get().attachments;
      set({
        attachments: {
          ...all,
          [attachment.cardId]: (all[attachment.cardId] ?? []).filter((a) => a.id !== attachment.id),
        },
      });
      save(api.delete(`/attachments/${attachment.id}`));
    },

    setLists: (lists) => set({ lists }),
    setCards: (cards) => set({ cards }),

    commitListMove(id) {
      const lists = get().lists;
      const boardId = lists.find((l) => l.id === id)?.boardId;
      // Positions are counted among the lists of the same board (in "All lists" others are loaded too).
      const siblings = lists.filter((l) => l.boardId === boardId);
      const index = siblings.findIndex((l) => l.id === id);
      if (index < 0) return;
      const position = positionAt(siblings, index);
      if (position === null) {
        const renumbered = new Map(siblings.map((l, i) => [l.id, (i + 1) * STEP]));
        set({ lists: lists.map((l) => (renumbered.has(l.id) ? { ...l, position: renumbered.get(l.id)! } : l)) });
        save(...siblings.map((l) => api.patch(`/lists/${l.id}`, { position: renumbered.get(l.id) })));
        return;
      }
      set({ lists: lists.map((l) => (l.id === id ? { ...l, position } : l)) });
      save(api.patch(`/lists/${id}`, { position }));
    },

    commitCardMove(id) {
      const all = get().cards;
      const listId = Object.keys(all).find((k) => all[k].some((c) => c.id === id));
      if (!listId) return;
      const items = all[listId];
      const index = items.findIndex((c) => c.id === id);
      const position = positionAt(items, index);
      if (position === null) {
        const renumbered = items.map((c, i) => ({ ...c, listId, position: (i + 1) * STEP }));
        set({ cards: { ...all, [listId]: renumbered } });
        save(...renumbered.map((c) => api.patch(`/cards/${c.id}`, { listId, position: c.position })));
        return;
      }
      set({ cards: { ...all, [listId]: items.map((c) => (c.id === id ? { ...c, listId, position } : c)) } });
      save(api.patch(`/cards/${id}`, { listId, position }));
    },
  };
});
