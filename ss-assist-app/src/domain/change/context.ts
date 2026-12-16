import { MULTI_ROW_TYPES } from "../question-set/control-types";
import type { QuestionSet, TableColumn } from "../question-set/types";
import { planCoverage } from "./coverage";
import { insurerById, type InsurerList } from "./insurers";
import { shortlistLookups, type DataLookup } from "./lookups";
import type { ChangeSystemId, OneChange } from "./one-change";

// The curated context: the part of a question set and of the data lookups that the act route sends to the model.
// Spec: docs/specs/done/slice-2-scheme-edit.md, "Decisions for this slice" (context sent to the Worker) and
// "Lookup questions (decided)", point 2.
//
// It holds page ids, titles, and post-quote marks, and for each question only the fields below. A question of a
// multi-row type (TableControl, MultiPage) also holds its columns, each with the same fields as a question (slice 2a
// Task 2). A question of another type has no columns key. For each risk group,
// it holds the name and the name of its insurer only (plan Task 15, Nic's decision of 2026-11-26). It holds no other
// risk group field, and no modifier, trigger, validator, rate, or other field of the set. For the insurers, it holds
// the names of the scheme's insurers and of the account's insurers, and no id (plan Task 25). For the lookups, it holds the shortlist for the request, with ids and
// names only, and the counts for part 1. The browser builds it. The Worker reads it with readCuratedContext.
// Each field is always present, except columns, which only a multi-row question has. A text that the set does not
// hold is null.

export type ContextOption = { key: string | null; value: string | null };

// One column of a multi-row question. It has the same fields as a question, with no columns. controlType is null when
// the template has an unknown type name (src/domain/question-set/types.ts, TableColumn).
export type ContextColumn = {
  formName: string | null;
  controlType: string | null;
  text: string | null;
  helpText: string | null;
  infoText: string | null;
  required: boolean;
  showOnFirstPremiumQuote: boolean;
  showOnMtaQuote: boolean;
  showOnRenewalQuote: boolean;
  fileLookup: string | null;
  options: ContextOption[];
};

export type ContextQuestion = {
  formName: string | null;
  controlType: string;
  text: string | null;
  helpText: string | null;
  infoText: string | null;
  required: boolean;
  showOnFirstPremiumQuote: boolean;
  showOnMtaQuote: boolean;
  showOnRenewalQuote: boolean;
  fileLookup: string | null;
  options: ContextOption[];
  // Present only for a question of a multi-row type.
  columns?: ContextColumn[];
};

// postQuote marks a page that shows after the quote. The model needs it to place a new page before those pages
// (QSA/BLL/QuestionSetSerializerService.cs:135-138, :1407-1414).
export type ContextPage = { id: string | null; title: string | null; postQuote: boolean; questions: ContextQuestion[] };

// One data lookup as the model sees it. id is the text that fileLookup takes.
export type ContextLookup = { id: string; name: string };

// The lookup shortlist. sent is the length of the shortlist, and total is the count of loaded lookups.
export type ContextLookups = { shortlist: ContextLookup[]; sent: number; total: number };

// One risk group as the model sees it. insurer is the name of its insurer, or null when the risk group has no insurer,
// when its insurer is not on the scheme's list, or when Assist could not read the list. No id goes to the model.
export type ContextRiskGroup = { name: string | null; insurer: string | null };

// The names of the scheme's insurers. read is false, with no names, when the list is not loaded: Assist could not
// read all of it, or the read did not finish before the request. A risk group insurer change is then blocked in code.
export type ContextInsurers = { read: boolean; names: string[] };

// accountInsurers holds the names of every insurer of the account, so that the model can name an insurer to add to the
// scheme (plan Task 25). It has the same shape and rules as insurers.
export type CuratedContext = {
  pages: ContextPage[];
  riskGroups: ContextRiskGroup[];
  insurers: ContextInsurers;
  accountInsurers: ContextInsurers;
  lookups: ContextLookups;
};

