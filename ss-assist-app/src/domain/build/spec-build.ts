import { applyChange, newColumn, newPage, newQuestion, newTable, type ApplyProblem } from "../change/apply";
import {
  RESERVED_PAGE_IDS,
  caseOnlyProblems,
  corePageIdProblems,
  corePageProblems,
  parseAddColumns,
  parseAddTable,
  parseOneChange,
  type AddOption,
  type AddPage,
  type AddQuestion,
  type AddTable,
  type BuildOnlyChange,
} from "../change/one-change";
import { ONE_CHANGE_SCHEMA, addColumnsVariant, addTableVariants } from "../change/one-change-schema";
import { ALL_CHECKS, runChecks } from "../checks/run-checks";
import type { Check, CheckResult } from "../checks/types";
import { isBlank } from "../question-set/blank";
import { isMultiRow, loadOrDiscountType, parseControlType } from "../question-set/control-types";
import { buildNameIndex } from "../question-set/names";
import type { ParseIssue } from "../question-set/parse";
import type { Question, QuestionPage, QuestionSet } from "../question-set/types";
import { CONDITION_REASON, askedConditions, conditionsSchema, readConditions, recordsOf, withConditions, type AskedCondition, type ConditionRecord, type ConditionsOfSection, type SpecCondition } from "./spec-conditions";
import { MAX_INDEX_NAME_CHARS, MAX_PAGE_TITLE_CHARS, isIndexName, isIndexTitle } from "./spec-index";
import { pageKey, type PlanPage } from "./spec-plan";
import { resolveTable, type ColumnsOperation, type TableOperation, type TableSettingRecords } from "./spec-table";

// The section calls of a specification build (slice 11 Tasks 21 and 28). There is one call for each section of a page of
// the plan. The sections that do not need each other run at the same time, and spec-assemble.ts puts their replies together. The
// model gets the name index of the sections that it needs, the page, and the text of the section. It
// gives slice 2 operations, and a reason for each part of the section that gives no operation. Spec:
// docs/specs/doing/slice-11-build-from-specification.md, "The model build", steps 3 and 4.
//
// Code never trusts the reply. parseSectionReply reads each operation with the slice 2 readers. recordSection gives each
// new item its position, applies the operations with the slice 2 apply (applyChange), then runs the slice 1 checks. If
// one operation does not apply, or a fail check finds a new problem because of it, code leaves out that operation, and the section keeps the
// others (applyUsable). The state of the section names each part that code left out. When no part is left, the section fails and the set stays
// as it was before the section. The other sections keep their result. The module makes no network call.
//
// The correction of a build (spec-correct.ts) uses the same readers, apply, and checks, so it has no rules of its own.
//
// The position rule (nameBefore): a new item goes before the first item of its list that a later section of the plan
// built. If there is none, it goes at the end. So the questions keep the order of the reply and of the plan, also when
// an earlier section runs again after a later one. The same rule applies to the columns of a table and to the pages.

// The ops that a build uses. A build starts from a set with no lookups, so a lookup question is not allowed. add-table
// and add-columns are not ops of the chat (BuildOnlyChange in one-change.ts). No op adds a risk group, so a build cannot
// make one. The conditions of a reply are not operations, because code makes their triggers (spec-conditions.ts).
const CHAT_OPS = ["add-page", "add-question", "add-option"] as const;
export const BUILD_OPS = [...CHAT_OPS, "add-table", "add-columns"] as const;

// An operation of the reply. It has no position, because code gives the position.
export type BuildChange = Omit<AddPage, "after"> | Omit<AddQuestion, "after"> | AddOption | TableOperation | ColumnsOperation;

// notBuilt is the reason of the model for each part of the section that gives no operation, or null when the operations
// build all of it. conditions is absent when the reply gives none, as each reply before Task 31. needs has the ids of the sections that the call did
// not see and that it must see (spec-assemble.ts). It is absent when the reply names none.
export type SectionReply = { operations: BuildChange[]; conditions?: SpecCondition[]; notBuilt: string | null; needs?: string[] };

// The name index that the model sees. It holds no question text, no option, and no rule.
// - pages: the pages of the set so far, without Core's own pages. Each page has its form names in order, and a table has
//   its type and the form names of its columns.
// - otherNames: the form names that a new question must not have and that no listed page shows. They are the questions of
//   the pages that are left out, and the names of the calculation page that Core adds.
export type IndexTable = { table: string; type: string; columns: string[] };
export type IndexPage = { id: string; title: string; questions: (string | IndexTable)[] };
export type SpecNameIndex = { pages: IndexPage[]; otherNames: string[] };

// One item that a section built. Coverage reads these records. Code gives the section id, never the model.
export type BuiltItem =
  | { sectionId: string; kind: "page"; pageId: string }
  | { sectionId: string; kind: "question"; pageId: string; formName: string }
  | { sectionId: string; kind: "option"; formName: string; key: string }
  // A MultiPage or a TableControl. Each setting says if the specification gave it, or if it is a suggestion of code.
  | ({ sectionId: string; kind: "table"; pageId: string; formName: string } & TableSettingRecords)
  // formName is the form name of the table, and column the form name of the column.
  // isMoved is true for a question that code moved from its page to the table (spec-place.ts).
  | { sectionId: string; kind: "column"; formName: string; column: string; isMoved?: true };

// Why a section failed.
// - call-failed: the browser records a failure of the call itself, such as a time-out, with the error code of the act
//   route. message is the fixed text of the route, and code is the Workers AI error code, when the route gave them.
// - unreadable: the reply does not parse.
// - empty-reply: the reply builds nothing (buildsNothing) and has no reason.
// - not-applied: each operation that does not apply, by its place in the reply from 0, with all its problems. skipped names
//   the same parts for a person, as in a built section.
export type SectionFailure =
  | { kind: "call-failed"; error: string; message?: string; code?: number }
  | { kind: "unreadable" }
  | { kind: "empty-reply" }
  | { kind: "not-applied"; operations: { index: number; problems: ApplyProblem[] }[]; skipped?: SkippedPart[] }
  | { kind: "check-failed"; checkIds: string[] };

