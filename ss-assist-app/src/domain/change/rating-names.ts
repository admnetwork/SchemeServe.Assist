import { buildNameIndex } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { systemIdNameMap } from "./rule-test-values";
import { findSystemIdReferences, type OutsideReads, type RatingRecord, type SystemIdReference } from "./system-id-references";
import { contentHash } from "./content-hash";

// The ratings of a system id change, slice 15 Task 8. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 8.
// Contract: docs/core-contract-questions.md, question 28. RA is SchemeServe.RatingsApi. RS is RA/BLL/RatingsService.cs.
// Core cannot patch a rating (RS:207-210). Only POST /ratings/ writes one: Core makes a new rating with a new id and then
// deletes the newest live rating of the same scheme, insurer, and risk group (RS:31-60).
// This module reads a rating from GET /ratings/{id}, gives the post body of question 28, finds each limit that stops
// an exact rebuild, and changes the names of the old system ids. Pure functions. No request, no model.
//
// Assist changes a name only in a place where the grammar of the item holds a question name or a placeholder (the
// comments of the name enums, RS:462-543). The new name is the final new system id of the group (systemIdNameMap, as for
// the rule test values). The finder (system-id-references.ts) reads each other place of each field. When it finds an old
// system id there, the rating blocks. This also covers a swap or a chain, where the old name of one change is the new
// name of another change: a name that Assist does not change would then name the wrong question.

export type RatingItemBody = { name: string; parameter: string | null; value: string | null; columnIndex: number; rangeMin?: number; rangeMax?: number };
export type RatingRowBody = { conditions: RatingItemBody[]; actions: RatingItemBody[] };
export type RatingTableBody = { rows: RatingRowBody[] };

// The body of POST /ratings/: RatingInput (RA/Models/Rating.cs:15-35, :69-102, :163-186).
export type RatingBody = {
  schemeId: number;
  insurerId: number;
  riskGroupId: number;
  recordType: string;
  effectiveFromDate?: string;
  effectiveToDate?: string;
  tables: RatingTableBody[];
};

// A rating as GET /ratings/{id} gives it. runIndexes are the run indexes of the tables in the order of the read. body is
// the post body, with the tables in run index order.
export type RatingRead = { ratingId: number; isMainRiskGroup: boolean; runIndexes: number[]; body: RatingBody };

// The place of a name in a field: the text after the first ":" of the name, the part n (from 0) of a field split on "|"
// with its column "[...]" cut off, or the placeholder n (from 0) of the field.
export type RatingSlot = { kind: "after-colon" } | { kind: "part"; part: number } | { kind: "placeholder"; n: number };

// One changed name of a rating. table, row, and index count from 0 in the post body. before and after hold the name or
// the placeholder only, never the rest of the field. So a change never holds a credential of the field.
export type RatingChange = {
  table: number;
  row: number;
  item: "condition" | "action";
  index: number;
  field: "name" | "parameter" | "value";
  slot: RatingSlot;
  before: string;
  after: string;
};

// An edit of one rating. before and after are the post bodies. They stay in memory: the write plan keeps only the ids,
// the content hashes, and the changes (write-steps.ts).
export type RatingEdit = { ratingId: number; before: RatingBody; after: RatingBody; changes: RatingChange[] };
export type RatingProblem = { ratingId: number; draft: boolean; reasons: string[] };
export type RatingPlan = { edits: RatingEdit[]; problems: RatingProblem[] };

export const RATING_LIMIT_TEXT = {
  runIndex: "The run indexes of the tables are not 0 to n-1, so the post would change them.",
  mainFlag: "The main risk group flag does not agree with the risk group, so the post would change the flag.",
  empty: "An item has an empty name or an empty value, so SchemeServe refuses the post.",
  decimals: "A range has more than 4 decimal places, so the post would change it.",
  emptyTable: "The rating has no table, a table with no row, or a row with no condition and no action, so the post cannot rebuild it.",
  unknownName: (name: string) => `The item name ${name} is not a name that SchemeServe accepts in a post.`,
  otherLive: (other: number) =>
    `Rating ${other} has the same scheme, insurer, and risk group. A Core defect makes the post delete the newest of these ratings, of any record type, so the post can delete the wrong rating.`,
  duplicatesUnknown: (other: number) => `Assist could not read rating ${other} in full, so it cannot check for another rating with the same scheme, insurer, and risk group.`,
  notReadInFull: "Assist could not read the rating in full, so it cannot rebuild the rating.",
  unresolved: "Assist cannot find one new system id for each name in the rating.",
  unhandled:
    "The rating names an old system id in a place that does not hold a question name. Assist changes a name only where the item holds a question name or a [Name] placeholder.",
  missingQuestion: (name: string) => `The rating refers to the question ${name}, but the question set after the change does not have it. So SchemeServe refuses the post.`,
  draft: "Assist does not change the system ids in a draft rating. Change the draft rating by hand.",
} as const;

