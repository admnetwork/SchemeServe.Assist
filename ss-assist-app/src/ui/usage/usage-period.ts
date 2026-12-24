import { MAX_ID } from "../../client/allowlist";
import type { LogPeriod, UsageQuery } from "../../client/logs";

// The period and the site of the usage page. Each day is a UTC day, as yyyy-MM-dd, because Arden keeps UTC times.

// The usage search sends one call for each day in sequence, so the page limits the period.
export const MAX_PERIOD_DAYS = 31;
const DEFAULT_PERIOD_DAYS = 7;
const DAY_MS = 86_400_000;

const REASONS = {
  dates: "Give a From date and a To date.",
  order: "The From date is after the To date. Change one of the dates.",
  future: "The To date is after today in UTC. Choose today or an earlier day.",
  long: `The period is longer than ${MAX_PERIOD_DAYS} days. Choose a shorter period.`,
  site: `The site id must be a whole number from 1 to ${MAX_ID}. Leave it empty to read every site.`,
} as const;

export type PeriodFields = { from: string; to: string; site: string };
export type PeriodCheck = { ok: true; query: UsageQuery } | { ok: false; field: "period" | "site"; reason: string };

function dayText(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

// The start of a real UTC day in milliseconds, or undefined.
function dayTime(day: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return undefined;
  const time = Date.parse(`${day}T00:00:00.000Z`);
  return !Number.isNaN(time) && dayText(time) === day ? time : undefined;
}

// Gives the day that is a number of days after a valid day.
export function shiftDay(day: string, days: number): string {
  return dayText(Date.parse(`${day}T00:00:00.000Z`) + days * DAY_MS);
}

export function defaultPeriod(now: Date): LogPeriod {
  const to = dayText(now.getTime());
  return { from: shiftDay(to, 1 - DEFAULT_PERIOD_DAYS), to };
}

// Each day of a period that checkPeriod accepted.
export function daysOfPeriod({ from, to }: LogPeriod): string[] {
  const first = dayTime(from);
  const last = dayTime(to);
  if (first === undefined || last === undefined) return [];
  const days: string[] = [];
  // The loop is on the time. The text of a day after 9999-12-31 has another form, so a compare of the text can fail.
  for (let time = first; time <= last; time += DAY_MS) days.push(dayText(time));
  return days;
}

export function checkPeriod({ from, to, site }: PeriodFields, now: Date): PeriodCheck {
  const first = dayTime(from);
  const last = dayTime(to);
  if (first === undefined || last === undefined) return { ok: false, field: "period", reason: REASONS.dates };
  if (first > last) return { ok: false, field: "period", reason: REASONS.order };
  if (last > now.getTime()) return { ok: false, field: "period", reason: REASONS.future };
  if ((last - first) / DAY_MS + 1 > MAX_PERIOD_DAYS) return { ok: false, field: "period", reason: REASONS.long };
  const text = site.trim();
  if (text === "") return { ok: true, query: { from, to } };
  const siteId = Number(text);
  if (!/^\d+$/.test(text) || siteId < 1 || siteId > MAX_ID) return { ok: false, field: "site", reason: REASONS.site };
  return { ok: true, query: { from, to, siteId } };
}