// The state of one section of a build. notBuilt of a built section is the reason for the part that it does not build.
// conditions holds what the section asked for, and conditionRecords gives the state of each one. checks holds the results of
// the checks on the set after the section. A section that gives only conditions of unknown questions is not built, and it
// also keeps them, so that no condition goes without a record. refused holds the answers that the section gave to a list whose
// options come from the person (BuildOptions.given). joined holds what code changed because another section, which the call did not
// see, picked the same system name (spec-assemble.ts).
export type SectionState =
  | { sectionId: string; state: "not-run" }
  | { sectionId: string; state: "built"; items: BuiltItem[]; conditions?: AskedCondition[]; notBuilt: string | null; checks: CheckResult[]; refused?: RefusedOption[]; joined?: JoinRecord[]; skipped?: SkippedPart[] }
  | { sectionId: string; state: "not-built"; reason: string; conditions?: AskedCondition[]; refused?: RefusedOption[]; joined?: JoinRecord[] }
  | { sectionId: string; state: "failed"; failure: SectionFailure };

// renamed: the question got another system name. text is the text of the question, and from is the name that the model gave. alsoIn is the
// section that has the name, when its question also has the same text.
// not-seen: the section gave answers for a list, or questions for a table, that it did not see. Code did not add them. name is the name that the
// model gave, and items has the answers or the texts of the questions.
// need-not-seen: the section named these sections as a need, and the call that sees them failed or did not start. So the result is from the first call.
// why is absent when another section picked the same name. Else SchemeServe does not accept the name (spec-free-names.ts): it keeps the name for
// itself, the name is in use or has a wrong character, or the reply gave the name two times.
export type JoinRecord = { kind: "need-not-seen"; sectionIds: string[] } | { kind: "renamed"; text: string; from: string; to: string; alsoIn?: string; why?: "reserved" | "not-accepted" | "repeated" } | { kind: "not-seen"; what: "answers" | "questions"; name: string; items: string[] };

// A part of a reply that code did not use, because it does not apply (applyUsable). The other parts of the section are built. text is the text of
// the question, the column, or the answer. For a condition, it has the questions that it names. problems is empty for a part that needs another
// part that code did not use.
export type SkippedPart = { what: "page" | "question" | "table" | "column" | "answer" | "condition"; text: string; problems: ApplyProblem[]; checkIds?: string[] };

// question is the text of the question.
export type RefusedOption = { question: string; option: string };

// The pages of one build with their sections, both in plan order, and the set of the sections that are built so far.
export type SpecBuild = { set: QuestionSet; pages: { title: string; sections: SectionState[] }[] };

export type BuildOptions = {
  // The checks to run. The default is every slice 1 check.
  checks?: readonly Check[];
  // False when the base set has no risk groups that Core gave. The default is true.
  riskGroupsRead?: boolean;
  // The form names of the questions whose options the person gave (spec-given-options.ts). No section adds an option to them.
  given?: ReadonlySet<string>;
  // The form names of the other sections that the section saw (spec-assemble.ts). A condition of the section can show only its own questions and
  // these. With none, it can show each question that a section built.
  seen?: ReadonlySet<string>;
};

const ONLY_REFUSED = "The section gives only answers for a list whose options you gave, so Assist did not use them.";

type Schema = Record<string, unknown>;

export const text = { type: "string", minLength: 1 } as const;

