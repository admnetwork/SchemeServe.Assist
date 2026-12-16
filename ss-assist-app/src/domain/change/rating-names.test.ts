import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import type { ChangeSystemId, OneChange } from "./one-change";
import {
  parseRatingRead,
  planRatingNames,
  RATING_LIMIT_TEXT,
  ratingChangeKey,
  ratingLimits,
  sameRatingContent,
  type RatingBody,
  type RatingRead,
} from "./rating-names";
import { findSystemIdReferences, type OutsideReads, type RatingRecord } from "./system-id-references";

// The ratings of a system id change, slice 15 Task 8. Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 8.
// Contract: docs/core-contract-questions.md, question 28. All names and ids are synthetic.

// Page 1: a Text question Shop, a MultiPage Premises with the columns Address and Floor, and a Text question Bravo.
function ratingSet(): QuestionSet {
  return setWithPages([
    question("Shop", "Text"),
    question("Premises", "MultiPage", [column("Address", "Text"), column("Floor", "Text")]),
    question("Bravo", "Text"),
  ]);
}

type RawItem = { name: string; parameter: string | null; value: string | null; columnIndex: number; rangeMin?: number; rangeMax?: number };
type RawTable = { runIndex: number; rows: { conditions: RawItem[]; actions: RawItem[] }[] };

// A rating as GET /ratings/{id} gives it, with the audit fields that the post body drops.
function rawRating(ratingId: number, tables: RawTable[], options: Partial<{ insurerId: number; riskGroupId: number; isMainRiskGroup: boolean; recordType: string }> = {}) {
  const riskGroupId = options.riskGroupId ?? 0;
  return {
    ratingId,
    schemeId: 55,
    insurerId: options.insurerId ?? 3,
    riskGroupId,
    effectiveFromDate: "2026-01-01T00:00:00",
    isMainRiskGroup: options.isMainRiskGroup ?? riskGroupId === 0,
    recordType: options.recordType ?? "FirstPremium",
    tables,
    createdByIP: "10.0.0.1",
    createdById: 4,
    createdDate: "2026-01-02T00:00:00",
    masterAccountId: 7,
  };
}

function oneTable(conditions: RawItem[], actions: RawItem[] = [{ name: "SetRate", parameter: "Bravo", value: "1.5", columnIndex: 1 }]): RawTable[] {
  return [{ runIndex: 0, rows: [{ conditions, actions }] }];
}

function read(raw: unknown): RatingRead {
  const parsed = parseRatingRead(raw);
  if (parsed === undefined) throw new Error("The rating does not parse.");
  return parsed;
}

function record(raw: ReturnType<typeof rawRating>, draft = false): RatingRecord {
  const items = raw.tables.flatMap((table) => table.rows.flatMap((row) => [...row.conditions, ...row.actions])).map(({ name, parameter, value }) => ({ name, parameter, value }));
  return { ratingId: raw.ratingId, draft, items, ...(draft ? {} : { read: read(raw) }) };
}

function change(formName: string, newName: string, columnName?: string): ChangeSystemId {
  return { op: "change-system-id", formName, newName, ...(columnName === undefined ? {} : { column: columnName }) };
}

function oldId(item: ChangeSystemId): string {
  return item.column === undefined ? item.formName : `${item.formName}_${item.column}`;
}

// Apply the changes as one group, find the references in the ratings, and plan the ratings.
function plan(changes: ChangeSystemId[], ratings: RatingRecord[], set = ratingSet()) {
  const group: OneChange = { op: "change-system-ids", items: changes.map((item, index) => ({ item: index + 1, change: item })) };
  const applied = applyChange(set, group);
  if (!applied.ok) throw new Error(`The group does not apply: ${JSON.stringify(applied.problems)}`);
  const reads: OutsideReads = {
    rules: { status: "read", records: [] },
    ratings: { status: "read", records: ratings },
    endorsements: { status: "read", records: [] },
    emailTemplates: { status: "read", records: [] },
    documentTemplates: { status: "read", records: [] },
  };
  const found = findSystemIdReferences(set, changes.map(oldId), reads);
  return planRatingNames(set, applied.set, ratings, found.references);
}

