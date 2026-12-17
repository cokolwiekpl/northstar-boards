import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  /** A checked option (e.g. the current theme). */
  checked?: boolean;
  /** A separator line above this item. */
  separated?: boolean;
}

interface Props {
  /** Button label for screen readers, also used as the tooltip. */
  label: string;
  items: MenuItem[];
  /** Button content; three dots by default. */
  children?: ReactNode;
  className?: string;
}

/** A button that opens a small actions menu (list, board, settings). */
export function Menu({ label, items, children, className }: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);

  // The menu opens below the button, aligned to its right edge and always within the window.
  useLayoutEffect(() => {
    if (!open || !button.current || !popup.current) return;
    const anchor = button.current.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = popup.current;
    const margin = 8;
    setPos({
      left: Math.max(margin, Math.min(anchor.right - width, window.innerWidth - width - margin)),
      top: Math.max(margin, Math.min(anchor.bottom + 4, window.innerHeight - height - margin)),
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!popup.current?.contains(target) && !button.current?.contains(target)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
      button.current?.focus();
    };
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={className ?? 'icon'}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {children ?? '⋯'}
      </button>
      {open &&
        createPortal(
          <div
            ref={popup}
            className="menu"
            role="menu"
            aria-label={label}
            style={pos}
            // The menu may sit in a draggable list header: gestures inside the menu must not start a drag.
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
          >
            {items.map((item) => (
              <div key={item.label} className="menu-item">
                {item.separated && <hr />}
                <button
                  type="button"
                  role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
                  aria-checked={item.checked}
                  className={item.danger ? 'danger' : undefined}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                >
                  {item.label}
                  {item.checked && <span aria-hidden="true">✓</span>}
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
