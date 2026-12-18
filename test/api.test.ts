// API tests: they start a real server on a temporary data directory.
// Run with: npm test
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const PASSWORD = 'password-for-tests-only';
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}/api`;
const dataDir = mkdtempSync(join(tmpdir(), 'northstar-test-'));

let server: ChildProcess;
let cookie = '';

async function call(method: string, path: string, body?: unknown, auth = true) {
  const form = body instanceof FormData;
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(auth && cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined && !form ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    // the response is not JSON (e.g. file contents)
  }
  return { status: res.status, json, text, headers: res.headers };
}

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

before(async () => {
  server = spawn(process.execPath, ['server/index.ts'], {
    env: { ...process.env, APP_PASSWORD: PASSWORD, PORT: String(PORT), DATA_DIR: dataDir, MAX_UPLOAD_MB: '1' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((resolve, reject) => {
    server.stdout!.on('data', (chunk: Buffer) => chunk.toString().includes('is running') && resolve());
    server.on('exit', (code) => reject(new Error(`server exited with code ${code}`)));
    setTimeout(() => reject(new Error('server did not start')), 10_000);
  });
});

after(async () => {
  // The data directory can only be removed once the server has closed the database file.
  await new Promise((resolve) => {
    server.once('exit', resolve);
    server.kill();
  });
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('API refuses requests without login', async () => {
  assert.equal((await call('GET', '/session', undefined, false)).json.authenticated, false);
  assert.equal((await call('GET', '/boards', undefined, false)).status, 401);
  assert.equal((await call('GET', '/attachments/anything', undefined, false)).status, 401);
});

test('login: wrong password rejected, correct one creates a session', async () => {
  assert.equal((await call('POST', '/login', { password: 'wrong-password' }, false)).status, 401);
  const ok = await call('POST', '/login', { password: PASSWORD }, false);
  assert.equal(ok.status, 200);
  const setCookie = ok.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /HttpOnly/i);
  cookie = setCookie.split(';')[0];
  assert.equal((await call('GET', '/session')).json.authenticated, true);
});

test('boards, lists and cards: create and read', async () => {
  assert.equal((await call('POST', '/boards', { id: 'board-aaaa', title: 'First' })).status, 201);
  assert.equal((await call('POST', '/boards', { id: 'board-bbbb', title: 'Second' })).status, 201);
  assert.equal(
    (await call('POST', '/lists', { id: 'list-aaaa1', boardId: 'board-aaaa', title: 'To do', position: 1024 }))
      .status,
    201,
  );
  assert.equal(
    (await call('POST', '/lists', { id: 'list-bbbb1', boardId: 'board-bbbb', title: 'Other', position: 1024 })).status,
    201,
  );
  for (const [cardId, position] of [
    ['card-aaaa1', 1024],
    ['card-aaaa2', 2048],
  ] as const) {
    const res = await call('POST', '/cards', { id: cardId, listId: 'list-aaaa1', title: `Card ${cardId}`, position });
    assert.equal(res.status, 201);
  }
  const board = (await call('GET', '/boards/board-aaaa')).json;
  assert.equal(board.board.title, 'First');
  assert.deepEqual(
    board.cards.map((c: any) => c.id),
    ['card-aaaa1', 'card-aaaa2'],
  );
  assert.equal(board.cards[0].done, false);
  assert.equal(board.cards[0].due, null);
});

test('validation rejects invalid data', async () => {
  assert.equal((await call('POST', '/boards', { id: 'x', title: 'id too short' })).status, 400);
  assert.equal((await call('POST', '/boards', { id: 'board-cccc', title: '   ' })).status, 400);
  assert.equal((await call('PATCH', '/cards/card-aaaa1', { label: 'pink' })).status, 400);
  assert.equal((await call('PATCH', '/cards/card-aaaa1', { due: '2026-02-31' })).status, 400);
  assert.equal((await call('PATCH', '/cards/card-aaaa1', { done: 'yes' })).status, 400);
  assert.equal((await call('PATCH', '/cards/card-aaaa1', { position: 'first' })).status, 400);
  assert.equal((await call('PATCH', '/cards/no-such-card', { title: 'x' })).status, 404);
  assert.equal(
    (await call('POST', '/cards', { id: 'card-zzzz1', listId: 'no-such-list', title: 'x', position: 1 })).status,
    404,
  );
});

test('editing a card: due date, completion, label, moving between lists', async () => {
  await call('POST', '/lists', { id: 'list-aaaa2', boardId: 'board-aaaa', title: 'Done', position: 2048 });
  const patch = { due: day(-1), done: true, label: 'blue', description: '- [ ] a', listId: 'list-aaaa2', position: 5 };
  assert.equal((await call('PATCH', '/cards/card-aaaa2', patch)).status, 200);
  const card = (await call('GET', '/boards/board-aaaa')).json.cards.find((c: any) => c.id === 'card-aaaa2');
  assert.deepEqual(
    { due: card.due, done: card.done, label: card.label, listId: card.listId, position: card.position },
    { due: day(-1), done: true, label: 'blue', listId: 'list-aaaa2', position: 5 },
  );
});

test('collapsing a list is saved on the server', async () => {
  const collapsed = async () =>
    (await call('GET', '/boards/board-aaaa')).json.lists.find((l: any) => l.id === 'list-aaaa2').collapsed;
  assert.equal(await collapsed(), false);
  assert.equal((await call('PATCH', '/lists/list-aaaa2', { collapsed: true })).status, 200);
  assert.equal(await collapsed(), true);
  assert.equal((await call('PATCH', '/lists/list-aaaa2', { collapsed: 'yes' })).status, 400);
  assert.equal((await call('PATCH', '/lists/list-aaaa2', { collapsed: false })).status, 200);
  assert.equal(await collapsed(), false);
});

test('"Today" view: only incomplete cards due today or earlier', async () => {
  await call('PATCH', '/cards/card-aaaa1', { due: day(0) });
  await call('POST', '/cards', { id: 'card-aaaa3', listId: 'list-aaaa1', title: 'Tomorrow', position: 4096 });
  await call('PATCH', '/cards/card-aaaa3', { due: day(1) });
  const today = (await call('GET', `/today?date=${day(0)}`)).json;
  // card-aaaa2 is overdue but complete; card-aaaa3 is due tomorrow.
  assert.deepEqual(
    today.map((c: any) => c.id),
    ['card-aaaa1'],
  );
  assert.equal(today[0].boardTitle, 'First');
  assert.equal(today[0].listTitle, 'To do');
  assert.equal((await call('GET', '/today?date=yesterday')).status, 400);
});

test('date range: the start needs a due date, and an ongoing range is in "Today"', async () => {
  const set = (patch: object) => call('PATCH', '/cards/card-range1', patch);
  const inToday = async () =>
    (await call('GET', `/today?date=${day(0)}`)).json.find((c: any) => c.id === 'card-range1');
  await call('POST', '/cards', { id: 'card-range1', listId: 'list-aaaa1', title: 'Range', position: 9000 });

  // Without a due date there is no start, and the start must not come after the due date.
  assert.equal((await set({ start: day(-1) })).status, 400);
  assert.equal((await set({ start: day(2), due: day(1) })).status, 400);

  assert.equal((await set({ start: day(-1), due: day(3) })).status, 200);
  const card = (await call('GET', '/boards/board-aaaa')).json.cards.find((c: any) => c.id === 'card-range1');
  assert.deepEqual({ start: card.start, due: card.due }, { start: day(-1), due: day(3) });
  // Today is within the range, so the card is in "Today" although it is not due yet.
  assert.equal((await inToday())?.start, day(-1));

  // Removing only the due date would leave the start on its own.
  assert.equal((await set({ due: null })).status, 400);
  // A range that has not started yet is not in "Today".
  assert.equal((await set({ start: day(1) })).status, 200);
  assert.equal(await inToday(), undefined);

  assert.equal((await set({ due: null, start: null })).status, 200);
  await call('DELETE', '/cards/card-range1');
});

test('deleting a card can be undone', async () => {
  assert.equal((await call('DELETE', '/cards/card-aaaa3')).status, 200);
  let ids = (await call('GET', '/boards/board-aaaa')).json.cards.map((c: any) => c.id);
  assert.ok(!ids.includes('card-aaaa3'));
  assert.equal((await call('POST', '/cards/card-aaaa3/restore')).status, 200);
  ids = (await call('GET', '/boards/board-aaaa')).json.cards.map((c: any) => c.id);
  assert.ok(ids.includes('card-aaaa3'));
  assert.equal((await call('POST', '/cards/no-such-card/restore')).status, 404);
});

test('moving a card to another board', async () => {
  const moved = await call('POST', '/cards/card-aaaa3/move', { boardId: 'board-bbbb' });
  assert.equal(moved.status, 200);
  assert.equal(moved.json.listId, 'list-bbbb1');
  assert.deepEqual(
    (await call('GET', '/boards/board-bbbb')).json.cards.map((c: any) => c.id),
    ['card-aaaa3'],
  );
  // A board without lists cannot take a card.
  await call('POST', '/boards', { id: 'board-empty', title: 'Empty' });
  assert.equal((await call('POST', '/cards/card-aaaa3/move', { boardId: 'board-empty' })).status, 400);
});

test('moving a card to a chosen list on another board', async () => {
  await call('POST', '/lists', { id: 'list-bbbb2', boardId: 'board-bbbb', title: 'Later', position: 2048 });
  await call('POST', '/cards', { id: 'card-bbbb2', listId: 'list-bbbb2', title: 'Already there', position: 1024 });
  await call('POST', '/cards', { id: 'card-aaaa4', listId: 'list-aaaa1', title: 'To move', position: 8192 });

  const moved = await call('POST', '/cards/card-aaaa4/move', { boardId: 'board-bbbb', listId: 'list-bbbb2' });
  assert.equal(moved.status, 200);
  assert.equal(moved.json.listId, 'list-bbbb2');
  const cards = (await call('GET', '/boards/board-bbbb')).json.cards.filter((c: any) => c.listId === 'list-bbbb2');
  // The card goes to the end of the chosen list.
  assert.deepEqual(
    cards.map((c: any) => c.id),
    ['card-bbbb2', 'card-aaaa4'],
  );

  // The list must belong to the given board.
  assert.equal(
    (await call('POST', '/cards/card-aaaa4/move', { boardId: 'board-aaaa', listId: 'list-bbbb1' })).status,
    404,
  );
  assert.equal((await call('POST', '/cards/card-aaaa4/move', { boardId: 'board-aaaa', listId: 'x' })).status, 400);
  await call('DELETE', '/cards/card-aaaa4');
});

test('board order', async () => {
  const titles = async () => (await call('GET', '/boards')).json.map((b: any) => b.title);
  assert.deepEqual(await titles(), ['First', 'Second', 'Empty']);
  assert.equal((await call('PATCH', '/boards/board-empty', { position: 1 })).status, 200);
  assert.deepEqual(await titles(), ['Empty', 'First', 'Second']);
});

test('"All lists" view: lists from all boards in board order', async () => {
  const all = (await call('GET', '/lists')).json;
  assert.deepEqual(
    all.boards.map((b: any) => b.title),
    ['Empty', 'First', 'Second'],
  );
  assert.deepEqual(
    all.lists.map((l: any) => l.id),
    ['list-aaaa1', 'list-aaaa2', 'list-bbbb1', 'list-bbbb2'],
  );
  assert.equal(all.lists[0].boardId, 'board-aaaa');
  assert.equal(all.lists[0].collapsed, false);
  const card = all.cards.find((c: any) => c.id === 'card-aaaa3');
  assert.deepEqual({ listId: card.listId, done: card.done }, { listId: 'list-bbbb1', done: false });
  assert.deepEqual(all.attachments, []);
  assert.equal((await call('GET', '/lists', undefined, false)).status, 401);
});

test('attachments: upload, download, limit, delete', async () => {
  const upload = (name: string, content: BlobPart, type: string) => {
    const form = new FormData();
    form.append('file', new File([content], name, { type }));
    return call('POST', '/cards/card-aaaa1/attachments', form);
  };

  // Polish characters on purpose: checks non-ASCII file names and contents.
  const text = await upload('notatka żółta.txt', 'zażółć gęślą jaźń', 'text/plain');
  assert.equal(text.status, 201);
  assert.equal(text.json.name, 'notatka żółta.txt');

  const fetched = await call('GET', `/attachments/${text.json.id}`);
  assert.equal(fetched.text, 'zażółć gęślą jaźń');
  assert.match(fetched.headers.get('content-disposition') ?? '', /^inline/);
  assert.equal(fetched.headers.get('x-content-type-options'), 'nosniff');

  // HTML is never displayed in the browser, only downloaded.
  const html = await upload('page.html', '<script>alert(1)</script>', 'text/html');
  const htmlFetched = await call('GET', `/attachments/${html.json.id}`);
  assert.equal(htmlFetched.headers.get('content-type'), 'application/octet-stream');
  assert.match(htmlFetched.headers.get('content-disposition') ?? '', /^attachment/);

  // The limit in tests is 1 MB. The server responds with 413 or drops the connection before the client finishes sending.
  const tooBig = await upload('large.bin', new Uint8Array(1_500_000), 'application/octet-stream').catch(() => null);
  assert.ok(tooBig === null || tooBig.status === 413);
  assert.equal((await call('GET', '/session')).json.maxUploadMb, 1);

  assert.equal((await call('GET', '/boards/board-aaaa')).json.attachments.length, 2);
  assert.equal((await call('GET', '/lists')).json.attachments.length, 2);
  assert.equal(readdirSync(join(dataDir, 'files')).length, 2);

  assert.equal((await call('DELETE', `/attachments/${html.json.id}`)).status, 200);
  assert.equal(readdirSync(join(dataDir, 'files')).length, 1);
});

test('duplicating a card, a list and a board with attachments', async () => {
  // card-aaaa1 has one attachment (the text file from the previous test).
  const filesBefore = readdirSync(join(dataDir, 'files')).length;
  // Without a suffix in the request the copy gets the English "copy".
  const cardCopy = await call('POST', '/cards/card-aaaa1/duplicate');
  assert.equal(cardCopy.status, 201);

  let board = (await call('GET', '/boards/board-aaaa')).json;
  const original = board.cards.find((c: any) => c.id === 'card-aaaa1');
  const copy = board.cards.find((c: any) => c.id === cardCopy.json.id);
  assert.equal(copy.title, `${original.title} (copy)`);
  assert.equal(copy.due, original.due);
  assert.equal(copy.listId, original.listId);
  assert.ok(copy.position > original.position);
  assert.equal(board.attachments.filter((a: any) => a.cardId === copy.id).length, 1);
  assert.equal(readdirSync(join(dataDir, 'files')).length, filesBefore + 1);

  // A copied attachment is a separate file: deleting the copy does not affect the original.
  const copiedFile = board.attachments.find((a: any) => a.cardId === copy.id);
  assert.equal((await call('GET', `/attachments/${copiedFile.id}`)).text, 'zażółć gęślą jaźń');

  // The interface sends the suffix in the user's language.
  assert.equal((await call('POST', '/lists/list-aaaa1/duplicate', { suffix: '' })).status, 400);
  assert.equal((await call('POST', '/lists/list-aaaa1/duplicate', { suffix: 42 })).status, 400);
  const listCopy = await call('POST', '/lists/list-aaaa1/duplicate', { suffix: 'kopia' });
  assert.equal(listCopy.status, 201);
  board = (await call('GET', '/boards/board-aaaa')).json;
  const sourceCards = board.cards.filter((c: any) => c.listId === 'list-aaaa1');
  const copiedCards = board.cards.filter((c: any) => c.listId === listCopy.json.id);
  assert.equal(copiedCards.length, sourceCards.length);
  assert.equal(board.lists.find((l: any) => l.id === listCopy.json.id).title, 'To do (kopia)');

  const boardCopy = await call('POST', '/boards/board-aaaa/duplicate', { suffix: 'kopia' });
  assert.equal(boardCopy.status, 201);
  const copied = (await call('GET', `/boards/${boardCopy.json.id}`)).json;
  assert.equal(copied.board.title, 'First (kopia)');
  assert.equal(copied.lists.length, board.lists.length);
  assert.equal(copied.cards.length, board.cards.length);
  assert.equal(copied.attachments.length, board.attachments.length);

  assert.equal((await call('POST', '/cards/no-such-card/duplicate')).status, 404);
  assert.equal((await call('DELETE', `/boards/${boardCopy.json.id}`)).status, 200);
});

test('deleting a list can be undone', async () => {
  assert.equal((await call('DELETE', '/lists/list-aaaa1')).status, 200);
  let board = (await call('GET', '/boards/board-aaaa')).json;
  assert.ok(!board.lists.some((l: any) => l.id === 'list-aaaa1'));
  assert.ok(!board.cards.some((c: any) => c.listId === 'list-aaaa1'));
  // Cards from a deleted list do not appear in "Today" or in "All lists".
  assert.ok(!(await call('GET', `/today?date=${day(0)}`)).json.some((c: any) => c.id === 'card-aaaa1'));
  const all = (await call('GET', '/lists')).json;
  assert.ok(!all.lists.some((l: any) => l.id === 'list-aaaa1'));
  assert.ok(!all.cards.some((c: any) => c.id === 'card-aaaa1'));

  assert.equal((await call('POST', '/lists/list-aaaa1/restore')).status, 200);
  board = (await call('GET', '/boards/board-aaaa')).json;
  assert.ok(board.lists.some((l: any) => l.id === 'list-aaaa1'));
  assert.ok(board.cards.some((c: any) => c.id === 'card-aaaa1'));
});

test('deleting a board removes its files from disk', async () => {
  assert.equal((await call('DELETE', '/boards/board-aaaa')).status, 200);
  assert.equal((await call('GET', '/boards/board-aaaa')).status, 404);
  assert.equal(readdirSync(join(dataDir, 'files')).length, 0);
});

test('a database backup is created on startup', () => {
  const copies = readdirSync(join(dataDir, 'backups'));
  assert.equal(copies.length, 1);
  assert.match(copies[0], /^northstar-\d{4}-\d{2}-\d{2}\.db$/);
  assert.ok(existsSync(join(dataDir, 'backups', copies[0])));
});

test('logging out ends the session', async () => {
  assert.equal((await call('POST', '/logout')).status, 200);
  assert.equal((await call('GET', '/boards')).status, 401);
});

test('logging out everywhere also ends sessions on other devices', async () => {
  const login = async () => {
    const res = await call('POST', '/login', { password: PASSWORD }, false);
    return (res.headers.get('set-cookie') ?? '').split(';')[0];
  };
  const phone = await login();
  const laptop = await login();

  cookie = laptop;
  assert.equal((await call('GET', '/boards')).status, 200);
  assert.equal((await call('POST', '/logout-all')).status, 200);
  assert.equal((await call('GET', '/boards')).status, 401);
  cookie = phone;
  assert.equal((await call('GET', '/boards')).status, 401);
});
