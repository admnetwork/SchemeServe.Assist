import { COLUMN_ORDER, type DiffEntry } from "../../domain/change/diff";
import type { InsurerList } from "../../domain/change/insurers";
import type { DataLookup } from "../../domain/change/lookups";
import { QUOTE_TYPE_FLAGS, type QuoteTypeFlag } from "../../domain/change/one-change";
import { removeEffects, type RemoveEffect } from "../../domain/change/remove-effects";
import { hasText } from "../../domain/question-set/blank";
import type { Question, QuestionOption, QuestionPage, QuestionSet, TableColumn } from "../../domain/question-set/types";
import { controlTypeLabel } from "./control-type-labels";
import {
  DEBUG_HINT,
  FIELD_LABELS,
  findPage,
  findQuestion,
  insurerLabel,
  RISK_GROUP_FIELD_LABELS,
  lookupName,
  NO_NAME,
  NOT_SET,
  optionText,
  PAGE_FIELD_LABELS,
  pageName,
  plainOf,
  plainValue,
  questionName,
} from "./plain-values";

// The plain words of a scheme edit, for step 1 of the proposal with Debug off.
// Each text comes from the diff entries and the two sets, never from model text. A page shows by its title, a
// question by its text and form name, a type by the label of the tree, and a lookup by its name. A page id shows only
// when it is needed to name one page. Debug keeps the raw diff with the paths.

// One row of the Before | After grid of a change card, as the B02 "Change row" shows it. Each value is a plain form
// of a record value. When the two plain forms are the same, the values are the record values and the note says what
// differs. A field that has no plain label shows its field name, its values, the note, and the hint that Debug
// shows it.
export type PlainRow = { label: string; before: string; after: string; note?: string; hint?: string };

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
  // The fields of a new question, one line each, for the After box of its card. The Before box says that it does not exist yet.
  fields?: { label: string; value: string }[];
};

// The changes on one page, under the page name. A change to the set itself has the page "The question set".
export type PlainGroup = { page: string; items: PlainItem[] };

// pages and questions count the pages and the questions that the change touches. Each item is one business change.
export type PlainChange = { groups: PlainGroup[]; pages: number; questions: number };

// The plain change of a proposal that changes nothing, such as a duplicate.
export const NO_CHANGE: PlainChange = { groups: [], pages: 0, questions: 0 };

export type DescribeInput = {
  entries: readonly DiffEntry[];
  before: QuestionSet;
  after: QuestionSet;
  // The loaded data lookups, to name a lookup. Undefined when Assist could not read the list.
  lookups?: readonly DataLookup[];
  // The scheme's insurer list, to name an insurer. Undefined when its read did not finish.
  insurers?: InsurerList;
  // False leaves out the lines about the effects of a removed question, and does not work them out. Those lines
  // describe a change still to apply. The compare of two versions describes a change that already exists. Default true.
  removeEffects?: boolean;
};

const SET_GROUP = "The question set";
const RISK_GROUP_GROUP = "Risk groups";

// The plain name of each quote type, for the quote-type flags.
const QUOTE_TYPE_NAMES: Readonly<Record<QuoteTypeFlag, string>> = {
  showOnFirstPremiumQuote: "new business",
  showOnMtaQuote: "adjustments",
  showOnRenewalQuote: "renewals",
};

// "A, B and C".
function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// The quote types of a question or a page: "all quote types", "new business only", or null for none.
function quoteTypeNames(item: Pick<Question, QuoteTypeFlag>): string | null {
  const shown = QUOTE_TYPE_FLAGS.filter((flag) => item[flag] !== false);
  if (shown.length === QUOTE_TYPE_FLAGS.length) return "all quote types";
  return shown.length === 0 ? null : `${joinAnd(shown.map((flag) => QUOTE_TYPE_NAMES[flag]))} only`;
}

function quoteTypes(item: Pick<Question, QuoteTypeFlag>): string {
  const names = quoteTypeNames(item);
  return names === null ? "Not shown on any quote type." : `Shown on ${names}.`;
}

type Sets = { before: QuestionSet; after: QuestionSet; lookups?: readonly DataLookup[] };

function pageOf(set: QuestionSet, pageId: string | null): string {
  return pageName(findPage(set, pageId), set.questionPages);
}

