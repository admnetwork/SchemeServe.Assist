import type { DiffEntry } from "../domain/change/diff";
import type { DataLookup } from "../domain/change/lookups";
import { QUOTE_TYPE_FLAGS, type QuoteTypeFlag } from "../domain/change/one-change";
import { hasText } from "../domain/question-set/blank";
import type { Question, QuestionOption, QuestionPage, QuestionSet } from "../domain/question-set/types";
import { controlTypeLabel } from "./control-type-labels";
import { plainText } from "./plain-text";

// The plain words of a scheme edit, for step 1 of the proposal with Debug off.
// Each text comes from the diff entries and the two sets, never from model text. A page shows by its title, a
// question by its text and form name, a type by the label of the tree, and a lookup by its name. No text holds a page
// id, a lookup id, or a field name. Debug keeps the raw diff with the paths.

// One row of the Before | After grid of a change card, as the B02 "Change row" shows it. Each value is a plain form
// of a record value. When the two plain forms are the same, the values are the record values and the note says what
// differs.
export type PlainRow = { label: string; before: string; after: string; note?: string };

// One business change in plain words, for one change card. subject is the title of the card: the question or the
// page. action names the change, such as "Add question". text is the lead sentence. rows is the Before | After grid of
// a change to fields. details holds the other lines, such as the triggers that a removed question affects.
export type PlainItem = {
  kind: "add" | "change" | "remove";
  action: string;
  subject: string;
  text: string;
  rows: PlainRow[];
  details: string[];
};

// The changes on one page, under the page title. A change to the set itself has the page "The question set".
export type PlainGroup = { page: string; items: PlainItem[] };

// pages and questions count the pages and the questions that the change touches.
export type PlainChange = { groups: PlainGroup[]; pages: number; questions: number };

export type DescribeInput = {
  entries: readonly DiffEntry[];
  before: QuestionSet;
  after: QuestionSet;
  // The loaded data lookups, to name a lookup. Undefined when Assist could not read the list.
  lookups?: readonly DataLookup[];
};

const SET_GROUP = "The question set";
const NO_TITLE = "a page with no title";
const NOT_SET = "not set";
const EMPTY = "empty";
// A value that has no plain form, such as a list. Debug shows it.
const OTHER_VALUE = "a value that Debug shows";
const OTHER_FIELD = "A setting that Assist has no plain name for changes. Debug shows it.";

// The plain name of each quote type, for the quote-type flags.
const QUOTE_TYPE_NAMES: Readonly<Record<QuoteTypeFlag, string>> = {
  showOnFirstPremiumQuote: "new business",
  showOnMtaQuote: "adjustments",
  showOnRenewalQuote: "renewals",
};

// The plain label of each question field that a scheme edit can change.
const FIELD_LABELS: Readonly<Record<string, string>> = {
  text: "Question text",
  helpText: "Help text",
  infoText: "Information text",
  required: "Required",
  controlType: "Type",
  fileLookup: "Lookup",
  showOnFirstPremiumQuote: "Shown on new business",
  showOnMtaQuote: "Shown on adjustments",
  showOnRenewalQuote: "Shown on renewals",
};

// Text from Core can hold HTML. It shows as plain text only.
function plainOf(text: string | null | undefined): string {
  return plainText(text ?? "");
}

function pageTitle(page: QuestionPage | undefined): string {
  const title = plainOf(page?.pageTitle);
  return title === "" ? NO_TITLE : title;
}

// "Shop name (ShopName)". A question with no text shows its form name only.
function questionName(question: Pick<Question, "text" | "formName"> | undefined, formName: string | null): string {
  const text = plainOf(question?.text);
  const name = formName ?? "";
  if (text === "") return name === "" ? "with no text" : name;
  return name === "" ? text : `${text} (${name})`;
}

// "A, B and C".
function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function lookupName(id: unknown, lookups: readonly DataLookup[] | undefined): string {
  if (id === undefined || id === null || id === "") return NOT_SET;
  const found = lookups?.find((lookup) => String(lookup.dataLookupId) === String(id));
  return found ? found.displayName : "a lookup that is not in the list";
}

function plainValue(value: unknown): string {
  if (value === undefined || value === null) return NOT_SET;
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return String(value);
  // An empty string is a value, so it differs from a field that is not set.
  if (typeof value === "string") return plainOf(value) || EMPTY;
  return OTHER_VALUE;
}

