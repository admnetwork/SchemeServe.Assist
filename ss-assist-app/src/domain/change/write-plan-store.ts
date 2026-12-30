import { isEnvironmentName, type EnvironmentName } from "../environments";
import type { StepState } from "../proposal";
import type { QuestionSet } from "../question-set/types";
import { contentHash } from "./content-hash";
import type { RatingChange, RatingSlot } from "./rating-names";
import { storedWriteStep, type HashedTextField, type RecordResult, type RecordWrite, type StoredWriteStep, type WriteOperation, type WritePlan } from "./write-steps";

// The stored write plan of a scheme edit, slice 15 Task 12. Plan: docs/specs/doing/slice-15-system-id-change-plan.md,
// Task 12. Spec: docs/specs/doing/slice-15-system-id-change.md, "The write".
// Assist keeps the plan and the state of each step in browser storage, by environment, user, and scheme. Only the user
// who confirmed the write sees, continues, or waits for the plan. After a failure or a
// reload, the workspace shows what Assist wrote and what it did not write, and the person can continue the write.
// The stored plan holds names, ids, content hashes, and the changed names and test values: scheme configuration only,
// never case or client data. It holds no question set, no whole text field, and no rating body. The parse refuses any
// field that the format does not define, and the save writes only the fields of the format.
// The set that the save writes stays in memory (PendingSave). So a continue is possible only after the set save is done.

export const WRITE_PLAN_FORMAT = { name: "assist-write-plan", version: 1 } as const;

// "pending" is a step that did not start. "running" is a step that started, with no result yet. After a reload,
// "running" means that the page closed while the step ran.
export type StoredStepState = "pending" | "running" | StepState;

// One step of the stored plan. included is false for a step that the person left out. results gives what the step did
// to each record, when the step ran.
export type StoredStep = StoredWriteStep & { included: boolean; state: StoredStepState; results?: RecordResult[] };

// userId is the user who confirmed the write. savedHash is the hash of the raw set that step 1 saved (rawSetHash). A
// continue of Publish compares the raw saved set with it. intendedHash is the hash of the set that the person confirmed
// (parsedSetHash). When step 1 has no clear result, a continue compares the parsed saved set with it. saveUnclear is
// true after that compare found another set: Assist cannot tell if the save landed.
export type StoredWritePlan = {
  format: typeof WRITE_PLAN_FORMAT;
  environment: EnvironmentName;
  userId: number;
  schemeId: number;
  renames: { from: string; to: string }[];
  steps: StoredStep[];
  savedHash?: string;
  intendedHash?: string;
  saveUnclear?: true;
};

// The part of Storage that the stored plan uses. Each call can throw, for example in a private window or at the limit
// of the storage. A storage with no removeItem cannot forget.
export type WritePlanStorage = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>;

// The largest stored value, in characters. A larger plan is not stored, so the plan of one scheme cannot fill the
// storage of the other values of Assist.
export const MAX_STORED_LENGTH = 1_000_000;

export function writePlanStorageKey(environment: EnvironmentName, userId: number, schemeId: number): string {
  return `assist.write-plan.${environment}.${userId}.${schemeId}`;
}

// The stored form of a write plan before its first step runs. included tells which steps the person included.
export function storedWritePlan(plan: WritePlan, environment: EnvironmentName, userId: number, included: (n: number) => boolean): StoredWritePlan {
  return {
    format: WRITE_PLAN_FORMAT,
    environment,
    userId,
    schemeId: plan.schemeId,
    renames: plan.renames.map(({ from, to }) => ({ from, to })),
    steps: plan.steps.map((step) => ({ ...storedWriteStep(step), included: included(step.n), state: "pending" })),
  };
}

// The results that a run before found stay when a later run finds the new names: the later run only shows that the
// earlier write landed.
const KEEP_BEFORE_NEW_NAMES: readonly RecordWrite[] = ["written", "unknown", "differs"];

function mergeResults(before: readonly RecordResult[] | undefined, after: readonly RecordResult[]): RecordResult[] {
  return after.map(({ id, write }) => {
    const earlier = before?.find((item) => item.id === id);
    return earlier && write === "new names" && KEEP_BEFORE_NEW_NAMES.includes(earlier.write) ? { id, write: earlier.write } : { id, write };
  });
}

// The plan with the state of step n, and its record results when the step gives them.
export function withStepResult(plan: StoredWritePlan, n: number, state: StoredStepState, results?: readonly RecordResult[]): StoredWritePlan {
  return {
    ...plan,
    steps: plan.steps.map((step) => {
      if (step.n !== n) return step;
      if (results === undefined) return { ...step, state };
      return { ...step, state, results: mergeResults(step.results, results) };
    }),
  };
}

