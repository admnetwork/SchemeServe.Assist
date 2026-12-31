// How the rule engine reads a text as a date in a condition: docs/rule-engine.md, "Values and comparisons", and reading
// CONDITION_DATES. A date with the year first has one meaning. For each other form, the regional settings of the server decide.
import { parseDate } from "../formula/evaluate";

type DateText = { kind: "date"; time: number; hasZone: boolean } | { kind: "other form"; numbers: number[] | null };

const MONTH = /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(tember)?|oct(ober)?|nov(ember)?|dec(ember)?)$/i;
const WEEKDAY = /^(mon|tue|wed|thu|fri|sat|sun)([a-z]*day)?$/i;
const TIME = /^(\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?([ap]m)?|\d{1,2}[ap]m)$/i;
const HALF_DAY = /^[ap]m$/i;

const isMonth = (value: number) => value >= 1 && value <= 12;
const isDay = (value: number) => value >= 1 && value <= 31;
const isDayAndMonth = (a: number, b: number) => (isDay(a) && isMonth(b)) || (isMonth(a) && isDay(b));

// True when a culture can read the numbers as a day, a month, and a year, or as two of them. A sort code such as 12-34-56 gives no date.
function canBeDate(numbers: readonly number[]): boolean {
  const [a, b, c] = numbers as [number, number, number];
  if (numbers.length === 3) return isDayAndMonth(a, b) || isDayAndMonth(b, c);
  return numbers.length === 2 && (isDayAndMonth(a, b) || (isMonth(a) && b > 31) || (isMonth(b) && a > 31));
}

// The date of a text, or null for a text that the engine cannot read as a date.
function dateText(value: string): DateText | null {
  const time = parseDate(value);
  // .NET writes no date as year 1. Date.UTC does not read a year before 100.
  if (time !== undefined) return { kind: "date", time, hasZone: /(Z|[+-]\d{2}:\d{2})$/.test(value.trim()) };
  const plain = value.trim().replace(/(\d)T(\d)/, "$1 $2").replace(/(:\d{2}(\.\d+)?)(Z|[+-]\d{2}:\d{2})$/, "$1");
  const words = plain.split(/[\s,/-]+|\.(?!\d+$)|(?<!:\d{2})\./);
  const numbers = words.filter((word) => /^\d{1,4}$/.test(word)).map(Number);
  const has = (form: RegExp) => words.some((word) => form.test(word));
  if (!words.every((word) => /^\d{1,4}$/.test(word) || [MONTH, WEEKDAY, TIME, HALF_DAY].some((form) => form.test(word)))) return null;
  if (has(TIME) || (has(HALF_DAY) && numbers.length > 0) || (has(MONTH) && numbers.length > 0)) return { kind: "other form", numbers: null };
  return canBeDate(numbers) ? { kind: "other form", numbers } : null;
}

const HOUR = 3_600_000;
// The largest offset of a zone from UTC.
const LARGEST_OFFSET = 14 * HOUR;

const FORM_REASON = "The rule engine can read the two values as dates, and the settings of the server decide the form of a date that does not start with the year. Assist does not know them.";

// The order of two dates by time: below 0, 0, or above 0. "different" says that they are not the same day, and reason says why their order is not known.
// null for two texts that the engine does not compare as dates. A reason says why Assist does not know.
export function dateOrder(left: string, right: string): number | { reason: string; isDifferent: boolean } | null {
  if (left === right) return null;
  const [a, b] = [dateText(left), dateText(right)];
  if (a === null || b === null) return null;
  if (a.kind === "date" && b.kind === "date") {
    const order = a.time - b.time;
    // The engine moves a date with an offset to the zone of the server, and no source gives that zone. Two such dates move
    // together, but the hour that the clocks repeat can change their order.
    const limit = a.hasZone !== b.hasZone ? LARGEST_OFFSET : a.hasZone && order !== 0 ? HOUR : -1;
    if (Math.abs(order) <= limit) return { reason: "One of the two dates has a time zone, and the time zone of the server decides the result. Assist does not know it.", isDifferent: false };
    return order;
  }
  // Two bands such as 1-5 and 6-10 can read as dates. With different numbers, they are different days in each culture.
  const [one, two] = [a, b].map((item) => (item.kind === "other form" && item.numbers?.length === 2 ? [...item.numbers].sort((x, y) => x - y).join() : null));
  return { reason: FORM_REASON, isDifferent: one !== null && two !== null && one !== two };
}
