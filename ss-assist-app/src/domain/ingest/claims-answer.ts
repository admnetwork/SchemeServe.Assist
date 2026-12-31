import { foldWhiteSpace, quotePieces, type Fact } from "./facts";

// A No to a question about past claims, beside a claim that the submission lists (2026-12-31). A form ticked No to "Any claims
// in the last five years?" and listed two claims. In 3 of 6 live runs the model sent the No with no word about the claims. Code
// now finds the listed claim, and the person picks the answer. Code never picks it: a claim can be of another person.
// Known limits: a claim that names no claim, loss, or incident in its label, quote, or value is not found. A question about one
// kind of claim, such as theft, takes a listed claim of any kind. A No that already waits for the person, as a value that code
// cannot prove or as one of more answers of a fact, does not get the claim beside it.

const CLAIM_WORD = String.raw`(?:claims?|claimed|loss(?:es)?|incidents?)\b`;
const CLAIM = new RegExp(String.raw`\b${CLAIM_WORD}`, "iu");
const COVER_FOR_LOSS = String.raw`\bloss(?:es)?\s+of\s+(?:licen[cs]e|rent|income|revenue|profits?|attraction|keys|money|use|earnings)\b`;
const PAST = /\b(?:any|had|made|suffered|sustained|reported|been|previous|past|last|ever|claimed)\b/iu;
// A question about the claims themselves, a cover, a prevention, or a limit. "No claims" turns the answer round.
const OTHER_SUBJECT = new RegExp(
  `${COVER_FOR_LOSS}|${String.raw`\b(?:refused?|declined?|rejected|repudiated|cancelled|imposed|outstanding|unsettled|cover|exceed(?:s|ing)?|(?:over|above|more\s+than)\s+[£$€]?\s*\d[\d,]*(?!\s*(?:years?|yrs?|months?))|(?:may|might|could)\s+give\s+rise|loss\s+(?:prevention|adjust\p{L}*|assess\p{L}*|control)|no\s+(?:claims?|loss(?:es)?|incidents?)|claims?[\s-]+free)\b`}`,
  "iu",
);

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const COUNT = String.raw`(\d{1,2}|${NUMBER_WORDS.join("|")})`;
const PERIOD = new RegExp(String.raw`(?<![\d.])${COUNT}\s*(?:\(\w+\)\s*)?(years?|yrs?|months?)\b`, "iu");
const LAST_YEAR = /\b(?:last|past|previous)\s+(?:year|12-month)\b/iu;
const ANY_PERIOD = /\b(?:years?|yrs?|months?)\b/iu;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_WORD = String.raw`(?:${MONTHS.join("|")})\p{L}*`;

// Words that show that the fact lists no claim: a policy term, a document date, or a statement of no claims.
const NOT_A_CLAIM = new RegExp(
  [
    String.raw`\b(?:free|clear|never|signed|signature|declaration|limit|indemnity|premium|confirmed|as\s+at|claims?\s+made)\b`,
    String.raw`\b(?:experience|history|report)\b[^|]*\bdated\b|\bexcess\b[^|]*\b${CLAIM_WORD}|\bclaims?\s+excess\b`,
    String.raw`\bnot\s+(?:had|made|suffered|reported)\s+(?:any|a)\b|(?<![\d.,])0\s+${CLAIM_WORD}|[:|]\s*[£$€]?0(?:\.0+)?\s*(?:$|\|)`,
    String.raw`\b(?:any\s+one|each|per)\s+(?:\p{L}+\s+)?${CLAIM_WORD}`,
    String.raw`\b(?:no(?!\s+of\b)|nil|zero|without)\s+(?:[\p{L}'’-]+\s+){0,2}?${CLAIM_WORD}`,
    String.raw`\b${CLAIM_WORD}(?:\s+(?:history|experience|records?|details))?[\s:|–-]*(?:none|nil|no(?!\.?\s*(?:\d|of\b))|n\/a|0)\b`,
    String.raw`\b(?:none|nil)\W*$`,
    COVER_FOR_LOSS,
  ].join("|"),
  "iu",
);
// A fact with one of these values lists no claim, such as No to another question about claims.
const NO_VALUE = /^\W*(?:no|none|nil|n\/a|0(?:\.0+)?)\W*$/iu;
// A date beside these words is not the date of a claim. A count of claims beside them still counts.
const NOT_A_DATE = /\b(?:since|expiry|expires|renewal|inception)\b/iu;
// "2 claims", "2 x claims", "2 water damage claims". Not a section number, an amount, a part of a date, or "5 years claims".
const COUNT_BEFORE = new RegExp(
  String.raw`(?<![\d.,/£$€-])(?<!\b(?:section|page|question|item|part|clause|no\.?)\s+)\b${COUNT}\s+(?:x\s+)?(?:(?!(?:any|years?|yrs?|months?|days?|hours?|${MONTH_WORD})\b)\p{L}+\s+){0,2}?(?:claims?|loss(?:es)?|incidents?)\b`,
  "iu",
);
const COUNT_AFTER = new RegExp(String.raw`\b(?:number|no\.?)\s+of\s+(?:claims?|loss(?:es)?|incidents?)[\s|:*]*${COUNT}(?![\d.,/])\b`, "iu");