// True when each step that the person included is done.
export function writeFinished(plan: StoredWritePlan): boolean {
  return plan.steps.every((step) => !step.included || step.state === "done");
}

// True when the set save ended with no write: "not run" or "failed". Assist then wrote nothing, so the plan clears.
export function nothingWritten(plan: StoredWritePlan): boolean {
  const save = plan.steps.find((step) => step.operation === "question-set.save");
  return save?.state === "not run" || save?.state === "failed";
}

// The notes step that the person included and that is not done (slice 13 Task 29).
const waitingNotes = (plan: StoredWritePlan) => plan.steps.find((step) => step.operation === "notes.move" && step.included && step.state !== "done");

// True while the move of the notes can still run. A new note on a new system id would then stop it for good.
export const notesWait = (plan: StoredWritePlan): boolean => waitingNotes(plan) !== undefined;

// True when the person can leave the notes as they are: the notes step stopped the write, and Assist knows that it did not pass. An
// unknown result, or a read-back that differs, needs a new read first: a Continue.
export function canLeaveNotes(plan: StoredWritePlan): boolean {
  const step = waitingNotes(plan);
  if (step === undefined || (step.state !== "failed" && step.state !== "not run")) return false;
  const first = plan.steps.find(({ included, state }) => included && state !== "done");
  return first === step && !step.results?.some(({ write }) => write === "unknown" || write === "differs");
}

// The plan with the notes step left out. The step keeps its state, so it never counts as done.
export function leaveNotes(plan: StoredWritePlan): StoredWritePlan {
  return { ...plan, steps: plan.steps.map((step) => (step.operation === "notes.move" ? { ...step, included: false } : step)) };
}

// "continue" when the set save is done and a step is not done. "check-save" when the set save has no clear result and
// the plan has the hash of the confirmed set: a continue first reads the saved set to see if the save landed.
// "before-save" when Assist cannot continue: the set is not in storage. "finished" when each included step is done.
export function continueKind(plan: StoredWritePlan): "continue" | "check-save" | "before-save" | "finished" {
  if (writeFinished(plan)) return "finished";
  const save = plan.steps.find((step) => step.operation === "question-set.save");
  if (save?.state === "done") return "continue";
  const unclear = save?.state === "running" || save?.state === "outcome unknown";
  return unclear && plan.intendedHash !== undefined && plan.saveUnclear !== true ? "check-save" : "before-save";
}

// JSON with the keys of each object in order, and no key with the value undefined. Two reads of one set give the same
// text when Core sends its keys in another order.
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? "null" : canonicalJson(item))).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

// The template id is left out of both hashes, because a read of the saved set after a publish gives the id of the
// published template (QSA/DAL/QuestionSetsData.cs:213-217).
function withoutId(value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  const { questionSetId: _id, ...rest } = value as Record<string, unknown>;
  return rest;
}

// The hash of a question set as Core sent it, for the continue of Publish. Each field counts, also a field that the
// parser does not keep.
export function rawSetHash(raw: unknown): string {
  return contentHash(canonicalJson(withoutId(raw)));
}

// The hash of a parsed question set: the set that the person confirmed. A continue after a set save with no clear
// result compares the parsed saved set with it.
export function parsedSetHash(set: QuestionSet): string {
  return contentHash(canonicalJson(withoutId(set)));
}

// Save the plan. False when there is no storage, the plan is too large, or the storage refused it. It never throws, so a
// failed save cannot stop the write.
export function saveWritePlan(storage: WritePlanStorage | null, plan: StoredWritePlan): boolean {
  if (!storage) return false;
  try {
    const text = JSON.stringify(storedValue(plan));
    if (text.length > MAX_STORED_LENGTH) return false;
    storage.setItem(writePlanStorageKey(plan.environment, plan.userId, plan.schemeId), text);
    return true;
  } catch {
    return false;
  }
}

// The plan of the environment, the user, and the scheme, or undefined when storage has none, cannot be read, or holds a
// value that is not a plan of this environment, user, and scheme.
export function loadWritePlan(storage: WritePlanStorage | null, environment: EnvironmentName, userId: number, schemeId: number): StoredWritePlan | undefined {
  if (!storage) return undefined;
  let text: string | null;
  try {
    text = storage.getItem(writePlanStorageKey(environment, userId, schemeId));
  } catch {
    return undefined;
  }
  if (text === null) return undefined;
  const plan = parseStoredWritePlan(text);
  return plan && plan.environment === environment && plan.userId === userId && plan.schemeId === schemeId ? plan : undefined;
}

// Remove the plan of the environment, the user, and the scheme. A storage that refuses changes nothing.
export function forgetWritePlan(storage: WritePlanStorage | null, environment: EnvironmentName, userId: number, schemeId: number): void {
  try {
    storage?.removeItem?.(writePlanStorageKey(environment, userId, schemeId));
  } catch {
    // Nothing to do. The plan stays, and a continue reads each record before it writes.
  }
}

