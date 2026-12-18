import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.DATA_DIR ?? './data';
/** Directory with attachment files; the file name on disk is the attachment id. */
export const filesDir = join(dir, 'files');
mkdirSync(filesDir, { recursive: true });

export const db = new DatabaseSync(join(dir, 'northstar.db'));

db.exec(`
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS boards (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS lists (
    id       TEXT PRIMARY KEY,
    board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
    title    TEXT NOT NULL,
    position REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS lists_board ON lists(board_id);

  CREATE TABLE IF NOT EXISTS cards (
    id          TEXT PRIMARY KEY,
    list_id     TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
    title       TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    label       TEXT,
    position    REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS cards_list ON cards(list_id);

  CREATE TABLE IF NOT EXISTS attachments (
    id         TEXT PRIMARY KEY,
    card_id    TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    mime       TEXT NOT NULL,
    size       INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS attachments_card ON attachments(card_id);

  CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );
`);

// Migrations: columns added after the first version.
const cardColumns = db.prepare('PRAGMA table_info(cards)').all().map((c) => c.name);
if (!cardColumns.includes('due')) db.exec('ALTER TABLE cards ADD COLUMN due TEXT');
if (!cardColumns.includes('done')) db.exec('ALTER TABLE cards ADD COLUMN done INTEGER NOT NULL DEFAULT 0');
// A deleted card gets a timestamp and can be restored for an hour; after that it is gone for good.
if (!cardColumns.includes('deleted_at')) db.exec('ALTER TABLE cards ADD COLUMN deleted_at INTEGER');
// Optional start of a date range ending on the due date; only together with a due date, never after it.
if (!cardColumns.includes('start')) db.exec('ALTER TABLE cards ADD COLUMN start TEXT');

const listColumns = db.prepare('PRAGMA table_info(lists)').all().map((c) => c.name);
if (!listColumns.includes('deleted_at')) db.exec('ALTER TABLE lists ADD COLUMN deleted_at INTEGER');
if (!listColumns.includes('collapsed')) db.exec('ALTER TABLE lists ADD COLUMN collapsed INTEGER NOT NULL DEFAULT 0');

const boardColumns = db.prepare('PRAGMA table_info(boards)').all().map((c) => c.name);
if (!boardColumns.includes('position')) {
  db.exec('ALTER TABLE boards ADD COLUMN position REAL NOT NULL DEFAULT 0');
  // Existing boards keep their creation order.
  db.exec(
    'UPDATE boards SET position = 1024 * (SELECT COUNT(*) FROM boards b WHERE b.created_at <= boards.created_at)',
  );
}

/** Directory with daily database backups. */
export const backupsDir = join(dir, 'backups');
mkdirSync(backupsDir, { recursive: true });
