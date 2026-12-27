import { applyChange, type ApplyProblem } from "../change/apply";
import { isSelect, takesAnswer } from "../change/one-change";
import type { CheckResult } from "../checks/types";
import { isMultiRow, MULTI_ROW_TYPES, parseControlType } from "../question-set/control-types";
import type { ParseIssue } from "../question-set/parse";
import type { Question, QuestionSet, TableColumn } from "../question-set/types";
import { answerType, isPartOfAddress } from "./spec-answer-types";
import type { Checklist, ChecklistItem } from "./spec-checklist";
import { compareBuild, insurerWords, isTermChoice, isTextOf, type Fault, type SectionComparison } from "./spec-compare";
import { askedConditions, conditionsSchema, readConditions, withConditions, recordsOf, type AskedCondition, type ConditionRecord, type SpecCondition } from "./spec-conditions";
import {
  applyUsable,
  checksOf,
  conditionRecords,
  conditionsOf,
  findSection,
  itemsAfter,
  namesOf,
  newFailures,
  object,
  operationVariants,
  propertiesOf,
  readOperation,
  text,
  withAnswers,
  withLabels,
  withoutEmptyPages,
  type BuildChange,
  type BuildOptions,
  type BuiltItem,
  type JoinRecord,
  type SectionState,
  type SpecBuild,
} from "./spec-build";
import { takenIn, withFreeNames } from "./spec-free-names";
import { conditionWords } from "./spec-fault-words";
import { insurerAsPerson } from "./spec-insurer";
import { setFreedOptional, setRequired, withSettings, type RequiredChange } from "./spec-required";
import { canBeSame, hasAllWords, optionKey, plainWords } from "./spec-texts";

// The correction of one section of a built specification (slice 11 Task 33). The model gets only the faults that code found
// and the questions that have them (spec-correct-input.ts). It gives new versions of these questions, the questions that
// are missing, or a reason. The module makes no network call.
//
// A fault can be wrong, because code made it. So there are three protections:
// - The model can answer a fault with a reason. The caller does not send that fault again (spec-correct-loop.ts).
// - Code never removes a question because the compare calls it invented. Only the reply can remove it, and changes names it.
//   A missing question and an invented one can be one question in two wordings. Both faults go in one call, and a reason
//   for a fault stops the addition or the removal for that fault.
// - changes has the values before and after each change, from the set and never from the reply.
//
// Code applies a change only to the parts of a question that have a fault, and only when the reply gives no reason for that
// fault. It adds only a question or an answer that is missing, or that can be a rewording of it. The compare then gives a doubt. It refuses each other change and records it. The changes
// that apply stay, and each one that does not apply is in refused. When the changes make the build worse, the build stays as it was (NotKept).

// A new version of a question or a column in its place. It gives no required setting, because code sets that from the
// specification (spec-required.ts).
export type NewVersion = { name: string; text: string; controlType: string; options: { key: string; value: string }[] };

export type CorrectionReply = {
  questions: NewVersion[];
  remove: string[];
  operations: BuildChange[];
  conditions: SpecCondition[];
  // fault is a faultId.
  reasons: FaultReason[];
  // The next two are only for the faults of a question that a model read in the text (asked in CorrectionInput).
  // settings has the ids of the required faults that code must correct. same names the question that already asks for a missing one.
  settings?: string[];
  same?: SameQuestion[];
};
export type SameQuestion = { fault: string; question: string };
export type FaultReason = { fault: string; reason: string };

// The identity of a fault in all rounds. A question can have one fault of each kind.
export function faultId(fault: Fault): string {
  return `${fault.kind}:${fault.kind === "invented" || fault.kind === "no-options" || fault.kind === "wording" ? fault.name : fault.itemId}`;
}

// The faults of a section that the model can correct. Code sets required itself from a table, so such a fault does not go to the model. A
// setting that a model read in the text goes, because code never changes it alone.
export function sendableFaults(comparisons: readonly SectionComparison[], sectionId: string): Fault[] {
  return comparisons.filter((one) => one.sectionId === sectionId).flatMap(({ faults }) => faults.filter((fault) => fault.kind !== "required" || fault.by === "model"));
}

const CORRECTION_KEYS = ["questions", "remove", "operations", "conditions", "reasons"] as const;

function replyShape(pageId: string | null): Record<string, unknown> {
  const opOf = (variant: Record<string, unknown>) => (propertiesOf(variant).op as { enum: string[] }).enum[0]!;
  const all = operationVariants();
  const variants = all.filter((variant) => opOf(variant) !== "add-option" && (pageId === null || opOf(variant) !== "add-page"));
  const question = propertiesOf(propertiesOf(all.find((variant) => opOf(variant) === "add-question")).question);
  const types = [...(question.controlType as { enum: string[] }).enum, ...MULTI_ROW_TYPES];
  return object(
    {
      questions: { type: "array", description: "The new versions of questions and columns that have a fault.", items: object({ name: text, text, controlType: { type: "string", enum: types }, options: question.options }, "One question in its place, with all its options.") },
      remove: { type: "array", description: "The form names of questions to remove.", items: text },
      operations: { type: "array", description: "The changes that add a missing question.", items: { type: "object", anyOf: variants } },
      conditions: conditionsSchema(),
      reasons: { type: "array", description: "The faults that you do not correct.", items: object({ fault: text, reason: text }, "The id of a fault, and why you do not correct it.") },
    },
    "The correction of the faults of one section.",
  );
}

// The schema in the prompt. It is the same for each call, so that cached input applies.
export const CORRECTION_REPLY_SCHEMA = replyShape(null);
const EXISTING_PAGE_SCHEMA = replyShape("");

const TEXT_ANSWERS = {
  settings: { type: "array", description: "The ids of the faults about required or optional that you correct.", items: text },
  same: { type: "array", description: "The missing questions that a question of the set already asks for.", items: object({ fault: text, question: text }, "The id of the fault, and the form name of the question that asks for it.") },
};