// The condition and action names that the post accepts, with case (RS:127-131, :145-149, the enums at :462-543).
export const CONDITION_NAMES: ReadonlySet<string> = new Set([
  "AccountRef", "Answer", "Cover", "Modifier", "Rate", "Result", "Formula", "TableFormula", "RecordType", "CLR", "MonthDiff", "DayDiff", "YearDiff",
  "BrokerPostcodeArea", "ClientPostcodeArea", "ClientPostcodeFull", "AnswerPostcodeArea", "AnswerLookup", "TableRowCount", "TableRowLookup", "HasGroup", "HasTag",
]);
export const ACTION_NAMES: ReadonlySet<string> = new Set([
  "Invalid", "SetFee", "SetResult", "SetRate", "SetCover", "SetValue", "SetFeeFromLookup", "SetResultFromLookup", "SetRateFromLookup", "SetCoverFromLookup",
  "SetNextValueFromLookupAndDelete", "SetCaseExternalReference", "SetHighestRateFromLookup", "SetHighestCoverFromLookup", "SetHighestFeeFromLookup",
  "SetLowestRateFromLookup", "SetLowestCoverFromLookup", "SetLowestFeeFromLookup", "IncludeEndorsement", "IncludeEndorsements", "IncludeEndorsementsFromLookup",
  "RemoveEndorsement", "RemoveAllEndorsements", "AddExcess", "SetExcess", "SetMinNet", "SetRiskGroupMinNet", "PostcodePerilsLookup", "PostcodePerilsInsurerLookup",
  "SetInceptionDate", "SetExpiryDate", "SetFreeTrialMonths", "SetPolicyTermMonths", "GetApiResponse", "SetImportRef", "SetAgentId", "AddGroup", "AddTag",
  "RemoveGroup", "RemoveTag", "ApiRequest",
]);

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function textOrNull(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : undefined;
}

// One condition or action. The read leaves out a range of 0 (RA/Models/Rating.cs:174-177). An action has no range.
function itemOf(value: unknown, condition: boolean): RatingItemBody | undefined {
  if (!isObject(value) || typeof value.name !== "string" || !isInteger(value.columnIndex)) return undefined;
  const parameter = textOrNull(value.parameter);
  const cell = textOrNull(value.value);
  if (parameter === undefined || cell === undefined) return undefined;
  const item: RatingItemBody = { name: value.name, parameter, value: cell, columnIndex: value.columnIndex };
  if (!condition) return item;
  for (const key of ["rangeMin", "rangeMax"] as const) {
    const range = value[key];
    if (range === undefined || range === null) continue;
    if (typeof range !== "number" || !Number.isFinite(range)) return undefined;
    item[key] = range;
  }
  return item;
}

function listOf(value: unknown, condition: boolean): RatingItemBody[] | undefined {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return undefined;
  const items: RatingItemBody[] = [];
  for (const entry of value) {
    const item = itemOf(entry, condition);
    if (item === undefined) return undefined;
    items.push(item);
  }
  return items;
}

// The rating of GET /ratings/{id} (RA/DAL/RatingsData.cs:72-87), as question 28 says: keep the scheme, insurer, risk
// group, record type, effective dates, and each item; drop the id, the main flag, the account, the audit fields, and the
// run index; sort the tables by run index (the read lists them by table id); keep the rows and items in read order.
// Undefined for another form.
export function parseRatingRead(raw: unknown): RatingRead | undefined {
  if (!isObject(raw) || !isInteger(raw.ratingId) || !Array.isArray(raw.tables)) return undefined;
  const { schemeId, insurerId, riskGroupId, recordType, isMainRiskGroup } = raw;
  if (!isInteger(schemeId) || !isInteger(insurerId) || !isInteger(riskGroupId) || typeof isMainRiskGroup !== "boolean") return undefined;
  if (typeof recordType !== "string") return undefined;
  const tables: { runIndex: number; table: RatingTableBody }[] = [];
  for (const table of raw.tables) {
    if (!isObject(table) || !isInteger(table.runIndex) || !Array.isArray(table.rows)) return undefined;
    const rows: RatingRowBody[] = [];
    for (const row of table.rows) {
      if (!isObject(row)) return undefined;
      const conditions = listOf(row.conditions, true);
      const actions = listOf(row.actions, false);
      if (conditions === undefined || actions === undefined) return undefined;
      rows.push({ conditions, actions });
    }
    tables.push({ runIndex: table.runIndex, table: { rows } });
  }
  const body: RatingBody = { schemeId, insurerId, riskGroupId, recordType, tables: [] };
  for (const key of ["effectiveFromDate", "effectiveToDate"] as const) {
    const date = raw[key];
    if (date === undefined || date === null) continue;
    if (typeof date !== "string") return undefined;
    body[key] = date;
  }
  // A stable sort, so tables with the same run index keep the order of the read.
  body.tables = [...tables].sort((a, b) => a.runIndex - b.runIndex).map((item) => item.table);
  return { ratingId: raw.ratingId, isMainRiskGroup, runIndexes: tables.map((item) => item.runIndex), body };
}

