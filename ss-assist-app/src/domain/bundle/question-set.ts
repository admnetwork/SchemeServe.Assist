import { parseQuestionSet } from "../question-set/parse";
import { cutQuestionSet, leftOutById, LOST_TEXT, riskGroupNamesOf } from "./cut";
import { buildManifest, type BuildManifestResult } from "./manifest";
import type {
  BundleProblem,
  CutItem,
  BundleRecord,
  BundleScheme,
  BundleSource,
  IdKind,
  Reference,
  ReferenceKind,
  SourceId,
  SourceIdSlot,
  Unmoved,
} from "./types";

// The export of a whole question set as one batch. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 2.
// The batch holds the set as Core returned it, less the fields that Core sets. Each source id stays in an id slot.
// Source: ../SchemeServe.Core at e4dafc793. QSA is SchemeServe.QuestionSetsApi. SER is
// QSA/BLL/QuestionSetSerializerService.cs.
//
// Units: one "question-set" unit, with the scheme id as its source id, holds every top-level field except the pages.
// Then one "page" unit for each page, by its page id, in the order of the set.
//
// The fields that Core sets, which the bodies leave out:
// - schemeId, questionSetId, and masterAccountId. The read sets them (SER:128-130). They are on QuestionSet only, not
//   on the save body QuestionSetInput (QSA/Models/QuestionSets/QuestionSet.cs:12-18, QuestionSetInput.cs:8-23).
//   masterAccountId is an account, so the bundle keeps no slot for it.
// - riskGroups[].id. The read sets it from the scheme's risk group record with the same name (SER:146-178), and the
//   save writes it into the file (SER:1331-1334). A save on the target gives the target id. Import reads it back by name.
// - questions[].riskGroupId and questions[].questionId. The read never sets them (SER:663, QSA/Models/QuestionSets/
//   Question.cs:180-181, :213-214). A set from another client can hold them.
// Each of these ids, except masterAccountId, keeps a slot whose path names the field that the body no longer holds.
//
// The ids that stay in the body, each with a slot:
// - riskGroups[].defaultInsurer and riskGroups[].modifiers[].insurerValues[].insurerId: an insurer, when above 0.
//   The fields are QSA/Models/QuestionSets/RiskGroup.cs:20 and RiskGroupModifier.cs:44-45, where Core allows 0
//   (Range(0, int.MaxValue)). 0 gets no slot, because 0 means any insurer and stays 0. That is the convention of the
//   plan ("Id switching, for every task"). No Core code found proves it.
// - fileLookup of a question or a column that holds only digits: a lookup id. The read removes the prefix
//   DATALOOKUP_ID_ (SER:694-704, :807-817).
// - privacyDocumentTemplateId, termsConditionsTemplateId, and downloadDocumentTemplateId that hold only digits: a
//   template id. The read copies these fields without change (SER:634-635, :668-671).
// - In any text: Commission_<n> and CommissionFromInsurer_<n> are risk groups (see TOKENS).
// - In any text: DOCUMENTTEMPLATE_ID_<n> is a template. Core code does not build this form. The spec names it
//   ("The bundle", and the plan's "Id switching" table), the experiment's docs/scheme-copy.md uses it, and the
//   template fields of a Core test file hold it (SchemeServe.QuestionSetsApi.Tests/QuestionSetTranslationTests.cs:116).
//   DATALOOKUP_ID_<n> in any case is a lookup (SER:421-442), and RISKGROUP_ID_<n> is a risk group (the commission
//   question names of publish, QSA/DAL/QuestionSetsData.cs:498-500). Each slot has the token as `match` and its offset.
// No other number is an id. A number that only looks like an id, such as "13,3" in a test value, gets no slot.

export const QUESTION_SET_BATCH = "question-set-1.json";

export const UNMOVED_TEXT = {
  noPageId: "The page has no page id, so the bundle cannot name it.",
  samePageId: "An earlier page has the same page id, so the bundle cannot name it.",
  ...LOST_TEXT,
} as const;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

