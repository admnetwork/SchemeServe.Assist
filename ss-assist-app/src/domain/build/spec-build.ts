import { applyChange, type ApplyProblem } from "../change/apply";
import { RESERVED_PAGE_IDS, caseOnlyProblems, corePageProblems, parseOneChange, type AddOption, type AddPage, type AddQuestion, type AddTable } from "../change/one-change";
import { ONE_CHANGE_SCHEMA, addTableVariants } from "../change/one-change-schema";
import { ALL_CHECKS, runChecks } from "../checks/run-checks";
import type { Check, CheckResult } from "../checks/types";
import { isMultiRow, loadOrDiscountType } from "../question-set/control-types";
import { isBlank } from "../question-set/blank";
import { buildNameIndex } from "../question-set/names";
import type { ParseIssue } from "../question-set/parse";
import type { QuestionSet } from "../question-set/types";
import { readTable, resolveTable, type TableOperation, type TableSettingRecords } from "./spec-table";

// The page call of a specification build (slice 11 Task 21). The model gets the name index of the set so far, one page
// of the plan, and the text of that page's sections. It gives slice 2 operations, each with the id of the section that
// it came from, and the sections that the page does not build, each with a reason. Spec:
// docs/specs/doing/slice-11-build-from-specification.md, "The model build", steps 3 and 4.
//
// Code never trusts the reply. parsePageReply reads each operation with the slice 2 reader (parseOneChange, and
// parseAddTable for a table with its columns).
// checkPageSections checks each section id against the page's sections. buildPage applies the operations with the
// slice 2 apply (applyChange), then runs the slice 1 checks. If one operation does not apply, or a fail check finds a
// new problem, the page fails and the set stays as it was before the page. The module makes no network call.

// The ops that a build uses. A build starts from a set with no lookups, so a lookup question is not allowed. add-table is
// not an op of the chat (AddTable in one-change.ts). No op adds a trigger or a risk group, so a build cannot make one.
const CHAT_OPS = ["add-page", "add-question", "add-option"] as const;
export const BUILD_OPS = [...CHAT_OPS, "add-table"] as const;
export type BuildChange = AddPage | AddQuestion | AddOption | TableOperation;

// One operation of the reply, with the id of the section that it came from. Each column of a table has a section id of
// its own.
export type PageOperation = { sectionId: string; change: BuildChange };

// A section that the page does not build, with the reason of the model.
export type NotBuiltSection = { sectionId: string; reason: string };

export type PageReply = { operations: PageOperation[]; notBuilt: NotBuiltSection[] };

// What checkPageSections finds. Each problem holds a section id of the page or a place in the reply, never an id of the
// model that is not a section id.
// - unknown: the operation or the not-built item at index, from 0, has an id that is not a section of the page.
//   For a table, this can be the id of one of its columns.
// - conflict: the section has operations or columns and is also not built, or is not built twice.
// - missing: the section has no operation, no column, and no not-built item. Each section must be built or have a reason.
export type PageReplyProblem =
  | { kind: "unknown"; place: "operation" | "not-built"; index: number }
  | { kind: "conflict"; sectionId: string }
  | { kind: "missing"; sectionId: string };

// The name index that the model sees: the pages of the set so far without Core's own pages, and the form names of the
// set. It holds no question text, no option, and no rule.
export type IndexPage = { id: string; title: string; postQuote: boolean };
export type SpecNameIndex = { pages: IndexPage[]; formNames: string[] };

// One item that a page built, with the section that it came from. Coverage reads these records.
export type BuiltItem =
  | { sectionId: string; kind: "page"; pageId: string }
  | { sectionId: string; kind: "question"; pageId: string; formName: string }
  | { sectionId: string; kind: "option"; formName: string; key: string }
  // A MultiPage or a TableControl. Each setting says if the specification gave it, or if it is a suggestion of code.
  | ({ sectionId: string; kind: "table"; pageId: string; formName: string } & TableSettingRecords)
  // formName is the form name of the table, and column the form name of the column.
  | { sectionId: string; kind: "column"; formName: string; column: string };