function hasMoreThanFourDecimals(value: number): boolean {
  return Math.round(value * 10_000) / 10_000 !== value;
}

function itemsOf(body: RatingBody): { item: RatingItemBody; condition: boolean }[] {
  return body.tables.flatMap((table) =>
    table.rows.flatMap((row) => [...row.conditions.map((item) => ({ item, condition: true })), ...row.actions.map((item) => ({ item, condition: false }))]),
  );
}

// The limits of question 28 that one read fails. Each one stops an exact rebuild by the post. The limit of another live
// rating with the same scheme, insurer, and risk group needs the other ratings (planRatingNames). The read gives each
// range with 4 decimal places at most (RA/DAL/RatingsDb.cs:245-246), and it leaves out a table or a row with no item
// (:251-297). So the checks of those two limits find only what the read shows.
export function ratingLimits(read: RatingRead): string[] {
  return [...rebuildLimits(read), ...unknownItemNames(read.body).map((name) => RATING_LIMIT_TEXT.unknownName(name))];
}

// The limits of ratingLimits apart from the unknown item names.
export function rebuildLimits(read: RatingRead): string[] {
  const limits: string[] = [];
  const sorted = [...read.runIndexes].sort((a, b) => a - b);
  if (sorted.some((value, index) => value !== index)) limits.push(RATING_LIMIT_TEXT.runIndex);
  if (read.isMainRiskGroup !== (read.body.riskGroupId === 0)) limits.push(RATING_LIMIT_TEXT.mainFlag);
  const { tables } = read.body;
  const items = itemsOf(read.body);
  if (items.some(({ item }) => item.name.trim() === "" || item.value === null || item.value.trim() === "")) limits.push(RATING_LIMIT_TEXT.empty);
  if (items.some(({ item }) => [item.rangeMin, item.rangeMax].some((range) => range !== undefined && hasMoreThanFourDecimals(range)))) limits.push(RATING_LIMIT_TEXT.decimals);
  if (tables.length === 0 || tables.some((table) => table.rows.length === 0 || table.rows.some((row) => row.conditions.length === 0 && row.actions.length === 0))) {
    limits.push(RATING_LIMIT_TEXT.emptyTable);
  }
  return limits;
}

// Each item name that is not in the ConditionNames or ActionNames enums that Assist knows, once, with no space at the
// start or end (itemNameHead).
export function unknownItemNames(body: RatingBody): string[] {
  const unknown = new Set<string>();
  for (const { item, condition } of itemsOf(body)) {
    const name = itemNameHead(item.name);
    if (name === "") continue;
    if (!(condition ? CONDITION_NAMES : ACTION_NAMES).has(name)) unknown.add(name);
  }
  return [...unknown];
}

// The part of an item name before the first ":", with no white space at the start or end. Core checks this part with
// Enum.TryParse (RS:126-127, :144-145), which ignores white space at the start and end. Core accepted the action
// "RemoveAllEndorsements " at a post (slice 12 Task 10f, 2026-12-21). Use it only to classify a name. The body keeps the
// name as it is.
export function itemNameHead(name: string): string {
  return name.split(":")[0].trim();
}

// The name that an action sets, with no case. A lookup action has it in the value (RS:502-516).
function nameSetBy({ name, parameter, value }: RatingItemBody): string {
  return ratingNameKey(((VALUE_QUESTION_PART_0.has(itemNameHead(name)) ? value : parameter) ?? "").split("|")[0]);
}

