// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// Splits a Google Sheets formula into tokens for colouring.
// This is a display tokenizer, not a full parser: it never throws.

export type TokenType =
  | 'ref' // A1, $B$2, A2:A9, A2:A, A:A, 2:9
  | 'func' // a name followed by "("
  | 'string' // "text"
  | 'number' // 12, 3.5, 1e3, 50%
  | 'bool' // TRUE / FALSE
  | 'op' // = < > + - * / ^ & %
  | 'paren'
  | 'sep' // , or ;
  | 'space'
  | 'other';

export interface Token {
  type: TokenType;
  text: string;
  start: number;
  /** For refs: normalised key (upper case, no $) used for colour matching. */
  key?: string;
}

const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const RE_CELL_RANGE = new RegExp(String.raw`^${CELL}(?::(?:${CELL}|\$?[A-Za-z]{1,3}(?![\w(])))?`);
const RE_COL_RANGE = /^\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}(?![\w(])/;
const RE_ROW_RANGE = /^\$?\d+:\$?\d+(?![\w(.])/;
const RE_NUMBER = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?%?/;
const RE_NAME = /^[A-Za-z_][\w.]*/;
const RE_SPACE = /^\s+/;
const OPS = '=<>+-*/^&%';

export function refKey(text: string): string {
  return text.replace(/\$/g, '').toUpperCase();
}

export function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const push = (type: TokenType, text: string, key?: string) => {
    out.push(key === undefined ? { type, text, start: i } : { type, text, start: i, key });
    i += text.length;
  };
  while (i < src.length) {
    const rest = src.slice(i);
    const ch = rest[0] ?? '';
    let m: RegExpExecArray | null;

    if (ch === '"') {
      // String literal. "" is an escaped quote. An unclosed string runs to the end.
      let j = 1;
      while (j < rest.length) {
        if (rest[j] === '"') {
          if (rest[j + 1] === '"') j += 2;
          else {
            j += 1;
            break;
          }
        } else j += 1;
      }
      push('string', rest.slice(0, j));
      continue;
    }
    if ((m = RE_SPACE.exec(rest))) {
      push('space', m[0]);
      continue;
    }
    if ((m = RE_ROW_RANGE.exec(rest))) {
      push('ref', m[0], refKey(m[0]));
      continue;
    }
    if (/[A-Za-z$]/.test(ch)) {
      const cell = RE_CELL_RANGE.exec(rest);
      if (cell) {
        const after = rest[cell[0].length] ?? '';
        if (!/[\w(.]/.test(after)) {
          push('ref', cell[0], refKey(cell[0]));
          continue;
        }
      }
      const col = RE_COL_RANGE.exec(rest);
      if (col) {
        push('ref', col[0], refKey(col[0]));
        continue;
      }
    }
    if ((m = RE_NUMBER.exec(rest))) {
      push('number', m[0]);
      continue;
    }
    if ((m = RE_NAME.exec(rest))) {
      const name = m[0];
      const next = rest.slice(name.length).trimStart()[0];
      if (next === '(') push('func', name);
      else if (/^(TRUE|FALSE)$/i.test(name)) push('bool', name);
      else push('other', name);
      continue;
    }
    if (ch === '(' || ch === ')') push('paren', ch);
    else if (ch === ',' || ch === ';') push('sep', ch);
    else if (OPS.includes(ch)) push('op', ch);
    else push('other', ch);
  }
  return out;
}

/** Upper-case names of every function called in the formula. */
export function functionNames(src: string): string[] {
  return tokenize(src)
    .filter((t) => t.type === 'func')
    .map((t) => t.text.toUpperCase());
}
