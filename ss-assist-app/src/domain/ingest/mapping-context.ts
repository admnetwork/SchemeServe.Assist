import { COMPARISON_TYPES, DISPLAY_TRIGGER_ACTIONS, RULE_DATA_TYPES } from "../question-set/types";
import { isLongList } from "./long-lists";
import { withoutNeverShown, type NeverShown } from "./never-show";
import type { DefaultBehaviour, OptionsBehaviour, PageBehaviour, QuestionBehaviour, RuleBehaviour, SetBehaviour, TriggerBehaviour } from "./set-behaviour";

// The curated context of the map-submission task (slice 5 Task 9). Spec: docs/specs/doing/slice-5-ingestion-and-quotes.md,
// "The curated context carries the question set's behaviour". It holds the set behaviour of one quote type: for each
// question its options, its default, its display triggers, and its required flag. A FileLookup names its lookup, and
// lookups holds the options of each lookup that the browser read, by lookup id. It holds no answer, no case, no
// client, and no id of a scheme, a case, a client, or an agent. The browser builds it. The act route reads it with
// readMappingContext.

export type MappingContext = { pages: PageBehaviour[]; lookups: Record<string, string[]> };

// The lookup ids that the questions of the pages name, once each, in page order.
export function namedLookupIds(pages: readonly PageBehaviour[]): string[] {
  const ids = new Set<string>();
  for (const page of pages) for (const question of page.questions) if (question.options.kind === "lookup") ids.add(question.options.lookupId);
  return [...ids];
}

// The options of a question in the context. A list or a read lookup with more options than one Clef call takes becomes
// a long list with no options (Nic, 2026-11-27).
function contextOptions(options: OptionsBehaviour, get: (id: string) => readonly string[] | undefined): OptionsBehaviour {
  if (options.kind === "list" && isLongList(options.values)) return { kind: "long-list" };
  if (options.kind === "lookup") {
    const read = get(options.lookupId);
    if (read !== undefined && isLongList(read)) return { kind: "long-list" };
  }
  return options;
}

// The context of the pages, with the options of each read lookup that the pages name. A long list goes with no
// options, and its lookup is not in lookups.
export function contextOfPages(pages: PageBehaviour[], lookups: ReadonlyMap<string, readonly string[]> | Readonly<Record<string, readonly string[]>>): MappingContext {
  const get = (id: string) => (lookups instanceof Map ? lookups.get(id) : Object.hasOwn(lookups, id) ? (lookups as Record<string, readonly string[]>)[id] : undefined);
  const marked = pages.map((page) => {
    const questions = page.questions.map((question) => {
      const options = contextOptions(question.options, get);
      return options === question.options ? question : { ...question, options };
    });
    return questions.every((question, index) => question === page.questions[index]) ? page : { ...page, questions };
  });
  const read: Record<string, string[]> = {};
  for (const id of namedLookupIds(marked)) {
    const options = get(id);
    if (options !== undefined) read[id] = [...options];
  }
  return { pages: marked, lookups: read };
}

// The text of the context that the map-submission prompt sends, and that sliceForModel counts. It is the context as
// JSON, with one more field first in each column: cell, the cell destination of the column with no row. Nic decided on
// 2026-11-27, after the second E3 run: in two of six cases the model still gave a question destination for each column
// of a multi-row question. The name of a column, "<parent>_<column>", looks like the name of a question. The cell field
// gives the destination to copy. The reader of the act route does not take the field: the browser sends the context.
export function contextText(context: MappingContext): string {
  const pages = context.pages.map((page) => ({
    ...page,
    questions: page.questions.map((question) =>
      question.parent === null ? question : { cell: { kind: "cell", table: question.parent, column: question.name.slice(question.parent.length + 1) }, ...question },
    ),
  }));
  return JSON.stringify({ pages, lookups: context.lookups });
}

// The context of a whole set behaviour, with the never-show pages and questions left out (never-show.ts), and the names
// of what code left out. The coverage lists each left-out page as never shown.
export function curatedContext(behaviour: SetBehaviour, lookups: ReadonlyMap<string, readonly string[]>): { context: MappingContext; neverShown: NeverShown } {
  const kept = withoutNeverShown(behaviour);
  return { context: contextOfPages(kept.behaviour.pages, lookups), neverShown: kept.neverShown };
}

// The context of a whole set behaviour, as curatedContext gives it.
export function mappingContext(behaviour: SetBehaviour, lookups: ReadonlyMap<string, readonly string[]>): MappingContext {
  return curatedContext(behaviour, lookups).context;
}

export type ReadMappingContextResult = { ok: true; context: MappingContext } | { ok: false; message: string };

// The reader is strict: each object must have exactly its keys, and each value its type. A message is fixed text with
// a position. It never holds a value or a key from the input. The reader never throws on JSON input.

class Refusal extends Error {}

type Fields = Record<string, unknown>;

