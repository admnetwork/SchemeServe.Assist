import type { RatingEntry } from "../../bundle/rating-lookups";
import { lookupIdsOfSet } from "../../bundle/scheme";
import type { EnvironmentName } from "../../environments";
import { parseRatingRead, type RatingBody, type RatingItemBody, type RatingRead } from "../../change/rating-names";
import { insurerLabel, type InsurerNames } from "../../rules/insurer-label";
import { counted, cutPage, groupsOf, PAGE_CHARS, pageFrom, tally, WHOLE_LIST_CHARS } from "../index-text";
import { sourceText } from "../source-text";
import { NOTES_LOOKUP, type ChatReads, type ChatTool, type CountedRecords, type LookupRows, type OpenScheme, type ReadResult, type ToolFailure, type ToolResult } from "../tool";
import { safeRatingItem, WITHHELD_NOTE } from "../withheld";
import { madeUpTable } from "./made-up-rows";
import { endsSession, failed, failureText, FROM_SCHEMA, idSchema, needsScheme, NO_VERSION, numberArgs, onOpenScheme, pastEnd, readLine, refused } from "./common";

// The tools for the endorsements, the lookups, and the ratings of the open scheme (slice 13 Task 13). Each one gives an index
// first, and one item with a second call. Each *_USE map says what the tool does with each field, so a field that is new in a
// type does not compile here. Each *_LEFT_OUT map gives the words of the note.

// The names of a part, such as the insurers. A read that fails gives the ids and a note. A list that has no name for an id
// gives a note too. Core lists only the records of the master account of the person (InsurersApi/DAL/InsurersDb.cs:56,
// DataLookupsApi/DAL/DataLookupDb.cs:94, RiskGroupsApi/DAL/RiskGroupDb.cs:150).
type Names = { ok: true; names: ReadonlyMap<number, string>; notes: string[] } | { ok: false; failure: ToolFailure };

async function namesOf<T>(needed: readonly number[], what: string, read: () => Promise<ReadResult<readonly T[]>>, entry: (item: T) => [number, string]): Promise<Names> {
  if (needed.length === 0) return { ok: true, names: new Map(), notes: [] };
  const result = await read();
  if (result.ok) {
    const names = new Map(result.data.map(entry).filter(([, name]) => name !== ""));
    const missing = new Set(needed.filter((id) => !names.has(id))).size;
    const note = `SchemeServe gave no name for ${missing} of the ${what}. It lists only those of the master account of the person. The list gives the ${missing === 1 ? "id" : "ids"}.`;
    return { ok: true, names, notes: missing > 0 ? [note] : [] };
  }
  if (endsSession(result)) return { ok: false, failure: result };
  return { ok: true, names: new Map(), notes: [`Assist could not read the names of the ${what} (${failureText(result)}). The list gives the ids.`] };
}

export const insurerNamesFor = (ids: readonly unknown[], schemeId: number, reads: ChatReads): Promise<Names> =>
  namesOf(ids.filter((id): id is number => typeof id === "number" && id !== 0), "insurers", () => reads.listInsurers(schemeId), ({ insurerId, name }) => [insurerId, name]);

export const riskGroupNamesFor = (entries: readonly RatingEntry[], schemeId: number, reads: ChatReads): Promise<Names> =>
  namesOf(entries.flatMap(({ riskGroupId }) => (riskGroupId === null ? [] : [riskGroupId])), "risk groups", () => reads.listRiskGroups(schemeId), ({ riskGroupId, name }) => [riskGroupId, name]);

const joined = (...texts: (string | readonly string[])[]): string => texts.flat().filter((text) => text !== "").join(" ");

// A field that Core sends and that no map names.
function unknownFields(records: readonly Readonly<Record<string, unknown>>[], known: Readonly<Record<string, unknown>>): string {
  const names = new Set(Object.keys(known).map((name) => name.toLowerCase()));
  const unknown = new Set(records.flatMap((record) => Object.keys(record)).filter((name) => !names.has(name.toLowerCase())));
  if (unknown.size === 0) return "";
  return `${counted(unknown.size, "field")} that this tool does not know ${unknown.size === 1 ? "is" : "are"} not in the result.`;
}