// The response_format schema of one call. When the page exists, a strict reply cannot add a second page. With isFromText, the reply also has
// the two answers for the questions that a model read in the text. The schema in the prompt stays the same.
export function correctionReplySchema(pageId: string | null, isFromText = false): Record<string, unknown> {
  const schema = pageId === null ? CORRECTION_REPLY_SCHEMA : EXISTING_PAGE_SCHEMA;
  return isFromText ? object({ ...propertiesOf(schema), ...TEXT_ANSWERS }, "The correction of the faults of one section.") : schema;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const hasExactly = (value: unknown, keys: readonly string[]): value is Record<string, unknown> => isRecord(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const isFull = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

function isVersion(value: unknown): value is NewVersion {
  if (!hasExactly(value, ["name", "text", "controlType", "options"]) || !isFull(value.name) || !isFull(value.text) || !isFull(value.controlType)) return false;
  return Array.isArray(value.options) && value.options.every((option) => hasExactly(option, ["key", "value"]) && typeof option.key === "string" && isFull(option.value));
}

// Read a reply strictly. A wrong name or fault id is not an issue here, because applyCorrection records it. It never throws.
export function parseCorrectionReply(value: unknown): { ok: true; reply: CorrectionReply } | { ok: false; issues: ParseIssue[] } {
  try {
    const extra = isRecord(value) ? (["settings", "same"] as const).filter((key) => Object.hasOwn(value, key)) : [];
    if (!hasExactly(value, [...CORRECTION_KEYS, ...extra])) return { ok: false, issues: [{ path: "$", message: `expected an object with only ${CORRECTION_KEYS.join(", ")}` }] };
    const issues: ParseIssue[] = [];
    const listOf = <T>(key: string, isItem: (item: unknown) => item is T): T[] => {
      const list = value[key];
      if (Array.isArray(list) && list.every(isItem)) return list;
      issues.push({ path: `$.${key}`, message: "expected a list of items in the form of the schema" });
      return [];
    };
    const questions = listOf("questions", isVersion);
    const remove = listOf("remove", isFull);
    const reasons = listOf("reasons", (item): item is FaultReason => hasExactly(item, ["fault", "reason"]) && isFull(item.fault) && isFull(item.reason));
    const settings = extra.includes("settings") ? listOf("settings", isFull) : null;
    const same = extra.includes("same") ? listOf("same", (item): item is SameQuestion => hasExactly(item, ["fault", "question"]) && isFull(item.fault) && isFull(item.question)) : null;
    const given = listOf("operations", (item): item is unknown => item !== undefined).map((item, index) => {
      const read = readOperation(item, `$.operations[${index}]`);
      return read.ok && read.value.op === "add-option" ? { ok: false as const, issues: [{ path: `$.operations[${index}].op`, message: "a new version gives the options" }] } : read;
    });
    const { conditions, issues: conditionIssues } = readConditions(value.conditions, "$.conditions");
    issues.push(...given.flatMap((item) => (item.ok ? [] : item.issues)), ...conditionIssues);
    if (issues.length > 0) return { ok: false, issues };
    const operations = given.flatMap((item) => (item.ok ? [item.value] : []));
    // A condition can name an option by the key that withLabels replaces, as in a section reply.
    const asChanges = questions.map(({ name, text: words, controlType, options }): BuildChange => ({ op: "add-question", page: "", question: { formName: name, controlType, text: words, required: false, options } }));
    return {
      ok: true,
      reply: {
        questions: questions.map((version) => ({ ...version, options: version.options.map(({ value: label }) => ({ key: label, value: label })) })),
        remove: [...remove],
        operations: operations.map(withLabels),
        conditions: withAnswers(conditions, [...operations, ...asChanges]),
        reasons: reasons.map(({ fault, reason }) => ({ fault: fault.trim(), reason: reason.trim() })),
        ...(settings === null ? {} : { settings: settings.map((fault) => fault.trim()) }),
        ...(same === null ? {} : { same: same.map(({ fault, question }) => ({ fault: fault.trim(), question: question.trim() })) }),
      },
    };
  } catch {
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, issues: [{ path: "$", message: "could not be read" }] };
  }
}

export type FieldView = { text: string; type: string; options: string[] };

// One change that the build has after the correction.
export type CorrectionChange =
  | { kind: "changed"; name: string; before: FieldView; after: FieldView }
  | { kind: "added"; name: string; after: FieldView }
  | { kind: "removed"; name: string; before: FieldView }
  // before and after are the condition in words, or null for a question that always shows.
  | { kind: "condition"; name: string; text: string; before: string | null; after: string | null };

// A change of the reply that code did not apply. The other changes of the reply still apply.
// - no-fault: the question has no fault that permits the change. parts names the parts that code left as they were, when
//   code used the other parts of the new version.
// - not-invented: the specification asks for the question, so the reply cannot remove it.
// - no-missing: the text is not a missing question or answer, or a rewording of one, so the reply cannot add it.
// - has-reason: the reply also says why it does not correct the fault, so it is not sure.
// - key-column: the table needs the column to tell its rows apart.
// - table-type: a question cannot become a table in its place, and a table cannot become a question.
// - unclear-name: the name without its table fits columns of more than one table.
// - one-of-more: the question asks for more than the fact, so it is not the question for it.
// - not-applied: SchemeServe does not accept it. problems says why.
// text is here for a question that the reply adds, because the build has no text for its name.
export type VersionPart = "text" | "type" | "options";
export type Refused = { what: "question" | "remove" | "condition" | "add" | "setting" | "same"; name: string; text?: string; parts?: VersionPart[]; why: "no-fault" | "not-invented" | "no-missing" | "has-reason" | "unclear-name" | "key-column" | "table-type" | "one-of-more" | "not-applied"; problems?: ApplyProblem[] };

// Why the build has none of the changes of the reply.
export type NotKept =
  // texts has the text of each new question by its name, because the build does not have it.
  | { kind: "not-applied"; problems: ApplyProblem[]; texts: Record<string, string> }
  | { kind: "check-failed"; checkIds: string[] }
  // The conditions of these questions were built, and the changes break them.
  | { kind: "condition-lost"; names: string[] }
  // These questions of the specification had a certain match, and they have none after the changes.
  | { kind: "match-lost"; names: string[] }
  | { kind: "worse"; faults: Fault[] }
  | { kind: "corrects-nothing" };

export type CorrectionResult = {
  // The same object as the input when no change is kept.
  build: SpecBuild;
  changes: CorrectionChange[];
  // The settings that code changed after the correction, without those of an added question.
  required: RequiredChange[];
  // The faults of the call that the build no longer has.
  corrected: Fault[];
  // The answers of the model for the faults that stay.
  reasons: FaultReason[];
  refused: Refused[];
  // The new questions of the reply whose system name code changed (spec-free-names.ts).
  renamed: JoinRecord[];
  notKept: NotKept | null;
};

type Field = { question: Question; column: TableColumn | null };

function findField(set: QuestionSet, name: string): Field | undefined {
  for (const question of set.questionPages.flatMap((page) => page.questions)) {
    if (question.formName === name) return { question, column: null };
    const column = question.columns.find(({ formName }) => `${question.formName ?? ""}_${formName ?? ""}` === name);
    if (column !== undefined) return { question, column };
  }
  return undefined;
}

function viewOf(set: QuestionSet, name: string): FieldView {
  const found = findField(set, name);
  const field = found?.column ?? found?.question;
  return { text: field?.text ?? "", type: field?.controlType ?? "", options: (field?.options ?? []).flatMap(({ value }) => value ?? []) };
}

// The set with each question replaced by the result of edit. A null result removes the question.
function mapQuestions(set: QuestionSet, edit: (question: Question) => Question | null): QuestionSet {
  return { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.flatMap((question) => edit(question) ?? []) })) };
}

