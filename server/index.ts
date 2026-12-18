import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, rmSync } from 'node:fs';
import { copyFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { bodyLimit } from 'hono/body-limit';
import { backupsDir, db, filesDir } from './db.ts';

const PASSWORD = process.env.APP_PASSWORD ?? '';
if (PASSWORD.length < 8) {
  console.error('Set the APP_PASSWORD variable (at least 8 characters).');
  process.exit(1);
}

const PORT = Number(process.env.PORT ?? 3000);
const COOKIE = 'ns_session';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const LABELS = ['red', 'amber', 'green', 'blue', 'violet'];
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB ?? 25);
/** How many daily database backups to keep; 0 disables backups. */
const BACKUP_KEEP = Number(process.env.BACKUP_KEEP ?? 7);
/** How long a deleted card can still be restored. */
const UNDO_WINDOW_MS = 60 * 60 * 1000;
// Only these types may be opened in a browser tab; everything else is always downloaded.
const INLINE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain'];

// ---------- login ----------

const sha = (s: string) => createHash('sha256').update(s).digest();
const passwordHash = sha(PASSWORD);

// Changing the password invalidates all existing sessions.
const fingerprint = sha('northstar-fingerprint:' + PASSWORD).toString('hex');
const stored = db.prepare("SELECT value FROM meta WHERE key = 'password'").get() as { value: string } | undefined;
if (stored?.value !== fingerprint) {
  db.exec('DELETE FROM sessions');
  db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('password', ?)").run(fingerprint);
}

// Global limit of failed attempts: protects against password guessing.
const MAX_FAILURES = 20;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
let failures: number[] = [];

function isAuthed(c: Context): boolean {
  const token = getCookie(c, COOKIE);
  if (!token) return false;
  const row = db
    .prepare('SELECT expires_at FROM sessions WHERE token_hash = ?')
    .get(sha(token).toString('hex')) as { expires_at: number } | undefined;
  return !!row && row.expires_at > Date.now();
}

// ---------- validation ----------

const bad = (message: string) => new HTTPException(400, { message });

async function readBody(c: Context): Promise<Record<string, unknown>> {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Invalid data');
  return body as Record<string, unknown>;
}

function id(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(v)) throw bad('Invalid identifier');
  return v;
}

function title(v: unknown): string {
  if (typeof v !== 'string') throw bad('Missing title');
  const t = v.trim();
  if (t.length < 1 || t.length > 200) throw bad('Title must be 1 to 200 characters long');
  return t;
}

function position(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw bad('Invalid position');
  return v;
}

function description(v: unknown): string {
  if (typeof v !== 'string' || v.length > 20000) throw bad('Invalid description');
  return v;
}

function label(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== 'string' || !LABELS.includes(v)) throw bad('Invalid label');
  return v;
}

/** A due date is a plain day in YYYY-MM-DD format, or null. */
function due(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad('Invalid date');
  const d = new Date(v + 'T00:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw bad('Invalid date');
  return v;
}

/** A yes/no value, stored in the database as 1 or 0. */
function flag(v: unknown): number {
  if (typeof v !== 'boolean') throw bad('Invalid status');
  return v ? 1 : 0;
}

/** Runs an UPDATE for the given fields only; returns false when the record does not exist. */
function update(table: string, rowId: string, fields: Record<string, string | number | null>): boolean {
  const keys = Object.keys(fields);
  if (keys.length === 0) throw bad('No changes');
  const sql = `UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`;
  return db.prepare(sql).run(...keys.map((k) => fields[k]), rowId).changes > 0;
}

const notFound = () => new HTTPException(404, { message: 'Not found' });

/** Ids of the attachments of cards belonging to a board, a list or a single card. */
function attachmentIds(scope: 'l.board_id' | 'c.list_id' | 'c.id', scopeId: string): string[] {
  const rows = db
    .prepare(
      `SELECT a.id FROM attachments a
       JOIN cards c ON c.id = a.card_id JOIN lists l ON l.id = c.list_id
       WHERE ${scope} = ?`,
    )
    .all(scopeId) as { id: string }[];
  return rows.map((r) => r.id);
}

// ---------- duplicating ----------

interface CardRow {
  id: string;
  list_id: string;
  title: string;
  description: string;
  label: string | null;
  start: string | null;
  due: string | null;
  done: number;
  position: number;
}

interface ListRow {
  id: string;
  board_id: string;
  title: string;
  position: number;
}

const CARD_COLUMNS = 'id, list_id, title, description, label, start, due, done, position';

const randomId = () => randomBytes(12).toString('base64url');

/**
 * Suffix for the name of a copy, e.g. "copy" or "kopia". The interface sends it in the user's language;
 * without it (e.g. when the API is called from elsewhere) the copy gets the English "copy".
 */
async function copySuffix(c: Context): Promise<string> {
  // The body is optional: a missing or invalid JSON body means the default suffix.
  const body = (await c.req.json().catch(() => null)) as { suffix?: unknown } | null;
  const v = body?.suffix;
  if (v === undefined) return 'copy';
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > 30) throw bad('Invalid copy suffix');
  return v.trim();
}