export function object(properties: Schema, description: string): Schema {
  return { type: "object", description, properties, required: Object.keys(properties), additionalProperties: false };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function propertiesOf(schema: unknown): Schema {
  return isObject(schema) && isObject(schema.properties) ? schema.properties : {};
}

function opOf(variant: unknown): unknown {
  const op = propertiesOf(variant).op;
  return isObject(op) && Array.isArray(op.enum) ? op.enum[0] : undefined;
}

// A control type that a slice 2 add refuses: a multi-row type, or a load or discount type (checkAdd in one-change.ts).
function refusedType(type: unknown): boolean {
  return typeof type === "string" && (isMultiRow(type) || loadOrDiscountType(type) !== null);
}

// The add-question variant with the control types that a slice 2 add refuses taken out of the enum, so that a strict
// reply cannot hold one.
function narrowedQuestion(variant: Schema): Schema {
  const properties = propertiesOf(variant);
  const question = properties.question as Schema;
  const questionProperties = propertiesOf(question);
  const controlType = questionProperties.controlType as Schema;
  const types = (controlType.enum as unknown[]).filter((type) => !refusedType(type));
  return { ...variant, properties: { ...properties, question: { ...question, properties: { ...questionProperties, controlType: { ...controlType, enum: types } } } } };
}

// The descriptions of the slice 2 variants that name the position.
const DESCRIPTIONS: Readonly<Record<string, string>> = {
  "add-page": "Add a new page with no questions.",
  "add-question": "Add a new question to a page.",
};

// A variant with no after field, because code gives the position.
function withoutAfter(variant: Schema): Schema {
  const { after: _after, ...properties } = propertiesOf(variant);
  const description = DESCRIPTIONS[String(opOf(variant))] ?? variant.description;
  return { ...variant, description, properties, required: Object.keys(properties) };
}

// The variants of the slice 2 schema for the build ops, with no lookup variant, and the variants of the table ops.
export function operationVariants(): Schema[] {
  const variants = (ONE_CHANGE_SCHEMA.anyOf as readonly Schema[]).filter((variant) => {
    const op = opOf(variant);
    if (!(CHAT_OPS as readonly unknown[]).includes(op)) return false;
    return op !== "add-question" || !("fileLookup" in propertiesOf(propertiesOf(variant).question));
  });
  return [...variants, ...addTableVariants(), addColumnsVariant()].map((variant) => withoutAfter(opOf(variant) === "add-question" ? narrowedQuestion(variant) : variant));
}

// unseen has the ids that the needs can name. The prompt has no ids, because it is the same for each section. With no such section, an id is free
// text, because no reply can satisfy an empty enum.
function needsSchema(unseen: readonly string[] = []): Schema {
  return { type: "array", description: "The ids of the sections that you do not see and that this section needs.", items: unseen.length === 0 ? { type: "string" } : { type: "string", enum: [...unseen] } };
}

function replyShape(variants: Schema[], needs: Schema): Schema {
  return object(
    {
      operations: { type: "array", description: "The changes that build the section, in the order that they must apply.", items: { type: "object", anyOf: variants } },
      conditions: conditionsSchema(),
      notBuilt: { anyOf: [text, { type: "null" }], description: "Each part of the section that gives no change, with the reason, or null when the changes build all of it." },
      needs,
    },
    "The changes that build one section of a page.",
  );
}

// The schema of the reply in the prompt. It is the same for each section, so that cached input applies.
export const SECTION_REPLY_SCHEMA = replyShape(operationVariants(), needsSchema());

// The response_format schema of one section call. When the page exists, a strict reply cannot add a second page.
// unseen has the ids of the sections that the call does not see. The reply always has "needs", because the prompt shows it. When the strict schema
// did not have it, the model could not write the field and could not stop, and it repeated its last text (9 of 19 second calls, 2026-12-27).
export function sectionReplySchema(pageId: string | null, unseen: readonly string[] = []): Schema {
  return replyShape(operationVariants().filter((variant) => pageId === null || opOf(variant) !== "add-page"), needsSchema(unseen));
}

const REPLY_KEYS = ["operations", "conditions", "notBuilt", "needs"];

type Parsed<T> = { ok: true; value: T } | { ok: false; issues: ParseIssue[] };

// Read one operation. The slice 2 readers need a position, so the reader gives null, and code gives the real position
// later. A position in the reply has no effect.
export function readOperation(value: unknown, path: string): Parsed<BuildChange> {
  if (!isObject(value)) return { ok: false, issues: [{ path, message: "expected an object" }] };
  const refused = (issues: ParseIssue[]) => ({ ok: false as const, issues: issues.map((issue) => ({ ...issue, path: `${path}${issue.path.slice(1)}` })) });
  const placed = { ...value, after: null };
  if (value.op === "add-table" || value.op === "add-columns") {
    const parsed = value.op === "add-table" ? parseAddTable(placed) : parseAddColumns(placed);
    if (!parsed.ok) return refused(parsed.issues);
    const { after: _after, ...change } = parsed.change;
    return { ok: true, value: change };
  }
  const parsed = parseOneChange(value.op === "add-page" || value.op === "add-question" ? placed : value);
  if (!parsed.ok) return refused(parsed.issues);
  if (parsed.change.op === "add-option") return { ok: true, value: parsed.change };
  if (parsed.change.op !== "add-page" && parsed.change.op !== "add-question") {
    return { ok: false, issues: [{ path: `${path}.op`, message: `expected one of: ${BUILD_OPS.join(", ")}` }] };
  }
  if (parsed.change.op === "add-question" && parsed.change.question.fileLookup !== undefined) {
    return { ok: false, issues: [{ path: `${path}.question.fileLookup`, message: "a built set has no data lookups" }] };
  }
  const { after: _after, ...change } = parsed.change;
  return { ok: true, value: change };
}

type HasOptions = { options?: readonly { key: string; value: string }[] };

const YES_NO_TYPES: readonly (string | null)[] = ["YesNo", "YesNoDropDown", "CheckBox"];

// True for the options Yes and No, in any order or case, on a type that already has these two answers.
function saysOnlyYesNo(controlType: string, options: readonly { value: string }[]): boolean {
  return YES_NO_TYPES.includes(parseControlType(controlType)) && options.map(({ value }) => value.trim().toLowerCase()).sort().join() === "no,yes";
}

// The label of each option is its answer. SchemeServe shows the key as the text of the option
// (QSA/BLL/QuestionSetSerializerService.cs:687), and the model gave keys such as "BlockOfFlats". A specification gives one
// text for an answer, so code sets the key and the model cannot change it.
// A yes/no question takes no options. Code drops Yes and No there, because they say nothing more than the type. Other options stay, and the checks
// refuse the question.
export function withLabels(operation: BuildChange): BuildChange {
  const label = <T extends { key: string; value: string }>(option: T): T => (isBlank(option.value) ? option : { ...option, key: option.value });
  const all = <T extends HasOptions & { controlType: string }>(field: T): T => (field.options === undefined ? field : { ...field, options: saysOnlyYesNo(field.controlType, field.options) ? [] : field.options.map(label) });
  if (operation.op === "add-option") return { ...operation, option: label(operation.option) };
  if (operation.op === "add-question") return { ...operation, question: all(operation.question) };
  if (operation.op === "add-table") return { ...operation, question: { ...operation.question, columns: operation.question.columns.map(all) } };
  if (operation.op === "add-columns") return { ...operation, columns: operation.columns.map(all) };
  return operation;
}

// The conditions with the answers in place of the keys, because a condition of the reply can name an option by the key that
// withLabels replaces. An answer that is also the value of an option stays.
export function withAnswers(conditions: readonly SpecCondition[], operations: readonly BuildChange[]): SpecCondition[] {
  const options = operations.flatMap((operation): { name: string; key: string; value: string }[] => {
    const all = (name: string, { options: list = [] }: HasOptions) => list.map(({ key, value }) => ({ name, key, value }));
    if (operation.op === "add-option") return [{ name: operation.formName, ...operation.option }];
    if (operation.op === "add-question") return all(operation.question.formName, operation.question);
    const [table, columns] = operation.op === "add-table" ? [operation.question.formName, operation.question.columns] : operation.op === "add-columns" ? [operation.formName, operation.columns] : ["", []];
    return columns.flatMap((column) => [...all(column.formName, column), ...all(`${table}_${column.formName}`, column)]);
  });
  const plain = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
  const same = (a: string, b: string) => plain(a) === plain(b);
  return conditions.map((condition) => {
    const own = options.filter(({ name }) => same(name, condition.question));
    const answerOf = (answer: string) => {
      if (own.some(({ value }) => same(value, answer))) return answer;
      const values = new Set(own.filter(({ key, value }) => same(key, answer) && !isBlank(value)).map(({ value }) => value));
      return values.size === 1 ? [...values][0]! : answer;
    };
    return { ...condition, answers: condition.answers.map(answerOf) };
  });
}

// Read a section reply strictly: only operations, conditions, and notBuilt. Each operation is a change of a build op that a
// slice 2 reader reads. notBuilt is a reason that is not blank, or null. A reply can leave out conditions, because the
// saved replies of E4 before Task 31 have none. needsConditions is true for a reply of the model: with no such field, the
// conditions would be lost with no record, so the reply does not parse. unseen has the ids that the needs could name. Code ignores each other
// one. When unseen is absent, it keeps all of them. It never throws.
export function parseSectionReply(value: unknown, { needsConditions = false, unseen }: { needsConditions?: boolean; unseen?: readonly string[] } = {}): { ok: true; reply: SectionReply } | { ok: false; issues: ParseIssue[] } {
  try {
    if (!isObject(value) || Object.keys(value).some((key) => !REPLY_KEYS.includes(key)) || !Object.hasOwn(value, "operations") || !Object.hasOwn(value, "notBuilt")) {
      return { ok: false, issues: [{ path: "$", message: `expected an object with only ${REPLY_KEYS.join(", ")}` }] };
    }
    if (needsConditions && !Object.hasOwn(value, "conditions")) return { ok: false, issues: [{ path: "$.conditions", message: "expected a list" }] };
    const { operations, conditions: given = [], notBuilt, needs = [] } = value;
    if (!Array.isArray(needs) || !needs.every((need): need is string => typeof need === "string")) return { ok: false, issues: [{ path: "$.needs", message: "expected a list of section ids" }] };
    if (!Array.isArray(operations)) return { ok: false, issues: [{ path: "$.operations", message: "expected a list" }] };
    const read = operations.map((item, index) => readOperation(item, `$.operations[${index}]`));
    const { conditions, issues: conditionIssues } = readConditions(given, "$.conditions");
    const issues = [...read.flatMap((item) => (item.ok ? [] : item.issues)), ...conditionIssues];
    const reason = typeof notBuilt === "string" && notBuilt.trim() !== "" ? notBuilt.trim() : null;
    if (notBuilt !== null && reason === null) issues.push({ path: "$.notBuilt", message: "expected a string that is not blank, or null" });
    if (issues.length > 0) return { ok: false, issues };
    const changes = read.flatMap((item) => (item.ok ? [item.value] : []));
    const named = unseen === undefined ? needs : needs.filter((need) => unseen.includes(need));
    return { ok: true, reply: { operations: changes.map(withLabels), ...(conditions.length === 0 ? {} : { conditions: withAnswers(conditions, changes) }), notBuilt: reason, ...(named.length === 0 ? {} : { needs: [...named] }) } };
  } catch {
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, issues: [{ path: "$", message: "could not be read" }] };
  }
}