// The set with the new version in the place of the question or the column. The slice 2 apply makes and checks the new
// version in a set without the old one, so it has the same rules as a new question.
function withVersion(set: QuestionSet, { name, text: words, controlType, options }: NewVersion): { ok: true; set: QuestionSet } | { ok: false; problems: ApplyProblem[] } {
  const { question, column } = findField(set, name)!;
  const old = column ?? question;
  const flags = { showOnFirstPremiumQuote: old.showOnFirstPremiumQuote, showOnMtaQuote: old.showOnMtaQuote, showOnRenewalQuote: old.showOnRenewalQuote };
  const fields = { formName: old.formName!, controlType, text: words, required: old.required, options, ...flags };
  // A new question can get its options from a later add-option. A new version has all of them.
  if (isSelect(controlType) && options.length === 0) return { ok: false, problems: [{ kind: "no-options-for-type", formName: name, controlType }] };
  if (column === null) {
    if (isMultiRow(question.controlType)) return { ok: true, set: mapQuestions(set, (one) => (one === question ? { ...one, text: words } : one)) };
    const page = set.questionPages.find(({ questions }) => questions.includes(question))!.questionPageId!;
    const applied = applyChange(mapQuestions(set, (one) => (one === question ? null : one)), { op: "add-question", page, after: null, question: fields });
    if (!applied.ok) return applied;
    return { ok: true, set: mapQuestions(set, (one) => (one === question ? { ...findField(applied.set, name)!.question, resetIfHidden: one.resetIfHidden } : one)) };
  }
  if (column.key === true && !takesAnswer(controlType)) return { ok: false, problems: [{ kind: "key-column-not-found", formName: question.formName!, column: column.formName! }] };
  const without = mapQuestions(set, (one) => (one === question ? { ...one, columns: one.columns.filter((item) => item !== column) } : one));
  const applied = applyChange(without, { op: "add-columns", formName: question.formName!, after: null, columns: [fields] });
  if (!applied.ok) return applied;
  const next = findField(applied.set, name)!.column!;
  const own = { ...next, resetIfHidden: column.resetIfHidden, ...(column.key === undefined ? {} : { key: column.key }) };
  return { ok: true, set: mapQuestions(set, (one) => (one === question ? { ...one, columns: one.columns.map((item) => (item === column ? own : item)) } : one)) };
}

// The checklist in which each missing question of the reply has the question that already asks for it, and the faults that are left. The
// compare then gives the two texts to the person, and no fault while the build has that question.
export function closeSame(checklist: Checklist, build: SpecBuild, faults: readonly Fault[], same: readonly SameQuestion[] = []): { checklist: Checklist; faults: Fault[]; refused: Refused[] } {
  const closed = new Map<string, string>();
  const refused: Refused[] = [];
  const items = new Map(checklist.sections.flatMap((section) => section.items).map((item) => [item.id, item]));
  for (const { fault: id, question } of same) {
    const fault = faults.find((one) => faultId(one) === id);
    const { name, isUnclear } = findName(build.set, question);
    const item = fault?.kind === "missing" ? items.get(fault.itemId) : undefined;
    if (fault?.kind !== "missing" || item?.from === undefined) refused.push({ what: "same", name: name ?? question, why: "no-fault" });
    else if (name === null || isUnclear) refused.push({ what: "same", name: question, why: "unclear-name" });
    else if (isPartOfAddress(item, viewOf(build.set, name).type)) refused.push({ what: "same", name, why: "one-of-more" });
    else closed.set(fault.itemId, name);
  }
  if (closed.size === 0) return { checklist, faults: [...faults], refused };
  return {
    checklist: { ...checklist, sections: checklist.sections.map((section) => ({ ...section, items: section.items.map((item) => (closed.has(item.id) ? { ...item, sameAs: closed.get(item.id)! } : item)) })) },
    faults: faults.filter((fault) => fault.kind !== "missing" || !closed.has(fault.itemId)),
    refused,
  };
}

const itemName = (item: BuiltItem): string | null => (item.kind === "question" || item.kind === "table" ? item.formName : item.kind === "column" ? `${item.formName}_${item.column}` : null);

const statesOf = ({ pages }: Pick<SpecBuild, "pages">) => pages.flatMap((page) => page.sections);
const mapStates = (pages: SpecBuild["pages"], edit: (state: SectionState) => SectionState): SpecBuild["pages"] => pages.map((page) => ({ ...page, sections: page.sections.map(edit) }));
const itemsOf = (state: SectionState) => (state.state === "built" ? state.items : []);

type FoundName = { name: string | null; isUnclear: boolean };

// The question or column that a name of the reply means, in the whole set, so that a bare name never means a column when a
// question has that name. The reply can give the name of a column without its table when only one table has such a column.
function findName(set: QuestionSet, given: string): FoundName {
  const all = set.questionPages.flatMap((page) => page.questions).flatMap((question) => [question.formName ?? "", ...question.columns.map((column) => `${question.formName ?? ""}_${column.formName ?? ""}`)]);
  const same = (name: string) => name.toLowerCase() === given.trim().toLowerCase();
  const exact = all.find((name) => name === given) ?? all.find(same);
  if (exact !== undefined) return { name: exact, isUnclear: false };
  const columns = all.filter((name) => name.includes("_") && same(name.slice(name.indexOf("_") + 1)));
  return { name: columns.length === 1 ? columns[0]! : null, isUnclear: columns.length > 1 };
}

const REMOVED_ALL = "Assist removed each question of this section, because the specification does not ask for it.";

export type CorrectionJob = {
  // A build after setRequired.
  build: SpecBuild;
  checklist: Checklist;
  sectionId: string;
  // The faults that the call gave to the model.
  faults: readonly Fault[];
  reply: CorrectionReply;
  options?: BuildOptions;
};

// The faults of the call by question, and the ids of the faults for which the reply gives a reason.
type Permits = { byName: ReadonlyMap<string, readonly Fault[]>; answered: ReadonlySet<string>; items: ReadonlyMap<string, ChecklistItem> };

function permitsOf({ checklist, faults, reply }: CorrectionJob): Permits {
  const byName = new Map<string, Fault[]>();
  for (const fault of faults) if (fault.kind !== "missing") byName.set(fault.name, [...(byName.get(fault.name) ?? []), fault]);
  return { byName, answered: new Set(reply.reasons.map(({ fault }) => fault)), items: new Map(checklist.sections.flatMap((section) => section.items).map((item) => [item.id, item])) };
}

