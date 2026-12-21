import { describe, expect, it } from "vitest";
import type { RatingBody, RatingItemBody } from "../change/rating-names";
import { indexStripKey, RATING_STRIP_TEXT, stripForPost } from "./rating-strip";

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

  it("blocks the post for a condition or action name that is not in Core's enums, and not for RemoveAllEndorsements", () => {
    const body = bodyOf([{ conditions: [item("Answer", "Years", "3", 0), item("SynthCondition", null, "1", 1)], actions: [item("RemoveAllEndorsements", null, "", 2), item("SynthAction", null, "1", 3)] }]);
    const strip = stripForPost(body, NAMES);
    expect(strip.blocks).toEqual([RATING_STRIP_TEXT.unknownName("SynthCondition"), RATING_STRIP_TEXT.unknownName("SynthAction")]);
    expect(strip.tables).toEqual([]);
  });

  it("matches a name with no case after the cut at |, as Core does", () => {
    const body = bodyOf([{ conditions: [item("Answer", "YEARS|3", "3", 0)], actions: [item("SetRate", "basic_19501", "1", 1)] }]);
    expect(stripForPost(body, NAMES).tables).toEqual([]);
  });

  it("leaves no table when each table is historic", () => {
    const strip = stripForPost(bodyOf([goneRow], [goneRow]), NAMES);
    expect(strip.body.tables).toEqual([]);
    expect(strip.tables.map(({ table }) => table)).toEqual([1, 2]);
  });

  it("gives block texts that say that Assist does not post the rating, and not that it goes in the rating files", () => {
    for (const text of [RATING_STRIP_TEXT.reserved("Commission_19501_IndexLevel0"), RATING_STRIP_TEXT.unknownName("SynthAction"), RATING_STRIP_TEXT.kept]) {
      expect(text).toMatch(/does not post the rating/);
      expect(text).not.toMatch(/rating files/);
    }
    expect(RATING_STRIP_TEXT.noTable).toMatch(/blocked/);
  });
});