// True when no operation builds a question, a column, or an option. A new page alone builds nothing: a section that
// counted as built with only a page could never run again, and no record would say that it has no question.
function buildsNothing(operations: readonly BuildChange[]): boolean {
  return operations.every(({ op }) => op === "add-page");
}

// True for a reply that builds nothing, gives no reason, and names no need. The section must run again.
export function isEmptyReply({ operations, conditions = [], notBuilt, needs = [] }: SectionReply): boolean {
  return buildsNothing(operations) && conditions.length === 0 && notBuilt === null && needs.length === 0;
}

function isListed({ questionPageId: id }: QuestionPage): boolean {
  return id !== null && !isBlank(id) && !RESERVED_PAGE_IDS.includes(id);
}

function indexQuestion({ formName, controlType, columns }: Question): (string | IndexTable)[] {
  if (formName === null) return [];
  if (!isMultiRow(controlType)) return [formName];
  return [{ table: formName, type: parseControlType(controlType) ?? "", columns: columns.flatMap((column) => (column.formName === null ? [] : [column.formName])) }];
}

// The name index of the set so far. A page with no id or a blank id is left out, because no operation can name it. Core's
// own pages (RESERVED_PAGE_IDS) are left out too, because no question can go on them. So when the plan has a page with
// the title of one, such as "Cover Details", the model adds a new page. Core and the Mono editor both permit two pages
// with one title (slice 11 Task 13). A page with no title has an empty title.
//
// The index leaves out the names that Core makes for the parts of a question, such as "Office_County". A new name can
// equal one only when it has an underscore, which the prompt refuses, or when its table has the name of the question.
export function specNameIndex(set: QuestionSet): SpecNameIndex {
  const pages = set.questionPages.filter(isListed).map((page) => ({ id: page.questionPageId ?? "", title: page.pageTitle ?? "", questions: page.questions.flatMap(indexQuestion) }));
  const unlisted = set.questionPages.filter((page) => !isListed(page)).flatMap((page) => page.questions.flatMap(({ formName }) => (formName === null ? [] : [formName])));
  return { pages, otherNames: [...new Set([...unlisted, ...buildNameIndex(set).addedByCore.map(({ name }) => name)])] };
}

// The checks of a set. A built set is new, so Core has no saved names for it: each name is new.
export function checksOf(set: QuestionSet, options: BuildOptions): CheckResult[] {
  const input = { set, nameIndex: buildNameIndex(set), version: "saved" as const, savedNames: new Set<string>(), riskGroupsRead: options.riskGroupsRead ?? true };
  return runChecks(input, options.checks ?? ALL_CHECKS);
}

// A target that is a path in the set, such as "questionPages[2].questions[0].formName" (required-fields). A new page
// before that place changes the path of a problem that the set had before the section.
function isPathTarget(target: string): boolean {
  return target.includes("[");
}

// The findings of the fail checks that failed, by check id.
function failFindings(results: readonly CheckResult[]): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const result of results) {
    if (result.level === "fail" && result.state === "failed") found.set(result.id, result.findings.map((finding) => finding.target));
  }
  return found;
}

// The ids of the fail checks that find a problem after the section that they did not find before it, in the order of the
// results after the section. A finding is the same when its check and its target are the same, and a repeated finding
// counts each time. When a check had a finding with a path target before the section, a new page can move that path, so
// the check is compared by its count of findings only. A section only adds, so a count that goes up means a new problem.
export function newFailures(before: readonly CheckResult[], after: readonly CheckResult[]): string[] {
  const was = failFindings(before);
  const ids: string[] = [];
  for (const [id, targets] of failFindings(after)) {
    const old = was.get(id) ?? [];
    if (old.some(isPathTarget)) {
      if (targets.length > old.length) ids.push(id);
      continue;
    }
    const left = new Map<string, number>();
    for (const target of old) left.set(target, (left.get(target) ?? 0) + 1);
    const added = targets.some((target) => {
      const count = left.get(target) ?? 0;
      left.set(target, count - 1);
      return count <= 0;
    });
    if (added) ids.push(id);
  }
  return ids;
}