// The lookups for the model: the id as text and the name of each lookup. No row and no column goes to the model.
export function contextLookups(lookups: readonly DataLookup[]): ContextLookup[] {
  return lookups.map((lookup) => ({ id: String(lookup.dataLookupId), name: lookup.displayName }));
}

// The insurer names of a list, or read false with no names when the list is not loaded.
function insurerNames(insurers: InsurerList | undefined): ContextInsurers {
  return insurers?.status === "loaded" ? { read: true, names: insurers.list.map((insurer) => insurer.name) } : { read: false, names: [] };
}

// The risk groups and the insurer names for the model. A name comes from a loaded list, never an id.
export function contextInsurance(
  set: QuestionSet,
  insurers: InsurerList | undefined,
  accountInsurers?: InsurerList,
): Pick<CuratedContext, "riskGroups" | "insurers" | "accountInsurers"> {
  const loaded = insurers?.status === "loaded" ? insurers : undefined;
  return {
    riskGroups: set.riskGroups.map((group) => ({ name: group.name, insurer: insurerById(group.defaultInsurer, loaded)?.name ?? null })),
    insurers: insurerNames(loaded),
    accountInsurers: insurerNames(accountInsurers),
  };
}

// The curated fields of one column.
function contextColumn(column: TableColumn): ContextColumn {
  return {
    formName: column.formName,
    controlType: column.controlType,
    text: column.text ?? null,
    helpText: column.helpText ?? null,
    infoText: column.infoText ?? null,
    required: column.required,
    showOnFirstPremiumQuote: column.showOnFirstPremiumQuote,
    showOnMtaQuote: column.showOnMtaQuote,
    showOnRenewalQuote: column.showOnRenewalQuote,
    fileLookup: column.fileLookup ?? null,
    options: column.options.map((option) => ({ key: option.key, value: option.value })),
  };
}

// Core uses the columns of a question only when its type is multi-row (QuestionSetsService.cs:415, as
// control-types.ts cites). So the columns of a question of another type do not go to the model.
function isMultiRow(controlType: string): boolean {
  return (MULTI_ROW_TYPES as readonly string[]).includes(controlType);
}

// Build the curated context of a set for one request. lookups is the full loaded list. Only its shortlist for the
// request goes into the context. insurers is the scheme's insurer list, and accountInsurers the account's insurer list.
// Each is undefined when its read did not finish.
export function curatedContext(set: QuestionSet, lookups: readonly DataLookup[], request: string, insurers?: InsurerList, accountInsurers?: InsurerList): CuratedContext {
  const shortlist = shortlistLookups(lookups, request);
  return {
    pages: set.questionPages.map((page) => ({
      id: page.questionPageId,
      title: page.pageTitle,
      postQuote: page.isPostQuote,
      questions: page.questions.map((question) => ({
        formName: question.formName,
        controlType: question.controlType,
        text: question.text,
        helpText: question.helpText ?? null,
        infoText: question.infoText ?? null,
        required: question.required,
        showOnFirstPremiumQuote: question.showOnFirstPremiumQuote,
        showOnMtaQuote: question.showOnMtaQuote,
        showOnRenewalQuote: question.showOnRenewalQuote,
        fileLookup: question.fileLookup ?? null,
        options: (question.options ?? []).map((option) => ({ key: option.key, value: option.value })),
        ...(isMultiRow(question.controlType) ? { columns: question.columns.map(contextColumn) } : {}),
      })),
    })),
    ...contextInsurance(set, insurers, accountInsurers),
    lookups: { shortlist: contextLookups(shortlist.lookups), sent: shortlist.sent, total: shortlist.total },
  };
}

export type ReadContextResult = { ok: true; context: CuratedContext } | { ok: false; message: string };

// The reader of a curated context from outside, for the act route. It is strict: each object must have exactly its
// keys, and each value its type. A message is fixed text with a position, and never holds a value or a key from the
// input. It never throws on JSON input.