// Endorsements

export const ENDORSEMENT_LEFT_OUT = { ids: "the internal ids", order: "the order number", audit: "who made or changed the endorsement, and when" } as const;

// The fields of an item of GET /endorsements: EndorsementLibsInput and EndorsementLibsListItem
// (EndorsementsApi/Models/EndorsementLibs.cs:39-58, :124-150). Core sends no type of its own, so unknownFields counts a field
// that this map does not name.
export const ENDORSEMENT_USE = {
  endorsement: {
    ...{ endorsementLibId: "shown", identifier: "shown", title: "shown", type: "shown", insurerId: "shown", body: "shown" },
    ...{ schemeId: "ids", masterAccountId: "ids", importBatchId: "ids", importRef: "ids", orderByField: "order" },
    ...{ createdByIp: "audit", createdById: "audit", createdDate: "audit", createdByUsername: "audit", modifiedLastByIp: "audit", modifiedLastById: "audit" },
    ...{ modifiedLastDate: "audit", modifiedLastByUsername: "audit", deletedByIp: "audit", deletedById: "audit", deletedDate: "audit", deletedByUsername: "audit" },
  } satisfies Record<string, "shown" | keyof typeof ENDORSEMENT_LEFT_OUT>,
} as const;

type Raw = Readonly<Record<string, unknown>>;

const textOrNothing = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

export function endorsementItem(raw: Raw, names: InsurerNames) {
  return {
    id: raw.endorsementLibId as number,
    code: textOrNothing(raw.identifier),
    title: textOrNothing(raw.title),
    type: textOrNothing(raw.type),
    insurer: typeof raw.insurerId === "number" ? insurerLabel(raw.insurerId, names) : undefined,
  };
}

export const missingEndorsements = ({ items, reported }: CountedRecords): string =>
  items.length === reported ? "" : `SchemeServe reported ${counted(reported, "endorsement")}, and Assist read ${items.length}. So the list is not complete.`;

// Core lists the endorsements of the master account of the person, and those of a scheme that is shared with it
// (EndorsementsApi/DAL/EndorsementLibsDb.cs:59, :66-69).
export const NO_ENDORSEMENTS =
  "SchemeServe gave no endorsement. It gives an empty list also for a scheme of another master account that is not shared. So do not say that the scheme has no endorsement.";

// The counts of the whole list, for each insurer, as for the rules.
export function endorsementCounts(index: readonly ReturnType<typeof endorsementItem>[]) {
  return groupsOf(index, ({ insurer }) => insurer ?? "no insurer").map(([insurer, group]) => ({ insurer, endorsements: group.length, type: tally(group.map(({ type }) => type ?? "no type")) }));
}

const ENDORSEMENT_COUNTS =
  "counts is about each endorsement that Assist read, also those that are not on this page. Code counted them. Use these counts, and do not count the list yourself.";

const ENDORSEMENTS_UNREADABLE = "Assist could not read the endorsements.";

