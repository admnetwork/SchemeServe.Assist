import type { QuestionSet } from "../../question-set/types";
import type { RuleSource } from "../rules/record";
import type { SpecUnit } from "../rules/units";
import type { LeftText } from "./items";
import { contentWords, stemsOf } from "./price-words";
import { questionWords } from "./questions";
import type { RateUnitState } from "./read";
import type { NoRate } from "./reply";
import { hasPriceWord } from "./units";

// The tables with an amount or a percentage that no item uses (slice 12 Part B Task 24). The model can say that a table of prices is a summary or
// a rule. Without a line here, the rating then has a price that is too low, and nobody sees it. Each table gives one line of the grouped list.
//
// A table of limits is not a price. Code knows this only when an accepted rule tests the number, or when a question has it as an answer. With a
// doubt, the line stays.

const AMOUNTS = /(?:[£€$]|\b(?:GBP|EUR|USD))\s?[0-9][0-9,]*(?:\.[0-9]+)?|[0-9]+(?:\.[0-9]+)?\s?(?:%|per ?cent\b)/gi;
const PLAIN = /^[0-9][0-9,]*(?:\.[0-9]+)?$/;
const HAS_SIGN = /[£€$%‰]|\b(?:GBP|EUR|USD|per ?cent(?:age)?s?|amounts?)\b/i;
const numberOf = (amount: string) => Number(/[0-9][0-9,]*(?:\.[0-9]+)?/.exec(amount)![0].replaceAll(",", ""));

// The amounts of a unit. A number with no sign is one when the header of its column says so, such as "Rate per mille".
export function amountsOf({ source, text, cells, header }: SpecUnit): string[] {
  if (source !== "row") return text.match(AMOUNTS) ?? [];
  return cells.flatMap((cell, at) => {
    const own = cell.match(AMOUNTS) ?? [];
    const title = header[at] ?? "";
    return own.length > 0 || at === 0 || !PLAIN.test(cell.trim()) || !(HAS_SIGN.test(title) || hasPriceWord(title)) ? own : [cell.trim()];
  });
}

const REASONS: Readonly<Record<NoRate["reason"], string>> = {
  question: "it is about the questions",
  rule: "it is a rule",
  document: "it is about a document",
  "test-case": "it is a test case",
  "open-point": "it is an open point",
  summary: "it is a summary of another part",
  method: "it is a method",
  "other-subject": "it is about another subject",
};
const list = new Intl.ListFormat("en-GB");
const MOST = 6;
const some = (all: readonly string[]) => list.format(all.length > MOST ? [...all.slice(0, MOST - 1), `${all.length - MOST + 1} more`] : all);

// Two tables with no header can be in one section. Then only rows that are after each other are one table.
function tablesOf(states: readonly RateUnitState[]): RateUnitState[][] {
  const tables = new Map<string, RateUnitState[]>();
  let place = 0;
  states.forEach((one, index) => {
    if (one.unit.source !== "row") return;
    const before = states[index - 1]?.unit;
    if (before?.source !== "row" || before.sectionId !== one.unit.sectionId) place += 1;
    const key = JSON.stringify([one.unit.sectionId, one.unit.header, one.unit.header.length === 0 ? place : 0]);
    tables.set(key, [...(tables.get(key) ?? []), one]);
  });
  return [...tables.values()];
}

// True when a question has each amount of the row as an answer, and the row names that question.
function isLimitOf({ cells, header, text }: SpecUnit, amounts: readonly number[], set: QuestionSet): boolean {
  if ([...header, text].some(hasPriceWord)) return false;
  const { textOf } = questionWords(set);
  const words = stemsOf(contentWords(cells.join(" ")).join(" "));
  const fields = set.questionPages.flatMap(({ questions }) => questions).flatMap(({ formName, options, columns }) => [{ name: formName ?? "", options: options ?? [] }, ...columns.map((column) => ({ name: `${formName}_${column.formName}`, options: column.options ?? [] }))]);
  return fields.some(({ name, options }) => {
    const answers = options.flatMap(({ value }) => (value !== null && /^\D*[0-9][0-9,]*(?:\.[0-9]+)?\D*$/.test(value) ? [numberOf(value)] : []));
    const named = stemsOf(contentWords(textOf(name)).join(" "));
    return amounts.every((amount) => answers.includes(amount)) && named.length > 0 && named.every((word) => words.includes(word));
  });
}

export function unusedTables(states: readonly RateUnitState[], set: QuestionSet): LeftText[] {
  return tablesOf(states).flatMap((rows): LeftText[] => {
    // A table that an item uses in part has its own questions. A call that did not end has its own line.
    if (!rows.every(({ state }) => state === "no-rate" || state === "not-built") || rows.some(({ items }) => items.length > 0)) return [];
    const open = rows.map(({ unit }) => ({ unit, amounts: amountsOf(unit) })).filter(({ unit, amounts }) => amounts.length > 0 && !isLimitOf(unit, amounts.map(numberOf), set));
    if (open.length === 0) return [];
    const { sectionTitle, header } = rows[0]!.unit;
    const words = [...new Set(open.flatMap(({ amounts }) => amounts))];
    const reasons = [...new Set(rows.flatMap(({ reason }) => (reason === null ? [] : [REASONS[reason]])))];
    const name = header.length === 0 ? "A table with no header" : `The table "${header.join(" | ")}"`;
    return [
      {
        section: sectionTitle,
        text: `${name} has ${rows.length} ${rows.length === 1 ? "row" : "rows"} with ${some(words)}, and no price of the rating uses a row. ${reasons.length === 0 ? "The model gave no reason." : `The model said that ${list.format(reasons)}.`}`,
        words,
        cells: [],
        table: { rows: open.map(({ unit, amounts }) => ({ unitId: unit.id, text: unit.text, amounts: amounts.map(numberOf), hasPriceWord: [...unit.header, unit.text].some(hasPriceWord) })) },
      },
    ];
  });
}

// Takes away the tables whose rows the accepted rules test. The rule must test each number of the row, and it must be the rule of the row or
// name the same thing. A row with a word of a price stays, because its number can be equal to the number of a rule by chance.
export function withoutTestedTables(texts: readonly LeftText[], set: QuestionSet, accepted: readonly RuleSource[]): LeftText[] {
  const { textOf } = questionWords(set);
  const rules = accepted.map(({ result }) => {
    const tests = result.rules.flat();
    return { unitId: result.unitId, numbers: tests.flatMap(({ testValue }) => (testValue.trim() === "" ? [] : [Number(testValue)])), about: new Set(stemsOf(tests.map(({ question, column }) => textOf(column === null ? question : `${question}_${column}`)).join("\n"))) };
  });
  return texts.filter(({ table }) =>
    table === undefined || !table.rows.every((row) => {
      const things = stemsOf(contentWords(row.text).filter((word) => word.length > 3).join(" "));
      const own = rules.filter(({ unitId, about }) => unitId === row.unitId || things.some((thing) => about.has(thing)));
      return !row.hasPriceWord && row.amounts.every((amount) => own.some(({ numbers }) => numbers.includes(amount)));
    }),
  );
}

// The titles of the sections that the model did not get and that have an amount.
export const notSentTitles = (notSent: readonly SpecUnit[]): string[] => [...new Set(notSent.filter((unit) => amountsOf(unit).length > 0).map(({ sectionTitle }) => sectionTitle.trim() || "A part with no title"))];
export const notSentText = (titles: readonly string[]): string => `Assist did not look for prices in these sections, because they have no word of a price. Each one has an amount or a percentage: ${list.format(titles.map((title) => `"${title}"`))}.`;