// A build of the pages of the plan from the set. No section has a result.
export function startBuild(set: QuestionSet, pages: readonly PlanPage[]): SpecBuild {
  return { set, pages: pages.map(({ title, sectionIds }) => ({ title, sections: sectionIds.map((sectionId) => ({ sectionId, state: "not-run" })) })) };
}

export function findSection({ pages }: SpecBuild, sectionId: string): { page: SpecBuild["pages"][number]; state: SectionState } {
  for (const page of pages) {
    const state = page.sections.find((section) => section.sectionId === sectionId);
    if (state !== undefined) return { page, state };
  }
  throw new Error("The section is not in the plan.");
}

function itemsOf(section: SectionState): BuiltItem[] {
  return section.state === "built" ? section.items : [];
}

// What the call of a section needs from the build: the title of its page, the id of that page, and the name index. The
// id is null when no section made the page yet and the set has no page with that title, so this section must add it.
export function sectionPlace(build: SpecBuild, sectionId: string): { pageTitle: string; pageId: string | null; index: SpecNameIndex } {
  const { page } = findSection(build, sectionId);
  const made = page.sections.flatMap(itemsOf).find((item) => item.kind === "page");
  const index = specNameIndex(build.set);
  const pageId = made?.pageId ?? index.pages.find(({ title }) => pageKey(title) === pageKey(page.title))?.id ?? null;
  return { pageTitle: page.title, pageId, index };
}

// The items that the sections after this one in the plan built.
export function itemsAfter({ pages }: SpecBuild, sectionId: string): BuiltItem[] {
  const sections = pages.flatMap((page) => page.sections);
  return sections.slice(sections.findIndex((section) => section.sectionId === sectionId) + 1).flatMap(itemsOf);
}

// The names of the questions, tables, and columns of the items, as Core gives them.
export function namesOf(items: readonly BuiltItem[]): Set<string> {
  return new Set(items.flatMap((item) => (item.kind === "question" || item.kind === "table" ? [item.formName] : item.kind === "column" ? [`${item.formName}_${item.column}`] : [])));
}

// The conditions that each section asked for, in plan order.
export function conditionsOf({ pages }: Pick<SpecBuild, "pages">): ConditionsOfSection[] {
  return pages.flatMap((page) => page.sections).flatMap((section) => ("conditions" in section && section.conditions !== undefined ? [{ sectionId: section.sectionId, conditions: section.conditions }] : []));
}

// The state of each condition that the sections asked for, in plan order, on the set of the build.
export function conditionRecords(build: SpecBuild): ConditionRecord[] {
  return recordsOf(build.set, conditionsOf(build));
}

// The position of a new item in a list, as the name of the item before it, or null for the start: before the first item
// that a later section built, or else at end. An item with no name cannot be the item before, so the search goes on to
// the item before that one.
function nameBefore(names: readonly (string | null)[], isLater: (name: string) => boolean, end = names.length): string | null {
  const later = names.findIndex((name) => name !== null && isLater(name));
  return names.slice(0, later === -1 ? end : later).filter((name) => name !== null).at(-1) ?? null;
}

// The page that has the question, or undefined.
function pageWith(set: QuestionSet, formName: string): QuestionPage | undefined {
  return set.questionPages.find((page) => page.questions.some((question) => question.formName === formName));
}

// The result with no page that the section added and that has no question, such as the page of covers that all went in the
// table of an earlier section. The next section that builds adds the page.
export function withoutEmptyPages<T extends { set: QuestionSet; items: BuiltItem[] }>(applied: T): T {
  const empty = new Set(applied.set.questionPages.flatMap(({ questionPageId, questions }) => (questions.length === 0 ? [questionPageId] : [])));
  const added = new Set(applied.items.flatMap((item) => (item.kind === "page" && empty.has(item.pageId) ? [item.pageId] : [])));
  if (added.size === 0) return applied;
  const questionPages = applied.set.questionPages.filter(({ questionPageId }) => questionPageId === null || !added.has(questionPageId));
  return { ...applied, set: { ...applied.set, questionPages }, items: applied.items.filter((item) => item.kind !== "page" || !added.has(item.pageId)) };
}

type Prepared = { change: AddPage | AddQuestion | AddOption | BuildOnlyChange; items: BuiltItem[] };

// The slice 2 change of an operation, with its position in the set, and the items that it builds.
function prepare(operation: BuildChange, sectionId: string, set: QuestionSet, later: readonly BuiltItem[]): Prepared {
  const afterOnPage = (id: string) => {
    const page = set.questionPages.find((item) => item.questionPageId === id);
    return nameBefore(page?.questions.map((item) => item.formName) ?? [], (name) => later.some((item) => (item.kind === "question" || item.kind === "table") && item.formName === name));
  };
  const columnItems = (formName: string, columns: readonly { formName: string }[]) => columns.map((column): BuiltItem => ({ sectionId, kind: "column", formName, column: column.formName }));
  switch (operation.op) {
    case "add-page": {
      // A new page goes after the last page of questions. Only Core's own pages and the post-quote pages come after it.
      const end = set.questionPages.reduce((last, page, index) => (isListed(page) && !page.isPostQuote ? index + 1 : last), 0);
      const after = nameBefore(set.questionPages.map((page) => page.questionPageId), (id) => later.some((item) => item.kind === "page" && item.pageId === id), end);
      return { change: { ...operation, after }, items: [{ sectionId, kind: "page", pageId: operation.page.questionPageId }] };
    }
    case "add-question":
      return { change: { ...operation, after: afterOnPage(operation.page) }, items: [{ sectionId, kind: "question", pageId: operation.page, formName: operation.question.formName }] };
    case "add-option":
      return { change: operation, items: [{ sectionId, kind: "option", formName: operation.formName, key: operation.option.key }] };
    case "add-table": {
      const { change, settings } = resolveTable({ ...operation, after: afterOnPage(operation.page) });
      const { formName, columns } = change.question;
      return { change, items: [{ sectionId, kind: "table", pageId: operation.page, formName, ...settings }, ...columnItems(formName, columns)] };
    }
    case "add-columns": {
      const { formName, columns } = operation;
      const table = pageWith(set, formName)?.questions.find((item) => item.formName === formName);
      const after = nameBefore(table?.columns.map((item) => item.formName) ?? [], (name) => later.some((item) => item.kind === "column" && item.formName === formName && item.column === name));
      return { change: { ...operation, after }, items: columnItems(formName, columns) };
    }
  }
}

