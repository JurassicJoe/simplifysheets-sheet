// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// Google Sheets behaviour that HyperFormula 3.5.0 lacks or gets wrong, as plain functions. engine.ts registers them.
// Each follows Google's own help page for the function. `null` means "not one this file handles", and the sheet then says so.

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const EPOCH = Date.UTC(1899, 11, 30);
const two = (n: number) => String(n).padStart(2, '0');

/** Date and time parts of a Sheets date number. Seconds are rounded, because a time is a fraction of a day. */
export function dateParts(serial: number) {
  const t = new Date(EPOCH + Math.round(serial * 86400) * 1000);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), day: t.getUTCDay(), h: t.getUTCHours(), min: t.getUTCMinutes(), s: t.getUTCSeconds() };
}

export type When = 'date' | 'time' | 'datetime';
/** A date or time as Sheets shows it in a cell with no format set, for a US file. A time past midnight starts again at 0:00. */
export function showWhen(v: number, kind: When): string | null {
  if (v < 0) return null;
  const { y, m, d, h, min, s } = dateParts(v);
  const day = `${m}/${d}/${y}`;
  if (kind === 'date') return day;
  if (kind === 'time') return `${h % 12 || 12}:${two(min)}${s ? `:${two(s)}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
  return `${day} ${h}:${two(min)}:${two(s)}`;
}

/** ISO week: weeks start on Monday, and week 1 holds the year's first Thursday. */
export function isoWeek(serial: number): number {
  const day = Math.floor(serial);
  const thursday = day - ((day + 5) % 7) + 3;
  const jan1 = Math.round((Date.UTC(dateParts(thursday).y, 0, 1) - EPOCH) / 864e5);
  return Math.floor((thursday - jan1) / 7) + 1;
}

/** Rounds a half away from zero, using the digits a person sees: 12.305 to two places is 12.31. */
function fixed(n: number, places: number): string {
  const [a, b = '0'] = String(Number(n.toPrecision(15))).split('e');
  return Number(`${Math.round(Number(`${a}e${Number(b) + places}`))}e-${places}`).toFixed(places);
}

/** TEXT(number, format) for the patterns below. Any other pattern gives null. */
export function formatText(v: number, format: string): string | null {
  const num = /^(\$?)(#,##0|#,###|0+|#)(?:\.(0+))?(%?)$/.exec(format);
  if (num) {
    const [, money = '', whole = '', dec = '', pct = ''] = num;
    const [i = '', f] = fixed(Math.abs(v) * (pct ? 100 : 1), dec.length).split('.');
    let int = whole.startsWith('0') ? i.padStart(whole.length, '0') : i === '0' && !whole.endsWith('0') ? '' : i;
    if (whole.includes(',')) int = int.replace(/\B(?=(\d{3})+$)/g, ',');
    const text = `${int}${f ? `.${f}` : ''}`;
    return `${v < 0 && /[1-9]/.test(text) ? '-' : ''}${money}${text}${pct}`;
  }
  if (v < 0 || !/^(?:d{1,4}|m{1,4}|yyyy|yy|h{1,2}|s{1,2}|am\/pm|[ ,:/.-])+$/i.test(format)) return null;
  const { y, m, d, day, h, min, s } = dateParts(v);
  const parts = format.match(/d+|m+|y+|h+|s+|am\/pm|[ ,:/.-]/gi)!;
  const twelve = parts.some((p) => /^am/i.test(p));
  const letters = parts.map((p) => p[0]!.toLowerCase()).filter((c) => /[a-z]/.test(c));
  let at = -1;
  return parts.map((p) => {
    const c = p[0]!.toLowerCase(), n = p.length;
    if (!/[a-z]/.test(c)) return p;
    at++;
    if (c === 'a') return h < 12 ? 'AM' : 'PM';
    if (c === 'd') return n > 3 ? DAYS[day]! : n > 2 ? DAYS[day]!.slice(0, 3) : n > 1 ? two(d) : String(d);
    if (c === 'y') return n > 2 ? String(y) : two(y % 100);
    if (c === 'h') { const x = twelve ? h % 12 || 12 : h; return n > 1 ? two(x) : String(x); }
    if (c === 's') return n > 1 ? two(s) : String(s);
    // m is minutes straight after hours or before seconds, and months anywhere else.
    if (letters[at - 1] === 'h' || letters[at + 1] === 's') return n > 1 ? two(min) : String(min);
    return n > 3 ? MONTHS[m - 1]! : n > 2 ? MONTHS[m - 1]!.slice(0, 3) : n > 1 ? two(m) : String(m);
  }).join('');
}

/** A number written with a dollar sign, thousands commas or a percent sign. Null for anything else. */
export function moneyNumber(text: string): number | null {
  const m = /^([-+]?)(\$?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d*)?(%?)$/.exec(text.trim());
  if (!m || (m[2] && m[5])) return null;
  return Number(`${m[1]}${m[3]!.replaceAll(',', '')}${m[4] ?? ''}`) / (m[5] ? 100 : 1);
}

/** Codes on Google's CONVERT list that core/convert.ts does not have, by what they measure. */
const MISSING_UNITS: Record<string, string> = {
  mass: 'u grain cwt uk_cwt uk_ton slug sg stone ton', length: 'ang Picapt pica survey_mi Nmi ell parsec pc ly', time: 'day d yr hr min mn sec s',
  pressure: 'Pa p atm at mmHg psi Torr', force: 'dyn pond N lbf', energy: 'BTU HPh Wh c cal eV ev e J flb', power: 'h HP PS W w', magnetism: 'T ga',
  temperature: 'Rank Reau', volume: 'tsp tbs tspm oz cup pt us_pt uk_pt qt uk_qt gal uk_gal l lt L', area: 'ar Morgen acre us_acre uk_acre ha',
  information: 'bit byte', speed: 'mph kn admkn m/h m/s',
};
/** What a unit code measures, when Google lists it and this sheet does not have it. */
export function missingUnit(code: string): string | null {
  const plain = code.replace(/\^[23]$/, '');
  if (plain !== code && /^[a-zA-Z_]+$/.test(plain)) return code.endsWith('2') ? 'area' : 'volume';
  for (const [kind, list] of Object.entries(MISSING_UNITS)) {
    const codes = list.split(' ');
    if (codes.includes(code)) return kind;
    if (codes.some((c) => /^(Pa|N|J|W|T|l|L|bit|byte|sec|s|cal|eV|Wh|ar|pc)$/.test(c) && /^(Y|Z|E|P|T|G|M|k|h|da|e|d|c|m|u|n|p|f|a|z|y|ki|Mi|Gi|Ti)$/.test(code.slice(0, -c.length)) && code.endsWith(c))) return kind;
  }
  return null;
}
