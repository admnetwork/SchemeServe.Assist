import { describe, expect, it } from "vitest";
import { answers, callFor, dataOf, fails, noteOf, OPEN, portsWith, validSet } from "../../../../test/chat-reads";
import { PAGE_CHARS } from "../index-text";
import { runCall } from "../registry";
import type { ChatReads } from "../tool";
import { ENDORSEMENT_LEFT_OUT, ENDORSEMENT_USE, LOOKUP_BLOCK, LOOKUP_LEFT_OUT, LOOKUP_USE, RATING_LEFT_OUT, RATING_USE } from "./library";

// The tools for the endorsements, the lookups, and the ratings. All names and values are made up.

const INSURERS = answers([{ insurerId: 41, name: "Synthetic Mutual" }]);
const run = (name: string, args: unknown, reads: Partial<ChatReads>) => runCall(callFor(name, args), OPEN, portsWith({ listInsurers: INSURERS, ...reads }));
type Uses = Record<string, Record<string, string>>;
const kindsOf = (uses: Uses) => [...new Set(Object.values(uses).flatMap((fields) => Object.values(fields)).filter((use) => use !== "shown"))].sort();

const endorsement = (id: number, over: Record<string, unknown> = {}) => ({
  endorsementLibId: id, schemeId: 40001, insurerId: 0, title: `Made-up title ${id}`, body: "<p>Thatch: <b>keep</b> a spark arrestor.</p>", type: "Conditions", identifier: `SYN${id}`, orderByField: 3, masterAccountId: 300, createdById: 9, createdByIp: "10.0.0.1", createdDate: "2026-01-01T00:00:00", ...over,
});
const library = (items: Record<string, unknown>[], reported = items.length) => ({ listEndorsements: answers({ items, reported }) });

describe("read_endorsements", () => {
  type Index = { endorsements: Record<string, unknown>[] };

  it("gives an index with no body, with its source and its count", async () => {
    const outcome = await run("read_endorsements", {}, library([endorsement(1), endorsement(2, { insurerId: 41, type: "Memorandum" })]));
    expect(outcome).toMatchObject({ state: "done", line: "Read 2 endorsements" });
    expect(dataOf<Index>(outcome.text).endorsements).toEqual([
      { id: 1, code: "SYN1", title: "Made-up title 1", type: "Conditions", insurer: "Any insurer" },
      { id: 2, code: "SYN2", title: "Made-up title 2", type: "Memorandum", insurer: "Synthetic Mutual" },
    ]);
    expect(dataOf<{ counts: unknown }>(outcome.text).counts).toEqual([
      { insurer: "Any insurer", endorsements: 1, type: { Conditions: 1 } },
      { insurer: "Synthetic Mutual", endorsements: 1, type: { Memorandum: 1 } },
    ]);
    const note = noteOf(outcome.text);
    expect(note).toContain("Source: the endorsement library of the open scheme, on dev.");
    expect(note).toContain("This is the whole list: 2 endorsements.");
    expect(note).toContain("The endorsements have no Saved or Published version, so a change to them has no draft and is live at once.");
    expect(note).toContain("The list leaves out the body of each endorsement.");
  });

  it("gives one endorsement with its body as plain text", async () => {
    const outcome = await run("read_endorsements", { endorsementId: "2" }, library([endorsement(1), endorsement(2)]));
    expect(outcome).toMatchObject({ state: "done", line: "Read endorsement SYN2" });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, endorsement: { id: 2, code: "SYN2", title: "Made-up title 2", type: "Conditions", insurer: "Any insurer", body: "Thatch: keep a spark arrestor." } });
    expect(noteOf(outcome.text)).toContain("The body has no formatting, images, or links.");
  });

  it("gives a long body in parts that join to the whole body", async () => {
    const body = Array.from({ length: PAGE_CHARS / 5 }, (_, n) => `word${n}`).join(" ");
    const reads = library([endorsement(1, { body })]);
    const texts: string[] = [];
    for (let from = 1; from <= 9; from += 1) {
      const outcome = await run("read_endorsements", { endorsementId: 1, from }, reads);
      if (outcome.state === "refused") break;
      expect(noteOf(outcome.text)).toContain("This list is not complete.");
      texts.push(...dataOf<{ endorsement: { body: string } }>(outcome.text).endorsement.body);
    }
    expect(texts.join("")).toBe(body);
  });

  it("says when the list is not complete, and when a record has fields that the tool does not know", async () => {
    const outcome = await run("read_endorsements", {}, library([endorsement(1, { madeUpField: "x" })], 4));
    expect(outcome.line).toBe("Read 1 endorsement, but SchemeServe reported 4");
    expect(noteOf(outcome.text)).toContain("SchemeServe reported 4 endorsements, and Assist read 1. So the list is not complete.");
    expect(noteOf(outcome.text)).toContain("1 field that this tool does not know is not in the result.");
    const absent = await run("read_endorsements", { endorsementId: 9 }, library([endorsement(1)], 4));
    expect(absent.state).toBe("refused");
    expect(absent.text).toContain("Assist read 1 of 4");
  });

  it("gives the ids when it cannot read the insurer names, and says so", async () => {
    const outcome = await run("read_endorsements", {}, { ...library([endorsement(1, { insurerId: 41 })]), listInsurers: fails("http", 500) });
    expect(dataOf<Index>(outcome.text).endorsements[0].insurer).toBe("Insurer 41");
    expect(noteOf(outcome.text)).toContain("Assist could not read the names of the insurers (http, status 500).");
  });

  it("with no endorsement, says that the scheme can be of another account", async () => {
    for (const args of [{}, { endorsementId: 1 }]) {
      const { text } = await run("read_endorsements", args, library([]));
      expect(text).toContain("SchemeServe gave no endorsement. It gives an empty list also for a scheme of another master account that is not shared. So do not say that the scheme has no endorsement.");
    }
  });

  it("says when SchemeServe gives no name for an insurer", async () => {
    const { text } = await run("read_endorsements", {}, library([endorsement(1, { insurerId: 77 }), endorsement(2, { insurerId: 41 })]));
    expect(dataOf<Index>(text).endorsements[0].insurer).toBe("Insurer 77");
    expect(noteOf(text)).toContain("SchemeServe gave no name for 1 of the insurers. It lists only those of the master account of the person. The list gives the id.");
  });

  it("refuses an id that is not in the library of the scheme", async () => {
    expect(await run("read_endorsements", { endorsementId: 9 }, library([endorsement(1)]))).toMatchObject({ state: "refused", line: "Found no endorsement 9 in the open scheme" });
  });
});