/** Title of a copy: with the suffix, trimmed to the title length limit. */
const copyTitle = (original: string, suffix: string) =>
  `${original.slice(0, 200 - suffix.length - 3)} (${suffix})`;

/** Position right after an item: halfway to the next one, or one step further when it is the last. */
const between = (position: number, next: number | null) => (next === null ? position + 1024 : (position + next) / 2);

/** Copies a card with its attachments (files on disk too) and returns the id of the copy. */
async function copyCard(card: CardRow, listId: string, position: number, newTitle: string): Promise<string> {
  const newCardId = randomId();
  db.prepare(
    'INSERT INTO cards (id, list_id, title, description, label, start, due, done, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(newCardId, listId, newTitle, card.description, card.label, card.start, card.due, card.done, position);

  const attachments = db
    .prepare('SELECT id, name, mime, size, created_at FROM attachments WHERE card_id = ? ORDER BY created_at')
    .all(card.id) as { id: string; name: string; mime: string; size: number; created_at: number }[];
  for (const a of attachments) {
    const newFileId = randomId();
    try {
      await copyFile(join(filesDir, a.id), join(filesDir, newFileId));
    } catch {
      continue; // source file missing: skip this attachment
    }
    db.prepare('INSERT INTO attachments (id, card_id, name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      newFileId,
      newCardId,
      a.name,
      a.mime,
      a.size,
      a.created_at,
    );
  }
  return newCardId;
}

/** Copies a list with its cards and returns the id of the copy. */
async function copyList(list: ListRow, boardId: string, position: number, newTitle: string): Promise<string> {
  const newListId = randomId();
  db.prepare('INSERT INTO lists (id, board_id, title, position) VALUES (?, ?, ?, ?)').run(
    newListId,
    boardId,
    newTitle,
    position,
  );
  const cards = db
    .prepare(`SELECT ${CARD_COLUMNS} FROM cards WHERE list_id = ? AND deleted_at IS NULL`)
    .all(list.id) as unknown as CardRow[];
  for (const card of cards) await copyCard(card, newListId, card.position, card.title);
  return newListId;
}

/** Removes files from disk; the database rows are deleted by cascade together with the card. */
async function removeFiles(ids: string[]) {
  await Promise.all(ids.map((fileId) => rm(join(filesDir, fileId), { force: true })));
}

// ---------- API ----------

const api = new Hono();

api.get('/session', (c) => c.json({ authenticated: isAuthed(c), maxUploadMb: MAX_UPLOAD_MB }));

api.post('/login', async (c) => {
  const now = Date.now();
  failures = failures.filter((t) => now - t < FAILURE_WINDOW_MS);
  if (failures.length >= MAX_FAILURES) {
    throw new HTTPException(429, { message: 'Too many attempts. Try again in a few minutes.' });
  }
  const body = await readBody(c);
  const given = typeof body.password === 'string' ? body.password : '';
  if (!timingSafeEqual(sha(given), passwordHash)) {
    failures.push(now);
    await new Promise((r) => setTimeout(r, 500));
    throw new HTTPException(401, { message: 'Incorrect password' });
  }
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').run(
    sha(token).toString('hex'),
    now + SESSION_MS,
  );
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    sameSite: 'Strict',
    secure: c.req.header('x-forwarded-proto') === 'https',
    path: '/',
    maxAge: SESSION_MS / 1000,
  });
  return c.json({ ok: true });
});

api.post('/logout', (c) => {
  const token = getCookie(c, COOKIE);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token).toString('hex'));
  deleteCookie(c, COOKIE, { path: '/' });
  return c.json({ ok: true });
});

