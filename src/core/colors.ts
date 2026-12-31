// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// Reference colours copied exactly from the live site's Additional CSS.
// Do not change these values here. Colour changes are an owner decision.

import { tokenize, type Token } from '../tokenizer.ts';

export const REF_COLORS = [
  '#f7981d', '#7e3794', '#11a9cc', '#a61d4c', '#4285f4', '#f4b400',
  '#65b045', '#795548', '#999999', '#f1ca3a', '#3f5ca9', '#c3d03f',
] as const;
export const TEXT_COLOR = '#008000'; // .tx, text strings
export const NUMBER_COLOR = '#1155cc'; // .nu, numbers and Booleans (#15c)

export interface ColoredToken extends Token {
  /** CSS class: cr-1..cr-12, tx, nu, or '' for plain text. */
  cls: string;
  /** 1-12 for references, else 0. */
  colorIndex: number;
}

/**
 * The first distinct reference gets cr-1, the second cr-2, and so on.
 * After cr-12 it wraps back to cr-1. A repeated reference keeps its colour.
 */
export function colorTokens(src: string): ColoredToken[] {
  const seen = new Map<string, number>();
  return tokenize(src).map((t) => {
    if (t.type === 'ref' && t.key) {
      let idx = seen.get(t.key);
      if (idx === undefined) {
        idx = (seen.size % REF_COLORS.length) + 1;
        seen.set(t.key, idx);
      }
      return { ...t, cls: `cr-${idx}`, colorIndex: idx };
    }
    if (t.type === 'string') return { ...t, cls: 'tx', colorIndex: 0 };
    if (t.type === 'number' || t.type === 'bool') return { ...t, cls: 'nu', colorIndex: 0 };
    return { ...t, cls: '', colorIndex: 0 };
  });
}

export interface DistinctRef {
  key: string;
  text: string;
  colorIndex: number;
}

/** Distinct references in order of first appearance, with their colour index. */
export function distinctRefs(src: string): DistinctRef[] {
  const out: DistinctRef[] = [];
  for (const t of colorTokens(src)) {
    if (t.type === 'ref' && t.key && !out.some((r) => r.key === t.key)) {
      out.push({ key: t.key, text: t.text, colorIndex: t.colorIndex });
    }
  }
  return out;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ESC[c] ?? c);

/** Static HTML for a formula: spans with cr-N, tx and nu classes. */
export function formulaToHtml(src: string): string {
  return colorTokens(src)
    .map((t) => (t.cls ? `<span class="${t.cls}">${escapeHtml(t.text)}</span>` : escapeHtml(t.text)))
    .join('');
}
