import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { RATING_CSV_TEXT } from "../../domain/bundle/rating-csv";
import { RATING_IMPORT_TEXT } from "../../domain/bundle/rating-import";
import { RATING_STRIP_TEXT } from "../../domain/bundle/rating-strip";
import { ratingCsvItems } from "../../domain/bundle/rating-lookups";
import { ratingRecord } from "../../domain/bundle/ratings";
import type { Resolve } from "../../domain/bundle/remap";
import type { BundleRecord, ManifestRating } from "../../domain/bundle/types";
import { question, setWithPages, validSet } from "../../../test/question-set-builder";
import { mergeRatingFiles, settleRatingFiles, RATING_FILES_TEXT, ratingFilesOf, type RatingFiles, type RatingFilesInput } from "./rating-files-step";

// The rating files of the ratings step, slice 12 Task 9. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 9. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Interim: mapped CSV files". Each rating is a synthetic read of
// GET /ratings/{id}: scheme 501, insurers 7 and 9, risk group 11. Every target id is the source id plus 1000. No value
// comes from inputs/.

type Json = Record<string, unknown>;

function item(name: string, parameter: string | null, value: string | null, columnIndex: number, range: Json = {}): Json {
  return { name, parameter, value, columnIndex, ...range };
}

function rawRating(ratingId: number, insurerId: number, riskGroupId: number, recordType: string, rows: Json[]): Json {
  return { ratingId, isMainRiskGroup: riskGroupId === 0, schemeId: 501, insurerId, riskGroupId, recordType, effectiveFromDate: "2026-01-01T00:00:00", tables: [{ runIndex: 0, rows }] };
}

type Rating = { record: BundleRecord; entry: ManifestRating };

function recordOf(raw: Json): Rating {
  const result = ratingRecord(raw, new Set([11]), "2026-12-18T10:00:00.000Z");
  if (!result.ok) throw new Error("expected a rating record");
  return result;
}