type Fields = Record<string, unknown>;

class Refusal {
  constructor(readonly message: string) {}
}

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// The object, when it has exactly these keys. Else a refusal.
function exact(value: unknown, keys: readonly string[], at: string): Fields {
  if (!isRecord(value)) throw new Refusal(`${at} must be an object.`);
  const found = Object.keys(value);
  if (found.length !== keys.length || !keys.every((key) => Object.hasOwn(value, key)))
    throw new Refusal(`${at} must hold exactly these keys: ${keys.join(", ")}.`);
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

function textOrNull(value: unknown, at: string): string | null {
  if (value !== null && typeof value !== "string") throw new Refusal(`${at} must be text or null.`);
  return value;
}

function flag(value: unknown, at: string): boolean {
  if (typeof value !== "boolean") throw new Refusal(`${at} must be true or false.`);
  return value;
}

function count(value: unknown, at: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new Refusal(`${at} must be a whole number.`);
  return value;
}

const CONTEXT_KEYS = ["pages", "riskGroups", "insurers", "accountInsurers", "lookups"] as const;
const RISK_GROUP_KEYS = ["name", "insurer"] as const;
const INSURERS_KEYS = ["read", "names"] as const;
const PAGE_KEYS = ["id", "title", "postQuote", "questions"] as const;
const QUESTION_KEYS = [
  "formName",
  "controlType",
  "text",
  "helpText",
  "infoText",
  "required",
  "showOnFirstPremiumQuote",
  "showOnMtaQuote",
  "showOnRenewalQuote",
  "fileLookup",
  "options",
] as const;
const MULTI_ROW_QUESTION_KEYS = [...QUESTION_KEYS, "columns"] as const;
const COLUMN_KEYS = QUESTION_KEYS;
const OPTION_KEYS = ["key", "value"] as const;
const LOOKUPS_KEYS = ["shortlist", "sent", "total"] as const;
const LOOKUP_KEYS = ["id", "name"] as const;

function readOptions(value: unknown, at: string): ContextOption[] {
  return list(value, `${at} options`).map((option, index) => {
    const item = exact(option, OPTION_KEYS, `${at} option ${index + 1}`);
    return { key: textOrNull(item.key, `${at} option ${index + 1} key`), value: textOrNull(item.value, `${at} option ${index + 1} value`) };
  });
}

function readColumn(value: unknown, at: string): ContextColumn {
  const fields = exact(value, COLUMN_KEYS, at);
  return {
    formName: textOrNull(fields.formName, `${at} formName`),
    controlType: textOrNull(fields.controlType, `${at} controlType`),
    text: textOrNull(fields.text, `${at} text`),
    helpText: textOrNull(fields.helpText, `${at} helpText`),
    infoText: textOrNull(fields.infoText, `${at} infoText`),
    required: flag(fields.required, `${at} required`),
    showOnFirstPremiumQuote: flag(fields.showOnFirstPremiumQuote, `${at} showOnFirstPremiumQuote`),
    showOnMtaQuote: flag(fields.showOnMtaQuote, `${at} showOnMtaQuote`),
    showOnRenewalQuote: flag(fields.showOnRenewalQuote, `${at} showOnRenewalQuote`),
    fileLookup: textOrNull(fields.fileLookup, `${at} fileLookup`),
    options: readOptions(fields.options, at),
  };
}

// A question of a multi-row type must hold columns. A question of another type must not hold the key.
function readQuestion(value: unknown, at: string): ContextQuestion {
  if (!isRecord(value)) throw new Refusal(`${at} must be an object.`);
  const controlType = text(value.controlType, `${at} controlType`);
  const multiRow = isMultiRow(controlType);
  const fields = exact(value, multiRow ? MULTI_ROW_QUESTION_KEYS : QUESTION_KEYS, at);
  return {
    formName: textOrNull(fields.formName, `${at} formName`),
    controlType,
    text: textOrNull(fields.text, `${at} text`),
    helpText: textOrNull(fields.helpText, `${at} helpText`),
    infoText: textOrNull(fields.infoText, `${at} infoText`),
    required: flag(fields.required, `${at} required`),
    showOnFirstPremiumQuote: flag(fields.showOnFirstPremiumQuote, `${at} showOnFirstPremiumQuote`),
    showOnMtaQuote: flag(fields.showOnMtaQuote, `${at} showOnMtaQuote`),
    showOnRenewalQuote: flag(fields.showOnRenewalQuote, `${at} showOnRenewalQuote`),
    fileLookup: textOrNull(fields.fileLookup, `${at} fileLookup`),
    options: readOptions(fields.options, at),
    ...(multiRow ? { columns: list(fields.columns, `${at} columns`).map((column, index) => readColumn(column, `${at} column ${index + 1}`)) } : {}),
  };
}

function readPage(value: unknown, at: string): ContextPage {
  const fields = exact(value, PAGE_KEYS, at);
  return {
    id: textOrNull(fields.id, `${at} id`),
    title: textOrNull(fields.title, `${at} title`),
    postQuote: flag(fields.postQuote, `${at} postQuote`),
    questions: list(fields.questions, `${at} questions`).map((question, index) => readQuestion(question, `${at} question ${index + 1}`)),
  };
}

function readLookups(value: unknown): ContextLookups {
  const fields = exact(value, LOOKUPS_KEYS, "context lookups");
  const shortlist = list(fields.shortlist, "context lookups shortlist").map((lookup, index) => {
    const at = `context lookup ${index + 1}`;
    const item = exact(lookup, LOOKUP_KEYS, at);
    return { id: text(item.id, `${at} id`), name: text(item.name, `${at} name`) };
  });
  const sent = count(fields.sent, "context lookups sent");
  const total = count(fields.total, "context lookups total");
  if (sent !== shortlist.length) throw new Refusal("context lookups sent must be the length of the shortlist.");
  if (total < sent) throw new Refusal("context lookups total must not be less than sent.");
  return { shortlist, sent, total };
}

function readRiskGroups(value: unknown): ContextRiskGroup[] {
  return list(value, "context risk groups").map((group, index) => {
    const at = `context risk group ${index + 1}`;
    const item = exact(group, RISK_GROUP_KEYS, at);
    return { name: textOrNull(item.name, `${at} name`), insurer: textOrNull(item.insurer, `${at} insurer`) };
  });
}

// at is "context insurers" or "context account insurers".
function readInsurers(value: unknown, at = "context insurers"): ContextInsurers {
  const fields = exact(value, INSURERS_KEYS, at);
  const read = flag(fields.read, `${at} read`);
  const names = list(fields.names, `${at} names`).map((name, index) => text(name, `${at} name ${index + 1}`));
  if (!read && names.length > 0) throw new Refusal(`${at} names must be empty when read is false.`);
  return { read, names };
}

// Read a curated context. The result is a new object with only the known keys.
export function readCuratedContext(value: unknown): ReadContextResult {
  try {
    const fields = exact(value, CONTEXT_KEYS, "context");
    const pages = list(fields.pages, "context pages").map((page, index) => readPage(page, `context page ${index + 1}`));
    const riskGroups = readRiskGroups(fields.riskGroups);
    const insurers = readInsurers(fields.insurers);
    const accountInsurers = readInsurers(fields.accountInsurers, "context account insurers");
    // An insurer name of a risk group comes from the list, so it needs a read list that holds it.
    riskGroups.forEach((group, index) => {
      if (group.insurer !== null && !(insurers.read && insurers.names.includes(group.insurer))) {
        throw new Refusal(`context risk group ${index + 1} insurer must be a name of the read insurer list.`);
      }
    });
    return { ok: true, context: { pages, riskGroups, insurers, accountInsurers, lookups: readLookups(fields.lookups) } };
  } catch (caught) {
    if (caught instanceof Refusal) return { ok: false, message: caught.message };
    // A getter or a proxy in the input can throw. Fixed text only.
    return { ok: false, message: "context could not be read." };
  }
}

// The record of the previous proposal. Spec: docs/specs/doing/slice-2a-feedback-from-user.md, Phase B item 4. Plan:
// docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 9.
// The next request on the same scheme gets a short record of the last proposal, so that a follow-up such as "you missed
// the ones on page MP" can refer to it. It holds names only: the request text, the names that the changes changed, and
// the coverage list of the request kind. The request text is the person's own words, which the act route got once. It
// holds no answer, no case data, and no client data. The builder takes typed names one by one, and never copies an
// object of the set or of a change, so no other field can enter it. The browser keeps it in memory only.

// One match of the request kind of the previous request (coverage.ts, CoverageEntry), with names only. question and
// column are form names. column is null for a question. covered is true when the previous plan changed the match.
export type PreviousCoverageEntry = {
  level: "question" | "column";
  question: string | null;
  column: string | null;
  pageId: string | null;
  covered: boolean;
};

// changed lists each name once, in the order of the changes: a question form name, "<question>_<column>" for a column,
// or the id of a new page. coverage is empty when the previous request names no kind.
export type PreviousProposal = { request: string; changed: string[]; coverage: PreviousCoverageEntry[] };

// The limits of the record. The request text has the limit of the request of the act route, so each request that the
// route took once fits. The counts and the name length are far above a real set. The reader refuses a record above a
// limit, and never cuts a value.
export const PREVIOUS_LIMITS = { requestChars: 20_000, names: 2_000, nameChars: 256, coverage: 2_000 } as const;

// The name that one change changes, or null. A duplicate changes nothing. A risk group or an insurer is not a question,
// a column, or a page.
function changedName(change: OneChange): string | null {
  switch (change.op) {
    case "update-question":
    case "remove-question":
    case "add-option":
    case "update-option":
      return String(change.formName);
    case "update-column":
      return `${String(change.formName)}_${String(change.column)}`;
    case "add-question":
      return String(change.question.formName);
    case "add-page":
      return String(change.page.questionPageId);
    default:
      return null;
  }
}

function nameOrNull(value: string | null): string | null {
  return value === null ? null : String(value);
}

// Build the record of a proposal. set is the set that the request read, and changes the changes of its reply.
export function previousProposal(set: QuestionSet, request: string, changes: readonly OneChange[]): PreviousProposal {
  const changed: string[] = [];
  for (const change of changes) {
    const name = changedName(change);
    if (name !== null && !changed.includes(name)) changed.push(name);
  }
  const coverage = (planCoverage(set, request, changes)?.entries ?? []).map(
    (entry): PreviousCoverageEntry => ({
      level: entry.level === "column" ? "column" : "question",
      question: nameOrNull(entry.question),
      column: nameOrNull(entry.column),
      pageId: nameOrNull(entry.pageId),
      covered: entry.covered === true,
    }),
  );
  return { request: String(request), changed, coverage };
}

export type ReadPreviousResult = { ok: true; previous: PreviousProposal } | { ok: false; message: string };

const PREVIOUS_KEYS = ["request", "changed", "coverage"] as const;
const PREVIOUS_ENTRY_KEYS = ["level", "question", "column", "pageId", "covered"] as const;

// A name: text that is not empty, with no more than the name limit.
function previousName(value: unknown, at: string): string {
  const name = text(value, at);
  if (name === "") throw new Refusal(`${at} must not be empty.`);
  if (name.length > PREVIOUS_LIMITS.nameChars) throw new Refusal(`${at} can hold no more than ${PREVIOUS_LIMITS.nameChars} characters.`);
  return name;
}

function previousNameOrNull(value: unknown, at: string): string | null {
  return value === null ? null : previousName(value, at);
}

// The list, when it holds no more items than the limit. Else a refusal.
function limitedList(value: unknown, limit: number, at: string): unknown[] {
  const items = list(value, at);
  if (items.length > limit) throw new Refusal(`${at} can hold no more than ${limit} items.`);
  return items;
}

function readPreviousEntry(value: unknown, at: string): PreviousCoverageEntry {
  const fields = exact(value, PREVIOUS_ENTRY_KEYS, at);
  if (fields.level !== "question" && fields.level !== "column") throw new Refusal(`${at} level must be question or column.`);
  return {
    level: fields.level,
    question: previousNameOrNull(fields.question, `${at} question`),
    column: previousNameOrNull(fields.column, `${at} column`),
    pageId: previousNameOrNull(fields.pageId, `${at} pageId`),
    covered: flag(fields.covered, `${at} covered`),
  };
}

// The reader of the record from outside, for the act route and the eval Worker. It is strict, as readCuratedContext is:
// exactly the known keys, each value of its type, and each count and length within PREVIOUS_LIMITS. A message is fixed
// text with a position, and never holds a value from the input.
export function readPreviousProposal(value: unknown): ReadPreviousResult {
  try {
    const fields = exact(value, PREVIOUS_KEYS, "previous");
    const request = text(fields.request, "previous request");
    if (!request.trim()) throw new Refusal("previous request must be text that is not empty.");
    if (request.length > PREVIOUS_LIMITS.requestChars) throw new Refusal(`previous request can hold no more than ${PREVIOUS_LIMITS.requestChars} characters.`);
    const changed = limitedList(fields.changed, PREVIOUS_LIMITS.names, "previous changed").map((name, index) => previousName(name, `previous changed name ${index + 1}`));
    const coverage = limitedList(fields.coverage, PREVIOUS_LIMITS.coverage, "previous coverage").map((entry, index) => readPreviousEntry(entry, `previous coverage entry ${index + 1}`));
    return { ok: true, previous: { request, changed, coverage } };
  } catch (caught) {
    if (caught instanceof Refusal) return { ok: false, message: caught.message };
    return { ok: false, message: "previous could not be read." };
  }
}

// The system id changes of the list items of a mixed request (slice 15 Task 5). The browser reads the items with code
// and sends the other words of the request to the model, with these changes, so that the model does not give them
// again. They hold names only. The reader is strict, as readPreviousProposal is: each change has exactly the keys of
// change-system-id, each name is text that is not empty, and the count and the name length are within PREVIOUS_LIMITS.
// A message is fixed text with a position, and never holds a value from the input.
export type ReadListChangesResult = { ok: true; listChanges: ChangeSystemId[] } | { ok: false; message: string };

const LIST_CHANGE_KEYS = ["op", "formName", "newName"] as const;
const LIST_COLUMN_CHANGE_KEYS = ["op", "formName", "column", "newName"] as const;

function readListChange(value: unknown, at: string): ChangeSystemId {
  const column = isRecord(value) && Object.hasOwn(value, "column");
  const fields = exact(value, column ? LIST_COLUMN_CHANGE_KEYS : LIST_CHANGE_KEYS, at);
  if (fields.op !== "change-system-id") throw new Refusal(`${at} op must be change-system-id.`);
  const formName = previousName(fields.formName, `${at} formName`);
  const newName = previousName(fields.newName, `${at} newName`);
  return column ? { op: "change-system-id", formName, column: previousName(fields.column, `${at} column`), newName } : { op: "change-system-id", formName, newName };
}

export function readListChanges(value: unknown): ReadListChangesResult {
  try {
    const items = limitedList(value, PREVIOUS_LIMITS.names, "listChanges");
    return { ok: true, listChanges: items.map((item, index) => readListChange(item, `listChanges change ${index + 1}`)) };
  } catch (caught) {
    if (caught instanceof Refusal) return { ok: false, message: caught.message };
    return { ok: false, message: "listChanges could not be read." };
  }
}
