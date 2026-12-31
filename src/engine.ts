// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// Spreadsheet engine wrapper, loaded only after the learner interacts. HyperFormula is used under GPLv3.
// core/guard.ts holds what it must not be trusted with. The page asks run(), which applies those rules.
// fill() and calc() are the engine alone, for the tests and the comparison with Google Sheets.

import {
  HyperFormula, DetailedCellError, FunctionPlugin, FunctionArgumentType, CellError, ErrorType, SimpleRangeValue, ArraySize,
} from 'hyperformula';
import { isError, isFormatted, layoutOf, pinDay, sheetArray, type Cell, type SheetData } from './core/data.ts';
import { tidyNumberText } from './core/numtext.ts';
import { convertUnits, resolveUnit } from './core/convert.ts';
import { calls, complete, refusal, unsupported, NO_ROOM, RANGE_MATHS, WHOLE_LINE, type IsSorted } from './core/guard.ts';
import { parseRef } from './core/ranges.ts';
import { dateParts, formatText, isoWeek, missingUnit, moneyNumber, showWhen, type When } from './core/sheets.ts';
import { tokenize } from './tokenizer.ts';

// HyperFormula 3.5.0 has no CONVERT. This plugin adds the island's own small CONVERT (core/convert.ts).
class ConvertPlugin extends FunctionPlugin {
  static override implementedFunctions = {
    CONVERT: {
      method: 'convert',
      parameters: [
        // NUMBER turns non-numeric text into #VALUE! before our code runs.
        { argumentType: FunctionArgumentType.NUMBER },
        { argumentType: FunctionArgumentType.STRING },
        { argumentType: FunctionArgumentType.STRING },
      ],
    },
  };

  convert(ast: { args: Parameters<FunctionPlugin['runFunction']>[0] }, state: Parameters<FunctionPlugin['runFunction']>[1]) {
    return this.runFunction(ast.args, state, this.metadata('CONVERT'), (value: number, from: string, to: string) => {
      const r = convertUnits(value, from, to);
      if (typeof r !== 'number') {
        // #N/A is right for a made-up code, and for two that measure different things.
        const kinds = [from, to].map((u) => resolveUnit(u)?.category ?? missingUnit(u));
        if (kinds[0] && kinds[0] === kinds[1]) gap ??= unsupported(`CONVERT from ${from} to ${to}`);
      }
      return typeof r === 'number' ? r : new CellError(ErrorType.NA, 'Units are unknown or from different categories.');
    });
  }
}

/** Set while a formula runs, when it asks for something this folder does not handle. An IFERROR around it cannot hide this. */
let gap: string | null = null;
/** The formula that is running uses INDEX. */
let indexed = false;

// Functions the engine has but gets wrong, and its own names for them.
const N = FunctionArgumentType.NUMBER, T = FunctionArgumentType.STRING;
type Ast = { args: Parameters<FunctionPlugin['runFunction']>[0] };
type State = Parameters<FunctionPlugin['runFunction']>[1];
class SheetsPlugin extends FunctionPlugin {
  static override implementedFunctions = {
    INT: { method: 'int', parameters: [{ argumentType: N }] },
    ISOWEEKNUM: { method: 'week', parameters: [{ argumentType: N }] },
    CHAR: { method: 'char', parameters: [{ argumentType: N }] },
    FIND: { method: 'find', parameters: [{ argumentType: T }, { argumentType: T }, { argumentType: N, defaultValue: 1 }] },
    TEXT: { method: 'text', parameters: [{ argumentType: FunctionArgumentType.SCALAR }, { argumentType: T }] },
    VALUE: { method: 'value', parameters: [{ argumentType: FunctionArgumentType.SCALAR }] },
    CHOOSE: { method: 'choose', parameters: [{ argumentType: N }, { argumentType: FunctionArgumentType.ANY }], repeatLastArgs: 1 },
    ROW: { method: 'rowOf', parameters: [{ argumentType: FunctionArgumentType.NOERROR, optionalArg: true }], sizeOfResultArrayMethod: 'rowSize', doesNotNeedArgumentsToBeComputed: true, vectorizationForbidden: true, isDependentOnSheetStructureChange: true },
    ONLYUNIQUE: { method: 'unique', parameters: [{ argumentType: FunctionArgumentType.RANGE }], sizeOfResultArrayMethod: 'uniqueSize', enableArrayArithmeticForArguments: true, vectorizationForbidden: true },
  };