// The content of a rating in a fixed form: a range of 0 is left out, because the read leaves it out. The items of a row
// with the same column index are sorted, because the read orders the items by column index only
// (RA/Models/Rating.cs:117, :120). Two actions that set the same name keep their order, because the last one gives the value.
// The tables and the rows keep their order.
function normal(body: RatingBody): string {
  const item = (value: RatingItemBody) => {
    const { rangeMin, rangeMax, ...rest } = value;
    return { ...rest, ...(rangeMin ? { rangeMin } : {}), ...(rangeMax ? { rangeMax } : {}) };
  };
  const items = (list: readonly RatingItemBody[], keyOf: (value: RatingItemBody) => string = JSON.stringify) =>
    list
      .map(item)
      .map((value) => ({ value, key: keyOf(value) }))
      .sort((a, b) => a.value.columnIndex - b.value.columnIndex || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(({ value }) => value);
  return JSON.stringify({
    schemeId: body.schemeId,
    insurerId: body.insurerId,
    riskGroupId: body.riskGroupId,
    recordType: body.recordType,
    effectiveFromDate: body.effectiveFromDate ?? null,
    effectiveToDate: body.effectiveToDate ?? null,
    tables: body.tables.map((table) => table.rows.map((row) => ({ conditions: items(row.conditions), actions: items(row.actions, nameSetBy) }))),
  });
}

// True when two ratings have the same content.
export function sameRatingContent(a: RatingBody, b: RatingBody): boolean {
  return normal(a) === normal(b);
}

// True when a post of the body gives a rating that reads back as `read`. A post sets the main flag from the risk group
// (RA/BLL/RatingTranslationService.cs:19), and a rating of another source can have another flag.
export function readsAsPosted(read: Pick<RatingRead, "isMainRiskGroup" | "body">, body: RatingBody): boolean {
  return read.isMainRiskGroup === (body.riskGroupId === 0) && sameRatingContent(read.body, body);
}

// The item names whose parameter part 0 holds a question name. RS:432-460 lists the names that the post checks. The
// other names come from the grammar comments: AnswerPostcodeArea, AnswerLookup, IncludeEndorsementsFromLookup, and the
// date differences (RS:466-483, :511).
const CHECKED_BY_CORE: ReadonlySet<string> = new Set([
  "Answer", "Cover", "Modifier", "Rate", "Result", "TableFormula", "TableRowCount", "TableRowLookup",
  "SetFee", "SetResult", "SetRate", "SetCover", "SetValue", "SetFeeFromLookup", "SetResultFromLookup", "SetRateFromLookup", "SetCoverFromLookup",
  "SetHighestRateFromLookup", "SetHighestCoverFromLookup", "SetHighestFeeFromLookup", "SetLowestRateFromLookup", "SetLowestCoverFromLookup",
  "SetLowestFeeFromLookup", "PostcodePerilsLookup", "PostcodePerilsInsurerLookup", "GetApiResponse",
]);
const DATE_DIFFERENCES: ReadonlySet<string> = new Set(["YearDiff", "MonthDiff", "DayDiff"]);
const QUESTION_PART_0: ReadonlySet<string> = new Set([...CHECKED_BY_CORE, ...DATE_DIFFERENCES, "AnswerPostcodeArea", "AnswerLookup", "IncludeEndorsementsFromLookup"]);
// The lookup actions that name the question to set in the value, before the first "|" (RS:502-516).
const VALUE_QUESTION_PART_0: ReadonlySet<string> = new Set([
  "SetFeeFromLookup", "SetResultFromLookup", "SetRateFromLookup", "SetCoverFromLookup", "SetNextValueFromLookupAndDelete",
  "SetHighestRateFromLookup", "SetHighestCoverFromLookup", "SetHighestFeeFromLookup", "SetLowestRateFromLookup", "SetLowestCoverFromLookup", "SetLowestFeeFromLookup",
]);
// The value of these names is not a formula: IncludeEndorsementsFromLookup gives a lookup column (RS:516).
const VALUE_NOT_FORMULA: ReadonlySet<string> = new Set(["IncludeEndorsementsFromLookup"]);

// The kind of a place. A "question" place holds one name. A "formula" place holds placeholders. Each other place is
// read by the finder only: as a name field ("names"), or for placeholders only ("tokens").
type Probe = "names" | "tokens";

const TOKEN = /\[([^[\]]+)\]/g;

// Slice 12 Task 10f: the head with no space at the start or end, as Core's name check reads it (itemNameHead).
function head(name: string): string {
  return itemNameHead(name);
}

// A change of a place, with the text of the place.
type Place = { slot: RatingSlot | null; text: string; kind: "question" | "formula" | Probe };

// The places of the name field: the head is read for placeholders. The text after the first ":" is a question place when
// the head takes a question name in part 0 and the text is one name.
function namePlaces(name: string): Place[] {
  const colon = name.indexOf(":");
  if (colon < 0) return [{ slot: null, text: name, kind: "tokens" }];
  const rest = name.slice(colon + 1);
  const one = QUESTION_PART_0.has(head(name)) && !/[:|[\]]/.test(rest);
  return [
    { slot: null, text: name.slice(0, colon), kind: "tokens" },
    { slot: { kind: "after-colon" }, text: rest, kind: one ? "question" : "names" },
  ];
}

// The places of a field split on "|". questionParts gives the parts whose name, before "[", is a question name. The
// column "[...]" after the name is read by the finder. formulaParts gives the parts that are formulas.
function partPlaces(text: string, questionParts: (part: number) => boolean, formulaParts: (part: number) => boolean, other: Probe): Place[] {
  const places: Place[] = [];
  text.split("|").forEach((part, index) => {
    if (formulaParts(index)) {
      places.push({ slot: { kind: "part", part: index }, text: part, kind: "formula" });
      return;
    }
    if (!questionParts(index)) {
      places.push({ slot: null, text: part, kind: other });
      return;
    }
    const at = part.indexOf("[");
    places.push({ slot: { kind: "part", part: index }, text: at < 0 ? part : part.slice(0, at), kind: "question" });
    if (at >= 0) places.push({ slot: null, text: part.slice(at), kind: "names" });
  });
  return places;
}

function parameterPlaces(name: string, parameter: string): Place[] {
  const h = head(name);
  if (h === "Formula") return [{ slot: null, text: parameter, kind: "formula" }];
  return partPlaces(
    parameter,
    (part) => (part === 0 && QUESTION_PART_0.has(h)) || (part === 1 && DATE_DIFFERENCES.has(h)),
    (part) => part > 0 && h === "TableFormula",
    "names",
  );
}

function valuePlaces(name: string, value: string, condition: boolean): Place[] {
  const h = head(name);
  if (!condition && VALUE_QUESTION_PART_0.has(h)) return partPlaces(value, (part) => part === 0, () => false, "tokens");
  if (!condition && VALUE_NOT_FORMULA.has(h)) return [{ slot: null, text: value, kind: "tokens" }];
  return [{ slot: null, text: value, kind: "formula" }];
}

// The names of the questions that one item reads or sets, once each: the question places and the placeholders of the
// formulas. No other text of the item is in the result, so it holds no figure (slice 13 Task 30).
export function questionNamesOf({ name, parameter, value }: RatingItemBody, condition: boolean): string[] {
  const places = [...namePlaces(name), ...parameterPlaces(name, parameter ?? ""), ...valuePlaces(name, value ?? "", condition)];
  const names = places.flatMap(({ kind, text }) => (kind === "question" ? [text] : kind === "formula" ? [...text.matchAll(TOKEN)].map(([, token]) => token) : []));
  return [...new Set(names.map((found) => found.trim()).filter((found) => found !== ""))];
}

// The key of a changed name in the values of a step and in the read-back rows.
export function ratingChangeKey(ratingId: number, change: RatingChange): string {
  const { slot } = change;
  const place = slot.kind === "after-colon" ? "after the colon" : slot.kind === "part" ? `part ${slot.part + 1}` : `placeholder ${slot.n + 1}`;
  return `Rating ${ratingId} / table ${change.table + 1} / row ${change.row + 1} / ${change.item} ${change.index + 1} / ${change.field} ${place}`;
}

type NameMap = NonNullable<ReturnType<typeof systemIdNameMap>>;

// Apply the changes of one field to its text. Undefined when a place does not hold the name before.
function applyToField(text: string, changes: readonly RatingChange[]): string | undefined {
  let next = text;
  const colon = changes.find((change) => change.slot.kind === "after-colon");
  if (colon) {
    const at = next.indexOf(":");
    if (at < 0 || next.slice(at + 1) !== colon.before) return undefined;
    next = `${next.slice(0, at + 1)}${colon.after}`;
  }
  const parts = changes.filter((change) => change.slot.kind === "part");
  if (parts.length > 0) {
    const split = next.split("|");
    for (const change of parts) {
      if (change.slot.kind !== "part") continue;
      const part = split[change.slot.part];
      if (part === undefined) return undefined;
      const at = part.indexOf("[");
      const base = at < 0 ? part : part.slice(0, at);
      if (base !== change.before) return undefined;
      split[change.slot.part] = `${change.after}${at < 0 ? "" : part.slice(at)}`;
    }
    next = split.join("|");
  }
  const tokens = new Map<number, RatingChange>();
  for (const change of changes) if (change.slot.kind === "placeholder") tokens.set(change.slot.n, change);
  if (tokens.size > 0) {
    let n = 0;
    let missing = false;
    next = next.replace(TOKEN, (token: string) => {
      const change = tokens.get(n++);
      if (change === undefined) return token;
      if (token !== change.before) missing = true;
      return change.after;
    });
    if (missing || n < Math.max(...tokens.keys()) + 1) return undefined;
  }
  return next;
}

// The rating with the changes. Undefined when a place does not hold the name before. The step applies the changes of
// the plan to the rating that it reads again, so the plan needs no copy of the rating.
export function applyRatingChanges(body: RatingBody, changes: readonly RatingChange[]): RatingBody | undefined {
  const after = structuredClone(body);
  const byItem = new Map<string, RatingChange[]>();
  for (const change of changes) {
    const key = JSON.stringify([change.table, change.row, change.item, change.index, change.field]);
    byItem.set(key, [...(byItem.get(key) ?? []), change]);
  }
  for (const [key, own] of byItem) {
    const [table, row, item, index, field] = JSON.parse(key) as [number, number, "condition" | "action", number, RatingChange["field"]];
    const list = item === "condition" ? after.tables[table]?.rows[row]?.conditions : after.tables[table]?.rows[row]?.actions;
    const target = list?.[index];
    const text = target?.[field];
    if (target === undefined || text === null || text === undefined) return undefined;
    const next = applyToField(text, own);
    if (next === undefined) return undefined;
    target[field] = next;
  }
  return after;
}

// A content hash of a rating, for the write plan: the step compares the rating that it reads with the plan. It uses
// the fixed form of sameRatingContent. It is not a security hash.
export function ratingContentHash(body: RatingBody): string {
  return contentHash(normal(body));
}

// The key of a name with no case, as the post matches a question reference. The import check of slice 12 uses it too,
// so that both match the same names.
export function ratingNameKey(name: string): string {
  return name.toUpperCase();
}

// The names that the post accepts as a question reference, from the set after the change: each question, column,
// charge, and modifier name, and the names of each risk group (RS:83-119). Core reads the risk group modifier names from
// its model, as the form name only (RS:111-114). Assist accepts the same form name and no suffixed form, so a reference
// that Core can refuse blocks before the set save.
// A risk group with no id gives no rate names, so a reference to one of them blocks. That is the safe side.
function savedSetNames(set: QuestionSet): Set<string> {
  const names = new Set<string>();
  const add = (name: string | null | undefined) => {
    if (name) names.add(ratingNameKey(name));
  };
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      add(question.formName);
      if (!question.formName) continue;
      for (const child of [...question.columns, ...question.charges, ...question.modifiers]) if (child.formName) add(`${question.formName}_${child.formName}`);
    }
  }
  for (const group of set.riskGroups) {
    for (const modifier of group.modifiers) add(modifier.formName);
    if (group.id === undefined) continue;
    for (const prefix of ["Basic", "Net", "Commission", "CommissionFromInsurer"]) add(`${prefix}_${group.id}`);
  }
  return names;
}