export const readEndorsements: ChatTool<{ endorsementId?: number; from?: number }> = {
  name: "read_endorsements",
  class: "read",
  source: "scheme",
  description:
    "Read the endorsement library of the open scheme. With no argument, it gives the id, the code, the title, the type, and the insurer of each endorsement. With endorsementId, it gives one endorsement with its body as plain text.",
  help: "Reads the endorsements of the open scheme, or one endorsement with its text.",
  schema: {
    type: "object",
    properties: { endorsementId: idSchema("The id of one endorsement. It is not the code."), from: FROM_SCHEMA },
    required: [],
    additionalProperties: false,
  },
  parse: (value) => numberArgs(value, ["endorsementId", "from"]),
  blocked: needsScheme,
  run: onOpenScheme(ENDORSEMENTS_UNREADABLE, async ({ endorsementId, from = 1 }, { environment, scheme }, { reads, plainText }) => {
    const read = await reads.listEndorsements(scheme.schemeId);
    if (!read.ok) return failed(ENDORSEMENTS_UNREADABLE, read);
    const { items, reported } = read.data;
    const insurers = await insurerNamesFor(items.map((raw) => raw.insurerId), scheme.schemeId, reads);
    if (!insurers.ok) return failed(ENDORSEMENTS_UNREADABLE, insurers.failure);
    const source = "the endorsement library of the open scheme";
    const leftOut = `The result leaves out ${Object.values(ENDORSEMENT_LEFT_OUT).join("; ")}.`;
    const notes = joined(missingEndorsements(read.data), insurers.notes, unknownFields(items, ENDORSEMENT_USE.endorsement), NO_VERSION("endorsements"), leftOut);

    if (endorsementId !== undefined) {
      const raw = items.find((item) => item.endorsementLibId === endorsementId);
      if (!raw) {
        const partly = items.length === reported ? "" : ` Assist read ${items.length} of ${reported}, so the endorsement can still exist.`;
        const reason = items.length === 0 ? `${NO_ENDORSEMENTS}${partly}` : `The library of the open scheme has no endorsement with this id.${partly} Use read_endorsements with no argument to find the id.`;
        return refused(reason, `Found no endorsement ${endorsementId} in the open scheme`);
      }
      const body = plainText(textOrNothing(raw.body) ?? "");
      const parts = Array.from({ length: Math.max(1, Math.ceil(body.length / PAGE_CHARS)) }, (_, index) => body.slice(index * PAGE_CHARS, (index + 1) * PAGE_CHARS));
      const page = pageFrom(parts, from, "part");
      if (!page) return pastEnd(parts.length);
      const item = endorsementItem(raw, insurers.names);
      return {
        state: "done",
        text: sourceText({
          source,
          environment,
          scheme,
          note: joined("One endorsement.", page.complete ? "The body is complete." : `The body is long, so it comes in parts. ${page.note}`, "The body has no formatting, images, or links.", notes),
          data: { endorsement: { ...item, body: page.items.join("") } },
        }),
        line: `Read endorsement ${item.code || item.id}${page.complete ? "" : `, part ${page.from} of ${page.total}`}`,
      };
    }

    const index = items.map((raw) => endorsementItem(raw, insurers.names));
    const page = pageFrom(index, from, "endorsement", undefined, WHOLE_LIST_CHARS);
    if (!page) return pastEnd(items.length);
    return {
      state: "done",
      text: sourceText({ source, environment, scheme, note: joined(page.note, items.length === 0 ? NO_ENDORSEMENTS : "", notes, "The list leaves out the body of each endorsement. Read one endorsement by its id for it.", ENDORSEMENT_COUNTS), data: { counts: endorsementCounts(index), endorsements: page.items } }),
      line: `${readLine(page, "endorsement")}${items.length === reported ? "" : `, but SchemeServe reported ${reported}`}`,
    };
  }),
};

// Lookups

// The rows of one read of a large lookup. The most rows of one read is 250,000 (LOOKUP_ROWS_PAGE_SIZE), but a page of a result
// holds a few hundred rows. A block always starts at a multiple of this number, so two pages of a block use one read.
export const LOOKUP_BLOCK = 1000;

// The most rows of one read (LOOKUP_ROWS_PAGE_SIZE in src/client/data-lookups.ts).
export const LOOKUP_READ_MOST = 250_000;

export const LOOKUP_LEFT_OUT = { folder: "the folder of the lookup" } as const;

export const LOOKUP_USE = {
  lookup: { dataLookupId: "shown", displayName: "shown", columns: "shown", rows: "shown", rowCount: "shown", organiseDirectory: "folder" } satisfies Record<
    keyof LookupRows | "organiseDirectory",
    "shown" | keyof typeof LOOKUP_LEFT_OUT
  >,
} as const;

const LOOKUP_NOTE = "A lookup belongs to the account and has no version. Another scheme can use it too.";

// The block that holds the row at skip. A block with another number of rows than SchemeServe reported is a failure.
export async function lookupBlock(lookupId: number, skip: number, reads: ChatReads, size = LOOKUP_BLOCK): Promise<ReadResult<LookupRows>> {
  const read = await reads.getLookupRows(lookupId, skip, size);
  if (!read.ok) return read;
  const { rows, rowCount } = read.data;
  return rows.length === Math.min(size, Math.max(0, rowCount - skip)) ? read : { ok: false, kind: "incomplete" };
}

