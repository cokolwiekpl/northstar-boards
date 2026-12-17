import { useEffect, useRef } from 'react';
import { useT } from './i18n.ts';
import { ALL_BOARDS, useBoard } from './store.ts';
import { TopBar, useSettingsMenu } from './TopBar.tsx';
import { isVisible } from './util.ts';
import { dueSignature, Workspace } from './Workspace.tsx';

/**
 * Lists from all boards side by side, grouped by board, with everything a board page offers for
 * lists and cards: dragging (also between boards), the card window and menu, list menus, shortcuts.
 */
export function AllLists() {
  const t = useT();
  const settings = useSettingsMenu();
  const { scope, ready, boards, lists, cards, hideDone, query } = useBoard();
  const search = useRef<HTMLInputElement>(null);
  // Until the effect below runs, the store may still hold the previous board.
  const current = scope === ALL_BOARDS && ready;

  useEffect(() => {
    useBoard.getState().open(ALL_BOARDS);
  }, []);

  useEffect(() => {
    document.title = `${t.allLists} · Northstar Boards`;
    return () => {
      document.title = 'Northstar Boards';
    };
  }, [t]);

  const store = useBoard.getState();
  const doneCount = current
    ? Object.values(cards)
        .flat()
        .filter((c) => c.done).length
    : 0;
  const nothingFound =
    current &&
    query.trim() !== '' &&
    !lists.some((l) => (cards[l.id] ?? []).some((c) => isVisible(c, hideDone, query)));

  return (
    <div className="board">
      <TopBar
        back
        title={<h1>{t.allLists}</h1>}
        current="lists"
        todayWatch={current ? dueSignature(cards) : undefined}
        menu={settings}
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
      </TopBar>

      {current && boards.length === 0 && <p className="hint all-lists-message">{t.noBoardsYet}</p>}
      {nothingFound && <p className="hint all-lists-message">{t.nothingFound}</p>}
      {current && <Workspace search={search} grouped />}
    </div>
  );
}
