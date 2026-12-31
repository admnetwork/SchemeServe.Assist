// The dates, amounts, and counts of the find panel and its record rows, as in artboards C01 and C02.
// Intl with the en-GB locale. The case view of artboard C03 uses the same formats.

const DATE = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const AMOUNT = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COUNT = new Intl.NumberFormat("en-GB");

// A date as dd/mm/yyyy. SchemeServe sends a date with no zone, such as 2026-12-08T00:00:00, and a date input gives
// 2026-12-08. Only the calendar date counts, so the format uses UTC and the time of day has no effect.
export function findDateText(value: string | null): string {
  if (value === null) return "not known";
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/.exec(value);
  if (!match) return value;
  return DATE.format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))));
}

// An amount with a thousands separator and 2 decimals, such as 1,412.75.
export function amountText(value: number): string {
  return AMOUNT.format(value);
}

// A number with a thousands separator, such as 4,213.
export function numberText(value: number): string {
  return COUNT.format(value);
}

// A count with a thousands separator and the singular or the plural noun, such as "4,113 case records".
export function countText(count: number, one: string, many: string): string {
  return `${COUNT.format(count)} ${count === 1 ? one : many}`;
}