describe("parseRatingRead", () => {
  it("gives the post body of question 28: the tables in run index order, the rows and items in read order, and no read-only field", () => {
    const raw = rawRating(801, [
      { runIndex: 1, rows: [{ conditions: [], actions: [{ name: "SetFee", parameter: "Bravo", value: "10", columnIndex: 0 }] }] },
      {
        runIndex: 0,
        rows: [
          { conditions: [{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0, rangeMin: 1.25, rangeMax: 9.5 }], actions: [{ name: "SetRate", parameter: "Bravo", value: "2", columnIndex: 1 }] },
          { conditions: [{ name: "Answer", parameter: "Shop", value: "No", columnIndex: 0 }], actions: [{ name: "SetRate", parameter: "Bravo", value: "3", columnIndex: 1 }] },
        ],
      },
    ]);
    const parsed = read(raw);
    expect(parsed.ratingId).toBe(801);
    expect(parsed.isMainRiskGroup).toBe(true);
    expect(parsed.runIndexes).toEqual([1, 0]);
    expect(parsed.body).toEqual<RatingBody>({
      schemeId: 55,
      insurerId: 3,
      riskGroupId: 0,
      recordType: "FirstPremium",
      effectiveFromDate: "2026-01-01T00:00:00",
      tables: [
        {
          rows: [
            { conditions: [{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0, rangeMin: 1.25, rangeMax: 9.5 }], actions: [{ name: "SetRate", parameter: "Bravo", value: "2", columnIndex: 1 }] },
            { conditions: [{ name: "Answer", parameter: "Shop", value: "No", columnIndex: 0 }], actions: [{ name: "SetRate", parameter: "Bravo", value: "3", columnIndex: 1 }] },
          ],
        },
        { rows: [{ conditions: [], actions: [{ name: "SetFee", parameter: "Bravo", value: "10", columnIndex: 0 }] }] },
      ],
    });
    expect(Object.keys(parsed.body).sort()).toEqual(["effectiveFromDate", "insurerId", "recordType", "riskGroupId", "schemeId", "tables"]);
  });

  it.each([
    ["no tables list", { ...rawRating(801, []), tables: "x" }],
    ["no rating id", { ...rawRating(801, oneTable([])), ratingId: undefined }],
    ["a table with no run index", rawRating(801, [{ rows: [] } as unknown as RawTable])],
    ["an item with no column index", rawRating(801, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes" } as RawItem]))],
  ])("gives undefined for a rating with %s", (_name, raw) => {
    expect(parseRatingRead(raw)).toBeUndefined();
  });
});

describe("ratingLimits", () => {
  it("gives no limit for a rating that the post can rebuild exactly", () => {
    expect(ratingLimits(read(rawRating(801, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0, rangeMin: 0.1234 }]))))).toEqual([]);
  });

  it("blocks run indexes that are not 0 to n-1", () => {
    const raw = rawRating(801, [
      { runIndex: 0, rows: [{ conditions: [], actions: [{ name: "SetFee", parameter: "Bravo", value: "1", columnIndex: 0 }] }] },
      { runIndex: 2, rows: [{ conditions: [], actions: [{ name: "SetFee", parameter: "Bravo", value: "2", columnIndex: 0 }] }] },
    ]);
    expect(ratingLimits(read(raw))).toEqual([RATING_LIMIT_TEXT.runIndex]);
  });

  it.each([
    ["true with a risk group above 0", { riskGroupId: 12, isMainRiskGroup: true }],
    ["false with risk group 0", { riskGroupId: 0, isMainRiskGroup: false }],
  ])("blocks a main risk group flag that is %s", (_name, options) => {
    expect(ratingLimits(read(rawRating(801, oneTable([]), options)))).toEqual([RATING_LIMIT_TEXT.mainFlag]);
  });

  it.each([
    ["an empty name", { name: " ", parameter: "Shop", value: "Yes", columnIndex: 0 }],
    ["an empty value", { name: "Answer", parameter: "Shop", value: "", columnIndex: 0 }],
    ["a null value", { name: "Answer", parameter: "Shop", value: null, columnIndex: 0 }],
  ])("blocks %s", (_name, item) => {
    expect(ratingLimits(read(rawRating(801, oneTable([item]))))).toContain(RATING_LIMIT_TEXT.empty);
  });

  it("blocks a range with more than 4 decimal places", () => {
    expect(ratingLimits(read(rawRating(801, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0, rangeMax: 1.23456 }]))))).toEqual([RATING_LIMIT_TEXT.decimals]);
  });

  it("blocks a rating with no table, a table with no row, and a row with no condition and no action", () => {
    expect(ratingLimits(read(rawRating(801, [])))).toEqual([RATING_LIMIT_TEXT.emptyTable]);
    expect(ratingLimits(read(rawRating(801, [{ runIndex: 0, rows: [] }])))).toEqual([RATING_LIMIT_TEXT.emptyTable]);
    expect(ratingLimits(read(rawRating(801, [{ runIndex: 0, rows: [{ conditions: [], actions: [] }] }])))).toEqual([RATING_LIMIT_TEXT.emptyTable]);
  });

  it("blocks an item name that the post does not know, and accepts a name with text after the first colon", () => {
    const raw = rawRating(801, oneTable([{ name: "Answer:Shop", parameter: "Shop", value: "Yes", columnIndex: 0 }], [{ name: "SetSomething", parameter: "Bravo", value: "1", columnIndex: 1 }]));
    expect(ratingLimits(read(raw))).toEqual([RATING_LIMIT_TEXT.unknownName("SetSomething")]);
  });
});

