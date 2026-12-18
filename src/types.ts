export interface Board {
  id: string;
  title: string;
  /** Order on the boards page; present only in the list of boards. */
  position?: number;
}

/** A card in the "Today" view: with the names of the board and list it comes from. */
export interface TodayCard {
  id: string;
  title: string;
  start: string | null;
  due: string;
  label: string | null;
  boardId: string;
  boardTitle: string;
  listTitle: string;
}

export interface List {
  id: string;
  boardId: string;
  title: string;
  position: number;
  /** List collapsed to a narrow strip with its name. */
  collapsed: boolean;
}

export interface Card {
  id: string;
  listId: string;
  title: string;
  description: string;
  label: string | null;
  /** Start of a date range ending on the due date (YYYY-MM-DD); only with a due date, never after it. */
  start: string | null;
  /** Due date: a plain day in YYYY-MM-DD format. */
  due: string | null;
  done: boolean;
  position: number;
}

export interface Attachment {
  id: string;
  cardId: string;
  name: string;
  mime: string;
  size: number;
}

export const LABELS = ['red', 'amber', 'green', 'blue', 'violet'] as const;
