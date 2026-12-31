// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// What the sheet refuses to run. HyperFormula lacks some Google Sheets functions and gives a different
// answer for some others, without an error. A wrong value that looks right is worse than none, so a function
// runs only if it is on the RUNS list, and everything else gets a plain message in place of a result.

import { tokenize, type Token } from '../tokenizer.ts';

/** Functions whose stated results on the site's pages come out right in this engine. tests/unit/live-sheets.test.ts checks the evidence. */
export const RUNS: ReadonlySet<string> = new Set((
  'ABS AND ARRAYFORMULA AVERAGE CEILING CEILING.MATH CEILING.PRECISE CHAR CHOOSE CLEAN COLUMN COLUMNS CONCAT CONCATENATE CONVERT COUNT COUNTA COUNTIF ' +
  'COUNTIFS DATE DATEDIF DAY DAYS EDATE EOMONTH EXACT FALSE FILTER FIND FLOOR FLOOR.MATH FLOOR.PRECISE HLOOKUP HOUR HYPERLINK IF IFERROR IFNA IFS INDEX INT ' +
  'ISBLANK ISEVEN ISNUMBER ISOWEEKNUM ISTEXT LEFT LEN LOOKUP LOWER MATCH MAX MID MIN MINUTE MOD MONTH MROUND NETWORKDAYS NETWORKDAYS.INTL NOT OR PRODUCT ' +
  'PROPER RIGHT ROUND ROUNDDOWN ROUNDUP ROW ROWS SEARCH SECOND SEQUENCE SQRT SUBSTITUTE SUBTOTAL SUM SUMIF SUMIFS SUMPRODUCT SUMSQ SWITCH TEXT TEXTJOIN TIME ' +
  'TIMEVALUE TRIM TRUE TRUNC UNIQUE UPPER VALUE VLOOKUP WEEKDAY WEEKNUM WORKDAY WORKDAY.INTL YEAR YEARFRAC'
).split(' '));