// A question with more than one answer has one CheckBox for each answer, so its correction can add a CheckBox.
const needsBoxes = ({ type, options }: ChecklistItem) => type !== null && options !== null && ["several", "tick"].includes(answerType(type).kind);
const isBoxType = (controlType: string) => ["CheckBox", "YesNo", "YesNoDropDown"].includes(parseControlType(controlType) ?? "");
const hasAnswer = (words: string, option: string) => ` ${plainWords(words)} `.includes(` ${plainWords(option)} `);

// The missing questions and answers. Each one is there one time, and it goes away when a change of the reply takes it. A
// missing question with more than one answer is in both lists, because one question or one tick box for each answer can add
// it. The first change that takes one of the two decides.
type Missing = { items: ChecklistItem[]; answers: { item: ChecklistItem; option: string }[] };

function missingOf(faults: readonly Fault[], items: Permits["items"]): Missing {
  const answers = new Map<string, Missing["answers"][number]>();
  for (const fault of faults) {
    const item = fault.kind === "invented" || fault.kind === "no-options" ? undefined : items.get(fault.itemId);
    if (item === undefined || !needsBoxes(item)) continue;
    const options = fault.kind === "options" ? fault.missing : fault.kind === "type" || fault.kind === "missing" ? item.options! : [];
    for (const option of options) answers.set(JSON.stringify([item.id, optionKey(option)]), { item, option });
  }
  return { items: faults.flatMap((fault) => (fault.kind === "missing" ? (items.get(fault.itemId) ?? []) : [])), answers: [...answers.values()] };
}

// The ways in which a text can be a missing question or answer, from the most certain one to a rewording.
type Way = (missing: Missing, words: string, controlType: string) => { item: ChecklistItem; option: string | null } | undefined;
const asItem = (isIt: (item: ChecklistItem, words: string) => boolean): Way => ({ items }, words) => {
  const item = items.find((one) => isIt(one, words));
  return item === undefined ? undefined : { item, option: null };
};
const asAnswer: Way = ({ answers }, words, controlType) => (isBoxType(controlType) ? (answers.find(({ option }) => plainWords(option) === plainWords(words)) ?? answers.find(({ option }) => hasAnswer(words, option))) : undefined);
const SAME_TEXT = [asItem((item, words) => plainWords(item.text) === plainWords(words)), asItem((item, words) => isTextOf(item, words))];
const WAYS = [...SAME_TEXT, asAnswer, asItem((item, words) => hasAllWords(item.text, words) && canBeSame(item.text, words)), asItem((item, words) => hasAllWords(item.text, words))];

function take(missing: Missing, ways: readonly Way[], words: string, controlType = ""): { item: ChecklistItem; option: string | null } | undefined {
  const found = ways.map((way) => way(missing, words, controlType)).find((one) => one !== undefined);
  if (found === undefined) return undefined;
  const { item, option } = found;
  missing.items = missing.items.filter((one) => one !== item);
  missing.answers = missing.answers.filter((one) => one.item !== item || (option !== null && one.option !== option));
  return found;
}

// open has no reason in the reply, and answered has one.
type Wanted = { open: Missing; answered: Missing };

function wantedOf({ faults }: CorrectionJob, { answered, items }: Permits): Wanted {
  const isAnswered = (fault: Fault) => answered.has(faultId(fault));
  return { open: missingOf(faults.filter((fault) => !isAnswered(fault)), items), answered: missingOf(faults.filter(isAnswered), items) };
}

// The changes of the reply that code permits, on the set and the section states, before the conditions. renamed holds the
// questions that got the words of a missing question.
type Draft = { set: QuestionSet; pages: SpecBuild["pages"]; changed: Set<string>; renamed: Set<string>; removed: Set<string>; added: BuiltItem[]; refused: Refused[] };

// The new version with only the parts that a fault permits, or null when it then changes nothing. refused holds the parts
// that code leaves as they were.
function permittedVersion(set: QuestionSet, version: NewVersion, faults: readonly Fault[], { answered, items }: Permits, wanted: Wanted): { version: NewVersion | null; refused: VersionPart[]; isRenamed: boolean } {
  const { question, column } = findField(set, version.name)!;
  const old = column ?? question;
  const oldType = old.controlType ?? "";
  const oldOptions = (old.options ?? []).flatMap(({ key, value }) => (value == null ? [] : [{ key: key ?? value, value }]));
  const open = faults.filter((fault) => !answered.has(faultId(fault)));
  const ofType = open.find((fault) => fault.kind === "type");
  // An invented question can become a missing one. Then each of its parts can be wrong.
  const isRenamed = open.some(({ kind }) => kind === "invented") && take(wanted.open, SAME_TEXT, version.text) !== undefined;
  // A list becomes the first tick box of its question, and the text then has the words of one answer.
  const isFirstBox = ofType?.kind === "type" && needsBoxes(items.get(ofType.itemId)!) && take(wanted.open, [asAnswer], version.text, version.controlType) !== undefined;
  // The new text is about the same fact, and it does not have the fault.
  const ofWording = open.find((fault) => fault.kind === "wording");
  const isReworded = ofWording?.kind === "wording" && canBeSame(old.text ?? "", version.text) && insurerAsPerson(insurerWords(items.get(ofWording.itemId)!), version.text) === null;
  // Only another type can hold the answers of a TermChoice (isEmptyList).
  const isEmptyTerm = isTermChoice(oldType) && open.some(({ kind }) => kind === "no-options");
  const listType = isSelect(version.controlType) ? version.controlType : "DropDown";
  const controlType = isRenamed || ofType !== undefined ? version.controlType : isEmptyTerm ? listType : oldType;
  const canList = isRenamed || open.some(({ kind }) => kind === "options" || kind === "no-options") || !isSelect(oldType);
  const next: NewVersion = { name: version.name, text: isRenamed || isFirstBox || isReworded ? version.text : (old.text ?? ""), controlType, options: !isSelect(controlType) ? [] : canList ? version.options : oldOptions };
  const values = (options: NewVersion["options"]) => JSON.stringify(options.map(({ value }) => value));
  const isSameType = (a: string, b: string) => (parseControlType(a) ?? a) === (parseControlType(b) ?? b);
  const refused: VersionPart[] = [
    ...(version.text.trim() === next.text.trim() ? [] : ["text" as const]),
    ...(isSameType(version.controlType, controlType) ? [] : ["type" as const]),
    ...(!isSelect(controlType) || values(version.options) === values(next.options) ? [] : ["options" as const]),
  ];
  const isChanged = next.text !== (old.text ?? "") || !isSameType(controlType, oldType) || values(next.options) !== values(isSelect(oldType) ? oldOptions : []);
  return { version: isChanged ? next : null, refused, isRenamed };
}

