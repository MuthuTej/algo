/** Numeric helpers — options prices tick in 0.05, floats need care. */

/** Tolerance for float comparisons on prices. */
export const PRICE_EPSILON = 1e-9;

/** Round to 2 decimals for display/journaling. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Round down to the instrument tick size (default 0.05). */
export function floorToTick(price: number, tick = 0.05): number {
  return Math.round(Math.floor(price / tick + PRICE_EPSILON) * tick * 100) / 100;
}

/** a >= b with float tolerance. */
export function gte(a: number, b: number): boolean {
  return a >= b - PRICE_EPSILON;
}

/** a <= b with float tolerance. */
export function lte(a: number, b: number): boolean {
  return a <= b + PRICE_EPSILON;
}