function isObject(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exact(value: unknown, keys: readonly string[], at: string): Fields {
  if (!isObject(value)) throw new Refusal(`${at} must be an object.`);
  const own = Object.keys(value);
  if (own.length !== keys.length || !keys.every((key) => Object.hasOwn(value, key))) throw new Refusal(`${at} must have exactly its fields.`);
  return value;
}

function list(value: unknown, at: string): unknown[] {
  if (!Array.isArray(value)) throw new Refusal(`${at} must be a list.`);
  return value;
}

function text(value: unknown, at: string): string {
  if (typeof value !== "string") throw new Refusal(`${at} must be text.`);
  return value;
}

function name(value: unknown, at: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Refusal(`${at} must be text that is not empty.`);
  return value;
}

function textOrNull(value: unknown, at: string): string | null {
  return value === null ? null : text(value, at);
}

function oneOf<T extends string>(values: readonly T[], value: unknown, at: string): T {
  if (typeof value !== "string" || !(values as readonly string[]).includes(value)) throw new Refusal(`${at} is not a known value.`);
  return value as T;
}

function readRule(value: unknown, at: string): RuleBehaviour {
  const fields = exact(value, ["testQuestionName", "testType", "testValueType", "testValue"], at);
  return {
    testQuestionName: textOrNull(fields.testQuestionName, `${at} testQuestionName`),
    testType: oneOf(COMPARISON_TYPES, fields.testType, `${at} testType`),
    testValueType: oneOf(RULE_DATA_TYPES, fields.testValueType, `${at} testValueType`),
    testValue: textOrNull(fields.testValue, `${at} testValue`),
  };
}

function readTriggers(value: unknown, at: string): TriggerBehaviour[] {
  return list(value, at).map((item, index) => {
    const where = `${at} ${index + 1}`;
    const fields = exact(item, ["action", "rules"], where);
    return {
      action: oneOf(DISPLAY_TRIGGER_ACTIONS, fields.action, `${where} action`),
      rules: list(fields.rules, `${where} rules`).map((rule, ruleIndex) => readRule(rule, `${where} rule ${ruleIndex + 1}`)),
    };
  });
}

function readOptions(value: unknown, at: string): OptionsBehaviour {
  if (!isObject(value)) throw new Refusal(`${at} must be an object.`);
  switch (value.kind) {
    case "list": {
      const fields = exact(value, ["kind", "values"], at);
      return { kind: "list", values: list(fields.values, `${at} values`).map((item) => text(item, `${at} value`)) };
    }
    case "lookup": {
      const fields = exact(value, ["kind", "lookupId"], at);
      return { kind: "lookup", lookupId: name(fields.lookupId, `${at} lookupId`) };
    }
    case "long-list":
      exact(value, ["kind"], at);
      return { kind: "long-list" };
    case "none":
      exact(value, ["kind"], at);
      return { kind: "none" };
    default:
      throw new Refusal(`${at} has an unknown kind.`);
  }
}

function readDefault(value: unknown, at: string): DefaultBehaviour | null {
  if (value === null) return null;
  const fields = exact(value, ["kind", "value"], at);
  return { kind: oneOf(["value", "token", "placeholder"] as const, fields.kind, `${at} kind`), value: text(fields.value, `${at} value`) };
}

const QUESTION_KEYS = ["name", "pageId", "parent", "text", "controlType", "required", "options", "default", "triggers"] as const;

function readQuestion(value: unknown, at: string): QuestionBehaviour {
  const fields = exact(value, QUESTION_KEYS, at);
  if (typeof fields.required !== "boolean") throw new Refusal(`${at} required must be true or false.`);
  return {
    name: name(fields.name, `${at} name`),
    pageId: text(fields.pageId, `${at} pageId`),
    parent: textOrNull(fields.parent, `${at} parent`),
    text: textOrNull(fields.text, `${at} text`),
    controlType: textOrNull(fields.controlType, `${at} controlType`),
    required: fields.required,
    options: readOptions(fields.options, `${at} options`),
    default: readDefault(fields.default, `${at} default`),
    triggers: readTriggers(fields.triggers, `${at} trigger`),
  };
}

function readPage(value: unknown, at: string): PageBehaviour {
  const fields = exact(value, ["pageId", "title", "triggers", "questions"], at);
  return {
    pageId: text(fields.pageId, `${at} pageId`),
    title: textOrNull(fields.title, `${at} title`),
    triggers: readTriggers(fields.triggers, `${at} trigger`),
    questions: list(fields.questions, `${at} questions`).map((item, index) => readQuestion(item, `${at} question ${index + 1}`)),
  };
}

function readLookups(value: unknown): Record<string, string[]> {
  if (!isObject(value)) throw new Refusal("context lookups must be an object.");
  // No prototype, so a lookup id such as "__proto__" is an own key.
  const lookups = Object.create(null) as Record<string, string[]>;
  for (const [id, options] of Object.entries(value)) {
    if (id.trim() === "") throw new Refusal("context lookups has an empty lookup id.");
    lookups[id] = list(options, "context lookup").map((item) => text(item, "context lookup option"));
  }
  return { ...lookups };
}

// Read a mapping context. The result is a new object with only the known keys.
export function readMappingContext(value: unknown): ReadMappingContextResult {
  try {
    const fields = exact(value, ["pages", "lookups"], "context");
    const pages = list(fields.pages, "context pages").map((page, index) => readPage(page, `context page ${index + 1}`));
    return { ok: true, context: { pages, lookups: readLookups(fields.lookups) } };
  } catch (caught) {
    if (caught instanceof Refusal) return { ok: false, message: caught.message };
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, message: "context could not be read." };
  }
}
