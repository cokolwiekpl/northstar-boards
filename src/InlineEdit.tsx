import { useState } from 'react';
import { useT } from './i18n.ts';

interface Props {
  value: string;
  onSave: (value: string) => void;
  className?: string;
  label: string;
  onEditingChange?: (editing: boolean) => void;
}

/** Text that turns into an input when clicked. Enter saves, Esc cancels. */
export function InlineEdit({ value, onSave, className, label, onEditingChange }: Props) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);

  const start = () => {
    setDraft(value);
    onEditingChange?.(true);
  };
  const finish = (save: boolean) => {
    const trimmed = draft?.trim();
    if (save && trimmed && trimmed !== value) onSave(trimmed);
    setDraft(null);
    onEditingChange?.(false);
  };

  if (draft === null) {
    return (
      <button type="button" className={`inline-edit ${className ?? ''}`} title={t.clickToRename} onClick={start}>
        {value}
      </button>
    );
  }
  return (
    <input
      className={`inline-edit editing ${className ?? ''}`}
      aria-label={label}
      autoFocus
      maxLength={200}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      }}
    />
  );
}
