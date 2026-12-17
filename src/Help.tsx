import { useEffect, useState } from 'react';
import { useT } from './i18n.ts';

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** A question mark in the corner of the screen and a window with the list of keyboard shortcuts. */
export function Help() {
  const t = useT();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (open && e.key === 'Escape') {
        // Capture phase: Esc closes only this window.
        e.stopPropagation();
        setOpen(false);
      } else if (
        // On some keyboard layouts Shift+/ is reported as "/" with Shift held.
        (e.key === '?' || (e.key === '/' && e.shiftKey)) &&
        !isTyping(e.target) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  const rows = (items: { keys: string[]; action: string }[]) =>
    items.map((s) => (
      <tr key={s.action}>
        <th scope="row">
          {s.keys.map((k, i) => (
            <span key={k}>
              {i > 0 && ' + '}
              <kbd>{k}</kbd>
            </span>
          ))}
        </th>
        <td>{s.action}</td>
      </tr>
    ));

  return (
    <>
      <button
        type="button"
        className="help-button"
        aria-label={t.shortcuts}
        title={t.shortcutsHint}
        onClick={() => setOpen(true)}
      >
        ?
      </button>
      {open && (
        <div className="overlay help-overlay" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="modal help" role="dialog" aria-modal="true" aria-labelledby="help-title">
            <h2 id="help-title">{t.shortcuts}</h2>
            <table>
              <tbody>{rows(t.shortcutList)}</tbody>
            </table>
            <h3>{t.mouse}</h3>
            <table>
              <tbody>{rows(t.mouseList)}</tbody>
            </table>
            <footer>
              <span className="hint">{t.touchHint}</span>
              <button type="button" className="primary" autoFocus onClick={() => setOpen(false)}>
                {t.close}
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}