function applyVersions(draft: Draft, versions: readonly NewVersion[], permits: Permits, wanted: Wanted): void {
  for (const given of versions) {
    const { name, isUnclear } = findName(draft.set, given.name);
    const faults = permits.byName.get(name ?? "") ?? [];
    const refuse = (why: Refused["why"], parts?: VersionPart[]) => draft.refused.push({ what: "question", name: name ?? given.name, why, ...(parts === undefined ? {} : { parts }) });
    if (name === null || faults.length === 0 || draft.changed.has(name)) {
      refuse(isUnclear ? "unclear-name" : "no-fault");
      continue;
    }
    if (faults.every((fault) => permits.answered.has(faultId(fault)))) {
      refuse("has-reason");
      continue;
    }
    const field = findField(draft.set, name)!;
    if (isMultiRow((field.column ?? field.question).controlType) !== isMultiRow(given.controlType)) {
      refuse("table-type");
      continue;
    }
    const { version, refused, isRenamed } = permittedVersion(draft.set, { ...given, name }, faults, permits, wanted);
    if (version === null) {
      if (refused.length > 0) refuse(faults.some((fault) => fault.kind !== "condition" && permits.answered.has(faultId(fault))) ? "has-reason" : "no-fault");
      continue;
    }
    if (refused.length > 0) refuse("no-fault", refused);
    const applied = withVersion(draft.set, version);
    if (!applied.ok) {
      draft.refused.push({ what: "question", name, why: "not-applied", problems: applied.problems });
      continue;
    }
    draft.set = applied.set;
    draft.changed.add(name);
    if (isRenamed) draft.renamed.add(name);
  }
}

function applyRemovals(draft: Draft, names: readonly string[], { byName, answered }: Permits): void {
  const { set } = draft;
  for (const given of names) {
    const { name, isUnclear } = findName(set, given);
    if (name !== null && draft.removed.has(name)) continue;
    const refuse = (why: Refused["why"]) => draft.refused.push({ what: "remove", name: name ?? given, why });
    if (name === null || draft.changed.has(name) || !(byName.get(name) ?? []).some(({ kind }) => kind === "invented")) {
      refuse(isUnclear ? "unclear-name" : "not-invented");
      continue;
    }
    if (answered.has(`invented:${name}`)) {
      refuse("has-reason");
      continue;
    }
    const { question, column } = findField(draft.set, name)!;
    if (column?.key === true) {
      refuse("key-column");
      continue;
    }
    draft.removed.add(name);
    if (column === null) for (const { formName } of question.columns) draft.removed.add(`${name}_${formName ?? ""}`);
    draft.set = mapQuestions(draft.set, (one) => (one !== question ? one : column === null ? null : { ...one, columns: one.columns.filter((item) => item !== column) }));
  }
  if (draft.removed.size === 0) return;
  const isGone = (item: BuiltItem) => draft.removed.has(item.kind === "option" ? item.formName : (itemName(item) ?? ""));
  draft.pages = mapStates(draft.pages, (state) => (state.state === "built" ? { ...state, items: state.items.filter((item) => !isGone(item)) } : state));
}

type Addition = { operation: BuildChange; itemId: string | null };

// The operations that add only what is missing, each with the item of the checklist that it adds. A table stays when the
// specification asks for it, or when a column of it is missing. In the second case it has only these columns, because the
// specification does not name the table.
function permittedAdditions(draft: Draft, operations: readonly BuildChange[], wanted: Wanted): Addition[] {
  // The texts of the reply. The most certain way comes first for all of them, so that a rewording never takes the place of
  // the exact text.
  type Added = { name: string; text: string; controlType: string; isTable: boolean };
  const partsOf = (operation: BuildChange): Added[] => {
    if (operation.op === "add-question") return [{ name: operation.question.formName, text: operation.question.text, controlType: operation.question.controlType, isTable: false }];
    if (operation.op !== "add-table" && operation.op !== "add-columns") return [];
    const { formName, columns } = operation.op === "add-table" ? operation.question : operation;
    const table = operation.op === "add-table" ? [{ name: formName, text: operation.question.text, controlType: operation.question.controlType, isTable: true }] : [];
    return [...table, ...columns.map((column) => ({ name: `${formName}_${column.formName}`, text: column.text, controlType: column.controlType, isTable: false }))];
  };
  const parts = operations.map(partsOf);
  const itemOf = new Map<Added, string>();
  const withReason = new Set<Added>();
  for (const way of WAYS) {
    for (const part of parts.flat()) {
      if (itemOf.has(part) || withReason.has(part)) continue;
      const found = take(wanted.open, [way], part.text, part.controlType);
      if (found !== undefined) itemOf.set(part, found.item.id);
      else if (way(wanted.answered, part.text, part.controlType) !== undefined) withReason.add(part);
    }
  }
  const canAdd = (part: Added): boolean => {
    // The compare gives no fault for a table that is only the place of its columns.
    if (!itemOf.has(part) && !part.isTable) draft.refused.push({ what: "add", name: part.name, text: part.text, why: withReason.has(part) ? "has-reason" : "no-missing" });
    return itemOf.has(part);
  };
  const kept = operations.flatMap((operation, index): Addition[] => {
    const own = parts[index]!;
    const idOf = (part: Added | undefined) => (part === undefined ? null : (itemOf.get(part) ?? null));
    if (operation.op === "add-page") return [{ operation, itemId: null }];
    if (operation.op === "add-question") return canAdd(own[0]!) ? [{ operation, itemId: idOf(own[0]) }] : [];
    if (operation.op !== "add-table" && operation.op !== "add-columns") return [];
    if (operation.op === "add-table" && canAdd(own[0]!)) return [{ operation, itemId: idOf(own[0]) }];
    const columnParts = own.filter(({ isTable }) => !isTable);
    const isKept = columnParts.map(canAdd);
    const itemId = idOf(columnParts.find((_, place) => isKept[place]));
    if (operation.op === "add-columns") {
      const columns = operation.columns.filter((_, place) => isKept[place]);
      return columns.length === 0 ? [] : [{ operation: { ...operation, columns }, itemId }];
    }
    const { keyColumn } = operation.question;
    const columns = operation.question.columns.filter((_, place) => isKept[place]);
    return columns.length === 0 ? [] : [{ operation: { ...operation, question: { ...operation.question, columns, keyColumn: columns.some(({ formName }) => formName === keyColumn) ? keyColumn : null } }, itemId }];
  });
  return kept.every(({ operation }) => operation.op === "add-page") ? [] : kept;
}

