import type { LookupFrom } from "./types";

// Slice 10 Task 17: the lookups that a rating names. Plan: docs/specs/doing/slice-10-copy-gaps-plan.md, Task 17.
// The bundle does not hold ratings (slice 12 adds them). But a rating reads lookups of the account by name, so the
// export must hold each lookup that a rating of the scheme names. This module is pure. It reads the items of a rating
// (from GET /ratings/{id}, or from a rating CSV file that the person gives) and finds the lookup that each item reads.
//
// The rules come from the rating engine (admSchemeServeDBLib, read as a decompiled NuGet package, not in Core's repo):
// - A rating item has a name, a parameter, and a value. The engine parses the name with no regard to case.
// - The parameter splits on "|". The engine does not trim the parts. So Assist keeps the exact text of a name.
// - The Set*FromLookup actions, their Highest and Lowest forms, IncludeEndorsementsFromLookup, AnswerLookup, and
//   AnswerPostcodeArea read the lookup of part 1. SetNextValueFromLookupAndDelete, BrokerPostcodeArea,
//   ClientPostcodeArea, and ClientPostcodeFull read part 0. TableRowLookup reads part 2.
// - A name can end with "[column]", which picks the column. The text before "[" is the name. A name of digits only is
//   a DataLookupId.
// - A parameter of NOT_USED skips the column, and a value of NOT_USED skips the item.
// - PostcodePerilsLookup and PostcodePerilsInsurerLookup call outside services. They read no lookup of the account.
// - The engine finds a name in the lookups of the scheme's master account, by DisplayName, with SQL equality. That
//   equality ignores trailing spaces. The SQL collation is probably not case-sensitive. That is not proven for each
//   environment.

// One condition or action of a rating, or one cell of a rating CSV file with its header.
export type RatingItem = { name: string; parameter: string | null; value: string | null };

// A lookup that a rating names: by name, or by its id.
export type LookupRef = { kind: "name"; name: string } | { kind: "id"; id: number };

// The part of the parameter that names the lookup, by the lower-case name of the item.
const LOOKUP_PART: ReadonlyMap<string, number> = new Map([
  ...[
    "SetFeeFromLookup",
    "SetResultFromLookup",
    "SetRateFromLookup",
    "SetCoverFromLookup",
    "SetHighestRateFromLookup",
    "SetHighestCoverFromLookup",
    "SetHighestFeeFromLookup",
    "SetLowestRateFromLookup",
    "SetLowestCoverFromLookup",
    "SetLowestFeeFromLookup",
    "IncludeEndorsementsFromLookup",
    "AnswerLookup",
    "AnswerPostcodeArea",
  ].map((name) => [name.toLowerCase(), 1] as const),
  ...["SetNextValueFromLookupAndDelete", "BrokerPostcodeArea", "ClientPostcodeArea", "ClientPostcodeFull"].map((name) => [name.toLowerCase(), 0] as const),
  ["tablerowlookup", 2],
]);

const NOT_USED = "NOT_USED";

// The name of the lookup that one item reads, with its offset in the parameter, or undefined.
function lookupNameOf(item: RatingItem): { name: string; at: number } | undefined {
  const part = LOOKUP_PART.get(item.name.toLowerCase());
  if (part === undefined || item.parameter === null || item.parameter === NOT_USED || item.value === NOT_USED) return undefined;
  const parts = item.parameter.split("|");
  const text = parts[part];
  if (text === undefined) return undefined;
  const name = text.split("[")[0];
  if (name === "") return undefined;
  // Each earlier part and its "|".
  const at = parts.slice(0, part).reduce((sum, earlier) => sum + earlier.length + 1, 0);
  return { name, at };
}

// The lookup that one item reads, or undefined.
function lookupRefOf(item: RatingItem): LookupRef | undefined {
  const found = lookupNameOf(item);
  if (found === undefined) return undefined;
  const { name } = found;
  if (/^[0-9]+$/.test(name)) {
    const id = Number(name);
    return Number.isSafeInteger(id) && id > 0 ? { kind: "id", id } : undefined;
  }
  return { kind: "name", name };
}