// 6101: insurer 7, risk group 11. 6102: the main rating of insurer 7, with "£" and a quoted comma. 6103: a range that its
// value text does not give, which a file cannot hold. 6104: insurer 9, which is not on the target scheme.
const R1 = recordOf(rawRating(6101, 7, 11, "First Premium", [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetRate", "Basic_11", "1.5", 1)] }]));
const R2 = recordOf(rawRating(6102, 7, 0, "Renewal", [{ conditions: [item("Answer", "Town", 'B "North", East', 0)], actions: [item("SetValue", "Town", "£25", 1)] }]));
const R3 = recordOf(rawRating(6103, 7, 0, "Adjustment", [{ conditions: [item("Answer", "Town", "5", 0, { rangeMin: 1, rangeMax: 9 })], actions: [item("SetValue", "Town", "2", 1)] }]));
const R4 = recordOf(rawRating(6104, 9, 0, "First Premium", [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SetValue", "Town", "2", 1)] }]));

const resolve: Resolve = (idKind, sourceId) => (["scheme", "insurer", "risk-group"].includes(idKind) && typeof sourceId === "number" ? sourceId + 1000 : undefined);

// The saved set of the target scheme, as Core reads it after Publish: question Town and risk group Buildings (1011).
// The set comes from the valid fixture, so it passes the parser of Core's contract.
const SET = { ...setWithPages([question("Town")]), schemeId: 1501, riskGroups: [{ ...validSet().riskGroups[0], id: 1011, name: "Buildings" }] };

function input(ratings: readonly Rating[], fields: Partial<RatingFilesInput> = {}): RatingFilesInput {
  return {
    ratings: ratings.map(({ record }) => ({ key: `rating:${String(record.unit.sourceId)}`, label: `Rating ${String(record.unit.sourceId)}`, record })),
    leftOut: [],
    entries: ratings.map(({ entry }) => entry),
    resolve,
    questionNames: {},
    schemeId: 1501,
    environment: "dev",
    insurers: [1007],
    set: SET,
    insurerName: (id) => (id === 1007 ? "Synth Insurer" : undefined),
    ...fields,
  };
}

const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes);

describe("ratingFilesOf", () => {
  it("gives one file for each mapped rating, and the list, in one zip", () => {
    const { outcome, files } = ratingFilesOf(input([R1, R2]));
    expect(outcome.state).toBe("done");
    expect(outcome.message).toContain(RATING_FILES_TEXT.done(2, "dev"));
    expect(files?.name).toBe(RATING_FILES_TEXT.zipName("dev", 1501));
    expect(files?.files).toBe(2);
    const zip = unzipSync(files?.bytes ?? new Uint8Array());
    expect(Object.keys(zip)).toEqual([
      "rating-scheme1501-insurer1007-riskgroup1011-first-premium-2026-01-01.csv",
      "rating-scheme1501-insurer1007-riskgroup0-renewal-2026-01-01.csv",
      RATING_FILES_TEXT.listName,
    ]);
  });

  it("puts only target ids in each file and reads each file back to the items of the mapped rating", () => {
    const { files } = ratingFilesOf(input([R1, R2]));
    const zip = unzipSync(files?.bytes ?? new Uint8Array());
    const first = text(zip["rating-scheme1501-insurer1007-riskgroup1011-first-premium-2026-01-01.csv"]);
    expect(ratingCsvItems(first)).toEqual([
      { name: "Answer", parameter: "Town", value: "A" },
      { name: "SetRate", parameter: "Basic_1011", value: "1.5" },
    ]);
    expect(first).not.toContain("Basic_11\"");
    const second = text(zip["rating-scheme1501-insurer1007-riskgroup0-renewal-2026-01-01.csv"]);
    expect(ratingCsvItems(second)).toEqual([
      { name: "Answer", parameter: "Town", value: 'B "North", East' },
      { name: "SetValue", parameter: "Town", value: "£25" },
    ]);
  });

  it("gives the insurer name and the risk group name of each file in the list", () => {
    const { files } = ratingFilesOf(input([R1, R2]));
    const list = text(unzipSync(files?.bytes ?? new Uint8Array())[RATING_FILES_TEXT.listName]).split("\r\n");
    expect(list[0]).toBe('"File","Scheme","Insurer","Insurer name","Risk group","Risk group name","Record type","Effective from","Effective to"');
    expect(list[1]).toBe('"rating-scheme1501-insurer1007-riskgroup1011-first-premium-2026-01-01.csv","1501","1007","Synth Insurer","1011","Buildings","First Premium","2026-01-01T00:00:00",""');
    expect(list[2]).toContain(`"0","${RATING_FILES_TEXT.mainRating}","Renewal"`);
  });

  it("names each rating with no file and its reason: refused by the file builder, blocked, or left out", () => {
    const { outcome, files } = ratingFilesOf(input([R1, R3, R4], { leftOut: [{ label: "Rating 6105", reason: "You left it out." }] }));
    expect(outcome.state).toBe("done");
    expect(files?.files).toBe(1);
    expect(outcome.message).toContain(RATING_FILES_TEXT.refused("Rating 6103", [RATING_CSV_TEXT.range(1, 1, 1, "5", 1, 9)]));
    expect(outcome.message).toContain(RATING_FILES_TEXT.blocked("Rating 6104", [RATING_IMPORT_TEXT.insurer(1009)]));
    expect(outcome.message).toContain(RATING_FILES_TEXT.leftOut("Rating 6105", "You left it out."));
  });

  it("is done with each reason and gives no download when no rating gets a file for a known reason (review O2)", () => {
    const { outcome, files } = ratingFilesOf(input([R3, R4]));
    expect(files).toBeUndefined();
    expect(outcome.state).toBe("done");
    expect(outcome.message).toContain(RATING_FILES_TEXT.noFiles);
    expect(outcome.message).toContain(RATING_FILES_TEXT.blocked("Rating 6104", [RATING_IMPORT_TEXT.insurer(1009)]));
  });

  // Slice 12 Task 10d, review item 1: a missing name makes its table historic for the post only. The rating file keeps
  // each table, also of a First Premium rating with no table left to post.
  it("builds the file of a rating that refers to a name that the saved set does not have", () => {
    const set = { ...SET, questionPages: [] };
    const { outcome, files } = ratingFilesOf(input([R1, R2], { set }));
    expect(outcome.state).toBe("done");
    expect(files?.files).toBe(2);
    expect(outcome.message).not.toContain("Rating 6101 has no file");
    expect(outcome.message).not.toContain(RATING_STRIP_TEXT.noTable);
  });

  it("builds the file of a rating with an item name that Assist does not know", () => {
    const custom = recordOf(rawRating(6107, 7, 0, "Renewal", [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SynthCustomAction", "Town", "2", 1)] }]));
    const { outcome, files } = ratingFilesOf(input([custom]));
    expect(outcome.state).toBe("done");
    expect(files?.files).toBe(1);
    const zip = unzipSync(files?.bytes ?? new Uint8Array());
    expect(ratingCsvItems(text(zip["rating-scheme1501-insurer1007-riskgroup0-renewal-2026-01-01.csv"]))).toEqual([
      { name: "Answer", parameter: "Town", value: "A" },
      { name: "SynthCustomAction", parameter: "Town", value: "2" },
    ]);
  });

  // Slice 12 Task 10e: the value text of a range condition holds the range.
  it("builds the file of a rating whose range conditions give their range in the value text, with the value text as it is", () => {
    const ranged = recordOf(rawRating(6109, 7, 0, "Adjustment", [{ conditions: [item("Answer", "Town", "0.1-499", 0, { rangeMin: 0.1, rangeMax: 499 })], actions: [item("SetValue", "Town", "2", 1)] }]));
    const { outcome, files } = ratingFilesOf(input([ranged]));
    expect(outcome.state).toBe("done");
    expect(files?.files).toBe(1);
    const zip = unzipSync(files?.bytes ?? new Uint8Array());
    expect(ratingCsvItems(text(zip["rating-scheme1501-insurer1007-riskgroup0-adjustment-2026-01-01.csv"]))).toEqual([
      { name: "Answer", parameter: "Town", value: "0.1-499" },
      { name: "SetValue", parameter: "Town", value: "2" },
    ]);
  });

  it("gives no file for a rating whose insurer is not on the target scheme, also with an item name that Assist does not know", () => {
    const custom = recordOf(rawRating(6108, 9, 0, "Renewal", [{ conditions: [item("Answer", "Town", "A", 0)], actions: [item("SynthCustomAction", "Town", "2", 1)] }]));
    const { outcome, files } = ratingFilesOf(input([custom]));
    expect(files).toBeUndefined();
    expect(outcome.message).toContain(RATING_FILES_TEXT.blocked("Rating 6108", [RATING_IMPORT_TEXT.insurer(1009)]));
  });

  // Review O3: a rating whose state differs from the proposal gets a note. A pending rating that is mapped now is the
  // normal path of a new scheme, so it gets no note.
  it("gives one note for a rating with answer texts that SchemeServe stores as a range, and builds its file", () => {
    const metres = (value: string, rangeMin: number) => ({ conditions: [item("Answer", "Town", value, 0, { rangeMin, rangeMax: 0 })], actions: [item("SetValue", "Town", "2", 1)] });
    const { outcome, files } = ratingFilesOf(input([R1, recordOf(rawRating(6105, 7, 0, "Renewal", [metres("1 - 2 metres", 1), metres("5 - 15 miles", 5)]))]));
    expect(outcome.state).toBe("done");
    expect(files?.files).toBe(2);
    expect(outcome.message?.split("\n").slice(1)).toEqual(['Rating 6105 has answers such as "1 - 2 metres", which SchemeServe stores as a range. Check them after the upload.']);
  });

  it("names each rating whose state changed between the proposal and the run", () => {
    const proposed = new Map([
      ["rating:6101", "pending" as const],
      ["rating:6103", "mapped" as const],
      ["rating:6104", "mapped" as const],
    ]);
    const { outcome } = ratingFilesOf(input([R1, R3, R4], { proposed }));
    expect(outcome.message).toContain(RATING_FILES_TEXT.changed("Rating 6104", "mapped", "blocked"));
    expect(outcome.message).toContain(RATING_FILES_TEXT.changed("Rating 6103", "mapped", "refused by the file builder"));
    expect(outcome.message).not.toContain("Rating 6101 was");
  });

  // Slice 12 Task 10b: a rating that the proposal showed as not moved, and that the file builder refuses at run time,
  // did not change its state.
  it("gives no note for a rating that the proposal showed as not moved and that no file can hold", () => {
    const proposed = new Map([["rating:6103", "not moved" as const]]);
    const { outcome } = ratingFilesOf(input([R3], { proposed }));
    expect(outcome.message).not.toContain("Rating 6103 was");
  });

  it("fails and gives no download when the saved set is not a set", () => {
    const { outcome, files } = ratingFilesOf(input([R1], { set: "not a set" }));
    expect(files).toBeUndefined();
    expect(outcome).toEqual({ state: "failed", message: RATING_FILES_TEXT.setUnreadable });
  });

  // Slice 12 Task 10: the step can post First Premium ratings before it gives the files, so the text does not say that it
  // made no write. The person uploads the files only after the import ends.
  it("states that the person must upload each file in the admin site only after the import ends, one for each record type and risk group", () => {
    expect(RATING_FILES_TEXT.done(2, "dev")).toMatch(/admin site of dev only after the last batch of the import ends/);
    expect(RATING_FILES_TEXT.done(2, "dev")).toMatch(/one upload for each record type and risk group/);
    expect(RATING_FILES_TEXT.done(2, "dev")).not.toMatch(/made no write/);
    expect(RATING_FILES_TEXT.noFiles).not.toMatch(/made no write/);
  });

  it("gives no file and no note for a rating that the step posted", () => {
    const { outcome, files } = ratingFilesOf(input([R1, R2], { posted: new Set(["rating:6101"]) }));
    expect(outcome.state).toBe("done");
    expect(files?.files).toBe(1);
    expect(Object.keys(unzipSync(files?.bytes ?? new Uint8Array()))).toEqual(["rating-scheme1501-insurer1007-riskgroup0-renewal-2026-01-01.csv", RATING_FILES_TEXT.listName]);
    expect(outcome.message).not.toContain("Rating 6101");
  });

  it("refuses the file of a rating with a colon in a parameter, with the reason of the file builder", () => {
    const colon = recordOf(rawRating(6106, 7, 0, "Renewal", [{ conditions: [item("Answer", "Town|a:b", "A", 0)], actions: [] }]));
    const { outcome, files } = ratingFilesOf(input([colon]));
    expect(files).toBeUndefined();
    expect(outcome.message).toContain(RATING_FILES_TEXT.refused("Rating 6106", [RATING_IMPORT_TEXT.colon("Answer", "Town|a:b")]));
  });
});

// Slice 19 Task 24: a second Confirm of an import keeps the files of the run before it.
describe("mergeRatingFiles", () => {
  const filesOf = (ratings: Parameters<typeof input>[0]) => ratingFilesOf(input(ratings)).files!;
  const inZip = (files: RatingFiles) => unzipSync(files.bytes);
  const listOf = (files: RatingFiles) => text(inZip(files)[RATING_FILES_TEXT.listName]).split("\r\n").filter(Boolean);

  it("gives the files of both runs in one zip, with one list", () => {
    const [first, second] = [filesOf([R1]), filesOf([R2])];
    const both = mergeRatingFiles(first, second);
    expect(both.files).toBe(2);
    expect(both.name).toBe(first.name);
    const names = both.parts.map(({ entry }) => entry.fileName);
    expect(Object.keys(inZip(both)).sort()).toEqual([...names, RATING_FILES_TEXT.listName].sort());
    expect(listOf(both)).toEqual([...listOf(first), listOf(second)[1]]);
    for (const { entry, bytes } of [...first.parts, ...second.parts]) expect(inZip(both)[entry.fileName]).toEqual(bytes);
  });

  it("replaces the file of a rating when a later run gives a newer one", () => {
    const first = filesOf([R1, R2]);
    const newer = { ...first.parts[0], bytes: new Uint8Array([1, 2]) };
    const both = mergeRatingFiles(first, { ...first, parts: [newer] });
    expect(both.files).toBe(2);
    expect(inZip(both)[newer.entry.fileName]).toEqual(newer.bytes);
    expect(Object.keys(inZip(both)).sort()).toEqual(Object.keys(inZip(first)).sort());
  });

  it("keeps two ratings with the same target as two files, also when they differ only in the end date", () => {
    const later = recordOf({ ...rawRating(6105, 7, 0, "Renewal", [{ conditions: [item("Answer", "Town", 'B "North", East', 0)], actions: [item("SetValue", "Town", "£25", 1)] }]), effectiveToDate: "2026-06-30T00:00:00" });
    const [one, two] = [filesOf([R2]), filesOf([later])];
    const name = one.parts[0].entry.fileName;
    expect(two.parts[0].entry.fileName).toBe(name);
    const both = mergeRatingFiles(one, two);
    expect(both.parts.map(({ entry }) => entry.fileName)).toEqual([name, name.replace(".csv", "-2.csv")]);
    expect(listOf(both)).toHaveLength(3);
    expect(listOf(both)[2]).toContain("2026-06-30");
    // Another run keeps the names.
    expect(mergeRatingFiles(both, two).parts.map(({ entry }) => entry.fileName)).toEqual([name, name.replace(".csv", "-2.csv")]);
  });

  it("drops the file of a rating that SchemeServe accepted, and marks one with a failed or unknown outcome", () => {
    const [first, second] = ["rating:6101", "rating:6102"];
    const held = filesOf([R1, R2]);
    const none = new Set<string>();
    const left = settleRatingFiles(held, { accepted: new Set([first]), unsure: new Set([second]) })!;
    expect(left.parts.map(({ key }) => key)).toEqual([second]);
    expect(Object.keys(inZip(left))).toEqual([held.parts[1].entry.fileName, RATING_FILES_TEXT.listName]);
    expect(listOf(left)[1]).toContain(RATING_FILES_TEXT.unsure);
    expect(listOf(held).join()).not.toContain(RATING_FILES_TEXT.unsure);
    // A newer file has no mark.
    expect(listOf(mergeRatingFiles(left, filesOf([R2])))[1]).not.toContain(RATING_FILES_TEXT.unsure);
    expect(settleRatingFiles(held, { accepted: new Set([first, second]), unsure: none })).toBeUndefined();
    expect(settleRatingFiles(held, { accepted: none, unsure: none })).toBe(held);
    expect(settleRatingFiles(undefined, { accepted: none, unsure: none })).toBeUndefined();
  });

  it("gives one file when a later run gives the same file again", () => {
    const files = filesOf([R1, R2]);
    expect(mergeRatingFiles(files, files).files).toBe(2);
    expect(mergeRatingFiles(undefined, files)).toBe(files);
  });
});