/** Google Sheets function names that are not in RUNS. A name on neither list is a typing mistake, and Sheets shows #NAME? for it too. */
const OTHER: ReadonlySet<string> = new Set((
  'SHEET SHEETS ACCRINT ACCRINTM ACOS ACOSH ACOT ACOTH ADD ADDRESS AMORLINC ARABIC ARRAYFORMULA ARRAY_CONSTRAIN ASC ASIN ASINH ATAN ATAN2 ATANH AVEDEV ' +
  'AVERAGE.WEIGHTED AVERAGEA AVERAGEIF AVERAGEIFS BASE BETA.DIST BETA.INV BETADIST BETAINV BIN2DEC BIN2HEX BIN2OCT BINOM.DIST BINOM.INV BINOMDIST ' +
  'BITAND BITLSHIFT BITOR BITRSHIFT BITXOR BYCOL BYROW CEILING CELL CHIDIST CHIINV CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST ' +
  'CHITEST CHOOSE CHOOSECOLS CHOOSEROWS CODE COLUMN COLUMNS COMBIN COMBINA COMPLEX CONCAT CONFIDENCE CONFIDENCE.NORM CONFIDENCE.T CORREL COS COSH ' +
  'COT COTH COUNTBLANK COUNTUNIQUE COUNTUNIQUEIFS COUPDAYBS COUPDAYS COUPDAYSNC COUPNCD COUPNUM COUPPCD COVAR COVARIANCE.P COVARIANCE.S CRITBINOM ' +
  'CSC CSCH CUMIPMT CUMPRINC DATE DATEDIF DATEVALUE DAVERAGE DAY DAYS DAYS360 DB DCOUNT DCOUNTA DDB DEC2BIN DEC2HEX DEC2OCT DECIMAL DEGREES DELTA ' +
  'DETECTLANGUAGE DEVSQ DGET DISC DIVIDE DMAX DMIN DOLLAR DOLLARDE DOLLARFR DPRODUCT DSTDEV DSTDEVP DSUM DURATION DVAR DVARP EDATE EFFECT ENCODEURL ' +
  'EOMONTH EPOCHTODATE EQ ERF ERF.PRECISE ERFC ERFC.PRECISE ERROR.TYPE EVEN EXP EXPON.DIST EXPONDIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FACT ' +
  'FACTDOUBLE FDIST FILTER FIND FINDB FINV FISHER FISHERINV FIXED FLATTEN FLOOR FORECAST FORECAST.LINEAR FORMULATEXT FREQUENCY FTEST FV FVSCHEDULE ' +
  'GAMMA GAMMA.DIST GAMMA.INV GAMMADIST GAMMAINV GAMMALN GAMMALN.PRECISE GAUSS GCD GEOMEAN GESTEP GETPIVOTDATA GOOGLEFINANCE GOOGLETRANSLATE GROWTH ' +
  'GT GTE HARMEAN HEX2BIN HEX2DEC HEX2OCT HLOOKUP HOUR HSTACK HYPERLINK HYPGEOM.DIST HYPGEOMDIST IMABS IMAGE IMAGINARY IMARGUMENT IMCONJUGATE IMCOS ' +
  'IMCOSH IMCOT IMCOTH IMCSC IMCSCH IMDIV IMEXP IMLN IMLOG IMLOG10 IMLOG2 IMPORTDATA IMPORTFEED IMPORTHTML IMPORTRANGE IMPORTXML IMPOWER IMPRODUCT ' +
  'IMREAL IMSEC IMSECH IMSIN IMSINH IMSQRT IMSUB IMSUM IMTAN IMTANH INDEX INDIRECT INT INTERCEPT INTRATE IPMT IRR ISBETWEEN ISDATE ISEMAIL ISERR ' +
  'ISERROR ISFORMULA ISLOGICAL ISNA ISNONTEXT ISO.CEILING ISODD ISOWEEKNUM ISPMT ISREF ISURL JOIN KURT LAMBDA LARGE LCM LEFTB LENB LET LINEST LN LOG ' +
  'LOG10 LOGEST LOGINV LOGNORM.DIST LOGNORM.INV LOGNORMDIST LOOKUP LT LTE MAKEARRAY MAP MARGINOFERROR MATCH MAXA MAXIFS MDETERM MDURATION MEDIAN MIDB ' +
  'MINA MINIFS MINUS MINUTE MINVERSE MIRR MMULT MOD MODE MODE.MULT MODE.SNGL MONTH MULTINOMIAL MULTIPLY MUNIT N NA NE NEGBINOM.DIST NEGBINOMDIST ' +
  'NETWORKDAYS NETWORKDAYS.INTL NOMINAL NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NORMDIST NORMINV NORMSDIST NORMSINV NOW NPER NPV OCT2BIN OCT2DEC ' +
  'OCT2HEX ODD OFFSET PDURATION PEARSON PERCENTILE PERCENTILE.EXC PERCENTILE.INC PERCENTRANK PERCENTRANK.EXC PERCENTRANK.INC PERMUT PERMUTATIONA PHI ' +
  'PI PMT POISSON POISSON.DIST POW POWER PPMT PRICE PRICEDISC PRICEMAT PROB PV QUARTILE QUARTILE.EXC QUARTILE.INC QUERY QUOTIENT RADIANS RAND ' +
  'RANDARRAY RANDBETWEEN RANK RANK.AVG RANK.EQ RATE RECEIVED REDUCE REGEXEXTRACT REGEXMATCH REGEXREPLACE REPLACE REPLACEB REPT RIGHTB ROMAN ROW ROWS ' +
  'RRI RSQ SCAN SEARCH SEARCHB SEC SECH SECOND SEQUENCE SERIESSUM SIGN SIN SINH SKEW SKEW.P SLN SLOPE SMALL SORT SORTN SPARKLINE SPLIT SQRTPI ' +
  'STANDARDIZE STDEV STDEV.P STDEV.S STDEVA STDEVP STDEVPA STEYX SUBTOTAL SUMPRODUCT SUMX2MY2 SUMX2PY2 SUMXMY2 SYD T T.DIST T.DIST.2T T.DIST.RT ' +
  'T.INV T.INV.2T T.TEST TAN TANH TBILLEQ TBILLPRICE TBILLYIELD TDIST TEXT TEXTJOIN TIME TIMEVALUE TINV TOCOL TODAY TOROW TO_DATE TO_DOLLARS ' +
  'TO_PERCENT TO_PURE_NUMBER TO_TEXT TRANSPOSE TREND TRIMMEAN TTEST TYPE UMINUS UNARY_PERCENT UNICHAR UNICODE UNIQUE UPLUS VALUE VAR VAR.P VAR.S ' +
  'VARA VARP VARPA VDB VLOOKUP VSTACK WEEKDAY WEEKNUM WEIBULL WEIBULL.DIST WORKDAY WORKDAY.INTL WRAPCOLS WRAPROWS XIRR XLOOKUP XMATCH XNPV XOR YEAR ' +
  'YEARFRAC YIELD YIELDDISC YIELDMAT Z.TEST ZTEST'
).split(' '));