// Everything below requires login.
api.use('*', async (c, next) => {
  if (!isAuthed(c)) throw new HTTPException(401, { message: 'Login required' });
  await next();
});

/** Ends sessions on all devices, e.g. after losing a phone. */
api.post('/logout-all', (c) => {
  db.exec('DELETE FROM sessions');
  deleteCookie(c, COOKIE, { path: '/' });
  return c.json({ ok: true });
});

api.get('/boards', (c) =>
  c.json(db.prepare('SELECT id, title, position FROM boards ORDER BY position, created_at').all()),
);

/**
 * Incomplete cards from all boards that need attention on the given day: due on it or earlier,
 * or with a date range that has already started (the start is never after the due date).
 */
api.get('/today', (c) => {
  const day = due(c.req.query('date') ?? null);
  if (!day) throw bad('Missing date');
  return c.json(
    db
      .prepare(
        `SELECT c.id, c.title, c.start, c.due, c.label, b.id AS boardId, b.title AS boardTitle, l.title AS listTitle
         FROM cards c JOIN lists l ON l.id = c.list_id JOIN boards b ON b.id = l.board_id
         WHERE c.deleted_at IS NULL AND l.deleted_at IS NULL AND c.done = 0 AND c.due IS NOT NULL
           AND (c.due <= ? OR c.start <= ?)
         ORDER BY c.due, b.position, l.position, c.position`,
      )
      .all(day, day),
  );
});

/** Lists, cards and attachments from all boards, in board order and then list order (the "All lists" view). */
api.get('/lists', (c) => {
  const boards = db.prepare('SELECT id, title FROM boards ORDER BY position, created_at').all();
  const lists = db
    .prepare(
      `SELECT l.id, l.board_id AS boardId, l.title, l.position, l.collapsed
       FROM lists l JOIN boards b ON b.id = l.board_id
       WHERE l.deleted_at IS NULL ORDER BY b.position, b.created_at, l.position`,
    )
    .all()
    .map((list) => ({ ...list, collapsed: !!list.collapsed }));
  const cards = db
    .prepare(
      `SELECT c.id, c.list_id AS listId, c.title, c.description, c.label, c.start, c.due, c.done, c.position
       FROM cards c JOIN lists l ON l.id = c.list_id
       WHERE l.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY c.position`,
    )
    .all()
    .map((card) => ({ ...card, done: !!card.done }));
  const attachments = db
    .prepare(
      `SELECT a.id, a.card_id AS cardId, a.name, a.mime, a.size
       FROM attachments a JOIN cards c ON c.id = a.card_id JOIN lists l ON l.id = c.list_id
       WHERE l.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY a.created_at`,
    )
    .all();
  return c.json({ boards, lists, cards, attachments });
});

api.post('/boards', async (c) => {
  const b = await readBody(c);
  const last = db.prepare('SELECT MAX(position) AS max FROM boards').get() as { max: number | null };
  db.prepare('INSERT INTO boards (id, title, created_at, position) VALUES (?, ?, ?, ?)').run(
    id(b.id),
    title(b.title),
    Date.now(),
    (last.max ?? 0) + 1024,
  );
  return c.json({ ok: true }, 201);
});

api.get('/boards/:id', (c) => {
  const boardId = c.req.param('id');
  const board = db.prepare('SELECT id, title FROM boards WHERE id = ?').get(boardId);
  if (!board) throw notFound();
  const lists = db
    .prepare(
      `SELECT id, board_id AS boardId, title, position, collapsed FROM lists
       WHERE board_id = ? AND deleted_at IS NULL ORDER BY position`,
    )
    .all(boardId)
    .map((list) => ({ ...list, collapsed: !!list.collapsed }));
  const cards = db
    .prepare(
      `SELECT c.id, c.list_id AS listId, c.title, c.description, c.label, c.start, c.due, c.done, c.position
       FROM cards c JOIN lists l ON l.id = c.list_id
       WHERE l.board_id = ? AND l.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY c.position`,
    )
    .all(boardId)
    .map((card) => ({ ...card, done: !!card.done }));
  const attachments = db
    .prepare(
      `SELECT a.id, a.card_id AS cardId, a.name, a.mime, a.size
       FROM attachments a JOIN cards c ON c.id = a.card_id JOIN lists l ON l.id = c.list_id
       WHERE l.board_id = ? AND l.deleted_at IS NULL AND c.deleted_at IS NULL ORDER BY a.created_at`,
    )
    .all(boardId);
  return c.json({ board, lists, cards, attachments });
});

