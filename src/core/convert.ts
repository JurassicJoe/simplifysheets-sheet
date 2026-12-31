// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// CONVERT for the units the site's page uses, plus a few close neighbours.
// HyperFormula 3.5.0 has no CONVERT, so the engine registers this as a custom
// function. Factors come from the unit definitions (1 ft = 0.3048 m exactly,
// 1 lbm = 0.45359237 kg exactly). Far from Sheets' full unit list, and not verified
// against Google Sheets.

export type Category = 'length' | 'mass' | 'temperature';

interface UnitDef {
  category: Category;
  /** Size in the category's base unit (metre, gram). Unused for temperature. */
  factor: number;
  /** Can take a metric prefix such as k, c or m. */
  prefixable: boolean;
}

// A Map, because a plain object also answers to built-in names such as "constructor".
const UNITS = new Map<string, UnitDef>(Object.entries<UnitDef>({
  m: { category: 'length', factor: 1, prefixable: true },
  in: { category: 'length', factor: 0.0254, prefixable: false },
  ft: { category: 'length', factor: 0.3048, prefixable: false },
  yd: { category: 'length', factor: 0.9144, prefixable: false },
  mi: { category: 'length', factor: 1609.344, prefixable: false },
  g: { category: 'mass', factor: 1, prefixable: true },
  lbm: { category: 'mass', factor: 453.59237, prefixable: false },
  ozm: { category: 'mass', factor: 28.349523125, prefixable: false },
  C: { category: 'temperature', factor: 1, prefixable: false },
  F: { category: 'temperature', factor: 1, prefixable: false },
  K: { category: 'temperature', factor: 1, prefixable: false },
}));
// Only codes on Google's list count. It has no "lb", and its "oz" is a fluid ounce.

// Case matters: "m" is milli, "M" is mega.
const PREFIXES: Record<string, number> = {
  G: 1e9, M: 1e6, k: 1e3, h: 1e2, da: 1e1, d: 1e-1, c: 1e-2, m: 1e-3, u: 1e-6, n: 1e-9,
};

export interface ResolvedUnit {
  category: Category;
  factor: number;
  base: string;
}

/** Look up a unit code exactly as typed. Returns null for an unknown code. */
export function resolveUnit(code: string): ResolvedUnit | null {
  const direct = UNITS.get(code);
  if (direct) return { category: direct.category, factor: direct.factor, base: code };
  for (const [p, mult] of Object.entries(PREFIXES)) {
    if (!code.startsWith(p)) continue;
    const base = code.slice(p.length);
    const def = UNITS.get(base);
    if (def?.prefixable) return { category: def.category, factor: def.factor * mult, base };
  }
  return null;
}

const toCelsius = (v: number, u: string) => (u === 'F' ? ((v - 32) * 5) / 9 : u === 'K' ? v - 273.15 : v);
const fromCelsius = (v: number, u: string) => (u === 'F' ? (v * 9) / 5 + 32 : u === 'K' ? v + 273.15 : v);

export type ConvertResult = number | { error: '#N/A' };

/**
 * Convert value from one unit to another. Unknown codes and units from
 * different categories give #N/A. The caller handles text that is not a
 * number (#VALUE!) before calling this.
 */
export function convertUnits(value: number, from: string, to: string): ConvertResult {
  const a = resolveUnit(from);
  const b = resolveUnit(to);
  if (!a || !b || a.category !== b.category) return { error: '#N/A' };
  if (a.category === 'temperature') return tidy(fromCelsius(toCelsius(value, a.base), b.base));
  if (a.factor === b.factor) return value;
  return tidy((value * a.factor) / b.factor);
}

// Keep 15 significant digits, as spreadsheets do, so 6 ft shows 1.8288 m and not
// 1.8288000000000002 when the result is joined to text.
function tidy(n: number): number {
  return Number(n.toPrecision(15));
}