const LOOKUPS = answers([{ dataLookupId: 71, displayName: "Made-up postcodes" }, { dataLookupId: 72, displayName: "Made-up trades" }]);
function setWithLookups(...ids: number[]) {
  const set = validSet() as { questionPages: { questions: Record<string, unknown>[] }[] };
  ids.forEach((id, index) => (set.questionPages[0].questions[index].fileLookup = String(id)));
  return answers(set);
}
const rowsFrom = (count: number) => async (_id: number, skip: number, size: number) =>
  ({ ok: true, data: { dataLookupId: 71, displayName: "Made-up postcodes", columns: ["Area", "Band"], rows: Array.from({ length: Math.max(0, Math.min(size, count - skip)) }, (_, n) => [`A${skip + n + 1}`, null]), rowCount: count } }) as const;

describe("read_lookups", () => {
  it("gives the lookups that the open question set names, and says that others can exist", async () => {
    const outcome = await run("read_lookups", {}, { getQuestionSet: setWithLookups(72, 99), listLookups: LOOKUPS });
    expect(outcome).toMatchObject({ state: "done", line: "Read 2 lookups" });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, lookups: [{ id: 72, name: "Made-up trades" }, { id: 99, nameNotRead: true }] });
    const note = noteOf(outcome.text);
    expect(note).toContain("The list has the lookups that the saved question set names.");
    expect(note).toContain("A rule or a rating can name another lookup.");
    expect(note).toContain("SchemeServe gave no name for 1 of the lookups. It lists only those of the master account of the person.");
    expect(note).toContain("A lookup belongs to the account and has no version.");
  });

  it("gives the rows of one lookup with the column names, and the count", async () => {
    const outcome = await run("read_lookups", { lookupId: 71 }, { getLookupRows: rowsFrom(3) });
    expect(outcome).toMatchObject({ state: "done", line: "Read 3 rows of lookup Made-up postcodes" });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, lookup: { id: 71, name: "Made-up postcodes", columns: ["Area", "Band"] }, rows: [["A1", null], ["A2", null], ["A3", null]] });
    expect(noteOf(outcome.text)).toContain("This is the whole list: 3 rows.");
  });

  // Slice 13 Task 20. The id can come from a rule, from a rating, or from a guess of the model.
  it.each([false, true])("says when the question set does not name the lookup that the call asks for (hide: %s)", async (hide) => {
    const NOT_NAMED = "The Saved question set of the open scheme does not name this lookup.";
    const read = (getQuestionSet: ChatReads["getQuestionSet"]) => runCall(callFor("read_lookups", { lookupId: 71 }), { ...OPEN, hide }, portsWith({ getLookupRows: rowsFrom(3), getQuestionSet }));
    const other = await read(setWithLookups(72));
    expect(other.state).toBe("done");
    expect(noteOf(other.text)).toContain(NOT_NAMED);
    expect(noteOf((await read(setWithLookups(72, 71))).text)).not.toContain("does not name");
    const unread = await read(fails("http", 500));
    expect(unread.state).toBe("done");
    expect(noteOf(unread.text)).toContain("Assist could not read the question set, so it does not know if the scheme names this lookup.");
    expect(noteOf(unread.text)).not.toContain(NOT_NAMED);
    expect(await read(fails("session-ended", 401))).toMatchObject({ state: "failed", failure: { kind: "session-ended" } });
  });

  it("reads a large lookup in blocks, gives every row once, and says that the order can change", async () => {
    const total = LOOKUP_BLOCK + 5;
    const asked: number[] = [];
    const rows = rowsFrom(total);
    const getLookupRows: ChatReads["getLookupRows"] = (id, skip, size) => {
      asked.push(skip);
      return rows(id, skip, size);
    };
    const seen: string[] = [];
    for (let from = 1; from <= total; ) {
      const outcome = await run("read_lookups", { lookupId: 71, from }, { getLookupRows });
      expect(noteOf(outcome.text)).toContain("SchemeServe does not give the rows of a large lookup in a fixed order");
      const { rows: given } = dataOf<{ rows: string[][] }>(outcome.text);
      seen.push(...given.map(([area]) => area));
      from += given.length;
    }
    expect(seen).toEqual(Array.from({ length: total }, (_, n) => `A${n + 1}`));
    expect(new Set(asked)).toEqual(new Set([0, LOOKUP_BLOCK]));
    expect((await run("read_lookups", { lookupId: 71, from: total + 1 }, { getLookupRows })).state).toBe("refused");
  });

  it("does not say that a block is whole when it has fewer rows than SchemeServe reported", async () => {
    const short: ChatReads["getLookupRows"] = async () => ({ ok: true, data: { dataLookupId: 71, displayName: "Short", columns: ["A"], rows: [["1"]], rowCount: 3 } });
    expect(await run("read_lookups", { lookupId: 71 }, { getLookupRows: short })).toMatchObject({ state: "failed", failure: { kind: "incomplete" } });
  });

  it.each([404, 403])("refuses a lookup that SchemeServe does not give (status %s)", async (status) => {
    expect(await run("read_lookups", { lookupId: 7 }, { getLookupRows: fails("http", status) })).toMatchObject({ state: "refused", line: "Found no lookup 7" });
  });

  it("gives the ids when it cannot read the names, and fails when it cannot read the question set", async () => {
    const outcome = await run("read_lookups", {}, { getQuestionSet: setWithLookups(72), listLookups: fails("incomplete", 200) });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, lookups: [{ id: 72, nameNotRead: true }] });
    expect(noteOf(outcome.text)).toContain("Assist could not read the names of the lookups (incomplete, status 200).");
    expect((await run("read_lookups", {}, { getQuestionSet: fails("http", 500), listLookups: LOOKUPS })).state).toBe("failed");
  });
});

