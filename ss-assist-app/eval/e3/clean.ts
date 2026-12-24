import { foldWhiteSpace, type Disposition, type Mapping } from "../../src/domain/ingest/facts";
import { findPersonal, type ModelItem } from "../../src/domain/privacy/find";
import { dateOf } from "../../src/domain/privacy/made-up-values";
import { cleanCopy, readSource, reviewValues, type CleanCopy } from "../../src/domain/privacy/replace";
import { restorer, type Restorer } from "../../src/domain/privacy/restore";
import type { E3Cases } from "./score";

// E3 on a clean copy (slice 13 Task 44). The model gets the clean copy of each submission. Code puts the real values back, and
// the scorer then uses the same answer key as for the original text. So the two scores compare.
// The list of the names comes from the answer key and from the forms that code finds, not from a model. E3 thus measures the
// mapping, and "pnpm eval:personal" measures the search. A name that is not in the key stays in the text. The data is made up.

type E3Case = E3Cases["cases"][number];
export type CleanCase = { original: string; copy: CleanCopy; back: Restorer };

const NAMES = /name|address|agent|broker|director|insured|contact|lender|interest/i;
// The answer to a question such as "Is there an interested party?" is no name.
const NOT_A_NAME = /^\s*(?:yes|no|none|n\/a|unknown)\s*$/i;
const partsOf = (value: E3Case["facts"][number]["value"]): string[] => (typeof value === "string" ? [value] : Object.values(value));

export function cleanCase(item: Pick<E3Case, "facts">, original: string): CleanCase {
  const items = item.facts.flatMap(({ label, quote, value, destination }): ModelItem[] => {
    const about = `${label} ${"name" in destination ? destination.name : ""}`;
    if (!NAMES.test(about)) return [];
    const kind = /address/i.test(about) ? "Address" : "Person";
    return [partsOf(value).join(" "), ...partsOf(value)].filter((text) => /\p{L}{3}/u.test(text) && !NOT_A_NAME.test(text) && quote.includes(text)).map((text) => ({ kind, quote: text }));
  });
  const source = readSource(original, false);
  const copy = cleanCopy(source, reviewValues(findPersonal(original, items).values, original), new Map(), 7);
  return { original, copy, back: restorer(original, copy) };
}

export type CleanRun = { texts: Map<string, string>; restore: (caseId: string, mapping: Mapping) => Mapping; open: Map<string, number>; notOffered: Map<string, number> };

// open counts the answers of each case that code could not put back. Each one is a decision for the person, so the scorer gets
// it as an open question. notOffered counts the answers with a number that the quote does not hold. The product shows no value for
// such an answer when code cannot prove it. The scorer gets the number of the model, as for the original text.
export function cleanRun({ cases }: E3Cases, submissions: ReadonlyMap<string, string>): CleanRun {
  const made = new Map(cases.map((item) => [item.id, cleanCase(item, submissions.get(item.submission) ?? "")]));
  const open = new Map<string, number>();
  const notOffered = new Map<string, number>();
  return {
    texts: new Map(cases.map(({ id, submission }) => [submission, made.get(id)!.copy.text])),
    open,
    notOffered,
    restore: (caseId, mapping) => {
      const { facts, dispositions } = made.get(caseId)!.back.restore(mapping).mapping;
      open.set(caseId, dispositions.filter((item) => item.state === "mapped" && item.notRestored).length);
      notOffered.set(caseId, dispositions.filter((item) => item.state === "mapped" && item.notOffered === "number").length);
      return {
        facts: facts.map(({ place: _place, ...fact }) => fact),
        dispositions: dispositions.map((item): Disposition => {
          if (item.state !== "mapped") return item;
          if (item.notRestored) return { factId: item.factId, state: "needs clarification", question: "Assist could not put the real value back.", destination: item.destination };
          // The scorer takes the fields of a model reply only.
          const { notOffered: _mark, ...answer } = item;
          return answer;
        }),
      };
    },
  };
}

// The text of the copy for a text of the original.
function inCopy({ original, copy }: CleanCase, text: string, from = 0): string {
  const start = original.indexOf(text, from);
  if (start === -1) return text;
  let result = "";
  let at = start;
  const end = start + text.length;
  for (const edit of copy.edits) {
    if (edit.end <= start || edit.start >= end) continue;
    result += original.slice(at, Math.max(at, edit.start)) + edit.out;
    at = edit.end;
  }
  return result + original.slice(at, Math.max(at, end));
}

// changed counts the answers whose value is not that of the original in the copy.
export type PerfectScore = { right: number; changed: number; open: string[]; wrong: string[] };

// The answers of a model that makes no mistake: each fact of the key as the copy has it. It needs no model, so it measures the
// restore step alone.
export function perfectAnswers(item: Pick<E3Case, "facts">, made: CleanCase): PerfectScore {
  const score: PerfectScore = { right: 0, changed: 0, open: [], wrong: [] };
  for (const { label, quote, value, destination } of item.facts) {
    const start = made.original.indexOf(quote);
    if (start === -1) continue;
    const change = (text: string): string => {
      if (quote.includes(text)) return inCopy(made, text, start);
      const moved = made.copy.edits.find((edit) => edit.start >= start && edit.end <= start + quote.length && dateOf(made.original.slice(edit.start, edit.end)) === text);
      return moved === undefined ? text : (dateOf(moved.out) ?? text);
    };
    const given = typeof value === "string" ? change(value) : Object.fromEntries(Object.entries(value).map(([part, text]) => [part, change(text)]));
    if (JSON.stringify(given) !== JSON.stringify(value)) score.changed += 1;
    const cleanQuote = inCopy(made, quote, start);
    // A model gives text of the quote as the value of a fact. An answer that needs a step more, such as Yes, is not in the quote.
    const text = typeof given === "string" ? given : Object.values(given).join(" ");
    const isInQuote = foldWhiteSpace(quote) !== made.back.restore({ facts: [{ id: "fact-1", topic: "submission", label, value: text, source: "submission", quote: cleanQuote }], dispositions: [] }).mapping.facts[0]!.value;
    const factValue = isInQuote ? text : cleanQuote;
    const { mapping } = made.back.restore({
      facts: [{ id: "fact-1", topic: "submission", label, value: factValue, source: "submission", quote: cleanQuote }],
      dispositions: [{ factId: "fact-1", state: "mapped", destination: destination as never, value: given, conversion: label }],
    });
    const answer = mapping.dispositions[0]!;
    if (answer.state === "mapped" && answer.notRestored) score.open.push(label);
    else if (answer.state === "mapped" && JSON.stringify(answer.value) === JSON.stringify(value)) score.right += 1;
    else score.wrong.push(`${label}: ${JSON.stringify("value" in answer ? answer.value : answer)} for ${JSON.stringify(value)}`);
  }
  return score;
}