// --- The format. Each function gives a copy with the fields of the format only, or undefined. ---

const MAX_ID = 2_147_483_647;
const MAX_TEXT = 1024;
const OPERATIONS: readonly WriteOperation[] = ["question-set.save", "question-set.publish", "rules.update", "ratings.replace", "endorsements.update", "email-templates.update", "notes.move"];
const STATES: readonly StoredStepState[] = ["pending", "running", "done", "failed", "held", "not run", "outcome unknown"];
const WRITES: readonly RecordWrite[] = ["written", "new names", "not written", "unknown", "differs"];

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnly(value: Obj, keys: readonly string[], optional: readonly string[] = []): boolean {
  return Object.keys(value).every((key) => keys.includes(key) || optional.includes(key)) && keys.every((key) => Object.hasOwn(value, key));
}

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_ID;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_TEXT;
}

// Each item through check, or undefined when one item fails.
function listOf<T>(value: unknown, check: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list: T[] = [];
  for (const item of value) {
    const checked = check(item);
    if (checked === undefined) return undefined;
    list.push(checked);
  }
  return list;
}

function toRename(value: unknown) {
  if (!isObject(value) || !hasOnly(value, ["from", "to"]) || !isText(value.from) || !isText(value.to)) return undefined;
  return { from: value.from, to: value.to };
}

function toCondition(value: unknown) {
  if (!isObject(value) || !hasOnly(value, ["conditionId", "before", "after"])) return undefined;
  const { conditionId, before, after } = value;
  return isId(conditionId) && isText(before) && isText(after) ? { conditionId, before, after } : undefined;
}

function toToken(value: unknown) {
  if (!isObject(value) || !hasOnly(value, ["at", "before", "after"])) return undefined;
  const { at, before, after } = value;
  return isId(at) && isText(before) && isText(after) ? { at, before, after } : undefined;
}

function toHashedField(value: unknown): HashedTextField | undefined {
  if (!isObject(value) || !hasOnly(value, ["field", "beforeHash", "afterHash", "tokens"])) return undefined;
  const { field, beforeHash, afterHash } = value;
  if (field !== "title" && field !== "body" && field !== "subject") return undefined;
  if (!isText(beforeHash) || !isText(afterHash)) return undefined;
  const tokens = listOf(value.tokens, toToken);
  return tokens ? { field, beforeHash, afterHash, tokens } : undefined;
}

const SLOT_KINDS = ["after-colon", "part", "placeholder"] as const;

function toSlot(value: unknown): RatingSlot | undefined {
  if (!isObject(value) || typeof value.kind !== "string" || !(SLOT_KINDS as readonly string[]).includes(value.kind)) return undefined;
  if (value.kind === "after-colon") return hasOnly(value, ["kind"]) ? { kind: "after-colon" } : undefined;
  if (value.kind === "part") return hasOnly(value, ["kind", "part"]) && isId(value.part) ? { kind: "part", part: value.part } : undefined;
  return hasOnly(value, ["kind", "n"]) && isId(value.n) ? { kind: "placeholder", n: value.n } : undefined;
}

function toRatingChange(value: unknown): RatingChange | undefined {
  if (!isObject(value) || !hasOnly(value, ["table", "row", "item", "index", "field", "slot", "before", "after"])) return undefined;
  const { table, row, item, index, field, before, after } = value;
  if (!isId(table) || !isId(row) || !isId(index) || !isText(before) || !isText(after)) return undefined;
  if (item !== "condition" && item !== "action") return undefined;
  if (field !== "parameter" && field !== "name" && field !== "value") return undefined;
  const slot = toSlot(value.slot);
  return slot ? { table, row, item, index, field, slot, before, after } : undefined;
}