// The names that the name index cannot hold (spec-index.ts). fullName gives the name that the problem shows.
function nameProblems(formNames: readonly string[], fullName = (name: string) => name): ApplyProblem[] {
  return formNames.filter((name) => !isIndexName(name)).map((name) => ({ kind: "name-not-in-index", formName: fullName(name), max: MAX_INDEX_NAME_CHARS }));
}

function pageProblems({ questionPageId: page, pageTitle }: AddPage["page"]): ApplyProblem[] {
  return [
    ...corePageIdProblems(page),
    ...(isIndexName(page) ? [] : [{ kind: "page-not-in-index" as const, page, part: "id" as const, max: MAX_INDEX_NAME_CHARS }]),
    ...(isIndexTitle(pageTitle) ? [] : [{ kind: "page-not-in-index" as const, page, part: "title" as const, max: MAX_PAGE_TITLE_CHARS }]),
  ];
}

function columnNameProblems(formName: string, columns: readonly { formName: string }[]): ApplyProblem[] {
  return nameProblems(columns.map((column) => column.formName), (name) => `${formName}_${name}`);
}

// The problems that only a build refuses.
// - checkOneChange compares the names of a table with no case. A question gets the same check here, so that the order of
//   the two does not matter.
// - No new item can go on one of Core's own pages, and no new page can have an id that looks like one of theirs.
// - The name index must be able to hold each new name and title (spec-index.ts).
function buildProblems(change: Prepared["change"], set: QuestionSet): ApplyProblem[] {
  switch (change.op) {
    case "add-page":
      return pageProblems(change.page);
    case "add-question":
      return [...caseOnlyProblems(change.question, buildNameIndex(set)), ...nameProblems([change.question.formName]), ...corePageProblems(change.page, change.question.formName)];
    case "add-table": {
      const { formName, columns } = change.question;
      return [...nameProblems([formName]), ...columnNameProblems(formName, columns), ...corePageProblems(change.page, formName)];
    }
    case "add-columns":
      return [...columnNameProblems(change.formName, change.columns), ...corePageProblems(pageWith(set, change.formName)?.questionPageId ?? null, change.formName)];
    case "add-option":
      return corePageProblems(pageWith(set, change.formName)?.questionPageId ?? null, change.formName);
  }
}

const TYPE_PROBLEMS: readonly ApplyProblem["kind"][] = ["unknown-control-type", "control-type-not-allowed", "field-not-allowed"];

// True when the control type of a question or a table that failed can be the fault, so its right type is not known. A
// problem with the type of a column is not a fault of the table.
function isTypeFault(change: AddQuestion | AddTable, problems: readonly ApplyProblem[]): boolean {
  return change.op === "add-table" ? !isMultiRow(change.question.controlType) : problems.some(({ kind }) => TYPE_PROBLEMS.includes(kind));
}

// The copy with a question that failed, on a page of its own that has no id. The question takes the place of a question
// of the set with the same form name, so that a later option or column gets its checks against this question.
function withFailedQuestion(set: QuestionSet, change: AddQuestion | AddTable): QuestionSet {
  const { formName } = change.question;
  const question = change.op === "add-table" ? newTable({ ...change.question, columns: change.question.columns.map(newColumn) }) : newQuestion(change.question);
  const pages = set.questionPages.map((page) => ({ ...page, questions: page.questions.filter((item) => item.formName !== formName) }));
  const own: QuestionPage = { ...newPage({ questionPageId: "", pageTitle: "", stubTitle: "" }), questionPageId: null, questions: [question] };
  return { ...set, questionPages: [...pages, own] };
}

function withControlType(set: QuestionSet, formName: string, controlType: string): QuestionSet {
  const typed = (question: Question) => (question.formName === formName ? { ...question, controlType } : question);
  return { ...set, questionPages: set.questionPages.map((page) => ({ ...page, questions: page.questions.map(typed) })) };
}

// The copy with a page that failed, at the position of the change.
function withFailedPage(set: QuestionSet, { page, after }: AddPage): QuestionSet {
  if (set.questionPages.some((item) => item.questionPageId === page.questionPageId)) return set;
  const index = after === null ? 0 : set.questionPages.findIndex((item) => item.questionPageId === after) + 1;
  return { ...set, questionPages: [...set.questionPages.slice(0, index), newPage(page), ...set.questionPages.slice(index)] };
}