// The lookups that the question set names, with the name of each one.
export type NamedLookups = { ok: true; lookups: { id: number; name?: string; nameNotRead?: true }[]; notes: string[] } | { ok: false; failure: ToolFailure };

export async function lookupsOfScheme(scheme: { schemeId: number; version: "saved" | "published" }, reads: ChatReads): Promise<NamedLookups> {
  const set = await reads.getQuestionSet(scheme.schemeId, scheme.version);
  if (!set.ok) return { ok: false, failure: set };
  const ids = lookupIdsOfSet(set.data);
  const names = await namesOf(ids, "lookups", () => reads.listLookups(), ({ dataLookupId, displayName }) => [dataLookupId, displayName]);
  if (!names.ok) return names;
  return {
    ok: true,
    lookups: ids.map((id) => {
      const name = names.names.get(id);
      return name === undefined ? { id, nameNotRead: true } : { id, name };
    }),
    notes: names.notes,
  };
}

// The note on a lookup that the question set does not name (slice 13 Task 20). The id can come from a rule, from a rating, or from a
// guess of the model, and SchemeServe gives each lookup of the account. Empty when the question set names the lookup.
async function notNamedNote(lookupId: number, { schemeId, version }: OpenScheme, reads: ChatReads): Promise<{ ok: true; note: string } | { ok: false; failure: ToolFailure }> {
  const set = await reads.getQuestionSet(schemeId, version);
  if (!set.ok) {
    if (endsSession(set)) return { ok: false, failure: set };
    return { ok: true, note: `Assist could not read the question set, so it does not know if the scheme names this lookup. The kind of failure is ${failureText(set)}.` };
  }
  if (lookupIdsOfSet(set.data).includes(lookupId)) return { ok: true, note: "" };
  return {
    ok: true,
    note: `The ${version === "saved" ? "Saved" : "Published"} question set of the open scheme does not name this lookup. A rule or a rating can still name it. Tell the person so, and do not say that the scheme uses it.`,
  };
}

// The lookup with no real cell (slice 13 Task 49): with "Hide personal data", and with no choice yet. Code reads each row, so that
// no made-up cell is a real one. from has no effect, because the result has no place of a row.
async function hiddenLookup(lookupId: number, { environment, scheme }: { environment: EnvironmentName; scheme: OpenScheme }, reads: ChatReads): Promise<ToolResult> {
  const read = await lookupBlock(lookupId, 0, reads, LOOKUP_READ_MOST);
  if (!read.ok) return lookupNotRead(lookupId, read);
  const named = await notNamedNote(lookupId, scheme, reads);
  if (!named.ok) return failed(LOOKUPS_UNREADABLE, named.failure);
  const { displayName, columns, rows, rowCount } = read.data;
  const { columns: shape, rows: madeUpRows } = madeUpTable(columns, rows, rows.length === rowCount);
  return {
    state: "done",
    text: sourceText({
      source: "one data lookup, with no real row",
      environment,
      scheme,
      note: joined(
        named.note,
        'The person did not choose "Use real data", so you get no row of the lookup. rowCount is the number of its real rows.',
        "Code made up the rows in madeUpRows. They are not in the lookup. Say so when you use them, and never give one as a fact, an option, or an answer.",
        "form is what the cells of a column look like. If the person needs a real row, say that the choice below the message box controls it.",
        LOOKUP_NOTE,
        `The result leaves out ${LOOKUP_LEFT_OUT.folder}.`,
      ),
      data: { lookup: { id: lookupId, name: displayName, columns: shape, rowCount }, madeUpRows },
    }),
    line: `Read the columns of lookup ${displayName || lookupId}, with made-up rows`,
  };
}