// Each question reference that the post checks: the parameter part before the first "|" of each item that the post
// checks (RS:133-140, :151-158). The order of the rating, each name once. Slice 12 Task 10f: the check reads the name with
// no space at the start or end (head). Core compares the name with no trim here (RS:134, :152), so for a name with a space
// Core does not check the parameter. Assist checks it, which is the safe side.
export function checkedQuestionNames(body: RatingBody): string[] {
  const names = new Set<string>();
  for (const { item } of itemsOf(body)) if (item.parameter !== null && CHECKED_BY_CORE.has(head(item.name))) names.add(item.parameter.split("|")[0]);
  return [...names];
}

// Each question reference of the rating that the post refuses, matched with no case.
function missingQuestions(body: RatingBody, set: QuestionSet): string[] {
  const names = savedSetNames(set);
  return checkedQuestionNames(body).filter((name) => !names.has(ratingNameKey(name)));
}

// One place of the rating with its address.
type Located = Place & { table: number; row: number; item: "condition" | "action"; index: number; field: RatingChange["field"] };

function placesOf(body: RatingBody): Located[] {
  const located: Located[] = [];
  body.tables.forEach((table, t) =>
    table.rows.forEach((row, r) => {
      for (const [kind, list] of [["condition", row.conditions], ["action", row.actions]] as const) {
        list.forEach((item, index) => {
          const at = { table: t, row: r, item: kind, index };
          for (const place of namePlaces(item.name)) located.push({ ...at, ...place, field: "name" });
          if (item.parameter !== null) for (const place of parameterPlaces(item.name, item.parameter)) located.push({ ...at, ...place, field: "parameter" });
          if (item.value !== null) for (const place of valuePlaces(item.name, item.value, kind === "condition")) located.push({ ...at, ...place, field: "value" });
        });
      }
    }),
  );
  return located;
}

