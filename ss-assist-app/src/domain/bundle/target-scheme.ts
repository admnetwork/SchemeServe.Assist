import type { RiskGroupRecord } from "../change/insurers";
import type { RatingRead } from "../change/rating-names";
import type { Issue } from "../proposal";
import { parseQuestionSet } from "../question-set/parse";
import { formNames } from "../question-set/names";
import type { QuestionSet } from "../question-set/types";
import { addEntry, emptyImportMap, entryOf, type ImportMap, type ImportMapEntry } from "./import-map";
import type { NeededId } from "./import-plan";
import { mappingKey, type MappingState, type TargetItem } from "./mapping";
import { sourceSchemeId } from "./origin";
import { QUESTION_PARAMETER } from "./question-parameter";
import type { Manifest, SourceId, UnitKind } from "./types";

// The target scheme of an import into an existing scheme, slice 10 Task 4. Plan: docs/specs/doing/slice-10-copy-gaps-
// plan.md, Task 4. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part A, "The target".
// The person picks a scheme of the target environment. Assist reads it: its insurers, its published and saved question
// sets, its risk groups, its rules (list route), its endorsements, and its templates. This module holds the pure parse
// of each read, the mark of the import map, and the question names that a rule tests. It sends no request.
// An import into an existing scheme is a mode of the later-batch path of slice 7 Task 12, not a new pipeline. The
// import map records the source scheme as `matched` with `target: "existing"`. The plan accepts that mark.
// Each target id here comes from a read of the target in this session, never from the bundle.

// A rule of the target scheme, as GET /rules?Schemes={id} gives it. The list route does not mark a deleted condition or
// action (R9), so Task 7 reads by id each target rule that a match names.
export type TargetRule = { id: number; rule: Record<string, unknown> };

// An endorsement of the target scheme: the list item holds the fields of the create body
// (EndorsementsApi/Models/EndorsementLibs.cs:39-58, :124-133).
export type TargetEndorsement = { id: number; identifier: string; insurerId: number; title: string | null; body: string | null; type: string | null };

// A template of the target scheme: the list item gives the id, the name, and the insurer
// (DocumentTemplatesApi/Models/DocumentTemplateListItem.cs:12-16).
export type TargetTemplate = { id: number; name: string | null; insurerId: number };

export type TargetRiskGroup = { id: number; name: string };

// Slice 12 Task 6: a live rating of the target scheme, from GET /ratings/{id}. A post deletes the newest live rating of
// the same scheme, insurer, and risk group, of any record type (spec, Core facts 4 and 5). The newest rating has the
// highest id: the query orders by RateTableCollectionId (RatingsApi/DAL/RatingsDb.cs:341-345), which is the rating id
// (RatingsApi/BLL/RatingTranslationService.cs:37).
export type TargetRating = { id: number; insurerId: number; riskGroupId: number; recordType: string };

// The live ratings of the target scheme, or the reason that Assist could not read them. A failed read does not fail the
// read of the scheme, because the import plan makes no rating write. The plan shows it as a warning.
// read: the content of a rating, when a read that needs it could parse it.
export type LiveContent = TargetRating & { read?: RatingRead };
export type TargetRatingsRead = { ok: true; list: LiveContent[] } | { ok: false; reason: string };

export type TargetScheme = {
  schemeId: number;
  name: string;
  // The target insurer ids of the scheme (GET /schemes/{id}). Part A adds no insurer to it (R12).
  insurers: number[];
  // The form names of the published set, or null when the scheme has no published set: Core answers 404
  // (QuestionSetsApi/Controllers/QuestionSetsController.cs:39-54). The check of the question names uses this set
  // (Nic, 2026-12-03).
  published: string[] | null;
  // The form names of the saved set, or null when the scheme has none. Task 5 warns when a tested name is in one set
  // and not in the other.
  saved: string[] | null;
  // Slice 12 Task 6: the names that a rating post accepts as a question reference, from the saved set (ratingNamesOf).
  // Null when the scheme has no saved set.
  ratingNames: string[] | null;
  riskGroups: TargetRiskGroup[];
  rules: TargetRule[];
  endorsements: TargetEndorsement[];
  templates: TargetTemplate[];
  // Slice 12 Task 6: the live ratings of the scheme.
  ratings: TargetRatingsRead;
  // Slice 10 Task 18: the saved and the published set as Core gave them, null when the scheme has no such set. The import
  // adds pages to the saved set (add-pages.ts). Optional, so that a read without them keeps the behaviour of Task 4: no
  // page is added. The sets are scheme configuration. They stay in React state and never go to browser storage.
  sets?: { saved: unknown; published: unknown };
};

