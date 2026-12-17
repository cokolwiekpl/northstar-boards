import { useEffect } from 'react';
import { create } from 'zustand';
import { useT } from './i18n.ts';

interface Request {
  title: string;
  /** Additional explanation below the title. */
  detail?: string;
  confirmLabel: string;
  resolve: (ok: boolean) => void;
}

const useConfirm = create<{ request: Request | null }>(() => ({ request: null }));

/** Asks for confirmation in a custom dialog instead of the native `confirm()`. */
export function confirmDialog(options: Omit<Request, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    useConfirm.getState().request?.resolve(false);
    useConfirm.setState({ request: { ...options, resolve } });
  });
}

/** Renders the current question; mounted once, at the app root. */
export function ConfirmHost() {
  const t = useT();
  const request = useConfirm((s) => s.request);

  const answer = (ok: boolean) => {
    request?.resolve(ok);
    useConfirm.setState({ request: null });
  };

  useEffect(() => {
    if (!request) return;
    // Capture phase: Esc closes only this dialog, not the card window underneath.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      answer(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  if (!request) return null;
  return (
    <div className="overlay confirm-overlay" onMouseDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div className="confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{request.title}</h2>
        {request.detail && <p>{request.detail}</p>}
        <footer>
          <button type="button" className="ghost" onClick={() => answer(false)}>
            {t.cancel}
          </button>
          <button type="button" className="primary danger" autoFocus onClick={() => answer(true)}>
            {request.confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
