import { useEffect, useRef, useState } from 'react';
import { FileUp, X } from 'lucide-react';
import { CATALOG_FILE_FORMATS, isCatalogFile } from '../util/DcatCatalogLoader';

/** CodeMirror editors take a dropped file themselves: they insert its text. */
const FILE_EDITORS = '.cm-editor';

/**
 * Where a dropped file is not added as a catalog: editors and text fields, which keep their own drop handling, and
 * anywhere while a dialog is open.
 */
const NO_CATALOG_DROPS = '.monaco-editor, .cm-editor, input, textarea, select, [contenteditable="true"]';

/** How long a notice about a drop stays up. */
const NOTICE_MS = 10_000;

function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

function within(target: EventTarget | null, selector: string): boolean {
  return target instanceof Element && target.closest(selector) !== null;
}

function takesCatalogDrop(target: EventTarget | null): boolean {
  return !document.querySelector('dialog[open]') && !within(target, NO_CATALOG_DROPS);
}

/**
 * Adds an RDF file dropped anywhere on the hub as a catalog source, and shows where a drop would add one.
 * Every drag that carries files is handled at the window, so a file dropped where the hub does not take it is not
 * opened by the browser in place of the hub. Drags that carry only text are left to the page.
 */
export default function CatalogFileDrop({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;

  useEffect(() => {
    // dragenter and dragleave come in pairs as a drag crosses elements; the drag has left the window when they even out.
    let entered = 0;
    let shown = false;
    const show = (value: boolean) => {
      if (value !== shown) setDragging((shown = value));
    };
    // The page gets no pointer events during a drag, so one means the drag is over, also when no dragleave came.
    const onPointer = () => {
      entered = 0;
      show(false);
    };

    const onDragEnter = (event: DragEvent) => {
      if (carriesFiles(event)) entered++;
    };
    const onDragLeave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      entered = Math.max(0, entered - 1);
      if (entered === 0) show(false);
    };

    const onDragOver = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      if (within(event.target, FILE_EDITORS)) {
        show(false);
        return;
      }
      event.preventDefault();
      const takes = takesCatalogDrop(event.target);
      if (event.dataTransfer) event.dataTransfer.dropEffect = takes ? 'copy' : 'none';
      show(takes);
    };

    const onDrop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      entered = 0;
      show(false);
      if (within(event.target, FILE_EDITORS)) return;
      event.preventDefault();
      // Browsers fire no drop where dragover set dropEffect 'none'; this is in case one does.
      if (!takesCatalogDrop(event.target)) return;
      const files = Array.from(event.dataTransfer?.files ?? []);
      const catalogFiles = files.filter(isCatalogFile);
      const others = files.filter(file => !isCatalogFile(file));
      setNotice(others.length
        ? `The hub cannot tell the RDF format of ${others.map(file => file.name).join(', ')}. Drop a ${CATALOG_FILE_FORMATS} file.`
        : null);
      if (catalogFiles.length) onFilesRef.current(catalogFiles);
    };

    // A drop that lands in a CodeMirror editor is the editor's to take; one it does not take must not open the file.
    const onDropInFileEditor = (event: DragEvent) => {
      if (carriesFiles(event) && within(event.target, FILE_EDITORS) && !event.defaultPrevented) event.preventDefault();
    };

    // The capture phase runs before any element can stop the event from reaching the window.
    window.addEventListener('dragenter', onDragEnter, true);
    window.addEventListener('dragleave', onDragLeave, true);
    window.addEventListener('dragover', onDragOver, true);
    window.addEventListener('drop', onDrop, true);
    window.addEventListener('drop', onDropInFileEditor);
    window.addEventListener('pointermove', onPointer, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('dragenter', onDragEnter, true);
      window.removeEventListener('dragleave', onDragLeave, true);
      window.removeEventListener('dragover', onDragOver, true);
      window.removeEventListener('drop', onDrop, true);
      window.removeEventListener('drop', onDropInFileEditor);
      window.removeEventListener('pointermove', onPointer, true);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <>
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-blue-50/80 border-4 border-dashed border-blue-400">
          <div className="bg-white rounded-lg shadow-lg px-8 py-6 max-w-md text-center">
            <FileUp className="w-10 h-10 text-blue-600 mx-auto mb-3" aria-hidden="true" />
            <p className="text-gray-900 text-lg">Drop to add as a catalog</p>
            <p className="text-gray-600 text-sm mt-2">{CATALOG_FILE_FORMATS}</p>
            <p className="text-gray-500 text-sm mt-2">Your browser reads the file; it is not uploaded.</p>
          </div>
        </div>
      )}
      {notice && (
        <div role="alert" className="fixed bottom-4 right-4 z-50 max-w-md flex items-start gap-3 bg-white border border-amber-300 rounded-lg shadow-lg px-4 py-3">
          <p className="text-gray-800 text-sm">{notice}</p>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-gray-500 hover:text-gray-800"
            aria-label="Dismiss"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