// Apply each operation to a copy of the set. When one does not apply, the others still get their checks, so that the
// failure gives every problem of the reply. A problem that exists only because an earlier operation failed is left out:
// - A page that failed still goes in the copy, so a question of that page is checked on its own.
// - A question or a table that failed goes in the copy too, so its later options and columns are checked. When its
//   control type is the fault, an option gets the checks of a DropDown, and a column the checks of a MultiPage.
// Two checks are not possible or not made:
// - When a question fails and an earlier operation of the reply has the same form name, or failed with it, code cannot
//   tell which of the two a later option or column is for. So that option or column gets no check.
// - The new columns or the option of an operation that failed do not go in the copy. So a later operation that repeats
//   one of them gets no problem for that until the first one is correct.
export function applyAll(set: QuestionSet, operations: readonly BuildChange[], sectionId: string, later: readonly BuiltItem[]): { set: QuestionSet; items: BuiltItem[]; failed: { index: number; problems: ApplyProblem[] }[] } {
  let current = set;
  const items: BuiltItem[] = [];
  const failed: { index: number; problems: ApplyProblem[] }[] = [];
  const failedPages = new Set<string>();
  // The new questions and tables of the reply so far, by form name, and those of them that share a name or have
  // a wrong type.
  const names = new Set<string>();
  const ambiguous = new Set<string>();
  const typeFaults = new Set<string>();
  for (const [index, operation] of operations.entries()) {
    if (operation.op === "add-option" || operation.op === "add-columns") {
      if (ambiguous.has(operation.formName)) continue;
      if (typeFaults.has(operation.formName)) current = withControlType(current, operation.formName, operation.op === "add-option" ? "DropDown" : "MultiPage");
    }
    const { change, items: built } = prepare(operation, sectionId, current, later);
    const applied = applyChange(current, change);
    const problems = [...(applied.ok ? [] : applied.problems), ...buildProblems(change, current)].filter((problem) => !(problem.kind === "core-page-question" && failedPages.has(problem.page)));
    if (applied.ok && problems.length === 0) {
      current = applied.set;
      items.push(...built);
    } else {
      failed.push({ index, problems });
      if (change.op === "add-page") {
        failedPages.add(change.page.questionPageId);
        current = withFailedPage(current, change);
      } else if (change.op === "add-question" || change.op === "add-table") {
        const { formName } = change.question;
        if (names.has(formName)) ambiguous.add(formName);
        else current = withFailedQuestion(current, change);
        if (isTypeFault(change, problems)) typeFaults.add(formName);
      }
    }
    if (change.op === "add-question" || change.op === "add-table") names.add(change.question.formName);
  }
  return { set: current, items, failed };
}

// isUnclear is true for a condition that names a part that code left out, and that would go to another question with that name.
type Usable = { set: QuestionSet; items: BuiltItem[]; conditions: readonly SpecCondition[]; isUnclear: (condition: SpecCondition) => boolean; skipped: SkippedPart[]; failed: { index: number; problems: ApplyProblem[] }[] };

const PART: Readonly<Record<BuildChange["op"], SkippedPart["what"]>> = { "add-page": "page", "add-question": "question", "add-table": "table", "add-columns": "column", "add-option": "answer" };

// The texts of an operation for a person. An operation with more than one column gives one text for each.
function textsOf(operation: BuildChange): string[] {
  if (operation.op === "add-page") return [operation.page.pageTitle];
  if (operation.op === "add-option") return [operation.option.value];
  if (operation.op === "add-columns") return operation.columns.map(({ text }) => text.trim());
  return [operation.question.text.trim() || operation.question.formName];
}

// The operation with only the columns that columns has. A key column that is not there is no key column.
function withColumns(operation: TableOperation | ColumnsOperation, columns: TableOperation["question"]["columns"]): TableOperation | ColumnsOperation {
  if (operation.op === "add-columns") return { ...operation, columns };
  const { question } = operation;
  return { ...operation, question: { ...question, columns, keyColumn: columns.some(({ formName }) => formName === question.keyColumn) ? question.keyColumn : null } };
}

// The result of the operations that apply. One operation that does not apply must not lose the others of its section, because a lost
// question is worse than a part that the person reads in a list. So code leaves out the operation, or only the wrong columns of it, and
// applies the others again.
// - A later answer or column for a question that code left out is left out too. When the set has another question with that name, it would go
//   to the wrong one. For the same reason, code leaves out each condition with such a name. A condition can name a column without its table.
// - A condition of a question that is not there stays, because conditionRecords gives the reason.
// - failures gives the checks that a set newly fails. Code leaves out the first operation that causes them, if one operation does.
// failed has the problems of the first try, with the places of the operations.
export function applyUsable(from: QuestionSet, operations: readonly BuildChange[], conditions: readonly SpecCondition[], sectionId: string, later: readonly BuiltItem[], failures: (set: QuestionSet) => string[]): Usable {
  const key = (name: string) => name.trim().toLowerCase();
  let left = operations.map((operation, index) => ({ operation, index }));
  const apply = (list: typeof left) => applyAll(from, list.map(({ operation }) => operation), sectionId, later);
  const first = apply(left);
  if (first.failed.length === 0 && failures(first.set).length === 0) return { ...first, conditions, isUnclear: () => false, skipped: [] };
  const skipped: SkippedPart[] = [];
  // The names of the questions that code left out, with their place. lostColumns has the short name of each column.
  const lost = new Map<string, number>();
  const lostColumns = new Set<string>();
  const loseColumns = (table: string, columns: readonly { formName: string }[], index: number) => {
    for (const { formName } of columns) {
      if (!lost.has(key(`${table}_${formName}`))) lost.set(key(`${table}_${formName}`), index);
      lostColumns.add(key(formName));
    }
  };
  const skip = (index: number, problems: ApplyProblem[], checkIds?: string[]) => {
    const at = left.findIndex((one) => one.index === index);
    const { operation } = left[at]!;
    for (const text of textsOf(operation)) skipped.push({ what: PART[operation.op], text, problems, ...(checkIds === undefined ? {} : { checkIds }) });
    if ((operation.op === "add-question" || operation.op === "add-table") && !lost.has(key(operation.question.formName))) lost.set(key(operation.question.formName), index);
    if (operation.op === "add-table") loseColumns(operation.question.formName, operation.question.columns, index);
    if (operation.op === "add-columns") loseColumns(operation.formName, operation.columns, index);
    left.splice(at, 1);
  };
  for (let applied = first; ; applied = apply(left)) {
    const [wrong] = applied.failed;
    if (wrong !== undefined) {
      const at = left[wrong.index]!;
      const { operation, index } = at;
      if (operation.op === "add-table" || operation.op === "add-columns") {
        const before = left.slice(0, wrong.index);
        const all = operation.op === "add-table" ? operation.question.columns : operation.columns;
        const works = (columns: typeof all) => !apply([...before, { index, operation: withColumns(operation, columns) }]).failed.some((one) => one.index === before.length);
        const good = all.reduce<typeof all>((kept, column) => (works([...kept, column]) ? [...kept, column] : kept), []);
        if (good.length > 0 && good.length < all.length) {
          const wrongOnes = all.filter((column) => !good.includes(column));
          skipped.push(...wrongOnes.map(({ text }): SkippedPart => ({ what: "column", text: text.trim(), problems: wrong.problems })));
          loseColumns(operation.op === "add-table" ? operation.question.formName : operation.formName, wrongOnes, index);
          at.operation = withColumns(operation, good);
          continue;
        }
      }
      skip(index, wrong.problems);
      for (const one of [...left]) if ((one.operation.op === "add-option" || one.operation.op === "add-columns") && one.index > (lost.get(key(one.operation.formName)) ?? Infinity)) skip(one.index, []);
      continue;
    }
    const checkIds = failures(applied.set);
    const cause = checkIds.length === 0 ? undefined : left.find((one) => {
      const without = apply(left.filter((other) => other !== one));
      return without.failed.length === 0 && failures(without.set).length === 0;
    });
    if (cause !== undefined) {
      skip(cause.index, [], checkIds);
      continue;
    }
    const { full, short } = namesInSet(applied.set);
    // A question that the reply adds with the short name of a column comes first.
    const own = new Set(left.flatMap(({ operation }) => (operation.op === "add-question" || operation.op === "add-table" ? [key(operation.question.formName)] : [])));
    const names = new Set([...[...lost.keys(), ...[...lostColumns].filter((name) => !own.has(name))].filter((name) => full.has(name) || short.has(name))]);
    const isUnclear = ({ show, question }: SpecCondition) => [...show, question].some((name) => names.has(key(name)));
    skipped.push(...conditions.filter(isUnclear).map(({ show, question }): SkippedPart => ({ what: "condition", text: `${show.map((name) => textOfQuestion(applied.set, name)).join(", ")}: ${textOfQuestion(applied.set, question)}`, problems: [] })));
    return { ...applied, conditions: conditions.filter((condition) => !isUnclear(condition)), isUnclear, skipped, failed: first.failed };
  }
}