  /** Gives back the chosen argument itself, so it can be a range. */
  choose(ast: Ast, state: State) {
    const at = this.evaluateAst(ast.args[0]!, state);
    if (at instanceof CellError) return at;
    if (at instanceof SimpleRangeValue) { gap ??= RANGE_MATHS; return new CellError(ErrorType.VALUE); }
    const n = this.arithmeticHelper.coerceScalarToNumberOrError(at);
    if (n instanceof CellError) return n;
    const i = Math.trunc(typeof n === 'number' ? n : n.val);
    return i < 1 || i >= ast.args.length ? new CellError(ErrorType.NUM) : this.evaluateAst(ast.args[i]!, state);
  }
  /** One row number, or one for each row of the range inside ARRAYFORMULA and FILTER. */
  rowOf(ast: Ast, state: State) {
    const arg = ast.args[0];
    if (!arg) return state.formulaAddress.row + 1;
    if (arg.type !== 'CELL_REFERENCE' && arg.type !== 'CELL_RANGE') return new CellError(ErrorType.NA);
    if (arg.type === 'CELL_REFERENCE') return arg.reference.toSimpleCellAddress(state.formulaAddress).row + 1;
    const from = arg.start.toSimpleCellAddress(state.formulaAddress).row + 1;
    const rows = arg.end.toSimpleCellAddress(state.formulaAddress).row + 2 - from;
    return state.arraysFlag ? SimpleRangeValue.onlyValues(Array.from({ length: rows }, (_, r) => [from + r])) : from;
  }
  rowSize(ast: Ast, state: State) {
    const arg = ast.args[0];
    if (!state.arraysFlag || arg?.type !== 'CELL_RANGE') return ArraySize.scalar();
    return new ArraySize(1, arg.end.toSimpleCellAddress(state.formulaAddress).row + 1 - arg.start.toSimpleCellAddress(state.formulaAddress).row);
  }
  /** UNIQUE for one column. The engine's own treats Tea and tea as one value. Sheets keeps both. */
  unique(ast: Ast, state: State) {
    return this.runFunction(ast.args, state, this.metadata('ONLYUNIQUE'), (range: SimpleRangeValue) => {
      const seen = new Set<unknown>();
      return SimpleRangeValue.onlyValues(range.data.filter(([v]) => {
        const key = typeof v === 'object' && v && 'val' in v ? v.val : v;
        return !seen.has(key) && !!seen.add(key);
      }));
    });
  }
  uniqueSize(ast: Ast, state: State) {
    const size = this.arraySizeForAst(ast.args[0]!, { ...state, arraysFlag: true } as State);
    return new ArraySize(size.width, size.height);
  }

  int(ast: Ast, state: State) { return this.runFunction(ast.args, state, this.metadata('INT'), (v: number) => Math.floor(Number(v.toPrecision(15)))); }
  week(ast: Ast, state: State) { return this.runFunction(ast.args, state, this.metadata('ISOWEEKNUM'), (v: number) => (v < 0 ? new CellError(ErrorType.NUM) : isoWeek(v))); }
  char(ast: Ast, state: State) {
    return this.runFunction(ast.args, state, this.metadata('CHAR'), (v: number) => {
      const code = Math.trunc(v);
      return code < 1 || code > 0x10ffff || (code >= 0xd800 && code < 0xe000) ? new CellError(ErrorType.NUM) : String.fromCodePoint(code);
    });
  }
  find(ast: Ast, state: State) {
    return this.runFunction(ast.args, state, this.metadata('FIND'), (what: string, where: string, from: number) => {
      const at = from < 1 || from > where.length + 1 ? -1 : where.indexOf(what, Math.trunc(from) - 1);
      return at < 0 ? new CellError(ErrorType.VALUE) : at + 1;
    });
  }
  text(ast: Ast, state: State) {
    return this.runFunction(ast.args, state, this.metadata('TEXT'), (v: unknown, format: string) => {
      const n = v === null || typeof v === 'symbol' ? 0 : this.arithmeticHelper.coerceScalarToNumberOrError(v as never);
      if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
      if (n instanceof CellError) return v instanceof CellError ? v : String(v);
      const out = formatText(typeof n === 'number' ? n : n.val, format);
      if (out === null) gap ??= unsupported(`the TEXT format "${format}"`);
      return out ?? '';
    });
  }
  value(ast: Ast, state: State) {
    return this.runFunction(ast.args, state, this.metadata('VALUE'), (v: unknown) => {
      if (typeof v === 'boolean') return new CellError(ErrorType.VALUE);
      const n = (typeof v === 'string' ? moneyNumber(v) : null) ?? this.arithmeticHelper.coerceScalarToNumberOrError(v as never);
      // A plain number, also for a date or a time.
      return typeof n === 'number' || n instanceof CellError ? n : n.val;
    });
  }
}

