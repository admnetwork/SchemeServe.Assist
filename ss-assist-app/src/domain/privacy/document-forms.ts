import { fold, type Folded } from "./fold";
import { eachDate, findForms, readDate, type Found } from "./forms";

// The personal data of a document that code finds by its fixed shape (slice 13 Task 42): the forms of the chat (forms.ts),
// bank details, registration numbers, dates, and web addresses.
// Spec: docs/specs/doing/slice-13-chat-and-generation.md, "Removal of personal data", point 1.
// Most of these shapes are also normal numbers. So a number needs its words before it, such as "Company number", or a check
// digit. A number in a table whose words are in the head of the column has no such words, so code does not find it. The model
// also reads the text, and the person reviews the list.

export const FORM_KINDS = [
  ...(["Email", "Phone", "Postcode", "National Insurance number"] as const satisfies readonly Found["kind"][]),
  ...(["Sort code", "Account number", "IBAN", "BIC", "Card number"] as const),
  ...(["Company number", "VAT number", "FCA number", "Charity number", "Vehicle registration", "Driving licence number", "Passport number", "Tax reference"] as const),
  ...(["Website", "Date of birth", "Date"] as const),
] as const;

export type FormKind = (typeof FORM_KINDS)[number];

// start and end are places in the original text. id is the same for the same value in another writing.
export type FormPlace = { kind: FormKind; start: number; end: number; id: string };

// A place in the folded text.
type Candidate = { kind: FormKind; from: number; to: number; id?: string };

// The words before a number, then the number. Only marks and a few small words can stand between them.
const SMALL_WORDS = "(?:(?:no|nos|number|num|nr|ref|reference|code|is|of|the|registration|registered|reg|firm)[^a-z0-9]{1,12}){0,4}";
const labelled = (words: string, value: string) => new RegExp(`(?<![a-z0-9])(?:${words})[^a-z0-9]{0,12}${SMALL_WORDS}(${value})(?![a-z0-9])`, "g");

// No plate starts with I, so "in10 day" is not one.
const CURRENT_PLATE = "[a-hj-z][a-z]\\d{2}[ -]?[a-z]{3}";
const OLD_PLATE = "[a-z]\\d{1,3} ?[a-z]{3}|[a-z]{3} ?\\d{1,3} ?[a-z]";
const VEHICLE_WORDS = "registration|reg|vrm|vehicle|van|car|lorry|number ?plate|index";

// Two years with a space, such as "company 2026 2027", are no company number.
// Each form with its words, in the order of its right to a place. isUpper: the text writes the letters as capitals.
const LABELLED: readonly { kind: FormKind; form: RegExp; isUpper?: boolean }[] = [
  { kind: "Sort code", form: labelled("sort ?code|s/c", "\\d{2}[ ./-]?\\d{2}[ ./-]?\\d{2}") },
  { kind: "Account number", form: labelled("account|acct?|a/c", "\\d{4} ?\\d{4}|\\d{2}[ -]\\d{3}[ -]\\d{3}|\\d{3}[ -]\\d{5}|\\d{6,7}") },
  { kind: "BIC", form: labelled("swift(?:/bic)?|bic(?:/swift)?", "[a-z]{6}[a-z0-9]{2}(?:[a-z0-9]{3})?"), isUpper: true },
  { kind: "VAT number", form: labelled("vat|v\\.a\\.t", "(?:gb ?)?\\d{3}[ -]?\\d{4}[ -]?\\d{2}(?:[ -]?\\d{3})?") },
  { kind: "FCA number", form: labelled("fca|frn|firm reference|financial conduct authority", "\\d{6,7}") },
  { kind: "Charity number", form: labelled("charity|charity commission", "\\d{6,7}(?:-\\d{1,2})?|sco?\\d{5,6}") },
  { kind: "Company number", form: labelled("company|co\\.? (?:no|number|reg)|companies house|registered in (?:england(?: (?:and|&) wales)?|wales|scotland|northern ireland)|registration|registered|crn", "\\d{6,8}|(?!(?:19|20)\\d{2} (?:19|20))\\d{4} \\d{4}|[a-z]{2}\\d{6}") },
  { kind: "Passport number", form: labelled("passport", "\\d{9}|[a-z]{1,2}\\d{7}") },
  { kind: "Tax reference", form: labelled("utr|unique taxpayer(?: reference)?", "\\d{5} ?\\d{5}") },
  { kind: "Vehicle registration", form: labelled(VEHICLE_WORDS, CURRENT_PLATE) },
  { kind: "Vehicle registration", form: labelled(VEHICLE_WORDS, OLD_PLATE), isUpper: true },
];