// Slice 12 Task 1: the lookup that one item names by its id, with the digits as `match` and their offset in the
// parameter as `at`. Undefined when the item reads no lookup, or names it by name.
export function lookupIdOf(item: RatingItem): { id: number; match: string; at: number } | undefined {
  const ref = lookupRefOf(item);
  const found = lookupNameOf(item);
  if (ref?.kind !== "id" || found === undefined) return undefined;
  return { id: ref.id, match: found.name, at: found.at };
}

// Each lookup that the items read, once each, in the order of first use.
export function lookupRefsOf(items: Iterable<RatingItem>): LookupRef[] {
  const refs = new Map<string, LookupRef>();
  for (const item of items) {
    const ref = lookupRefOf(item);
    if (ref === undefined) continue;
    const key = ref.kind === "id" ? `id:${ref.id}` : `name:${ref.name}`;
    if (!refs.has(key)) refs.set(key, ref);
  }
  return [...refs.values()];
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function textOrNull(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : undefined;
}

function itemOf(value: unknown): RatingItem | undefined {
  if (!isObject(value) || typeof value.name !== "string") return undefined;
  const parameter = textOrNull(value.parameter);
  const cell = textOrNull(value.value);
  if (parameter === undefined || cell === undefined) return undefined;
  return { name: value.name, parameter, value: cell };
}

// Every condition and action of a rating from GET /ratings/{id}. Rating has Tables, each RatingRowCollection has Rows,
// and each RatingRow has Conditions and Actions. Each item is a RatingRowItem with Name, Parameter, and Value
// (SchemeServe.RatingsApi/Models/Rating.cs:37-49, :78-90, :104-120, :180-186). Undefined for another form.
export function ratingItemsOf(rating: unknown): RatingItem[] | undefined {
  if (!isObject(rating) || !Array.isArray(rating.tables)) return undefined;
  const items: RatingItem[] = [];
  for (const table of rating.tables) {
    if (!isObject(table) || !Array.isArray(table.rows)) return undefined;
    for (const row of table.rows) {
      if (!isObject(row)) return undefined;
      for (const list of [row.conditions ?? [], row.actions ?? []]) {
        if (!Array.isArray(list)) return undefined;
        for (const value of list) {
          const item = itemOf(value);
          if (item === undefined) return undefined;
          items.push(item);
        }
      }
    }
  }
  return items;
}

// The cells of one CSV line. A quoted cell keeps its commas, and "" in it is one quote. As in the engine's reader, a
// space or a control character at the start of a line or after a comma is skipped (research note, section 7, path A).
function csvCells(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  let atStart = true;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (atStart && char <= " ") continue;
    atStart = false;
    if (char === '"') quoted = true;
    else if (char === ",") {
      cells.push(cell);
      cell = "";
      atStart = true;
    } else cell += char;
  }
  cells.push(cell);
  return cells;
}

// The items of a rating CSV file: each cell of each row, with the name and the parameter of its header.
// Core's writer gives each header cell as "Name:Parameter", or "Name" with no parameter, and each value quoted. It
// joins the tables with a line of 80 "#" characters (SchemeServe.RatingsApi/BLL/RatingsService.cs:343-420). Core's
// reader splits the lines on \r\n, \r, and \n, drops empty lines, and starts a table at a line that starts with "#"
// characters. The first line of a table is its header. The header name is the text before the first ":", and the
// parameter is the second part only (RatingsService.cs:220-342). The engine's reader also starts a table at any line
// that starts with "#". This reader does the same. Like the engine, it keeps a comma within a quoted cell, skips the
// spaces at the start of a cell, and drops a row whose first cell is empty.
export function ratingCsvItems(csv: string): RatingItem[] {
  const items: RatingItem[] = [];
  let headers: { name: string; parameter: string | null }[] | undefined;
  for (const line of csv.split(/\r\n|\r|\n/)) {
    if (line.trim() === "") continue;
    if (line.startsWith("#")) {
      headers = undefined;
      continue;
    }
    const cells = csvCells(line);
    // The engine drops a row whose first cell is empty.
    if (cells[0] === "") continue;
    if (headers === undefined) {
      headers = cells.map((cell) => {
        const parts = cell.split(":");
        return { name: parts[0], parameter: parts.length > 1 ? parts[1] : null };
      });
      continue;
    }
    for (const [index, value] of cells.entries()) {
      const header = headers[index];
      if (header !== undefined) items.push({ name: header.name, parameter: header.parameter, value });
    }
  }
  return items;
}