const ENTRY = { ratingId: 901, insurerId: 41, riskGroupId: null, recordType: "firstPremium" };
const SECRET = "synthetic-secret-0002";
const rating = (rows = 1) => ({
  ratingId: 901, schemeId: 40001, insurerId: 41, riskGroupId: 0, recordType: "FirstPremium", isMainRiskGroup: true, effectiveFromDate: "2026-01-01T00:00:00", masterAccountId: 7, createdById: 4, createdByIP: "10.0.0.1", createdDate: "2026-01-02T00:00:00",
  tables: [
    { runIndex: 0, rows: Array.from({ length: rows }, (_, n) => ({ conditions: [{ name: "Answer", parameter: "RoofType", value: `Thatched ${n}`, columnIndex: 0, rangeMin: 1.5, rangeMax: 9 }], actions: [{ name: "SetRate", parameter: "RoofRate", value: "2.75", columnIndex: 1 }] })) },
    { runIndex: 1, rows: [{ conditions: [], actions: [{ name: "GetApiResponse", parameter: `Q|https|example.invalid|user|${SECRET}`, value: SECRET, columnIndex: 0 }, { name: `ApiRequest:${SECRET}`, parameter: null, value: "{}", columnIndex: 1 }, { name: "PostcodePerilsInsurerLookup", parameter: `Q|user|${SECRET}`, value: "x", columnIndex: 2 }] }] },
  ],
});
const GROUPS = answers([{ riskGroupId: 12, schemeId: 40001, name: "Contents", defaultInsurer: 0 }]);
const ratings = { listRatings: answers([ENTRY, { ...ENTRY, ratingId: 902, riskGroupId: 12, effectiveFromDate: "2026-02-01T00:00:00" }]), listRiskGroups: GROUPS, getRating: answers(rating()) };

