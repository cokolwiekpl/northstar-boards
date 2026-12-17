import DOMPurify from 'dompurify';
import { marked } from 'marked';

// A single Enter breaks the line, as in a plain text field.
marked.use({ gfm: true, breaks: true });

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  // Links in a description open in a new tab.
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
  // Task list checkboxes can be ticked in the preview; no other form fields are allowed through.
  if (node.tagName === 'INPUT') {
    if (node.getAttribute('type') === 'checkbox') node.removeAttribute('disabled');
    else node.remove();
  }
});

/** Converts Markdown to safe HTML. */
export function renderMarkdown(source: string): string {
  return DOMPurify.sanitize(marked.parse(source, { async: false }));
}

// A task list item: "- [ ] text", also numbered and inside a quote.
const TASK = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)\[([ xX])\](?=\s)/;

/** Positions of the "[ ]"/"[x]" markers in the text, in the order of the checkboxes in the preview. */
function taskMarkers(source: string): { offset: number; done: boolean }[] {
  const markers: { offset: number; done: boolean }[] = [];
  let offset = 0;
  let inCode = false;
  for (const line of source.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    const match = inCode ? null : TASK.exec(line);
    if (match) markers.push({ offset: offset + match[1].length, done: match[2] !== ' ' });
    offset += line.length + 1;
  }
  return markers;
}

/** How many tasks in a description are ticked. */
export function taskProgress(source: string): { done: number; total: number } {
  const markers = taskMarkers(source);
  return { done: markers.filter((m) => m.done).length, total: markers.length };
}

/**
 * Toggles task number `index` (zero-based). `expected` is the number of checkboxes
 * in the preview: when it does not match the number of markers in the text, nothing changes.
 */
export function toggleTask(source: string, index: number, expected: number): string {
  const markers = taskMarkers(source);
  const marker = markers[index];
  if (!marker || markers.length !== expected) return source;
  return source.slice(0, marker.offset) + (marker.done ? '[ ]' : '[x]') + source.slice(marker.offset + 3);
}
