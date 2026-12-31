import type { NoPriceCover } from "../rules/no-price-rules";
import type { OpenDecision } from "./check-items";
import type { RatingItem, RatingSpec } from "./items";
import { hasAnyNumber, sentencesOf } from "./left-over";
import { contentWords, stemsOf } from "./price-words";
import { rowCells } from "./source-words";

// A cover whose price is not in the specification yet, because the rate table comes in another file (slice 12 Part B Task 24). Its cases refer
// by default, as each cover with no price (Nic, 2026-12-31). The item keeps one row, so the person can type a price in place.

const RATES: readonly RatingItem["basis"][] = ["per-1000", "percent", "fixed"];

// The sentences of a text that name the item and have a number, also in words. A row of a table is about the item as a whole.
function numbersFor(text: string, names: readonly string[]): string[] {
  const cells = rowCells(text);
  const sentences = cells.length > 0 ? [cells.join(" | ")] : sentencesOf(text);
  const words = new Set(names.flatMap((name) => contentWords(name)).flatMap(stemsOf));
  return sentences.filter((sentence) => hasAnyNumber(sentence) && (sentences.length < 2 || stemsOf(sentence).some((word) => words.has(word))));
}

// The item with one row that refers, when it has no number in any row. With a number in its text, the item keeps its question, and the
// question quotes the text, because the person must then say what the number is for.
export function toCome(item: RatingItem, texts: readonly string[]): RatingItem {
  if (!RATES.includes(item.basis) || item.target.kind !== "cover") return item;
  const { cells, label, target } = item;
  if (!cells.some(({ state }) => state === "decision") || cells.some(({ state, noRate }) => state === "built" || (state === "refer" && noRate === undefined))) return item;
  const given = [...new Set(texts.flatMap((text) => numbersFor(text, [label, target.cover])))];
  if (given.length > 0) return { ...item, cells: cells.map((cell) => (cell.state === "decision" ? { ...cell, reason: `${cell.reason} The specification says: "${given.join(" / ").replace(/\.$/, "")}".` } : cell)) };
  const { choice: _choice, ...rest } = item;
  const source = cells.find(({ state }) => state === "decision")?.source;
  return { ...rest, factors: [], cells: [{ label, when: [], ...(source === undefined ? {} : { source }), toCome: true, state: "refer" }] };
}

const isToCome = ({ cells }: RatingItem) => cells.some(({ state, toCome: isOpen }) => state === "refer" && isOpen === true);

export const TO_COME = "Rates that are still to come";
export function ratesToCome(spec: RatingSpec): OpenDecision[] {
  const labels = spec.items.filter(isToCome).map(({ label }) => label);
  if (labels.length === 0) return [];
  const names = new Intl.ListFormat("en-GB").format(labels);
  return [{ item: TO_COME, label: TO_COME, reason: `The specification gives no number for ${names}, so the rate table is still to come. ${inEachCase(spec).length > 0 ? "Each case of this scheme refers to an underwriter." : "These cases refer to an underwriter."} You can type one price in the table of each one.`, does: "Refer these cases" }];
}

// A cover with rates to come and no question that chooses it is in each case. Its rule always applies and tests no answer. A case can have an
// empty answer to a required question: Core checks it only on a page that shows for the type of quote (SchemeServe.QuoteApi/DAL/ValidationData.cs:75-112),
// and a cancellation runs the rules with no check (BLL/CaseRecordCreationService.cs:343-355).
export function inEachCase({ covers, items }: RatingSpec): NoPriceCover[] {
  const isOf = (name: string) => ({ target }: RatingItem) => target.kind === "cover" && target.cover === name;
  return covers.flatMap(({ name, selectedBy }) => {
    const own = items.filter(isOf(name));
    return selectedBy === undefined && own.some(isToCome) && !own.some(({ cells }) => cells.some(({ state }) => state === "built")) ? [{ name, chosenBy: [], always: true as const }] : [];
  });
}