function optionValue(option: unknown): string {
  const value = typeof option === "object" && option !== null ? (option as QuestionOption).value : undefined;
  return plainOf(value) || NOT_SET;
}

function quoteTypes(question: Question): string {
  const shown = QUOTE_TYPE_FLAGS.filter((flag) => question[flag] !== false);
  if (shown.length === QUOTE_TYPE_FLAGS.length) return "Shown on all quote types.";
  if (shown.length === 0) return "Not shown on any quote type.";
  return `Shown on ${joinAnd(shown.map((flag) => QUOTE_TYPE_NAMES[flag]))} only.`;
}

type Sets = { before: QuestionSet; after: QuestionSet; lookups?: readonly DataLookup[] };

function findPage(set: QuestionSet, pageId: string | null): QuestionPage | undefined {
  return set.questionPages.find((page) => page.questionPageId === pageId);
}

function findQuestion(set: QuestionSet, pageId: string | null, formName: string | null): Question | undefined {
  return findPage(set, pageId)?.questions.find((question) => question.formName === formName);
}

function addQuestionItem(question: Question, page: QuestionPage | undefined, sets: Sets): PlainItem {
  const questions = page?.questions ?? [];
  const index = questions.indexOf(question);
  const neighbour = index > 0 ? questions[index - 1] : undefined;
  const place = neighbour ? `after ${plainOf(neighbour.text) || neighbour.formName || "a question with no text"}` : "at the start of the page";
  const parts = [
    `Add question ${plainOf(question.text) || question.formName || ""} (${controlTypeLabel(question.controlType, question.options)}) to ${pageTitle(page)}, ${place}.`,
    quoteTypes(question),
    question.required ? "Required." : "Not required.",
  ];
  if (hasText(question.fileLookup ?? null)) parts.push(`Uses the lookup ${lookupName(question.fileLookup, sets.lookups)}.`);
  const options = (question.options ?? []).map(optionValue);
  return {
    kind: "add",
    action: "Add question",
    subject: questionName(question, question.formName),
    text: parts.join(" "),
    rows: [],
    details: options.length > 0 ? [`Options: ${options.join(", ")}`] : [],
  };
}

// A record value as it is, for a change that only its formatting shows. Text shows as plain text only.
function recordText(value: unknown): string {
  return typeof value === "string" ? value : plainValue(value);
}

// One row of the grid. Two record values can have the same plain form, for example text that differs only in HTML,
// entities, or white space. The row then gives the record values and a note, so that it never hides a real change.
function valueRow(label: string, before: unknown, after: unknown): PlainRow {
  const from = plainValue(before);
  const to = plainValue(after);
  if (from !== to) return { label, before: from, after: to };
  return { label, before: recordText(before), after: recordText(after), note: "Only the formatting changes." };
}

// The question before and after, for the type label: the label of a Radio depends on its options.
// A field that has no plain label returns null. The item then gets a line instead of a row.
function fieldRow(entry: DiffEntry, sets: Sets): PlainRow | null {
  const field = entry.path.field ?? "";
  const label = FIELD_LABELS[field];
  if (label === undefined) return null;
  if (field === "controlType") {
    const before = findQuestion(sets.before, entry.path.page, entry.path.formName);
    const after = findQuestion(sets.after, entry.path.page, entry.path.formName);
    const type = (value: unknown, options: QuestionOption[] | undefined) => (typeof value === "string" ? controlTypeLabel(value, options) : NOT_SET);
    const from = type(entry.before, before?.options);
    const to = type(entry.after, after?.options);
    // Two types can share a label, such as YesNo and YesNoDropDown. The row then names the types.
    if (from === to) return { label, before: plainValue(entry.before), after: plainValue(entry.after), note: `The label stays ${from}.` };
    return { label, before: from, after: to };
  }
  if (field === "fileLookup") {
    const from = lookupName(entry.before, sets.lookups);
    const to = lookupName(entry.after, sets.lookups);
    if (from === to) return { label, before: from, after: to, note: "The two lookups are different lists with the same name." };
    return { label, before: from, after: to };
  }
  return valueRow(label, entry.before, entry.after);
}

