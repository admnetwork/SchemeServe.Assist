import type { ReadBackRow } from "../proposal";
import { declaresEqual, type ImportMap } from "./import-map";
import { DIGITS, SET_TEMPLATE_FIELDS } from "./question-set";
import { remapRecord, type RemapBlock, type Resolve } from "./remap";
import type { BundleRecord, IdKind } from "./types";
import type { SourceIdIndex } from "./write-check";

// The save body of the question set and its read-back, slice 7 Task 11. Plan: docs/specs/doing/
// slice-7-scheme-export-import-plan.md, Task 11. Source: ../SchemeServe.Core at e4dafc793. QSA is
// SchemeServe.QuestionSetsApi.
//
// - The save is POST /questionsets/scheme/{id}/ with QuestionSetInput (QSA/Controllers/QuestionSetsController.cs:
//   164-184). It takes questionPages, pageTriggers, and riskGroups only (QSA/Models/QuestionSets/QuestionSetInput.cs:
//   17-23). The read gives more, such as templateXml (QSA/BLL/QuestionSetSerializerService.cs:148), and the export
//   keeps it in the question-set unit. The save body leaves out each other field and its slots, so that no source id in
//   such a field is sent or blocks the save.
// - The save writes the set file and reads it again (QSA/DAL/QuestionSetsData.cs:123-131). It replaces the default set
//   that the scheme create saved (SchemesApi/BLL/SchemesService.cs:41-51).
// - The save creates no risk group record. Publish creates them (QSA/DAL/QuestionSetsData.cs:467-500), and the read
//   gives a risk group the id of the record with the same name (SER:146-178). So the read-back checks the risk groups
//   by name, and the publish step reads their ids.

// The top-level fields of the question-set unit that the save takes. The pages come from the page units.
export const SAVE_FIELDS: readonly string[] = ["pageTriggers", "riskGroups"];

export type SaveBody = { questionPages: unknown[]; pageTriggers?: unknown; riskGroups: unknown[] };

// A block of remapRecord, with the label of the unit.
export type SetBlock = RemapBlock & { label: string };

// The body, and each part of it with its record, so that the write check can check each part against its slots.
export type SaveBodyResult = { ok: true; body: SaveBody; parts: { record: BundleRecord; body: unknown }[] } | { ok: false; blocked: SetBlock[] };

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

// The label of a page for messages: its title, its name, or its page id.
export function pageLabel(page: unknown, fallback = ""): string {
  const value = isObject(page) ? page : {};
  return textOf(value.pageTitle) ?? textOf(value.name) ?? textOf(value.questionPageId) ?? fallback;
}

// The question-set unit with the fields of SAVE_FIELDS only, and the slots of those fields only.
export function saveFieldsOf(settings: BundleRecord): BundleRecord {
  const source = isObject(settings.body) ? settings.body : {};
  const body: Json = {};
  for (const field of SAVE_FIELDS) if (Object.hasOwn(source, field)) body[field] = source[field];
  const sourceIds = settings.sourceIds.filter(({ path }) => SAVE_FIELDS.includes(path.split(".")[0]));
  return { unit: settings.unit, sourceIds, body };
}

// The save body: the save fields of the question-set unit and the pages in their order, each remapped to target ids.
// An id with no target blocks the whole body.
export function questionSetSaveBody(settings: BundleRecord, pages: readonly BundleRecord[], resolve: Resolve): SaveBodyResult {
  const blocked: SetBlock[] = [];
  const parts: { record: BundleRecord; body: unknown }[] = [];
  const reduced = saveFieldsOf(settings);
  for (const [record, label] of [[reduced, "The question-set settings"] as const, ...pages.map((page) => [page, `Page ${pageLabel(page.body, String(page.unit.sourceId))}`] as const)]) {
    const result = remapRecord(record, resolve);
    if (!result.ok) blocked.push(...result.blocked.map((block) => ({ ...block, label })));
    else parts.push({ record, body: result.body });
  }
  if (blocked.length > 0) return { ok: false, blocked };
  const [first, ...rest] = parts;
  const fields = isObject(first.body) ? first.body : {};
  const body: SaveBody = {
    questionPages: rest.map(({ body: page }) => page),
    ...(Object.hasOwn(fields, "pageTriggers") ? { pageTriggers: fields.pageTriggers } : {}),
    riskGroups: Array.isArray(fields.riskGroups) ? fields.riskGroups : [],
  };
  return { ok: true, body, parts };
}