// Why a page failed. The browser records a failure of the call itself, such as a time-out, with call-failed and the
// error code of the act route.
export type PageFailure =
  | { kind: "call-failed"; error: string }
  | { kind: "unreadable" }
  | { kind: "reply-problems"; problems: PageReplyProblem[] }
  | { kind: "not-applied"; index: number; problems: ApplyProblem[] }
  | { kind: "check-failed"; checkIds: string[] };

// The result of one section of a page. A section of a failed page has the kind of the page failure as its reason.
export type SectionOutcome =
  | { sectionId: string; state: "built"; items: BuiltItem[] }
  | { sectionId: string; state: "not-built"; reason: string }
  | { sectionId: string; state: "failed"; reason: PageFailure["kind"] };

// The result of one page. set is the set after the page, or the set before the page when the page failed.
export type PageResult =
  | { ok: true; set: QuestionSet; sections: SectionOutcome[]; checks: CheckResult[] }
  | { ok: false; set: QuestionSet; failure: PageFailure; sections: SectionOutcome[] };

// The pages of one build, in the order of the plan, and the set of the pages that the build has so far. A page with no
// result has null.
export type SpecBuild = { set: QuestionSet; pages: (PageResult | null)[] };

export type BuildPageOptions = {
  // The checks to run. The default is every slice 1 check.
  checks?: readonly Check[];
  // False when the base set has no risk groups that Core gave. The default is true.
  riskGroupsRead?: boolean;
};

type Schema = Record<string, unknown>;

const text = { type: "string", minLength: 1 } as const;