let registered = false;
function registerPlugins() {
  if (registered || HyperFormula.getRegisteredFunctionNames('enGB').includes('CONVERT')) return;
  HyperFormula.registerFunctionPlugin(ConvertPlugin, { enGB: { CONVERT: 'CONVERT' }, enUS: { CONVERT: 'CONVERT' } });
  for (const fn of Object.keys(SheetsPlugin.implementedFunctions)) HyperFormula.registerFunction(fn, SheetsPlugin, { enGB: { [fn]: fn }, enUS: { [fn]: fn } });
  registered = true;
}

/** What the page shows: the result column and how it was filled, or the reason there is none. */
export type Run = { cells: Cell[]; how: 'fill' | 'one' | 'spill'; refused: null } | { cells: null; refused: string };

export interface Engine {
  /**
   * The formula as Sheets would show it, or the reason this sheet cannot. It is filled down, except that `one` keeps it in
   * the first cell, and a formula that gives a list goes in once and fills the column itself.
   */
  run(formula: string, one?: boolean): Run;
  /** Put the formula in the first result cell, fill it down, and return the result column. */
  fill(formula: string): Cell[];
  /**
   * Put the formula in any cell (zero-based), fill it down fillRows rows or right fillCols columns, and read back a block
   * of rows x cols from that cell. Reads spilled arrays. The block is cleared afterwards.
   */
  calc(formula: string, at: { col: number; row: number }, fillRows: number, rows: number, cols: number, fillCols?: number): Cell[][];
}

/** Functions that turn a whole range into one value, so an ARRAYFORMULA inside them does not fill the column. */
const ONE_VALUE = new Set('SUM SUMPRODUCT AVERAGE COUNT COUNTA MAX MIN TEXTJOIN PRODUCT AND OR INDEX MATCH VLOOKUP HLOOKUP ROWS COLUMNS COUNTIF SUMIF'.split(' '));
/** Functions that give a list. */
const FILLS = new Set(['ARRAYFORMULA', 'FILTER', 'UNIQUE', 'SEQUENCE']);
/** Rows read back from a list. More than any sheet on the site has. */
const LONGEST = 60;

// HyperFormula has a SPLIT, but it is another function: SPLIT(text, index) returns one word.
const OTHER_MEANING = new Set(['SPLIT']);

/** True when the engine has the Sheets function. CONVERT comes from this folder's own plugin. */
export function engineHas(fn: string): boolean {
  registerPlugins();
  return !OTHER_MEANING.has(fn) && HyperFormula.getRegisteredFunctionNames('enGB').includes(fn);
}