describe("read_ratings", () => {
  it("gives an index with the insurer, the risk group, the record type, and the dates", async () => {
    const outcome = await run("read_ratings", {}, ratings);
    expect(outcome).toMatchObject({ state: "done", line: "Read 2 ratings" });
    expect(dataOf(outcome.text)).toEqual({
      scheme: OPEN.scheme,
      counts: { insurer: { "Synthetic Mutual": 2 }, riskGroup: { Contents: 1, Main: 1 }, recordType: { firstPremium: 2 } },
      ratings: [
        { id: 901, insurer: "Synthetic Mutual", riskGroup: "Main", recordType: "firstPremium" },
        { id: 902, insurer: "Synthetic Mutual", riskGroup: "Contents", recordType: "firstPremium", from: "2026-02-01T00:00:00" },
      ],
    });
    expect(noteOf(outcome.text)).toContain("The list leaves out the draft ratings");
    expect(noteOf(outcome.text)).toContain("The ratings have no Saved or Published version, so a change to them has no draft and is live at once.");
  });

  it("gives the names and the values of one rating, and marks them as commercial data", async () => {
    const outcome = await run("read_ratings", { ratingId: 901 }, ratings);
    expect(outcome).toMatchObject({ state: "done", line: "Read 2 rows of rating 901 (commercial data)" });
    const data = dataOf<{ commercialData: boolean; rating: unknown; rows: unknown[] }>(outcome.text);
    expect(data.commercialData).toBe(true);
    expect(data.rows[0]).toEqual({
      table: 1,
      row: 1,
      conditions: [{ name: "Answer", parameter: "RoofType", value: "Thatched 0", rangeMin: 1.5, rangeMax: 9 }],
      actions: [{ name: "SetRate", parameter: "RoofRate", value: "2.75" }],
    });
    const note = noteOf(outcome.text);
    expect(note).toContain("The names, the values, and the ranges are commercial data of the insurer.");
    expect(note).toContain("If a range is absent, it is 0 or not set. SchemeServe does not say which one.");
  });

  it("holds back the items that can hold a password, and says so", async () => {
    const outcome = await run("read_ratings", { ratingId: 901 }, ratings);
    expect(outcome.text).not.toContain(SECRET);
    const { rows } = dataOf<{ rows: { actions: unknown[] }[] }>(outcome.text);
    expect(rows[1].actions).toEqual([{ name: "GetApiResponse", withheld: true }, { name: "ApiRequest", withheld: true }, { name: "PostcodePerilsInsurerLookup", withheld: true }]);
    expect(noteOf(outcome.text)).toContain("withheld is true");
  });

  it("with no rating, says that the scheme can be of another account", async () => {
    for (const args of [{}, { ratingId: 901 }]) {
      const { text } = await run("read_ratings", args, { listRatings: answers([]) });
      expect(text).toContain("SchemeServe gave no rating. It gives an empty list also for a scheme of another master account. So do not say that the scheme has no rating.");
    }
    expect((await run("read_ratings", {}, ratings)).text).not.toContain("another master account");
  });

  it("gives a large rating in pages of rows", async () => {
    const reads = { ...ratings, getRating: answers(rating(900)) };
    const first = await run("read_ratings", { ratingId: 901 }, reads);
    const { rows } = dataOf<{ rows: { row: number }[] }>(first.text);
    expect(rows.length).toBeLessThan(901);
    expect(first.line).toBe(`Read rows 1 to ${rows.length} of 901 of rating 901 (commercial data)`);
    const next = await run("read_ratings", { ratingId: 901, from: rows.length + 1 }, reads);
    expect(dataOf<{ rows: { row: number }[] }>(next.text).rows[0].row).toBe(rows.length + 1);
  });

  it("reads no rating that is not in the list of the scheme", async () => {
    let asked = 0;
    const getRating: ChatReads["getRating"] = async () => {
      asked += 1;
      return { ok: true, data: rating() };
    };
    expect(await run("read_ratings", { ratingId: 7 }, { ...ratings, getRating })).toMatchObject({ state: "refused", line: "Found no rating 7 in the open scheme" });
    expect(asked).toBe(0);
  });

  it("does not take a rating of another id or in another form", async () => {
    for (const data of [{ ...rating(), ratingId: 5 }, { ratingId: 901 }]) {
      expect(await run("read_ratings", { ratingId: 901 }, { ...ratings, getRating: answers(data) })).toMatchObject({ state: "failed", failure: { kind: "bad-json" } });
    }
  });

  it("gives the id of a risk group when it cannot read the names, and says so", async () => {
    const outcome = await run("read_ratings", {}, { ...ratings, listRiskGroups: fails("http", 403) });
    expect(dataOf<{ ratings: { riskGroup: string }[] }>(outcome.text).ratings[1].riskGroup).toBe("Risk group 12");
    expect(noteOf(outcome.text)).toContain("Assist could not read the names of the risk groups (http, status 403).");
  });
});