// One place of a rating in the list of its scheme. riskGroupId is null for the main list. A date is absent when Core gives
// none. insurerId is null when the item has none that Assist can read.
export type RatingEntry = {
  ratingId: number;
  insurerId: number | null;
  riskGroupId: number | null;
  recordType: string;
  effectiveFromDate?: string;
  effectiveToDate?: string;
};

// Each place of a rating of the scheme, from the items of GET /ratings?schemes={id}. Each item is a RatingScheme:
// SchemeId and RecordTypes, a map of record type to RatingInsurer. A RatingInsurer has Main, a list, and RiskGroups, a
// map of risk-group id to a list. Each list item is a RatingsRiskGroup with RatingId, InsurerId, and the effective dates
// (SchemeServe.RatingsApi/Models/RatingScheme.cs:20-56, RatingId at :49). recordType is the map key as Core sends it.
// Undefined for an item in another form.
export function ratingEntriesOf(items: readonly unknown[], schemeId: number): RatingEntry[] | undefined {
  const entries: RatingEntry[] = [];
  for (const value of items) {
    if (!isObject(value) || !isPositiveInteger(value.schemeId) || !isObject(value.recordTypes)) return undefined;
    for (const [recordType, insurer] of Object.entries(value.recordTypes)) {
      if (!isObject(insurer) || !Array.isArray(insurer.main) || !isObject(insurer.riskGroups)) return undefined;
      const lists: [number | null, unknown][] = [[null, insurer.main], ...Object.entries(insurer.riskGroups).map(([id, list]): [number, unknown] => [Number(id), list])];
      for (const [riskGroupId, list] of lists) {
        if (!Array.isArray(list)) return undefined;
        for (const rating of list) {
          if (!isObject(rating) || !isPositiveInteger(rating.ratingId)) return undefined;
          if (value.schemeId !== schemeId) continue;
          const entry: RatingEntry = { ratingId: rating.ratingId, insurerId: isPositiveInteger(rating.insurerId) ? rating.insurerId : null, riskGroupId, recordType };
          for (const key of ["effectiveFromDate", "effectiveToDate"] as const) {
            const date = rating[key];
            if (typeof date === "string") entry[key] = date;
          }
          entries.push(entry);
        }
      }
    }
  }
  return entries;
}

// Each rating id of the scheme, once each. Undefined for an item in another form.
export function ratingIdsOf(items: readonly unknown[], schemeId: number): number[] | undefined {
  const entries = ratingEntriesOf(items, schemeId);
  return entries && [...new Set(entries.map(({ ratingId }) => ratingId))];
}

// A lookup of the account list: its id and its name.
export type AccountLookup = { dataLookupId: number; displayName: string };

// The result of resolveLookupRefs. `found` holds each lookup id once, with the first name that found it ("" for an
// id). `missing` holds each name that no lookup of the account has. `ambiguous` holds each name that more than one
// lookup of the account has, so Assist cannot know which one the engine reads.
export type LookupRefsResolved = { found: { id: number; name: string }[]; missing: string[]; ambiguous: string[] };

