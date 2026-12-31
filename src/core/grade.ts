// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// Quiz grading. A pass needs BOTH the right value in every row AND the
// required function(s) in the formula, so typing a bare value never passes.

import { functionNames } from '../tokenizer.ts';
import { displayValue, isError, isFormatted, type Cell, type QuizTask } from './data.ts';

export interface GradeResult {
  pass: boolean;
  usesFunction: boolean;
  isFormula: boolean;
  wrongRows: { row: number; got: string; want: string }[];
  message: string;
}

export const showCell = (v: Cell | undefined): string =>
  v === undefined || v === null || v === ''
    ? '(blank)'
    : isError(v)
      ? v.error
      : isFormatted(v)
      ? v.f
      : typeof v === 'string'
        ? `"${v}"`
        : displayValue(v);

/** Numbers match within a tiny tolerance, because decimals are not exact in binary. */
const same = (a: Cell | undefined, b: Cell): boolean => {
  if (a === undefined) a = null;
  if (isFormatted(a)) a = a.v;
  if (isFormatted(b)) b = b.v;
  if (isError(b)) return isError(a) && a.error === b.error;
  if (isError(a)) return false;
  if ((a === null || a === '') && (b === null || b === '')) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
  return a === b;
};

const list = (fns: string[]) => (fns.length > 1 ? `${fns.slice(0, -1).join(', ')} and ${fns.at(-1)}` : (fns[0] ?? ''));

export function grade(task: QuizTask, formula: string, values: Cell[], firstRow: number): GradeResult {
  const trimmed = formula.trim();
  const isFormula = trimmed.startsWith('=');
  const used = isFormula ? functionNames(trimmed) : [];
  const usesFunction = task.requiredFunctions.every((f) => used.includes(f));
  // An ARRAYFORMULA can fill more rows than the answer has. One that is filled down always covers every row.
  const extra = task.one ? [] : values.slice(task.expected.length);
  const wrongRows = task.expected.flatMap((want, i) => {
    const got = values[i];
    return same(got, want) ? [] : [{ row: firstRow + i, got: showCell(got), want: showCell(want) }];
  });
  extra.forEach((got, i) => { if (!same(got, null)) wrongRows.push({ row: firstRow + task.expected.length + i, got: showCell(got), want: '(blank)' }); });
  const pass = isFormula && usesFunction && wrongRows.length === 0;
  const fns = list(task.requiredFunctions);
  let message: string;
  if (!isFormula) message = `Not yet. Start with = so Sheets treats it as a formula, and use ${fns}.`;
  else if (!usesFunction) message = wrongRows.length
    ? `Not yet. The formula needs to use ${fns}.`
    : `Not yet. The ${task.one ? 'value looks' : 'values look'} right, but the formula needs to use ${fns}.`;
  else if (wrongRows.length) {
    const w = wrongRows[0]!;
    message = task.one ? `Not yet. The formula gives ${w.got} but should give ${w.want}.` : `Not yet. ${wrongRows.length} of ${task.expected.length} ${wrongRows.length === 1 ? 'row is' : 'rows are'} off. Row ${w.row} shows ${w.got} but should show ${w.want}.`;
  } else message = task.one ? `Correct. The result matches and the formula uses ${fns}.` : `Correct. All ${task.expected.length} rows match and the formula uses ${fns}.`;
  return { pass, usesFunction, isFormula, wrongRows, message };
}