function lookupNotRead(lookupId: number, failure: ToolFailure): ToolResult {
  if (failure.kind === NOTES_LOOKUP) return refused("This lookup holds the notes of a scheme. The notes of a scheme are not an ordinary lookup, so this tool does not give its rows. Use read_notes for the notes of the open scheme.", `Did not read lookup ${lookupId}, because it holds notes`);
  if (failure.kind === "http" && (failure.status === 404 || failure.status === 403)) {
    return refused("SchemeServe gives no lookup with this id to this person. Use read_lookups with no argument to find the id.", `Found no lookup ${lookupId}`);
  }
  return failed("Assist could not read the lookup.", failure);
}

const LOOKUPS_UNREADABLE = "Assist could not read the lookups.";

export const readLookups: ChatTool<{ lookupId?: number; from?: number }> = {
  name: "read_lookups",
  class: "read",
  source: "scheme",
  inAddress: true,
  description:
    "Read the lookup tables of the open scheme. With no argument, it gives the id and the name of each lookup that the question set names. With lookupId, it gives the columns and the rows of one lookup. If the person did not choose real data, it gives the columns, the number of rows, and made-up rows.",
  help: "Reads the lookups that the open scheme uses, or the rows of one lookup.",
  schema: {
    type: "object",
    properties: { lookupId: idSchema("The id of one lookup."), from: FROM_SCHEMA },
    required: [],
    additionalProperties: false,
  },
  parse: (value) => numberArgs(value, ["lookupId", "from"]),
  blocked: needsScheme,
  run: onOpenScheme(LOOKUPS_UNREADABLE, async ({ lookupId, from = 1 }, { environment, scheme, hide }, { reads }) => {
    if (lookupId !== undefined && hide === true) return hiddenLookup(lookupId, { environment, scheme }, reads);
    if (lookupId !== undefined) {
      const skip = Math.floor((from - 1) / LOOKUP_BLOCK) * LOOKUP_BLOCK;
      const read = await lookupBlock(lookupId, skip, reads);
      if (!read.ok) return lookupNotRead(lookupId, read);
      const { displayName, columns, rows, rowCount } = read.data;
      if (from > Math.max(rowCount, 1)) return pastEnd(rowCount);
      const named = await notNamedNote(lookupId, scheme, reads);
      if (!named.ok) return failed(LOOKUPS_UNREADABLE, named.failure);
      const page = cutPage(rows.slice(from - 1 - skip), from, rowCount, "row");
      const order =
        rowCount > LOOKUP_BLOCK
          ? "SchemeServe does not give the rows of a large lookup in a fixed order, so a row can be in two pages or in none. Do not say that a value is not in the lookup."
          : "";
      return {
        state: "done",
        text: sourceText({
          source: "one data lookup",
          environment,
          scheme,
          note: joined(named.note, page.note, order, "The values of a row are in the order of the columns. A column with no name has the name Column and its place.", LOOKUP_NOTE, `The result leaves out ${LOOKUP_LEFT_OUT.folder}.`),
          data: { lookup: { id: lookupId, name: displayName, columns }, rows: page.items },
        }),
        line: `${readLine(page, "row")} of lookup ${displayName || lookupId}`,
        // The rows go out with real data only. After a change to "Hide personal data", the result leaves the conversation.
        personal: { complete: false },
      };
    }

    const named = await lookupsOfScheme(scheme, reads);
    if (!named.ok) return failed(LOOKUPS_UNREADABLE, named.failure);
    const page = pageFrom(named.lookups, from, "lookup");
    if (!page) return pastEnd(named.lookups.length);
    return {
      state: "done",
      text: sourceText({
        source: "the data lookups of the open scheme",
        environment,
        scheme,
        note: joined(
          `The list has the lookups that the ${scheme.version} question set names. A rule or a rating can name another lookup.`,
          page.note,
          named.notes,
          LOOKUP_NOTE,
          "nameNotRead is true for a lookup whose name Assist did not read. The list leaves out the columns and the rows. Read one lookup by its id for them.",
        ),
        data: { lookups: page.items },
      }),
      line: readLine(page, "lookup"),
    };
  }),
};

// Ratings

export const RATING_LEFT_OUT = { ids: "the internal ids", order: "the run index of each table and the column number of each item", audit: "who made or changed the rating, and when" } as const;

type RatingUse = "shown" | keyof typeof RATING_LEFT_OUT;