function optionRow(entry: DiffEntry): PlainRow | null {
  if (entry.kind === "added") return { label: "Option", before: "does not exist yet", after: optionValue(entry.after) };
  if (entry.kind === "removed") return { label: "Option", before: optionValue(entry.before), after: "removed" };
  if (entry.path.field === "value") return valueRow("Option", entry.before, entry.after);
  return null;
}

// The line for an entry that has no row.
function otherLine(entry: DiffEntry): string {
  return entry.path.field === "order" ? "The order of the options changes." : OTHER_FIELD;
}

// The triggers and validators that name a removed question. Spec: "The operations", remove-question.
// - Core removes a question trigger whose target is the question, on the next read (SER:288-326). The match is exact.
// - Core removes a validator when one of its rules tests the question, on the next read (SER:328-368). Exact match.
// - A question trigger or a page trigger whose rule tests the question stays (SER:1270-1290). Core resolves a test
//   question without case (RuleEvaluationService.cs:141), so this match ignores case.
export type RemoveEffect =
  | { kind: "trigger-target" | "trigger-test" | "validator"; index: number; page: QuestionPage; pageIndex: number }
  | { kind: "page-trigger-test"; index: number };

export function removeEffects(set: QuestionSet, formName: string): RemoveEffect[] {
  const effects: RemoveEffect[] = [];
  const tests = (rules: readonly { testQuestionName: string | null }[] | undefined) =>
    (rules ?? []).some((rule) => typeof rule.testQuestionName === "string" && rule.testQuestionName.toLowerCase() === formName.toLowerCase());
  set.questionPages.forEach((page, pageIndex) => {
    (page.questionTriggers ?? []).forEach((trigger, index) => {
      if (trigger.targetQuestion === formName) effects.push({ kind: "trigger-target", index, page, pageIndex });
      else if (tests(trigger.rules)) effects.push({ kind: "trigger-test", index, page, pageIndex });
    });
    (page.validators ?? []).forEach((validator, index) => {
      if ((validator.rules ?? []).some((rule) => rule.testQuestionName === formName)) effects.push({ kind: "validator", index, page, pageIndex });
    });
  });
  (set.pageTriggers ?? []).forEach((trigger, index) => {
    if (tests(trigger.rules)) effects.push({ kind: "page-trigger-test", index });
  });
  return effects;
}

export const REMOVE_TEXT = {
  removed: "SchemeServe removes the trigger when it next loads the scheme.",
  removedValidator: "SchemeServe removes the validator when it next loads the scheme.",
  stays: "The trigger stays, and its rule tests a question that does not exist.",
} as const;

function effectLine(effect: RemoveEffect): string {
  if (effect.kind === "page-trigger-test") return `Page trigger ${effect.index + 1} tests this question in a rule. ${REMOVE_TEXT.stays}`;
  const on = `${effect.index + 1} on ${pageTitle(effect.page)}`;
  if (effect.kind === "trigger-target") return `Question trigger ${on} shows or hides this question. ${REMOVE_TEXT.removed}`;
  if (effect.kind === "trigger-test") return `Question trigger ${on} tests this question in a rule. ${REMOVE_TEXT.stays}`;
  return `Validator ${on} tests this question. ${REMOVE_TEXT.removedValidator}`;
}

