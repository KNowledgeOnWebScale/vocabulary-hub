// vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "@tailwindcss/vite";
import { createRequire } from "node:module";
import path from "node:path";

// Serve assets relative to this repo when deployed to GitHub Pages
const repoBase = '/vocabulary-hub/';

/**
 * For the dev server only. Monaco's packages (the validation resource editor) locate some of their files with
 * a package path, such as `new URL('vscode-oniguruma/release/onig.wasm', import.meta.url)`. The build resolves
 * those, but the dev server, once it has pre-bundled the packages, reads them relative to the module's own
 * file and gets the app's HTML page instead. While pre-bundling, this rewrites them to relative paths. It
 * touches no other package (swls-wasm's own `new URL('./worker.js', ...)` stays as it is).
 */
const require = createRequire(import.meta.url);
const monacoPackageUrls = {
  name: 'monaco-package-urls',
  transform(code: string, id: string) {
    if (!/\/node_modules\/(@codingame\/|monaco-languageclient\/)/.test(id) || !code.includes('import.meta.url')) return null;
    let changed = false;
    const rewritten = code.replace(
      /\bnew\s+URL\s*\(\s*(['"])([^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g,
      (match: string, _quote: string, specifier: string) => {
        if (/^(\.{1,2}\/|\/|[a-z][a-z0-9+.-]*:)/i.test(specifier)) return match;
        let file: string;
        try {
          file = require.resolve(specifier, { paths: [path.dirname(id)] });
        } catch {
          return match;
        }
        let relative = path.relative(path.dirname(id), file).split(path.sep).join('/');
        if (!relative.startsWith('.')) relative = `./${relative}`;
        changed = true;
        return `new URL(${JSON.stringify(relative)}, import.meta.url)`;
      },
    );
    return changed ? { code: rewritten, map: null } : null;
  },
};

export default defineConfig({
  base: repoBase,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      // keep existing path aliasing available if needed
      // `import.meta.dirname` rather than `__dirname`: this config is ESM.
      { find: '@', replacement: path.resolve(import.meta.dirname, 'src') },
      // ldes-client, which reads DCAT-AP feeds, streams quads through Node's `stream` module, which
      // browsers do not have; readable-stream is the browser version of it that ldes-client expects.
      { find: /^stream$/, replacement: 'readable-stream' },
    ],
  },
  optimizeDeps: {
    // Monaco's TextMate worker imports these CommonJS packages, which the dev server serves pre-bundled only.
    include: ['vscode-textmate', 'vscode-oniguruma'],
    rolldownOptions: { plugins: [monacoPackageUrls] },
  },
  build: {
    // The Comunica/RDF stack is ~850 kB and cannot be split further, but it is
    // loaded on demand (see `loadDereferencer` in src/util/rdf.ts) and is not
    // part of the initial page load. Raise the limit past it so the warning
    // still catches genuinely oversized entry chunks.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules\/(react|react-dom|react-router|scheduler)\// },
          ],
        },
      },
    },
  },
});