const FULL_DATE = /(?<![\d/.-])(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?![\d/-])/gu;
const ISO_DATE = /(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/gu;
const NAMED_DATE = new RegExp(String.raw`(?<!\d)(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?\b(${MONTHS.join("|")})\p{L}*\.?,?\s+(\d{4})(?!\d)`, "giu");
const MONTH_YEAR = /(?<![\d/.-])(\d{1,2})\/((?:19|20)\d{2})(?![\d/-])/gu;
const YEAR = /(?<![\d.,/£$€-])(?:19|20)\d{2}(?![\d/%-]|[.,]\d)/gu;

// A date as the first and the last day that it can be, each as yyyymmdd.
type Span = { from: number; to: number };

const order = (year: number, month: number, day: number) => year * 10_000 + month * 100 + day;

function countOf(text: string): number {
  const word = NUMBER_WORDS.indexOf(text.toLowerCase());
  return word === -1 ? Number(text) : word;
}

function spansOf(text: string): Span[] {
  const whole = (year: number, month: number, day: number): Span[] => (month >= 1 && month <= 12 && day >= 1 && day <= 31 ? [{ from: order(year, month, day), to: order(year, month, day) }] : []);
  // The platform and the brokers are UK, so a date reads day first (derived.ts). A year of two digits is after 2000.
  const full = [...text.matchAll(FULL_DATE)].flatMap(([, day, , month, year]) => whole(Number(year) + (year!.length === 2 ? 2000 : 0), Number(month), Number(day)));
  const iso = [...text.matchAll(ISO_DATE)].flatMap(([, year, month, day]) => whole(Number(year), Number(month), Number(day)));
  const named = [...text.matchAll(NAMED_DATE)].flatMap(([, day, name, year]): Span[] => {
    const month = MONTHS.indexOf(name!.toLowerCase()) + 1;
    return day === undefined ? [{ from: order(Number(year), month, 1), to: order(Number(year), month, 31) }] : whole(Number(year), month, Number(day));
  });
  const months = [...text.matchAll(MONTH_YEAR)].flatMap(([, month, year]): Span[] => (Number(month) >= 1 && Number(month) <= 12 ? [{ from: order(Number(year), Number(month), 1), to: order(Number(year), Number(month), 31) }] : []));
  const dates = [...full, ...iso, ...named, ...months];
  if (dates.length > 0) return dates;
  return [...text.matchAll(YEAR)].map(([year]) => ({ from: order(Number(year), 1, 1), to: order(Number(year), 12, 31) }));
}

function plain(text: string): string {
  return foldWhiteSpace(text.replace(/<[^>]*>|\*|&nbsp;/gu, " "));
}

// True when the question asks if there were claims in the past. The words in brackets do not name the subject: a real question
// asks for "a loss, claim or incident (which may give rise to a claim)".
export function asksForClaims(question: string): boolean {
  const text = foldWhiteSpace(plain(question).replace(/\([^()]*\)/gu, " "));
  return CLAIM.test(text) && PAST.test(text) && !OTHER_SUBJECT.test(text);
}

// The months that the question counts back, 0 for a question with no period, and null for a period that code cannot read.
function monthsOf(question: string): number | null {
  const match = PERIOD.exec(question);
  if (match !== null) return countOf(match[1]!) * (/^m/iu.test(match[2]!) ? 1 : 12);
  if (LAST_YEAR.test(question)) return 12;
  return ANY_PERIOD.test(question) ? null : 0;
}

function monthsBefore(day: number, months: number): number {
  const month = Math.floor(day / 10_000) * 12 + (Math.floor(day / 100) % 100) - 1 - months;
  return order(Math.floor(month / 12), (month % 12) + 1, day % 100);
}

// The first fact that states a claim in the period of the question, or null. A count such as "2 claims" comes before a dated
// claim, because it is the shorter proof. A count gives nothing when the submission dates that many claims, all of them outside
// the period. days gives the reference dates as yyyy-MM-dd: today, and the inception date when it is known. The period counts
// back from the earlier one, so a claim near its start counts.
export function listedClaim(input: { question: string; facts: readonly Fact[]; days: readonly string[] }): Fact | null {
  const days = input.days.flatMap(spansOf).map(({ from }) => from);
  if (days.length === 0) return null;
  const months = monthsOf(plain(input.question));
  const from = months === null ? null : months === 0 ? 0 : monthsBefore(Math.min(...days), months);
  const to = Math.max(...days);
  let counted: { fact: Fact; count: number } | null = null;
  let dated: Fact | null = null;
  const outside = new Set<string>();
  for (const fact of input.facts) {
    const quote = plain(quotePieces(fact).join(" "));
    // The label of the model can say that a date is the date of a claim. It opens a question only, so it needs no proof.
    const about = `${plain(fact.label)} | ${quote}`;
    if (NO_VALUE.test(plain(fact.value)) || !CLAIM.test(`${about} | ${plain(fact.value)}`) || NOT_A_CLAIM.test(about)) continue;
    const count = countOf(COUNT_BEFORE.exec(quote)?.[1] ?? COUNT_AFTER.exec(quote)?.[1] ?? "0");
    if (counted === null && count > 0) counted = { fact, count };
    const spans = spansOf(quote);
    if (spans.length === 0 || NOT_A_DATE.test(about)) continue;
    if (from !== null && spans.some((span) => span.to >= from && span.from <= to)) dated ??= fact;
    else for (const span of spans) outside.add(`${span.from} ${span.to}`);
  }
  if (counted !== null && (dated !== null || outside.size < counted.count)) return counted.fact;
  return dated;
}