// A text for the finder, as one record. A "names" probe reads the text as a parameter: each part is a name, and each
// placeholder is read. A "tokens" probe reads the placeholders only.
type FinderProbe = { text: string; probe: Probe };

// The probes that name an old system id in the set before the change, by their index.
function probesWithReferences(set: QuestionSet, systemIds: readonly string[], probes: readonly FinderProbe[]): Set<number> {
  if (probes.length === 0) return new Set();
  const records: RatingRecord[] = probes.map(({ text, probe }, index) => ({
    ratingId: index + 1,
    draft: false,
    items: [{ name: "", parameter: probe === "names" ? text : null, value: probe === "tokens" ? text : null }],
  }));
  const none = { status: "read", records: [] } as const;
  const reads: OutsideReads = { rules: none, ratings: { status: "read", records }, endorsements: none, emailTemplates: none, documentTemplates: none };
  return new Set(findSystemIdReferences(set, systemIds, reads).references.map((reference) => reference.recordId - 1));
}

// The number of placeholders of the field before a place. A placeholder has its number in the whole field.
function placeholdersBefore(body: RatingBody, located: Located): number {
  const field = body.tables[located.table].rows[located.row][located.item === "condition" ? "conditions" : "actions"][located.index][located.field] ?? "";
  const offset = located.slot?.kind === "part" ? field.split("|").slice(0, located.slot.part).join("|").length + (located.slot.part > 0 ? 1 : 0) : 0;
  return [...field.slice(0, offset).matchAll(TOKEN)].length;
}