// Add each missing question at its place in the order of the specification: before the questions of the section that the
// checklist has after it. As in a section call, a part that does not apply goes to refused, and the others stay. The result is true for a
// condition that names such a part, and that would go to another question with that name.
function applyAdditions(draft: Draft, { build, checklist, sectionId }: CorrectionJob, additions: readonly Addition[]): (condition: SpecCondition) => boolean {
  const unclear: ((condition: SpecCondition) => boolean)[] = [];
  const order = checklist.sections.find((section) => section.sectionId === sectionId)?.items ?? [];
  const placeOf = new Map(compareBuild(checklist, build).flatMap(({ matches }) => matches).map(({ itemId, name }) => [name, order.findIndex(({ id }) => id === itemId)]));
  for (const { operation, itemId } of additions) {
    const place = order.findIndex(({ id }) => id === itemId);
    const own = [...itemsOf(findSection({ set: draft.set, pages: draft.pages }, sectionId).state), ...draft.added];
    const later = place === -1 ? [] : own.filter((item) => (placeOf.get(itemName(item) ?? "") ?? -1) > place);
    const applied = applyUsable(draft.set, [operation], [], sectionId, [...later, ...itemsAfter({ set: draft.set, pages: draft.pages }, sectionId)], () => []);
    draft.refused.push(...applied.skipped.map(({ text: words, problems }): Refused => ({ what: "add", name: "", text: words, why: "not-applied", problems })));
    unclear.push(applied.isUnclear);
    draft.set = applied.set;
    draft.added.push(...applied.items);
    for (const item of applied.items) if (place !== -1 && itemName(item) !== null) placeOf.set(itemName(item)!, place);
  }
  return (condition) => unclear.some((isUnclear) => isUnclear(condition));
}

// The conditions of the reply that code permits, and which conditions of the build they replace.
// left gives the answers of a condition that stay beside the conditions of the reply.
type Conditions = { asked: SpecCondition[]; targets: Set<string>; left: (asked: AskedCondition, record: ConditionRecord) => string[] };

// - A question with a condition fault, or a question that is new, gets all its conditions from the reply.
// - A question that depends on a changed question gets only the conditions on that question. Each other condition stays,
//   and so does each answer that the changed question still has.
function permittedConditions(draft: Draft, given: readonly SpecCondition[], records: readonly ConditionRecord[], { byName, answered }: Permits): Conditions {
  const own = namesOf(draft.added);
  const whole = new Set<string>();
  const parts = new Set<string>();
  const partOf = (target: string, question: string) => JSON.stringify([target, question]);
  const wordsOf = (answers: readonly string[]) => JSON.stringify(answers.map((answer) => answer.trim().toLowerCase()).sort());
  const asked = given.flatMap((condition): SpecCondition[] => {
    const show = condition.show.flatMap((shown) => {
      const { name, isUnclear } = findName(draft.set, shown);
      const refuse = (why: Refused["why"]) => {
        draft.refused.push({ what: "condition", name: name ?? shown, why });
        return [];
      };
      if (name === null) return refuse(isUnclear ? "unclear-name" : "no-fault");
      const table = name.includes("_") ? name.slice(0, name.indexOf("_")) : null;
      const controller = findName(draft.set, condition.question).name ?? (table === null ? null : findName(draft.set, `${table}_${condition.question}`).name);
      const fault = byName.get(name)?.find(({ kind }) => kind === "condition");
      if (own.has(name) || draft.renamed.has(name) || (fault !== undefined && !answered.has(faultId(fault)))) {
        whole.add(name);
        return [name];
      }
      const current = records.filter(({ target, question }) => target === name && question === controller);
      if (current.length > 0 && draft.changed.has(controller!)) {
        parts.add(partOf(name, controller!));
        return [name];
      }
      // The reply repeats a condition that stays.
      if (current.some(({ test, answers }) => test === condition.test && wordsOf(answers) === wordsOf(condition.answers))) return [];
      return refuse(fault === undefined ? "no-fault" : "has-reason");
    });
    return show.length === 0 ? [] : [{ ...condition, show }];
  });
  // The reply can give an answer again, and then it does not stay a second time.
  const isGiven = (target: string, { test }: AskedCondition, answer: string) => asked.some((condition) => condition.show.includes(target) && condition.test === test && condition.answers.some((other) => other.trim().toLowerCase() === answer.trim().toLowerCase()));
  const isValid = (one: AskedCondition, answer: string) => recordsOf(draft.set, [{ sectionId: "", conditions: [{ ...one, answers: [answer] }] }])[0]!.state === "built";
  const left = (one: AskedCondition, { target, question }: ConditionRecord): string[] => {
    if (whole.has(target)) return [];
    return parts.has(partOf(target, question)) ? one.answers.filter((answer) => isValid(one, answer) && !isGiven(target, one, answer)) : one.answers;
  };
  return { asked, targets: new Set(asked.flatMap(({ show }) => show)), left };
}

// The text of each question that the reply gives, by its name.
function textsOf({ operations, questions }: CorrectionReply): Record<string, string> {
  const added = operations.flatMap((operation): [string, string][] => {
    if (operation.op === "add-question") return [[operation.question.formName, operation.question.text]];
    if (operation.op !== "add-table" && operation.op !== "add-columns") return [];
    const { formName, columns } = operation.op === "add-table" ? operation.question : operation;
    return [...(operation.op === "add-table" ? [[formName, operation.question.text] as [string, string]] : []), ...columns.map((column): [string, string] => [`${formName}_${column.formName}`, column.text])];
  });
  return Object.fromEntries([...questions.map(({ name, text: words }) => [name, words] as const), ...added]);
}

// The settings of the faults that the reply corrects, by form name. A reason for the same fault wins.
function permittedSettings(draft: Draft, { faults, reply }: CorrectionJob, { answered }: Permits): Map<string, boolean> {
  const settings = new Map<string, boolean>();
  for (const id of reply.settings ?? []) {
    const fault = faults.find((one) => faultId(one) === id);
    if (fault?.kind !== "required") draft.refused.push({ what: "setting", name: "", why: "no-fault" });
    else if (answered.has(id)) draft.refused.push({ what: "setting", name: fault.name, why: "has-reason" });
    else settings.set(fault.name, fault.expected);
  }
  return settings;
}

// The set with no trigger of the targets. withConditions then adds the triggers of the conditions that are left.
function withoutTriggers(set: QuestionSet, targets: ReadonlySet<string>): QuestionSet {
  const off = <T extends { resetIfHidden: boolean }>(field: T, name: string): T => (targets.has(name) ? { ...field, resetIfHidden: false } : field);
  const shown = mapQuestions(set, (question) => ({ ...off(question, question.formName ?? ""), columns: question.columns.map((column) => off(column, `${question.formName ?? ""}_${column.formName ?? ""}`)) }));
  return { ...shown, questionPages: shown.questionPages.map((page) => ({ ...page, questionTriggers: page.questionTriggers.filter(({ targetQuestion }) => !targets.has(targetQuestion ?? "")) })) };
}

