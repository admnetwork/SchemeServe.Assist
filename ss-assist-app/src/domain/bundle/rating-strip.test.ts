import { describe, expect, it } from "vitest";
import type { RatingBody, RatingItemBody } from "../change/rating-names";
import { question, setWithPages, validSet } from "../../../test/question-set-builder";
import { questionSetRecords } from "./question-set";
import { bundleRatingNames, indexStripKey, RATING_STRIP_TEXT, stripForPost, stripKey } from "./rating-strip";
import type { Resolve } from "./remap";

// The strip of a rating before the post, slice 12 Task 10d. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 10d.
// Spec: docs/specs/doing/slice-12-ratings.md, "Import of scheme 4047 from labs into scheme 88393 on dev". Synthetic names
// only. No value comes from inputs/.

const item = (name: string, parameter: string | null, value: string, columnIndex: number): RatingItemBody => ({ name, parameter, value, columnIndex });

type Row = { conditions: RatingItemBody[]; actions: RatingItemBody[] };

function bodyOf(...tables: Row[][]): RatingBody {
  return { schemeId: 2101, insurerId: 10005, riskGroupId: 19501, recordType: "First Premium", tables: tables.map((rows) => ({ rows })) };
}

const NAMES = ["Years", "Area", "Total", "Basic_19501", "Commission_19501"];

