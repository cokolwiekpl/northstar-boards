import { useMemo, useRef, useState } from 'react';
import { useT } from './i18n.ts';
import type { Messages } from './locales/en.ts';
import { renderMarkdown } from './markdown.ts';

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Called when editing ends: that is when the description is saved. */
  onCommit: () => void;
  /** A task checkbox clicked in the preview: the checkbox number and the total number of checkboxes. */
  onToggleTask: (index: number, total: number) => void;
}

type Tool =
  | { label: string; title: string; kind: 'wrap'; before: string; after: string; sample: string }
  | { label: string; title: string; kind: 'line'; prefix: string };

const tools = (t: Messages): Tool[] => [
  { label: 'B', title: t.bold, kind: 'wrap', before: '**', after: '**', sample: t.sampleText },
  { label: 'I', title: t.italic, kind: 'wrap', before: '*', after: '*', sample: t.sampleText },
  { label: 'H', title: t.heading, kind: 'line', prefix: '## ' },
  { label: t.bulletListButton, title: t.bulletList, kind: 'line', prefix: '- ' },
  { label: t.taskListButton, title: t.taskList, kind: 'line', prefix: '- [ ] ' },
  { label: 'Link', title: t.link, kind: 'wrap', before: '[', after: '](https://)', sample: t.sampleLinkText },
  { label: '</>', title: t.code, kind: 'wrap', before: '`', after: '`', sample: t.sampleCode },
];

/** Card description: a formatted preview, and after a click a Markdown editor with a toolbar. */
export function Description({ value, onChange, onCommit, onToggleTask }: Props) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const html = useMemo(() => (editing ? '' : renderMarkdown(value)), [editing, value]);

  const apply = (tool: Tool) => {
    const el = area.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end } = el;
    let next: string;
    let selectFrom: number;
    let selectTo: number;

    if (tool.kind === 'wrap') {
      const inner = value.slice(start, end) || tool.sample;
      next = value.slice(0, start) + tool.before + inner + tool.after + value.slice(end);
      selectFrom = start + tool.before.length;
      selectTo = selectFrom + inner.length;
    } else {
      // Adds the prefix to every line covered by the selection.
      const lineStart = value.lastIndexOf('\n', start - 1) + 1;
      const block = value.slice(lineStart, end);
      const prefixed = block
        .split('\n')
        .map((line) => tool.prefix + line)
        .join('\n');
      next = value.slice(0, lineStart) + prefixed + value.slice(end);
      selectFrom = selectTo = lineStart + prefixed.length;
    }

    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(selectFrom, selectTo);
    });
  };

  if (!editing) {
    const open = () => setEditing(true);
    if (!value.trim()) {
      return (
        <button type="button" className="description-view empty" onClick={open}>
          {t.addDescription}
        </button>
      );
    }
    return (
      <div
        className="description-view markdown"
        role="button"
        tabIndex={0}
        title={t.clickToEdit}
        aria-label={t.descriptionEditAria}
        onClick={(e) => {
          const target = e.target as HTMLElement;
          // A task checkbox ticks the task without entering the editor.
          if (target instanceof HTMLInputElement && target.type === 'checkbox') {
            const boxes = Array.from(e.currentTarget.querySelectorAll('input[type="checkbox"]'));
            onToggleTask(boxes.indexOf(target), boxes.length);
            return;
          }
          // Clicking a link opens the link, not the editor.
          if (!target.closest('a')) open();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === e.currentTarget) open();
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <div className="description-edit">
      <div className="toolbar" role="toolbar" aria-label={t.formatting}>
        {tools(t).map((tool) => (
          <button
            key={tool.title}
            type="button"
            className="ghost"
            title={tool.title}
            aria-label={tool.title}
            // mousedown without losing focus, so the editor does not close
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply(tool)}
          >
            {tool.label}
          </button>
        ))}
      </div>
      <textarea
        ref={area}
        className="modal-description"
        aria-label={t.description}
        placeholder={t.descriptionPlaceholder}
        rows={10}
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          setEditing(false);
          onCommit();
        }}
      />
    </div>
  );
}