describe("sameRatingContent", () => {
  const body = (actions: RawItem[]) => read(rawRating(801, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 }], actions))).body;

  it("ignores the order of the items of a row with the same column index, and a range of 0", () => {
    const a = body([
      { name: "SetRate", parameter: "Bravo", value: "1", columnIndex: 1 },
      { name: "SetFee", parameter: "Bravo", value: "2", columnIndex: 1 },
    ]);
    const b = body([
      { name: "SetFee", parameter: "Bravo", value: "2", columnIndex: 1 },
      { name: "SetRate", parameter: "Bravo", value: "1", columnIndex: 1, rangeMin: 0 } as RawItem,
    ]);
    expect(sameRatingContent(a, b)).toBe(true);
  });

  it("finds a different value, and a different order of the rows", () => {
    const a = body([{ name: "SetRate", parameter: "Bravo", value: "1", columnIndex: 1 }]);
    expect(sameRatingContent(a, body([{ name: "SetRate", parameter: "Bravo", value: "2", columnIndex: 1 }]))).toBe(false);
    const rows = read(
      rawRating(801, [
        {
          runIndex: 0,
          rows: [
            { conditions: [], actions: [{ name: "SetFee", parameter: "Bravo", value: "1", columnIndex: 0 }] },
            { conditions: [], actions: [{ name: "SetFee", parameter: "Bravo", value: "2", columnIndex: 0 }] },
          ],
        },
      ]),
    ).body;
    expect(sameRatingContent(rows, { ...rows, tables: [{ rows: [...rows.tables[0].rows].reverse() }] })).toBe(false);
  });
});

