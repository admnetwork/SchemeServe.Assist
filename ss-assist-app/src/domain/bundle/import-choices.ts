import { isEnvironmentName, type EnvironmentName } from "../environments";
import type { StepResult } from "../proposal";
import { allBatchesDone, type ImportMap } from "./import-map";
import { NO_EDITS, type ImportEdits } from "./import-plan";
import { INSURER_FIELDS, reviewMapping, type InsurerFields, type Mapping, type MappingChoice, type MappingTarget, type TargetItem } from "./mapping";
import type { RuleChoice } from "./rule-match";

// Slice 2a Task 13: the mapping choices and the edits of an import, kept in browser storage by environment and bundle
// id. A reload in the middle of a mapping then keeps the work of the person. The import close and the import end
// remove them.
// The stored value holds mapping keys, target ids and names, insurer fields, and the edits of the proposal: ids and
// scheme configuration only, never case or client data. The parse refuses any field that the format does not define,
// and the save writes only the fields of the format, so no record data can go in or come out this way.

export const IMPORT_CHOICES_FORMAT = { name: "assist-import-choices", version: 1 } as const;

// The part of Storage that the kept choices use. A storage with no removeItem cannot forget.
export type ChoiceStorage = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>;

export type KeptChoices = { choices: ReadonlyMap<string, MappingChoice>; edits: ImportEdits };

// The largest text that the stored value holds: twice the largest field length that Core allows for an insurer, the
// TradeDeclaration of 8000 characters (INSURER_FIELDS in mapping.ts). A value that the person typed longer than Core
// allows stays, so that the review shows its problem again after a reload.
const MAX_TEXT = 2 * Math.max(...INSURER_FIELDS.map(({ max }) => max));
const MAX_ID = 2_147_483_647;

