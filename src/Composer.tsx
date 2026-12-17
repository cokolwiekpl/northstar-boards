import { useRef, useState } from 'react';

interface Props {
  prompt: string;
  placeholder: string;
  onAdd: (title: string) => void;
}

/** A "+ Add…" button that expands into a field. It stays open after adding, so you can type the next one. */
export function Composer({ prompt, placeholder, onAdd }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const cancelled = useRef(false);

  const add = () => {
    const t = text.trim();
    if (t) onAdd(t);
    setText('');
  };

  if (!open) {
    return (
      <button
        type="button"
        className="composer-toggle"
        onClick={() => {
          cancelled.current = false;
          setOpen(true);
        }}
      >
        + {prompt}
      </button>
    );
  }
  return (
    <textarea
      className="composer"
      autoFocus
      rows={2}
      maxLength={200}
      placeholder={placeholder}
      aria-label={prompt}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (!cancelled.current) add();
        setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          add();
        }
        if (e.key === 'Escape') {
          cancelled.current = true;
          setText('');
          setOpen(false);
        }
      }}
    />
  );
}