// One group for each page, in the order of the entries. One item for each question, page, or set change.
export function describeChange({ entries, before, after, lookups }: DescribeInput): PlainChange {
  const sets: Sets = { before, after, lookups };
  const groups = new Map<string, PlainGroup>();
  const items = new Map<string, PlainItem>();
  const pages = new Set<string>();
  const questions = new Set<string>();

  const groupOf = (pageId: string | null): PlainGroup => {
    const key = pageId === null ? "" : `page:${pageId}`;
    let group = groups.get(key);
    if (!group) {
      group = { page: pageId === null ? SET_GROUP : pageTitle(findPage(after, pageId) ?? findPage(before, pageId)), items: [] };
      groups.set(key, group);
    }
    return group;
  };
  const push = (pageId: string | null, item: PlainItem) => groupOf(pageId).items.push(item);

  for (const entry of entries) {
    const { level, page: pageId, formName } = entry.path;
    if (pageId !== null) pages.add(pageId);
    if (level === "set") {
      const text = entry.path.field === "order" ? "Change the order of the pages." : OTHER_FIELD;
      push(null, { kind: "change", action: "Change the question set", subject: SET_GROUP, text, rows: [], details: [] });
      continue;
    }
    if (level === "page") {
      const title = pageTitle(findPage(after, pageId) ?? findPage(before, pageId));
      const page = { subject: title, rows: [], details: [] };
      if (entry.kind === "added") push(pageId, { ...page, kind: "add", action: "Add page", text: `Add page ${title}.` });
      else if (entry.kind === "removed") push(pageId, { ...page, kind: "remove", action: "Remove page", text: `Remove page ${title}.` });
      else if (entry.path.field === "order") push(pageId, { ...page, kind: "change", action: "Change page", text: `Change the order of the questions on ${title}.` });
      else push(pageId, { ...page, kind: "change", action: "Change page", text: `Change page ${title}.`, details: [OTHER_FIELD] });
      continue;
    }
    questions.add(`${pageId ?? ""}\u0000${formName ?? ""}`);
    if (level === "question" && entry.kind === "added") {
      push(pageId, addQuestionItem(findQuestion(after, pageId, formName) ?? (entry.after as Question), findPage(after, pageId), sets));
      continue;
    }
    if (level === "question" && entry.kind === "removed") {
      const removed = entry.before as Question;
      push(pageId, {
        kind: "remove",
        action: "Remove question",
        subject: questionName(removed, formName),
        text: `Remove question ${questionName(removed, formName)} from ${pageTitle(findPage(before, pageId))}.`,
        rows: [],
        details: formName === null ? [] : removeEffects(before, formName).map(effectLine),
      });
      continue;
    }
    // A field or an option of a question that is in both sets. One item collects each row of the question.
    const key = `${pageId ?? ""}\u0000${formName ?? ""}`;
    let item = items.get(key);
    if (!item) {
      const question = findQuestion(after, pageId, formName);
      const subject = questionName(question, formName);
      item = { kind: "change", action: "Change question", subject, text: `Change question ${subject} on ${pageTitle(findPage(after, pageId))}.`, rows: [], details: [] };
      items.set(key, item);
      push(pageId, item);
    }
    const row = level === "option" ? optionRow(entry) : fieldRow(entry, sets);
    if (row) item.rows.push(row);
    else item.details.push(otherLine(entry));
  }

  return { groups: [...groups.values()], pages: pages.size, questions: questions.size };
}

// A value of a read-back row in plain words. A list or an object shows only with Debug.
export function plainCell(value: unknown): string {
  if (value === undefined) return "Not set";
  const text = plainValue(value);
  return text === OTHER_VALUE ? "A value that Debug shows" : text;
}

// The field of a read-back row in plain words: the page title, the question, and the field label.
// The row holds the diff path as text, as displayOf in src/domain/change/diff.ts writes it: "Page1 / ShopName / text"
// or "Page1 / ShopType / options[Retail] / value". Form names and page ids hold no white space, so " / " splits it.
// A field that has no plain label shows as "Another setting". Debug shows the path.
export function readBackFieldLabel(display: string, set: QuestionSet): string {
  const parts = display.split(" / ");
  if (parts.length === 1) {
    // Fixed text, such as the row for a response that Assist cannot read, has white space. A field name has none.
    if (/\s/.test(display)) return display;
    return display === "order" ? "The order of the pages" : "A setting of the question set";
  }
  const [pageId, second, third, fourth] = parts;
  const page = findPage(set, pageId);
  const out = [pageTitle(page)];
  const question = page?.questions.find((item) => item.formName === second);
  if (parts.length === 2) {
    out.push(question ? questionName(question, second) : second === "order" ? "The order of the questions" : second);
    return out.join(" / ");
  }
  out.push(question ? questionName(question, second) : second);
  const option = /^options\[(.*)\]$/.exec(third);
  if (option) {
    const found = question?.options?.find((item) => item.key === option[1]);
    out.push(`Option ${plainOf(found?.value) || option[1]}`);
    if (fourth !== undefined) out.push(fourth === "value" ? "Value" : "Another setting");
  } else {
    out.push(FIELD_LABELS[third] ?? (third === "order" ? "The order of the options" : "Another setting"));
  }
  return out.join(" / ");
}