// Fixed text from code. No text comes from a record or a model.
export const TARGET_TEXT = {
  notRead: (id: number) =>
    `The import map names scheme ${id} as the existing target of this bundle. Assist has not read it on the target yet. Assist needs its insurers and its question set before it can check the units.`,
  otherTarget: (id: number) =>
    `The import map names scheme ${id} as the existing target of this bundle. Pick scheme ${id}, or start a new import map under Import map.`,
  createdTarget: (id: number) =>
    `The import map names scheme ${id}, which an earlier run of this bundle created. A later batch adds to that scheme. Choose A new scheme, or start a new import map under Import map.`,
  mapChanged:
    "The import map names another scheme as the target of this bundle. Assist did not start and wrote nothing. Build the proposal again with the import map in this browser, or start a new import map.",
  notSchemeInsurer: (id: number) => `This insurer is not an insurer of scheme ${id}. Map it to an insurer of the scheme, or leave out each unit that needs it.`,
  ruleInsurerOff: (label: string, insurerId: number, schemeId: number) =>
    `Assist did not create ${label}: its insurer ${insurerId} is not an insurer of scheme ${schemeId}, and Part A adds no insurer to an existing scheme. Map the insurer to an insurer of the scheme, or leave out the rule. Assist created no later rule of this step.`,
  notInPublished: "The published question set of the target scheme has no question of this name. Map it to a question of the published set under Question names, or leave out each rule that tests it.",
  // Slice 12 Task 6, review C1.
  otherAccount: (id: number) =>
    `Scheme ${id} does not belong to the account of this session, or Assist cannot tell its account. SchemeServe lists the ratings only of the schemes of your account, so Assist cannot see the live ratings of this scheme.`,
  sharedScheme: (id: number) =>
    `Scheme ${id} is shared to the account of this session. SchemeServe lists the ratings only of the schemes of your account, so Assist cannot be sure that it sees each live rating of this scheme.`,
  riskGroupNotMapped: (name: string) =>
    `Needs risk group ${name}. Assist has not read the risk groups of the target scheme. The import leaves out this unit.`,
} as const;

const SCHEME_KIND = "scheme";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function textOrNull(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  return typeof value === "string" ? value : undefined;
}

// True for the scheme entry of an import into an existing scheme.
export function isExistingTarget(entry: ImportMapEntry | undefined): boolean {
  return entry !== undefined && entry.idKind === SCHEME_KIND && entry.how === "matched" && entry.target === "existing";
}

// The map entry of the source scheme for the existing scheme that the person picked.
export function existingTargetEntry(manifest: Manifest, scheme: { schemeId: number; name: string }): ImportMapEntry {
  return { key: mappingKey("scheme", sourceSchemeId(manifest)), idKind: "scheme", sourceId: sourceSchemeId(manifest), name: scheme.name, targetId: scheme.schemeId, how: "matched", target: "existing" };
}

// The existing target that the import map records for the bundle, if any. The panel fixes the choice to it, so that a
// later batch adds to the same scheme.
export function existingTargetOf(manifest: Manifest, map: ImportMap | undefined): ImportMapEntry | undefined {
  if (!map || map.bundleId !== manifest.bundleId) return undefined;
  const entry = entryOf(map, mappingKey("scheme", sourceSchemeId(manifest)));
  return isExistingTarget(entry) ? entry : undefined;
}

// The map with the existing-target entry, for the run (import-steps.ts). The same entry keeps the map. Undefined when
// the map names another scheme for the source scheme, or the same scheme without the mark.
export function withExistingTarget(map: ImportMap, manifest: Manifest, scheme: { schemeId: number; name: string }): ImportMap | undefined {
  const entry = existingTargetEntry(manifest, scheme);
  const found = entryOf(map, entry.key);
  if (found) return isExistingTarget(found) && found.targetId === scheme.schemeId ? map : undefined;
  return addEntry(map, entry);
}

// The target of a plan:
// - `map`: the map that the plan reads, with the existing-target entry added when the person picked a scheme and the
//   map has no scheme entry.
// - `existing`: set in existing mode. `read` is false when Assist has not read the scheme of the map.
// - `issue`: a blocking issue, when the map and the pick disagree, or the scheme of the map is not read.
export type TargetMode = { map: ImportMap | undefined; existing?: { schemeId: number; read: boolean }; issue?: Issue };

