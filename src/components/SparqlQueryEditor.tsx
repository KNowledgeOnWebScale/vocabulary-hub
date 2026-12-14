/**
 * Editor for a SPARQL query, built on CodeMirror and the Semantic Web Language Server (swls): the
 * language server highlights the query, marks syntax errors and offers completion and hover help.
 * In a query with a subquery, such as the default query, it currently marks every token on a syntax
 * error, not just the error. It runs
 * from WebAssembly (about 7 MB) in a Web Worker, which starts when the first editor opens; until it
 * is ready, the query shows without highlighting.
 *
 * The same editor moves into a wide dialog when `expanded` is set, so the cursor and undo history
 * stay as they were. This module is loaded on first use (see FeedManager).
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { createEditor, createSwlsClient, sparql, type LSPClient } from 'swls-codemirror';
import EditorDialog from './EditorDialog';

let client: LSPClient | undefined;
let documents = 0;

/** One language server for the whole page. */
function swlsClient(): LSPClient {
  client ??= createSwlsClient(undefined, {
    log: 'warn',
    // swls reports a prefix as unused when the query uses it only in a FILTER expression, which the
    // default query does with xsd:string.
    disabled: ['unused_prefix'],
    // For completion and hover help, swls fetches the vocabularies of the query's prefixes itself, from
    // its LOV mirror (https://ajuvercr.github.io/lov-mirror/) and the LOV API
    // (https://lov.linkeddata.es/); it has no setting to turn that off, and the user chose to keep it.
    // Other vocabularies it asks the editor for, through this file system (for the default query: RDFS,
    // DC Terms, SKOS and PROV-O). The editor answers with nothing, so the page itself requests none of
    // them; several of the websites that serve them refuse such requests anyway (CORS).
    fs: { readFile: () => null },
    // swls takes seconds to parse a query with a syntax error (about 8 s for the default query, which
    // has a subquery), as queries are while they are typed. With the default 3 s timeout, the
    // highlighting of what was typed was dropped and stayed missing until the next edit.
    config: { timeout: 30_000 },
  });
  return client;
}

/**
 * Colours for the token types the language server reports. CodeMirror's default style leaves IRIs,
 * local names (swls's `property`) and variables (`variable`, and `enumMember` for some) black.
 */
const queryHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: '#708' },
  { tag: tags.namespace, color: '#085' },
  { tag: tags.propertyName, color: '#0e7490' },
  { tag: tags.className, color: '#167' },
  { tag: tags.variableName, color: '#1d4ed8' },
  { tag: tags.string, color: '#a11' },
  { tag: tags.modifier, color: '#c2410c' },
  { tag: [tags.number, tags.bool], color: '#164' },
  { tag: tags.comment, color: '#940' },
]);

const editorTheme = EditorView.theme({
  '&': { height: '100%', fontSize: '0.875rem', backgroundColor: '#ffffff' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
  },
});

interface SparqlQueryEditorProps {
  value: string;
  onChange: (query: string) => void;
  /** Whether the editor is shown in the wide dialog. */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  /** ID of the element that labels the query. */
  labelId: string;
  /** ID of the element that describes the query. */
  describedById?: string;
}

export default function SparqlQueryEditor({
  value,
  onChange,
  expanded,
  onExpandedChange,
  labelId,
  describedById,
}: SparqlQueryEditorProps) {
  const inlineHost = useRef<HTMLDivElement>(null);
  const dialogHost = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  useEffect(() => {
    const editor = createEditor({
      doc: value,
      // The wide window may have been opened while this module was loading.
      parent: (expandedRef.current ? dialogHost.current : null) ?? inlineHost.current!,
      // Each editor is its own document for the language server.
      uri: `file:///semantic-assets-hub/catalog-query-${++documents}.rq`,
      language: sparql,
      client: swlsClient(),
      extensions: [
        editorTheme,
        syntaxHighlighting(queryHighlightStyle),
        EditorView.contentAttributes.of({
          'aria-labelledby': labelId,
          ...(describedById ? { 'aria-describedby': describedById } : {}),
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChangeRef.current(update.state.doc.toString());
        }),
      ],
    });
    view.current = editor;
    if (expandedRef.current) editor.focus();
    return () => {
      editor.destroy();
      view.current = null;
    };
    // The editor is created once; later values arrive through the effect below.
  }, []);

  // A query set from outside, such as the default query, replaces the editor's text.
  useEffect(() => {
    const editor = view.current;
    if (editor && value !== editor.state.doc.toString()) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    }
  }, [value]);

  // The editor moves into the wide window and back (EditorDialog opens and closes the window itself).
  useLayoutEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const host = expanded ? dialogHost.current : inlineHost.current;
    if (host && editor.dom.parentElement !== host) host.appendChild(editor.dom);
    editor.requestMeasure();
    if (expanded) editor.focus();
  }, [expanded]);

  return (
    <>
      <div
        ref={inlineHost}
        className="h-72 overflow-hidden rounded-md border border-gray-300 focus-within:ring-2 focus-within:ring-blue-500"
      />
      <EditorDialog
        open={expanded}
        title="SPARQL query"
        onClose={() => onExpandedChange(false)}
        bodyRef={dialogHost}
      />
    </>
  );
}
