/**
 * Monaco, the editor of VS Code, for the hub's code fields. It runs on the VS Code API that swls-monaco, the
 * Monaco integration of the Semantic Web Language Server (swls), builds on, and is set up once per page:
 * - Turtle, for SHACL shapes and RML mappings, and SPARQL, for alignment queries: highlighting, syntax errors,
 *   completion and hover help come from swls, which runs from WebAssembly (about 7 MB) in a Web Worker that
 *   starts with the first Turtle or SPARQL editor. To complete and explain terms, swls downloads the
 *   vocabularies that the document's prefixes point to, from its LOV mirror
 *   (https://ajuvercr.github.io/lov-mirror/) and the LOV API (https://lov.linkeddata.es/).
 * - JSON, for JSON Schemas: VS Code's JSON grammar.
 * - YAML, for RML mappings in YARRRML: VS Code's YAML grammar, which highlights but checks nothing. swls does not
 *   serve it: it would read the YAML as Turtle. The hub checks a YARRRML mapping when it is saved (see yarrrml.ts).
 * - ShExC, for ShEx schemas: the hub's own grammar (shex.tmLanguage.json), which highlights but checks nothing.
 *
 * This module and the packages it loads are several megabytes, so it is loaded on first use (see
 * CodeEditor).
 */
import '@codingame/monaco-vscode-json-default-extension';
import '@codingame/monaco-vscode-yaml-default-extension';
import * as monaco from '@codingame/monaco-vscode-editor-api';
import { LogLevel } from '@codingame/monaco-vscode-api';
import getBulkEditServiceOverride from '@codingame/monaco-vscode-bulk-edit-service-override';
import { registerExtension } from '@codingame/monaco-vscode-api/extensions';
import { MonacoVscodeApiWrapper } from 'monaco-languageclient/vscodeApiWrapper';
import { useWorkerFactory } from 'monaco-languageclient/workerFactory';
import { setupLsp, sparqlLdExtension, turtleExtension } from 'swls-monaco';
import shexGrammar from './shex.tmLanguage.json';
import shexLanguageConfiguration from './shex-language-configuration.json';

export { monaco };

/** The languages of the editors, as Monaco knows them. */
export type EditorLanguage = 'turtle' | 'sparql' | 'json' | 'yaml' | 'shex';

/** The languages that swls serves. */
export const SWLS_LANGUAGES: readonly EditorLanguage[] = ['turtle', 'sparql'];

/**
 * Monaco's own Web Workers. swls-monaco's setup uses monaco-languageclient's loaders, which the dev server
 * cannot resolve once it has pre-bundled that package; Vite resolves these, in dev and in the build.
 */
const workerLoaders = {
  TextEditorWorker: () =>
    new Worker(new URL('@codingame/monaco-vscode-editor-api/esm/vs/editor/editor.worker.js', import.meta.url), {
      type: 'module',
    }),
  TextMateWorker: () =>
    new Worker(new URL('@codingame/monaco-vscode-textmate-service-override/worker', import.meta.url), {
      type: 'module',
    }),
};

/** Comments and brackets for Turtle and SPARQL, for which swls-monaco registers no language configuration. */
const turtleLanguageConfiguration: monaco.languages.LanguageConfiguration = {
  comments: { lineComment: '#' },
  brackets: [
    ['[', ']'],
    ['(', ')'],
  ],
  autoClosingPairs: [
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
  ],
  surroundingPairs: [
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
    { open: '<', close: '>' },
  ],
};

const sparqlLanguageConfiguration: monaco.languages.LanguageConfiguration = {
  comments: { lineComment: '#' },
  brackets: [
    ['{', '}'],
    ['[', ']'],
    ['(', ')'],
  ],
  autoClosingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
  ],
  surroundingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '(', close: ')' },
    { open: '"', close: '"' },
    { open: '<', close: '>' },
  ],
};

// The VS Code services and swls start once per page. When the dev server runs a newer version of this
// module, it takes over the ones that are running.
const started: { services?: Promise<void>; swls?: Promise<void> } = import.meta.hot?.data ?? {};