export function targetMode({ manifest, map, scheme, environment }: { manifest: Manifest; map: ImportMap | undefined; scheme?: TargetScheme; environment: ImportMap["environment"] }): TargetMode {
  const entry = map ? entryOf(map, mappingKey("scheme", sourceSchemeId(manifest))) : undefined;
  if (entry && isExistingTarget(entry)) {
    const existing = { schemeId: entry.targetId, read: scheme !== undefined && scheme.schemeId === entry.targetId };
    if (!scheme) return { map, existing, issue: { id: "import:target-read", title: "The existing target scheme", reason: TARGET_TEXT.notRead(entry.targetId), blocking: true } };
    if (scheme.schemeId !== entry.targetId) return { map, existing, issue: { id: "import:target-scheme", title: "The target scheme of the import map", reason: TARGET_TEXT.otherTarget(entry.targetId), blocking: true } };
    return { map, existing };
  }
  if (!scheme) return { map };
  if (entry) {
    const reason = entry.how === "created" ? TARGET_TEXT.createdTarget(entry.targetId) : TARGET_TEXT.otherTarget(entry.targetId);
    return { map, issue: { id: "import:target-scheme", title: "The target scheme of the import map", reason, blocking: true } };
  }
  const base = map ?? emptyImportMap(manifest.bundleId, environment);
  return { map: addEntry(base, existingTargetEntry(manifest, scheme)), existing: { schemeId: scheme.schemeId, read: true } };
}

// The name and the insurers of the scheme record (GET /schemes/{id}). Insurers is a list of insurer ids
// (SchemesApi/Models/Schemes/Scheme.cs:104). A record of another scheme than the one asked for is refused.
// Slice 12 Task 6, review C1: the record also gives the owner account, MasterAccountId (Scheme.cs:148, set from the
// account of the scheme in SchemesApi/BLL/SchemeTranslationService.cs:26), and SharedToMasterAccountId (Scheme.cs:149).
// Each is null when the record has no valid id. IsSharedScheme is not kept: it is a column of the scheme
// (SchemesApi/DAL/SchemesDb.cs:179, :230), so the owner of a scheme that it shares out also sees it true.
export type SchemeRecord = { name: string; insurers: number[]; masterAccountId: number | null; sharedToMasterAccountId: number | null };

export function schemeRecordOf(data: unknown, schemeId: number): SchemeRecord | undefined {
  if (!isObject(data) || data.schemeId !== schemeId || typeof data.name !== "string" || !Array.isArray(data.insurers)) return undefined;
  if (!data.insurers.every(isId)) return undefined;
  return {
    name: data.name,
    insurers: [...(data.insurers as number[])],
    masterAccountId: isId(data.masterAccountId) ? data.masterAccountId : null,
    sharedToMasterAccountId: isId(data.sharedToMasterAccountId) ? data.sharedToMasterAccountId : null,
  };
}

// The reason that Assist cannot see the live ratings of the scheme, or undefined when it can. GET /ratings lists only
// the schemes of the master account of the user (RatingsApi/DAL/RatingsDb.cs:92). So the list of a scheme of another
// account is empty. But POST /ratings does not refuse that scheme (RatingsApi/BLL/RatingsService.cs:65), and it deletes
// the newest live rating of the group (RatingsService.cs:55-58). So an empty list counts only when the account of the
// session owns the scheme. The list of the owner is complete, also for a scheme that it shares out. A missing account
// on either side fails closed. A scheme that is shared to the account of the session also fails closed.
export function ratingsAccountReason(record: SchemeRecord, accountId: number | undefined, schemeId: number): string | undefined {
  if (accountId === undefined || record.masterAccountId === null || record.masterAccountId !== accountId) return TARGET_TEXT.otherAccount(schemeId);
  return record.sharedToMasterAccountId === accountId ? TARGET_TEXT.sharedScheme(schemeId) : undefined;
}

// The form names of a question set, as the export reads them for the missing-question signal (scheme.ts, formNames).
// Undefined when the set does not parse.
export function questionNamesOf(data: unknown): string[] | undefined {
  return setNamesOf(data)?.names;
}