export const RATING_USE = {
  entry: { ratingId: "shown", insurerId: "shown", riskGroupId: "shown", recordType: "shown", effectiveFromDate: "shown", effectiveToDate: "shown" } satisfies Record<keyof RatingEntry, RatingUse>,
  read: { ratingId: "shown", isMainRiskGroup: "shown", runIndexes: "order", body: "shown" } satisfies Record<keyof RatingRead, RatingUse>,
  body: { schemeId: "ids", insurerId: "shown", riskGroupId: "shown", recordType: "shown", effectiveFromDate: "shown", effectiveToDate: "shown", tables: "shown" } satisfies Record<keyof RatingBody, RatingUse>,
  item: { name: "shown", parameter: "shown", value: "shown", rangeMin: "shown", rangeMax: "shown", columnIndex: "order" } satisfies Record<keyof RatingItemBody, RatingUse>,
  // The other fields of GET /ratings/{id} (RatingsApi/Models/Rating.cs:37-66). parseRatingRead does not keep them.
  raw: {
    ...{ masterAccountId: "ids", createdByIp: "audit", createdById: "audit", createdDate: "audit", modifiedLastByIp: "audit", modifiedLastById: "audit" },
    ...{ modifiedLastDate: "audit", deletedByIp: "audit", deletedById: "audit", deletedDate: "audit" },
  } satisfies Record<string, RatingUse>,
} as const;

const COMMERCIAL = "The names, the values, and the ranges are commercial data of the insurer. Use them only to answer the person, and give no more of them than the answer needs.";

export function ratingRows({ body }: RatingRead) {
  return body.tables.flatMap(({ rows }, table) =>
    rows.map(({ conditions, actions }, row) => ({ table: table + 1, row: row + 1, conditions: conditions.map((item) => safeRatingItem("rating condition", item)), actions: actions.map((item) => safeRatingItem("rating action", item)) })),
  );
}

// The rating that Core sent, or undefined when it is another rating or has another form.
export function ratingOf(raw: unknown, ratingId: number, schemeId: number): RatingRead | undefined {
  const read = parseRatingRead(raw);
  return read && read.ratingId === ratingId && read.body.schemeId === schemeId ? read : undefined;
}

export async function readOneRating(ratingId: number, schemeId: number, reads: ChatReads): Promise<{ ok: true; read: RatingRead; raw: unknown } | { ok: false; failure: ToolFailure }> {
  const result = await reads.getRating(ratingId);
  if (!result.ok) return { ok: false, failure: result };
  const read = ratingOf(result.data, ratingId, schemeId);
  if (!read) return { ok: false, failure: { kind: "bad-json" } };
  return { ok: true, read, raw: result.data };
}

export type RatingScope = Pick<RatingEntry, "ratingId" | "insurerId" | "riskGroupId" | "recordType" | "effectiveFromDate" | "effectiveToDate">;

export function ratingScope(entry: RatingScope, insurers: InsurerNames, groups: ReadonlyMap<number, string>) {
  const { ratingId, insurerId, riskGroupId, recordType, effectiveFromDate, effectiveToDate } = entry;
  return {
    id: ratingId,
    insurer: insurerId === null ? undefined : insurerLabel(insurerId, insurers),
    riskGroup: riskGroupId === null ? "Main" : (groups.get(riskGroupId) ?? `Risk group ${riskGroupId}`),
    recordType,
    from: effectiveFromDate,
    to: effectiveToDate,
  };
}

const ratingCounts = (scopes: readonly ReturnType<typeof ratingScope>[]) => ({
  insurer: tally(scopes.map(({ insurer }) => insurer ?? "no insurer")),
  riskGroup: tally(scopes.map(({ riskGroup }) => riskGroup)),
  recordType: tally(scopes.map(({ recordType }) => recordType ?? "no record type")),
});

// Core lists only the ratings of the master account of the person (RatingsApi/DAL/RatingsDb.cs:92, client/ratings.ts).
export const NO_RATINGS = "SchemeServe gave no rating. It gives an empty list also for a scheme of another master account. So do not say that the scheme has no rating.";

