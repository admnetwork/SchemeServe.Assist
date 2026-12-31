import type { QuestionPageRows, QuestionRow } from "../../domain/ingest/all-questions";
import type { FactView, IssueFact, ReviewModel } from "../../domain/ingest/review";
import { plainText } from "../plain-text";
import type { KeptPage } from "./question-list";

// Facts of the submission that no question got, beside a question that kept the scheme default and looks like their
// match (Nic, 2026-12-31). A live run found "Indemnity period (months) 24", gave it to no question, and sent the default
// of 12 months. The match is words and forms only, so it is a hint for the person: it changes no answer and never blocks.

export const LEFTOVER_TEXT = {
  title: "Look at these first",
  note: "The submission has a fact or an amount that went to no question, and a question that looks like its match kept the default.",
  line: (quote: string, question: string, value: string) => `The submission says "${quote}". ${question} kept ${value}.`,
  changeOf: (question: string) => `Change ${question}, which can have an answer in the submission`,
  count: (count: number) => `${count} can have an answer in the submission`,
} as const;

export type Leftover = { factId: string; quote: string; matches: { row: QuestionRow; title: string; value: string }[] };

type Item = KeptPage["items"][number];

// Words that say nothing about the subject of a question.
const STOP = new Set(
  "a an and any all are as at be been by can cover covered details do does each for from give has have how if in include included including information insurance insured is it its limit maximum million minimum no not number of off on or other per percentage please policy premises property provide required risk state sum sums than that the their there this thousand to total type value was were what when where which will with within yes you your".split(" "),
);
const YES_NO = /^(?:yes|no)$/iu;
// One number, with a currency sign, a short form (2m, 50k), or a unit. "3 & 9" and "0 - 25%" are not one number.
const NUMBER = /^[£$€]?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(m|million|k|thousand)?\s*(%|percent|months?|years?|weeks?|days?|hours?|miles?|met(?:er|re)s?)?$/iu;
const AMOUNTS = /[£$€]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:m|k|\s(?:million|thousand))?(?![\p{L}\d])/giu;
// A question that takes a small number: a percentage, or a length of time.
const PERCENT = /%|\bper\s?cent(?:age)?\b/iu;
const PERIOD = /\bperiod\b|\((?:months|years|weeks|days)\)|\b(?:how many|number of) (?:months|years|weeks|days)\b/iu;
const AMOUNT = /\b(?:sums?|amounts?)\b|£/iu;

function stem(word: string): string {
  if (word.length < 5) return word;
  return word.replace(/ies$/u, "y").replace(/(?<=[^s])s$/u, "");
}

function wordsOf(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((word) => !STOP.has(word)).map(stem));
}

function numberOf(text: string): number | null {
  const match = NUMBER.exec(text.trim());
  if (match === null) return null;
  const scale = match[3] === undefined ? 1 : /^m/iu.test(match[3]) ? 1_000_000 : 1000;
  return Number(match[1]!.replace(/,/gu, "") + (match[2] ?? "")) * scale;
}

// A question that can take a fact: a kept default, or a question that has an answer already (kept is null).
type Candidate = { row: QuestionRow; words: ReadonlySet<string>; text: string; shown: string; kept: Item | null };

// "same" when the question holds the value of the fact, "other" when the question can take it and holds another value, and
// null when the value does not have the form of the question.
function fit(value: string, { row, text, shown }: Candidate): "same" | "other" | null {
  const { control } = row;
  const now = row.values[row.parts[0]!.name] ?? "";
  const plain = value.trim().toLowerCase();
  if ([now, shown].some((own) => own.trim().toLowerCase() === plain)) return "same";
  const options = control.kind === "options" ? control.options : [];
  if (options.some((option) => option.trim().toLowerCase() === plain)) return "other";
  const stated = numberOf(value);
  if (stated === null) return null;
  // "1 year" is the 12 of a question in months.
  const wanted = /years?$/iu.test(plain) && /\bmonths?\b/iu.test(`${text} ${shown}`) ? stated * 12 : stated;
  const percent = PERCENT.test(text) || PERCENT.test(shown);
  if (PERCENT.test(value) && !percent) return null;
  if (percent && wanted > 100) return null;
  // A sum for a period is an amount. 366 days is the longest usual length of time.
  if (PERIOD.test(text) && !AMOUNT.test(text) && wanted > 366) return null;
  if (numberOf(now) === wanted || numberOf(shown) === wanted) return "same";
  return control.kind === "number" || options.some((option) => numberOf(option) === wanted) ? "other" : null;
}

