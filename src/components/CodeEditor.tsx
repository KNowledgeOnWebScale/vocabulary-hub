/**
 * Code editor for the hub's forms, built on Monaco, the editor of VS Code (see src/util/monacoEditor.ts):
 * for a profile's validation resource and for an alignment pipeline's query or mapping. Read-only, it shows the
 * validation resources of the Dataset Profiles cards. Turtle (SHACL shapes,
 * RML mappings) and SPARQL get highlighting, syntax errors, completion and hover help from the Semantic Web
 * Language Server (swls); ShEx schemas, JSON Schemas and YARRRML mappings (YAML) get highlighting. If the editor
 * cannot be loaded, a plain text field takes its place.
 *
 * "Expand editor" moves the same editor into a wide window (EditorDialog), so the text, cursor and undo
 * history stay as they were.
 *
 * This module is loaded on first use (see ProfileForm, AlignmentRegistryPanel and ShapeRegistryPage).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { monaco, setupMonaco, startSwls, SWLS_LANGUAGES, type EditorLanguage } from '../util/monacoEditor';
import EditorDialog from './EditorDialog';

/** The file extension of each language's documents. */
const EXTENSIONS: Record<EditorLanguage, string> = {
  turtle: 'ttl',
  sparql: 'rq',
  shex: 'shex',
  json: 'json',
  yaml: 'yaml',
};

const EDITOR_OPTIONS: monaco.editor.IStandaloneEditorConstructionOptions = {
  automaticLayout: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  fontSize: 13,
  lineNumbersMinChars: 3,
  'semanticHighlighting.enabled': true,
  // Completion and hover widgets may reach outside the editor's box.
  fixedOverflowWidgets: true,
  // At the top or bottom of the text, the mouse wheel scrolls the page.
  scrollbar: { alwaysConsumeMouseWheel: false },
};

/**
 * The documents, per language, that no editor shows at the moment. An editor takes one from here and gives it
 * back when it closes rather than disposing of it: Monaco's TextMate tokenizer may still be working on a
 * document that has just been closed, and fails ("Model is disposed!") if the document is gone by then.
 */
const freeDocuments = new Map<EditorLanguage, monaco.editor.ITextModel[]>();
let documents = 0;

function takeDocument(language: EditorLanguage, text: string): monaco.editor.ITextModel {
  const free = freeDocuments.get(language)?.pop();
  if (free) {
    if (free.getValue() !== text) free.setValue(text);
    return free;
  }
  const model = monaco.editor.createModel(
    text,
    language,
    monaco.Uri.parse(`inmemory://semantic-assets-hub/document-${++documents}.${EXTENSIONS[language]}`),
  );
  model.updateOptions({ tabSize: 2, insertSpaces: true });
  return model;
}

function giveBackDocument(language: EditorLanguage, model: monaco.editor.ITextModel): void {
  freeDocuments.set(language, [...(freeDocuments.get(language) ?? []), model]);
}

interface CodeEditorProps {
  language: EditorLanguage;
  value: string;
  /** Called with the text after each edit. */
  onChange?: (value: string) => void;
  /** Shows the text without letting it be edited. */
  readOnly?: boolean;
  /**
   * With a maximum height, in pixels, the editor's box takes the height of its text, up to that maximum.
   * Without it, the box has a fixed height.
   */
  maxHeight?: number;
  /** Shown while the editor is empty. */
  placeholder?: string;
  /** The editor's accessible name, also the heading of the wide window. */
  ariaLabel: string;
}

/** The element Monaco draws into. The component makes it itself, rather than React, so that it can move
 * between the form and the wide window without React losing track of its own elements. */
function makeEditorContainer(): HTMLDivElement {
  const container = document.createElement('div');
  container.style.height = '100%';
  return container;
}