const RATING_NOTE = joined(
  NO_VERSION("ratings"),
  "The list leaves out the draft ratings, and the charges in the question set.",
  "from and to are the effective dates. If one is absent, SchemeServe gave no such date.",
);

const RATINGS_UNREADABLE = "Assist could not read the ratings.";

export const readRatings: ChatTool<{ ratingId?: number; from?: number }> = {
  name: "read_ratings",
  class: "read",
  source: "scheme",
  description:
    "Read the ratings of the open scheme. With no argument, it gives the id, the insurer, the risk group, the record type, and the dates of each rating. With ratingId, it gives the rows of one rating with their names and values. The values are commercial data.",
  help: "Reads the ratings of the open scheme, or the rows of one rating.",
  schema: {
    type: "object",
    properties: { ratingId: idSchema("The id of one rating."), from: FROM_SCHEMA },
    required: [],
    additionalProperties: false,
  },
  parse: (value) => numberArgs(value, ["ratingId", "from"]),
  blocked: needsScheme,
  run: onOpenScheme(RATINGS_UNREADABLE, async ({ ratingId, from = 1 }, { environment, scheme }, { reads }) => {
    const list = await reads.listRatings(scheme.schemeId);
    if (!list.ok) return failed(RATINGS_UNREADABLE, list);
    if (ratingId !== undefined && !list.data.some((entry) => entry.ratingId === ratingId)) {
      const reason = list.data.length === 0 ? NO_RATINGS : "The open scheme has no rating with this id. A draft rating is not in the list. Use read_ratings with no argument to find the id.";
      return refused(reason, `Found no rating ${ratingId} in the open scheme`);
    }
    const insurers = await insurerNamesFor(list.data.map((entry) => entry.insurerId), scheme.schemeId, reads);
    if (!insurers.ok) return failed(RATINGS_UNREADABLE, insurers.failure);
    const groups = await riskGroupNamesFor(list.data, scheme.schemeId, reads);
    if (!groups.ok) return failed(RATINGS_UNREADABLE, groups.failure);
    const source = "the ratings of the open scheme";
    const notes = joined(insurers.notes, groups.notes, RATING_NOTE);

    if (ratingId !== undefined) {
      const one = await readOneRating(ratingId, scheme.schemeId, reads);
      if (!one.ok) return failed("Assist could not read the rating.", one.failure);
      const { body, isMainRiskGroup } = one.read;
      const rows = ratingRows(one.read);
      const page = pageFrom(rows, from, "row");
      if (!page) return pastEnd(rows.length);
      const known = { ...RATING_USE.raw, ...RATING_USE.body, ...RATING_USE.read };
      return {
        state: "done",
        text: sourceText({
          source,
          environment,
          scheme,
          note: joined(
            "One rating.",
            COMMERCIAL,
            page.note,
            `The rating has ${counted(body.tables.length, "table")}. The tables are in run order.`,
            "If a range is absent, it is 0 or not set. SchemeServe does not say which one.",
            WITHHELD_NOTE,
            unknownFields([one.raw as Raw], known),
            notes,
            `The result leaves out ${Object.values(RATING_LEFT_OUT).join("; ")}.`,
          ),
          data: {
            commercialData: true,
            rating: ratingScope({ ...body, ratingId, riskGroupId: isMainRiskGroup || body.riskGroupId === 0 ? null : body.riskGroupId }, insurers.names, groups.names),
            rows: page.items,
          },
        }),
        line: `${readLine(page, "row")} of rating ${ratingId} (commercial data)`,
      };
    }

    const scopes = list.data.map((entry) => ratingScope(entry, insurers.names, groups.names));
    const page = pageFrom(scopes, from, "rating");
    if (!page) return pastEnd(list.data.length);
    return {
      state: "done",
      text: sourceText({ source, environment, scheme, note: joined(page.note, list.data.length === 0 ? NO_RATINGS : "", notes, "A rating can be in the list for more than one record type. counts has the number of items of the whole list for each insurer, risk group, and record type. Read one rating by its id for its rows."), data: { counts: ratingCounts(scopes), ratings: page.items } }),
      line: readLine(page, "rating"),
    };
  }),
};