// The id in a run of digits. A run too long for a safe number stays as text.
export function idOf(digits: string): SourceId {
  const value = Number(digits);
  return Number.isSafeInteger(value) ? value : digits;
}

const TEMPLATE_FIELDS: ReadonlySet<string> = new Set(["privacyDocumentTemplateId", "termsConditionsTemplateId", "downloadDocumentTemplateId"]);
// The template fields of a question, for the read-back check of the import, Task 11.
export const SET_TEMPLATE_FIELDS = TEMPLATE_FIELDS;
export const DIGITS = /^[0-9]+$/;

// The tokens that name an id inside text. Each pattern must have the global flag and one group for the digits.
// The tokens that name an id inside text in every case. Each pattern must have the global flag and one group for the digits.
const TOKENS: readonly { idKind: IdKind; pattern: RegExp }[] = [
  { idKind: "template", pattern: /DOCUMENTTEMPLATE_ID_([0-9]+)/g },
  { idKind: "lookup", pattern: /DATALOOKUP_ID_([0-9]+)/gi },
  { idKind: "risk-group", pattern: /RISKGROUP_ID_([0-9]+)/g },
];

// Commission_<n> and CommissionFromInsurer_<n> are the commission question names that Core builds from a risk-group id
// (QSA/DAL/QuestionSetsData.cs:777, :813). A rule names them in QuestionName and in formulas, such as
// CommissionFromInsurer_<n>_Rate (src/domain/rule-test/actions.ts). The name must stand alone: no letter, digit, or "_"
// just before "Commission", and no letter or digit just after the number, so "_Rate" may follow. So the reserved
// TotalCommission_1, Broker_Commission_1, and Commission_12abc are not claimed. The match is case-sensitive, as Core
// builds the names. The number must also be a risk-group id of the source set. Otherwise it only looks like an id.
const COMMISSION = /(?<![A-Za-z0-9_])Commission(?:FromInsurer)?_([0-9]+)(?![0-9A-Za-z])/g;

// The risk-group ids of a set as Core returned it: each riskGroups[].id that is a whole number above 0.
export function riskGroupIdsOf(set: unknown): Set<SourceId> {
  const ids = new Set<SourceId>();
  const groups = isObject(set) && Array.isArray(set.riskGroups) ? set.riskGroups : [];
  for (const group of groups) if (isObject(group) && isPositiveInteger(group.id)) ids.add(group.id);
  return ids;
}

// The slots of one string at path. key is the field name of the string, or undefined for an array item.
// riskGroupIds holds the risk-group ids of the source set, for the commission names.
function textSlots(path: string, key: string | undefined, text: string, riskGroupIds: ReadonlySet<SourceId>): SourceIdSlot[] {
  if (DIGITS.test(text)) {
    if (key === "fileLookup") return [{ path, idKind: "lookup", sourceId: idOf(text), match: text, at: 0 }];
    if (key !== undefined && TEMPLATE_FIELDS.has(key)) return [{ path, idKind: "template", sourceId: idOf(text), match: text, at: 0 }];
    return [];
  }
  return tokenSlots(path, text, riskGroupIds);
}

// The slots of each id token in one string, in the order of their offsets: DOCUMENTTEMPLATE_ID_<n>,
// DATALOOKUP_ID_<n>, RISKGROUP_ID_<n>, and a commission name whose number is in riskGroupIds. With no riskGroupIds, no
// commission name is claimed. The rule export uses the same tokens.
export function tokenSlots(path: string, text: string, riskGroupIds: ReadonlySet<SourceId> = new Set()): SourceIdSlot[] {
  const slots: SourceIdSlot[] = [];
  for (const { idKind, pattern } of TOKENS) {
    for (const found of text.matchAll(pattern)) {
      slots.push({ path, idKind, sourceId: idOf(found[1]), match: found[0], at: found.index });
    }
  }
  for (const found of text.matchAll(COMMISSION)) {
    const sourceId = idOf(found[1]);
    if (riskGroupIds.has(sourceId)) slots.push({ path, idKind: "risk-group", sourceId, match: found[0], at: found.index });
  }
  return slots.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
}

