import { sameJson } from "../change/diff";
import { compositeSuffixes, isMultiRow } from "../question-set/control-types";
import type { ReadBackRow } from "../proposal";
import { isReservedName } from "../question-set/reserved-names";
import { hasWhiteSpace } from "../question-set/whitespace";
import { riskGroupNamesOf } from "./cut";
import type { ImportMap, SavedQuestionName } from "./import-map";
import { pageLabel, type SaveBodyResult, type SaveBody, type SetBlock, type SetCheck } from "./import-set";
import { mappingKey } from "./mapping";
import { remapRecord, type Resolve } from "./remap";
import type { BundleRecord, SourceId } from "./types";

// Add pages to an existing scheme, slice 10 Task 18. Plan: docs/specs/doing/slice-10-copy-gaps-plan.md, Task 18. Spec:
// docs/specs/doing/slice-10-copy-gaps.md, "Add pages to an existing scheme" (Nic, 2026-12-21).
// An import into an existing scheme adds each page of the bundle that the saved set of the target does not have. It
// never changes a page of the target. This module holds the pure part: which pages are new, the blocks, the new names
// of questions whose name the target has, the save body, and the read-back. It sends no request.
// Source: ../SchemeServe.Core. QSA is SchemeServe.QuestionSetsApi. SER is QSA/BLL/QuestionSetSerializerService.cs.
//
// - The save takes questionPages, pageTriggers, and riskGroups, and replaces the whole saved set
//   (QSA/Controllers/QuestionSetsController.cs:164-184, QSA/Models/QuestionSets/QuestionSetInput.cs:17-23). So the body is
//   the saved set of the target, as read, with the new pages and their page triggers added.
// - Publish takes no body and publishes the saved set (QuestionSetsController.cs:192-221). It deletes each risk group
//   record that the set does not name, apart from Main (QSA/DAL/QuestionSetsData.cs:467-531). So the body keeps the risk
//   groups of the target, and Assist adds none.
// - The read gives the risk groups only to a master user of the account that owns the scheme. Any other user gets an
//   empty list (SER:144-153). Core refuses a save with no risk group named Main (QSA/BLL/QuestionSetsService.cs:346-350),
//   so an empty list always means that the user cannot read them. A save from such a read would remove each risk group.
// - A page trigger names its page by the page id: pageName is the QuestionPageId (SER:289-326, :1468-1478).
// - Core checks that each question name of the save is unique, with its generated names and the column names of a
//   multi-row question (QSA/BLL/QuestionSetsService.cs:372-457). A new name must pass the same check, and must not be a
//   reserved name or hold white space (:377, :397).

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function objects(value: unknown): Json[] {
  return list(value).filter(isObject);
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function and(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

// Fixed text from code. Names come from the bundle and the target read.
export const ADD_PAGES_TEXT = {
  title: "New pages",
  lead: (schemeId: number) =>
    `Each question below is on a page that the import adds to scheme ${schemeId}, and the question set of the scheme has a question of the same name. Give each one a new name, or leave out its page.`,
  field: (name: string) => `New name for question ${name}`,
  onPage: (page: string) => `On new page ${page}.`,
  leaveOut: (page: string) => `Leave out page ${page}`,
  noSaved: (schemeId: number) => `Scheme ${schemeId} has no saved question set, so Assist cannot add pages to it.`,
  riskGroupsUnread: (schemeId: number) =>
    `Assist cannot read the risk groups of scheme ${schemeId}. SchemeServe gives them only to a master user of the account that owns the scheme. A save without them would remove each risk group. Ask a master user of that account to run the import, or leave out the new pages.`,
  noPublished: (schemeId: number) =>
    `Scheme ${schemeId} has no published question set. Assist adds pages only when the saved set equals the published set, because its Publish releases the whole saved set. Publish the scheme in SchemeServe first, or leave out the new pages.`,
  unpublished: (schemeId: number, parts: readonly string[]) =>
    `The saved question set of scheme ${schemeId} has edits that are not published: ${and(parts)}. A Publish by Assist would also release these edits. A person must publish or discard them in SchemeServe first. Then build the proposal again.`,
  riskGroup: (name: string, schemeId: number) =>
    `The page names risk group ${name}, and the question set of scheme ${schemeId} has no risk group of that name. Assist adds no risk group to an existing scheme. Leave out the page, or add the risk group to the scheme first.`,
  clash: (name: string, schemeId: number) =>
    `Question ${name} has a name that the question set of scheme ${schemeId} has already. Give it a new name under New pages, or leave out the page.`,
  badName: (name: string, newName: string, why: string) => `The new name "${newName}" of question ${name} is not valid: ${why} Give another name.`,
  why: {
    empty: "it is empty.",
    space: "it holds a white space character.",
    reserved: "SchemeServe reserves it.",
    inTarget: (schemeId: number) => `the question set of scheme ${schemeId} has it.`,
    inNew: "a question of a new page has it.",
  },
  names: (names: readonly string[]) =>
    `The page or its page triggers name ${and(names)}, and the question set after the import has no question of ${names.length === 1 ? "that name" : "those names"}. Leave out the page, or change the question set first.`,
  renamedNote: (name: string, newName: string, page: string) =>
    `Question ${name} on page ${page} becomes ${newName}, with each reference to it in the new pages, their page triggers, and the rules and ratings of this import.`,
  changed: (schemeId: number) => `The saved question set of scheme ${schemeId} changed after Assist built the proposal. Assist saved nothing. Build the proposal again.`,
  notSaved: (schemeId: number) => `The import map has no page that this import added to scheme ${schemeId}, so Assist did not publish.`,
  lostPage: (page: string, schemeId: number) =>
    `The import map names page ${page} as added to scheme ${schemeId}, and the saved set does not have it. Assist did not publish. Build the proposal again.`,
  stale: (page: string, schemeId: number) =>
    `The import map names page ${page} as added to scheme ${schemeId}, and the saved set does not have it. Someone removed it after the earlier run. Assist adds it again.`,
  otherQuestion: (rule: string, name: string, page: string, schemeId: number) =>
    `${rule} tests question ${name}. Page ${page} has a question of that name, and it is left out. After import the rule tests question ${name} of scheme ${schemeId}, which is a different question.`,
  notEqual: (schemeId: number) => `After Publish, the published question set of scheme ${schemeId} is not the same as its saved set.`,
  unread: (version: "saved" | "published", schemeId: number) => `Assist could not read the ${version} question set of scheme ${schemeId}.`,
  noPlan: "The proposal has no pages to add, so Assist wrote nothing.",
  missing: (what: string, missing: readonly string[]) =>
    `The read-back of the ${what} differs from the save: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? `, and ${missing.length - 10} more` : ""}.`,
} as const;

// The page id of a page unit. The export keys each page unit by its page id (question-set.ts).
export function pageIdOfRecord(record: BundleRecord): string {
  return String(record.unit.sourceId);
}

function pageIdOf(page: unknown): string | undefined {
  return isObject(page) && typeof page.questionPageId === "string" ? page.questionPageId : undefined;
}

function pagesOf(set: unknown): unknown[] {
  return isObject(set) ? list(set.questionPages) : [];
}

function questionsOf(page: unknown): Json[] {
  return isObject(page) ? objects(page.questions) : [];
}

function controlTypeOf(item: Json): string | null {
  return typeof item.controlType === "string" ? item.controlType : null;
}

// The names that Core's unique check gives one question: its name, each generated name, and for a multi-row question
// each "<question>_<column>" name with its generated names (QSA/BLL/QuestionSetsService.cs:372-457).
function uniqueNames(question: Json, name = textOf(question.formName)): string[] {
  if (name === undefined) return [];
  const names = [name, ...compositeSuffixes(controlTypeOf(question)).map((suffix) => `${name}_${suffix}`)];
  if (!isMultiRow(controlTypeOf(question))) return names;
  for (const column of objects(question.columns)) {
    const columnName = textOf(column.formName);
    if (columnName === undefined) continue;
    names.push(`${name}_${columnName}`, ...compositeSuffixes(controlTypeOf(column)).map((suffix) => `${name}_${columnName}_${suffix}`));
  }
  return names;
}

// The form names of one question: its name, and "<question>_<column>" for each column of any type (formNames in
// src/domain/question-set/names.ts, Core's existingQuestionSystemIds).
function formNamesOf(question: Json, name = textOf(question.formName)): string[] {
  if (name === undefined) return [];
  return [name, ...objects(question.columns).flatMap((column) => (textOf(column.formName) === undefined ? [] : [`${name}_${String(column.formName)}`]))];
}

// The names that a trigger may name: the unique names, the form names, and each column name alone. Core's read keeps a
// question trigger only when its target is in this list (SER:289-326).
function knownNamesOf(question: Json, name = textOf(question.formName)): string[] {
  return [...uniqueNames(question, name), ...formNamesOf(question, name), ...objects(question.columns).flatMap((column) => (textOf(column.formName) === undefined ? [] : [String(column.formName)]))];
}

// The names that a rating post accepts for one question: its name, and "<question>_<item>" for each column, charge, and
// modifier (ratingNamesOf in target-scheme.ts).
function ratingNamesOfQuestion(question: Json, name = textOf(question.formName)): string[] {
  if (name === undefined) return [];
  const items = [...objects(question.columns), ...objects(question.charges), ...objects(question.modifiers)];
  return [name, ...items.map((item) => `${name}_${typeof item.formName === "string" ? item.formName : ""}`)];
}

// The keys that name a question in a page or a trigger. The rename changes them, and the check of the result set reads
// the first two.
const TEST_KEY = "testQuestionName";
const TARGET_KEY = "targetQuestion";
const REFERENCE_KEYS: ReadonlySet<string> = new Set([TEST_KEY, TARGET_KEY, "percentageOf"]);

function renameReferences(value: unknown, targets: Readonly<Record<string, string>>): unknown {
  if (Array.isArray(value)) return value.map((item) => renameReferences(item, targets));
  if (!isObject(value)) return value;
  const next: Json = {};
  for (const [key, item] of Object.entries(value)) {
    next[key] = REFERENCE_KEYS.has(key) && typeof item === "string" && Object.hasOwn(targets, item) ? targets[item] : renameReferences(item, targets);
  }
  return next;
}

// A page with each renamed question and each reference to a renamed name changed. Only a question name changes: a column
// name is relative to its question.
export function renamePage(page: unknown, targets: Readonly<Record<string, string>>): unknown {
  if (Object.keys(targets).length === 0) return page;
  const renamed = renameReferences(page, targets);
  if (!isObject(renamed) || !Array.isArray(renamed.questions)) return renamed;
  return {
    ...renamed,
    questions: renamed.questions.map((question) => (isObject(question) && typeof question.formName === "string" && Object.hasOwn(targets, question.formName) ? { ...question, formName: targets[question.formName] } : question)),
  };
}

// The question names that a page names outside its questions: the target and the tested name of each question trigger,
// and the tested name of each validator rule.
function pageReferences(page: unknown): string[] {
  const names: string[] = [];
  const value = isObject(page) ? page : {};
  for (const trigger of objects(value.questionTriggers)) {
    const target = textOf(trigger[TARGET_KEY]);
    if (target !== undefined) names.push(target);
    names.push(...ruleNames(trigger));
  }
  for (const validator of objects(value.validators)) names.push(...ruleNames(validator));
  return names;
}

function ruleNames(item: unknown): string[] {
  return isObject(item) ? objects(item.rules).flatMap((rule) => (textOf(rule[TEST_KEY]) === undefined ? [] : [String(rule[TEST_KEY])])) : [];
}

// Each page trigger of the settings unit whose page is in pageIds, as a record of its own with the slots of the trigger.
export function pageTriggerRecords(settings: BundleRecord | undefined, pageIds: ReadonlySet<string>): BundleRecord[] {
  if (!settings || !isObject(settings.body)) return [];
  return list(settings.body.pageTriggers).flatMap((trigger, index) => {
    if (!isObject(trigger) || typeof trigger.pageName !== "string" || !pageIds.has(trigger.pageName)) return [];
    const prefix = `pageTriggers.${index}.`;
    const sourceIds = settings.sourceIds.filter(({ path }) => path.startsWith(prefix)).map((slot) => ({ ...slot, path: slot.path.slice(prefix.length) }));
    return [{ unit: settings.unit, sourceIds, body: trigger }];
  });
}

// The save fields of a set. The read gives more, such as questionSetId, which differs between the saved and the
// published set.
const SAVE_FIELDS = ["questionPages", "pageTriggers", "riskGroups"] as const;

export function sameSaveFields(a: unknown, b: unknown): boolean {
  const left = isObject(a) ? a : {};
  const right = isObject(b) ? b : {};
  return SAVE_FIELDS.every((field) => sameJson(left[field], right[field]));
}

// Each part of the saved set that differs from the published set: a page by its id, the order of the pages, the page
// triggers, or the risk groups. `pending` holds the ids of the pages that this import saved and did not publish yet. They
// and their page triggers do not count.
export function unpublishedParts(saved: unknown, published: unknown, pending: ReadonlySet<string>): string[] {
  const left = isObject(saved) ? saved : {};
  const right = isObject(published) ? published : {};
  const parts: string[] = [];
  const savedPages = list(left.questionPages).filter((page) => !pending.has(pageIdOf(page) ?? ""));
  const publishedPages = list(right.questionPages);
  if (!sameJson(savedPages, publishedPages)) {
    const ids = [...new Set([...savedPages, ...publishedPages].map((page) => pageIdOf(page) ?? ""))];
    const find = (pages: unknown[], id: string) => pages.find((page) => (pageIdOf(page) ?? "") === id);
    const changed = ids.filter((id) => !sameJson(find(savedPages, id), find(publishedPages, id)));
    parts.push(...(changed.length > 0 ? changed.map((id) => `page ${id}`) : ["the order of the pages"]));
  }
  const triggers = list(left.pageTriggers).filter((trigger) => !(isObject(trigger) && pending.has(String(trigger.pageName))));
  if (!sameJson(triggers, list(right.pageTriggers))) parts.push("the page triggers");
  if (!sameJson(left.riskGroups, right.riskGroups)) parts.push("the risk groups");
  return parts;
}

// The reason that blocks each new page, from the two sets of the target, or undefined.
export function targetProblem(schemeId: number, saved: unknown, published: unknown, pending: ReadonlySet<string>): string | undefined {
  if (!isObject(saved)) return ADD_PAGES_TEXT.noSaved(schemeId);
  if (list(saved.riskGroups).length === 0) return ADD_PAGES_TEXT.riskGroupsUnread(schemeId);
  if (!isObject(published)) return ADD_PAGES_TEXT.noPublished(schemeId);
  const parts = unpublishedParts(saved, published, pending);
  return parts.length > 0 ? ADD_PAGES_TEXT.unpublished(schemeId, parts) : undefined;
}

export type AddPagesInput = {
  schemeId: number;
  // The page units of the loaded batches, in the order of the bundle, with the key of each unit (planUnitKey).
  pages: readonly { key: string; record: BundleRecord }[];
  // The question-set unit, for the page triggers.
  settings: BundleRecord | undefined;
  // The saved and the published set of the target, as Core gave them. Null when the target has no such set.
  saved: unknown;
  published: unknown;
  // The page units that the person left out.
  leftOut: ReadonlySet<string>;
  // The page units that the import map records as added, and as published, by an earlier run.
  added: ReadonlySet<string>;
  publishedByMap: ReadonlySet<string>;
  // The new names of the person: bundle question name to new name.
  renames: Readonly<Record<string, string>>;
};

// One reason that blocks a page. The key is the same for each page with the same reason.
export type PageBlock = { key: string; idKind: "scheme" | "question" | "page" | "risk-group"; name: string; reason: string };

// A question of a new page whose name the target set has. `newName` is the name that the person gave. `problem` says why
// it is not valid.
export type QuestionClash = { page: string; pageLabel: string; name: string; newName?: string; problem?: string };

export type AddPagesPlan = {
  // The page units that the saved set of the target does not have, in the order of the bundle.
  newPages: string[];
  // The page units that the target has.
  onTarget: string[];
  // The page units that an earlier run of this import saved and did not publish.
  pending: string[];
  // The new pages that the import map names as added. The saved set does not have them, so someone removed them after
  // the earlier run. The import adds them again.
  stale: string[];
  targetBlock?: string;
  blocks: Map<string, PageBlock[]>;
  clashes: QuestionClash[];
  // The valid new names, by bundle question name.
  renames: Record<string, string>;
  // Each renamed name with its derived names, such as "<question>_<column>": old name to new name.
  renameTargets: Record<string, string>;
  // The form names of the kept new pages and of the pending pages: as the bundle has them, and after the rename.
  bundleNames: string[];
  addedNames: string[];
  // The names that a rating post accepts for the questions of those pages, after the rename.
  addedRatingNames: string[];
  // The page triggers of the kept new pages.
  triggers: number;
};

function derivedRenames(question: Json, name: string, newName: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const item of new Set([...uniqueNames(question, name), ...formNamesOf(question, name)])) result[item] = `${newName}${item.slice(name.length)}`;
  return result;
}

function nameProblem(newName: string, question: Json, schemeId: number, target: ReadonlySet<string>, others: ReadonlySet<string>): string | undefined {
  if (newName === "") return ADD_PAGES_TEXT.why.empty;
  if (hasWhiteSpace(newName)) return ADD_PAGES_TEXT.why.space;
  // Core also refuses a reserved "<question>_<column>" name of a multi-row question (QuestionSetsService.cs:415-420).
  const columns = isMultiRow(controlTypeOf(question)) ? objects(question.columns).flatMap((column) => (textOf(column.formName) === undefined ? [] : [`${newName}_${String(column.formName)}`])) : [];
  if ([newName, ...columns].some(isReservedName)) return ADD_PAGES_TEXT.why.reserved;
  const names = uniqueNames(question, newName);
  if (names.some((item) => target.has(item))) return ADD_PAGES_TEXT.why.inTarget(schemeId);
  if (names.some((item) => others.has(item))) return ADD_PAGES_TEXT.why.inNew;
  return undefined;
}

export function planAddedPages(input: AddPagesInput): AddPagesPlan {
  const { schemeId } = input;
  const savedPages = pagesOf(input.saved);
  const onSaved = new Set(savedPages.map(pageIdOf).filter((id): id is string => id !== undefined));
  const newPages: string[] = [];
  const onTarget: string[] = [];
  const pending: string[] = [];
  for (const { key, record } of input.pages) {
    if (!onSaved.has(pageIdOfRecord(record))) newPages.push(key);
    else if (input.added.has(key) && !input.publishedByMap.has(key)) pending.push(key);
    else onTarget.push(key);
  }
  const pendingIds = new Set(input.pages.filter(({ key }) => pending.includes(key)).map(({ record }) => pageIdOfRecord(record)));
  const targetBlock = targetProblem(schemeId, input.saved, input.published, pendingIds);
  const kept = input.pages.filter(({ key }) => newPages.includes(key) && !input.leftOut.has(key));
  // Each page of the saved set counts, also a page that an earlier run saved: Core checks the names of the whole set.
  const targetUnique = new Set(savedPages.flatMap((page) => questionsOf(page).flatMap((question) => uniqueNames(question))));

  const blocks = new Map<string, PageBlock[]>();
  const block = (key: string, item: PageBlock) => blocks.set(key, [...(blocks.get(key) ?? []), item]);
  if (targetBlock !== undefined) for (const { key } of kept) block(key, { key: "add-page:target", idKind: "scheme", name: String(schemeId), reason: targetBlock });

  // The questions of the kept new pages. A question clashes when one of its unique names is a unique name of the target.
  type Item = { key: string; label: string; question: Json; name: string; clash: boolean };
  const items: Item[] = kept.flatMap(({ key, record }) =>
    questionsOf(record.body).flatMap((question) => {
      const name = textOf(question.formName);
      return name === undefined ? [] : [{ key, label: pageLabel(record.body, pageIdOfRecord(record)), question, name, clash: uniqueNames(question).some((item) => targetUnique.has(item)) }];
    }),
  );
  const clashes: QuestionClash[] = [];
  const renames: Record<string, string> = {};
  const renameTargets: Record<string, string> = {};
  const given = (name: string) => (Object.hasOwn(input.renames, name) ? input.renames[name] : undefined);
  for (const item of items.filter(({ clash }) => clash)) {
    const newName = given(item.name);
    const clash: QuestionClash = { page: item.key, pageLabel: item.label, name: item.name, ...(newName !== undefined ? { newName } : {}) };
    clashes.push(clash);
    if (newName === undefined) {
      block(item.key, { key: `add-page:clash:${item.name}`, idKind: "question", name: item.name, reason: ADD_PAGES_TEXT.clash(item.name, schemeId) });
      continue;
    }
    // The other names of the new pages: each question that keeps its name, and each other new name.
    const others = new Set(
      items.flatMap((other) => {
        if (other === item) return [];
        if (!other.clash) return uniqueNames(other.question);
        const otherName = given(other.name);
        return otherName === undefined ? [] : uniqueNames(other.question, otherName);
      }),
    );
    const why = nameProblem(newName, item.question, schemeId, targetUnique, others);
    if (why !== undefined) {
      clash.problem = ADD_PAGES_TEXT.badName(item.name, newName, why);
      block(item.key, { key: `add-page:clash:${item.name}`, idKind: "question", name: item.name, reason: clash.problem });
      continue;
    }
    renames[item.name] = newName;
    Object.assign(renameTargets, derivedRenames(item.question, item.name, newName));
  }
  // A page that an earlier run saved keeps the new names of that run, from the import map.
  for (const { record } of input.pages.filter(({ key }) => pending.includes(key))) {
    for (const question of questionsOf(record.body)) {
      const name = textOf(question.formName);
      const newName = name === undefined ? undefined : given(name);
      if (name !== undefined && newName !== undefined && newName !== "") Object.assign(renameTargets, derivedRenames(question, name, newName));
    }
  }

  // The names of the set after the import, for the check of each name that a page or a page trigger names.
  const renamedKept = kept.map(({ key, record }) => ({ key, record, body: renamePage(record.body, renameTargets) }));
  const known = new Set([...savedPages, ...renamedKept.map(({ body }) => body)].flatMap((page) => questionsOf(page).flatMap((question) => knownNamesOf(question))));
  const triggers = pageTriggerRecords(input.settings, new Set(kept.map(({ record }) => pageIdOfRecord(record))));
  const groups = new Set(objects(isObject(input.saved) ? input.saved.riskGroups : []).flatMap((group) => (textOf(group.name) === undefined ? [] : [String(group.name)])));
  for (const { key, record, body } of renamedKept) {
    const id = pageIdOfRecord(record);
    const own = triggers.filter((trigger) => isObject(trigger.body) && trigger.body.pageName === id).map((trigger) => renameReferences(trigger.body, renameTargets));
    const missing = [...new Set([...pageReferences(body), ...own.flatMap(ruleNames)])].filter((name) => !known.has(name));
    if (missing.length > 0) block(key, { key: `add-page:names:${key}`, idKind: "page", name: pageLabel(record.body, id), reason: ADD_PAGES_TEXT.names(missing) });
    for (const name of riskGroupNamesOf(record.body)) {
      if (!groups.has(name)) block(key, { key: `add-page:risk-group:${name}`, idKind: "risk-group", name, reason: ADD_PAGES_TEXT.riskGroup(name, schemeId) });
    }
  }

  const named = [...kept, ...input.pages.filter(({ key }) => pending.includes(key))].flatMap(({ record }) => questionsOf(record.body));
  const finalName = (question: Json) => {
    const name = textOf(question.formName);
    return name !== undefined && Object.hasOwn(renameTargets, name) ? renameTargets[name] : name;
  };
  return {
    newPages,
    onTarget,
    pending,
    stale: newPages.filter((key) => input.added.has(key) || input.publishedByMap.has(key)),
    ...(targetBlock !== undefined ? { targetBlock } : {}),
    blocks,
    clashes,
    renames,
    renameTargets,
    bundleNames: [...new Set(named.flatMap((question) => formNamesOf(question)))],
    addedNames: [...new Set(named.flatMap((question) => formNamesOf(question, finalName(question))))],
    addedRatingNames: [...new Set(named.flatMap((question) => ratingNamesOfQuestion(question, finalName(question))))],
    triggers: triggers.length,
  };
}

export type AddPagesBodyInput = {
  // The saved set of the target, as Core gave it.
  basis: unknown;
  // The page ids of the bundle, in its order.
  order: readonly string[];
  // The kept new pages.
  pages: readonly BundleRecord[];
  settings: BundleRecord | undefined;
  resolve: Resolve;
  renames: Readonly<Record<string, string>>;
};

// The save body: the saved set of the target with each new page and each of its page triggers, remapped to target ids
// and renamed. A new page goes after the nearest earlier page of the bundle that the target has, or before the first
// page of the target. Each page of the target, each page trigger of the target, and the risk groups go with no change.
// An id with no target blocks the whole body. `parts` holds each new page and page trigger with its record, for the
// write check.
export function addPagesSaveBody({ basis, order, pages, settings, resolve, renames }: AddPagesBodyInput): SaveBodyResult {
  const set = isObject(basis) ? basis : {};
  const blocked: SetBlock[] = [];
  const parts: { record: BundleRecord; body: unknown }[] = [];
  const bodies = new Map<string, unknown>();
  for (const record of pages) {
    const id = pageIdOfRecord(record);
    const result = remapRecord(record, resolve);
    if (!result.ok) {
      blocked.push(...result.blocked.map((item) => ({ ...item, label: `Page ${pageLabel(record.body, id)}` })));
      continue;
    }
    const body = renamePage(result.body, renames);
    parts.push({ record, body });
    bodies.set(id, body);
  }
  const triggers: unknown[] = [];
  for (const record of pageTriggerRecords(settings, new Set(pages.map(pageIdOfRecord)))) {
    const result = remapRecord(record, resolve);
    if (!result.ok) {
      blocked.push(...result.blocked.map((item) => ({ ...item, label: `The page trigger of page ${String((record.body as Json).pageName)}` })));
      continue;
    }
    const body = renameReferences(result.body, renames);
    parts.push({ record, body });
    triggers.push(body);
  }
  if (blocked.length > 0) return { ok: false, blocked };
  const targetPages = list(set.questionPages);
  const targetIds = new Set(targetPages.map(pageIdOf).filter((id): id is string => id !== undefined));
  const first: unknown[] = [];
  const after = new Map<string, unknown[]>();
  const placed = new Set<string>();
  let anchor: string | undefined;
  for (const id of order) {
    if (targetIds.has(id)) {
      anchor = id;
      continue;
    }
    const body = bodies.get(id);
    if (body === undefined || placed.has(id)) continue;
    placed.add(id);
    if (anchor === undefined) first.push(body);
    else after.set(anchor, [...(after.get(anchor) ?? []), body]);
  }
  const rest = [...bodies].filter(([id]) => !placed.has(id)).map(([, body]) => body);
  const body: SaveBody = {
    questionPages: [...first, ...targetPages.flatMap((page) => [page, ...(after.get(pageIdOf(page) ?? "") ?? [])]), ...rest],
    pageTriggers: [...list(set.pageTriggers), ...triggers],
    riskGroups: list(set.riskGroups),
  };
  return { ok: true, body, parts };
}

// The read-back of a save that added pages: each page of the target is the same as in the basis, each new page of the
// body is present with each of its questions, and each risk group of the basis is present by name.
export function checkAddedPages(basis: unknown, sent: SaveBody, read: unknown, label = "Question set"): SetCheck {
  const rows: ReadBackRow[] = [];
  const missing: string[] = [];
  const readPages = pagesOf(read);
  const find = (id: string | undefined) => readPages.find((page) => pageIdOf(page) === id);
  const basisPages = pagesOf(basis);
  const basisIds = new Set(basisPages.map(pageIdOf));
  for (const page of basisPages) {
    const id = pageIdOf(page) ?? "";
    const found = find(id);
    const matches = found !== undefined && sameJson(page, found);
    rows.push({ field: `${label}: page ${id} of the target`, intended: "no change", readBack: found === undefined ? undefined : matches ? "no change" : "changed", matches });
    if (!matches) missing.push(found === undefined ? `page ${id} is not present` : `page ${id} changed`);
  }
  for (const page of sent.questionPages.filter((item) => !basisIds.has(pageIdOf(item)))) {
    const id = pageIdOf(page) ?? "";
    const found = find(id);
    const want = questionsOf(page).flatMap((question) => (textOf(question.formName) === undefined ? [] : [String(question.formName)]));
    const got = found === undefined ? undefined : questionsOf(found).map((question) => question.formName);
    const lost = got === undefined ? want : want.filter((name) => !got.includes(name));
    rows.push({ field: `${label}: new page ${id}`, intended: want, readBack: got, matches: found !== undefined && lost.length === 0 });
    if (found === undefined) missing.push(`page ${id} is not present`);
    else for (const name of lost) missing.push(`question ${name} on page ${id} is not present`);
  }
  const readGroups = new Set(objects(isObject(read) ? read.riskGroups : []).map((group) => group.name));
  for (const group of objects(isObject(basis) ? basis.riskGroups : [])) {
    const name = typeof group.name === "string" ? group.name : "";
    const found = readGroups.has(name);
    rows.push({ field: `${label}: risk group ${name}`, intended: name, readBack: found ? name : undefined, matches: found });
    if (!found) missing.push(`risk group ${name} is not present`);
  }
  return { rows, missing };
}

// The keys of the import map: a page that the import added to the existing scheme, and its publish.
export function addedPageKey(sourceId: SourceId): string {
  return mappingKey("page", sourceId);
}

export function publishedPageKey(sourceId: SourceId): string {
  return `publish:${addedPageKey(sourceId)}`;
}

// The new names that the import map saved for the target scheme: bundle question name to new name.
export function savedPageRenames(map: ImportMap | undefined, schemeId: number): Record<string, string> {
  return Object.fromEntries((map?.pageRenames ?? []).filter((item) => item.schemeId === schemeId).map(({ name, target }) => [name, target]));
}

// The map with each new name saved for the target scheme. A changed name replaces the saved one. With no change, the
// same map.
export function withSavedPageRenames(map: ImportMap, schemeId: number, renames: Readonly<Record<string, string>>): ImportMap {
  const saved: SavedQuestionName[] = [...(map.pageRenames ?? [])];
  let changed = false;
  for (const [name, target] of Object.entries(renames)) {
    if (target === "") continue;
    const at = saved.findIndex((item) => item.schemeId === schemeId && item.name === name);
    if (at >= 0 && saved[at].target === target) continue;
    if (at >= 0) saved[at] = { schemeId, name, target };
    else saved.push({ schemeId, name, target });
    changed = true;
  }
  return changed ? { ...map, pageRenames: saved } : map;
}

// The edits with the new name of one question. The new names are for one target scheme, so the edits name it too.
export function withPageRename<T extends { pageRenames?: Readonly<Record<string, string>>; questionNamesScheme?: number }>(edits: T, name: string, newName: string, schemeId: number): T {
  return { ...edits, pageRenames: { ...edits.pageRenames, [name]: newName }, questionNamesScheme: schemeId };
}

// The map without the entries of the pages that the plan adds again (AddPagesPlan.stale). The add step and Publish then
// record them again with the new target ids.
export function withoutStalePages(map: ImportMap, sourceIds: readonly SourceId[]): ImportMap {
  const keys = new Set(sourceIds.flatMap((sourceId) => [addedPageKey(sourceId), publishedPageKey(sourceId)]));
  const entries = map.entries.filter(({ key }) => !keys.has(key));
  return entries.length === map.entries.length ? map : { ...map, entries };
}
