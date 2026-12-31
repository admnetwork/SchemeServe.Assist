// Decimal numbers as whole numbers with 16 decimal places, for the engine calculator (price.ts). The engine uses the C#
// decimal type, so binary fractions would give other last digits. expected-price.ts does not use this file on purpose.

const PLACES = 16;
const ONE = 10n ** BigInt(PLACES);

export function fixed(text: string): bigint | undefined {
  const match = /^(-?)([0-9]+)(?:\.([0-9]{1,16}))?$/.exec(text.trim());
  if (!match) return undefined;
  const value = BigInt(match[2]) * ONE + BigInt((match[3] ?? "").padEnd(PLACES, "0"));
  return match[1] === "-" ? -value : value;
}

// A half goes away from zero (MathExtensions.RoundUp of the engine).
function divide(value: bigint, by: bigint): bigint {
  const size = value < 0n ? -value : value;
  const rounded = (size * 2n + by) / (by * 2n);
  return value < 0n ? -rounded : rounded;
}

export function roundTo(value: bigint, places: number): bigint {
  const unit = 10n ** BigInt(PLACES - places);
  return divide(value, unit) * unit;
}

// value x rate / 100.
export const percentOf = (value: bigint, rate: bigint): bigint => divide(value * rate, ONE * 100n);

// value x top / bottom.
export const partOf = (value: bigint, top: bigint, bottom: bigint): bigint => divide(value * top, bottom);

export function show(value: bigint, places: number): string {
  const digits = String(divide(value < 0n ? -value : value, 10n ** BigInt(PLACES - places))).padStart(places + 1, "0");
  return `${value < 0n ? "-" : ""}${digits.slice(0, -places)}.${digits.slice(-places)}`;
}
