// vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// Serve assets relative to this repo when deployed to GitHub Pages
const repoBase = '/vocabulary-hub/';

export default defineConfig({
  base: repoBase,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // keep existing path aliasing available if needed
      // `import.meta.dirname` rather than `__dirname`: this config is ESM.
      '@': path.resolve(import.meta.dirname, 'src'),
    },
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