interface Call { name: string; args: Token[][] }

/** Every function call in the formula with its arguments. Commas inside brackets or braces belong to the inner call. */
export function calls(src: string): Call[] {
  const out: Call[] = [];
  const open: (Call | null)[] = [];
  let name = '';
  for (const t of tokenize(src)) {
    const top = open.at(-1);
    if (t.text === ')' || t.text === '}') { open.pop(); if (top && top.args.length === 1 && !top.args[0]!.length) top.args = []; }
    for (const c of open) if (c && !(c === open.at(-1) && t.type === 'sep') && t.type !== 'space') c.args.at(-1)!.push(t);
    if (t.type === 'func') name = t.text.toUpperCase();
    else if (t.text === '(') {
      const c = name ? { name, args: [[]] } : null;
      open.push(c);
      if (c) out.push(c);
      name = '';
    } else if (t.text === '{') open.push(null);
    else if (t.type === 'sep') open.at(-1)?.args.push([]);
  }
  return out;
}

const NOT_HERE = 'Try it in Google Sheets.';
const text = (tokens: Token[]) => tokens.map((t) => t.text).join('');
const PLAIN_RANGE = /^\$?[A-Z]+\$?\d+:\$?[A-Z]+\$?\d*$/i;

const ONE_COLUMN = /^\$?([A-Z]+)\$?\d+:\$?\1\$?\d*$/i;

/** True when the cells of a range's first column (or row) go up from first to last, as a lookup without an exact match needs. */
export type IsSorted = (range: string, by: 'column' | 'row') => boolean;