function toRecord(value: unknown): StoredWriteStep["records"][number] | undefined {
  if (!isObject(value)) return undefined;
  switch (value.kind) {
    case "question-set": {
      if (!hasOnly(value, ["kind", "schemeId", "version"]) || !isId(value.schemeId)) return undefined;
      return value.version === "saved" || value.version === "published" ? { kind: "question-set", schemeId: value.schemeId, version: value.version } : undefined;
    }
    case "rule": {
      if (!hasOnly(value, ["kind", "ruleId", "conditions"]) || !isId(value.ruleId)) return undefined;
      const conditions = listOf(value.conditions, toCondition);
      return conditions ? { kind: "rule", ruleId: value.ruleId, conditions } : undefined;
    }
    case "rating": {
      if (!hasOnly(value, ["kind", "ratingId", "schemeId", "insurerId", "riskGroupId", "recordType", "beforeHash", "afterHash", "changes"])) return undefined;
      const { ratingId, schemeId, insurerId, riskGroupId, recordType, beforeHash, afterHash } = value;
      if (!isId(ratingId) || !isId(schemeId) || !isId(insurerId) || !isId(riskGroupId)) return undefined;
      if (!isText(recordType) || !isText(beforeHash) || !isText(afterHash)) return undefined;
      const changes = listOf(value.changes, toRatingChange);
      return changes ? { kind: "rating", ratingId, schemeId, insurerId, riskGroupId, recordType, beforeHash, afterHash, changes } : undefined;
    }
    case "endorsement": {
      if (!hasOnly(value, ["kind", "endorsementLibId", "fields"]) || !isId(value.endorsementLibId)) return undefined;
      const fields = listOf(value.fields, toHashedField);
      return fields ? { kind: "endorsement", endorsementLibId: value.endorsementLibId, fields } : undefined;
    }
    case "email-template": {
      if (!hasOnly(value, ["kind", "emailTemplateId", "fields"]) || !isId(value.emailTemplateId)) return undefined;
      const fields = listOf(value.fields, toHashedField);
      return fields ? { kind: "email-template", emailTemplateId: value.emailTemplateId, fields } : undefined;
    }
    case "note": {
      const { n, from, to, hash } = value;
      if (!hasOnly(value, ["kind", "n", "from", "to", "hash"]) || !isId(n) || !isText(from) || !isText(to) || !isText(hash)) return undefined;
      return { kind: "note", n, from, to, hash };
    }
    default:
      return undefined;
  }
}

function toResult(value: unknown): RecordResult | undefined {
  if (!isObject(value) || !hasOnly(value, ["id", "write"]) || !isId(value.id)) return undefined;
  const { write } = value;
  return typeof write === "string" && (WRITES as readonly string[]).includes(write) ? { id: value.id, write: write as RecordWrite } : undefined;
}

function toStep(value: unknown): StoredStep | undefined {
  if (!isObject(value) || !hasOnly(value, ["n", "operation", "api", "readBack", "records", "dependsOn", "included", "state"], ["results"])) return undefined;
  const { n, operation, api, readBack, included, state } = value;
  if (!isId(n) || typeof operation !== "string" || !(OPERATIONS as readonly string[]).includes(operation)) return undefined;
  if (!isText(api) || !isText(readBack) || typeof included !== "boolean") return undefined;
  if (typeof state !== "string" || !(STATES as readonly string[]).includes(state)) return undefined;
  const records = listOf(value.records, toRecord);
  const dependsOn = listOf(value.dependsOn, (item) => (isId(item) ? item : undefined));
  if (!records || !dependsOn) return undefined;
  const step: StoredStep = { n, operation: operation as WriteOperation, api, readBack, records, dependsOn, included, state: state as StoredStepState };
  if (value.results === undefined) return step;
  const results = listOf(value.results, toResult);
  return results ? { ...step, results } : undefined;
}

// A copy of the plan with the fields of the format only. The save writes it, and the parse gives it.
function storedValue(plan: StoredWritePlan): StoredWritePlan {
  const parsed = parseValue(JSON.parse(JSON.stringify(plan)) as unknown);
  if (!parsed) throw new Error("The plan is not a stored write plan.");
  return parsed;
}

function parseValue(value: unknown): StoredWritePlan | undefined {
  if (!isObject(value) || !hasOnly(value, ["format", "environment", "userId", "schemeId", "renames", "steps"], ["savedHash", "intendedHash", "saveUnclear"])) return undefined;
  const { format, environment, userId, schemeId, savedHash, intendedHash, saveUnclear } = value;
  if (!isObject(format) || format.name !== WRITE_PLAN_FORMAT.name || format.version !== WRITE_PLAN_FORMAT.version) return undefined;
  if (!isEnvironmentName(environment) || !isId(userId) || !isId(schemeId)) return undefined;
  if (savedHash !== undefined && !isText(savedHash)) return undefined;
  if (intendedHash !== undefined && !isText(intendedHash)) return undefined;
  if (saveUnclear !== undefined && saveUnclear !== true) return undefined;
  const renames = listOf(value.renames, toRename);
  const steps = listOf(value.steps, toStep);
  if (!renames || !steps || steps.length === 0) return undefined;
  return {
    format: WRITE_PLAN_FORMAT,
    environment,
    userId,
    schemeId,
    renames,
    steps,
    ...(savedHash !== undefined ? { savedHash } : {}),
    ...(intendedHash !== undefined ? { intendedHash } : {}),
    ...(saveUnclear ? { saveUnclear } : {}),
  };
}

// Read a stored plan from JSON text. Any field that the format does not define refuses the whole plan, so that no record
// data can come in this way.
export function parseStoredWritePlan(text: string): StoredWritePlan | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  return parseValue(value);
}
