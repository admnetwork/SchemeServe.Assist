// The values that a sentence states, in the forms that a broker writes (slice 13 Task 38): dates, numbers, and yes or no.
// The scan reads a value as a whole. So "2" is not in "2026", and "10" is not in "1/10".

// from and to are the place in the text. A value that code cannot read has no meaning in dates or numbers, so it never
// matches an answer.
export type Said =
  | { kind: "date"; from: number; to: number; dates: string[] }
  | { kind: "number"; from: number; to: number; numbers: number[]; unit: "money" | "percent" | null }
  | { kind: "yes-no"; from: number; to: number; yes: boolean };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const EDGE = "(?<![\\p{L}\\p{N}])";
const END = "(?![\\p{L}\\p{N}])";

function isoDates(year: string, month: number, day: string): string[] {
  const years = year.length === 4 ? [year] : [`19${year}`, `20${year}`];
  return years.flatMap((full) => {
    const iso = `${full}-${String(month).padStart(2, "0")}-${day.padStart(2, "0")}`;
    const date = new Date(`${iso}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? [iso] : [];
  });
}
const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

// Each form of a date. A date of numbers has the day first, as in the United Kingdom.
const DATE_FORMS: readonly [RegExp, (match: RegExpMatchArray) => string[]][] = [
  [new RegExp(`${EDGE}(\\d{4})-(\\d{1,2})-(\\d{1,2})${END}`, "giu"), (m) => isoDates(m[1]!, Number(m[2]), m[3]!)],
  [new RegExp(`${EDGE}(\\d{1,2})(?:st|nd|rd|th)?[\\s-]*(?:of\\s+)?${MONTH}\\.?,?[\\s'-]*(\\d{4}|\\d{2})${END}`, "giu"), (m) => isoDates(m[3]!, monthOf(m[2]!), m[1]!)],
  [new RegExp(`${EDGE}${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})${END}`, "giu"), (m) => isoDates(m[3]!, monthOf(m[1]!), m[2]!)],
  [new RegExp(`${EDGE}(\\d{1,2})([/.-])(\\d{1,2})\\2(\\d{4}|\\d{2})${END}`, "giu"), (m) => isoDates(m[4]!, Number(m[3]), m[1]!)],
];

// The groups: a minus, a currency, a minus or a bracket after the currency, the digits, a part with no space, and a word. A
// dash with a space after it is a dash of the text and no minus.
const NUMBER = /(minus\s?|(?<=^|[\s(:])-)?(?:([£$€¥]|(?<![\p{L}\p{N}])(?:gbp|usd|eur)(?!\p{L}))\s?)?((?:minus\s|[-(])(?=\d)(?<=[£$€¥][-(]|[£$€¥]minus\s|(?:^|[\s(:])-))?((?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?)(?:([\p{L}%]+\d?)|\s(per\s?cent|%|million|thousand|pounds|gbp)(?!\p{L}))?/giu;
// A currency that is not the pound, or a scale that code does not read, after a number.
const STRANGE_AFTER = /^\s?(?:[$€¥]|(?:usd|eur|euros?|dollars?|yen|cents?|pence|hundred|thousand|million|billion|trillion|bn|dozen|score|gross|lakh|crore)(?![\p{L}\p{N}]))/iu;
const SCALE: Readonly<Record<string, number>> = { k: 1e3, thousand: 1e3, million: 1e6 };
const PLAIN_UNITS: ReadonlySet<string> = new Set(["mm", "cm", "km", "ft", "sqm", "sqft", "m2", "yr", "yrs", "kg"]);

const WORDS = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"];
const NUMBER_WORD = new RegExp(`${EDGE}(${WORDS.join("|")})${END}`, "giu");

// "No. of floors" and "No. 5" speak of a number and say no "no".
const NUMBER_SIGN = /(?<![\p{L}\p{N}])nos?(?:\.\s*of\b|\s+of\b|\.\s*(?=\d))/giu;
const NEGATIVE = "not|no|none|nil|never|without|neither|nor|cannot|false";
const ANSWER = new RegExp(`${EDGE}(?:(yes|true)|(${NEGATIVE}))${END}|(n't)${END}`, "giu");
// A capital Y or N is an answer only after a sign that ends the question, or at the end of a part of the text.
const LETTER = /(?:(?:^|[:?=-]\s*)([YN])(?=[\s.,;)]|$)|(?<=\s)([YN])(?=[.,;)]|$))/gu;

const blank = (text: string, from: number, to: number) => text.slice(0, from) + "\u0001".repeat(to - from) + text.slice(to);

function numberOf(match: RegExpMatchArray, text: string): Pick<Extract<Said, { kind: "number" }>, "numbers" | "unit"> {
  const [, sign, currency, inner, digits] = match;
  const start = match.index!;
  const end = start + match[0].length;
  const unit: "money" | null = currency ? "money" : null;
  const value = Number(digits!.replace(/,/g, "")) * (sign || inner ? -1 : 1);
  const suffix = (match[5] ?? match[6] ?? "").toLowerCase().replace(/\s/g, "");
  const unread = { numbers: [] as number[], unit };
  // An amount in brackets, two minus signs, another currency, or another scale: code does not read them.
  if (inner === "(" || (sign && inner) || (currency && !/^(?:£|gbp)$/i.test(currency)) || STRANGE_AFTER.test(text.slice(end))) return unread;
  // A part of a code, a fraction, a range, or a time is not a number of its own.
  if (/[\p{L}\p{N}]$/u.test(text.slice(0, start)) || /\d[/:.,-]$/.test(text.slice(0, start)) || /^[/\u2044:-]\d/.test(text.slice(end))) return unread;
  if (suffix === "" || PLAIN_UNITS.has(suffix)) return { numbers: [value], unit };
  if (suffix === "%" || suffix === "percent") return { numbers: unit === null ? [value] : [], unit: "percent" };
  if (suffix === "pounds" || suffix === "gbp") return { numbers: [value], unit: "money" };
  // With no pound sign, "5m" can also be 5 metres.
  if (suffix === "m") return { numbers: unit === null ? [value * 1e6, value] : [value * 1e6], unit };
  return Object.hasOwn(SCALE, suffix) ? { numbers: [value * SCALE[suffix]!], unit } : unread;
}

// The values of a text, in the order of the text. Code puts a sign in the place of the parts that it already read.
export function saidValues(text: string): Said[] {
  let rest = text;
  const found: Said[] = [];
  for (const [form, read] of DATE_FORMS) {
    for (const match of rest.matchAll(form)) {
      const [from, to] = [match.index, match.index + match[0].length];
      found.push({ kind: "date", from, to, dates: read(match) });
      rest = blank(rest, from, to);
    }
  }
  for (const match of rest.matchAll(NUMBER_SIGN)) rest = blank(rest, match.index, match.index + match[0].length);
  for (const match of rest.matchAll(NUMBER)) found.push({ kind: "number", from: match.index, to: match.index + match[0].length, ...numberOf(match, rest) });
  for (const match of rest.matchAll(NUMBER_WORD)) found.push({ kind: "number", from: match.index, to: match.index + match[0].length, numbers: STRANGE_AFTER.test(rest.slice(match.index + match[0].length)) ? [] : [WORDS.indexOf(match[1]!.toLowerCase()) + 2], unit: null });
  for (const match of rest.matchAll(ANSWER)) found.push({ kind: "yes-no", from: match.index, to: match.index + match[0].length, yes: match[1] !== undefined });
  for (const match of rest.matchAll(LETTER)) found.push({ kind: "yes-no", from: match.index + match[0].length - 1, to: match.index + match[0].length, yes: (match[1] ?? match[2]) === "Y" });
  return found.sort((a, b) => a.from - b.from);
}