// The names of the set in lower case. short has the names of the columns without their table.
const namesInSet = (set: QuestionSet) => ({
  full: new Set(buildNameIndex(set).entries.map(({ name }) => name.toLowerCase())),
  short: new Set(set.questionPages.flatMap((page) => page.questions).flatMap(({ columns }) => columns.map(({ formName }) => (formName ?? "").toLowerCase()))),
});

const textOfQuestion = (set: QuestionSet, name: string): string => pageWith(set, name)?.questions.find(({ formName }) => formName === name)?.text ?? name;

// What the section call gave: the parsed reply of the act route, or the failure of the call.
export type SectionOutcome = { reply: SectionReply } | { failure: SectionFailure };

// Record the outcome of the call of one section. The function applies a reply to the set of the build itself, so no
// caller can give a set from an earlier state. A part of the reply that does not apply is in skipped of the state. A failed section keeps the set, so the other sections keep their result,
// and the next section of the page can still add the page. A section that is built keeps its result: a second outcome
// gives the same build back. A section that failed or built nothing can run again. A warn check never fails a section.
// A condition never fails a section either: the question stays, and conditionRecords gives the reason. A new option for a list
// whose options the person gave also does not fail it: the state of the section has the option in refused.
// It never changes the input.
export function recordSection(build: SpecBuild, sectionId: string, outcome: SectionOutcome, options: BuildOptions = {}): SpecBuild {
  if (findSection(build, sectionId).state.state === "built") return build;
  const withState = (state: SectionState, set = build.set): SpecBuild => ({
    set,
    pages: build.pages.map((page) => ({ ...page, sections: page.sections.map((section) => (section.sectionId === sectionId ? state : section)) })),
  });
  const fail = (failure: SectionFailure) => withState({ sectionId, state: "failed", failure });
  if ("failure" in outcome) return fail(outcome.failure);
  const { conditions = [], notBuilt } = outcome.reply;
  const isRefused = (operation: BuildChange): operation is Extract<BuildChange, { op: "add-option" }> => operation.op === "add-option" && options.given?.has(operation.formName) === true;
  // The place of each operation in the reply, for the text of a failure.
  const places = outcome.reply.operations.flatMap((operation, index) => (isRefused(operation) ? [] : [index]));
  const operations = places.map((index) => outcome.reply.operations[index]!);
  const refusedOptions = outcome.reply.operations.filter(isRefused).map(({ formName, option }): RefusedOption => ({ question: textOfQuestion(build.set, formName), option: option.value }));
  const refused = refusedOptions.length === 0 ? {} : { refused: refusedOptions };
  if (isEmptyReply(outcome.reply)) return fail({ kind: "empty-reply" });
  // A page with no question is not kept. The next section that builds adds the page.
  const usable = applyUsable(build.set, buildsNothing(operations) ? [] : operations, conditions, sectionId, itemsAfter(build, sectionId), (set) => newFailures(checksOf(build.set, options), checksOf(set, options)));
  const applied = withoutEmptyPages(usable);
  // Nothing is left of the operations.
  if (applied.items.length === 0 && usable.failed.length > 0) return fail({ kind: "not-applied", operations: usable.failed.map((one) => ({ ...one, index: places[one.index]! })), skipped: usable.skipped });
  const skipped = usable.skipped.length === 0 ? {} : { skipped: usable.skipped };
  const asked = askedConditions(usable.conditions, namesOf(applied.items), options.seen ?? namesOf(build.pages.flatMap((page) => page.sections).flatMap(itemsOf)), applied.set);
  // A section with no change can still give the condition of an earlier question. It then changes the set, so it is built.
  if (applied.items.length === 0 && !asked.some(({ hasTarget }) => hasTarget)) {
    return withState({ sectionId, state: "not-built", reason: notBuilt ?? (asked.length > 0 ? CONDITION_REASON.section : ONLY_REFUSED), ...(asked.length === 0 ? {} : { conditions: asked }), ...refused });
  }
  const built = { sectionId, state: "built" as const, items: applied.items, ...(asked.length === 0 ? {} : { conditions: asked }), notBuilt, ...refused, ...skipped };
  const set = withConditions(applied.set, conditionsOf(withState({ ...built, checks: [] })));
  const checks = checksOf(set, options);
  const checkIds = newFailures(checksOf(build.set, options), checks);
  if (checkIds.length > 0) return fail({ kind: "check-failed", checkIds });
  return withState({ ...built, checks }, set);
}
