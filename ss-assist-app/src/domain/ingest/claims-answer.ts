import { parseDate, type CalendarDate } from "./derived";
import { foldWhiteSpace, quotePieces, type Fact } from "./facts";

// A No to a question about claims, beside a claim that the submission lists (2026-12-31). A form ticked No to "Any claims in
// the last five years?" and listed two claims. In 3 of 6 live runs the model sent the No with no word about the claims. Code
// now finds the listed claim, and the person picks the answer. Code never picks it: a claim can be of another person.

// "Any claims", "suffered any loss", "had an incident". Not a cover for a loss, and not a question about the claims themselves.
const ASKS_CLAIMS = /\b(?:any|had|made|suffered|sustained|reported)\s+(?:[\p{L}'’-]+,?\s+){0,3}?(?:claims?|loss(?:es)?|incidents?)\b/iu;
const COVER_FOR_LOSS = String.raw`\bloss(?:es)?\s+of\s+(?:licen[cs]e|rent|income|revenue|profits?|attraction|keys|money|use|earnings)\b`;
const OTHER_SUBJECT = new RegExp(`${COVER_FOR_LOSS}|${String.raw`\b(?:refused?|declined?|rejected|repudiated|outstanding|unsettled|claims?[\s-]+free)\b`}`, "iu");
const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const COUNT = String.raw`(\d{1,2}|${NUMBER_WORDS.join("|")})`;
const PERIOD = new RegExp(String.raw`\b(?:last|past|previous|preceding)\s+${COUNT}(?:\s*\(\w+\))?\s+(?:years?|yrs?)\b`, "iu");

const CLAIM_WORD = String.raw`(?:claims?|loss(?:es)?|incidents?)\b`;
const CLAIM = new RegExp(String.raw`\b${CLAIM_WORD}`, "iu");
// A date beside these words is not the date of a claim, and a count beside them is not a count of claims.
const NOT_A_CLAIM = new RegExp(
  String.raw`\b(?:free|signed|signature|declaration|since|expiry|expires|renewal|inception)\b|\bno\s+(?:[\p{L}'’-]+\s+){0,2}?${CLAIM_WORD}|${COVER_FOR_LOSS}`,
  "iu",
);
const COUNT_BEFORE = new RegExp(String.raw`(?<![\d.,/£$€-])\b${COUNT}\s+(?:previous\s+|past\s+)?${CLAIM_WORD}`, "iu");
const COUNT_AFTER = new RegExp(String.raw`\bnumber\s+of\s+${CLAIM_WORD}[\s|:*]*${COUNT}(?![\d.,/])\b`, "iu");

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NAMED_DATE = new RegExp(String.raw`(?<!\d)(\d{1,2})(?:st|nd|rd|th)?\s+(${MONTHS.join("|")})\p{L}*\.?,?\s+(\d{4})(?!\d)`, "giu");
const DIGIT_DATE = /(?<![\d/-])(?:\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{2}-\d{2})(?![\d/-])/gu;

function countOf(text: string): number {
  const word = NUMBER_WORDS.indexOf(text.toLowerCase());
  return word === -1 ? Number(text) : word;
}

function datesOf(text: string): CalendarDate[] {
  const named = [...text.matchAll(NAMED_DATE)].map(([, day, month, year]) => `${year}-${String(MONTHS.indexOf(month!.toLowerCase()) + 1).padStart(2, "0")}-${day!.padStart(2, "0")}`);
  const digits = [...text.matchAll(DIGIT_DATE)].map((match) => match[0]);
  return [...named, ...digits].flatMap((item) => parseDate(item) ?? []);
}

const orderOf = ({ year, month, day }: CalendarDate) => year * 10_000 + month * 100 + day;

function plain(text: string): string {
  return foldWhiteSpace(text.replace(/<[^>]*>|\*|&nbsp;/gu, " "));
}

// True when the question, or the words of the form beside its answer, asks if there were claims.
export function asksForClaims(texts: readonly string[]): boolean {
  return texts.map(plain).some((text) => ASKS_CLAIMS.test(text) && !OTHER_SUBJECT.test(text));
}

// The first fact that states a claim in the period of the question, or null. A count such as "2 claims" comes before a dated
// claim, because it is the shorter proof. With dated claims, one of them must be in the period, so a claim from before the
// period opens nothing. days gives the reference dates as yyyy-MM-dd: today, and the inception date when it is known. The
// period counts back from the earlier one, so a claim near its start counts.
export function listedClaim(input: { asked: readonly string[]; facts: readonly Fact[]; days: readonly string[] }): Fact | null {
  const period = input.asked.map((text) => PERIOD.exec(plain(text))?.[1]).find((found) => found !== undefined);
  const days = input.days.flatMap((day) => parseDate(day) ?? []).map(orderOf);
  if (days.length === 0) return null;
  const from = period === undefined ? 0 : Math.min(...days) - countOf(period) * 10_000;
  const to = Math.max(...days);
  let counted: Fact | null = null;
  let dated: Fact | null = null;
  let hasDates = false;
  for (const fact of input.facts) {
    const quote = plain(quotePieces(fact).join(" "));
    // The label of the model can say that a date is the date of a claim. It opens a question only, so it needs no proof.
    const about = `${plain(fact.label)} | ${quote}`;
    if (!CLAIM.test(`${about} | ${plain(fact.value)}`) || NOT_A_CLAIM.test(about)) continue;
    const count = COUNT_BEFORE.exec(quote)?.[1] ?? COUNT_AFTER.exec(quote)?.[1];
    if (counted === null && count !== undefined && countOf(count) > 0) counted = fact;
    const dates = datesOf(quote).map(orderOf);
    if (dates.length === 0) continue;
    hasDates = true;
    if (dated === null && dates.some((date) => date >= from && date <= to)) dated = fact;
  }
  if (hasDates && dated === null) return null;
  return counted ?? dated;
}
