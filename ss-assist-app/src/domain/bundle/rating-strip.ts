import { checkedQuestionNames, itemNameHead, ratingNameKey, unknownItemNames, type RatingBody, type RatingItemBody } from "../change/rating-names";
import { parseQuestionSet } from "../question-set/parse";
import type { Resolve } from "./remap";
import { ratingNamesOf } from "./target-scheme";
import type { BundleRecord } from "./types";

// The strip of a rating before the post, slice 12 Task 10d. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 10d.
// Spec: docs/specs/doing/slice-12-ratings.md, "Import of scheme 4047 from labs into scheme 88393 on dev". RA is
// SchemeServe.RatingsApi. Pure functions. No request, no model.
//
// Core's post check (RA/BLL/RatingsService.cs:63-160) refuses the whole rating at the first item that fails, with a 400:
// - the part of the item name before ":" must be in the enum ConditionNames or ActionNames (:127-131, :145-149,
//   :462-543). The enums are CONDITION_NAMES and ACTION_NAMES of rating-names.ts. Enum.TryParse ignores the white space
//   at the start and end of the part, so Assist reads each name with no such space (itemNameHead, Task 10f). The body
//   keeps each name as it is.
// - for an item that refers to a question (:432-452), the parameter part before the first "|" must be a name of the last
//   saved set, with no case (:132-140, :150-158).
// stripForPost gives the body that the import posts, from the bundle body after the mapping (mappedRating):
// 1. Each condition GetCover is Cover, with the same parameter. Ben confirms that Cover does the same work (2026-12-21).
//    GetCover is not in Core's enum. The change comes first, so a Cover whose parameter is missing makes its table
//    historic too.
// 2. A table with a question name that the target names do not have is historic data (Ben, 2026-12-21). The post body
//    does not have the table. Each other table, row, and item stays as it is. A table is the block between two "####"
//    lines of a rating file.
// 3. A reserved name <anything>_IndexLevel<n> that the target names do not have is not historic data (review item 4: the
//    base of the name does not matter). The engine uses these names. Core refused Commission_<id>_IndexLevel0 at a
//    post (2026-12-21), and Core request R23 (docs/core-issues/r23-rating-post-index-level-names.md) waits for more facts.
//    So by default the strip keeps the table, and the name blocks the post. Nic (2026-12-21): the person can strip each
//    such table (indexStrips). Then the post body does not have the table.
// 4. Task 10f: an item name that is not in Core's enums, such as GetCover in an action, is not historic data either. Nic
//    (2026-12-21): the person chooses, as for an IndexLevel name. By default the strip keeps the table, and the name
//    blocks the post. The person can strip the table (indexStrips). One choice for each table covers both kinds of name.
// 5. A post body with no table left blocks the post. The block is of the post only: the rating file keeps each table.
// The bundle body, and so the rating file, keeps each table and GetCover.
// An item that refers to a question with a null parameter is not checked, as Core does not check it (:132-134).

// A stripped table: its place in the bundle body, from 1, and each question name that the target names do not have.
export type StrippedTable = { table: number; names: string[] };

// The place of a GetCover condition that the post body holds as Cover. Each part counts from 1. The column is the column
// index of the item + 1.
export type CoverChange = { table: number; row: number; column: number };

// A table that is not historic and that the person can strip from the post: its place, from 1, and its names. stripped:
// true when the person strips the table from the post.
export type ChoiceTable = { table: number; names: string[]; stripped: boolean };
// A choice table with a reserved IndexLevel name that the target names do not have.
export type IndexLevelTable = ChoiceTable;
// Task 10f: a choice table with a condition or action name that is not in Core's enums.
export type UnknownNameTable = ChoiceTable;

// body: the post body. tables: the historic tables. indexTables and unknownTables: the choice tables. A table with both
// kinds of name is in both lists. blocks: each reason that blocks the post of the body. Empty when Core's check can
// accept it.
export type RatingStrip = {
  body: RatingBody;
  tables: StrippedTable[];
  indexTables: IndexLevelTable[];
  unknownTables: UnknownNameTable[];
  covers: CoverChange[];
  blocks: string[];
};

// The strip that the proposal shows: the strip with no post body. The body of a pending rating holds placeholder ids, so
// it does not leave the plan.
export type RatingStripView = Omit<RatingStrip, "body">;

// Fixed text from code. Names come from the bundle. A block says why Assist does not post the rating. The route says
// where the rating goes.
export const RATING_STRIP_TEXT = {
  reserved: (name: string) =>
    `The rating refers to the reserved name ${name}. The engine uses it, but the post check of SchemeServe accepts only the names of the question set. So Assist does not post the rating.`,
  unknownName: (name: string) => `The item name ${name} is not a condition or action name that the post check of SchemeServe accepts. So Assist does not post the rating.`,
  noTable: "After the strip, the rating has no table left to post. So Assist does not post the rating.",
  kept: "You keep the tables that refer to names that the target question set does not have. SchemeServe refuses a post with these names, so Assist does not post the rating.",
} as const;

const GET_COVER = "GetCover";
const COVER = "Cover";

const INDEX_LEVEL = /^.+_IndexLevel[0-9]+$/i;

// True for a reserved name <anything>_IndexLevel<n>, with no case.
export function isReservedName(name: string): boolean {
  return INDEX_LEVEL.test(name);
}

