import { lookupRecord } from "../bundle/library";
import type { BundleRecord } from "../bundle/types";
import type { UnitRecord } from "./coverage";
import { mustGet } from "./names";
import { oncePer } from "./once-per-source";
import { unitId, type QuestionUnit } from "./units";

// The long lists of an Acturis build as lookups (slice 11 Task 12). docs/acturis-conventions.md gives the rules:
// power-list-lookup, long-drop-down-lookup, and lookup-shape.
//
// A name and a source id depend on the source only, never on a choice, as the form names do (names.ts).
//
// Source: ../SchemeServe.Core at 8274e3ec7. DL is SchemeServe.DataLookupsApi, and DB is DL/DAL/DataLookupDb.cs.

// The first source id is this number plus 1. The build has no id of an environment for a new lookup, but the bundle needs
// one: the slot of a question takes digits only, and Core's save adds the prefix DATALOOKUP_ID_ to digits
// (SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:1050-1055). A lookup id of Core is an int
// (DL/Models/DataLookup.cs:41), so no environment can have an id above 2,147,483,647.
const SOURCE_ID_BASE = 9_000_000_000_000;

// Core gives no limit for the name (DL/Models/DataLookup.cs:16-21), and its source does not hold the size of the database
// column. The limit keeps the name of a long question easy to read in a list.
export const LOOKUP_NAME_LIMIT = 100;

// The first column is VARCHAR(900) (DB:480, :508).
export const LOOKUP_ANSWER_LIMIT = 900;

// The one column. A position starts at 1, and VarChar is the type of each column of the exported lookups. A column name
// cannot have the character "]" (DL/BLL/DataLookupService.cs:86-89).
const COLUMN = { position: 1, name: "Answer", dataType: "VarChar" } as const;

export const NO_ANSWER = "The row has no answer.";

// Why no lookup holds an answer row of a long list. A row with no answer has the reason NO_ANSWER, but not when its
// question is failed.
export const ANSWER_REASONS = {
  heldAsText: "The question is a Text, so it uses no lookup.",
  noLookup: (fault: string) => `A lookup of SchemeServe cannot hold this list, so the question is a Text. ${fault}`,
  questionNotBuilt: (reason: string) => `The question of this answer is not built. Reason: ${reason}`,
  questionFailed: "The question of this answer failed.",
} as const;

// The characters of Windows-1252 outside Latin-1. A VarChar column holds these, Latin-1, and no other character. SQL Server
// changes each other one to "?", with no error.
const WINDOWS_1252 = "\u20ac\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u017d\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u017e\u0178";

function fitsVarChar(text: string): boolean {
  return [...text].every((character) => /[\u0000-\u007f\u00a0-\u00ff]/.test(character) || WINDOWS_1252.includes(character));
}

// The check of an answer on a quote throws for an answer with this character, also when the lookup holds the answer
// (DL/BLL/DataLookupService.cs:174-177).
const REFUSED_CHARACTER = "]";

// Why the answers cannot be a lookup without a change, or undefined. The build never cuts an answer.
// An answer with "/" is not a fault here, but a quote refuses it. docs/acturis-conventions.md gives this limit under
// power-list-lookup.
export const lookupFault = oncePer((answers: readonly string[]): string | undefined => {
  if (answers.some((answer) => answer.length > LOOKUP_ANSWER_LIMIT)) return `An answer has more than ${LOOKUP_ANSWER_LIMIT} characters.`;
  if (!answers.every(fitsVarChar)) return "An answer has a character that a lookup of SchemeServe cannot hold.";
  if (answers.some((answer) => answer.includes(REFUSED_CHARACTER))) return `An answer has the character "${REFUSED_CHARACTER}". SchemeServe refuses a quote with that answer on a lookup.`;
  return undefined;
});

// The first column is the primary key of the lookup table (DL/DAL/DataLookupData.cs:56-57, DB:513-528), and the match of
// an answer ignores case (DL/Models/DataLookupOptions.cs:10). So two answers that differ only in case are one row.
export function keyOf(answer: string): string {
  return answer.toLowerCase();
}

// The rows of a lookup: the answers of the unit in sheet order, once each without case. The first one stays. key is the
// same for equal lists only.
const lookupRows = oncePer((unit: QuestionUnit): { rows: string[]; key: string } => {
  const byKey = new Map<string, string>();
  for (const answer of unit.answers) if (!byKey.has(keyOf(answer))) byKey.set(keyOf(answer), answer);
  const rows = [...byKey.values()];
  return { rows, key: JSON.stringify(rows) };
});

// A list of the source. Equal lists have the same answers in the same order. The order counts, so that a lookup never
// changes the order of another question.
export type LongList = { sourceId: number; name: string; rows: string[] };

// The list of each unit, by unit id. Give it every unit with a long list, also a unit that a choice does not build, so
// that a choice changes no name and no source id.
export function longLists(units: readonly QuestionUnit[]): Map<string, LongList> {
  const lists = new Map<string, LongList>();
  const byUnit = new Map<string, LongList>();
  const names = new Set<string>();
  for (const unit of units) {
    const { rows, key } = lookupRows(unit);
    const list = lists.get(key) ?? { sourceId: SOURCE_ID_BASE + lists.size + 1, name: lookupName(unit, names), rows };
    lists.set(key, list);
    byUnit.set(unit.id, list);
  }
  return byUnit;
}

