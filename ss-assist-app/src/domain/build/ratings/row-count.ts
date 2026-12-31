import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { sentencesOf } from "./left-over";
import { contentWords, stemsOf } from "./price-words";
import type { GivenItem } from "./reply";

// A loading by the number of rows of a table, such as the claims that the client lists (slice 12 Part B Task 24). SchemeServe has a condition
// for it (F36). An item names the count as "<Table>_RowCount", which is also the name of the answer that SchemeServe keeps.
// A MultiPage is not here: its rows are the properties, and a case of the examples has them as properties.
//
// Assist counts each row of the table. That is right without a question only when the specification counts each thing of the table, and in the
// same period. Code knows this for a few clear texts. The person answers for each other text.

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

// The forms of a noun: "claim" and "claims", "loss" and "losses".
const formsOf = (noun: string) => `${noun.replace(/(ss|x|z|ch|sh)e$/, "$1").replace(/y$/, "(?:y|ie)")}(?:e?s)?`;
function tableOf(fact: string, set: QuestionSet): string | undefined {
  const nouns = nounsOf(fact);
  const [one, ...others] = tablesOf(set).filter(({ name, text }) => {
    const words = `${text} ${name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replaceAll("_", " ")}`;
    return nouns.some((noun) => new RegExp(String.raw`\b${formsOf(noun)}\b`, "i").test(words));
  });
  return one !== undefined && others.length === 0 ? one.name : undefined;
}

// The item with the count of a table in place of a fact that no question asks. counted: the words of the model for the count.
export function withRowCount(given: GivenItem, set: QuestionSet): { given: GivenItem; counted?: string } {
  if (given.basis !== "loading") return { given };
  const open = given.factors.flatMap(({ question, fact }, index) => (question === null ? [{ index, fact, table: tableOf(fact, set) }] : []));
  const [one, ...others] = open;
  if (one?.table === undefined || others.length > 0 || given.cells.some(({ when }) => when[one.index]?.answers != null)) return { given };
  const question = rowCountName(one.table);
  return { given: { ...given, factors: given.factors.map((factor, index) => (index === one.index ? { ...factor, question } : factor)) }, counted: one.fact };
}

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const COUNT = String.raw`(?:\d+|no|${NUMBERS.join("|")})`;
const PERIOD = new RegExp(String.raw`\b(?:in|over|during|within)\s+the\s+(?:last|past|previous|preceding)\s+(?:(\d+|${NUMBERS.join("|")})\s+)?(year|month)s?\b`, "gi");
// The period of a text in months. "none": no word of the text is about time. Undefined: code cannot read it.
const TIME = /\b(?:years?|months?|weeks?|days?|dates?|since|before|after|until|recent\w*|ever|last|past|previous\w*|preceding|period|annual\w*|start\w*|renewal)\b/i;
function periodOf(text: string): number | "none" | undefined {
  const found = [...new Set([...text.matchAll(PERIOD)].map(([, number = "1", unit = ""]) => (NUMBERS.indexOf(number.toLowerCase()) + 1 || Number(number)) * (unit.toLowerCase() === "year" ? 12 : 1)))];
  if (TIME.test(text.replace(PERIOD, " ")) || found.length > 1) return undefined;
  return found[0] ?? "none";
}

// The words that a clear text can have beside the nouns. A table: "Details of each claim or loss". The specification: "No claims at all",
// "One claim, no change", "Two or more claims, add 15%".
const nounPattern = (nouns: readonly string[]) => { const one = nouns.map(formsOf).join("|"); return `(?:${one})(?:\\s+(?:or|and)\\s+(?:${one}))*`; };
const isClearTable = (text: string, nouns: readonly string[]) => new RegExp(String.raw`^\s*(?:(?:details|list|history)\s+of\s+)?(?:(?:each|every|all|any|the|your)\s+)*${nounPattern(nouns)}\s*[.:]?\s*$`, "i").test(text.replace(PERIOD, " "));
function isClearSource(text: string, nouns: readonly string[]): boolean {
  const noun = new RegExp(String.raw`\b${nounPattern(nouns)}\b`, "gi");
  const parts = text.replace(PERIOD, " ").split(/[.,;:|\n]|(?<=\s)(?=add\b|gives?\b|adds?\b|earns?\b|gets?\b)/i).filter((part) => part.search(noun) !== -1);
  const clear = new RegExp(String.raw`^\s*(?:[-*•]\s+)?(?:(?:the\s+)?number of\s+)?(?:(?:${COUNT}|any|each|or more|to|or)\s+)*${nounPattern(nouns)}(?:\s+at all)?\s*$`, "i");
  return parts.length > 0 && parts.every((part) => clear.test(part));
}

// What the person must know about the count. blocks: the table can have rows that the specification does not count, or too few rows. source: the
// text of the specification, because the words of the model can leave a part of it out.
export function countAsk(table: string, counted: string, source: string, set: QuestionSet): { reason: string; does: string; blocks?: true } | undefined {
  const found = tablesOf(set).find(({ name }) => name === table);
  if (found === undefined) return undefined;
  const text = found.text.trim() || table;
  const nouns = nounsOf(counted);
  const [own, asked] = [periodOf(source), periodOf(found.text)];
  const does = "Count each row";
  const start = `Assist counts each row of "${text}".`;
  // The model can add a thing to its words for the count, so the text of the specification and the text of the table must both have each one.
  const hasEach = nouns.every((noun) => [source, found.text].every((one) => new RegExp(String.raw`\b${formsOf(noun)}\b`, "i").test(one)));
  if (own !== undefined && own === asked && hasEach && isClearTable(found.text, nouns) && isClearSource(source, nouns)) return { reason: start, does };
  const quote = sentencesOf(source).map((one) => one.replace(/\.$/, "")).join("; ");
  return { reason: `${start} The specification says: "${quote}". Say if each row counts.`, does, blocks: true };
}
