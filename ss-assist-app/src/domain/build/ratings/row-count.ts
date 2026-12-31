import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { contentWords, stemsOf } from "./price-words";
import type { GivenItem } from "./reply";

// A loading by the number of rows of a table, such as the claims that the client lists (slice 12 Part B Task 24). SchemeServe has a condition
// for it (F36). An item names the count as "<Table>_RowCount", which is also the name of the answer that SchemeServe keeps.
// A MultiPage is not here: its rows are the properties, and a case of the examples has them as properties.

export const rowCountName = (table: string): string => `${table}_RowCount`;

export const isCounted = (controlType: string | null): boolean => parseControlType(controlType) === "TableControl";

type CountedTable = { name: string; text: string; page: string };
const tablesOf = ({ questionPages }: QuestionSet): CountedTable[] =>
  questionPages.flatMap(({ pageTitle, questions }) => questions.flatMap(({ formName, controlType, text }) => (formName !== null && isCounted(controlType) ? [{ name: formName, text: text ?? "", page: pageTitle ?? "" }] : [])));

// "The number of claims or losses in the last five years" counts claims or losses.
const COUNT_OF = /\b(?:number|count) of\s+(.+?)(?=\s+(?:in|at|by|with|for|from|on|of|used|that|which|who|during|over|within|made|since)\b|[.,;:(]|$)|\bhow many\s+(.+?)(?=\s+(?:in|at|by|with|for|from|on|of|has|have|had|did|does|do|were|was|are|is|during|over|within|since)\b|[.,;:(?]|$)/i;
// The last word of each thing is its noun: "previous claims" is about claims.
function nounsOf(fact: string): string[] {
  const [, first, second] = COUNT_OF.exec(fact) ?? [];
  return (first ?? second ?? "").split(/\s+(?:or|and)\s+/i).flatMap((thing) => stemsOf(contentWords(thing).at(-1) ?? ""));
}

function tableOf(fact: string, set: QuestionSet): string | undefined {
  const nouns = nounsOf(fact);
  const [one, ...others] = tablesOf(set).filter(({ name, text }) => {
    const words = new Set(stemsOf(`${text} ${name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ")}`));
    return nouns.some((noun) => words.has(noun));
  });
  return one !== undefined && others.length === 0 ? one.name : undefined;
}

// The item with the count of a table in place of a fact that no question asks. counted: the words of the specification for the count.
export function withRowCount(given: GivenItem, set: QuestionSet): { given: GivenItem; counted?: string } {
  if (given.basis !== "loading") return { given };
  const open = given.factors.flatMap(({ question, fact }, index) => (question === null ? [{ index, fact, table: tableOf(fact, set) }] : []));
  const [one, ...others] = open;
  if (one?.table === undefined || others.length > 0 || given.cells.some(({ when }) => when[one.index]?.answers != null)) return { given };
  const question = rowCountName(one.table);
  return { given: { ...given, factors: given.factors.map((factor, index) => (index === one.index ? { ...factor, question } : factor)) }, counted: one.fact };
}

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const PERIOD = new RegExp(String.raw`\b(?:last|past|previous|preceding)\s+(\d+|${NUMBERS.join("|")})?\s*(year|month)s?\b`, "gi");
// The periods of a text in months.
const periodsOf = (text: string): number[] => [...new Set([...text.matchAll(PERIOD)].map(([, number = "1", unit = ""]) => (NUMBERS.indexOf(number.toLowerCase()) + 1 || Number(number)) * (unit.toLowerCase() === "year" ? 12 : 1)))];
const periodText = (months: number) => { const [count, unit] = months % 12 === 0 ? [months / 12, "year"] : [months, "month"]; return count === 1 ? `the last ${unit}` : `the last ${count} ${unit}s`; };
const list = new Intl.ListFormat("en-GB");

// What the person must know about the count. blocks: the table can have rows that the specification does not count, or too few rows.
export function countAsk(table: string, counted: string, source: string, set: QuestionSet): { reason: string; does: string; blocks?: true } | undefined {
  const found = tablesOf(set).find(({ name }) => name === table);
  if (found === undefined) return undefined;
  const own = periodsOf(counted);
  const wanted = own.length > 0 ? own : periodsOf(source);
  const asked = periodsOf(found.text).length > 0 ? periodsOf(found.text) : periodsOf(found.page);
  const start = `Assist counts the rows of "${found.text.trim() || table}"`;
  const does = "Count each row";
  if (wanted.length === asked.length && wanted.every((months) => asked.includes(months))) return { reason: `${start}.`, does };
  const spec = wanted.length === 0 ? "and the specification gives no period." : `and the specification counts ${list.format(wanted.map(periodText))} only.`;
  const says = asked.length === 0 ? "The table does not say that." : `The table asks for ${list.format(asked.map(periodText))}.`;
  return { reason: `${start}, ${spec} ${says}`, does, blocks: true };
}