api.patch('/boards/:id', async (c) => {
  const b = await readBody(c);
  const fields: Record<string, string | number | null> = {};
  if ('title' in b) fields.title = title(b.title);
  if ('position' in b) fields.position = position(b.position);
  if (!update('boards', c.req.param('id'), fields)) throw notFound();
  return c.json({ ok: true });
});

api.post('/boards/:id/duplicate', async (c) => {
  const suffix = await copySuffix(c);
  const board = db.prepare('SELECT id, title FROM boards WHERE id = ?').get(c.req.param('id')) as
    | { id: string; title: string }
    | undefined;
  if (!board) throw notFound();
  const last = db.prepare('SELECT MAX(position) AS max FROM boards').get() as { max: number | null };
  const newBoardId = randomId();
  db.prepare('INSERT INTO boards (id, title, created_at, position) VALUES (?, ?, ?, ?)').run(
    newBoardId,
    copyTitle(board.title, suffix),
    Date.now(),
    (last.max ?? 0) + 1024,
  );
  const lists = db
    .prepare('SELECT id, board_id, title, position FROM lists WHERE board_id = ? AND deleted_at IS NULL')
    .all(board.id) as unknown as ListRow[];
  for (const list of lists) await copyList(list, newBoardId, list.position, list.title);
  return c.json({ id: newBoardId }, 201);
});

api.delete('/boards/:id', async (c) => {
  const files = attachmentIds('l.board_id', c.req.param('id'));
  db.prepare('DELETE FROM boards WHERE id = ?').run(c.req.param('id'));
  await removeFiles(files);
  return c.json({ ok: true });
});

api.post('/lists', async (c) => {
  const b = await readBody(c);
  const boardId = id(b.boardId);
  if (!db.prepare('SELECT 1 FROM boards WHERE id = ?').get(boardId)) throw notFound();
  db.prepare('INSERT INTO lists (id, board_id, title, position) VALUES (?, ?, ?, ?)').run(
    id(b.id),
    boardId,
    title(b.title),
    position(b.position),
  );
  return c.json({ ok: true }, 201);
});

api.patch('/lists/:id', async (c) => {
  const b = await readBody(c);
  const fields: Record<string, string | number | null> = {};
  if ('title' in b) fields.title = title(b.title);
  if ('position' in b) fields.position = position(b.position);
  if ('collapsed' in b) fields.collapsed = flag(b.collapsed);
  if (!update('lists', c.req.param('id'), fields)) throw notFound();
  return c.json({ ok: true });
});

