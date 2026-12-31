import type { RuleSource } from "../rules/record";
import type { SpecUnit } from "../rules/units";
import type { LeftText } from "./items";
import type { RateUnitState } from "./read";
import type { NoRate } from "./reply";
import { hasPriceWord } from "./units";

// The tables with an amount or a percentage that no item uses (slice 12 Part B Task 24). The model can say that a table of prices is a summary or
// a rule. Without a line here, the rating then has a price that is too low, and nobody sees it. Each table gives one line of the grouped list.
//
// A table of limits is not a price. Code knows this only when each row gave an accepted rule and no word of a price is there. With a doubt, the line stays.

const AMOUNTS = /(?:[£€$]|\b(?:GBP|EUR|USD))\s?[0-9][0-9,]*(?:\.[0-9]+)?|[0-9]+(?:\.[0-9]+)?\s?(?:%|per ?cent\b)/gi;
const PLAIN = /^[0-9][0-9,]*(?:\.[0-9]+)?$/;
const HAS_SIGN = /[£€$%‰]|\b(?:GBP|EUR|USD|per ?cent(?:age)?s?|amounts?)\b/i;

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
const NO_REASON = "The model gave no reason.";
const saidText = (reasons: readonly string[]) => (reasons.length === 0 ? NO_REASON : `The model said that ${list.format(reasons)}.`);
// Why the model gave no item for a unit. Undefined: the model did not refuse it.
export const refusalOf = ({ state, reason }: Pick<RateUnitState, "state" | "reason">): string | undefined => (state !== "no-rate" && state !== "not-built" ? undefined : saidText(reason === null ? [] : [REASONS[reason]]));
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

export function unusedTables(states: readonly RateUnitState[]): LeftText[] {
  return tablesOf(states).flatMap((rows): LeftText[] => {
    // A table that an item uses in part has its own questions. A call that did not end has its own line.
    if (!rows.every(({ state }) => state === "no-rate" || state === "not-built") || rows.some(({ items }) => items.length > 0)) return [];
    const open = rows.map(({ unit }) => ({ unit, amounts: amountsOf(unit) })).filter(({ unit, amounts }) => amounts.length > 0);
    if (open.length === 0) return [];
    const { sectionTitle, header } = rows[0]!.unit;
    const words = [...new Set(open.flatMap(({ amounts }) => amounts))];
    const reasons = [...new Set(rows.flatMap(({ reason }) => (reason === null ? [] : [REASONS[reason]])))];
    const name = header.length === 0 ? "A table with no header" : `The table "${header.join(" | ")}"`;
    return [
      {
        section: sectionTitle,
        text: `${name} has ${rows.length} ${rows.length === 1 ? "row" : "rows"} with ${some(words)}, and no price of the rating uses a row. ${saidText(reasons)}`,
        words,
        cells: [],
        table: { unitIds: open.map(({ unit }) => unit.id), ...([sectionTitle, ...header, ...open.map(({ unit }) => unit.text)].some(hasPriceWord) ? { hasPriceWord: true as const } : {}) },
      },
    ];
  });
}

// Takes away a table when each of its rows with an amount gave an accepted rule. Equal numbers and equal words are no proof: a rule "more than
// 25%" can stand beside a loading of 25%. A line that is not necessary costs one answer, and a table with no line gives a wrong price.
// A row can be a rule and a price, such as "25% loading, referral". So a table with a word of a price stays, also with its own rules.
export function withoutTestedTables(texts: readonly LeftText[], accepted: readonly RuleSource[]): LeftText[] {
  const used = new Set(accepted.map(({ result }) => result.unitId));
  return texts.filter(({ table }) => table === undefined || table.hasPriceWord || !table.unitIds.every((id) => used.has(id)));
}

// The titles of the sections that the model did not get and that have an amount.
export const notSentTitles = (notSent: readonly SpecUnit[]): string[] => [...new Set(notSent.filter((unit) => amountsOf(unit).length > 0).map(({ sectionTitle }) => sectionTitle.trim() || "A part with no title"))];
export const notSentText = (titles: readonly string[]): string => `Assist did not look for prices in these sections, because they have no word of a price. Each one has an amount or a percentage: ${list.format(titles.map((title) => `"${title}"`))}.`;