// The section with the new items and conditions. A section with nothing left is not built.
function stateAfter(state: SectionState, items: BuiltItem[], conditions: AskedCondition[], checks: CheckResult[]): SectionState {
  const { sectionId } = state;
  const notBuilt = state.state === "built" ? state.notBuilt : state.state === "not-built" ? state.reason : null;
  const given = { ...(conditions.length === 0 ? {} : { conditions }), ...("refused" in state ? { refused: state.refused } : {}) };
  if (items.length === 0 && !conditions.some(({ hasTarget }) => hasTarget)) return { sectionId, state: "not-built", reason: notBuilt ?? REMOVED_ALL, ...given };
  return { sectionId, state: "built", items, ...given, notBuilt, checks };
}

// The questions with no condition fault that lost an answer of a changed question, when the reply gives neither a new answer
// nor the condition again. given holds the conditions of the reply that code permits.
function lostAnswers(build: SpecBuild, next: SpecBuild, { changed, removed }: Draft, { byName }: Permits, given: readonly AskedCondition[]): string[] {
  const answersOf = (one: SpecBuild) => {
    const all = new Map<string, Set<string>>();
    for (const { state, target, question, test, answers } of conditionRecords(one)) {
      if (state !== "built" || !changed.has(question) || removed.has(question) || removed.has(target) || byName.get(target)?.some(({ kind }) => kind === "condition")) continue;
      const own = all.get(target) ?? new Set<string>();
      for (const answer of answers) own.add(JSON.stringify([question, test, answer.toLowerCase()]));
      all.set(target, own);
    }
    return all;
  };
  const after = answersOf(next);
  // A new answer of the question can be a new word for the old one, so the condition must then have it.
  const hasNewAnswer = (name: string) => viewOf(next.set, name).options.some((option) => !viewOf(build.set, name).options.some((old) => optionKey(old) === optionKey(option)));
  const isGiven = (target: string) =>
    given.some((one) => {
      const name = one.target === target ? findName(next.set, one.question).name : null;
      return name !== null && changed.has(name) && !hasNewAnswer(name);
    });
  return [...answersOf(build)].flatMap(([target, old]) => {
    const now = after.get(target);
    return now === undefined || (!isGiven(target) && [...old].some((answer) => !now.has(answer)) && [...now].every((answer) => old.has(answer))) ? [target] : [];
  });
}

// Why the new build is worse than the old one, or null.
function whyNotKept({ build, checklist, faults, options = {} }: CorrectionJob, next: SpecBuild, touched: ReadonlySet<string>, gone: ReadonlySet<string>): NotKept | null {
  const builtConditions = (one: SpecBuild) => new Set(conditionRecords(one).flatMap(({ state, target }) => (state === "built" ? [target] : [])));
  const nowNotBuilt = new Set(conditionRecords(next).flatMap(({ state, target }) => (state === "not-built" ? [target] : [])));
  const lostConditions = [...builtConditions(build)].filter((name) => !gone.has(name) && nowNotBuilt.has(name));
  if (lostConditions.length > 0) return { kind: "condition-lost", names: lostConditions };
  const checkIds = newFailures(checksOf(build.set, options), checksOf(next.set, options));
  if (checkIds.length > 0) return { kind: "check-failed", checkIds };
  const [old, now] = [compareBuild(checklist, build), compareBuild(checklist, next)];
  const matched = new Set(now.flatMap(({ matches }) => matches).map(({ itemId }) => itemId));
  // The list of the model can have the same mistake as the question, and the right text then has no certain match.
  const wordings = now.flatMap((section) => section.faults).filter(({ kind }) => kind === "wording").map(faultId);
  const isReworded = (name: string) => faults.some((fault) => fault.kind === "wording" && fault.name === name && !wordings.includes(faultId(fault)));
  const lostMatches = old.flatMap(({ matches }) => matches).filter(({ itemId, name }) => !matched.has(itemId) && !isReworded(name));
  if (lostMatches.length > 0) return { kind: "match-lost", names: lostMatches.map(({ name }) => name) };
  const before = old.flatMap((section) => section.faults);
  const after = now.flatMap((section) => section.faults);
  const had = new Set(before.map(faultId));
  const isNew = (fault: Fault) => !had.has(faultId(fault));
  // A new fault of a question that the correction did not touch is worse, also when another fault went away.
  // The same applies to a question that the correction added and that the specification does not ask for.
  const elsewhere = after.filter((fault) => isNew(fault) && fault.kind !== "missing" && (fault.kind === "invented" || !touched.has(fault.name)));
  if (after.length > before.length || elsewhere.length > 0) return { kind: "worse", faults: after.filter(isNew) };
  const left = new Set(after.map(faultId));
  return faults.some((fault) => !left.has(faultId(fault))) ? null : { kind: "corrects-nothing" };
}

function conditionOf(build: SpecBuild, name: string): string | null {
  return conditionWords(conditionRecords(build).filter(({ target, state }) => target === name && state === "built"), (other) => viewOf(build.set, other).text);
}