function questionNames(page: unknown): string[] {
  const questions = isObject(page) && Array.isArray(page.questions) ? page.questions : [];
  return questions.flatMap((question) => (isObject(question) && typeof question.name === "string" ? [question.name] : []));
}

// The page of the read that matches a sent page: by its page id when it has one, else by its title and name.
function readPageOf(read: readonly unknown[], sent: unknown): unknown {
  const value = isObject(sent) ? sent : {};
  const id = textOf(value.questionPageId);
  if (id !== undefined) return read.find((page) => isObject(page) && page.questionPageId === id);
  return read.find((page) => isObject(page) && pageLabel(page) === pageLabel(sent));
}

// One condition as text: the action, and each rule with its question, its test, and its value. Core gives the other fields
// of a rule its own values on a read, such as the value type, so they are not compared. An XML attribute also changes a
// line end to a space.
function conditionText(trigger: Json): string {
  const rules = listOf(trigger.rules).map((rule) => `${String(rule.testQuestionName ?? "")} ${String(rule.testType ?? "")} "${String(rule.testValue ?? "").replace(/\s+/g, " ")}"`);
  return `${String(trigger.action ?? "")} when ${rules.join(" and ")}`;
}

function listOf(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

type Condition = { target: string; text: string };

// The conditions of a page that Core keeps: of the page itself, and of its questions and their columns. Core does not
// write a trigger with no rule (SER:1272, :1419), and its read leaves out a trigger whose target is not on the page
// (QSA/Models/SchemeServeObjects/TemplateParser.cs:196-221, :485-509, :559-583). So a missing one of these is no loss.
function conditionsOf(set: Json, page: unknown): Condition[] {
  if (!isObject(page)) return [];
  const targets = new Set<unknown>();
  for (const question of listOf(page.questions)) {
    if (textOf(question.formName) === undefined) continue;
    targets.add(question.formName);
    for (const column of listOf(question.columns)) targets.add(`${String(question.formName)}_${String(column.formName ?? "")}`);
  }
  const id = textOf(page.questionPageId);
  const own = listOf(set.pageTriggers).filter((trigger) => id !== undefined && trigger.pageName === id).map((trigger) => ({ trigger, target: "" }));
  const ofQuestions = listOf(page.questionTriggers).filter((trigger) => targets.has(trigger.targetQuestion)).map((trigger) => ({ trigger, target: String(trigger.targetQuestion) }));
  return [...own, ...ofQuestions].filter(({ trigger }) => listOf(trigger.rules).length > 0).map(({ trigger, target }) => ({ target, text: conditionText(trigger) }));
}

export type SetCheck = { rows: ReadBackRow[]; missing: string[] };

// The read-back of a saved or a published set against the save body: each page with each of its questions, by name,
// and each risk group, by name. The read keeps every question of a page, so a missing question is a difference. It also
// compares the conditions of the page and its questions, in any order: a lost one changes what a quote asks. Other
// fields are not compared here: Core changes some of them on a save (src/domain/change/read-back.ts).
export function checkSet(sent: SaveBody, read: unknown, label = "Question set"): SetCheck {
  const rows: ReadBackRow[] = [];
  const missing: string[] = [];
  const set = isObject(read) ? read : {};
  const readPages = Array.isArray(set.questionPages) ? set.questionPages : [];
  for (const page of sent.questionPages) {
    const name = pageLabel(page);
    const found = readPageOf(readPages, page);
    const want = questionNames(page);
    const got = found === undefined ? undefined : questionNames(found);
    const lost = got === undefined ? want : want.filter((question) => !got.includes(question));
    const matches = found !== undefined && lost.length === 0;
    rows.push({ field: `${label}: page ${name}`, intended: want, readBack: got, matches });
    if (found === undefined) missing.push(`page ${name}`);
    else for (const question of lost) missing.push(`question ${question} on page ${name}`);
    const conditions = conditionsOf(sent, page);
    if (found === undefined || conditions.length === 0) continue;
    const left = conditionsOf(set, found);
    const lines = (list: readonly Condition[]) => list.map(({ target, text }) => (target === "" ? text : `${target}: ${text}`));
    const back = lines(left);
    const gone = conditions.filter(({ target, text }) => {
      const at = left.findIndex((item) => item.target === target && item.text === text);
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
    rows.push({ field: `${label}: conditions of page ${name}`, intended: lines(conditions), readBack: back, matches: gone.length === 0 });
    for (const { target } of gone) missing.push(target === "" ? `a condition of page ${name}` : `a condition of ${target} on page ${name}`);
  }
  const readGroups = Array.isArray(set.riskGroups) ? set.riskGroups : [];
  for (const group of sent.riskGroups) {
    const name = isObject(group) && typeof group.name === "string" ? group.name : "";
    const found = readGroups.some((item) => isObject(item) && item.name === name);
    rows.push({ field: `${label}: risk group ${name}`, intended: name, readBack: found ? name : undefined, matches: found });
    if (!found) missing.push(`risk group ${name}`);
  }
  return { rows, missing };
}

const TOKENS: readonly [RegExp, IdKind][] = [
  [/DOCUMENTTEMPLATE_ID_([0-9]+)/g, "template"],
  [/DATALOOKUP_ID_([0-9]+)/gi, "lookup"],
];

// Each source template id and source lookup id that the read still holds, as "<kind> <id>", once each. A value counts
// when it is a source id of the bundle, the map does not declare it equal, and it is not the target id of an item of
// that kind. The places: a DOCUMENTTEMPLATE_ID_ or DATALOOKUP_ID_ token in any text, a fileLookup in digits (the read
// removes the prefix, SER:694-704), and a template field of a question in digits (SER:634-635, :668-671).
export function sourceIdsLeft(read: unknown, index: SourceIdIndex, map: ImportMap): string[] {
  const left = new Set<string>();
  const check = (idKind: IdKind, digits: string) => {
    const id = String(Number(digits));
    if (index.get(idKind)?.has(id) !== true || declaresEqual(map, idKind, id)) return;
    if (map.entries.some((entry) => entry.idKind === idKind && String(entry.targetId) === id)) return;
    left.add(`${idKind} ${id}`);
  };
  const walk = (value: unknown, key: string) => {
    if (Array.isArray(value)) for (const item of value) walk(item, key);
    else if (isObject(value)) for (const [name, item] of Object.entries(value)) walk(item, name);
    else if (typeof value === "string") {
      for (const [pattern, idKind] of TOKENS) for (const found of value.matchAll(pattern)) check(idKind, found[1]);
      if (DIGITS.test(value)) {
        if (key === "fileLookup") check("lookup", value);
        else if (SET_TEMPLATE_FIELDS.has(key)) check("template", value);
      }
    }
  };
  walk(read, "");
  return [...left];
}

// The first save of two (Nic, 2026-11-30). A part of the set that names a risk group by id in text cannot be saved
// before Publish gives the id. So the first save removes the deepest list item that holds each such id: a question of a
// page, or a sub-item of a validator, a trigger, or a modifier, such as one rule of a validator. A validator that loses
// its last rule this way is dropped by Core on the save (QSA/BLL/QuestionSetSerializerService.cs:1294). The page and the
// risk group stay, because the save writes the risk groups only under the page PageCalculation
// (QuestionSetSerializerService.cs:1315-1334), and Publish creates a record only for a risk group of the saved set
// (QSA/DAL/QuestionSetsData.cs:476-500).
// A page whose id is outside every list, such as in its title, leaves the first save whole (record null), and the step
// names it. PageCalculation never leaves: such an id there gives `ok: false`, because without it the first save has no
// risk groups (re-review O1). The settings with such an id outside every list, or in the risk group itself, give
// `ok: false` too. The slots of the items removed leave too, and the later slots of each list move down by one, so that
// the write check and remap still fit the body.
export type FirstPass = { ok: true; record: BundleRecord | null } | { ok: false; path: string };

function isRiskGroupText(slot: BundleRecord["sourceIds"][number]): boolean {
  return slot.idKind === "risk-group" && slot.match !== undefined;
}

// The settings count only by the fields that the save sends (re-review N1).
export function holdsRiskGroupText(record: BundleRecord): boolean {
  return (record.unit.kind === "question-set" ? saveFieldsOf(record) : record).sourceIds.some(isRiskGroupText);
}

const CALCULATION_PAGE = "PageCalculation";

function isCalculationPage(record: BundleRecord): boolean {
  return isObject(record.body) && record.body.questionPageId === CALCULATION_PAGE;
}

export function firstPassOf(record: BundleRecord): FirstPass {
  type Removal = { list: string; index: number };
  const removals: Removal[] = [];
  for (const slot of record.sourceIds.filter(isRiskGroupText)) {
    const parts = slot.path.split(".");
    let at = -1;
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      if (/^(0|[1-9][0-9]*)$/.test(parts[i])) {
        at = i;
        break;
      }
    }
    const inGroup = record.unit.kind === "question-set" && parts[0] === "riskGroups" && at === 1;
    if (at < 0 || inGroup) {
      if (record.unit.kind === "page" && !isCalculationPage(record)) return { ok: true, record: null };
      return { ok: false, path: slot.path };
    }
    removals.push({ list: parts.slice(0, at).join("."), index: Number(parts[at]) });
  }
  if (removals.length === 0) return { ok: true, record };
  const under = (path: string, removal: Removal) => path === `${removal.list}.${removal.index}` || path.startsWith(`${removal.list}.${removal.index}.`);
  // Leave out a removal inside another, and a removal twice.
  const kept = removals.filter((item, i) => !removals.some((other, j) => j !== i && under(`${item.list}.${item.index}`, other) && `${other.list}.${other.index}` !== `${item.list}.${item.index}`));
  const unique = [...new Map(kept.map((item) => [`${item.list}.${item.index}`, item])).values()];
  // Deeper lists first, then the higher index first, so that no removal moves the index of another.
  unique.sort((a, b) => b.list.split(".").length - a.list.split(".").length || b.index - a.index);
  const body: unknown = structuredClone(record.body);
  let slots = [...record.sourceIds];
  for (const removal of unique) {
    let list: unknown = body;
    for (const part of removal.list.split(".")) list = Array.isArray(list) ? list[Number(part)] : isObject(list) ? list[part] : undefined;
    if (!Array.isArray(list)) return { ok: false, path: removal.list };
    list.splice(removal.index, 1);
    const prefix = `${removal.list}.`;
    slots = slots
      .filter(({ path }) => !under(path, removal))
      .map((slot) => {
        if (!slot.path.startsWith(prefix)) return slot;
        const rest = slot.path.slice(prefix.length).split(".");
        const index = Number(rest[0]);
        if (!(index > removal.index)) return slot;
        return { ...slot, path: `${prefix}${[String(index - 1), ...rest.slice(1)].join(".")}` };
      });
  }
  return { ok: true, record: { unit: record.unit, sourceIds: slots, body } };
}

export const FIRST_SAVE_TEXT = {
  settings: (path: string) =>
    `The question-set settings name a risk group by id${path ? ` at ${path}` : ""}, outside any list item that the first save can remove. Assist cannot save the set in two passes. Leave out the question-set step, or export the set again without that id.`,
  calculation: (path: string) =>
    `Page ${CALCULATION_PAGE} names a risk group by id at ${path}, outside any list item that the first save can remove. SchemeServe writes the risk groups of the set only under this page, so the first save cannot leave it out. Assist cannot save the set in two passes. Leave out the question-set step, or export the set again without that id.`,
  noPages: "The first save would have no page, and SchemeServe needs at least one. Assist cannot save the set in two passes. Leave out the question-set step.",
  leftOut: (pages: readonly string[]) => `The first save left out page ${pages.join(", page ")}, which names a risk group by id outside any list item. The second save holds it.`,
} as const;

export type FirstSave = { ok: true; settings: BundleRecord; pages: BundleRecord[]; leftOut: string[] } | { ok: false; reason: string };

// The records of the first save: the save fields of the settings and each page, after firstPassOf. Gives the reason
// when the two passes cannot run, so that the proposal can block before Confirm and the step can stop (re-review O2).
export function firstSaveOf(settings: BundleRecord, pages: readonly BundleRecord[]): FirstSave {
  const first = firstPassOf(saveFieldsOf(settings));
  if (!first.ok || first.record === null) return { ok: false, reason: FIRST_SAVE_TEXT.settings(first.ok ? "" : first.path) };
  const kept: BundleRecord[] = [];
  const leftOut: string[] = [];
  for (const page of pages) {
    const pass = firstPassOf(page);
    if (!pass.ok) return { ok: false, reason: FIRST_SAVE_TEXT.calculation(pass.path) };
    if (pass.record === null) leftOut.push(pageLabel(page.body, String(page.unit.sourceId)));
    else kept.push(pass.record);
  }
  if (kept.length === 0) return { ok: false, reason: FIRST_SAVE_TEXT.noPages };
  return { ok: true, settings: first.record, pages: kept, leftOut };
}