describe("planRatingNames", () => {
  it("changes the parameter part before the first |, the name after the colon, the placeholders, and the question in a lookup value", () => {
    const raw = rawRating(801, [
      {
        runIndex: 0,
        rows: [
          {
            conditions: [
              { name: "Answer", parameter: "shop|Yes", value: "Yes", columnIndex: 0 },
              { name: "Result:Shop", parameter: null, value: "1", columnIndex: 1 },
            ],
            actions: [
              { name: "SetValue", parameter: "Bravo", value: "[Shop_Value] * 2 + [Amount]", columnIndex: 2 },
              { name: "SetRateFromLookup", parameter: "Premises_Floor|Synthetic rates[Rate]", value: "Shop|Rate", columnIndex: 3 },
            ],
          },
        ],
      },
    ]);
    const result = plan([change("Shop", "Store"), change("Premises", "Floor2", "Floor")], [record(raw)]);
    expect(result.problems).toEqual([]);
    expect(result.edits).toHaveLength(1);
    const [edit] = result.edits;
    expect(edit.ratingId).toBe(801);
    expect(edit.before).toEqual(read(raw).body);
    expect(edit.changes).toEqual([
      { table: 0, row: 0, item: "condition", index: 0, field: "parameter", before: "shop|Yes", after: "Store|Yes" },
      { table: 0, row: 0, item: "condition", index: 1, field: "name", before: "Result:Shop", after: "Result:Store" },
      { table: 0, row: 0, item: "action", index: 0, field: "value", before: "[Shop_Value] * 2 + [Amount]", after: "[Store_Value] * 2 + [Amount]" },
      { table: 0, row: 0, item: "action", index: 1, field: "parameter", before: "Premises_Floor|Synthetic rates[Rate]", after: "Premises_Floor2|Synthetic rates[Rate]" },
      { table: 0, row: 0, item: "action", index: 1, field: "value", before: "Shop|Rate", after: "Store|Rate" },
    ]);
    // Nothing else in the rating changes.
    const expected = structuredClone(read(raw).body);
    const items = expected.tables[0].rows[0];
    items.conditions[0].parameter = "Store|Yes";
    items.conditions[1].name = "Result:Store";
    items.actions[0].value = "[Store_Value] * 2 + [Amount]";
    items.actions[1].parameter = "Premises_Floor2|Synthetic rates[Rate]";
    items.actions[1].value = "Store|Rate";
    expect(edit.after).toEqual(expected);
  });

  it("gives no edit and no problem for a rating that names no old system id", () => {
    const raw = rawRating(801, oneTable([{ name: "Answer", parameter: "Bravo", value: "Yes", columnIndex: 0 }]));
    expect(plan([change("Shop", "Store")], [record(raw)])).toEqual({ edits: [], problems: [] });
  });

  it("blocks a rating when another live rating has the same scheme, insurer, and risk group, of any record type", () => {
    const one = rawRating(801, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 }]));
    const other = rawRating(802, oneTable([{ name: "Answer", parameter: "Bravo", value: "Yes", columnIndex: 0 }]), { recordType: "Renewal" });
    const elsewhere = rawRating(803, oneTable([{ name: "Answer", parameter: "Bravo", value: "Yes", columnIndex: 0 }]), { insurerId: 4 });
    const result = plan([change("Shop", "Store")], [record(one), record(other), record(elsewhere)]);
    expect(result.edits).toEqual([]);
    expect(result.problems).toEqual([{ ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.otherLive(802)] }]);
    expect(RATING_LIMIT_TEXT.otherLive(802)).toContain("Core defect");
  });

  it("blocks a rating that fails a limit of the read", () => {
    const raw = rawRating(801, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 }]), { riskGroupId: 12, isMainRiskGroup: true });
    expect(plan([change("Shop", "Store")], [record(raw)]).problems).toEqual([{ ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.mainFlag] }]);
  });

  it("blocks a rating that Assist could not read in full, and a check of duplicates that Assist cannot make", () => {
    const one = rawRating(801, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 }]));
    const items = { ...record(one) };
    delete items.read;
    const other = record(rawRating(802, oneTable([{ name: "Answer", parameter: "Bravo", value: "Yes", columnIndex: 0 }]), { insurerId: 4 }));
    const otherWithNoRead: RatingRecord = { ratingId: other.ratingId, draft: false, items: other.items };
    expect(plan([change("Shop", "Store")], [items]).problems).toEqual([{ ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.notReadInFull] }]);
    expect(plan([change("Shop", "Store")], [record(one), otherWithNoRead]).problems).toEqual([{ ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.duplicatesUnknown(802)] }]);
  });

  it("blocks a reference that Assist does not change, such as a later part of the parameter", () => {
    const raw = rawRating(801, oneTable([{ name: "YearDiff", parameter: "Bravo|Shop", value: "1", columnIndex: 0 }]));
    expect(plan([change("Shop", "Store")], [record(raw)]).problems).toEqual([{ ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.keepsOld] }]);
  });

  it("blocks a draft rating, because Assist does not change draft ratings", () => {
    const draft = rawRating(901, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 }]));
    expect(plan([change("Shop", "Store")], [record(draft, true)])).toEqual({ edits: [], problems: [{ ratingId: 901, draft: true, reasons: [RATING_LIMIT_TEXT.draft] }] });
  });
});

describe("ratingChangeKey", () => {
  it("names the rating, the table, the row, the item, and the field from 1", () => {
    expect(ratingChangeKey(801, { table: 0, row: 1, item: "action", index: 2, field: "value", before: "a", after: "b" })).toBe("Rating 801 / table 1 / row 2 / action 3 / value");
  });
});
