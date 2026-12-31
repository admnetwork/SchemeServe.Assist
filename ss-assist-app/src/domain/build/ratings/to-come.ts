import type { QuestionSet } from "../../question-set/types";
import type { NoPriceCover } from "../rules/no-price-rules";
import { shownWhen } from "../rules/shown-when";
import type { OpenDecision } from "./check-items";
import type { RatingItem, RatingSpec } from "./items";
import { sentencesOf } from "./left-over";
import { contentWords, stemsOf } from "./price-words";
import { ratedQuestions } from "./questions";
import { rowCells } from "./source-words";

// A cover whose price is not in the specification yet, because the rate table comes in another file (slice 12 Part B Task 24). Its cases refer
// by default, as each cover with no price (Nic, 2026-12-31). The item keeps one row, so the person can type a price in place.

const RATES: readonly RatingItem["basis"][] = ["per-1000", "percent", "fixed"];
const AMOUNT = /(?:£|€|\$|\b(?:GBP|EUR|USD)\s?)\s?\d|\d\s?%/i;

// The sentences of a text that name the item. A row of a table and a text with one sentence are about it as a whole.
function ownText(text: string, names: readonly string[]): string {
  const sentences = rowCells(text).length > 0 ? [text] : sentencesOf(text);
  if (sentences.length < 2) return text;
  const words = new Set(names.flatMap((name) => contentWords(name)).flatMap(stemsOf));
  return sentences.filter((sentence) => stemsOf(sentence).some((word) => words.has(word))).join("\n");
}

// The item with one row that refers, when it has no number in any row. With an amount in its text, the item stays as it is, because the person
// must then say what the amount is for.
export function toCome(item: RatingItem, texts: readonly string[]): RatingItem {
  if (!RATES.includes(item.basis) || item.target.kind !== "cover") return item;
  const { cells, label, target } = item;
  if (!cells.some(({ state }) => state === "decision") || cells.some(({ state, noRate }) => state === "built" || (state === "refer" && noRate === undefined))) return item;
  if (texts.some((text) => AMOUNT.test(ownText(text, [label, target.cover])))) return item;
  const { choice: _choice, ...rest } = item;
  const source = cells.find(({ state }) => state === "decision")?.source;
  return { ...rest, factors: [], cells: [{ label, when: [], ...(source === undefined ? {} : { source }), toCome: true, state: "refer" }] };
}

const isToCome = ({ cells }: RatingItem) => cells.some(({ state, toCome: isOpen }) => state === "refer" && isOpen === true);

export const TO_COME = "Rates that are still to come";
export function ratesToCome({ items }: RatingSpec): OpenDecision[] {
  const labels = items.filter(isToCome).map(({ label }) => label);
  if (labels.length === 0) return [];
  const names = new Intl.ListFormat("en-GB").format(labels);
  return [{ item: TO_COME, label: TO_COME, reason: `The specification gives no number for ${names}, so the rate table is still to come. These cases refer to an underwriter. You can type one price in the table of each one.`, does: "Refer these cases" }];
}

// Each answer of a question that each case has. SchemeServe needs a condition in each rule, so this is how a rule refers each case.
function eachCase(set: QuestionSet): NoPriceCover["chosenBy"] {
  const hidden = new Set(shownWhen(set).map(({ name }) => name));
  const rated = ratedQuestions(set);
  const names = set.questionPages.filter((page) => !page.isPostQuote && !hidden.has(page.questionPageId ?? "")).flatMap(({ questions }) => questions).flatMap(({ formName, required }) => (required && formName !== null && !hidden.has(formName) ? [formName] : []));
  const found = names.flatMap((name) => rated.get(name) ?? []).filter(({ answers }) => answers.length > 1).sort((a, b) => a.answers.length - b.answers.length)[0];
  return found === undefined ? [] : found.answers.map((answer) => ({ question: found.name, answer }));
}

// A cover with rates to come and no question that chooses it is in each case.
export function inEachCase({ covers, items }: RatingSpec, set: QuestionSet): NoPriceCover[] {
  const open = covers.filter(({ name, selectedBy }) => selectedBy === undefined && items.some((item) => isToCome(item) && item.target.kind === "cover" && item.target.cover === name) && !items.some(({ target, cells }) => target.kind === "cover" && target.cover === name && cells.some(({ state }) => state === "built")));
  return open.length === 0 ? [] : open.map(({ name }) => ({ name, chosenBy: eachCase(set) }));
}