// indexStrips: the choice tables, from 1, that the person strips: a table with an IndexLevel name or an unknown name.
export function stripForPost(body: RatingBody, targetNames: readonly string[], indexStrips: ReadonlySet<number> = new Set()): RatingStrip {
  const names = new Set(targetNames.map(ratingNameKey));
  const missing = (name: string) => !names.has(ratingNameKey(name));
  const changes: CoverChange[] = [];
  const cover = (item: RatingItemBody, table: number, row: number): RatingItemBody => {
    if (itemNameHead(item.name) !== GET_COVER) return item;
    changes.push({ table: table + 1, row: row + 1, column: item.columnIndex + 1 });
    // Only the word GetCover changes. A space around it stays. The head holds the first GetCover of the name.
    return { ...item, name: item.name.replace(GET_COVER, COVER) };
  };
  const converted = body.tables.map((table, t) => ({ rows: table.rows.map((row, r) => ({ conditions: row.conditions.map((item) => cover(item, t, r)), actions: row.actions })) }));

  const stripped: StrippedTable[] = [];
  const indexTables: IndexLevelTable[] = [];
  const unknownTables: UnknownNameTable[] = [];
  const kept: number[] = [];
  converted.forEach((table, t) => {
    const checked = checkedQuestionNames({ ...body, tables: [table] }).filter(missing);
    const gone = checked.filter((name) => !isReservedName(name));
    if (gone.length > 0) {
      stripped.push({ table: t + 1, names: gone });
      return;
    }
    const reserved = checked.filter((name) => isReservedName(name));
    const unknown = unknownItemNames({ ...body, tables: [table] });
    const strip = (reserved.length > 0 || unknown.length > 0) && indexStrips.has(t + 1);
    if (reserved.length > 0) indexTables.push({ table: t + 1, names: reserved, stripped: strip });
    if (unknown.length > 0) unknownTables.push({ table: t + 1, names: unknown, stripped: strip });
    if (!strip) kept.push(t);
  });
  const posted: RatingBody = { ...body, tables: kept.map((t) => converted[t]) };
  const covers = changes.filter(({ table }) => kept.includes(table - 1));
  const blocks = [
    ...(posted.tables.length === 0 ? [RATING_STRIP_TEXT.noTable] : []),
    ...checkedQuestionNames(posted)
      .filter((name) => missing(name) && isReservedName(name))
      .map(RATING_STRIP_TEXT.reserved),
    ...unknownItemNames(posted).map(RATING_STRIP_TEXT.unknownName),
  ];
  return { body: posted, tables: stripped, indexTables, unknownTables, covers, blocks };
}

// True when the post body differs from the bundle body or Core's check refuses it.
export function stripChanges(strip: RatingStrip): boolean {
  return strip.tables.length > 0 || strip.indexTables.length > 0 || strip.unknownTables.length > 0 || strip.covers.length > 0 || strip.blocks.length > 0;
}

// The key of the person's strip of a choice table in the import edits (indexStrips): the unit key of the rating and the
// table, from 1. Task 10f: the same key holds the strip of a table with an IndexLevel name or an unknown name, so an edit
// that an earlier build saved still loads.
export function indexStripKey(key: string, table: number): string {
  return `${key}#table:${table}`;
}

// The key of a strip, to compare the strip of the run with the strip of the proposal (review item 2c): the historic tables
// with their names, with no case, each IndexLevel table and each unknown-name table with the person's strip of it, and
// each GetCover change. No strip has the key of a strip with no change.
export function stripKey(strip: RatingStripView | undefined): string {
  if (!strip) return JSON.stringify([[], [], [], []]);
  return JSON.stringify([
    strip.tables.map(({ table, names }) => [table, names.map(ratingNameKey)]),
    strip.indexTables.map(({ table, stripped }) => [table, stripped]),
    strip.unknownTables.map(({ table, names, stripped }) => [table, names, stripped]),
    strip.covers.map(({ table, row, column }) => [table, row, column]),
  ]);
}

// Review item 2a: the names that Core's post check would build from the bundle's own question set (ratingNamesOf), for
// the proposal of a new scheme or a later batch, where Assist does not know the names of the target set before the run.
// A risk group gives its rate names only with a target id. A risk group that the import creates gives them through the
// placeholder of the rating (planRatings). Undefined when the bundle has no question set, or when the set does not parse.
export function bundleRatingNames(records: readonly BundleRecord[], resolve: Resolve): string[] | undefined {
  const settings = records.find(({ unit }) => unit.kind === "question-set");
  if (!settings) return undefined;
  const pages = records.filter(({ unit }) => unit.kind === "page").map(({ body }) => body);
  // The record has no scheme id and no account id: the export moves ids in slots. The names do not use them.
  const parsed = parseQuestionSet({ schemeId: 0, masterAccountId: 0, ...(settings.body as object), questionPages: pages });
  if (!parsed.ok) return undefined;
  const names = ratingNamesOf({ ...parsed.set, riskGroups: [] });
  // The target id of each risk group, from its id slot riskGroups.<n>.id. A slot with no target gives no rate names.
  const targetOf = new Map<number, number>();
  for (const slot of settings.sourceIds) {
    const at = /^riskGroups\.([0-9]+)\.id$/.exec(slot.path)?.[1];
    if (slot.idKind !== "risk-group" || at === undefined || slot.match !== undefined) continue;
    const id = resolve(slot.idKind, slot.sourceId);
    if (id !== undefined) targetOf.set(Number(at), id);
  }
  parsed.set.riskGroups.forEach((group, at) => {
    const id = targetOf.get(at);
    if (id !== undefined) names.push(`Basic_${id}`, `Net_${id}`, `Commission_${id}`, `CommissionFromInsurer_${id}`);
    for (const modifier of group.modifiers) if (modifier.formName !== null) names.push(modifier.formName);
  });
  return names;
}
