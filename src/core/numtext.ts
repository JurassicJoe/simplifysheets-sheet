// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// Shim: HyperFormula turns a number into text with JavaScript's String(), so
// ="x" & 26.4 * 1 can give "x26.400000000000002". Sheets keeps 15 significant digits,
// so a decimal with more than 15 is cut to 15. Text that JavaScript would not have
// written itself, such as a longer number typed by the learner, is left alone.

const LONG_DECIMAL = /\d+\.\d+/g;

export function tidyNumberText(s: string): string {
  return s.replace(LONG_DECIMAL, (m) => {
    const digits = m.replace('.', '').replace(/^0+/, '').length;
    return digits > 15 && String(Number(m)) === m ? String(Number(Number(m).toPrecision(15))) : m;
  });
}
