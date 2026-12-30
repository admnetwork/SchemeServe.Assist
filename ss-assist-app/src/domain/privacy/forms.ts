import { afterEscape, DIGIT, fold, LETTER, OTHER, type Folded } from "./fold";

// The personal data that code finds by its form (slice 13 Task 12): an email, a phone number, a UK postcode, a
// National Insurance number, and a date.
// Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Hide personal data", point 3. The forms of a document are in
// document-forms.ts. They match dates and numbers of a scheme, so they do not go to the chat.
// A form must not match scheme data without need, such as a rate, a sum, a system id, or a version.

// start and end are places in the original text. id is the same for the same value in another writing.
export type Found = { kind: "Email" | "Phone" | "Postcode" | "National Insurance number"; start: number; end: number; id: string };

const spanOf = ({ from, to }: Folded, start: number, end: number) => ({ start: from[start], end: to[end - 1] });

// An address with a name, "@", and a domain with a point.
const LOCAL = /[a-z0-9._%+'-]/;
const DOMAIN = /[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/y;

export function emailId(text: string): string {
  return `email:${fold(text.trim()).text}`;
}

function findEmails(folded: Folded, found: Found[]) {
  const { text, classes } = folded;
  let last = 0;
  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    let start = at;
    while (start > last && (LOCAL.test(text[start - 1]) || classes[start - 1] === LETTER)) start -= 1;
    last = at + 1;
    if (start > 0 && text[start - 1] === "\\" && start + 1 < at && afterEscape(text, start + 1)) start += 1;
    while (start < at && classes[start] === OTHER) start += 1;
    if (start === at) continue;
    DOMAIN.lastIndex = at + 1;
    const domain = DOMAIN.exec(text);
    if (!domain) continue;
    const end = at + 1 + domain[0].length;
    found.push({ kind: "Email", ...spanOf(folded, start, end), id: `email:${text.slice(start, end)}` });
    last = end;
  }
}

// The digits of a phone number in one form: "0..." for the United Kingdom, and "+..." for another country.
// Undefined for a text that has too few digits.
export function phoneDigits(text: string): string | undefined {
  const plus = /^\s*\(?\s*\+/.test(text);
  const digits = fold(text).text.replace(/[^0-9]/g, "");
  if (digits.length < 6) return undefined;
  const uk = plus && digits.startsWith("44") ? digits.slice(2) : digits.startsWith("0044") ? digits.slice(4) : undefined;
  if (uk !== undefined) return `0${uk.replace(/^0/, "")}`;
  return plus ? `+${digits}` : digits;
}

const PHONE_WORDS = new Set(["t", "m", "p", "tel", "telephone", "phone", "ph", "mob", "mobile", "cell", "call", "fax", "no", "number", "n"]);

// True when the digits at start belong to a longer code, such as "SCH-0123456789", or are the decimals of a number.
function insideCode({ text, classes }: Folded, start: number): boolean {
  let at = start - 1;
  if (at < 0 || afterEscape(text, start)) return false;
  if (".,".includes(text[at]) && classes[at - 1] === DIGIT) return true;
  if ("-_/#".includes(text[at])) at -= 1;
  if (at < 0 || classes[at] === OTHER) return false;
  let from = at;
  while (from > 0 && classes[from - 1] === LETTER && at - from < 12) from -= 1;
  return classes[at] === DIGIT || !PHONE_WORDS.has(text.slice(from, at + 1));
}

// Ten digits in one row after such a word are an id. Almost no phone number of the United Kingdom has ten digits with its
// first 0, so the rule costs little. A number of 11 digits stays a phone number, also after "ref": in doubt, code hides. The
// phone numbers of the case are known values, and this rule does not reach them.
const CODE_BEFORE = /(?:^|[^a-z])(?:ids?|refs?|references?|codes?|sic|records?|accounts?|acc|polic(?:y|ies)|claims?|quotes?|invoices?|versions?|schemes?)[ .:#=-]{0,3}(?:(?:no|number|is)[ .:#=-]{0,3})?["']?$/;
// "01110 - 01190" is a range of two codes, because both have the same length. "01632 - 960123" is a phone number.
const RANGE = / -+ /;
const PHONE_GAP = /^[ ().-]{1,3}$/;
const MAX_PHONE_DIGITS = 15;

function findPhones(folded: Folded, found: Found[]) {
  const { text, classes } = folded;
  const endOfDigits = (at: number) => {
    let end = at;
    while (classes[end] === DIGIT) end += 1;
    return end;
  };
  for (let at = 0; at < text.length; at += 1) {
    if (classes[at] !== DIGIT) continue;
    const start = at;
    const first = text.slice(start, endOfDigits(start));
    at = start + first.length - 1;
    const plus = text[start - 1] === "+";
    const isUk = plus ? first.startsWith("44") : first.startsWith("0044");
    if (!plus && !isUk && !/^0[1235789]\d/.test(first)) continue;
    const before = plus ? start - 1 : start;
    if (insideCode(folded, before)) continue;
    // The groups of digits, and the longest row of whole groups that is a phone number.
    let digits = first;
    let end = start + first.length;
    let best: { end: number; id: string } | undefined;
    for (;;) {
      if (isUk || !plus) {
        const national = isUk ? digits.slice(plus ? 2 : 4).replace(/^0/, "") : digits.slice(1);
        if ((national.length === 9 || national.length === 10) && /^[1235789]/.test(national)) best = { end, id: `phone:0${national}` };
      } else if (digits.length >= 8 && digits.length <= MAX_PHONE_DIGITS) best = { end, id: `phone:+${digits}` };
      if (!plus && first.length === 10 && CODE_BEFORE.test(text.slice(Math.max(0, before - 30), before))) best = undefined;
      let next = end;
      while (next < text.length && next - end < 4 && classes[next] === OTHER) next += 1;
      if (digits.length >= MAX_PHONE_DIGITS || classes[next] !== DIGIT || !PHONE_GAP.test(text.slice(end, next))) break;
      const group = endOfDigits(next);
      if (!plus && RANGE.test(text.slice(end, next)) && group - next === digits.length) break;
      digits += text.slice(next, group);
      end = group;
    }
    if (!best) continue;
    const open = text[before - 1] === "(" && text.slice(before, best.end).split(")").length > text.slice(before, best.end).split("(").length;
    found.push({ kind: "Phone", ...spanOf(folded, open ? before - 1 : before, best.end), id: best.id });
    at = best.end - 1;
  }
}

// The postcode areas of the United Kingdom, the Crown dependencies, and the forces (BF).
const AREAS = new Set(
  (
    "ab al b ba bb bd bf bh bl bn br bs bt ca cb cf ch cm co cr ct cv cw da dd de dg dh dl dn dt dy e ec eh en ex fk fy g gl gu gy ha hd hg hp hr hs hu hx ig im ip iv " +
    "je ka kt kw ky l la ld le ll ln ls lu m me mk ml n ne ng nn np nr nw ol ox pa pe ph pl po pr rg rh rm s sa se sg sk sl sm sn so sp sr ss st sw sy ta td tf tn tq tr ts tw " +
    "ub w wa wc wd wf wn wr ws wv yo ze"
  ).split(" "),
);
// The second part has no C, I, K, M, O, or V.
const POSTCODE = /(?:(?<![a-z0-9])|(?<=\\[nrtbf]))([a-z]{1,2})(\d[a-z\d]?)( {0,2})(\d[abd-hjlnp-uw-z]{2})(?![a-z0-9])/g;

function findPostcodes(folded: Folded, found: Found[]) {
  for (const match of folded.text.matchAll(POSTCODE)) {
    const [whole, area, district, , inward] = match;
    if (!AREAS.has(area)) continue;
    const end = match.index + whole.length;
    // "step b1 2nd" is not a postcode. "B1 2ND" can be one.
    if (/^(?:1st|2nd|3rd|\dth)$/.test(inward) && folded.upper[end - 1] === 0) continue;
    found.push({ kind: "Postcode", ...spanOf(folded, match.index, end), id: area + district + inward });
  }
}

// Two letters, six digits, and a letter from A to D, also with a space or a "-" between the parts.
const INSURANCE = /(?:(?<![a-z0-9_])|(?<=\\[nrtbf]))[a-z]{2}[ -]?\d{2}[ -]?\d{2}[ -]?\d{2}[ -]?[a-d](?![a-z0-9_])/g;

function findInsuranceNumbers(folded: Folded, found: Found[]) {
  for (const { 0: value, index } of folded.text.matchAll(INSURANCE)) {
    found.push({ kind: "National Insurance number", ...spanOf(folded, index, index + value.length), id: `insurance:${value.replace(/[ -]/g, "")}` });
  }
}

export function findForms(folded: Folded): Found[] {
  const found: Found[] = [];
  findEmails(folded, found);
  findPhones(folded, found);
  findPostcodes(folded, found);
  findInsuranceNumbers(folded, found);
  return found;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const YEAR = "(\\d{4}|\\d{2})(?!\\d)";

// The usual ways to write a date: year first, day first, and with the name of the month. The groups are in order.
// The order month, day, year with numbers only is not here, because the same text is another date in the United Kingdom.
const DATE_FORMS: readonly { form: RegExp; order: readonly ("y" | "m" | "d")[] }[] = [
  { form: /(?<!\d)(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})(?!\d)(?:[t ]00:00(?::00(?:\.0{1,7})?)?z?)?/g, order: ["y", "m", "d"] },
  { form: new RegExp(`(?<!\\d)(\\d{1,2}) ?[-/. ] ?(\\d{1,2}) ?[-/. ] ?${YEAR}`, "g"), order: ["d", "m", "y"] },
  { form: new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?[- ,./]{0,3}(?:of )?(?:the )?${MONTH}[- ,./']{0,3}${YEAR}`, "g"), order: ["d", "m", "y"] },
  { form: new RegExp(`(?:(?<![a-z])|(?<=\\\\[nrtbf]))${MONTH}[- ./]{0,3}(\\d{1,2})(?:st|nd|rd|th)?[- ,./']{1,3}${YEAR}`, "g"), order: ["m", "d", "y"] },
  { form: /(?<!\d)(\d{4})(\d{2})(\d{2})(?!\d)/g, order: ["y", "m", "d"] },
  { form: /(?<!\d)(\d{2})(\d{2})(\d{4})(?!\d)/g, order: ["d", "m", "y"] },
];

// The forms from this place have digits only.
const FIRST_COMPACT = 4;

const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function dateParts(match: RegExpExecArray, order: readonly ("y" | "m" | "d")[]): { year: string; rest: string } | undefined {
  const part = (name: "y" | "m" | "d") => match[order.indexOf(name) + 1];
  const month = /\d/.test(part("m")) ? Number(part("m")) : MONTHS.indexOf(part("m").slice(0, 3)) + 1;
  const day = Number(part("d"));
  if (month < 1 || month > 12 || day < 1 || day > DAYS[month - 1]) return undefined;
  return { year: part("y"), rest: `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` };
}

// The date of a text that holds one, as yyyy-MM-dd. A year of two digits is in the last 100 years.
export function readDate(text: string): string | undefined {
  const { text: folded } = fold(text);
  const now = new Date().getFullYear();
  for (const { form, order } of DATE_FORMS) {
    form.lastIndex = 0;
    const match = form.exec(folded);
    const parts = match && dateParts(match, order);
    if (!parts) continue;
    const short = Number(parts.year);
    const century = now - (now % 100);
    const year = parts.year.length === 4 ? short : century + short > now ? century - 100 + short : century + short;
    // Core sends the year 1 for a date with no value.
    return year < 1800 ? undefined : `${year}-${parts.rest}`;
  }
  return undefined;
}

// Each text that has the form of a date. year is as the text writes it, and rest is "MM-dd". isCompact: digits only, such as
// 01021980. take returns false when the text is not a date for the caller.
export function eachDate(folded: Folded, take: (place: { start: number; end: number }, date: { year: string; rest: string; isCompact: boolean }, at: number) => boolean) {
  for (const [index, { form, order }] of DATE_FORMS.entries()) {
    form.lastIndex = 0;
    for (let match = form.exec(folded.text); match; match = form.exec(folded.text)) {
      const parts = dateParts(match, order);
      const isTaken = parts !== undefined && take(spanOf(folded, match.index, match.index + match[0].length), { ...parts, isCompact: index >= FIRST_COMPACT }, match.index);
      // Another date can start inside this one, such as in "12 01/02/1980".
      if (!isTaken) form.lastIndex = match.index + 1;
    }
  }
}

// Each place of one of the dates. dates holds yyyy-MM-dd.
export function findDates(folded: Folded, dates: ReadonlySet<string>): { start: number; end: number; id: string }[] {
  const found: { start: number; end: number; id: string }[] = [];
  if (dates.size === 0) return found;
  // Two dates of one case can have the same short year. The label then brings back the text as it is.
  const short = new Map<string, string>();
  for (const date of dates) short.set(date.slice(2), short.has(date.slice(2)) ? `??${date.slice(2)}` : date);
  eachDate(folded, (place, { year, rest }) => {
    const written = `${year}-${rest}`;
    const date = dates.has(written) ? written : short.get(written);
    if (date) found.push({ ...place, id: `date:${date}` });
    return date !== undefined;
  });
  return found;
}
