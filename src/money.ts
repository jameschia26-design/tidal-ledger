/* Money is stored and computed as a whole number of cents. Every conversion
 * between a decimal amount and cents happens here, rounding half up once on the
 * decimal value, so no screen, report or posting accumulates float drift.
 * A stored value is always written back as a decimal with at most two places.
 *
 * ponytail: decimal half-up is read from the number's shortest decimal text
 * (toString), not a binary epsilon, because that text is what the operator typed.
 * If sub-cent rates or currencies with more places arrive, give the helper an
 * explicit scale argument instead of widening the rounding window. */

/** Round a decimal amount half up (away from zero on a half cent) to whole cents. */
export function toCents(n: number): number {
  if (!Number.isFinite(n)) throw new RangeError(`Amount ${n} is not a finite number.`);
  // toFixed(6) lands the binary residue on the typed decimal before rounding:
  // 2.675 * 100 is 267.49999999999997 and must still round up to 268.
  const cents = Number((Math.abs(n) * 100).toFixed(6));
  const whole = Math.round(cents);
  return n < 0 ? -whole : whole;
}

/** A whole number of cents as the decimal amount stored in JSON. */
export const fromCents = (cents: number): number => cents / 100;

/** Add two whole-cent amounts. */
export const addCents = (a: number, b: number): number => a + b;

/** A decimal amount rounded to whole cents, for a value about to be stored. */
export const roundMoney = (n: number): number => fromCents(toCents(n));

/** Total of decimal amounts, as a whole number of cents. */
export const sumCents = (amounts: number[]): number =>
  amounts.reduce((total, n) => total + toCents(n), 0);

/** Whole cents times a percentage rate, rounded half up to whole cents. */
export const mulRate = (cents: number, percent: number): number => {
  if (!Number.isFinite(percent)) throw new RangeError(`Rate ${percent} is not a finite number.`);
  const exact = Math.abs(cents) * percent / 100;
  const whole = Math.round(Number(exact.toFixed(6)));
  return cents < 0 ? -whole : whole;
};