/** Starts the VS Code services and the languages that the editors use. */
export function setupMonaco(): Promise<void> {
  started.services ??= startServices();
  return started.services;
}

/** Starts swls for the Turtle and SPARQL editors. Until it is ready, they show without highlighting. */
export function startSwls(): Promise<void> {
  started.swls ??= setupMonaco()
    // swls reports a prefix as unused when a query uses it only in a FILTER expression, as in
    // FILTER(datatype(?v) = xsd:string). One setting serves both languages, so Turtle loses that warning too.
    .then(() => setupLsp({ log: 'warn', disabled: ['unused_prefix'] }, ...SWLS_LANGUAGES))
    .then(() => undefined);
  return started.swls;
}

async function startServices(): Promise<void> {
  // As swls-monaco's setupVscodeApi, which takes no worker loaders, with the ShEx language added.
  await new MonacoVscodeApiWrapper({
    // 'extended' loads the TextMate grammars and VS Code's colour themes.
    $type: 'extended',
    viewsConfig: { $type: 'EditorService' },
    monacoWorkerFactory: (logger) => useWorkerFactory({ workerLoaders, logger }),
    // Monaco inserts dropped text as a snippet. The standalone edit service would insert the snippet's
    // source instead, so a dropped `a$b` became `a\$b$0`; VS Code's own edit service handles snippets.
    serviceOverrides: getBulkEditServiceOverride(),
    logLevel: LogLevel.Warning,
    userConfiguration: {
      json: JSON.stringify({
        'editor.semanticHighlighting.enabled': true,
        // The classic themes leave most of the token types that swls reports (prefixes, classes,
        // properties, ...) uncoloured; the Modern ones colour them.
        'workbench.colorTheme': 'Default Light Modern',
      }),
    },
    advanced: { loadThemes: true, enforceSemanticHighlighting: true },
    extensions: [
      {
        config: {
          name: 'shex',
          publisher: 'semantic-assets-hub',
          version: '1.0.0',
          engines: { vscode: '*' },
          contributes: {
            languages: [
              {
                id: 'shex',
                aliases: ['ShEx', 'ShExC'],
                extensions: ['.shex'],
                configuration: './language-configuration.json',
              },
            ],
            grammars: [{ language: 'shex', scopeName: 'source.shex', path: './shex.tmLanguage.json' }],
          },
        },
        filesOrContents: new Map([
          ['./shex.tmLanguage.json', JSON.stringify(shexGrammar)],
          ['./language-configuration.json', JSON.stringify(shexLanguageConfiguration)],
        ]),
      },
    ],
  }).start();
  await registerSwlsTokenTypes();
  monaco.languages.register(turtleExtension);
  monaco.languages.setLanguageConfiguration(turtleExtension.id, turtleLanguageConfiguration);
  monaco.languages.register(sparqlLdExtension);
  monaco.languages.setLanguageConfiguration(sparqlLdExtension.id, sparqlLanguageConfiguration);
}

/**
 * Colours the two token types that swls reports but VS Code does not know: language tags (the `en` of
 * `"hi"@en`) and booleans. Copied from swls-monaco, which does this in its setupVscodeApi only.
 */
async function registerSwlsTokenTypes(): Promise<void> {
  const { whenReady } = registerExtension(
    {
      name: 'swls-semantic-tokens',
      publisher: 'swls',
      version: '1.0.0',
      engines: { vscode: '*' },
      contributes: {
        semanticTokenTypes: [
          { id: 'langTag', superType: 'type', description: 'RDF language tag, e.g. the `en` in `"hi"@en`.' },
          { id: 'boolean', superType: 'keyword', description: 'Boolean literal (`true` / `false`).' },
        ],
        semanticTokenScopes: [{ scopes: { langTag: ['storage.modifier'], boolean: ['constant.language.boolean'] } }],
      },
    },
    undefined,
    { system: true },
  );
  await whenReady();
}
