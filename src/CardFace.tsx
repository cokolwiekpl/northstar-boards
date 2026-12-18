import { useT } from './i18n.ts';
import { taskProgress } from './markdown.ts';
import type { Card, List } from './types.ts';
import { dueStatus, formatDue } from './util.ts';

interface CardFaceProps {
  card: Card;
  /** Number of attachments. */
  files: number;
  onToggleDone: () => void;
  className?: string;
}

/** What a card looks like in a list: on a board and in the "All lists" view. */
export function CardFace({ card, files, onToggleDone, className }: CardFaceProps) {
  const t = useT();
  const tasks = taskProgress(card.description);
  return (
    <article className={`card ${card.done ? 'done' : ''} ${className ?? ''}`}>
      {card.label && <span className={`card-label label-${card.label}`} />}
      <div className="card-body">
        <span className="card-title">{card.title}</span>
        {(card.due || files > 0 || tasks.total > 0) && (
          <div className="card-meta">
            {card.due && (
              <span className={`due due-${dueStatus(card.due, card.done, card.start)}`}>
                {formatDue(card.due, card.start)}
              </span>
            )}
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
          onToggleDone();
        }}
      >
        {card.done && '✓'}
      </button>
    </article>
  );
}

/** A collapsed list: the card count and the name written vertically. */
export function CollapsedFace({ list, count }: { list: List; count: number }) {
  return (
    <>
      <span className="collapsed-count">{count}</span>
      <span className="collapsed-title">{list.title}</span>
    </>
  );
}