// The share of the words that agree, or 0.
// One shared word is enough only for a short question, when it is the whole subject of the fact, or when it is the whole
// question and the fact has one more word at most: "Building wall material" is not the question "Buildings".
// A Yes or No fits almost each question, so most words of both texts must agree: "Is there a fire alarm?" is not "Is the fire
// alarm connected to a monitoring station?".
function agreement(fact: ReadonlySet<string>, question: ReadonlySet<string>, yesNo: boolean): number {
  const shared = [...fact].filter((word) => question.has(word)).length;
  if (shared === 0) return 0;
  if (yesNo && shared * 2 <= Math.max(fact.size, question.size)) return 0;
  const enough = shared >= 2 || (fact.size === 1 && question.size <= 3) || (question.size === 1 && fact.size === 2);
  return enough ? shared / Math.min(fact.size, question.size) + shared / 100 : 0;
}

function leftoverOf(fact: { id: string; label: string; excerpt: string }, value: string, candidates: readonly Candidate[]): Leftover[] {
  const subject = wordsOf(`${fact.label} ${fact.excerpt}`);
  const yesNo = YES_NO.test(value.trim());
  const scored = candidates.flatMap((candidate) => {
    const score = agreement(subject, candidate.words, yesNo);
    const fits = score === 0 ? null : fit(value, candidate);
    return fits === null ? [] : [{ candidate, score, fits }];
  });
  const best = Math.max(0, ...scored.map(({ score }) => score));
  const top = scored.filter(({ score }) => score === best);
  // The fact has its place when one of the best matches holds its value, or has an answer of the person.
  if (top.some(({ candidate, fits }) => fits === "same" || candidate.row.byPerson)) return [];
  const matches = top.flatMap(({ candidate }) => (candidate.kept === null ? [] : [candidate.kept]));
  // More than three equal matches say too little to help.
  if (matches.length === 0 || matches.length > 3) return [];
  return [{ factId: fact.id, quote: fact.excerpt.replace(/[\s|*…]+/gu, " ").trim(), matches }];
}

// A Yes that says only that a cover is required leaves the amount of its fact behind.
function amountOf(fact: FactView): string | null {
  const amounts = fact.noAmountQuestion === true ? (fact.excerpt.match(AMOUNTS) ?? []) : [];
  return amounts.length === 1 ? amounts[0]! : null;
}

// The number of questions that the hints name. Two facts can name the same question.
export function leftoverCount(leftovers: readonly Leftover[]): number {
  return new Set(leftovers.flatMap(({ matches }) => matches.map(({ row }) => row.name))).size;
}

// questions holds every question in play, and kept the ones of them that kept the default. notNeeded says that the person
// marked a fact as not needed. Only a question with one part that takes a number or an option can match. A date, a text, a
// tick box, a lookup, and an address do not.
export function leftoverFacts(review: Pick<ReviewModel, "notMapped" | "unplaced" | "pages">, questions: readonly QuestionPageRows[], kept: readonly KeptPage[], notNeeded: (fact: IssueFact) => boolean): Leftover[] {
  const keptItems = new Map(kept.flatMap((page) => page.items).map((item) => [item.row.name, item]));
  const facts = [
    ...[...review.notMapped, ...review.unplaced].filter((fact) => !notNeeded(fact)).map((fact) => ({ fact, value: fact.value })),
    ...review.pages.flatMap((page) => page.facts).flatMap((fact) => {
      const value = amountOf(fact);
      return value === null ? [] : [{ fact, value }];
    }),
  ];
  if (keptItems.size === 0 || facts.length === 0) return [];
  // The text of a question can hold HTML, which is slow to read, so each question is read once.
  const candidates = questions.flatMap((page) => page.rows).flatMap((row): Candidate[] => {
    const item = keptItems.get(row.name) ?? null;
    const now = row.values[row.parts[0]?.name ?? ""] ?? "";
    if (row.parts.length !== 1 || !["number", "options"].includes(row.control.kind) || (item === null && now === "" && !row.byPerson)) return [];
    const text = plainText(row.text);
    return [{ row, words: wordsOf(text), text, shown: item?.value ?? now, kept: item }];
  });
  return facts.flatMap(({ fact, value }) => leftoverOf(fact, value, candidates));
}
