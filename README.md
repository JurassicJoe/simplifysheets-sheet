# Simplify Sheets practice island

The "Try it" and quiz spreadsheet used on Simplify Sheets function pages.

## Licence

- Code in this folder: GNU GPL version 3 (see `LICENSE` and `NOTICE`).
- Not covered: tutorial text, datasets and quiz questions. Those live in the site, not here, and reach the island as JSON data at run time.
- Wording is provisional until a lawyer confirms it.

## Layout

- `src/island.tsx` mounts on every `<div data-sheet-island data-id data-src>` and reads page data from the `<script type="application/json">` named by `data-src`.
- `src/sheet.tsx` is the Preact 11 component: one `useReducer`, no signals, the engine kept in a `useRef`.
- `src/core/convert.ts` is the island's own small CONVERT (HyperFormula 3.5.0 has none). `src/engine.ts` registers it as a HyperFormula function plugin, so every page gets it. It knows only the units listed in the file. Added in v0.2.0.
- `src/core/guard.ts` lists the functions the sheet runs. It refuses the rest with a message, because the engine gives some of them a different answer from Google Sheets. It also rewrites a few formulas into a form the engine gets right.
- `src/core/sheets.ts` and the `SheetsPlugin` in `src/engine.ts` hold this project's own versions of CHAR, CHOOSE, FIND, INT, ISOWEEKNUM, ROW, TEXT, UNIQUE and VALUE. They are registered through HyperFormula's public plugin API. HyperFormula itself is not modified. Added in v0.4.0.
- `src/engine.ts` wraps HyperFormula 3.5.0. It is a separate chunk that loads only when the learner types, focuses the formula bar, taps a cell, or clicks Check answer.
- `src/tokenizer.ts` and `src/core/` are plain TypeScript with no framework imports. The site also runs `src/core/colors.ts` at build time to colour static formula blocks. No site JavaScript in the browser imports anything from here.

## Build

```
npm.cmd ci
npm.cmd run build   # writes dist/sheet-island.<hash>.js, dist/engine.<hash>.js, dist/.vite/manifest.json
npm.cmd run lint
npm.cmd run check
```

The build has no page inputs, so every page gets byte-identical files. Each output file starts with a licence header, and HyperFormula's `@license` comment is kept once.