// The rule for one field of an object: drop it with no slot, or strip it into a slot of the given kind.
type FieldRule = { drop: true } | { strip: IdKind };

// The rule for each field that Core sets, by the place of its object: the set, a risk group, or a question.
const SET_FIELDS: Readonly<Record<string, FieldRule>> = {
  schemeId: { strip: "scheme" },
  questionSetId: { strip: "question-set" },
  masterAccountId: { drop: true },
};
const RISK_GROUP_FIELDS: Readonly<Record<string, FieldRule>> = { id: { strip: "risk-group" } };
const QUESTION_FIELDS: Readonly<Record<string, FieldRule>> = { riskGroupId: { strip: "risk-group" }, questionId: { strip: "question" } };

// The place of an object in the set, so that a field rule applies only where Core has that field.
type Place = "set" | "risk-group" | "question" | "modifier" | "insurer-value" | "other";

function placeOf(parent: Place, key: string | undefined, inArray: boolean): Place {
  if (!inArray) return "other";
  if (parent === "set" && key === "riskGroups") return "risk-group";
  if ((parent === "other" || parent === "set") && key === "questions") return "question";
  if (parent === "risk-group" && key === "modifiers") return "modifier";
  if (parent === "modifier" && key === "insurerValues") return "insurer-value";
  return "other";
}

function rulesOf(place: Place): Readonly<Record<string, FieldRule>> {
  if (place === "set") return SET_FIELDS;
  if (place === "risk-group") return RISK_GROUP_FIELDS;
  if (place === "question") return QUESTION_FIELDS;
  return {};
}

// A number in the body that is an insurer id: the default insurer of a risk group, or the insurer of an insurer value.
function isInsurerField(place: Place, key: string): boolean {
  return (place === "risk-group" && key === "defaultInsurer") || (place === "insurer-value" && key === "insurerId");
}

function join(path: string, part: string | number): string {
  return path === "" ? String(part) : `${path}.${part}`;
}

type Walk = { slots: SourceIdSlot[]; riskGroupIds: ReadonlySet<SourceId> };

// Copy the value without the fields that Core sets, and add a slot for each id. The walk keeps the key order.
function walk(value: unknown, path: string, key: string | undefined, place: Place, state: Walk): unknown {
  if (typeof value === "string") {
    state.slots.push(...textSlots(path, key, value, state.riskGroupIds));
    return value;
  }
  if (Array.isArray(value)) {
    const inner = placeOf(place, key, true);
    return value.map((item, index) => walk(item, join(path, index), undefined, inner, state));
  }
  if (!isObject(value)) return value;
  const rules = rulesOf(place);
  const copy: Json = {};
  for (const [field, inner] of Object.entries(value)) {
    const fieldPath = join(path, field);
    const rule = rules[field];
    if (rule) {
      if ("strip" in rule) {
        const name = place === "risk-group" && typeof value.name === "string" ? value.name : undefined;
        if (isPositiveInteger(inner) || (typeof inner === "string" && inner !== "")) {
          state.slots.push({ path: fieldPath, idKind: rule.strip, sourceId: inner, ...(name === undefined ? {} : { name }) });
        }
      }
      continue;
    }
    if (isInsurerField(place, field)) {
      if (isPositiveInteger(inner)) state.slots.push({ path: fieldPath, idKind: "insurer", sourceId: inner });
      copy[field] = inner;
      continue;
    }
    // An object inside an object keeps the place "other", except a list, which placeOf names.
    copy[field] = Array.isArray(inner) ? walk(inner, fieldPath, field, place, state) : walk(inner, fieldPath, field, "other", state);
  }
  return copy;
}

