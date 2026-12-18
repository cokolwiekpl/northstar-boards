const cards = (n: number) => (n === 1 ? '1 card' : `${n} cards`);

/** English interface texts. This defines the set of keys: every language must have the same ones. */
export const en = {
  /** Locale for dates and numbers. */
  locale: 'en-US',

  // ---------- common ----------
  allBoards: 'All boards',
  close: 'Close',
  cancel: 'Cancel',
  undo: 'Undo',
  open: 'Open',
  done: 'Done',
  /** Labels of the date fields: a range "From – Due", or just "Due" as the deadline. */
  dueDate: 'Due',
  clickToRename: 'Click to rename',
  markComplete: 'Mark as complete',
  markIncomplete: 'Mark as incomplete',
  completedAria: (title: string) => `Completed: ${title}`,

  // ---------- login ----------
  password: 'Password',
  logIn: 'Log in',
  wrongPassword: 'Incorrect password',
  tooManyAttempts: 'Too many attempts. Try again in a few minutes.',
  noConnection: 'Cannot reach the server',
  loginFailed: 'Could not log in',
  language: 'Language',

  // ---------- boards page ----------
  boards: 'Boards',
  settings: 'Settings',
  themeSystem: 'System theme',
  themeLight: 'Light theme',
  themeDark: 'Dark theme',
  logOut: 'Log out',
  logOutAll: 'Log out on all devices',
  newBoard: 'New board',
  newBoardName: 'New board name',
  create: 'Create',
  noBoards: 'You have no boards yet. Create your first one above.',
  loadBoardsFailed: 'Could not load boards.',
  createBoardFailed: 'Could not create the board.',
  saveBoardOrderFailed: 'Could not save the board order.',

  // ---------- board ----------
  boardMissing: 'This board does not exist.',
  boardName: 'Board name',
  search: 'Search',
  searchCards: 'Search cards',
  searchCardsHint: 'Search cards (shortcut: /)',
  showCompletedHint: 'Show completed cards',
  hideCompletedHint: 'Hide completed cards',
  showCompleted: (n: number) => `Show completed (${n})`,
  hideCompleted: 'Hide completed',
  deleteCompleted: 'Delete completed',
  deleteCompletedHint: (n: number) => `Delete all completed cards from this board (${n})`,
  boardActions: 'Board actions',
  duplicateBoard: 'Duplicate board',
  deleteBoard: 'Delete board',
  deleteBoardConfirm: (title: string) => `Delete board “${title}”?`,
  deleteBoardDetail: 'All its lists, cards and attachments will be deleted with it. This cannot be undone.',
  deleteBoardFailed: 'Could not delete the board.',
  boardCopied: (title: string) => `Created a copy of board “${title}”`,
  duplicateBoardFailed: 'Could not duplicate the board.',
  /** Suffix in brackets added to the name of a copied card, list or board. */
  copySuffix: 'copy',

  // ---------- lists ----------
  addList: 'Add list',
  listName: 'List name',
  expandList: 'Expand list',
  expandListAria: (title: string, n: number) => `Expand list ${title} (${cards(n)})`,
  listActions: (title: string) => `Actions for list ${title}`,
  sortByDue: 'Sort by due date',
  collapseList: 'Collapse list',
  duplicateList: 'Duplicate list',
  deleteList: 'Delete list',

  // ---------- cards ----------
  addCard: 'Add card',
  cardTitle: 'Card title',
  tasksCount: (done: number, total: number) => `Tasks: ${done} of ${total}`,
  attachmentsCount: (n: number) => `Attachments: ${n}`,
  hasDescription: 'Card has a description',
  cardAria: (title: string) => `Card ${title}`,
  removeDue: 'Remove due date',
  startDate: 'From',
  startNeedsDue: 'Set the “Due” date first',
  removeStart: 'Remove start date',
  openCard: 'Open card',
  duplicateCard: 'Duplicate card',
  moveToBoard: 'Move to another board',
  noOtherBoards: 'No other boards',
  noListsOnBoard: 'This board has no lists',
  deleteCard: 'Delete card',

  // ---------- date field ----------
  pickDate: 'Pick a date',
  clearDate: 'Clear',
  todayButton: 'Today',
  prevMonth: 'Previous month',
  nextMonth: 'Next month',
  /** First day of the week in the calendar: 0 Sunday, 1 Monday. */
  weekStart: 0,

  // ---------- card window ----------
  card: 'Card',
  attachments: 'Attachments',
  addFile: '+ Add file',
  deleteFile: 'Delete file',
  deleteFileAria: (name: string) => `Delete file ${name}`,
  deleteFileConfirm: (name: string) => `Delete file “${name}”?`,
  uploading: (n: number) => `Uploading files (${n})…`,
  noFiles: 'No files. You can also drag them onto this window or paste an image (Ctrl+V).',
  completed: 'Completed',
  label: 'Label',
  noLabel: 'No label',
  labelNames: { red: 'Red', amber: 'Yellow', green: 'Green', blue: 'Blue', violet: 'Purple' } as Record<string, string>,
  labelAria: (name: string) => `${name} label`,
  /** File name prefix for an image pasted from the clipboard. */
  screenshotName: 'screenshot',

  // ---------- description ----------
  addDescription: 'Add a description…',
  description: 'Description',
  descriptionEditAria: 'Description. Click to edit',
  clickToEdit: 'Click to edit',
  descriptionPlaceholder: 'Add a description… Markdown is supported.',
  formatting: 'Formatting',
  bold: 'Bold',
  italic: 'Italic',
  heading: 'Heading',
  bulletList: 'Bulleted list',
  bulletListButton: '• List',
  taskList: 'Task list',
  taskListButton: '☐ Task',
  link: 'Link',
  code: 'Code',
  sampleText: 'text',
  sampleLinkText: 'link text',
  sampleCode: 'code',

  // ---------- shortcuts ----------
  shortcuts: 'Keyboard shortcuts',
  shortcutsHint: 'Keyboard shortcuts (?)',
  mouse: 'Mouse',
  shortcutList: [
    { keys: ['/'], action: 'Search cards on the board' },
    { keys: ['N'], action: 'New card in the list under the cursor (or the first one)' },
    { keys: ['Ctrl', 'Z'], action: 'Undo a deletion while the message is visible' },
    { keys: ['Ctrl', 'V'], action: 'Paste an image from the clipboard into the open card' },
    { keys: ['Enter'], action: 'Confirm a name or add a card' },
    { keys: ['Esc'], action: 'Close a window or menu, clear the search' },
    { keys: ['?'], action: 'Show this list of shortcuts' },
  ],
  mouseList: [
    { keys: ['Right click'], action: 'Card menu: due date, duplicate, move, delete' },
    { keys: ['Drag'], action: 'Reorder cards, lists and boards' },
    { keys: ['Click a name'], action: 'Rename a list or board' },
  ],
  touchHint: 'On a phone, press and hold a card to open its menu.',

  // ---------- "Today" ----------
  today: 'Today',
  todayHint: 'Cards due today, overdue and in progress, from all boards',
  overdue: 'Overdue',
  dueToday: 'Due today',
  inProgress: 'In progress',
  nothingToday: 'Nothing due today, overdue or in progress.',
  loadCardsFailed: 'Could not load cards.',
  saveFailed: 'Could not save the change.',

  // ---------- "All lists" ----------
  allLists: 'All lists',
  allListsHint: 'Lists from all boards in one view',
  openBoard: 'Open board',
  noBoardsYet: 'There are no boards yet.',
  nothingFound: 'No cards match the search.',
  loadListsFailed: 'Could not load the lists.',

  // ---------- messages ----------
  saveFailedRestored: 'Could not save the change. Restored the state from the server.',
  loadBoardFailed: 'Could not load the board.',
  listDeleted: (title: string, n: number) => `Deleted list “${title}”${n ? ` (${cards(n)})` : ''}`,
  cardDeleted: (title: string) => `Deleted card “${title}”`,
  completedDeleted: (n: number) => `Deleted completed cards (${n})`,
  duplicateCardFailed: 'Could not duplicate the card.',
  duplicateListFailed: 'Could not duplicate the list.',
  cardMoved: (card: string, list: string, board: string) => `Moved “${card}” to list “${list}” on board “${board}”`,
  moveCardFailed: 'Could not move the card.',
  fileTooLarge: (name: string, mb: number) => `File “${name}” is too large (limit ${mb} MB).`,
  uploadFailed: (name: string) => `Could not upload file “${name}”.`,
};

export type Messages = typeof en;
