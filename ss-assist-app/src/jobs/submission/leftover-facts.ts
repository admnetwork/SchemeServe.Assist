import type { QuestionRow } from "../../domain/ingest/all-questions";
import type { FactView, IssueFact, ReviewModel } from "../../domain/ingest/review";
import { plainText } from "../plain-text";
import type { KeptPage } from "./question-list";

// Facts of the submission that no question got, beside a question that kept the scheme default and looks like their
// match (Nic, 2026-12-31). A live run found "Indemnity period (months) 24", gave it to no question, and sent the default
// of 12 months. The match is words and forms only, so it is a hint for the person: it changes no answer and never blocks.

export const LEFTOVER_TEXT = {
  title: "Look at these first",
  note: "The submission has a fact that Assist did not use, and a question that looks like its match kept the default.",
  line: (quote: string, question: string, value: string) => `The submission says "${quote}". ${question} kept ${value}.`,
  changeOf: (question: string) => `Change ${question}, which can have an answer in the submission`,
  count: (count: number) => `${count} can have an answer in the submission`,
} as const;

export type Leftover = { factId: string; quote: string; matches: { row: QuestionRow; title: string; value: string }[] };

type Item = KeptPage["items"][number];

// Words that say nothing about the subject of a question.
const STOP = new Set(
  "a an and any all are as at be been by can cover covered details do does each for from give has have how if in include including information insurance insured is it its limit maximum minimum no not number of off on or other per percentage please policy premises property provide required risk state sum sums than that the their there this to total type value was were what when where which will with within yes you your".split(" "),
);
const YES_NO = /^(?:yes|no)$/iu;
const NUMBER = /^[£$€]?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/u;

function stem(word: string): string {
  if (word.length < 5) return word;
  return word.replace(/ies$/u, "y").replace(/(?<=[^s])s$/u, "");
}

function wordsOf(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/\p{L}{3,}/gu) ?? []).filter((word) => !STOP.has(word)).map(stem));
}

function numberOf(text: string): number | null {
  const match = NUMBER.exec(text.trim());
  return match === null ? null : Number(match[1]!.replace(/,/gu, "") + (match[2] ?? ""));
}

// "same" when the question holds the value of the fact, "other" when the question can take it and holds another value, and
// null when the value does not have the form of the question. Yes and No go to a question with these options only.
function fit(value: string, { row, value: shown }: Item): "same" | "other" | null {
  if (row.parts.length !== 1) return null;
  const { control } = row;
  const now = row.values[row.parts[0]!.name] ?? "";
  const wanted = numberOf(value);
  if (control.kind === "number") return wanted === null ? null : wanted === numberOf(now) ? "same" : "other";
  if (control.kind !== "options") return null;
  const plain = value.trim().toLowerCase();
  if ([now, shown].some((text) => text.trim().toLowerCase() === plain)) return "same";
  if (YES_NO.test(plain)) return control.options.some((option) => option.trim().toLowerCase() === plain) ? "other" : null;
  if (control.options.some((option) => option.trim().toLowerCase() === plain)) return "other";
  if (wanted === null) return null;
  // "24" fits the option "24 months". A range, such as "0 - 25%", has two numbers, so it fits no single number.
  const single = (text: string) => ((text.match(/\d[\d,]*(?:\.\d+)?/gu) ?? []).length === 1 ? numberOf(/\d[\d,]*(?:\.\d+)?/u.exec(text)![0]) : null);
  if (single(shown) === wanted) return "same";
  return control.options.some((option) => single(option) === wanted) ? "other" : null;
}

// The share of the words that agree, or 0. One shared word is enough only when it is the whole subject of the fact, or when it is
// the whole question and the fact has one more word at most: "Building wall material" is not the question "Buildings".
function agreement(fact: ReadonlySet<string>, question: ReadonlySet<string>): number {
  const shared = [...fact].filter((word) => question.has(word)).length;
  const least = Math.min(fact.size, question.size);
  const enough = shared >= 2 || (shared === 1 && (fact.size === 1 || (question.size === 1 && fact.size === 2)));
  return !enough ? 0 : shared / least + shared / 100;
}

function leftoverOf(fact: { id: string; label: string; excerpt: string }, value: string, items: readonly Item[]): Leftover[] {
  const subject = wordsOf(`${fact.label} ${fact.excerpt}`);
  const scored = items.flatMap((item) => {
    const score = agreement(subject, wordsOf(plainText(item.row.text)));
    const fits = score === 0 ? null : fit(value, item);
    return fits === null ? [] : [{ item, score, fits }];
  });
  const best = Math.max(0, ...scored.map(({ score }) => score));
  const top = scored.filter(({ score }) => score === best);
  // When the best match holds the value already, the submission and the default agree.
  if (top.length === 0 || top.length > 3 || top.some(({ fits }) => fits === "same")) return [];
  return [{ factId: fact.id, quote: fact.excerpt.replace(/[\s|*…]+/gu, " ").trim(), matches: top.map(({ item }) => item) }];
}

// A Yes that says only that a cover is required leaves the amount of its fact behind.
function amountOf(fact: FactView): string | null {
  const amounts = fact.excerpt.match(/\d[\d,]*(?:\.\d+)?/gu) ?? [];
  return fact.noAmountQuestion === true && amounts.length === 1 ? amounts[0]! : null;
}

// notNeeded says that the person marked a fact as not needed.
export function leftoverFacts(review: Pick<ReviewModel, "notMapped" | "pages">, kept: readonly KeptPage[], notNeeded: (fact: IssueFact) => boolean): Leftover[] {
  const items = kept.flatMap((page) => page.items);
  if (items.length === 0) return [];
  return [
    ...review.notMapped.filter((fact) => !notNeeded(fact)).flatMap((fact) => leftoverOf(fact, fact.value, items)),
    ...review.pages.flatMap((page) => page.facts).flatMap((fact) => {
      const amount = amountOf(fact);
      return amount === null ? [] : leftoverOf(fact, amount, items);
    }),
  ];
}
