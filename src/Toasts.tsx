import { useEffect } from 'react';
import { useT } from './i18n.ts';
import { useBoard } from './store.ts';

const NOTICE_MS = 7000;

/** Messages at the bottom of the screen: save errors and short confirmations with an "Undo" option. */
export function Toasts() {
  const t = useT();
  const error = useBoard((s) => s.error);
  const notice = useBoard((s) => s.notice);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => useBoard.getState().clearNotice(), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  if (!error && !notice) return null;
  const { clearError, runNoticeAction } = useBoard.getState();
  return (
    <div className="toasts">
      {notice && (
        <p className="toast" role="status">
          {notice.text}
          {notice.action && (
            <button className="toast-action" onClick={runNoticeAction}>
              {notice.actionLabel}
            </button>
          )}
        </p>
      )}
      {error && (
        <p className="toast error" role="alert">
          {error}
          <button className="ghost" onClick={clearError}>
            {t.close}
          </button>
        </p>
      )}
    </div>
  );
}