function recordOf(unit: BundleRecord["unit"], value: Json, place: Place, riskGroupIds: ReadonlySet<SourceId>): BundleRecord {
  const state: Walk = { slots: [], riskGroupIds };
  const body = walk(value, "", undefined, place, state);
  return { unit, sourceIds: state.slots, body };
}

export type QuestionSetRecords = { records: BundleRecord[]; unmoved: Unmoved[] };

// The records of a whole set: the question-set unit first, then one page unit for each page that has its own page id.
// A page with no page id, or with the id of an earlier page, goes in `unmoved` by its position, from 0.
// riskGroupIds holds the risk-group ids of the whole source set, for the commission names. A cut set can leave out a
// risk group that a main page still names, so the caller gives the ids of the set before the cut. With no ids, the ids
// of this set apply.
export function questionSetRecords(set: Json, riskGroupIds: ReadonlySet<SourceId> = riskGroupIdsOf(set)): QuestionSetRecords {
  const schemeId = isPositiveInteger(set.schemeId) ? set.schemeId : 0;
  const settings: Json = {};
  for (const [field, value] of Object.entries(set)) if (field !== "questionPages") settings[field] = value;
  const records: BundleRecord[] = [recordOf({ kind: "question-set", sourceId: schemeId }, settings, "set", riskGroupIds)];
  const unmoved: Unmoved[] = [];
  const seen = new Set<string>();
  const pages = Array.isArray(set.questionPages) ? set.questionPages : [];
  pages.forEach((page, index) => {
    const id = isObject(page) ? page.questionPageId : undefined;
    if (typeof id !== "string" || id === "" || !isObject(page)) {
      unmoved.push({ kind: "page", sourceId: index, reason: UNMOVED_TEXT.noPageId });
      return;
    }
    if (seen.has(id)) {
      unmoved.push({ kind: "page", sourceId: index, name: id, reason: UNMOVED_TEXT.samePageId });
      return;
    }
    seen.add(id);
    // The questions of a page are at "questions", so the page itself has the place "other".
    records.push(recordOf({ kind: "page", sourceId: id }, page, "other", riskGroupIds));
  });
  return { records, unmoved };
}

// The id slots of a whole set: the settings and every page, also a page with no page id or with the id of an earlier
// page. The walk is the walk of questionSetRecords, so the two give the same slots for a page that both hold. Slice 7
// Task 20: the Lookups card of the open scheme lists the lookups of every page, not only of the pages that export names.
export function questionSetSlots(set: Json, riskGroupIds: ReadonlySet<SourceId> = riskGroupIdsOf(set)): SourceIdSlot[] {
  const schemeId = isPositiveInteger(set.schemeId) ? set.schemeId : 0;
  const settings: Json = {};
  for (const [field, value] of Object.entries(set)) if (field !== "questionPages") settings[field] = value;
  const slots = [...recordOf({ kind: "question-set", sourceId: schemeId }, settings, "set", riskGroupIds).sourceIds];
  const pages = Array.isArray(set.questionPages) ? set.questionPages : [];
  pages.forEach((page, index) => {
    if (isObject(page)) slots.push(...recordOf({ kind: "page", sourceId: index }, page, "other", riskGroupIds).sourceIds);
  });
  return slots;
}

// The kinds of id that import maps on the target as a reference.
const REFERENCE_OF: Partial<Record<IdKind, ReferenceKind>> = {
  insurer: "insurer",
  lookup: "lookup",
  template: "template",
  "risk-group": "risk-group",
};