// "Add question Fee (Fee), type Money, to Shop details, after Shop type."
function addQuestionItem(question: Question, page: QuestionPage | undefined, sets: Sets): PlainItem {
  const questions = page?.questions ?? [];
  const index = questions.indexOf(question);
  const neighbour = index > 0 ? questions[index - 1] : undefined;
  const place = neighbour ? `after ${plainOf(neighbour.text) || neighbour.formName || "a question with no text"}` : "at the start of the page";
  const subject = questionName(question, question.formName);
  const type = controlTypeLabel(question.controlType, question.options);
  const parts = [
    `Add question ${subject}, type ${type}, to ${pageName(page, sets.after.questionPages)}, ${place}.`,
    quoteTypes(question),
    question.required ? "Required." : "Not required.",
  ];
  const lookup = hasText(question.fileLookup ?? null) ? lookupName(question.fileLookup, sets.lookups) : undefined;
  if (lookup !== undefined) parts.push(`Uses the lookup ${lookup}.`);
  const options = (question.options ?? []).map(optionText);
  return {
    kind: "add",
    action: "Add question",
    subject,
    text: parts.join(" "),
    rows: [],
    details: options.length > 0 ? [`Options: ${options.join(", ")}`] : [],
    fields: [
      { label: "System id", value: question.formName ?? NOT_SET },
      { label: "Question text", value: plainOf(question.text) || NOT_SET },
      { label: "Type", value: type },
      ...(lookup === undefined ? [] : [{ label: "Lookup", value: lookup }]),
      { label: "Required", value: question.required ? "yes" : "no" },
      { label: "Position", value: place },
      { label: "Shown on", value: quoteTypeNames(question) ?? "no quote type" },
    ],
  };
}