/** Why the sheet will not run this formula, or null when it will. */
export function refusal(formula: string, isSorted: IsSorted = () => true): string | null {
  if (!formula.trim().startsWith('=')) return null;
  // Programs disagree on which ^ goes first, and Google's pages do not say.
  if (/\^[^()^,;=<>&*\/]+\^/.test(tokenize(formula).filter((t) => t.type !== 'string').map((t) => t.text).join(''))) return 'This sheet needs brackets here, because ^ is used twice in a row.';
  const list = calls(formula), inArray = list.some((c) => /^(ARRAYFORMULA|FILTER|SUMPRODUCT|UNIQUE)$/.test(c.name));
  for (const { name, args } of list) {
    if (!RUNS.has(name) && OTHER.has(name)) return `This sheet does not support ${name}. ${NOT_HERE}`;
    const arg = (i: number) => (args[i] ? text(args[i]) : '');
    if (name === 'IF' && args.length === 2) return 'This sheet needs a third value in IF, for when the test is FALSE.';
    if (/^(CEILING|FLOOR)\.MATH$/.test(name) && args.length > 2 && !/^-?\d+$/.test(arg(2))) return `This sheet needs a number such as 1 as the last value in ${name}.`;
    // A list goes down the last column, so it can be only one column wide.
    if (name === 'FILTER' || name === 'UNIQUE') {
      if (PLAIN_RANGE.test(arg(0)) ? !ONE_COLUMN.test(arg(0)) : name === 'FILTER') return NO_ROOM;
      if (name === 'UNIQUE' && args.length > 1) return unsupported('UNIQUE with more than one value');
    }
    // Inside an array formula Sheets gives one number for each column of the range. This engine gives one.
    if (name === 'COLUMN' && inArray && args.length && !ONE_COLUMN.test(arg(0)) && PLAIN_RANGE.test(arg(0))) return unsupported('COLUMN with a range of several columns');
    if (name === 'SEQUENCE' && (args.some((_, i) => !/^-?\d+(\.\d+)?$/.test(arg(i))) || (args.length > 1 && arg(1) !== '1'))) return unsupported('SEQUENCE like this');
    if (name === 'INDEX' && args.slice(1).some((_, i) => /^0?$/.test(arg(i + 1)))) return WHOLE_LINE;
    // Where the rows to search are not in order, Sheets and this engine can stop at different ones.
    const [at, loose, by] = name === 'VLOOKUP' || name === 'HLOOKUP' ? [1, args.length === 3 || !/^(FALSE|0)$/i.test(arg(3)), name === 'VLOOKUP' ? 'column' : 'row'] as const
      : name === 'LOOKUP' ? [1, args.length > 1, 'column'] as const
      : name === 'MATCH' ? [1, args.length === 2 || arg(2) !== '0', null] as const : [0, false, null] as const;
    if (loose && args.length > 1) {
      const range = arg(at);
      const way = by ?? (ONE_COLUMN.test(range) ? 'column' : 'row');
      const ok = PLAIN_RANGE.test(range) && (name !== 'MATCH' || args.length === 2 || arg(2) === '1' || arg(2) === '-1') && (arg(2) === '-1' && name === 'MATCH' || isSorted(range, way));
      if (!ok) return name === 'LOOKUP' ? `LOOKUP needs ${range} in order, smallest first.` : `This sheet needs ${name === 'MATCH' ? '0' : 'FALSE'} as the last value in ${name} here, because ${range} is not in order.`;
      if (name === 'LOOKUP' && args.length === 3 && !PLAIN_RANGE.test(arg(2))) return `This sheet cannot run LOOKUP this way. ${NOT_HERE}`;
    }
  }
  return null;
}

/** For a formula that uses a range where one value belongs, such as =B2:B9*2. Sheets has rules for this that the engine does not follow. */
export const RANGE_MATHS = `This sheet cannot use a whole range as one value. ${NOT_HERE}`;
export const NO_ROOM = `The result does not fit in this sheet's last column. ${NOT_HERE}`;
export const WHOLE_LINE = `This sheet does not support 0 in INDEX for a whole row or column. ${NOT_HERE}`;
export const unsupported = (what: string) => `This sheet does not support ${what}. ${NOT_HERE}`;

/** A range that runs to the end of the column stops here. A new Google sheet has 1000 rows. */
const LAST = 1000;

