// A calendar date as YYYY-MM-DD in words, such as "24 December 2026". The date has no time and no zone, so the format uses UTC.

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: "UTC" });

const at = (date: string): Date => new Date(`${date}T00:00:00Z`);

export const dateWords = (date: string): string => DATE.format(at(date));

// With the day of the week, such as "Thursday 24 December 2026".
export const dayAndDate = (date: string): string => `${DAY.format(at(date))} ${dateWords(date)}`;
