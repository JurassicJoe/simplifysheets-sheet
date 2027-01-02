// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// Shape of the page data the island receives. The page passes this as JSON in a
// <script type="application/json"> block. The island never imports page data, so
// the same bundle serves every function page.

export type DataValue = string | number | boolean | null;
/** A number that Sheets shows in another form, such as a date, a time or money: value and display text. */
export interface Formatted { v: number; f: string }
export type Cell = DataValue | { error: string } | Formatted;

export const isError = (v: Cell | undefined): v is { error: string } => typeof v === 'object' && v !== null && 'error' in v;
export const isFormatted = (v: Cell | undefined): v is Formatted => typeof v === 'object' && v !== null && 'f' in v;

export interface QuizTask {
  id: string;
  prompt: string;
  /** Every one of these must appear in the formula. The first is the page's function. */
  requiredFunctions: string[];
  /** One answer in one cell. Without this the formula is filled down, or fills the column itself. */
  one?: boolean | undefined;
  /** The answer is one formula that fills the cells below it by itself. */
  spill?: boolean | undefined;
  /** Expected values for the result column, first data row to last, worked out by hand. */
  expected: Cell[];
}

export interface SheetData {
  /** Row 1 header text for the data columns (A, B, ...). */
  headers: string[];
  /** Data rows, starting at row 2. A cell may hold an error value, such as { error: '#N/A' }. */
  rows: Cell[][];
  /**
   * The day the page's results are worked out for, as '2026-04-15' or '2026-04-15 14:30'. The engine
   * uses it in place of TODAY() and NOW(), so a result is the same whatever day it runs.
   */
  today?: string | undefined;
  /** Optional column widths in percent: data columns first, then the result column. */
  colWidths?: number[] | undefined;
  /** Row 1 header text of the learner's result column (the column after the data). */
  resultHeader: string;
  /** Accessible name of the grid, such as "Market stall stock list". */
  gridLabel: string;
  placeholder: { try: string; quiz: string };
  /** Short hint after an error value, keyed by error code. "other" is the fallback. */
  hints: Record<string, string>;
  /** How Try it treats a formula: one answer in one cell, or one formula that fills the cells below. Without this it is filled down. */
  tryAs?: 'one' | 'spill' | undefined;
  quiz: QuizTask[];
}

/** Sheet-style display text. Decimals show at most 10 significant digits, which hides float noise. Whole numbers show in full. */
export function displayValue(v: DataValue): string {
  if (v === null) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') {
    const whole = String(Math.trunc(Math.abs(v))).length;
    return String(Number(v.toPrecision(Math.min(15, Math.max(10, whole)))));
  }
  return v;
}

/** True for text made only of spaces. It looks empty in a sheet but is not blank. */
export const isSpaceOnly = (v: Cell | undefined): boolean => typeof v === 'string' && v.length > 0 && v.trim() === '';

/**
 * Text cut into runs, with the characters nobody can see picked out: each line break, and each space
 * TRIM would remove (before, after, or beyond the first between words).
 */
export function hiddenRuns(text: string): { text: string; hidden: 'space' | 'break' | null }[] {
  const lead = /^ */.exec(text)![0].length, end = text.replace(/ +$/, '').length;
  const out: { text: string; hidden: 'space' | 'break' | null }[] = [];
  text.split('').forEach((ch, i, all) => {
    const hidden = ch === '\n' ? 'break' : ch === ' ' && (i < lead || i >= end || all[i - 1] === ' ') ? 'space' : null;
    const last = out.at(-1);
    if (last && !hidden && !last.hidden) last.text += ch;
    else out.push({ text: ch, hidden });
  });
  return out;
}

/** What a screen reader hears after the text of a cell with hidden characters, such as ", with 1 extra space". */
export function hiddenNote(text: string): string {
  const runs = hiddenRuns(text), count = (kind: 'space' | 'break') => runs.filter((r) => r.hidden === kind).length;
  const say = (n: number, what: string) => (n ? [`${n} ${what}${n === 1 ? '' : 's'}`] : []);
  const all = [...say(count('space'), 'extra space'), ...say(count('break'), 'line break')];
  return all.length ? `, with ${all.join(' and ')}` : '';
}

/** Names in a sentence: "A", "A and B", "A, B and C". */
export const listOf = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? ''));

/** Display text for any cell, including error values. */
export function cellText(v: Cell | undefined): string {
  if (v === undefined) return '';
  if (isError(v)) return v.error;
  if (isFormatted(v)) return v.f;
  return displayValue(v);
}

/**
 * Formulas that make each supported error value, so a dataset cell can hold an
 * error the way a real sheet does (for example a lookup that found nothing).
 */
export const ERROR_FORMULAS: Record<string, string> = {
  '#N/A': '=NA()',
  '#DIV/0!': '=1/0',
  '#VALUE!': '="x"+1',
  '#NUM!': '=SQRT(-1)',
};

/** The formula with a fixed day and time in place of TODAY() and NOW(). Text in quotes is left alone. */
export function pinDay(formula: string, today: string | undefined): string {
  if (!today) return formula;
  const [y, mo, d, h = 0, mi = 0] = today.split(/[- :]/).map(Number);
  const date = `DATE(${y}, ${mo}, ${d})`;
  const now = `(${date}+TIME(${h}, ${mi}, 0))`;
  return formula.replace(/"(?:[^"]|"")*"|\b(TODAY|NOW)\(\s*\)/gi, (m, fn?: string) => (!fn ? m : fn.toUpperCase() === 'TODAY' ? date : now));
}

export interface Layout {
  resultCol: number; // zero-based
  firstRow: number; // 1-based
  lastRow: number; // 1-based
  gridCols: number;
  gridRows: number;
}

export function layoutOf(d: SheetData): Layout {
  const firstRow = 2;
  const lastRow = firstRow + d.rows.length - 1;
  return { resultCol: d.headers.length, firstRow, lastRow, gridCols: d.headers.length + 1, gridRows: lastRow };
}

/** The dataset as a 2D array (header row first), ready for a spreadsheet engine. */
export function sheetArray(d: SheetData): DataValue[][] {
  const raw = (v: Cell): DataValue => (isError(v) ? (ERROR_FORMULAS[v.error] ?? '=NA()') : isFormatted(v) ? v.v : v);
  return [[...d.headers, d.resultHeader], ...d.rows.map((r) => r.map(raw))];
}