/** The same call in a form the engine gets right. */
function rewrite(name: string, a: string[]): string {
  const call = (n: string, args: string[]) => `${n}(${args.join(',')})`;
  // The engine has functions of its own that Sheets does not, so a name on neither list must stay unknown.
  if (!RUNS.has(name)) return call(`${name}_`, a);
  const bare = a.map((x) => x.trim());
  switch (name) {
    case 'CEILING': case 'FLOOR': return call(name, a.length === 1 ? [a[0]!, '1'] : a);
    case 'CEILING.MATH': case 'FLOOR.MATH': return call(name, a.length === 3 ? [a[0]!, a[1]!, Number(bare[2]) ? '1' : '0'] : a);
    case 'IFERROR': return call(name, a.length === 1 ? [a[0]!, ''] : a);
    case 'UNIQUE': return call('ONLYUNIQUE', a);
    case 'CONCAT': return call(a.length === 2 ? 'CONCATENATE' : 'NA', a.length === 2 ? a : []);
    case 'WEEKNUM': return bare[1] === '21' ? call('ISOWEEKNUM', [a[0]!]) : call(name, a);
    case 'SUMPRODUCT': return call(name, a.map((x) => (PLAIN_RANGE.test(x.trim()) ? x : `ARRAYFORMULA(${x})`)));
    case 'SUBSTITUTE': return a.length < 3 ? call(name, a) : `IF(LEN(${a[1]})=0,(${a[0]})&"",${call(name, a)})`;
    // A label cell with nothing in it shows the address. A label of "" shows nothing.
    case 'HYPERLINK': return a.length === 2 ? `IF(ISBLANK(${a[1]}),${a[0]},${a[1]})` : a.length === 1 ? `(${a[0]})` : call(name, a);
    case 'EDATE': case 'EOMONTH': return call(name, a.length === 2 ? [a[0]!, `TRUNC(${a[1]})`] : a);
    // VALUE and EDATE set the type of the result: a plain number, and a date.
    case 'TIMEVALUE': return `VALUE(${call(name, a)})`;
    case 'WORKDAY': case 'WORKDAY.INTL': return `EDATE(${call(name, a)},0)`;
    // The engine miscounts when only one end of the range has a dollar sign.
    case 'ROWS': case 'COLUMNS': {
      const m = /^(\$?[A-Z]+\$?\d+):(\$?[A-Z]+\$?\d+)$/i.exec(bare[0] ?? '');
      return m && a.length === 1 ? `(ABS(${name.slice(0, -1)}(${m[2]})-${name.slice(0, -1)}(${m[1]}))+1)` : call(name, a);
    }
    case 'LOOKUP': {
      const m = /^(\$?[A-Z]+)(\$?\d+):(\$?[A-Z]+)(\$?\d+)$/i.exec(bare[1] ?? '');
      if (!m || a.length < 2) return call(name, a);
      const from = `${m[1]}${m[2]}:${m[1]}${m[4]}`;
      return `INDEX(${a[2] ?? `${m[3]}${m[2]}:${m[3]}${m[4]}`},MATCH(${a[0]},${from},1))`;
    }
    default: return call(name, a);
  }
}

/**
 * The formula written out for the engine. Sheets adds missing closing brackets, lets a range run to the end of the column,
 * as in A2:A, and reads 0000011 as 11. A few functions are swapped for a form the engine gets right.
 */
export function complete(formula: string): string {
  if (!formula.trim().startsWith('=')) return formula;
  const tokens = tokenize(formula);
  let i = 0;
  const plain = (t: Token) => (t.type === 'ref' && /\d:\$?[A-Za-z]+$/.test(t.text) ? `${t.text}$${LAST}` : t.type === 'number' ? t.text.replace(/^0+(?=\d)/, '') : t.text);
  const until = (ends: string[]): string => {
    let out = '';
    while (i < tokens.length && !ends.includes(tokens[i]!.text)) {
      const t = tokens[i++]!;
      if (t.type === 'func') {
        while (tokens[i]!.type === 'space') i++;
        i++; // (
        const args = [until([',', ')'])];
        while (tokens[i]?.text === ',') { i++; args.push(until([',', ')'])); }
        i++; // ), or the end
        out += rewrite(t.text.toUpperCase(), args.length === 1 && !args[0]!.trim() ? [] : args);
      } else if (t.text === '(') { out += `(${until([')'])})`; i++; }
      else if (t.text === '{') { out += `{${until(['}'])}}`; i++; }
      else out += plain(t);
    }
    return out;
  };
  let out = '';
  // A stray closing bracket is a mistake in Sheets too, so it stays.
  while (i < tokens.length) { out += until([')', '}']); if (i < tokens.length) out += tokens[i++]!.text; }
  return out;
}