describe("each tool of the library", () => {
  it.each([
    ["read_endorsements", { listEndorsements: fails("http", 500) }],
    ["read_lookups", { getQuestionSet: fails("http", 500) }],
    ["read_ratings", { listRatings: fails("http", 500) }],
  ])("%s gives a failed read as a failure, and needs an open scheme", async (name, reads) => {
    expect(await run(name, {}, reads)).toMatchObject({ state: "failed", failure: { kind: "http", status: 500 } });
    expect(await runCall(callFor(name, {}), { environment: "dev" }, portsWith({}))).toMatchObject({ state: "refused", line: "No scheme is open. Open a scheme first." });
  });

  // The names of a part are a smaller read. A session that ends there ends the turn too.
  it.each([
    ["read_endorsements", { ...library([endorsement(1, { insurerId: 41 })]), listInsurers: fails("session-ended", 401) }],
    ["read_lookups", { getQuestionSet: setWithLookups(71), listLookups: fails("session-ended", 401) }],
    ["read_ratings", { ...ratings, listRiskGroups: fails("signed-out") }],
  ])("%s fails when the session ended in the read of the names", async (name, reads) => {
    expect((await run(name, {}, reads)).state).toBe("failed");
  });

  it.each([
    ["read_endorsements", { endorsementId: 0 }],
    ["read_endorsements", { id: 1 }],
    ["read_lookups", { lookupId: "71 " }],
    ["read_lookups", { lookupId: [71] }],
    ["read_ratings", { ratingId: 1.5 }],
    ["read_ratings", { ratingId: 901, values: "true" }],
  ])("%s refuses %j", async (name, args) => {
    expect((await run(name, args, {})).text).toContain("The arguments are wrong.");
  });

  it.each([
    ["read_endorsements", { endorsementId: 1 }, library([endorsement(1)]), ENDORSEMENT_USE, ENDORSEMENT_LEFT_OUT],
    ["read_lookups", { lookupId: 71 }, { getLookupRows: rowsFrom(1) }, LOOKUP_USE, LOOKUP_LEFT_OUT],
    ["read_ratings", { ratingId: 901 }, ratings, RATING_USE, RATING_LEFT_OUT],
  ] as [string, unknown, Partial<ChatReads>, Uses, Record<string, string>][])("%s names each kind of field that it leaves out", async (name, args, reads, uses, leftOut) => {
    expect(kindsOf(uses)).toEqual(Object.keys(leftOut).sort());
    const note = noteOf((await run(name, args, reads)).text);
    for (const kind of Object.values(leftOut)) expect(note).toContain(kind);
  });

  it.each(Object.entries(ENDORSEMENT_USE.endorsement).filter(([, use]) => use === "shown").map(([field]) => field))("read_endorsements shows %s", async (field) => {
    const base = endorsement(1) as Record<string, unknown>;
    const id = field === "endorsementLibId" ? 2 : 1;
    const changed = { ...base, [field]: typeof base[field] === "number" ? 2 : "Changed" };
    const before = await run("read_endorsements", { endorsementId: 1 }, library([base]));
    expect((await run("read_endorsements", { endorsementId: id }, library([changed]))).text).not.toBe(before.text);
  });
});