// Slice 12 Task 6: the form names of a question set, and the names that a rating post accepts in it (ratingNamesOf),
// from one parse. Undefined when the set does not parse. Slice 12 Task 9: also each risk group with an id and a name.
export function setNamesOf(data: unknown): { names: string[]; ratingNames: string[]; riskGroups: { id: number; name: string }[] } | undefined {
  const parsed = parseQuestionSet(data);
  if (!parsed.ok) return undefined;
  const riskGroups = parsed.set.riskGroups.flatMap(({ id, name }) => (name === null ? [] : [{ id: id ?? 0, name }]));
  return { names: [...formNames(parsed.set)], ratingNames: ratingNamesOf(parsed.set), riskGroups };
}

// The names that a rating post accepts as a question reference, from the last saved set (RatingsApi/BLL/
// RatingsService.cs:83-119): each question form name, and "<question>_<name>" for each column, charge, and modifier of
// the question. For each risk group of the set: its rate names Basic_<id>, Net_<id>, Commission_<id>, and
// CommissionFromInsurer_<id>, and the form name of each of its modifiers. The order is Core's order. Core leaves out a
// risk group id of 0 from the JSON (QuestionSetsApi/Models/QuestionSets/RiskGroup.cs:15-16), so a missing id is 0. A
// generated composite name is not here: the post does not accept it. Core joins the names with string interpolation,
// so a null form name gives an empty part, such as "_Code" or "Town_" (RatingsService.cs:90-105). A null name alone
// matches no parameter, so it adds no name.
export function ratingNamesOf(set: QuestionSet): string[] {
  const names: string[] = [];
  for (const page of set.questionPages) {
    for (const question of page.questions) {
      if (question.formName !== null) names.push(question.formName);
      for (const item of [...question.columns, ...question.charges, ...question.modifiers]) {
        names.push(`${question.formName ?? ""}_${item.formName ?? ""}`);
      }
    }
  }
  for (const group of set.riskGroups) {
    const id = group.id ?? 0;
    names.push(`Basic_${id}`, `Net_${id}`, `Commission_${id}`, `CommissionFromInsurer_${id}`);
    for (const modifier of group.modifiers) if (modifier.formName !== null) names.push(modifier.formName);
  }
  return names;
}

// The live rating of a read of GET /ratings/{id}, when it has the id that Assist asked for and the scheme. Undefined
// for another form. The rating read is in RatingsApi/Models/Rating.cs:15-19, :37-47.
// GET /ratings/{id} also gives a deleted rating (RA/Models/Rating.cs:62). It is not live.
export const isDeletedRating = (data: unknown): boolean => isObject(data) && typeof data.deletedById === "number" && data.deletedById > 0;

export function targetRatingOf(data: unknown, ratingId: number, schemeId: number): TargetRating | undefined {
  if (!isObject(data) || data.ratingId !== ratingId || data.schemeId !== schemeId) return undefined;
  const { insurerId, riskGroupId, recordType } = data;
  if (!isInteger(insurerId) || !isInteger(riskGroupId) || typeof recordType !== "string") return undefined;
  return { id: ratingId, insurerId, riskGroupId, recordType };
}

// Each rule of the list with its id. One rule with no id refuses the whole list, so that no rule is dropped silently.
export function targetRulesOf(data: unknown): TargetRule[] | undefined {
  if (!Array.isArray(data)) return undefined;
  const list: TargetRule[] = [];
  for (const rule of data) {
    if (!isObject(rule) || !isId(rule.ruleId)) return undefined;
    list.push({ id: rule.ruleId, rule });
  }
  return list;
}

// The endorsements of the scheme. One item without its id, identifier, or insurer refuses the whole list.
export function targetEndorsementsOf(items: readonly unknown[]): TargetEndorsement[] | undefined {
  const list: TargetEndorsement[] = [];
  for (const item of items) {
    if (!isObject(item) || !isId(item.endorsementLibId) || typeof item.identifier !== "string" || !isInteger(item.insurerId)) return undefined;
    const title = textOrNull(item.title);
    const body = textOrNull(item.body);
    const type = textOrNull(item.type);
    if (title === undefined || body === undefined || type === undefined) return undefined;
    list.push({ id: item.endorsementLibId, identifier: item.identifier, insurerId: item.insurerId, title, body, type });
  }
  return list;
}

export function targetTemplatesOf(items: readonly { documentTemplateId: number; name: string | null; insurerId: number }[]): TargetTemplate[] {
  return items.map(({ documentTemplateId, name, insurerId }) => ({ id: documentTemplateId, name, insurerId }));
}

