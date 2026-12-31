import type { QuestionSet } from "../../question-set/types";
import type { RuleSource } from "../rules/record";
import type { OpenDecision } from "./check-items";
import type { LeftText, RatingItem, RatingSpec } from "./items";
import { limitOf, numberWords } from "./left-over";
import { otherCasesText } from "./normal-rate";
import { contentWords, stemsOf } from "./price-words";
import { questionWords } from "./questions";
import { withoutTestedTables } from "./unused-tables";

// The one question about the texts whose words are not all in the rating (slice 12 Part B Task 24). The person sees each price, its text, and
// its section in one list, and one answer agrees with all of them. The texts with a limit or a tax come first, because they change a price most often.

export const LEFT_TEXTS = "These words are not in the rating";
// The question for a specification with prices and a rating with no item. The person says one time that the scheme gets no price.
export const NO_RATING = "The scheme gets no rating";
export const NO_PRICE_TEXT = "SchemeServe gives no price for this scheme before it has a rating.";
type Line = NonNullable<OpenDecision["texts"]>[number];

export const leftLine = ({ label, section, text, note, table }: Line): string => `${label}: ${table === undefined ? `"${text}"` : text}${section === "" ? "" : ` (${section})`}${note === undefined ? "" : `. ${note.replace(/\.$/, "")}`}`;

// The sentences with no number and no word of a price are the second part of the list.
const placeOf = ({ isLimit, isPlain, table }: LeftText) => (isPlain ? 2 : isLimit || table ? 0 : 1);

// The label of a sentence with no item is its section.
const NO_SECTION = "A part with no title";
export function leftTexts({ items, noItemTexts = [], notBuilt = [] }: RatingSpec): OpenDecision[] {
  const withNote = (item: RatingItem, one: LeftText): LeftText => (one.isOther ? { ...one, note: [otherCasesText(item), one.note].filter((text) => text !== undefined).join(" ") } : one);
  const texts = items.flatMap((item) => (item.cells.some(({ state }) => state === "built") ? (item.leftTexts ?? []).map((one): Line => ({ item: item.id, label: item.label, ...withNote(item, one) })) : [])).concat(noItemTexts.map((one): Line => ({ item: "", label: one.section.trim() || NO_SECTION, ...one, section: "" }))).sort((a, b) => placeOf(a) - placeOf(b));
  if (items.length === 0) {
    // An item that Assist cannot build has its own line, with its text.
    const own = notBuilt.filter(({ source = "" }) => /\d/.test(source)).map(({ label }) => label);
    if (texts.length + own.length === 0) return [];
    const parts = [...own.map((label) => `${label} is not in the rating`), ...texts.map(leftLine)];
    return [{ item: NO_RATING, label: NO_RATING, reason: `${NO_PRICE_TEXT} The specification has prices that Assist did not use. ${parts.join("; ")}.`, does: "Import with no price", blocks: true, ...(texts.length === 0 ? {} : { texts }) }];
  }
  if (texts.length === 0) return [];
  return [{ item: LEFT_TEXTS, label: LEFT_TEXTS, reason: `The rating does not use a part of these texts. ${texts.map(leftLine).join("; ")}.`, does: "Use the prices without these words", blocks: true, texts }];
}

// "Up to 5 storeys" needs no question when an accepted rule tests 5 storeys. Another rule can test 5 of another thing, so the question or the
// reason of the rule must name the thing too.
function isTested(note: string, rules: readonly RuleSource[], textOf: (name: string) => string): boolean {
  const numbers = numberWords(note).map(({ value }) => value);
  const things = stemsOf(contentWords(note).filter((word) => word.length > 3).join(" ")).filter((word) => !/^(?:refer|referral|without)$/.test(word));
  return numbers.length > 0 && numbers.every((number) =>
    rules.some(({ result }) => {
      const tests = result.rules.flat().filter(({ testValue }) => testValue.trim() !== "" && Number(testValue) === number);
      const about = stemsOf(tests.flatMap(({ question, column }) => [textOf(column === null ? question : `${question}_${column}`), result.reason ?? ""]).join("\n"));
      return tests.length > 0 && things.some((thing) => about.includes(thing));
    }),
  );
}

export function withoutTested(spec: RatingSpec, set: QuestionSet, accepted: readonly RuleSource[] = []): RatingSpec {
  if (accepted.length === 0 || (spec.noItemTexts === undefined && spec.items.every((item) => item.leftTexts === undefined))) return spec;
  const { textOf } = questionWords(set);
  const open = (one: LeftText): LeftText[] => {
    if (one.notes === undefined) return [one];
    const notes = one.notes.filter(({ note }) => !isTested(note, accepted, textOf));
    const words = one.words.filter((word) => notes.some(({ note }) => contentWords(note).includes(word)));
    const { isLimit: _, ...rest } = one;
    return notes.length === 0 ? [] : [{ ...rest, ...limitOf(words), words, notes, text: notes.map(({ row, note }) => `${row}: ${note}`).join("; ") }];
  };
  return { ...spec, ...(spec.noItemTexts === undefined ? {} : { noItemTexts: withoutTestedTables(spec.noItemTexts, accepted) }), items: spec.items.map((item): RatingItem => (item.leftTexts === undefined ? item : { ...item, leftTexts: item.leftTexts.flatMap(open) })) };
}