// The changes of the question name choices of an import, slice 12 Task 4. targetOf gives the target name of a source
// name, or undefined when the name does not change. A question place changes when it holds the whole source name. A
// placeholder of a formula place changes when it holds the whole source name. Each other place stays, as in a rule
// (question-map.ts). The check of the names that the post checks finds a name that stays and that the target set does not
// hold. Give the changes to applyRatingChanges.
export function ratingNameChanges(body: RatingBody, targetOf: (name: string) => string | undefined): RatingChange[] {
  const changes: RatingChange[] = [];
  for (const located of placesOf(body)) {
    const { table, row, item, index, field } = located;
    if (located.kind === "question" && located.slot !== null) {
      const target = targetOf(located.text);
      if (target !== undefined && target !== located.text) changes.push({ table, row, item, index, field, slot: located.slot, before: located.text, after: target });
    } else if (located.kind === "formula") {
      const before = placeholdersBefore(body, located);
      [...located.text.matchAll(TOKEN)].forEach((match, n) => {
        const target = targetOf(match[1]);
        if (target !== undefined && target !== match[1]) changes.push({ table, row, item, index, field, slot: { kind: "placeholder", n: before + n }, before: match[0], after: `[${target}]` });
      });
    }
  }
  return changes;
}

// The changes of a rating, or the reason that blocks it. A question place and each placeholder of a formula place that
// names an old system id get the new name. Each other place that names an old system id blocks.
function renameRating(body: RatingBody, before: QuestionSet, systemIds: readonly string[], map: NameMap): { changes: RatingChange[] } | { reason: string } {
  type Candidate = { located: Located; slot: RatingSlot | null; text: string };
  const candidates: Candidate[] = [];
  const probes: FinderProbe[] = [];
  for (const located of placesOf(body)) {
    if (located.kind === "question") {
      candidates.push({ located, slot: located.slot, text: located.text });
      probes.push({ text: located.text, probe: "names" });
    } else if (located.kind === "formula") {
      // Each placeholder has its number in the whole field. The finder reads the text around the placeholders as it
      // reads the field: a parameter for names, a value for placeholders only.
      const before = placeholdersBefore(body, located);
      [...located.text.matchAll(TOKEN)].forEach((match, n) => {
        candidates.push({ located, slot: { kind: "placeholder", n: before + n }, text: match[0] });
        probes.push({ text: match[1], probe: "names" });
      });
      candidates.push({ located, slot: null, text: located.text.replace(TOKEN, " ") });
      probes.push({ text: located.text.replace(TOKEN, " "), probe: located.field === "value" ? "tokens" : "names" });
    } else {
      candidates.push({ located, slot: null, text: located.text });
      probes.push({ text: located.text, probe: located.kind });
    }
  }
  const named = probesWithReferences(before, systemIds, probes);
  const changes: RatingChange[] = [];
  for (const [index, { located, slot, text }] of candidates.entries()) {
    if (!named.has(index)) continue;
    if (slot === null) return { reason: RATING_LIMIT_TEXT.unhandled };
    const name = slot.kind === "placeholder" ? text.slice(1, -1) : text;
    const target = map(name);
    if (target === undefined) return { reason: RATING_LIMIT_TEXT.unresolved };
    if (target === null || target === name) return { reason: RATING_LIMIT_TEXT.unhandled };
    const { table, row, item, index: at, field } = located;
    changes.push({ table, row, item, index: at, field, slot, before: text, after: slot.kind === "placeholder" ? `[${target}]` : target });
  }
  return { changes };
}