export function createEngine(data: SheetData): Engine {
  registerPlugins();
  const { resultCol, firstRow, lastRow } = layoutOf(data);
  // precisionRounding defaults to 10 decimal places. 14 keeps more digits; the
  // island then shows at most 10 significant digits, which hides float noise.
  // Text in the dataset stays text. Without the apostrophe the engine reads '120' or '80%' as a number.
  // A date or time goes in as DATE() or TIME(), so the engine knows that a day added to it is a date as well.
  const cells = sheetArray(data).map((r, y) => r.map((v, x) => {
    const from = data.rows[y - 1]?.[x];
    if (typeof v === 'string' && typeof from === 'string') return `'${v}`;
    if (!isFormatted(from) || !/^\d+[/:]/.test(from.f)) return v;
    const p = dateParts(from.v), date = `DATE(${p.y},${p.m},${p.d})`, time = `TIME(${p.h},${p.min},${p.s})`;
    return !from.f.includes(':') ? `=${date}` : from.v < 1 ? `=${time}` : `=${date}+${time}`;
  }));
  // Month first, as in a US file, and the year-first form Sheets reads everywhere.
  const hf = HyperFormula.buildFromArray(cells, { licenseKey: 'gpl-v3', precisionRounding: 14, dateFormats: ['MM/DD/YYYY', 'MM/DD/YY', 'YYYY-MM-DD'] });
  // HyperFormula 3.5.0 reads a bare TRUE or FALSE as an unknown name (#NAME?).
  hf.addNamedExpression('TRUE', '=TRUE()');
  hf.addNamedExpression('FALSE', '=FALSE()');
  const sheet = 0;
  // Sheets has no code of its own for a formula that refers to itself, or an array with no room. Both show #REF!.
  const CODES: Record<string, string> = { '#CYCLE!': '#REF!', '#SPILL!': '#REF!' };
  const toError = (e: DetailedCellError): Cell => {
    if (/cell range not allowed/i.test(e.message)) gap ??= RANGE_MATHS;
    if (/criterion/i.test(e.message)) gap ??= unsupported('this test');
    if (/cannot be less than 1/i.test(e.message) && indexed) gap ??= WHOLE_LINE;
    return { error: CODES[e.value] ?? e.value };
  };
  const toCell = (v: unknown): Cell =>
    v instanceof DetailedCellError ? toError(v)
    : v === undefined ? null
    : typeof v === 'string' ? tidyNumberText(v)
    : (v as Cell);

  // Sheets shows a sum of dates as a date and a time multiplied by 24 as a number, and some functions give back a day.
  const TYPES: Record<string, When> = { NUMBER_DATE: 'date', NUMBER_TIME: 'time', NUMBER_DATETIME: 'datetime' };
  const whenOf = (formula: string): When | 'none' | undefined => {
    const list = calls(formula), first = list[0];
    let depth = 0;
    const outer = tokenize(formula).filter((t) => { if (t.text === '(') depth++; const here = depth === 0; if (t.text === ')') depth--; return here && t.type !== 'space'; });
    const typeOf = (part: string): When | undefined => {
      const spare = { sheet, col: resultCol + 2, row: firstRow - 1 };
      try { hf.setCellContents(spare, [[complete(`=${part}`)]]); return TYPES[hf.getCellValueDetailedType(spare)]; }
      catch { return undefined; } finally { hf.setCellContents(spare, [[null]]); }
    };
    if (outer.some((t) => /^[*/^]$/.test(t.text))) {
      // In =B2 - C2 / 24 the part that is not multiplied or divided is still a time.
      const terms: string[] = [''];
      let level = 0;
      for (const t of tokenize(formula).slice(1)) {
        if (t.text === '(') level++; else if (t.text === ')') level--;
        if (level === 0 && t.type === 'op' && /^[-+]$/.test(t.text)) terms.push(''); else terms[terms.length - 1] += t.text;
      }
      const kinds = terms.filter((t) => t.trim() && !/[*/^]/.test(t.replace(/\(.*\)/, ''))).map(typeOf).filter((k) => k !== undefined);
      return kinds.length === 1 ? kinds[0] : 'none';
    }
    if (first && outer.length === 2) {
      if (/^(MROUND|CEILING|FLOOR|MAX|MIN|ROUND)$/.test(first.name) && first.args[0]) {
        const part = first.args[0].map((t) => t.text).join('');
        return whenOf(`=${part}`) ?? typeOf(part);
      }
    }
    return undefined;
  };
  // calculateFormula throws on a formula that is only half typed.
  const isOneValue = (text: string) => { try { return !Array.isArray(hf.calculateFormula(text, sheet)); } catch { return false; } };
  const isSorted: IsSorted = (range, by) => {
    const rect = parseRef(range.replaceAll('$', '').toUpperCase(), resultCol + 1, lastRow);
    if (!rect) return false;
    const line = by === 'column' ? Array.from({ length: Math.min(rect.r2, lastRow - 1) - rect.r1 + 1 }, (_, i) => [rect.c1, rect.r1 + i]) : Array.from({ length: rect.c2 - rect.c1 + 1 }, (_, i) => [rect.c1 + i, rect.r1]);
    const values = line.map(([c, r]) => (r === 0 ? data.headers[c!] : data.rows[r! - 1]?.[c!]) ?? null).filter((v) => v !== null).map((v) => (isFormatted(v) ? v.v : v));
    return values.every((v, i) => !isError(v) && (i === 0 || (typeof v === typeof values[0] && (typeof v === 'string' ? (values[i - 1] as string).localeCompare(v, 'en') <= 0 : (values[i - 1] as number) <= (v as number)))));
  };
  return {
    run(formula, one = false) {
      const refused = refusal(formula, isSorted);
      if (refused) return { cells: null, refused };
      gap = null;
      const list = calls(formula), top = { sheet, col: resultCol, row: firstRow - 1 };
      const spill = list.some((c) => FILLS.has(c.name)) && !ONE_VALUE.has(list[0]!.name);
      indexed = list.some((c) => c.name === 'INDEX');
      for (let r = firstRow - 1; r < lastRow; r++) hf.setCellContents({ sheet, col: resultCol, row: r }, [[null]]);
      const text = complete(formula);
      let cells: Cell[];
      if (!spill && !one) cells = this.fill(text);
      else {
        try { hf.setCellContents(top, [[text]]); } catch { return { cells: [{ error: '#ERROR!' }], how: 'one', refused: null }; }
        const read = (r: number, c = 0) => toCell(hf.getCellValue({ sheet, col: resultCol + c, row: top.row + r }));
        cells = Array.from({ length: spill ? LONGEST : 1 }, (_, r) => read(r));
        const blank = (v: Cell | undefined) => v === null || v === '' || v === undefined;
        const wide = spill && cells.some((_, r) => !blank(read(r, 1)));
        // Where FILTER finds nothing, the engine puts its one #N/A in every cell it had set aside. Sheets shows it once.
        if (spill && isOneValue(text)) cells.length = 1;
        while (cells.length > 1 && blank(cells.at(-1))) cells.pop();
        if (wide || cells.length > lastRow - firstRow + 1) gap ??= NO_ROOM;
      }
      const kind = whenOf(formula);
      const shown = cells.map((v, r): Cell => {
        const at = { ...top, row: top.row + r };
        const when = typeof v === 'number' ? (kind ?? TYPES[hf.getCellValueDetailedType(at)]) : undefined;
        const f = when && kind !== 'none' ? showWhen(v as number, when as When) : null;
        return f ? { v: v as number, f } : v;
      });
      if (spill || one) hf.setCellContents(top, [[null]]);
      return gap ? { cells: null, refused: gap } : { cells: shown, how: spill ? 'spill' : one ? 'one' : 'fill', refused: null };
    },
    fill(formula) {
      const top = { sheet, col: resultCol, row: firstRow - 1 };
      try {
        hf.setCellContents(top, [[pinDay(formula, data.today)]]);
        hf.copy({ start: top, end: top });
        for (let r = firstRow; r < lastRow; r++) hf.paste({ sheet, col: resultCol, row: r });
      } catch {
        // HyperFormula throws on some malformed input instead of returning an error value.
        return Array.from({ length: lastRow - firstRow + 1 }, () => ({ error: '#ERROR!' }));
      }
      const out: Cell[] = [];
      for (let r = firstRow - 1; r < lastRow; r++) out.push(toCell(hf.getCellValue({ sheet, col: resultCol, row: r })));
      return out;
    },
    calc(formula, at, fillRows, rows, cols, fillCols = 1) {
      const top = { sheet, col: at.col, row: at.row };
      try {
        hf.setCellContents(top, [[pinDay(formula, data.today)]]);
        if (fillRows > 1 || fillCols > 1) {
          hf.copy({ start: top, end: top });
          for (let c = 1; c < fillCols; c++) hf.paste({ sheet, col: at.col + c, row: at.row });
          for (let r = 1; r < fillRows; r++) hf.paste({ sheet, col: at.col, row: at.row + r });
        }
        return Array.from({ length: rows }, (_, r) =>
          Array.from({ length: cols }, (_c, c) => toCell(hf.getCellValue({ sheet, col: at.col + c, row: at.row + r }))));
      } catch {
        return Array.from({ length: rows }, () => Array.from({ length: cols }, () => ({ error: '#ERROR!' })));
      } finally {
        for (let r = 0; r < fillRows; r++) hf.setCellContents({ sheet, col: at.col, row: at.row + r }, [[null]]);
        for (let c = 1; c < fillCols; c++) hf.setCellContents({ sheet, col: at.col + c, row: at.row }, [[null]]);
      }
    },
  };
}