// Find the lookup of each reference in the account list. An id goes as it is, and the export reads it by id like any
// other lookup id. The engine finds a name with SQL Server "=" (research note, section 6). That equality ignores
// trailing spaces, and the collation is probably not case-sensitive. So a name finds each lookup whose name is the
// same after both lose their trailing spaces, with no regard to case. Leading spaces count, as in SQL.
// - One such lookup: found. It can be the exact name, a name with other trailing spaces, or a name in another case.
// - More than one: ambiguous, also when one of them is the exact name. The query has no ORDER BY, so the engine reads
//   one of them, and Assist cannot know which one (research note, section 6.5).
// - None: missing.
export function resolveLookupRefs(refs: readonly LookupRef[], lookups: readonly AccountLookup[]): LookupRefsResolved {
  const sqlName = (name: string) => name.trimEnd().toLowerCase();
  const found = new Map<number, string>();
  const missing: string[] = [];
  const ambiguous: string[] = [];
  for (const ref of refs) {
    if (ref.kind === "id") {
      if (!found.has(ref.id)) found.set(ref.id, "");
      continue;
    }
    const key = sqlName(ref.name);
    const matches = lookups.filter((lookup) => sqlName(lookup.displayName) === key);
    if (matches.length === 0) missing.push(ref.name);
    else if (matches.length > 1) ambiguous.push(ref.name);
    else if (!found.has(matches[0].dataLookupId)) found.set(matches[0].dataLookupId, ref.name);
  }
  return { found: [...found].map(([id, name]) => ({ id, name })), missing, ambiguous };
}

// Where the export found a lookup: the question set, a rule, a rating, a rating file, or a pick by the person.
export type LookupOrigin = "set" | "rule" | LookupFrom;

const ORIGIN_TEXT: Readonly<Record<LookupOrigin, string>> = { set: "set", rule: "rule", rating: "rating", "rating-file": "rating file", picked: "picked" };

// The text of the origins of a lookup, for its line on the lookups card, such as "set, rating".
export function originText(origins: readonly LookupOrigin[]): string {
  return origins.map((origin) => ORIGIN_TEXT[origin]).join(", ");
}

export type ExportLookupsInput = {
  // The lookup ids that the whole question set names, and that the rules name, as lookupIdsToRead gives them.
  setIds: readonly number[];
  ruleIds: readonly number[];
  // The lookups that the ratings of the scheme name, and that the rating files of the person name.
  ratingRefs: readonly LookupRef[];
  fileRefs: readonly LookupRef[];
  // The lookup ids that the person picked from the account list.
  picked: readonly number[];
  account: readonly AccountLookup[];
  ratings: "read" | "unread";
};

export type ExportLookups = {
  // Each lookup id to read, once each: the set, the rules, the ratings, the rating files, then the picks.
  ids: number[];
  // The origins of each id, in that order.
  origins: Map<number, LookupOrigin[]>;
  // The input of buildSchemeBundle (SchemeBundleInput.lookupSources).
  sources: { ratings: "read" | "unread"; lookups: Map<number, LookupFrom[]>; unresolved: { name: string; why: "missing" | "ambiguous" }[] };
};

// Join the lookups of the set, the rules, the ratings, the rating files, and the picks. A name of a rating or a rating
// file resolves against the account list. A name that does not resolve goes in `unresolved` once.
export function exportLookups(input: ExportLookupsInput): ExportLookups {
  const origins = new Map<number, LookupOrigin[]>();
  const addOrigin = (id: number, origin: LookupOrigin) => {
    const list = origins.get(id) ?? [];
    if (!list.includes(origin)) list.push(origin);
    origins.set(id, list);
  };
  for (const id of input.setIds) addOrigin(id, "set");
  for (const id of input.ruleIds) addOrigin(id, "rule");
  const unresolved: { name: string; why: "missing" | "ambiguous" }[] = [];
  const unresolvedNames = new Set<string>();
  for (const [refs, origin] of [
    [input.ratingRefs, "rating"],
    [input.fileRefs, "rating-file"],
  ] as const) {
    const resolved = resolveLookupRefs(refs, input.account);
    for (const { id } of resolved.found) addOrigin(id, origin);
    for (const [names, why] of [
      [resolved.missing, "missing"],
      [resolved.ambiguous, "ambiguous"],
    ] as const) {
      for (const name of names) {
        if (unresolvedNames.has(name)) continue;
        unresolvedNames.add(name);
        unresolved.push({ name, why });
      }
    }
  }
  for (const id of input.picked) addOrigin(id, "picked");
  const lookups = new Map<number, LookupFrom[]>();
  for (const [id, list] of origins) {
    const from = list.filter((origin): origin is LookupFrom => origin !== "set" && origin !== "rule");
    if (from.length > 0) lookups.set(id, from);
  }
  return { ids: [...origins.keys()], origins, sources: { ratings: input.ratings, lookups, unresolved } };
}
