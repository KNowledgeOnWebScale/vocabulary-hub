/**
 * A wide modal window for a code editor. While the window is open, the editor moves its own element into
 * the window's body (`bodyRef`), so its text, cursor and undo history stay as they were. Escape or the
 * Done button closes the window; the editor then moves back.
 */
import { useId, useLayoutEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';

interface EditorDialogProps {
  open: boolean;
  /** The window's heading. */
  title: string;
  /** Called when Escape or the Done button closes the window. */
  onClose: () => void;
  /** Receives the element that the editor moves into. */
  bodyRef: RefObject<HTMLDivElement | null>;
}

export default function EditorDialog({ open, title, onClose, bodyRef }: EditorDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // This runs before the layout effects of the editor that renders this window, so the window is open by
  // the time the editor moves in and takes the focus.
  useLayoutEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    if (open && !panel.open) panel.showModal();
    else if (!open && panel.open) panel.close();
  }, [open]);

  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto h-[min(90vh,1000px)] max-h-none w-[min(95vw,1600px)] max-w-none rounded-lg bg-white p-0 shadow-xl backdrop:bg-gray-900/50"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-4 border-b border-gray-200 px-5 py-3">
          <h2 id={titleId} className="text-gray-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-blue-600 px-4 py-1.5 text-white hover:bg-blue-700"
          >
            Done
          </button>
        </div>
        <div ref={bodyRef} className="min-h-0 flex-1" />
      </div>
    </dialog>,
    document.body,
  );
}