export function importChoicesStorageKey(bundleId: string, environment: EnvironmentName): string {
  return `assist.import-choices.${environment}.${bundleId}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnly(value: Record<string, unknown>, keys: readonly string[], optional: readonly string[] = []): boolean {
  return Object.keys(value).every((key) => keys.includes(key) || optional.includes(key)) && keys.every((key) => Object.hasOwn(value, key));
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_TEXT;
}

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_ID;
}

function toTargetItem(value: unknown): TargetItem | undefined {
  if (!isObject(value) || !hasOnly(value, ["id", "name"], ["title"])) return undefined;
  const { id, name, title } = value;
  if (!isId(id) || !isText(name) || (title !== undefined && !isText(title))) return undefined;
  return title === undefined ? { id, name } : { id, name, title };
}

const INSURER_TEXT = ["name", "prefix", "policyRefPrefix", "fullname"] as const;
const INSURER_NULLABLE = ["regulator", "tradeDeclaration"] as const;

function toInsurerFields(value: unknown): InsurerFields | undefined {
  if (!isObject(value) || !hasOnly(value, [...INSURER_TEXT, ...INSURER_NULLABLE])) return undefined;
  if (!INSURER_TEXT.every((key) => isText(value[key]))) return undefined;
  if (!INSURER_NULLABLE.every((key) => value[key] === null || isText(value[key]))) return undefined;
  const { name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration } = value as InsurerFields;
  return { name, prefix, policyRefPrefix, fullname, regulator, tradeDeclaration };
}

function toChoice(value: unknown): MappingChoice | undefined {
  if (!isObject(value)) return undefined;
  switch (value.kind) {
    case "use": {
      if (!hasOnly(value, ["kind", "target"])) return undefined;
      const target = toTargetItem(value.target);
      return target ? { kind: "use", target } : undefined;
    }
    case "create": {
      if (!hasOnly(value, ["kind"], ["insurer", "empty"])) return undefined;
      const insurer = value.insurer === undefined ? undefined : toInsurerFields(value.insurer);
      if (value.insurer !== undefined && !insurer) return undefined;
      if (value.empty !== undefined && typeof value.empty !== "boolean") return undefined;
      return { kind: "create", ...(insurer ? { insurer } : {}), ...(value.empty !== undefined ? { empty: value.empty } : {}) };
    }
    case "held":
      return hasOnly(value, ["kind", "key"]) && isText(value.key) && value.key !== "" ? { kind: "held", key: value.key } : undefined;
    default:
      return undefined;
  }
}

function toTexts(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every(isText) ? [...value] : undefined;
}

function toRecord<T>(value: unknown, item: (entry: unknown) => entry is T): Record<string, T> | undefined {
  if (!isObject(value)) return undefined;
  const record: Record<string, T> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!isText(key) || !item(entry)) return undefined;
    record[key] = entry;
  }
  return record;
}

const isRuleChoice = (value: unknown): value is RuleChoice => value === "add" || value === "skip";
const isPriority = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= MAX_ID;

const EDIT_KEYS = ["removedInsurers", "addedInsurers", "leftOutSteps", "leftOutUnits", "publish"] as const;
const EDIT_OPTIONAL = ["schemeName", "templateTypes", "ruleChoices", "rulePriorities", "questionNames", "questionNamesScheme", "pageRenames", "endorsementUpdates", "keptRatings", "indexStrips", "fileRatings", "postRatings"] as const;

// The edits as the format holds them. onlyLoaded and withoutSettings are not kept: the panel sets both from its own
// state at each build of the plan.
function toEdits(value: unknown): ImportEdits | undefined {
  if (!isObject(value) || !hasOnly(value, EDIT_KEYS, EDIT_OPTIONAL)) return undefined;
  const removedInsurers = toTexts(value.removedInsurers);
  const leftOutSteps = toTexts(value.leftOutSteps);
  const leftOutUnits = toTexts(value.leftOutUnits);
  if (!removedInsurers || !leftOutSteps || !leftOutUnits || typeof value.publish !== "boolean" || !Array.isArray(value.addedInsurers)) return undefined;
  const addedInsurers: TargetItem[] = [];
  for (const entry of value.addedInsurers) {
    const item = toTargetItem(entry);
    if (!item) return undefined;
    addedInsurers.push(item);
  }
  const edits: ImportEdits = { removedInsurers, addedInsurers, leftOutSteps, leftOutUnits, publish: value.publish };
  if (value.schemeName !== undefined) {
    if (!isText(value.schemeName)) return undefined;
    edits.schemeName = value.schemeName;
  }
  for (const key of ["templateTypes", "endorsementUpdates", "keptRatings", "indexStrips", "fileRatings", "postRatings"] as const) {
    if (value[key] === undefined) continue;
    const list = toTexts(value[key]);
    if (!list) return undefined;
    edits[key] = list;
  }
  if (value.ruleChoices !== undefined) {
    const record = toRecord(value.ruleChoices, isRuleChoice);
    if (!record) return undefined;
    edits.ruleChoices = record;
  }
  if (value.rulePriorities !== undefined) {
    const record = toRecord(value.rulePriorities, isPriority);
    if (!record) return undefined;
    edits.rulePriorities = record;
  }
  if (value.questionNames !== undefined) {
    const record = toRecord(value.questionNames, isText);
    if (!record) return undefined;
    edits.questionNames = record;
  }
  if (value.pageRenames !== undefined) {
    const record = toRecord(value.pageRenames, isText);
    if (!record) return undefined;
    edits.pageRenames = record;
  }
  if (value.questionNamesScheme !== undefined) {
    if (!isId(value.questionNamesScheme) || value.questionNamesScheme < 1) return undefined;
    edits.questionNamesScheme = value.questionNamesScheme;
  }
  return edits;
}

// The stored value of kept choices. Each field goes through the same check as the parse, so a value with fields that the
// format does not define writes only the fields of the format.
function storedValue(bundleId: string, environment: EnvironmentName, kept: KeptChoices): unknown {
  const choices: { key: string; choice: MappingChoice }[] = [];
  for (const [key, given] of kept.choices) {
    const choice = toChoice(given.kind === "use" ? { kind: "use", target: pickTarget(given.target) } : given.kind === "create" ? pickCreate(given) : given);
    if (choice) choices.push({ key, choice });
  }
  const { onlyLoaded: _loaded, withoutSettings: _settings, ...rest } = kept.edits;
  const edits = toEdits({
    ...rest,
    addedInsurers: rest.addedInsurers.map(pickTarget),
  });
  return { format: IMPORT_CHOICES_FORMAT, bundleId, environment, choices, edits: edits ?? NO_EDITS };
}

function pickTarget(item: TargetItem): TargetItem {
  return item.title === undefined ? { id: item.id, name: item.name } : { id: item.id, name: item.name, title: item.title };
}

function pickCreate(choice: Extract<MappingChoice, { kind: "create" }>): unknown {
  const { insurer } = choice;
  return {
    kind: "create",
    ...(insurer
      ? { insurer: { name: insurer.name, prefix: insurer.prefix, policyRefPrefix: insurer.policyRefPrefix, fullname: insurer.fullname, regulator: insurer.regulator, tradeDeclaration: insurer.tradeDeclaration } }
      : {}),
    ...(choice.empty !== undefined ? { empty: choice.empty } : {}),
  };
}

function isEmpty(kept: KeptChoices): boolean {
  if (kept.choices.size > 0) return false;
  const { onlyLoaded: _loaded, withoutSettings: _settings, ...rest } = kept.edits;
  return JSON.stringify(toEdits(rest)) === JSON.stringify(NO_EDITS);
}

// Read kept choices from JSON text. Undefined when the text is not JSON, has a field that the format does not define,
// or is of another bundle or environment. Two choices with one key refuse it too.
export function parseImportChoices(text: string, bundleId: string, environment: EnvironmentName): KeptChoices | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isObject(value) || !hasOnly(value, ["format", "bundleId", "environment", "choices", "edits"])) return undefined;
  const { format } = value;
  if (!isObject(format) || format.name !== IMPORT_CHOICES_FORMAT.name || format.version !== IMPORT_CHOICES_FORMAT.version) return undefined;
  if (value.bundleId !== bundleId || !isEnvironmentName(value.environment) || value.environment !== environment || !Array.isArray(value.choices)) return undefined;
  const choices = new Map<string, MappingChoice>();
  for (const entry of value.choices) {
    if (!isObject(entry) || !hasOnly(entry, ["key", "choice"]) || !isText(entry.key) || entry.key === "" || choices.has(entry.key)) return undefined;
    const choice = toChoice(entry.choice);
    if (!choice) return undefined;
    choices.set(entry.key, choice);
  }
  const edits = toEdits(value.edits);
  return edits ? { choices, edits } : undefined;
}

// Save the kept choices. When nothing is left to keep, remove the stored value. False when the storage refused it.
export function saveImportChoices(storage: ChoiceStorage | null, bundleId: string, environment: EnvironmentName, kept: KeptChoices): boolean {
  if (!storage) return false;
  if (isEmpty(kept)) {
    forgetImportChoices(storage, bundleId, environment);
    return true;
  }
  try {
    storage.setItem(importChoicesStorageKey(bundleId, environment), JSON.stringify(storedValue(bundleId, environment, kept)));
    return true;
  } catch {
    return false;
  }
}

// The kept choices of the bundle and the environment, or undefined when storage has none, cannot be read, or holds a
// value that the parse refuses.
export function loadImportChoices(storage: ChoiceStorage | null, bundleId: string, environment: EnvironmentName): KeptChoices | undefined {
  if (!storage) return undefined;
  let text: string | null;
  try {
    text = storage.getItem(importChoicesStorageKey(bundleId, environment));
  } catch {
    return undefined;
  }
  return text === null ? undefined : parseImportChoices(text, bundleId, environment);
}

// Remove the kept choices of the bundle and the environment. A storage that refuses changes nothing.
export function forgetImportChoices(storage: ChoiceStorage | null, bundleId: string, environment: EnvironmentName): void {
  try {
    storage?.removeItem?.(importChoicesStorageKey(bundleId, environment));
  } catch {
    // Nothing to do: the stored value stays, and the next load checks it again.
  }
}

// The kept choices that still fit the loaded bundle and the target. A choice of a mapping that the bundle no longer has,
// or a choice that the review does not apply (a target item that is gone, a create that the mapping does not allow), is
// dropped. A held template choice needs its held template in the bundle. A risk group choice stays until Assist reads
// the risk groups of an existing target, because the review checks it then.
// An insurer edit needs its insurer mapping or its target insurer. An added insurer takes its current target name.
// Question names that name no target scheme are dropped. questionNamesFit checks the scheme once Assist reads it.
export function fitImportChoices(kept: KeptChoices, mappings: readonly Mapping[], target: MappingTarget): KeptChoices {
  const byKey = new Map(mappings.map((mapping) => [mapping.key, mapping]));
  const choices = new Map<string, MappingChoice>();
  for (const [key, choice] of kept.choices) {
    const mapping = byKey.get(key);
    if (!mapping) continue;
    if (choice.kind === "held") {
      const held = byKey.get(choice.key);
      if (!held || held.idKind !== "template" || !held.held) continue;
    }
    if (mapping.idKind === "risk-group" && !target.riskGroups) {
      choices.set(key, choice);
      continue;
    }
    if (reviewMapping(mapping, choice, target).choice) choices.set(key, choice);
  }
  const insurerKeys = new Set(mappings.filter(({ idKind }) => idKind === "insurer").map(({ key }) => key));
  const edits: ImportEdits = {
    ...kept.edits,
    removedInsurers: kept.edits.removedInsurers.filter((key) => insurerKeys.has(key)),
    addedInsurers: kept.edits.addedInsurers.flatMap((item) => target.insurers.filter(({ id }) => id === item.id).slice(0, 1)),
  };
  return { choices, edits: edits.questionNamesScheme === undefined ? withoutQuestionNames(edits) : edits };
}

// Slice 10 Task 18: the new names of the questions of added pages are for one target scheme too.
function withoutQuestionNames(edits: ImportEdits): ImportEdits {
  if (edits.questionNames === undefined && edits.questionNamesScheme === undefined && edits.pageRenames === undefined) return edits;
  const { questionNames: _names, questionNamesScheme: _scheme, pageRenames: _renames, ...rest } = edits;
  return rest;
}

// Review N1: the edits without the question names when they are of another target scheme than the one that Assist
// read. The same edits when they fit.
export function questionNamesFit(edits: ImportEdits, schemeId: number): ImportEdits {
  return (edits.questionNames !== undefined || edits.pageRenames !== undefined) && edits.questionNamesScheme !== schemeId ? withoutQuestionNames(edits) : edits;
}

// True when the run ended the import: no step failed, is held, or has an unknown outcome, and the import map has every
// batch done. With no map or no batch total, Assist cannot tell, so the import is not complete and the choices stay.
export function importComplete(run: { result: { steps: readonly StepResult[] } }, map: ImportMap | undefined): boolean {
  if (!run.result.steps.every(({ state }) => state === "done" || state === "not run")) return false;
  return map !== undefined && allBatchesDone(map);
}