const ALONE = (value: string) => new RegExp(`(?<![a-z0-9])(${value})(?![a-z0-9])`, "g");
const IBAN = ALONE("[a-z]{2}\\d{2}(?:[ -]?[a-z0-9]{4}){2,7}(?:[ -]?[a-z0-9]{1,3})?");
const CARD = /(?<![a-z0-9])[2-6]\d{3}(?:[ -]?\d{4}){2}[ -]?\d{1,7}(?![a-z0-9])/g;
const SORT_AND_ACCOUNT = /(?<![a-z0-9-])\d{2}([ -])\d{2}\1\d{2}[^a-z0-9]{1,12}(\d{8})(?![a-z0-9])/g;
const SORT_ALONE = /(?<![a-z0-9-])\d{2}-\d{2}-\d{2}(?![a-z0-9-])/g;
const VAT_ALONE = ALONE("gb ?\\d{3}[ -]?\\d{4}[ -]?\\d{2}");
const PLATE_ALONE = ALONE(CURRENT_PLATE);
// Small letters can be normal words, such as "in10 day". So they need a vehicle word before them (LABELLED) or after them.
const PLATE_BEFORE_WORD = new RegExp(`(?<![a-z0-9])(${CURRENT_PLATE})[^a-z0-9]{1,12}(?:${VEHICLE_WORDS})(?![a-z0-9])`, "g");
// The chat hides a National Insurance number with spaces or "-" (forms.ts). A document can also have points.
const INSURANCE_WITH_POINTS = ALONE("[a-z]{2}\\.\\d{2}\\.\\d{2}\\.\\d{2}\\.[a-d]");
// Six digits, such as 010280. They are a date only beside the words for a birth.
const SHORT_COMPACT = /(?<!\d)(\d{2})(\d{2})(\d{2})(?!\d)/g;
const LICENCE = ALONE("[a-z9]{5}\\d[0156]\\d[0-3]\\d{2}[a-z9]{2}[a-z0-9]{3}");
const WEBSITE = /(?<![a-z0-9@.-])(?:(?:https?:\/\/|www\.)[^\s<>"'()[\]|]{3,2000}|(?:[a-z0-9-]{1,63}\.){1,4}(?:co\.uk|org\.uk|com|org|net|uk)(?:\/[^\s<>"'()[\]|]{0,2000})?)(?![a-z0-9@])/g;
const BIRTH = /(?<![a-z])(?:d\.? ?o\.? ?b\.?|date of birth|birth ?date|birthday|born)[^a-z0-9]{0,12}(?:(?:is|on|the)[^a-z0-9]{1,4}){0,2}$/;

const plain = (text: string) => text.replace(/[^a-z0-9]/g, "");

// The remainder of the digits by 97. A letter counts as 10 to 35.
function isIban(text: string): boolean {
  const code = plain(text);
  if (code.length < 15) return false;
  let rest = 0;
  for (const char of code.slice(4) + code.slice(0, 4)) for (const digit of String(Number.parseInt(char, 36))) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}

function isCard(text: string): boolean {
  const digits = [...plain(text)].reverse().map(Number);
  const sum = digits.reduce((total, digit, index) => total + (index % 2 === 0 ? digit : digit > 4 ? digit * 2 - 9 : digit * 2), 0);
  return digits.length >= 13 && digits.length <= 19 && sum % 10 === 0;
}

function numbersOf({ text, upper }: Folded): Candidate[] {
  const found: Candidate[] = [];
  const isUpperAt = (from: number, to: number) => {
    for (let at = from; at < to; at += 1) if (text[at]! >= "a" && text[at]! <= "z" && upper[at] === 0) return false;
    return true;
  };
  for (const { 0: whole, index } of text.matchAll(IBAN)) {
    // The words after the number can have the same form, so try the longest text first.
    let value = whole;
    while (value !== "" && !isIban(value)) value = value.slice(0, Math.max(0, value.lastIndexOf(" "), value.lastIndexOf("-")));
    if (value !== "") found.push({ kind: "IBAN", from: index, to: index + value.length });
  }
  for (const { 0: value, index } of text.matchAll(CARD)) if (isCard(value)) found.push({ kind: "Card number", from: index, to: index + value.length });
  for (const { kind, form, isUpper = false } of LABELLED) {
    for (const match of text.matchAll(form)) {
      const to = match.index + match[0].length;
      const from = to - match[1]!.length;
      if (!isUpper || isUpperAt(from, to)) found.push({ kind, from, to });
    }
  }
  for (const match of text.matchAll(SORT_AND_ACCOUNT)) {
    const to = match.index + match[0].length;
    found.push({ kind: "Sort code", from: match.index, to: match.index + 8 }, { kind: "Account number", from: to - match[2]!.length, to });
  }
  for (const { 0: value, index } of text.matchAll(VAT_ALONE)) found.push({ kind: "VAT number", from: index, to: index + value.length });
  for (const { 0: value, index } of text.matchAll(LICENCE)) found.push({ kind: "Driving licence number", from: index, to: index + value.length });
  for (const { 0: value, index } of text.matchAll(PLATE_ALONE)) if (isUpperAt(index, index + value.length)) found.push({ kind: "Vehicle registration", from: index, to: index + value.length });
  for (const { 1: value, index } of text.matchAll(PLATE_BEFORE_WORD)) found.push({ kind: "Vehicle registration", from: index, to: index + value!.length });
  for (const { 0: value, index } of text.matchAll(INSURANCE_WITH_POINTS)) found.push({ kind: "National Insurance number", from: index, to: index + value.length, id: `insurance:${plain(value)}` });
  return found;
}

// The next number of a row, such as "Company number 01234567, SC123456" and "01632 960789 / 960790". Four digits that can be a
// year are no phone.
const NEXT_COMPANY = /(?: ?(?:,|;|\/|&|and))+ ?(\d{8}|[a-z]{2}\d{6})(?![a-z0-9])/y;
const NEXT_PHONE = / ?\/ ?((?!(?:19|20)\d{2}(?!\d))\d{3,6})(?![a-z0-9]| \d)/y;

function nextOf(text: string, form: RegExp, kind: FormKind, from: number): Candidate[] {
  const found: Candidate[] = [];
  form.lastIndex = from;
  for (let match = form.exec(text); match !== null; match = form.exec(text)) found.push({ kind, from: form.lastIndex - match[1]!.length, to: form.lastIndex });
  return found;
}

// Each place of a form in the text, in the order of the text. No two places overlap.
export function findDocumentForms(text: string): FormPlace[] {
  const folded = fold(text);
  const taken = new Uint8Array(text.length);
  const found: FormPlace[] = [];
  const take = (place: FormPlace) => {
    if (taken.subarray(place.start, place.end).includes(1)) return false;
    taken.fill(1, place.start, place.end);
    found.push(place);
    return true;
  };
  const takeAll = (candidates: readonly Candidate[]) => {
    for (const { kind, from, to, id } of candidates) take({ kind, start: folded.from[from]!, end: folded.to[to - 1]!, id: id ?? `${kind}:${plain(folded.text.slice(from, to))}` });
  };

  const common = findForms(folded);
  for (const place of common) if (place.kind === "Email") take(place);
  const numbers = numbersOf(folded);
  takeAll(numbers);
  for (const { kind, to } of numbers) if (kind === "Company number") takeAll(nextOf(folded.text, NEXT_COMPANY, kind, to));
  for (const place of common) take(place);
  const ends = new Set(common.filter(({ kind }) => kind === "Phone").map(({ end }) => end));
  if (ends.size > 0) for (let at = 1; at <= folded.text.length; at += 1) if (ends.has(folded.to[at - 1]!)) takeAll(nextOf(folded.text, NEXT_PHONE, "Phone", at));
  takeAll(
    [...folded.text.matchAll(WEBSITE)].map(({ 0: whole, index }) => {
      const value = whole.replace(/[.,;:!?*_\\-]+$/, "");
      return { kind: "Website" as const, from: index, to: index + value.length, id: `website:${value.replace(/^https?:\/\//, "")}` };
    }),
  );

  // A date with a short year is the same as a date with the whole year, when only one such date is in the text.
  const dates: { place: FormPlace; year: string; rest: string }[] = [];
  const isBirthAt = (at: number) => BIRTH.test(folded.text.slice(Math.max(0, at - 40), at));
  eachDate(folded, ({ start, end }, { year, rest, isCompact }, at) => {
    const isBirth = isBirthAt(at);
    if (isCompact && !isBirth) return false;
    const place: FormPlace = { kind: isBirth ? "Date of birth" : "Date", start, end, id: "" };
    if (!take(place)) return false;
    dates.push({ place, year, rest });
    return true;
  });
  for (const { 0: value, 1: day, 2: month, 3: year, index } of folded.text.matchAll(SHORT_COMPACT)) {
    const date = isBirthAt(index) ? readDate(`${day}/${month}/${year}`) : undefined;
    if (date === undefined) continue;
    const place: FormPlace = { kind: "Date of birth", start: folded.from[index]!, end: folded.to[index + value.length - 1]!, id: "" };
    if (take(place)) dates.push({ place, year: year!, rest: date.slice(5) });
  }
  const years = new Map<string, Set<string>>();
  for (const { year, rest } of dates) if (year.length === 4) years.set(year.slice(2) + rest, (years.get(year.slice(2) + rest) ?? new Set()).add(year));
  for (const { place, year, rest } of dates) {
    const whole = year.length === 2 ? years.get(year + rest) : undefined;
    place.id = `date:${whole?.size === 1 ? [...whole][0] : year}-${rest}`;
  }

  // "40-50-60" is not a date, so it can be a sort code. "01-02-80" with no words is a date.
  takeAll([...folded.text.matchAll(SORT_ALONE)].map(({ 0: value, index }) => ({ kind: "Sort code" as const, from: index, to: index + value.length })));
  return found.sort((a, b) => a.start - b.start);
}
