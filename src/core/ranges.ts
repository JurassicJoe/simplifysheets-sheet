// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// Turns a reference like B2, $C$3, A2:A9, A2:A, B:B or 3:4 into a grid rectangle.

export interface Rect {
  c1: number;
  r1: number;
  c2: number;
  r2: number;
} // 0-based, inclusive

export function colToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function indexToCol(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export const cellName = (col: number, row: number) => `${indexToCol(col)}${row + 1}`;

export interface Pos {
  c: number;
  r: number;
}

export function rangeName(a: Pos, b: Pos): string {
  const c1 = Math.min(a.c, b.c);
  const c2 = Math.max(a.c, b.c);
  const r1 = Math.min(a.r, b.r);
  const r2 = Math.max(a.r, b.r);
  const first = cellName(c1, r1);
  const last = cellName(c2, r2);
  return first === last ? first : `${first}:${last}`;
}

const PART = /^([A-Z]{0,3})(\d*)$/;

/** Parse a normalised ref key (upper case, no $). Returns null if it is not a range. */
export function parseRef(key: string, maxCols: number, maxRows: number): Rect | null {
  const [a = '', b = a] = key.split(':');
  const pa = PART.exec(a);
  const pb = PART.exec(b);
  if (!pa || !pb) return null;
  const [, ca = '', ra = ''] = pa;
  const [, cb = '', rb = ''] = pb;
  // A2:A has no end row, so it runs to the bottom of the sheet.
  if ((ca === '') !== (cb === '') || (ra === '' && rb !== '')) return null;
  if (ca === '' && ra === '') return null;
  const c1 = ca ? colToIndex(ca) : 0;
  const c2 = cb ? colToIndex(cb) : maxCols - 1;
  const r1 = ra ? Number(ra) - 1 : 0;
  const r2 = rb ? Number(rb) - 1 : maxRows - 1;
  return { c1: Math.min(c1, c2), c2: Math.max(c1, c2), r1: Math.min(r1, r2), r2: Math.max(r1, r2) };
}