export default function CodeEditor({
  language,
  value,
  onChange,
  readOnly = false,
  maxHeight,
  placeholder,
  ariaLabel,
}: CodeEditorProps) {
  const inlineHost = useRef<HTMLDivElement>(null);
  const dialogHost = useRef<HTMLDivElement>(null);
  const [container] = useState(makeEditorContainer);
  const [expanded, setExpanded] = useState(false);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const valueRef = useRef(value);
  valueRef.current = value;
  // The texts that the editor has reported through onChange and that `value` has not caught up with yet.
  const reported = useRef<string[]>([]);
  const settingValue = useRef(false);
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // The height of the editor's text and of its horizontal scrollbar, when the box takes the text's height.
  const [textHeight, setTextHeight] = useState<number | null>(null);
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  const fitsText = maxHeight !== undefined;
  const fitsTextRef = useRef(fitsText);
  fitsTextRef.current = fitsText;

  // A new editor for each language, on a document of that language.
  useEffect(() => {
    let closed = false;
    let editor: monaco.editor.IStandaloneCodeEditor | undefined;
    let model: monaco.editor.ITextModel | undefined;
    let listener: monaco.IDisposable | undefined;
    let sizeListener: monaco.IDisposable | undefined;
    setupMonaco()
      .then(() => {
        if (closed) return;
        model = takeDocument(language, valueRef.current);
        reported.current = [];
        const current = model;
        // A read-only editor reports nothing: only `value` changes its text.
        if (!readOnlyRef.current) {
          listener = current.onDidChangeContent(() => {
            if (settingValue.current) return;
            const text = current.getValue();
            reported.current = [...reported.current.slice(-99), text];
            onChangeRef.current?.(text);
          });
        }
        const readOnly = readOnlyRef.current;
        editor = monaco.editor.create(container, {
          ...EDITOR_OPTIONS,
          model,
          placeholder,
          ariaLabel,
          readOnly,
          domReadOnly: readOnly,
          // Text that is only read wraps, so that it reads without scrolling sideways.
          wordWrap: readOnly ? 'on' : 'off',
        });
        editorRef.current = editor;
        if (fitsTextRef.current) {
          const shown = editor;
          const fit = () => {
            const layout = shown.getLayoutInfo();
            const scrollbar = shown.getScrollWidth() > layout.contentWidth ? layout.horizontalScrollbarHeight : 0;
            setTextHeight(shown.getContentHeight() + scrollbar);
          };
          sizeListener = shown.onDidContentSizeChange(fit);
          fit();
        }
        // The wide window may have been opened while the editor was loading.
        if (expandedRef.current) editor.focus();
        setReady(true);
        if (SWLS_LANGUAGES.includes(language)) {
          startSwls().catch((error) => console.error('The language server (swls) could not start:', error));
        }
      })
      .catch((error) => {
        console.error('The code editor could not be loaded:', error);
        if (!closed) setFailure(error instanceof Error ? error.message : String(error));
      });
    return () => {
      closed = true;
      listener?.dispose();
      sizeListener?.dispose();
      editor?.dispose();
      if (model) giveBackDocument(language, model);
      editorRef.current = null;
      setReady(false);
    };
    // The placeholder and label follow the language; the effect below keeps them up to date.
  }, [language]);

  useEffect(() => {
    editorRef.current?.updateOptions({
      placeholder,
      ariaLabel,
      readOnly,
      domReadOnly: readOnly,
      wordWrap: readOnly ? 'on' : 'off',
    });
  }, [placeholder, ariaLabel, readOnly]);

  // The editor moves into the wide window and back (EditorDialog opens and closes the window itself).
  // Moving it takes the focus away, so it gets the focus back in the window.
  useLayoutEffect(() => {
    const host = expanded ? dialogHost.current : inlineHost.current;
    if (host && container.parentElement !== host) host.appendChild(container);
    const editor = editorRef.current;
    editor?.layout();
    if (expanded) editor?.focus();
  }, [expanded, container]);

  useEffect(() => () => container.remove(), [container]);

  // A file dropped on the editor is refused: Monaco would insert its file:// URI at best, and a drop that nothing
  // cancels makes the browser open the file in place of the hub. Dragged text still goes into the editor.
  // dragenter and dragleave pass, for the app's own handling of file drags (see CatalogFileDrop).
  useEffect(() => {
    const refuseFiles = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'none';
    };
    container.addEventListener('dragover', refuseFiles, true);
    container.addEventListener('drop', refuseFiles, true);
    return () => {
      container.removeEventListener('dragover', refuseFiles, true);
      container.removeEventListener('drop', refuseFiles, true);
    };
  }, [container]);

  // A value set from outside replaces the editor's text. A value that the editor reported itself does not: by
  // the time this runs, later edits may have replaced it, as when a keystroke follows a paste that Monaco
  // applied asynchronously.
  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (!model) return;
    if (model.getValue() === value) {
      reported.current = [];
      return;
    }
    const index = reported.current.indexOf(value);
    if (index >= 0) {
      reported.current = reported.current.slice(index + 1);
      return;
    }
    reported.current = [];
    settingValue.current = true;
    try {
      model.setValue(value);
    } finally {
      settingValue.current = false;
    }
  }, [value]);

  if (failure) {
    return (
      <div>
        <textarea
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          readOnly={readOnly}
          placeholder={placeholder}
          aria-label={ariaLabel}
          rows={12}
          wrap="off"
          spellCheck={false}
          className="w-full px-3 py-2 border border-gray-300 rounded-md bg-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <p className="text-gray-500 text-sm mt-1">The code editor could not be loaded ({failure}).</p>
      </div>
    );
  }

  // Monaco needs a box of definite height: the box's border (1px each side) is added to the text's height.
  const boxStyle = maxHeight !== undefined ? { height: Math.min(textHeight ?? maxHeight, maxHeight) + 2 } : undefined;
  return (
    <div>
      <div
        style={boxStyle}
        className={`relative ${fitsText ? '' : 'h-72 '}overflow-hidden rounded-md border border-gray-300 bg-white focus-within:ring-2 focus-within:ring-blue-500`}
      >
        {/* Positioned absolutely, the editor does not count towards the width of the form's fieldset, which
            is never narrower than its content: otherwise the editor could only grow, as when the window
            narrows and widens again, or when the editor comes back from the wide window. */}
        <div ref={inlineHost} className="absolute inset-0" />
        {!ready && (
          <p className="absolute inset-0 flex items-center justify-center text-gray-500 text-sm">
            {readOnly ? 'Loading the viewer…' : 'Loading the editor…'}
          </p>
        )}
      </div>
      <div className="flex justify-end mt-1.5">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          title={readOnly ? 'Read it in a wide window' : 'Edit it in a wide window'}
          className="inline-flex items-center gap-1 text-sm text-blue-600 hover:underline"
        >
          <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          {readOnly ? 'Expand' : 'Expand editor'}
        </button>
      </div>
      <EditorDialog open={expanded} title={ariaLabel} onClose={() => setExpanded(false)} bodyRef={dialogHost} />
    </div>
  );
}