// One reference for each item that a slot names, in the order of the slots. Risk groups are held when the set has
// a risk group with that id. Insurers are held when the manifest lists them. Lookups and templates are not held:
// this export holds the question set only. A name that the export did not read is "".
// `leftOut` holds the risk groups that a cut leaves out. A slot of one of them gets its name. Then each left-out risk
// group that a held page names by name, and that no slot named, follows as not held.
export function questionSetReferences(records: readonly BundleRecord[], scheme: BundleScheme, leftOut: readonly CutItem[] = []): Reference[] {
  const riskGroupNames = new Map<SourceId, string>();
  for (const { sourceIds } of records) {
    for (const slot of sourceIds) if (slot.idKind === "risk-group" && slot.name !== undefined) riskGroupNames.set(slot.sourceId, slot.name);
  }
  const leftOutNames = leftOutById(leftOut);
  const insurerNames = new Map<SourceId, string>(scheme.insurers.map((insurer) => [insurer.sourceId, insurer.name]));
  const seen = new Set<string>();
  const references: Reference[] = [];
  const add = (reference: Reference) => {
    const key = JSON.stringify([reference.kind, typeof reference.sourceId, reference.sourceId]);
    if (seen.has(key)) return;
    seen.add(key);
    references.push(reference);
  };
  for (const { sourceIds } of records) {
    for (const slot of sourceIds) {
      const kind = REFERENCE_OF[slot.idKind];
      if (kind === undefined) continue;
      if (kind === "risk-group") {
        const name = riskGroupNames.get(slot.sourceId);
        add({ kind, sourceId: slot.sourceId, name: name ?? leftOutNames.get(slot.sourceId) ?? "", held: name !== undefined });
      } else if (kind === "insurer") {
        const name = insurerNames.get(slot.sourceId);
        add({ kind, sourceId: slot.sourceId, name: name ?? "", held: name !== undefined });
      } else {
        add({ kind, sourceId: slot.sourceId, name: "", held: false });
      }
    }
  }
  const named = new Set(records.filter(({ unit }) => unit.kind === "page").flatMap(({ body }) => riskGroupNamesOf(body)));
  for (const { sourceId, name } of leftOut) {
    if (named.has(name) && !references.some((reference) => reference.kind === "risk-group" && reference.name === name)) {
      add({ kind: "risk-group", sourceId, name, held: false });
    }
  }
  return references;
}

export type QuestionSetBundleInput = {
  bundleId: string;
  source: BundleSource;
  scheme: BundleScheme;
  // The set as Core returned it.
  set: unknown;
  // The names of the risk groups that the person chose. None, or no field, means the whole set.
  riskGroups?: readonly string[];
};

// A refusal before the manifest: a set that does not parse, or a set with no risk groups. Core gives the risk groups
// only to a master user of the owning account (SER:144-153), and a save needs at least one (QuestionSetInput.cs:22-23).
export type QuestionSetBundleResult =
  | Extract<BuildManifestResult, { ok: true }>
  | { ok: false; reason: "set-unreadable" | "no-risk-groups" | "unknown-risk-group" | "bundle-problems"; problems: BundleProblem[] };

// Build the bundle of a question set, whole or cut by risk group: the manifest and one batch. It runs the same checks
// as buildManifest, so a text id slot that does not fit its body refuses the export before any file is made.
// A risk group that is not a choice of the set, such as Main, refuses the export.
export async function buildQuestionSetBundle(input: QuestionSetBundleInput): Promise<QuestionSetBundleResult> {
  const parsed = parseQuestionSet(input.set);
  if (!parsed.ok || !isObject(input.set)) return { ok: false, reason: "set-unreadable", problems: [] };
  if (parsed.set.riskGroups.length === 0) return { ok: false, reason: "no-risk-groups", problems: [] };
  const cut = cutQuestionSet(input.set, input.riskGroups ?? []);
  if (!cut.ok) return { ok: false, reason: cut.reason, problems: [] };
  const { records, unmoved } = questionSetRecords(cut.set, riskGroupIdsOf(input.set));
  const result = await buildManifest({
    bundleId: input.bundleId,
    source: input.source,
    scheme: input.scheme,
    cut: { kinds: ["question-set"], riskGroups: cut.cut, insurers: [] },
    batches: [{ file: QUESTION_SET_BATCH, dependsOn: [], records }],
    references: questionSetReferences(records, input.scheme, cut.leftOut),
    unmoved: [...unmoved, ...cut.lost],
  });
  return result.ok ? result : { ok: false, reason: "bundle-problems", problems: result.problems };
}