function object(properties: Schema, description: string): Schema {
  return { type: "object", description, properties, required: Object.keys(properties), additionalProperties: false };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function propertiesOf(schema: unknown): Schema {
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

// The variants of the slice 2 schema for the build ops, with no lookup variant, and the variants of add-table. Each one
// has sectionId as its first field, and so has each column of a table.
function operationVariants(sectionId: Schema): Schema[] {
  const variants = (ONE_CHANGE_SCHEMA.anyOf as readonly Schema[]).filter((variant) => {
    const op = opOf(variant);
    if (!(CHAT_OPS as readonly unknown[]).includes(op)) return false;
    return op !== "add-question" || !("fileLookup" in propertiesOf(propertiesOf(variant).question));
  });
  return [...variants, ...addTableVariants({ sectionId })].map((variant) => {
    const narrowed = opOf(variant) === "add-question" ? narrowedQuestion(variant) : variant;
    return { ...narrowed, properties: { sectionId, ...propertiesOf(narrowed) }, required: ["sectionId", ...(narrowed.required as string[])] };
  });
}

// sectionId is free text in the prompt, and an enum of the page's section ids in the response_format of each call.
function pageReplyShape(sectionId: Schema): Schema {
  return object(
    {
      operations: {
        type: "array",
        description: "The changes that build the page, in the order that they must apply. sectionId is the id of the section that the change came from.",
        items: { type: "object", anyOf: operationVariants(sectionId) },
      },
      notBuilt: {
        type: "array",
        items: object({ sectionId, reason: { ...text, description: "Why the page builds nothing from the section." } }, "A section that the page does not build."),
      },
    },
    "The changes that build one page, and the sections of the page that give no change.",
  );
}

// The prompt form of the schema, with a section id as free text, so that the fixed part of the prompt stays the same
// for each page.
export const PAGE_REPLY_SCHEMA = pageReplyShape(text);

// The response_format schema of one page call: PAGE_REPLY_SCHEMA with each section id as an enum of the page's section
// ids. A page with no section gets no call, and this function refuses it.
export function pageReplySchema(sectionIds: readonly string[]): Schema {
  if (sectionIds.length === 0) throw new Error("A page reply schema needs at least one section id.");
  return pageReplyShape({ type: "string", enum: [...sectionIds] });
}

type Parsed<T> = { ok: true; value: T } | { ok: false; issues: ParseIssue[] };

function readOperation(value: unknown, path: string): Parsed<PageOperation> {
  if (!isObject(value)) return { ok: false, issues: [{ path, message: "expected an object" }] };
  const { sectionId, ...rest } = value;
  if (typeof sectionId !== "string" || sectionId === "") return { ok: false, issues: [{ path: `${path}.sectionId`, message: "expected a string that is not empty" }] };
  const refused = (issues: ParseIssue[]) => ({ ok: false as const, issues: issues.map((issue) => ({ ...issue, path: `${path}${issue.path.slice(1)}` })) });
  if (rest.op === "add-table") {
    const table = readTable(rest);
    return table.ok ? { ok: true, value: { sectionId, change: table.change } } : refused(table.issues);
  }
  const parsed = parseOneChange(rest);
  if (!parsed.ok) return refused(parsed.issues);
  const { change } = parsed;
  if (change.op !== "add-page" && change.op !== "add-question" && change.op !== "add-option") {
    return { ok: false, issues: [{ path: `${path}.op`, message: `expected one of: ${BUILD_OPS.join(", ")}` }] };
  }
  if (change.op === "add-question" && change.question.fileLookup !== undefined) {
    return { ok: false, issues: [{ path: `${path}.question.fileLookup`, message: "a built set has no data lookups" }] };
  }
  return { ok: true, value: { sectionId, change } };
}

function readNotBuilt(value: unknown, path: string): Parsed<NotBuiltSection> {
  if (!isObject(value) || Object.keys(value).length !== 2 || !Object.hasOwn(value, "sectionId") || !Object.hasOwn(value, "reason")) {
    return { ok: false, issues: [{ path, message: "expected an object with only sectionId and reason" }] };
  }
  const { sectionId, reason } = value;
  if (typeof sectionId !== "string" || sectionId === "") return { ok: false, issues: [{ path: `${path}.sectionId`, message: "expected a string that is not empty" }] };
  if (typeof reason !== "string" || reason.trim() === "") return { ok: false, issues: [{ path: `${path}.reason`, message: "expected a string that is not blank" }] };
  return { ok: true, value: { sectionId, reason: reason.trim() } };
}

// Read a page reply strictly: exactly operations and notBuilt, both lists. Each operation is a change of a build op that
// parseOneChange or readTable reads, with a section id beside its op. Each not-built item has a section id and a reason
// that is not blank. This function does not check the ids. checkPageSections does. It never throws.
export function parsePageReply(value: unknown): { ok: true; reply: PageReply } | { ok: false; issues: ParseIssue[] } {
  try {
    if (!isObject(value)) return { ok: false, issues: [{ path: "$", message: "expected an object" }] };
    const keys = Object.keys(value);
    if (keys.length !== 2 || !Object.hasOwn(value, "operations") || !Object.hasOwn(value, "notBuilt")) {
      return { ok: false, issues: [{ path: "$", message: "expected an object with only operations and notBuilt" }] };
    }
    const { operations, notBuilt } = value;
    if (!Array.isArray(operations) || !Array.isArray(notBuilt)) return { ok: false, issues: [{ path: "$", message: "expected operations and notBuilt as lists" }] };
    const issues: ParseIssue[] = [];
    const reply: PageReply = { operations: [], notBuilt: [] };
    operations.forEach((item, index) => {
      const read = readOperation(item, `$.operations[${index}]`);
      if (read.ok) reply.operations.push(read.value);
      else issues.push(...read.issues);
    });
    notBuilt.forEach((item, index) => {
      const read = readNotBuilt(item, `$.notBuilt[${index}]`);
      if (read.ok) reply.notBuilt.push(read.value);
      else issues.push(...read.issues);
    });
    return issues.length > 0 ? { ok: false, issues } : { ok: true, reply };
  } catch {
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, issues: [{ path: "$", message: "could not be read" }] };
  }
}

// The section ids that an operation names: its own, and the ids of the columns of a table.
function sectionIdsOf({ sectionId, change }: PageOperation): string[] {
  return change.op === "add-table" ? [sectionId, ...change.question.columns.map((column) => column.sectionId)] : [sectionId];
}

// The problems of a reply against the section ids of the page: unknown ids in reply order, operations first, then the
// conflicts and then the missing sections, each in the order of sectionIds. An empty list means that each section of
// the page has operations or exactly one not-built item, and the reply names no other section.
export function checkPageSections(reply: PageReply, sectionIds: readonly string[]): PageReplyProblem[] {
  const known = new Set(sectionIds);
  const problems: PageReplyProblem[] = [];
  reply.operations.forEach((operation, index) => {
    if (sectionIdsOf(operation).some((sectionId) => !known.has(sectionId))) problems.push({ kind: "unknown", place: "operation", index });
  });
  reply.notBuilt.forEach((item, index) => {
    if (!known.has(item.sectionId)) problems.push({ kind: "unknown", place: "not-built", index });
  });
  const built = new Set(reply.operations.flatMap(sectionIdsOf));
  for (const sectionId of sectionIds) {
    const count = reply.notBuilt.filter((item) => item.sectionId === sectionId).length;
    if (count > 1 || (count === 1 && built.has(sectionId))) problems.push({ kind: "conflict", sectionId });
  }
  for (const sectionId of sectionIds) {
    if (!built.has(sectionId) && !reply.notBuilt.some((item) => item.sectionId === sectionId)) problems.push({ kind: "missing", sectionId });
  }
  return problems;
}

// The name index of the set so far. A page with no id or a blank id is left out, because no operation can name it. Core's
// own pages (RESERVED_PAGE_IDS) are left out too, because no question can go on them. So when the plan has a page with the
// title of one, such as "Cover Details", the model adds a new page. Core and the Mono editor both permit two pages with
// one title (slice 11 Task 13). A page with no title has an empty title. The form names are every name that Core checks at save: the question names, the column
// names, the names that Core generates, and the names of the calculation page that Core adds. Each name is once.
export function specNameIndex(set: QuestionSet): SpecNameIndex {
  const pages = set.questionPages.flatMap((page) =>
    page.questionPageId === null || isBlank(page.questionPageId) || RESERVED_PAGE_IDS.includes(page.questionPageId) ? [] : [{ id: page.questionPageId, title: page.pageTitle ?? "", postQuote: page.isPostQuote }],
  );
  const index = buildNameIndex(set);
  const formNames = [...new Set([...index.entries, ...index.addedByCore].map((entry) => entry.name))];
  return { pages, formNames };
}

// A slice 2 change that applyChange takes, and the items that it builds.
type Prepared = { change: AddPage | AddQuestion | AddOption | AddTable; items: BuiltItem[] };

function prepare({ sectionId, change }: PageOperation): Prepared {
  switch (change.op) {
    case "add-page":
      return { change, items: [{ sectionId, kind: "page", pageId: change.page.questionPageId }] };
    case "add-question":
      return { change, items: [{ sectionId, kind: "question", pageId: change.page, formName: change.question.formName }] };
    case "add-option":
      return { change, items: [{ sectionId, kind: "option", formName: change.formName, key: change.option.key }] };
    case "add-table": {
      const { formName, columns } = change.question;
      const table = resolveTable(change);
      return {
        change: table.change,
        items: [
          { sectionId, kind: "table", pageId: change.page, formName, ...table.settings },
          ...columns.map((column): BuiltItem => ({ sectionId: column.sectionId, kind: "column", formName, column: column.formName })),
        ],
      };
    }
  }
}

// The checks of a set. A built set is new, so Core has no saved names for it: each name is new.
function checksOf(set: QuestionSet, options: BuildPageOptions): CheckResult[] {
  const input = { set, nameIndex: buildNameIndex(set), version: "saved" as const, savedNames: new Set<string>(), riskGroupsRead: options.riskGroupsRead ?? true };
  return runChecks(input, options.checks ?? ALL_CHECKS);
}

// A target that is a path in the set, such as "questionPages[2].questions[0].formName" (required-fields). A new page
// before that place changes the path of a problem that the set had before the page.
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

// The ids of the fail checks that find a problem after the page that they did not find before it, in the order of the
// results after the page. A finding is the same when its check and its target are the same, and a repeated finding
// counts each time. When a check had a finding with a path target before the page, a page can move that path, so the
// check is compared by its count of findings only. A page only adds, so a count that goes up means a new problem.
function newFailures(before: readonly CheckResult[], after: readonly CheckResult[]): string[] {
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

// The result of a page that failed: the set from before the page, and each section of the page failed with the kind
// of the failure as its reason. The browser uses recordPage, which calls this function on the set of the build.
export function failedPage(set: QuestionSet, sectionIds: readonly string[], failure: PageFailure): PageResult {
  return { ok: false, set, failure, sections: sectionIds.map((sectionId) => ({ sectionId, state: "failed", reason: failure.kind })) };
}

// Apply the reply of one page to a copy of the set. sectionIds are the ids of the page's sections, in plan order. The
// page fails, and the set stays as it was, when the reply has a section problem, when an operation does not apply, when
// a question or a table is on one of Core's own pages, when the name of a question differs only in case from another name, or when a fail check finds a problem that the set did
// not have before the page. A warn check never fails a page. It never changes the input. The browser uses recordPage, which calls this function on the set of the build.
export function buildPage(set: QuestionSet, sectionIds: readonly string[], reply: PageReply, options: BuildPageOptions = {}): PageResult {
  const problems = checkPageSections(reply, sectionIds);
  if (problems.length > 0) return failedPage(set, sectionIds, { kind: "reply-problems", problems });
  let current = set;
  const prepared = reply.operations.map(prepare);
  for (const [index, { change }] of prepared.entries()) {
    // checkOneChange compares the names of a table with no case. A question gets the same check here, so that the order of
    // the two does not matter.
    const caseOnly = change.op === "add-question" ? caseOnlyProblems(change.question, buildNameIndex(current)) : [];
    const corePage = change.op === "add-question" || change.op === "add-table" ? corePageProblems(change) : [];
    const applied = applyChange(current, change);
    const problems = [...(applied.ok ? [] : applied.problems), ...caseOnly, ...corePage];
    if (!applied.ok || problems.length > 0) return failedPage(set, sectionIds, { kind: "not-applied", index, problems });
    current = applied.set;
  }
  const checks = checksOf(current, options);
  const checkIds = newFailures(checksOf(set, options), checks);
  if (checkIds.length > 0) return failedPage(set, sectionIds, { kind: "check-failed", checkIds });
  // checkPageSections found no missing section, so each section has items or one not-built item.
  const built = prepared.flatMap(({ items }) => items);
  const sections = sectionIds.map((sectionId): SectionOutcome => {
    const items = built.filter((item) => item.sectionId === sectionId);
    if (items.length > 0) return { sectionId, state: "built", items };
    const reason = reply.notBuilt.find((item) => item.sectionId === sectionId)?.reason ?? "";
    return { sectionId, state: "not-built", reason };
  });
  return { ok: true, set: current, sections, checks };
}

// A build of pageCount pages from the set, with no page result.
export function startBuild(set: QuestionSet, pageCount: number): SpecBuild {
  return { set, pages: Array.from({ length: pageCount }, () => null) };
}

// What the page call gave: the parsed reply of the act route, or the failure of the call.
export type PageOutcome = { reply: PageReply } | { failure: PageFailure };

// Record the outcome of the page at pageIndex, from 0. sectionIds are the ids of the page's sections. The function
// applies the outcome to the set of the build itself, with buildPage or failedPage, so no caller can give a set from
// an earlier state. A failed page keeps the set, so the other pages keep their result. A page that is built keeps its
// result: a second outcome gives the same build back.
export function recordPage(build: SpecBuild, pageIndex: number, sectionIds: readonly string[], outcome: PageOutcome, options: BuildPageOptions = {}): SpecBuild {
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= build.pages.length) throw new Error("The page is not in the plan.");
  if (build.pages[pageIndex]?.ok === true) return build;
  const result = "reply" in outcome ? buildPage(build.set, sectionIds, outcome.reply, options) : failedPage(build.set, sectionIds, outcome.failure);
  const pages = [...build.pages];
  pages[pageIndex] = result;
  return { set: result.set, pages };
}