// Apply the reply to the build. It never changes the input.
export function applyCorrection(job: CorrectionJob): CorrectionResult {
  const { build, checklist, sectionId, faults, reply } = job;
  const permits = permitsOf(job);
  const wanted = wantedOf(job, permits);
  const draft: Draft = { set: build.set, pages: build.pages, changed: new Set(), renamed: new Set(), removed: new Set(), added: [], refused: [] };
  const result = (fields: Partial<CorrectionResult>): CorrectionResult => {
    const left = new Set(sendableFaults(compareBuild(checklist, fields.build ?? build), sectionId).map(faultId));
    const isOpen = (id: string) => left.has(id) && faults.some((fault) => faultId(fault) === id);
    // The problems of a reply with no part that applies are in notKept.
    const refused = fields.notKept?.kind === "not-applied" ? draft.refused.filter(({ why }) => why !== "not-applied") : draft.refused;
    return { build, changes: [], required: [], corrected: [], renamed: [], notKept: null, ...fields, refused, reasons: reply.reasons.filter(({ fault }) => isOpen(fault)) };
  };

  applyVersions(draft, reply.questions, permits, wanted);
  applyRemovals(draft, reply.remove, permits);
  const permitted = permittedAdditions(draft, reply.operations, wanted);
  const free = withFreeNames({ operations: permitted.map(({ operation }) => operation), conditions: reply.conditions, notBuilt: null }, takenIn(draft.set));
  draft.refused.push(...free.unclear.map(({ what, text: words }): Refused => ({ what: what === "condition" ? "condition" : "add", name: "", text: words, why: "unclear-name" })));
  const isUnclear = applyAdditions(draft, job, free.reply.operations.map((operation, index) => ({ operation, itemId: permitted[free.places[index]!]!.itemId })));
  const given = (free.reply.conditions ?? []).filter((condition) => {
    if (!isUnclear(condition)) return true;
    draft.refused.push({ what: "condition", name: condition.show[0] ?? "", why: "unclear-name" });
    return false;
  });
  const problems = draft.refused.flatMap((one) => one.problems ?? []);
  if (problems.length > 0 && draft.changed.size + draft.removed.size + draft.added.length === 0) return result({ notKept: { kind: "not-applied", problems, texts: textsOf(reply) } });

  const records = conditionRecords(build);
  const own = namesOf(draft.added);
  const { asked: conditions, targets: newTargets, left: answersLeft } = permittedConditions(draft, given, records, permits);
  const settings = permittedSettings(draft, job, permits);
  if (draft.changed.size + draft.removed.size + draft.added.length + conditions.length + settings.size === 0) return result({});

  // conditionRecords gives one record for each condition of the sections, in their order.
  const recordOf = new Map(conditionsOf(build).flatMap((section) => section.conditions).map((asked, index) => [asked, records[index]!]));
  // The specification does not ask for a removed question, so it does not ask for a condition on it. The question that the condition hid then shows, and
  // setRequired gives it the setting of the specification. With no clear setting, setFreedOptional makes it optional.
  // freed has the section of the condition by the name of that question.
  const freed = new Map<string, string>();
  const pages = mapStates(draft.pages, (state) => {
    if (!("conditions" in state) || state.conditions === undefined) return state;
    const { conditions: old, ...rest } = state;
    const kept = old.flatMap((asked) => {
      if (draft.removed.has(asked.target)) return [];
      if (draft.removed.has(recordOf.get(asked)!.question)) {
        freed.set(asked.target, state.sectionId);
        return [];
      }
      const answers = answersLeft(asked, recordOf.get(asked)!);
      return answers.length === asked.answers.length ? [asked] : answers.length === 0 ? [] : [{ ...asked, answers }];
    });
    return kept.length === 0 ? rest : { ...rest, conditions: kept };
  });
  const names = namesOf([...statesOf({ pages }).flatMap(itemsOf), ...draft.added]);
  const asked = askedConditions(conditions, names, names, draft.set);
  const checks = checksOf(draft.set, job.options ?? {});
  // A page that the build added stays only while it has a question.
  const all = withoutEmptyPages({ set: withoutTriggers(draft.set, new Set([...newTargets, ...draft.removed, ...freed.keys()])), items: [...statesOf({ pages }).flatMap(itemsOf), ...draft.added] });
  const isKept = (item: BuiltItem) => all.items.includes(item);
  const after = mapStates(pages, (state) => {
    const items = itemsOf(state).filter(isKept);
    if (state.sectionId !== sectionId) return state.state === "built" ? { ...state, items } : state;
    return stateAfter(state, [...items, ...draft.added.filter(isKept)], [...(("conditions" in state ? state.conditions : undefined) ?? []), ...asked], checks);
  });
  const set = withConditions(all.set, conditionsOf({ pages: after }));
  const settled = setRequired({ set, pages: after }, checklist);
  const { build: freedBuild, changes: madeOptional } = setFreedOptional(settled.build, checklist, freed);
  const next = settings.size === 0 ? freedBuild : withSettings(freedBuild, settings);
  const itemOf = new Map(faults.flatMap((fault) => (fault.kind === "required" ? [[fault.name, fault.itemId] as const] : [])));
  const chosen = [...settings].map(([name, value]): RequiredChange => ({ sectionId, itemId: itemOf.get(name) ?? null, name, text: viewOf(next.set, name).text, required: value }));
  const required = [...settled.changes, ...madeOptional, ...chosen];

  const lost = lostAnswers(build, next, draft, permits, asked);
  if (lost.length > 0) return result({ notKept: { kind: "condition-lost", names: lost } });
  const notKept = whyNotKept(job, next, new Set([...permits.byName.keys(), ...own, ...newTargets]), draft.removed);
  if (notKept !== null) return result({ notKept });
  const left = new Set(compareBuild(checklist, next).flatMap((section) => section.faults).map(faultId));
  const nextChecks = checksOf(next.set, job.options ?? {});
  return result({
    build: { set: next.set, pages: mapStates(next.pages, (state) => (state.sectionId === sectionId && state.state === "built" ? { ...state, checks: nextChecks } : state)) },
    changes: changesOf(build, next, draft),
    required: required.filter(({ name }) => !own.has(name)),
    renamed: free.renamed.filter((one) => one.kind === "renamed" && own.has(one.to)),
    corrected: faults.filter((fault) => !left.has(faultId(fault))),
  });
}

// The conditions that work, by the question that they show.
function workingConditions(build: SpecBuild): Map<string, string> {
  const byTarget = new Map<string, string>();
  for (const { state, target, question, test, answers } of conditionRecords(build)) if (state === "built") byTarget.set(target, `${byTarget.get(target) ?? ""}${JSON.stringify([question, test, answers])}`);
  return byTarget;
}

function changesOf(build: SpecBuild, next: SpecBuild, draft: Draft): CorrectionChange[] {
  const isTop = (name: string) => findField(build.set, name)?.column == null || !draft.removed.has(findField(build.set, name)!.question.formName ?? "");
  // The new answers of a question can also complete an earlier condition of another question. So each question is here whose
  // condition is different, not only those of the reply.
  const [was, is] = [workingConditions(build), workingConditions(next)];
  const own = namesOf(draft.added);
  const targets = [...new Set([...was.keys(), ...is.keys()])].filter((name) => was.get(name) !== is.get(name) && !own.has(name) && !draft.removed.has(name));
  return [
    ...[...draft.changed].filter((name) => !draft.removed.has(name)).map((name): CorrectionChange => ({ kind: "changed", name, before: viewOf(build.set, name), after: viewOf(next.set, name) })),
    ...[...draft.removed].filter(isTop).map((name): CorrectionChange => ({ kind: "removed", name, before: viewOf(build.set, name) })),
    ...draft.added.flatMap((item): CorrectionChange[] => (itemName(item) === null ? [] : [{ kind: "added", name: itemName(item)!, after: viewOf(next.set, itemName(item)!) }])),
    ...targets.map((name): CorrectionChange => ({ kind: "condition", name, text: viewOf(next.set, name).text, before: conditionOf(build, name), after: conditionOf(next, name) })),
  ];
}