// The old system ids that the set after the changes does not have.
function goneSystemIds(after: QuestionSet, systemIds: readonly string[]): string[] {
  const index = buildNameIndex(after);
  const names = new Set([...index.entries, ...index.addedByCore].map((entry) => ratingNameKey(entry.name)));
  return systemIds.filter((systemId) => !names.has(ratingNameKey(systemId)));
}

// True when the finder still finds an old system id that the set after the change does not have. A second check after
// the change, not the only one.
function keepsGoneSystemId(body: RatingBody, after: QuestionSet, gone: readonly string[]): boolean {
  if (gone.length === 0) return false;
  const items = itemsOf(body).map(({ item }) => ({ name: item.name, parameter: item.parameter, value: item.value }));
  const none = { status: "read", records: [] } as const;
  const reads: OutsideReads = { rules: none, ratings: { status: "read", records: [{ ratingId: 0, draft: false, items }] }, endorsements: none, emailTemplates: none, documentTemplates: none };
  return findSystemIdReferences(after, gone, reads).references.length > 0;
}

function sameKey(a: RatingBody, b: RatingBody): boolean {
  return a.schemeId === b.schemeId && a.insurerId === b.insurerId && a.riskGroupId === b.riskGroupId;
}

// The plan of the ratings of the changes. before is the set before the changes and after the set after all of them.
// ratings are all the live and draft ratings that Assist read, and references the finder's references for the same old
// system ids. Each rating that a reference names gives an edit or a problem.
export function planRatingNames(before: QuestionSet, after: QuestionSet, ratings: readonly RatingRecord[], references: readonly SystemIdReference[]): RatingPlan {
  const own = references.filter((reference) => reference.place === "ratings");
  const systemIds = [...new Set(references.map((reference) => reference.systemId))];
  const map = systemIdNameMap(before, after);
  const gone = goneSystemIds(after, systemIds);
  const live = ratings.filter((rating) => !rating.draft);
  const named = new Map<string, { ratingId: number; draft: boolean }>();
  for (const reference of own) {
    const draft = reference.field.startsWith("draft, ");
    named.set(JSON.stringify([reference.recordId, draft]), { ratingId: reference.recordId, draft });
  }
  const edits: RatingEdit[] = [];
  const problems: RatingProblem[] = [];
  for (const { ratingId, draft } of named.values()) {
    if (draft) {
      problems.push({ ratingId, draft, reasons: [RATING_LIMIT_TEXT.draft] });
      continue;
    }
    const read = live.find((rating) => rating.ratingId === ratingId)?.read;
    if (read === undefined) {
      problems.push({ ratingId, draft, reasons: [RATING_LIMIT_TEXT.notReadInFull] });
      continue;
    }
    const reasons = ratingLimits(read);
    for (const other of live) {
      if (other.ratingId === ratingId) continue;
      if (other.read === undefined) reasons.push(RATING_LIMIT_TEXT.duplicatesUnknown(other.ratingId));
      else if (sameKey(other.read.body, read.body)) reasons.push(RATING_LIMIT_TEXT.otherLive(other.ratingId));
    }
    const renamed = map === undefined ? { reason: RATING_LIMIT_TEXT.unresolved } : renameRating(read.body, before, systemIds, map);
    let next: RatingBody | undefined;
    if ("reason" in renamed) reasons.push(renamed.reason);
    else {
      next = renamed.changes.length === 0 ? undefined : applyRatingChanges(read.body, renamed.changes);
      if (next === undefined || keepsGoneSystemId(next, after, gone)) reasons.push(RATING_LIMIT_TEXT.unhandled);
      else for (const name of missingQuestions(next, after)) reasons.push(RATING_LIMIT_TEXT.missingQuestion(name));
    }
    if (reasons.length > 0 || next === undefined || "reason" in renamed) {
      problems.push({ ratingId, draft, reasons });
      continue;
    }
    edits.push({ ratingId, before: read.body, after: next, changes: renamed.changes });
  }
  return { edits, problems };
}