export function riskGroupsOf(records: readonly RiskGroupRecord[]): TargetRiskGroup[] {
  return records.map(({ riskGroupId, name }) => ({ id: riskGroupId, name }));
}

export { QUESTION_PARAMETER };

// The question names that a rule body of the bundle tests, from the QuestionName parameters of its conditions and
// actions, once each, in order. It is the reader of slice 7 (import-plan.ts), and reads the same parameters as
// ruleQuestionNames in historic.ts. Task 5 rewrites a mapped name in these parameters only.
export function testedQuestionNames(body: unknown): string[] {
  const names = new Set<string>();
  if (!isObject(body)) return [];
  for (const list of [body.conditions, body.actions]) {
    if (!Array.isArray(list)) continue;
    for (const part of list) {
      const parameters = isObject(part) && Array.isArray(part.parameters) ? part.parameters : [];
      for (const parameter of parameters) {
        if (isObject(parameter) && typeof parameter.name === "string" && QUESTION_PARAMETER.test(parameter.name) && typeof parameter.value === "string" && parameter.value !== "") {
          names.add(parameter.value);
        }
      }
    }
  }
  return [...names];
}

// The tested names that the published set of the target does not have. With no published set, every tested name.
export function missingQuestionNames(body: unknown, published: readonly string[] | null): string[] {
  const names = new Set(published ?? []);
  return testedQuestionNames(body).filter((name) => !names.has(name));
}

// What existingNeedsOf needs from the plan: the target scheme, and the mapping of each key.
export type ExistingNeedsInput = {
  schemeId: number;
  schemeInsurers: readonly number[];
  published: readonly string[] | null;
  // Slice 10 Task 5: the source names that the person mapped to a question of the published set (question-map.ts).
  questionTargets?: Readonly<Record<string, string>>;
  // The target id of an insurer key: from the import map, else from a matched mapping. 0 is any insurer.
  insurerTarget: (key: string) => number | undefined;
  // The mapping of a key, with the name from the import map when the review has none.
  mappingOf: (key: string) => { sourceId: SourceId | null; name: string; state: MappingState; target?: TargetItem } | undefined;
};

export type ExistingNeedsUnit = { kind: UnitKind | string; insurers: readonly string[]; otherInsurers: readonly { key: string }[] };

// The needs that an import into an existing scheme adds to a unit. Each blocks the unit:
// - A rule's insurer that is not an insurer of the target scheme, or 0 (spec Part A, "Insurers", point 1). An endorsement
//   or a template is not checked: Core does not ask that its insurer is on the scheme. The endorsement create inserts
//   the input (EndorsementsApi/BLL/EndorsementLibsService.cs:21-24), and the template create checks
//   Insurers_PermittedAsync only (DocumentTemplatesApi/BLL/DocumentTemplateService.cs:47-50).
// - A question name that a rule tests and that the published set of the target does not have, until the person maps it
//   (Task 5).
// A risk group is not here: the mapping review maps it to a risk group of the target scheme (Task 6, risk-group-map.ts).
export function existingNeedsOf(unit: ExistingNeedsUnit, body: unknown, input: ExistingNeedsInput): NeededId[] {
  if (unit.kind !== "rule") return [];
  const list: NeededId[] = [];
  for (const key of new Set([...unit.insurers, ...unit.otherInsurers.map((item) => item.key)])) {
    const id = input.insurerTarget(key);
    if (id === 0 || (id !== undefined && input.schemeInsurers.includes(id))) continue;
    const mapping = input.mappingOf(key);
    const [, , sourceId] = JSON.parse(key) as [string, string, SourceId | null];
    list.push({
      key,
      idKind: "insurer",
      sourceId: mapping?.sourceId ?? sourceId,
      name: mapping?.name ?? "",
      state: mapping?.state ?? "missing",
      ...(mapping?.target ? { target: mapping.target } : {}),
      open: true,
      reason: TARGET_TEXT.notSchemeInsurer(input.schemeId),
    });
  }
  for (const name of missingQuestionNames(body, input.published)) {
    if (input.questionTargets && Object.hasOwn(input.questionTargets, name)) continue;
    list.push({ key: mappingKey("question", null, name), idKind: "question", sourceId: null, name, state: "missing", open: true, reason: TARGET_TEXT.notInPublished });
  }
  return list;
}
