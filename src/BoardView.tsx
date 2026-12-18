import { useEffect, useRef } from 'react';
import { api } from './api.ts';
import { confirmDialog } from './confirm.tsx';
import { tr, useT } from './i18n.ts';
import { InlineEdit } from './InlineEdit.tsx';
import { useBoard } from './store.ts';
import { TopBar, useSettingsMenu } from './TopBar.tsx';
import { dueSignature, Workspace } from './Workspace.tsx';

interface Props {
  boardId: string;
  /** Card to open right after loading (coming from the "Today" view). */
  initialCardId?: string;
}

/** A board page: the top bar with the board's actions and filters, and its lists. */
export function BoardView({ boardId, initialCardId }: Props) {
  const t = useT();
  const settings = useSettingsMenu();
  const { scope, board, cards, missing, hideDone, query } = useBoard();
  const search = useRef<HTMLInputElement>(null);
  const shortenUrl = useRef(Boolean(initialCardId));
  // Until the effect below runs, the store may still hold the previous board or view.
  const current = scope === boardId;

  useEffect(() => {
    useBoard.getState().open(boardId);
  }, [boardId]);

  useEffect(() => {
    document.title = board ? `${board.title} · Northstar Boards` : 'Northstar Boards';
    return () => {
      document.title = 'Northstar Boards';
    };
  }, [board]);

  // The card given in the URL opens in the workspace; the URL is then shortened to just the board.
  useEffect(() => {
    if (!current || !board || !shortenUrl.current) return;
    shortenUrl.current = false;
    history.replaceState(null, '', `#/b/${board.id}`);
  }, [current, board]);

  if (current && missing) {
    return (
      <main className="boards">
        <p className="hint">{t.boardMissing}</p>
        <a href="#/">← {t.allBoards}</a>
      </main>
    );
  }
  if (!current || !board) return null;

  const store = useBoard.getState();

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

  const doneCount = Object.values(cards)
    .flat()
    .filter((c) => c.done).length;

  return (
    <div className="board">
      <TopBar
        back
        title={<InlineEdit className="board-title" label={t.boardName} value={board.title} onSave={store.renameBoard} />}
        todayWatch={dueSignature(cards)}
        menu={{
          label: t.boardActions,
          items: [
            { label: t.duplicateBoard, onSelect: duplicateBoard },
            { label: t.deleteBoard, onSelect: deleteBoard, danger: true, separated: true },
            // Below the board's own actions, the same settings as on the other pages.
            ...settings.items.map((item, i) => (i === 0 ? { ...item, separated: true } : item)),
          ],
        }}
      >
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
      </TopBar>

      <Workspace search={search} initialCardId={initialCardId} />
    </div>
  );
}
