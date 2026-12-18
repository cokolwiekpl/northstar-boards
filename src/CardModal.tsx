import { useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { confirmDialog } from './confirm.tsx';
import { DateField } from './DateField.tsx';
import { Description } from './Description.tsx';
import { useT } from './i18n.ts';
import { toggleTask } from './markdown.ts';
import { useBoard } from './store.ts';
import type { Attachment, Card } from './types.ts';
import { LABELS } from './types.ts';
import { duePatch, formatSize, startPatch } from './util.ts';

const NO_ATTACHMENTS: Attachment[] = [];
/** Types for which the attachment list shows a thumbnail. */
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

export function CardModal({ card, onClose }: { card: Card; onClose: () => void }) {
  const t = useT();
  const updateCard = useBoard((s) => s.updateCard);
  const attachments = useBoard((s) => s.attachments[card.id] ?? NO_ATTACHMENTS);
  const [title, setTitle] = useState(card.title);
  const [description, setDescription] = useState(card.description);
  const [uploading, setUploading] = useState(0);
  const [dropTarget, setDropTarget] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const commit = () => {
    const patch: Partial<Pick<Card, 'title' | 'description'>> = {};
    const trimmed = title.trim();
    if (trimmed && trimmed !== card.title) patch.title = trimmed;
    if (description !== card.description) patch.description = description;
    if (Object.keys(patch).length) updateCard(card.id, patch);
  };
  const close = () => {
    commit();
    onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const upload = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;
    setUploading((n) => n + list.length);
    const { uploadAttachment } = useBoard.getState();
    for (const file of list) {
      await uploadAttachment(card.id, file);
      setUploading((n) => n - 1);
    }
  };

  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files');

  // Ctrl+V with a card open: an image from the clipboard (e.g. a screenshot) becomes an attachment.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length === 0) return;
      e.preventDefault();
      const stamp = new Date().toLocaleString('sv-SE').replace(' ', '_').replaceAll(':', '-');
      // Clipboard screenshots are always called "image.png"; give them a name with the date.
      const named = files.map((f, i) =>
        f.name === 'image.png'
          ? new File([f], `${t.screenshotName}_${stamp}${files.length > 1 ? `_${i + 1}` : ''}.png`, { type: f.type })
          : f,
      );
      void upload(named);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className={`modal ${dropTarget ? 'drop-target' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={t.card}
        onDragOver={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          setDropTarget(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(false);
        }}
        onDrop={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          setDropTarget(false);
          void upload(e.dataTransfer.files);
        }}
      >
        <input
          className="modal-title"
          aria-label={t.cardTitle}
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />

        <Description
          value={description}
          onChange={setDescription}
          onCommit={commit}
          onToggleTask={(index, total) => {
            const next = toggleTask(description, index, total);
            if (next === description) return;
            setDescription(next);
            updateCard(card.id, { description: next });
          }}
        />

        <section className="attachments">
          <div className="section-head">
            <h2>{t.attachments}</h2>
            <button type="button" className="ghost" onClick={() => fileInput.current?.click()}>
              {t.addFile}
            </button>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) void upload(e.target.files);
                e.target.value = '';
              }}
            />
          </div>
          {attachments.length > 0 && (
            <ul>
              {attachments.map((a) => (
                <li key={a.id}>
                  {IMAGE_TYPES.includes(a.mime) && (
                    <img className="thumb" src={`/api/attachments/${a.id}`} alt="" loading="lazy" />
                  )}
                  <a href={`/api/attachments/${a.id}`} target="_blank" rel="noopener noreferrer">
                    {a.name}
                  </a>
                  <span className="hint">{formatSize(a.size)}</span>
                  <button
                    type="button"
                    className="icon danger"
                    aria-label={t.deleteFileAria(a.name)}
                    title={t.deleteFile}
                    onClick={async () => {
                      const ok = await confirmDialog({ title: t.deleteFileConfirm(a.name), confirmLabel: t.deleteFile });
                      if (ok) useBoard.getState().deleteAttachment(a);
                    }}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {uploading > 0 && <p className="hint">{t.uploading(uploading)}</p>}
          {attachments.length === 0 && uploading === 0 && (
            <p className="hint">{t.noFiles}</p>
          )}
        </section>

        <div className="modal-row">
          <label className="check">
            <input
              type="checkbox"
              checked={card.done}
              onChange={(e) => updateCard(card.id, { done: e.target.checked })}
            />
            {t.completed}
          </label>
          <div className="modal-dates">
            {/* A start date makes the due date the end of a range. It is always visible, so it can be
                found, but it can be set only once there is a due date. */}
            <label className="date" title={card.due ? undefined : t.startNeedsDue}>
              {t.startDate}
              <DateField
                label={t.startDate}
                value={card.start}
                max={card.due}
                rangeStart={card.start}
                rangeEnd={card.due}
                disabled={!card.due}
                title={card.due ? undefined : t.startNeedsDue}
                onChange={(start) => {
                  const patch = startPatch(card, start);
                  if (patch) updateCard(card.id, patch);
                }}
              />
            </label>
            <label className="date">
              {t.dueDate}
              <DateField
                label={t.dueDate}
                value={card.due}
                min={card.start}
                rangeStart={card.start}
                rangeEnd={card.due}
                onChange={(due) => updateCard(card.id, duePatch(card, due))}
              />
            </label>
          </div>
        </div>

        <div className="labels" role="group" aria-label={t.label}>
          <button
            type="button"
            className={`swatch none ${card.label === null ? 'selected' : ''}`}
            aria-label={t.noLabel}
            aria-pressed={card.label === null}
            onClick={() => updateCard(card.id, { label: null })}
          />
          {LABELS.map((l) => (
            <button
              key={l}
              type="button"
              className={`swatch label-${l} ${card.label === l ? 'selected' : ''}`}
              aria-label={t.labelAria(t.labelNames[l])}
              aria-pressed={card.label === l}
              onClick={() => updateCard(card.id, { label: l })}
            />
          ))}
        </div>

        <footer>
          <button
            type="button"
            className="ghost danger"
            onClick={async () => {
              // No confirmation: the deletion can be undone from the bar at the bottom of the screen.
              useBoard.getState().deleteCard(card.id);
              onClose();
            }}
          >
            {t.deleteCard}
          </button>
          <button type="button" className="primary" onClick={close}>
            {t.done}
          </button>
        </footer>
      </div>
    </div>
  );
}