// Deleting a list, like deleting a card, can be undone for an hour.
api.delete('/lists/:id', (c) => {
  db.prepare('UPDATE lists SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(Date.now(), c.req.param('id'));
  return c.json({ ok: true });
});

api.post('/lists/:id/restore', (c) => {
  const restored = db.prepare('UPDATE lists SET deleted_at = NULL WHERE id = ?').run(c.req.param('id')).changes > 0;
  if (!restored) throw notFound();
  return c.json({ ok: true });
});

api.post('/lists/:id/duplicate', async (c) => {
  const suffix = await copySuffix(c);
  const list = db
    .prepare('SELECT id, board_id, title, position FROM lists WHERE id = ? AND deleted_at IS NULL')
    .get(c.req.param('id')) as ListRow | undefined;
  if (!list) throw notFound();
  const next = db
    .prepare('SELECT MIN(position) AS p FROM lists WHERE board_id = ? AND deleted_at IS NULL AND position > ?')
    .get(list.board_id, list.position) as { p: number | null };
  const newListId = await copyList(list, list.board_id, between(list.position, next.p), copyTitle(list.title, suffix));
  return c.json({ id: newListId }, 201);
});

api.post('/cards', async (c) => {
  const b = await readBody(c);
  const listId = id(b.listId);
  if (!db.prepare('SELECT 1 FROM lists WHERE id = ?').get(listId)) throw notFound();
  db.prepare('INSERT INTO cards (id, list_id, title, position) VALUES (?, ?, ?, ?)').run(
    id(b.id),
    listId,
    title(b.title),
    position(b.position),
  );
  return c.json({ ok: true }, 201);
});

api.patch('/cards/:id', async (c) => {
  const b = await readBody(c);
  const fields: Record<string, string | number | null> = {};
  if ('title' in b) fields.title = title(b.title);
  if ('description' in b) fields.description = description(b.description);
  if ('label' in b) fields.label = label(b.label);
  if ('start' in b) fields.start = due(b.start);
  if ('due' in b) fields.due = due(b.due);
  if ('done' in b) fields.done = flag(b.done);
  if ('position' in b) fields.position = position(b.position);
  if ('listId' in b) {
    const listId = id(b.listId);
    if (!db.prepare('SELECT 1 FROM lists WHERE id = ?').get(listId)) throw notFound();
    fields.list_id = listId;
  }
  // A date range: the start needs a due date and must not come after it (both may change in one request).
  if ('start' in fields || 'due' in fields) {
    const current = db.prepare('SELECT start, due FROM cards WHERE id = ?').get(c.req.param('id')) as
      | { start: string | null; due: string | null }
      | undefined;
    if (!current) throw notFound();
    const start = 'start' in fields ? fields.start : current.start;
    const end = 'due' in fields ? fields.due : current.due;
    if (start !== null && (end === null || start > end)) {
      throw bad('The start date needs a due date and must not be after it');
    }
  }
  if (!update('cards', c.req.param('id'), fields)) throw notFound();
  return c.json({ ok: true });
});

// Deleting a card can be undone: the card disappears from view, and cleanup removes it after an hour.
api.delete('/cards/:id', (c) => {
  db.prepare('UPDATE cards SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').run(Date.now(), c.req.param('id'));
  return c.json({ ok: true });
});

api.post('/cards/:id/restore', (c) => {
  const restored = db.prepare('UPDATE cards SET deleted_at = NULL WHERE id = ?').run(c.req.param('id')).changes > 0;
  if (!restored) throw notFound();
  return c.json({ ok: true });
});

api.post('/cards/:id/duplicate', async (c) => {
  const suffix = await copySuffix(c);
  const card = db
    .prepare(`SELECT ${CARD_COLUMNS} FROM cards WHERE id = ? AND deleted_at IS NULL`)
    .get(c.req.param('id')) as CardRow | undefined;
  if (!card) throw notFound();
  const next = db
    .prepare('SELECT MIN(position) AS p FROM cards WHERE list_id = ? AND deleted_at IS NULL AND position > ?')
    .get(card.list_id, card.position) as { p: number | null };
  const newCardId = await copyCard(card, card.list_id, between(card.position, next.p), copyTitle(card.title, suffix));
  return c.json({ id: newCardId }, 201);
});

/**
 * Moves a card to the end of a list on another board: the given `listId`, which must belong to that board,
 * or without it the board's first list.
 */
api.post('/cards/:id/move', async (c) => {
  const b = await readBody(c);
  const cardId = c.req.param('id');
  if (!db.prepare('SELECT 1 FROM cards WHERE id = ? AND deleted_at IS NULL').get(cardId)) throw notFound();
  const boardId = id(b.boardId);
  let list: { id: string } | undefined;
  if (b.listId !== undefined) {
    list = db
      .prepare('SELECT id FROM lists WHERE id = ? AND board_id = ? AND deleted_at IS NULL')
      .get(id(b.listId), boardId) as { id: string } | undefined;
    if (!list) throw notFound();
  } else {
    list = db
      .prepare('SELECT id FROM lists WHERE board_id = ? AND deleted_at IS NULL ORDER BY position LIMIT 1')
      .get(boardId) as { id: string } | undefined;
    if (!list) throw bad('The target board has no lists');
  }
  const last = db
    .prepare('SELECT MAX(position) AS max FROM cards WHERE list_id = ? AND deleted_at IS NULL')
    .get(list.id) as { max: number | null };
  db.prepare('UPDATE cards SET list_id = ?, position = ? WHERE id = ?').run(list.id, (last.max ?? 0) + 1024, cardId);
  return c.json({ listId: list.id });
});

// ---------- attachments ----------

api.post(
  '/cards/:id/attachments',
  bodyLimit({
    maxSize: MAX_UPLOAD_MB * 1024 * 1024,
    onError: (c) => {
      // The rest of the file will not be read, so this connection must not be reused.
      c.header('Connection', 'close');
      return c.json({ error: `File is too large (limit ${MAX_UPLOAD_MB} MB)` }, 413);
    },
  }),
  async (c) => {
    const cardId = c.req.param('id');
    if (!db.prepare('SELECT 1 FROM cards WHERE id = ?').get(cardId)) throw notFound();
    const form = await c.req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) throw bad('Missing file');

    const attachment = {
      id: randomBytes(12).toString('base64url'),
      cardId,
      // No slashes or control characters: the name only goes into the database and the download header.
      name: file.name.replace(/[\x00-\x1f\x7f/\\]/g, '_').trim().slice(0, 200) || 'file',
      mime: file.type || 'application/octet-stream',
      size: file.size,
    };
    await writeFile(join(filesDir, attachment.id), Buffer.from(await file.arrayBuffer()));
    db.prepare('INSERT INTO attachments (id, card_id, name, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      attachment.id,
      cardId,
      attachment.name,
      attachment.mime,
      attachment.size,
      Date.now(),
    );
    return c.json(attachment, 201);
  },
);

