import { parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import { choiceOptionsOf, decodeEntities } from "../quote/quote-answers";
import { isCalendarIso } from "./derived";
import { controlOf } from "./manual-rows";
import { upper as fold } from "./rule-match";
import { TICKED } from "./tick-box";
import { isPlaceholder, setBehaviour, type QuestionBehaviour, type QuoteType } from "./set-behaviour";

// Task 9u (Nic, 2026-11-30): scheme conventions. A convention is a row of scheme configuration: a question name, a
// value, a condition, and a basis. It holds no case or client data. resolve.ts prefills a decision with a convention,
// like a Clef choice: the decision stays open, and the value goes into the draft only on the person's accept.
// A convention never overwrites an answer of a fact, a default, the case, the person, Clef, or code.

// One row as the source gives it. Code checks it against the set before any use (checkConventions).
export type ConventionRow = { question: string; value: string; condition: string; basis: string };

// The conditions that code knows. no-answer: the question has no answer. The format leaves room for more, such as a
// condition on the value of another question.
export type ConventionCondition = "no-answer";

// A row that code checked. question is the name of the set. value is the option of a choice question, or a value that
// is valid for the control type.
export type Convention = { question: string; value: string; condition: ConventionCondition; basis: string };

// What a decision shows: the value and the basis.
export type ConventionView = { value: string; basis: string };

const CONDITIONS: readonly string[] = ["no-answer"];

// A number as Core's number questions take it: digits, with an optional sign and decimal part.
const NUMBER = /^-?\d+(\.\d+)?$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

// The rows of a local file: a JSON array of objects with the text fields question, value, condition, and basis. One bad
// row refuses the whole file, because a file is edited by hand and a bad row shows an error in it.
export function parseConventionRows(value: unknown): ConventionRow[] | null {
  if (!Array.isArray(value)) return null;
  const rows: ConventionRow[] = [];
  for (const item of value) {
    if (!isObject(item)) return null;
    const { question, value: rowValue, condition, basis } = item;
    if (!isText(question) || !isText(rowValue) || !isText(condition) || !isText(basis)) return null;
    rows.push({ question: question.trim(), value: rowValue, condition: condition.trim(), basis: basis.trim() });
  }
  return rows;
}

// The rows of the scheme lookup. The lookup reader keeps no column names (client/data-lookups.ts), so code reads the
// columns by position: Question, Value, Condition, Basis. A row with an empty cell in these columns is bad, and the
// source row counts it.
export function conventionRowsOfLookup(rows: readonly (readonly (string | null)[])[]): { rows: ConventionRow[]; bad: number } {
  const found: ConventionRow[] = [];
  let bad = 0;
  for (const row of rows) {
    const [question, value, condition, basis] = row;
    if (!isText(question) || !isText(value) || !isText(condition) || !isText(basis)) {
      bad += 1;
      continue;
    }
    found.push({ question: question.trim(), value, condition: condition.trim(), basis: basis.trim() });
  }
  return { rows: found, bad };
}

// The option that a value names: the option itself, else the one option that its decoded HTML entities give (the rule
// of Task 9q for a default). A placeholder is never an option.
function fitOption(value: string, options: readonly string[]): string | null {
  const real = options.filter((option) => !isPlaceholder(option));
  if (real.includes(value)) return value;
  const decoded = decodeEntities(value);
  if (decoded === value) return null;
  const matches = real.filter((option) => option === decoded);
  return matches.length === 1 ? matches[0]! : null;
}

// The value to send for a row on its question, or null when the value is not valid for the control type.
function fittedValue(value: string, behaviour: QuestionBehaviour, choiceOptions: ReadonlyMap<string, readonly string[]>): string | null {
  const control = controlOf(parseControlType(behaviour.controlType), behaviour);
  switch (control.kind) {
    case "options":
      return fitOption(value, control.options);
    case "lookup": {
      // A FileLookup takes the options of its data lookup. When the browser did not read it, code cannot check the value.
      const options = choiceOptions.get(behaviour.name.toLowerCase());
      return options === undefined ? null : fitOption(value, options);
    }
    case "tick":
      return value === TICKED ? value : null;
    case "date":
      return isCalendarIso(value) ? value : null;
    case "number":
      return NUMBER.test(value.trim()) ? value.trim() : null;
    case "text":
      return value.trim() === "" ? null : value;
  }
}

// The rows that code can use, by question name in upper case, and the count of rows that it cannot use: an unknown
// condition, an unknown question, a value that is not valid for the question, or a question with more than one row.
// lookups holds the options of each data lookup that the browser read, by lookup id.
export function checkConventions(
  rows: readonly ConventionRow[],
  set: QuestionSet,
  quoteType: QuoteType,
  lookups?: ReadonlyMap<string, readonly string[]>,
): { usable: Map<string, Convention>; unused: number } {
  const behaviours = new Map<string, QuestionBehaviour>();
  for (const page of setBehaviour(set, quoteType).pages) {
    for (const question of page.questions) if (!behaviours.has(fold(question.name))) behaviours.set(fold(question.name), question);
  }
  const choiceOptions = choiceOptionsOf(set, lookups);
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(fold(row.question), (counts.get(fold(row.question)) ?? 0) + 1);
  const usable = new Map<string, Convention>();
  let unused = 0;
  for (const row of rows) {
    const key = fold(row.question);
    const behaviour = behaviours.get(key);
    const value = behaviour === undefined ? null : fittedValue(row.value, behaviour, choiceOptions);
    if (behaviour === undefined || value === null || !CONDITIONS.includes(row.condition) || counts.get(key) !== 1) {
      unused += 1;
      continue;
    }
    usable.set(key, { question: behaviour.name, value, condition: "no-answer", basis: row.basis });
  }
  return { usable, unused };
}

// The decision kinds that a convention can prefill. A conflict never: two facts give it values.
const PREFILLED: readonly string[] = ["required", "invalid", "misfit"];

// The part of a decision that conventionFor reads. resolve.ts gives it, so this file does not import resolve.ts.
type DecisionShape = { kind: string; name: string; parts: readonly { name: string }[]; control: { kind: string; options?: readonly string[] } };

type AnswerContext = {
  conventions?: ReadonlyMap<string, Convention>;
  // The answers of the mapped facts.
  answers: readonly { name: string; value: string }[];
  // The defaults of the body, with the case answers over them for an adjustment.
  defaults?: Readonly<Record<string, string>>;
  // The draft: the answers of the person, of Clef, of code, and an accepted convention.
  draft: ReadonlyMap<string, { value: string; source: string }>;
};

// The convention that prefills a decision, or null. The condition no-answer holds when no fact, no default, no case
// answer, and no answer of the person, of Clef, or of code gives the question a value. An accepted convention in the
// draft does not count, so the decision keeps its convention after the accept. A decision with a value that code
// derived, or with a proposal of Clef, gets no convention: that value comes from the submission. The value must be an
// option of the decision's own control, because a misfit decision can offer fewer options (Task 9q, 1c).
export function conventionFor(decision: DecisionShape, proposals: { derived: unknown; clef: unknown }, context: AnswerContext): ConventionView | null {
  const { conventions } = context;
  if (conventions === undefined || !PREFILLED.includes(decision.kind)) return null;
  const part = decision.parts.length === 1 ? decision.parts[0]! : undefined;
  if (part === undefined || fold(part.name) !== fold(decision.name)) return null;
  const convention = conventions.get(fold(decision.name));
  if (convention === undefined || proposals.derived !== null || proposals.clef !== null) return null;
  const name = fold(decision.name);
  const given = (value: string) => value.trim() !== "";
  // For a tick box, an empty answer of a fact or of the person is an answer: the box is not ticked.
  const answered = (value: string) => given(value) || decision.control.kind === "tick";
  if (context.answers.some((answer) => fold(answer.name) === name && answered(answer.value))) return null;
  if (Object.entries(context.defaults ?? {}).some(([key, value]) => fold(key) === name && given(value))) return null;
  for (const [key, answer] of context.draft) if (fold(key) === name && answer.source !== "convention" && answered(answer.value)) return null;
  const { control } = decision;
  if (control.kind === "no-options") return null;
  if (control.kind === "options" && !(control.options ?? []).includes(convention.value)) return null;
  return { value: convention.value, basis: convention.basis };
}
