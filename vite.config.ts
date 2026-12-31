// Builds the island as a standalone bundle in dist/. Nothing in here depends on
// a page, so the output is the same for every function page.
import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// The public repo's tag for this version, made by scripts/release-island.mjs in the site's repo.
const SOURCE_URL = `https://github.com/JurassicJoe/simplifysheets-sheet/tree/island-v${pkg.version} and https://github.com/handsontable/hyperformula/tree/3.5.0`;

const HEADER = `/*! Simplify Sheets practice island v${pkg.version}.
 * Copyright (c) 2026 Simplify Sheets. Licensed under the GNU General Public License v3; see LICENSE.
 * Includes HyperFormula (GPLv3, Handsoncode), Preact (MIT), Chevrotain (Apache-2.0), regexp-to-ast (MIT),
 * tiny-emitter (MIT); see NOTICE. Source: ${SOURCE_URL}
 * Tutorial text, datasets and quiz questions on the pages are not covered by this licence.
 * Licence wording is provisional until a lawyer confirms it. */
`;

/** Adds the licence header after minification, so the minifier cannot drop it. */
function bundleHeader(): Plugin {
  return {
    name: 'bundle-header',
    enforce: 'post',
    generateBundle(_opts, bundle) {
      for (const f of Object.values(bundle)) {
        if (f.type !== 'chunk') continue;
        // Keep every distinct legal comment once. HyperFormula repeats the same notice in each module.
        const seen = new Set<string>();
        const code = f.code.replace(/\/\*[\s\S]*?\*\/\n?/g, (c) => {
          if (!/@license|@preserve|^\/\*!/.test(c)) return c;
          const key = c.trim();
          if (seen.has(key)) return '';
          seen.add(key);
          return c;
        });
        f.code = HEADER + code;
      }
    },
  };
}

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  plugins: [bundleHeader()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    manifest: true,
    target: 'es2022',
    modulePreload: false,
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      input: { 'sheet-island': 'src/island.tsx' },
      preserveEntrySignatures: false,
      output: {
        entryFileNames: '[name].[hash].js',
        chunkFileNames: '[name].[hash].js',
        comments: { legal: true },
      },
    },
  },
});