// "Add page Claims history (short title Claims) after Business details. Shown on all quote types."
// The page id is not in the text. Debug shows it in the raw diff.
function addPageText(page: QuestionPage | undefined, title: string, pages: readonly QuestionPage[]): string {
  if (page === undefined) return `Add page ${title}.`;
  const index = pages.indexOf(page);
  const neighbour = index > 0 ? pages[index - 1] : undefined;
  const place = neighbour ? `after ${pageName(neighbour, pages)}` : "at the start of the question set";
  const stub = plainOf(page.stubTitle);
  // The short title adds nothing when it reads the same as the title.
  const short = stub === "" || stub === title ? "" : ` (short title ${stub})`;
  return `Add page ${title}${short} ${place}. ${quoteTypes(page)}`;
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

// A field that has no plain label: its field name and its values, then the note and the hint.
function unnamedRow(field: string, before: unknown, after: unknown): PlainRow {
  return { label: field, before: recordText(before), after: recordText(after), note: NO_NAME, hint: DEBUG_HINT };
}

// The question before and after, for the type label: the label of a Radio depends on its options.
// The field "order" has no values to show, so it returns null and the item gets a line.
function fieldRow(entry: DiffEntry, sets: Sets): PlainRow | null {
  const field = entry.path.field ?? "";
  if (field === "order") return null;
  const label = FIELD_LABELS[field];
  if (label === undefined) return unnamedRow(field, entry.before, entry.after);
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

// The plain label of each column field that update-column changes. The column text is its own label, because a
// column has no question text.
const COLUMN_FIELD_LABELS: Readonly<Record<string, string>> = { ...FIELD_LABELS, text: "Text" };

// The column before or after, as diffSets pairs them: the nth column with the form name. Undefined when the set does
// not have it.
function columnOf(set: QuestionSet, entry: DiffEntry): TableColumn | undefined {
  const question = findQuestion(set, entry.path.page, entry.path.formName);
  return question?.columns.filter((column) => column.formName === entry.path.column)[entry.path.columnOccurrence ?? 0];
}

// "Column Description: " or "Column with no form name: ".
function columnPrefix(name: string | null | undefined): string {
  return `Column ${name ?? "with no form name"}: `;
}

// The options of a column as one line: their texts, or "none".
function optionList(options: QuestionOption[] | undefined): string {
  return (options ?? []).length === 0 ? "none" : (options ?? []).map(optionText).join(", ");
}

// One row of a column entry, with the values from the record. Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md,
// Tasks 3 and 4. A changed field gives "Column <form name>: <label>". An added or a removed column gives one row with
// its form name and its text.
function columnRow(entry: DiffEntry, sets: Sets): PlainRow {
  const name = entry.path.column;
  const shown = (column: unknown) => {
    const text = plainOf((column as TableColumn | undefined)?.text ?? null);
    return text === "" ? (name ?? "with no form name") : `${text} (${name ?? "with no form name"})`;
  };
  if (entry.kind === "added") return { label: "Column", before: "does not exist yet", after: shown(entry.after) };
  if (entry.kind === "removed") return { label: "Column", before: shown(entry.before), after: "removed" };
  const prefix = columnPrefix(name);
  const field = entry.path.field ?? "";
  if (field === "options") return { label: `${prefix}Options`, before: optionList(entry.before as QuestionOption[] | undefined), after: optionList(entry.after as QuestionOption[] | undefined) };
  if (field === "controlType") {
    const type = (value: unknown, column: TableColumn | undefined) => (typeof value === "string" ? controlTypeLabel(value, column?.options) : NOT_SET);
    return { label: `${prefix}${COLUMN_FIELD_LABELS.controlType}`, before: type(entry.before, columnOf(sets.before, entry)), after: type(entry.after, columnOf(sets.after, entry)) };
  }
  const label = COLUMN_FIELD_LABELS[field];
  if (label === undefined) return { ...unnamedRow(field, entry.before, entry.after), label: `${prefix}${field}` };
  return { ...valueRow(label, entry.before, entry.after), label: `${prefix}${label}` };
}

function optionRow(entry: DiffEntry): PlainRow {
  if (entry.kind === "added") return { label: "Option", before: "does not exist yet", after: optionText(entry.after) };
  if (entry.kind === "removed") return { label: "Option", before: optionText(entry.before), after: "removed" };
  const field = entry.path.field ?? "";
  if (field !== "value") return unnamedRow(field, entry.before, entry.after);
  const row = valueRow("Option", entry.before, entry.after);
  // The key does not change. It shows when it differs from the value on that side.
  const key = entry.path.optionKey ?? "";
  const withKey = (text: string, value: unknown) => (key !== "" && key !== value ? `${text} with the key ${key}` : text);
  return { ...row, before: withKey(row.before, entry.before), after: withKey(row.after, entry.after) };
}

// A page field: its plain label, or its field name with the note and the hint.
function pageRow(entry: DiffEntry): PlainRow {
  const field = entry.path.field ?? "";
  const label = PAGE_FIELD_LABELS[field];
  if (label === undefined || (typeof entry.before === "object" && entry.before !== null)) return unnamedRow(field, entry.before, entry.after);
  return valueRow(label, entry.before, entry.after);
}

export const REMOVE_TEXT = {
  removed: "SchemeServe removes the trigger when it next loads the scheme.",
  removedValidator: "SchemeServe removes the validator when it next loads the scheme.",
  stays: "The trigger stays, and its rule tests a question that does not exist.",
} as const;

function effectLine(effect: RemoveEffect, pages: readonly QuestionPage[]): string {
  if (effect.kind === "page-trigger-test") return `Page trigger ${effect.index + 1} tests this question in a rule. ${REMOVE_TEXT.stays}`;
  const on = `${effect.index + 1} on ${pageName(effect.page, pages)}`;
  if (effect.kind === "trigger-target") return `Question trigger ${on} shows or hides this question. ${REMOVE_TEXT.removed}`;
  if (effect.kind === "trigger-test") return `Question trigger ${on} tests this question in a rule. ${REMOVE_TEXT.stays}`;
  return `Validator ${on} tests this question. ${REMOVE_TEXT.removedValidator}`;
}

// One row of a risk group field. The insurer shows by its name in the loaded list, never by model text.
function riskGroupRow(entry: DiffEntry, insurers: InsurerList | undefined): PlainRow {
  const field = entry.path.field ?? "";
  const label = RISK_GROUP_FIELD_LABELS[field];
  if (label === undefined) return unnamedRow(field, entry.before, entry.after);
  if (field === "defaultInsurer") return { label, before: insurerLabel(entry.before, insurers), after: insurerLabel(entry.after, insurers) };
  return valueRow(label, entry.before, entry.after);
}

// One group for each page, in the order of the entries. One item for each question, page, or set change.
export function describeChange({ entries, before, after, lookups, insurers, removeEffects: withEffects = true }: DescribeInput): PlainChange {
  const sets: Sets = { before, after, lookups };
  const groups = new Map<string, PlainGroup>();
  const items = new Map<string, PlainItem>();
  const pages = new Set<string>();
  const questions = new Set<string>();

  const nameOf = (pageId: string | null) => (findPage(after, pageId) ? pageOf(after, pageId) : pageOf(before, pageId));
  const groupOf = (pageId: string | null): PlainGroup => {
    const key = pageId === null ? "" : `page:${pageId}`;
    let group = groups.get(key);
    if (!group) {
      group = { page: pageId === null ? SET_GROUP : nameOf(pageId), items: [] };
      groups.set(key, group);
    }
    return group;
  };
  const push = (pageId: string | null, item: PlainItem) => groupOf(pageId).items.push(item);
  // One item collects each row of one question, one page, or the set.
  const changeItem = (key: string, pageId: string | null, make: () => PlainItem): PlainItem => {
    let item = items.get(key);
    if (!item) {
      item = make();
      items.set(key, item);
      push(pageId, item);
    }
    return item;
  };

  for (const entry of entries) {
    const { level, page: pageId, formName } = entry.path;
    if (pageId !== null) pages.add(pageId);
    if (level === "set") {
      const item = changeItem("set", null, () => ({ kind: "change", action: "Change the question set", subject: SET_GROUP, text: "Change the question set.", rows: [], details: [] }));
      if (entry.path.field === "order") item.details.push("The order of the pages changes.");
      else if (entry.path.field === "riskGroupOrder") item.details.push("The order of the risk groups changes.");
      else item.rows.push(unnamedRow(entry.path.field ?? "", entry.before, entry.after));
      continue;
    }
    if (level === "risk-group") {
      // The risk groups have their own group, after the pages. The key keeps it apart from the set and each page.
      const name = entry.path.riskGroup ?? "";
      const subject = name === "" ? "a risk group with no name" : name;
      const groupKey = "risk-groups";
      if (!groups.has(groupKey)) groups.set(groupKey, { page: RISK_GROUP_GROUP, items: [] });
      const group = groups.get(groupKey) as PlainGroup;
      const base = { subject, rows: [], details: [] };
      if (entry.kind === "added") group.items.push({ ...base, kind: "add", action: "Add risk group", text: `Add the risk group ${subject}.` });
      else if (entry.kind === "removed") group.items.push({ ...base, kind: "remove", action: "Remove risk group", text: `Remove the risk group ${subject}.` });
      else {
        let item = items.get(`risk-group:${name}`);
        if (!item) {
          item = { ...base, kind: "change", action: "Change risk group", text: `Change the risk group ${subject}.` };
          items.set(`risk-group:${name}`, item);
          group.items.push(item);
        }
        item.rows.push(riskGroupRow(entry, insurers));
      }
      continue;
    }
    if (level === "page") {
      const title = nameOf(pageId);
      const page = { subject: title, rows: [], details: [] };
      if (entry.kind === "added") push(pageId, { ...page, kind: "add", action: "Add page", text: addPageText(findPage(after, pageId), title, after.questionPages) });
      else if (entry.kind === "removed") push(pageId, { ...page, kind: "remove", action: "Remove page", text: `Remove page ${title}.` });
      else {
        const item = changeItem(`page:${pageId ?? ""}`, pageId, () => ({ ...page, kind: "change", action: "Change page", text: `Change page ${title}.` }));
        if (entry.path.field === "order") item.details.push("The order of the questions changes.");
        else item.rows.push(pageRow(entry));
      }
      continue;
    }
    questions.add(`${pageId ?? ""}\u0000${formName ?? ""}`);
    if (level === "question" && entry.kind === "added") {
      push(pageId, addQuestionItem(findQuestion(after, pageId, formName) ?? (entry.after as Question), findPage(after, pageId), sets));
      continue;
    }
    if (level === "question" && entry.kind === "removed") {
      const removed = entry.before as Question;
      const subject = questionName(removed, formName);
      push(pageId, {
        kind: "remove",
        action: "Remove question",
        subject,
        text: `Remove question ${subject} from ${pageOf(before, pageId)}.`,
        rows: [],
        details: formName === null || !withEffects ? [] : removeEffects(before, formName).map((effect) => effectLine(effect, before.questionPages)),
      });
      continue;
    }
    // A field or an option of a question that is in both sets.
    const item = changeItem(`question:${pageId ?? ""}\u0000${formName ?? ""}`, pageId, () => {
      const subject = questionName(findQuestion(after, pageId, formName), formName);
      return { kind: "change", action: "Change question", subject, text: `Change question ${subject} on ${pageOf(after, pageId)}.`, rows: [], details: [] };
    });
    if (level === "option") {
      item.rows.push(optionRow(entry));
      continue;
    }
    if (level === "column") {
      item.rows.push(columnRow(entry, sets));
      continue;
    }
    if (entry.path.field === COLUMN_ORDER) {
      item.details.push("The order of the columns changes.");
      continue;
    }
    const row = fieldRow(entry, sets);
    if (row) item.rows.push(row);
    else item.details.push("The order of the options changes.");
  }

  return { groups: [...groups.values()], pages: pages.size, questions: questions.size };
}

// The short name of a change for the title of its proposal (SE6 of slice 19): "Add question Do you work at height". The system id
// after the text of a question stays out. Undefined for a change that Assist could not apply.
export function changeTitle(change: PlainChange): string | undefined {
  const [first, ...more] = change.groups.flatMap((group) => group.items);
  if (first === undefined) return undefined;
  const subject = first.action.endsWith("question") ? first.subject.replace(/ \(\S+\)$/, "") : first.subject;
  const head = first.subject === SET_GROUP ? first.action : `${first.action} ${subject}`;
  return more.length === 0 ? head : `${head}, and ${more.length} more ${more.length === 1 ? "change" : "changes"}`;
}

// The number of business changes: one for each card.
export function changeCount(change: PlainChange): number {
  return change.groups.reduce((sum, group) => sum + group.items.length, 0);
}
