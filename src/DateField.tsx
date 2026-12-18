import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { tr, useT } from './i18n.ts';
import { addDays, dayString, parseDay, today } from './util.ts';

interface Props {
  /** The field's name, for screen readers. */
  label: string;
  value: string | null;
  /** A picked day, or null after "Clear". */
  onChange: (value: string | null) => void;
  /** Days before `min` and after `max` are greyed out and cannot be picked. */
  min?: string | null;
  max?: string | null;
  /** The card's date range, highlighted in the calendar. */
  rangeStart?: string | null;
  rangeEnd?: string | null;
  disabled?: boolean;
  title?: string;
}

const format = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(tr().locale, options).format(parseDay(day));

/**
 * A date field with its own calendar, instead of the browser's date input: it looks the same in
 * every browser, always has the same width, and greys out the days that cannot be picked.
 */
export function DateField({ label, value, onChange, min = null, max = null, rangeStart = null, rangeEnd = null, disabled, title }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const text = value ? format(value, { day: 'numeric', month: 'short', year: 'numeric' }) : t.pickDate;

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`date-field ${value ? '' : 'empty'}`}
        disabled={disabled}
        title={title}
        aria-label={`${label}: ${text}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="date-field-text">{text}</span>
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <rect x="2" y="3" width="12" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <Calendar
          anchor={button}
          label={label}
          value={value}
          min={min}
          max={max}
          rangeStart={rangeStart}
          rangeEnd={rangeEnd}
          onPick={(day) => {
            setOpen(false);
            button.current?.focus();
            onChange(day);
          }}
          onClose={(refocus) => {
            setOpen(false);
            if (refocus) button.current?.focus();
          }}
        />
      )}
    </>
  );
}

interface CalendarProps {
  anchor: RefObject<HTMLButtonElement | null>;
  label: string;
  value: string | null;
  min: string | null;
  max: string | null;
  rangeStart: string | null;
  rangeEnd: string | null;
  onPick: (day: string | null) => void;
  /** `refocus`: give the focus back to the field (Escape, not a click elsewhere). */
  onClose: (refocus: boolean) => void;
}

/** "YYYY-MM" of the month `n` months after the given one. */
const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  return dayString(new Date(y, m - 1 + n, 1)).slice(0, 7);
};

function Calendar({ anchor, label, value, min, max, rangeStart, rangeEnd, onPick, onClose }: CalendarProps) {
  const t = useT();
  const now = today();
  const allowed = (day: string) => (min === null || day >= min) && (max === null || day <= max);
  // The day with keyboard focus: the chosen one, otherwise today, or the nearest day that can be picked.
  const [focus, setFocus] = useState(() => value ?? (allowed(now) ? now : min !== null && now < min ? min : (max ?? now)));
  const [month, setMonth] = useState(() => focus.slice(0, 7));
  // Off screen until positioned, but still focusable.
  const [pos, setPos] = useState({ left: -9999, top: 0 });
  const popup = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  // Below the field, or above it when there is no room; always inside the window.
  useLayoutEffect(() => {
    const field = anchor.current?.getBoundingClientRect();
    const el = popup.current;
    if (!field || !el) return;
    const margin = 8;
    const { offsetWidth: width, offsetHeight: height } = el;
    const below = field.bottom + 4;
    const top = below + height <= window.innerHeight - margin ? below : field.top - 4 - height;
    setPos({
      left: Math.max(margin, Math.min(field.left, window.innerWidth - width - margin)),
      top: Math.max(margin, Math.min(top, window.innerHeight - height - margin)),
    });
  }, [anchor]);

  // A click elsewhere or Escape closes it. Escape is caught first, so the card window or menu underneath stays open.
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!popup.current?.contains(target) && !anchor.current?.contains(target)) close.current(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current(true);
    };
    const onResize = () => close.current(false);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
    };
  }, [anchor]);

  // The keyboard focus follows the focused day (arrow keys), also on opening.
  useEffect(() => {
    popup.current?.querySelector<HTMLElement>(`[data-day="${focus}"]`)?.focus({ preventScroll: true });
  }, [focus]);

  const moveFocus = (day: string) => {
    setFocus(day);
    setMonth(day.slice(0, 7));
  };

  const onGridKey = (e: KeyboardEvent) => {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in steps) {
      e.preventDefault();
      moveFocus(addDays(focus, steps[e.key]));
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      const [ty, tm] = shiftMonth(focus.slice(0, 7), e.key === 'PageUp' ? -1 : 1).split('-').map(Number);
      // The same day of the month, or the last one when that month is shorter.
      const lastDay = new Date(ty, tm, 0).getDate();
      moveFocus(dayString(new Date(ty, tm - 1, Math.min(Number(focus.slice(8)), lastDay))));
    }
  };

  // Six full weeks, starting on the first day of the week on or before the 1st of the month.
  const [y, m] = month.split('-').map(Number);
  const offset = (new Date(y, m - 1, 1).getDay() - t.weekStart + 7) % 7;
  const firstDay = dayString(new Date(y, m - 1, 1 - offset));
  const days = Array.from({ length: 42 }, (_, i) => addDays(firstDay, i));
  // 7 January 2024 was a Sunday.
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(t.locale, { weekday: 'short' }).format(new Date(2024, 0, 7 + ((t.weekStart + i) % 7))),
  );
  const tabbable = days.includes(focus) ? focus : `${month}-01`;
  const inRange = (day: string) =>
    rangeStart !== null && rangeEnd !== null && day >= rangeStart && day <= rangeEnd;

  return createPortal(
    <div
      ref={popup}
      className="calendar"
      role="dialog"
      aria-label={label}
      style={pos}
      // Inside a card menu or a draggable list: gestures here must not reach them.
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div className="calendar-head">
        <button type="button" className="icon" aria-label={t.prevMonth} onClick={() => setMonth(shiftMonth(month, -1))}>
          ‹
        </button>
        <span className="calendar-title" aria-live="polite">
          {new Intl.DateTimeFormat(t.locale, { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1))}
        </span>
        <button type="button" className="icon" aria-label={t.nextMonth} onClick={() => setMonth(shiftMonth(month, 1))}>
          ›
        </button>
      </div>

      <div className="calendar-grid" onKeyDown={onGridKey}>
        {weekdays.map((name) => (
          <span key={name} className="calendar-weekday" aria-hidden="true">
            {name}
          </span>
        ))}
        {days.map((day) => {
          const ok = allowed(day);
          const classes = [
            'calendar-day',
            day.slice(0, 7) !== month && 'outside',
            inRange(day) && 'in-range',
            (day === rangeStart || day === rangeEnd) && 'range-end',
            day === now && 'today',
            day === value && 'selected',
            !ok && 'disabled',
          ];
          return (
            <button
              key={day}
              type="button"
              data-day={day}
              className={classes.filter(Boolean).join(' ')}
              tabIndex={day === tabbable ? 0 : -1}
              aria-label={format(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              aria-pressed={day === value}
              aria-current={day === now ? 'date' : undefined}
              // Not `disabled`: the arrow keys still have to move through these days.
              aria-disabled={!ok || undefined}
              onClick={() => ok && onPick(day)}
            >
              {Number(day.slice(8))}
            </button>
          );
        })}
      </div>

      <div className="calendar-footer">
        {value ? (
          <button type="button" className="ghost" onClick={() => onPick(null)}>
            {t.clearDate}
          </button>
        ) : (
          <span />
        )}
        {allowed(now) && (
          <button type="button" className="ghost" onClick={() => onPick(now)}>
            {t.todayButton}
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
