// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// Entry point of the standalone island bundle. It mounts on every
//   <div data-sheet-island="try|quiz" data-id="..." data-src="json-script-id">
// and reads page data from the JSON block named by data-src. The site never
// imports this code; it only serves the prebuilt file and supplies the data.
//
// render() reuses the build-time fallback markup already in the container, so
// the formula <input> the learner may already be typing in stays the same
// element: its value and focus survive the mount.

import { render } from 'preact';
import SheetIsland from './sheet.tsx';
import type { SheetData } from './core/data.ts';

function mount(el: HTMLElement) {
  if (el.dataset['mounted']) return;
  const src = el.dataset['src'] ? document.getElementById(el.dataset['src']) : null;
  if (!src?.textContent) return;
  const data = JSON.parse(src.textContent) as SheetData;
  const mode = el.dataset['sheetIsland'] === 'quiz' ? 'quiz' : 'try';
  el.dataset['mounted'] = '1';
  render(<SheetIsland id={el.dataset['id'] ?? mode} mode={mode} data={data} />, el);
}

document.querySelectorAll<HTMLElement>('[data-sheet-island]').forEach(mount);