const keepRow: Row = { conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetRate", "Basic_19501", "1.5", 1)] };
const goneRow: Row = { conditions: [item("Answer", "SynthOldQuestion", "A", 0)], actions: [item("SetValue", "SynthOldTotal|x", "1", 1)] };

describe("stripForPost", () => {
  it("strips each table with a question name that the target names do not have, and keeps each other table as it is", () => {
    const body = bodyOf([keepRow], [keepRow, goneRow], [{ conditions: [item("Answer", "area", "B", 0)], actions: [] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.tables).toEqual([{ table: 2, names: ["SynthOldQuestion", "SynthOldTotal"] }]);
    expect(strip.body).toEqual({ ...body, tables: [body.tables[0], body.tables[2]] });
    expect(strip.blocks).toEqual([]);
    expect(strip.covers).toEqual([]);
  });

  it("changes the condition GetCover to Cover in the post body, keeps the parameter, and does not change the bundle body", () => {
    const body = bodyOf([{ conditions: [item("Answer", "Years", "3", 0), item("GetCover", "Total", "1", 1)], actions: [] }], [keepRow]);
    const before = JSON.stringify(body);
    const strip = stripForPost(body, NAMES);
    expect(strip.body.tables[0].rows[0].conditions).toEqual([item("Answer", "Years", "3", 0), item("Cover", "Total", "1", 1)]);
    expect(strip.covers).toEqual([{ table: 1, row: 1, column: 2 }]);
    expect(strip.tables).toEqual([]);
    expect(strip.blocks).toEqual([]);
    expect(JSON.stringify(body)).toBe(before);
  });

  it("changes GetCover first, so a Cover whose parameter the target names do not have makes its table historic", () => {
    const body = bodyOf([{ conditions: [item("GetCover", "SynthOldCover", "1", 0)], actions: [] }], [keepRow]);
    const strip = stripForPost(body, NAMES);
    expect(strip.tables).toEqual([{ table: 1, names: ["SynthOldCover"] }]);
    expect(strip.body.tables).toEqual([{ rows: [keepRow] }]);
    expect(strip.covers).toEqual([]);
    expect(strip.blocks).toEqual([]);
  });

  it("does not change GetCover in an action", () => {
    const body = bodyOf([{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("GetCover", "Total", "1", 1)] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.body.tables[0].rows[0].actions[0].name).toBe("GetCover");
    expect(strip.covers).toEqual([]);
    expect(strip.blocks).toEqual([RATING_STRIP_TEXT.unknownName("GetCover")]);
    expect(strip.unknownTables).toEqual([{ table: 1, names: ["GetCover"], stripped: false }]);
  });

  // Nic, 2026-12-21: an IndexLevel name is not historic, so by default the strip keeps its table. See R23.
  it("does not strip a table with an IndexLevel name of a target rate name by default, and blocks the post with it", () => {
    const body = bodyOf([{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetValue", "Commission_19501_IndexLevel0", "1", 1)] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.tables).toEqual([]);
    expect(strip.indexTables).toEqual([{ table: 1, names: ["Commission_19501_IndexLevel0"], stripped: false }]);
    expect(strip.body).toEqual(body);
    expect(strip.blocks).toEqual([RATING_STRIP_TEXT.reserved("Commission_19501_IndexLevel0")]);
  });

  it("strips an IndexLevel table that the person strips, and then gives no block for it", () => {
    const indexRow: Row = { conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetValue", "Commission_19501_IndexLevel2|x", "1", 1)] };
    const body = bodyOf([keepRow], [indexRow]);
    const strip = stripForPost(body, NAMES, new Set([2]));
    expect(strip.indexTables).toEqual([{ table: 2, names: ["Commission_19501_IndexLevel2"], stripped: true }]);
    expect(strip.body.tables).toEqual([{ rows: [keepRow] }]);
    expect(strip.blocks).toEqual([]);
    expect(strip.tables).toEqual([]);
  });

  it("ignores a person's strip of a table with no IndexLevel name", () => {
    const body = bodyOf([keepRow]);
    expect(stripForPost(body, NAMES, new Set([1])).body).toEqual(body);
  });

  it("gives the key of an IndexLevel table strip from the unit key and the table", () => {
    expect(indexStripKey("rating:6101", 3)).not.toBe(indexStripKey("rating:6101", 2));
    expect(indexStripKey("rating:6101", 3)).toContain("rating:6101");
  });

  it("gives no block for an IndexLevel name in a table that it strips", () => {
    const body = bodyOf([keepRow], [{ conditions: [item("Answer", "SynthOldQuestion", "A", 0)], actions: [item("SetValue", "Commission_19501_IndexLevel0", "1", 1)] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.tables).toEqual([{ table: 2, names: ["SynthOldQuestion"] }]);
    expect(strip.indexTables).toEqual([]);
    expect(strip.blocks).toEqual([]);
  });

  // Task 10f: an unknown name does not make a hard block. By default the strip keeps the table, and the name blocks the
  // post, as for an IndexLevel name.
  it("keeps a table with a condition or action name that is not in Core's enums by default, and blocks the post with it", () => {
    const body = bodyOf([{ conditions: [item("Answer", "Years", "3", 0), item("SynthCondition", null, "1", 1)], actions: [item("RemoveAllEndorsements", null, "", 2), item("SynthAction", null, "1", 3)] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.blocks).toEqual([RATING_STRIP_TEXT.unknownName("SynthCondition"), RATING_STRIP_TEXT.unknownName("SynthAction")]);
    expect(strip.tables).toEqual([]);
    expect(strip.unknownTables).toEqual([{ table: 1, names: ["SynthCondition", "SynthAction"], stripped: false }]);
    expect(strip.body).toEqual(body);
  });

  it("strips a table with an unknown name that the person strips, and then gives no block for it", () => {
    const flagRow: Row = { conditions: [item("SynthFlag", null, "Yes", 0)], actions: [item("SetRate", "Basic_19501", "1", 1)] };
    const body = bodyOf([keepRow], [flagRow]);
    const strip = stripForPost(body, NAMES, new Set([2]));
    expect(strip.unknownTables).toEqual([{ table: 2, names: ["SynthFlag"], stripped: true }]);
    expect(strip.body.tables).toEqual([{ rows: [keepRow] }]);
    expect(strip.blocks).toEqual([]);
    expect(strip.indexTables).toEqual([]);
  });

  it("gives no unknown-name table for a historic table, as the strip removes it", () => {
    const body = bodyOf([keepRow], [{ conditions: [item("Answer", "SynthOldQuestion", "A", 0), item("SynthFlag", null, "1", 1)], actions: [] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.tables).toEqual([{ table: 2, names: ["SynthOldQuestion"] }]);
    expect(strip.unknownTables).toEqual([]);
    expect(strip.blocks).toEqual([]);
  });

  it("gives another strip key when the person strips a table with an unknown name", () => {
    const body = bodyOf([keepRow], [{ conditions: [item("SynthFlag", null, "1", 0)], actions: [] }]);
    expect(stripKey(stripForPost(body, NAMES, new Set([2])))).not.toBe(stripKey(stripForPost(body, NAMES)));
  });

  // Task 10f: Core checks a name with Enum.TryParse (RA/BLL/RatingsService.cs:126-127), which accepts spaces at the start
  // and end. Core accepted the action "RemoveAllEndorsements " at a post (2026-12-21).
  it("trims the spaces of a name before the check, and keeps the name as it is in the post body", () => {
    const body = bodyOf([{ conditions: [item(" Answer", "Years", "3", 0)], actions: [item("RemoveAllEndorsements ", null, "", 1)] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.blocks).toEqual([]);
    expect(strip.unknownTables).toEqual([]);
    expect(strip.body).toEqual(body);
    expect(strip.body.tables[0].rows[0].actions[0].name).toBe("RemoveAllEndorsements ");
  });

  it("trims the spaces of a name before the check for a question name", () => {
    const body = bodyOf([keepRow], [{ conditions: [item("Answer ", "SynthOldQuestion", "A", 0)], actions: [] }]);
    expect(stripForPost(body, NAMES).tables).toEqual([{ table: 2, names: ["SynthOldQuestion"] }]);
  });

  it("trims the spaces of GetCover, and changes only the name GetCover to Cover", () => {
    const body = bodyOf([{ conditions: [item(" GetCover ", "Total", "1", 0)], actions: [] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.body.tables[0].rows[0].conditions[0].name).toBe(" Cover ");
    expect(strip.covers).toEqual([{ table: 1, row: 1, column: 1 }]);
    expect(strip.blocks).toEqual([]);
  });

  it("trims the spaces of a name before the check for an IndexLevel name", () => {
    const body = bodyOf([{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetValue ", "Commission_19501_IndexLevel0", "1", 1)] }]);
    expect(stripForPost(body, NAMES).indexTables).toEqual([{ table: 1, names: ["Commission_19501_IndexLevel0"], stripped: false }]);
  });

  it("matches a name with no case after the cut at |, as Core does", () => {
    const body = bodyOf([{ conditions: [item("Answer", "YEARS|3", "3", 0)], actions: [item("SetRate", "basic_19501", "1", 1)] }]);
    expect(stripForPost(body, NAMES).tables).toEqual([]);
  });

  // Review item 1: no table left blocks the post only. The rating file keeps each table.
  it("blocks the post when each table is historic", () => {
    const strip = stripForPost(bodyOf([goneRow], [goneRow]), NAMES);
    expect(strip.body.tables).toEqual([]);
    expect(strip.tables.map(({ table }) => table)).toEqual([1, 2]);
    expect(strip.blocks).toEqual([RATING_STRIP_TEXT.noTable]);
  });

  it("blocks the post when the person strips the last table, an IndexLevel table", () => {
    const body = bodyOf([{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetValue", "Commission_19501_IndexLevel0", "1", 1)] }]);
    const strip = stripForPost(body, NAMES, new Set([1]));
    expect(strip.body.tables).toEqual([]);
    expect(strip.blocks).toEqual([RATING_STRIP_TEXT.noTable]);
  });

  // Review item 4: each <anything>_IndexLevel<n> name is reserved, whatever its base.
  it("keeps a table with an IndexLevel name of any base, and blocks the post with it", () => {
    const body = bodyOf([{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetValue", "SynthGross_IndexLevel0", "1", 1), item("SetRate", "Basic_99_IndexLevel3", "1", 2)] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.tables).toEqual([]);
    expect(strip.indexTables).toEqual([{ table: 1, names: ["SynthGross_IndexLevel0", "Basic_99_IndexLevel3"], stripped: false }]);
    expect(strip.blocks).toEqual([RATING_STRIP_TEXT.reserved("SynthGross_IndexLevel0"), RATING_STRIP_TEXT.reserved("Basic_99_IndexLevel3")]);
  });

  // Review item 5: Core checks a question reference only when the parameter is not null (RA/BLL/RatingsService.cs:132-134).
  it("does not check an item that refers to a question when its parameter is null", () => {
    const body = bodyOf([{ conditions: [item("Answer", null, "3", 0)], actions: [item("SetValue", null, "1", 1)] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.tables).toEqual([]);
    expect(strip.blocks).toEqual([]);
    expect(strip.body).toEqual(body);
  });

  it("gives the same key to two strips with the same tables and changes, and another key when they differ", () => {
    const body = bodyOf([keepRow, { conditions: [item("GetCover", "Years", "1", 0)], actions: [] }], [goneRow]);
    const a = stripForPost(body, NAMES);
    const b = stripForPost(body, NAMES.map((name) => name.toLowerCase()));
    expect(stripKey(a)).toBe(stripKey(b));
    // The literal key: the tables with their names, the index tables, the unknown tables, and the changed cover cells.
    expect(stripKey(a)).toBe('[[[2,["SYNTHOLDQUESTION","SYNTHOLDTOTAL"]]],[],[],[[1,2,1]]]');
    expect(stripKey(stripForPost(body, [...NAMES, "SynthOldQuestion", "SynthOldTotal"]))).not.toBe(stripKey(a));
    expect(stripKey(undefined)).toBe(stripKey(stripForPost(bodyOf([keepRow]), NAMES)));
  });

  it("gives block texts that say that Assist does not post the rating, and not that it goes in the rating files", () => {
    for (const text of [RATING_STRIP_TEXT.reserved("Commission_19501_IndexLevel0"), RATING_STRIP_TEXT.unknownName("SynthAction"), RATING_STRIP_TEXT.kept]) {
      expect(text).toMatch(/does not post the rating/);
      expect(text).not.toMatch(/rating files/);
    }
    expect(RATING_STRIP_TEXT.noTable).toMatch(/does not post the rating/);
    expect(RATING_STRIP_TEXT.noTable).not.toMatch(/historic|refers to a name|rating files/);
  });
});

// Review item 2a: in a new scheme and in a later batch, the proposal has no target names. The strip of the proposal uses
// the names of the bundle's own question set, built as Core builds them, with the target id of each risk group that the
// import map gives.
describe("bundleRatingNames", () => {
  const SET = {
    ...setWithPages([question("Town")], [question("Zone")]),
    schemeId: 501,
    riskGroups: [
      { ...validSet().riskGroups[0], id: 11, name: "Buildings" },
      { ...validSet().riskGroups[0], id: 12, name: "Contents" },
    ],
  };
  const records = questionSetRecords(SET as unknown as Record<string, unknown>).records;
  const resolve: Resolve = (idKind, sourceId) => (idKind === "risk-group" && sourceId === 11 ? 1011 : undefined);

  it("gives the question names, and the rate names of each risk group with a target id", () => {
    const names = bundleRatingNames(records, resolve) ?? [];
    expect(names).toContain("Town");
    expect(names).toContain("Zone");
    expect(names).toEqual(expect.arrayContaining(["Basic_1011", "Net_1011", "Commission_1011", "CommissionFromInsurer_1011"]));
    expect(names.some((name) => name.endsWith("_11") || name.endsWith("_12"))).toBe(false);
  });

  it("gives no names when the bundle has no question set, or when its set does not parse", () => {
    expect(bundleRatingNames([], resolve)).toBeUndefined();
    expect(bundleRatingNames([{ unit: { kind: "question-set", sourceId: 900 }, sourceIds: [], body: { riskGroups: [{ name: "Buildings" }] } }], resolve)).toBeUndefined();
  });
});