// The product and the question of the first unit with the list. A number ends a name that occurs again without case,
// because the import finds a lookup by its name.
function lookupName(unit: QuestionUnit, used: Set<string>): string {
  const words = `${unit.partPath[0] ?? ""} - ${unit.question}`.split(/\s+/);
  let name = wholeWords(words, LOOKUP_NAME_LIMIT);
  for (let number = 2; used.has(name.toLowerCase()); number += 1) name = `${wholeWords(words, LOOKUP_NAME_LIMIT - String(number).length - 1)} ${number}`;
  used.add(name.toLowerCase());
  return name;
}

function wholeWords(words: readonly string[], limit: number): string {
  let text = "";
  for (const word of words) {
    const longer = text === "" ? word : `${text} ${word}`;
    if (longer.length > limit) break;
    text = longer;
  }
  return text === "" ? words.join(" ").slice(0, limit) : text;
}

// A lookup of the bundle, and the units whose question or columns use it.
export type BuiltLookup = { sourceId: number; name: string; unitIds: string[]; record: BundleRecord };

// The answer of each row of a lookup, by its rowNumber. recordOf makes the body.
export function lookupAnswers({ record }: BuiltLookup): Map<number, string> {
  const { rows } = record.body as { rows: { rowNumber: number; items: string[] }[] };
  return new Map(rows.map((row) => [row.rowNumber, row.items[0] ?? ""]));
}

// The state of one answer row of a question with a long list. unitId is the id of the row in "Risk capture with
// answers", so coverageOf() can count the records. lookupRow is the rowNumber in the lookup.
// - built: the first row of the question with this answer.
// - merged: a later row with the same answer. into names the first one.
// - not-built: a row with no answer, or a row of a question that uses no lookup. ANSWER_REASONS gives the reason.
// - failed: the question is failed.
export type AnswerRecord = UnitRecord & { questionId: string; lookupId?: number; lookupRow?: number };

// A unit with a long list. off is the state of its answer rows when the build puts the unit on no lookup.
export type LongListUnit = { unit: QuestionUnit; off: { state: "not-built" | "failed"; reason: string } | null };

// The lookups that the units use, and a record for each answer row of the units. Give it each unit with a long list, in
// sheet order. A list that no question uses gives no lookup.
// Most changes of the person do not touch a long list, so the last result for the same lists is used again. Then the
// coverage can also use its last result for the same answers.
export function buildLookups(units: readonly LongListUnit[], lists: ReadonlyMap<string, LongList>): BuiltLookups {
  const state = JSON.stringify(units.map(({ unit, off }) => [unit.id, off]));
  const last = lastLookups.get(lists);
  if (last?.state === state) return last.built;
  const built = makeLookups(units, lists);
  lastLookups.set(lists, { state, built });
  return built;
}

type BuiltLookups = { lookups: BuiltLookup[]; answers: AnswerRecord[] };

const lastLookups = new WeakMap<ReadonlyMap<string, LongList>, { state: string; built: BuiltLookups }>();

function makeLookups(units: readonly LongListUnit[], lists: ReadonlyMap<string, LongList>): BuiltLookups {
  const lookups = new Map<LongList, BuiltLookup>();
  const answers: AnswerRecord[] = [];
  for (const { unit, off } of units) {
    if (off !== null) {
      for (const answer of offRecords(unit, off)) answers.push(answer);
      continue;
    }
    const list = mustGet(lists, unit.id);
    const lookup = lookups.get(list) ?? { sourceId: list.sourceId, name: list.name, unitIds: [], record: recordOf(list) };
    lookups.set(list, lookup);
    lookup.unitIds.push(unit.id);
    for (const answer of answerRecords(unit, list)) answers.push(answer);
  }
  return { lookups: [...lookups.values()], answers };
}

function recordOf({ sourceId, name, rows }: LongList): BundleRecord {
  return lookupRecord({
    dataLookupId: sourceId,
    displayName: name,
    organiseDirectory: null,
    columns: [{ ...COLUMN }],
    rows: rows.map((answer, index) => ({ rowNumber: index + 1, items: [answer] })),
  });
}

function offRecords(unit: QuestionUnit, off: NonNullable<LongListUnit["off"]>): AnswerRecord[] {
  return unit.answerRows.map(({ row, answer }): AnswerRecord => {
    const own = { unitId: unitId("with-answers", row), questionId: unit.id };
    return off.state === "not-built" && answer.trim() === "" ? { ...own, state: "not-built", reason: NO_ANSWER } : { ...own, ...off };
  });
}

function answerRecords(unit: QuestionUnit, list: LongList): AnswerRecord[] {
  const rowNumbers = new Map(list.rows.map((answer, index) => [keyOf(answer), index + 1]));
  const first = new Map<string, string>();
  return unit.answerRows.map(({ row, answer }): AnswerRecord => {
    const own = { unitId: unitId("with-answers", row), questionId: unit.id };
    // The read cleans an answer in the same way (QuestionUnit.answers).
    const key = keyOf(answer.trim());
    if (key === "") return { ...own, state: "not-built", reason: NO_ANSWER };
    const place = { lookupId: list.sourceId, lookupRow: mustGet(rowNumbers, key) };
    const into = first.get(key);
    if (into !== undefined) return { ...own, ...place, state: "merged", into };
    first.set(key, own.unitId);
    return { ...own, ...place, state: "built" };
  });
}