api.get('/attachments/:id', (c) => {
  const row = db.prepare('SELECT id, name, mime, size FROM attachments WHERE id = ?').get(c.req.param('id')) as
    | { id: string; name: string; mime: string; size: number }
    | undefined;
  const path = row && join(filesDir, row.id);
  if (!row || !path || !existsSync(path)) throw notFound();

  const inline = INLINE_TYPES.includes(row.mime);
  const filename = encodeURIComponent(row.name).replace(
    /['()*]/g,
    (ch) => '%' + ch.charCodeAt(0).toString(16).toUpperCase(),
  );
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
    headers: {
      'Content-Type': !inline
        ? 'application/octet-stream'
        : row.mime === 'text/plain'
          ? 'text/plain; charset=utf-8'
          : row.mime,
      'Content-Length': String(row.size),
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${filename}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
    },
  });
});

api.delete('/attachments/:id', async (c) => {
  const attachmentId = c.req.param('id');
  const removed = db.prepare('DELETE FROM attachments WHERE id = ?').run(attachmentId).changes > 0;
  if (removed) await removeFiles([attachmentId]);
  return c.json({ ok: true });
});

// ---------- cleanup and backups ----------

/** Permanently removes cards deleted more than an hour ago, together with their files. */
async function purgeDeletedCards() {
  const rows = db
    .prepare('SELECT id FROM cards WHERE deleted_at IS NOT NULL AND deleted_at < ?')
    .all(Date.now() - UNDO_WINDOW_MS) as { id: string }[];
  for (const row of rows) {
    const files = attachmentIds('c.id', row.id);
    db.prepare('DELETE FROM cards WHERE id = ?').run(row.id);
    await removeFiles(files);
  }
  const lists = db
    .prepare('SELECT id FROM lists WHERE deleted_at IS NOT NULL AND deleted_at < ?')
    .all(Date.now() - UNDO_WINDOW_MS) as { id: string }[];
  for (const row of lists) {
    const files = attachmentIds('c.list_id', row.id);
    db.prepare('DELETE FROM lists WHERE id = ?').run(row.id);
    await removeFiles(files);
  }
}

/** Once a day saves a consistent copy of the database and removes the oldest ones over the limit. */
function backupDatabase() {
  if (BACKUP_KEEP <= 0) return;
  const target = join(backupsDir, `northstar-${new Date().toISOString().slice(0, 10)}.db`);
  if (existsSync(target)) return;
  db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  const copies = readdirSync(backupsDir)
    .filter((f) => /^northstar-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort();
  for (const old of copies.slice(0, -BACKUP_KEEP)) rmSync(join(backupsDir, old));
}

async function maintenance() {
  try {
    await purgeDeletedCards();
    backupDatabase();
  } catch (err) {
    console.error('Maintenance failed:', err);
  }
}

void maintenance();
setInterval(() => void maintenance(), 60 * 60 * 1000).unref();

// ---------- app ----------

const app = new Hono();

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: 'Server error' }, 500);
});

app.route('/api', api);
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

if (existsSync('./dist')) {
  app.use(
    '*',
    serveStatic({
      root: './dist',
      onFound: (path, c) => {
        // Files in assets/ have a content hash in their name, so the browser may cache them forever.
        // Everything else (especially index.html) must be revalidated every time, otherwise after an update
        // the browser would keep showing the old version of the app.
        c.header('Cache-Control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }),
  );
}

serve({ fetch: app.fetch, port: PORT }, () => {
  console.log(`Northstar Boards is running on port ${PORT}`);
});
