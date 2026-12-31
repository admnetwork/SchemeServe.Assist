import { describe, expect, it } from "vitest";
import { column, question, setWithPages } from "../../../test/question-set-builder";
import type { QuestionSet } from "../question-set/types";
import { applyChange } from "./apply";
import type { ChangeSystemId, OneChange } from "./one-change";
import { buildWritePlan } from "./write-steps";
import {
  applyRatingChanges,
  parseRatingRead,
  planRatingNames,
  RATING_LIMIT_TEXT,
  ratingChangeKey,
  ratingLimits,
  readsAsPosted,
  sameRatingContent,
  type RatingBody,
  type RatingRead,
  checkedQuestionNames,
  unknownItemNames,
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
    ["a record type that is not a string", { ...rawRating(801, oneTable([])), recordType: 1 }],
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

  it("ignores the order of the items of a row with the same column index that set another name, and a range of 0", () => {
    const a = body([
      { name: "SetRate", parameter: "Bravo", value: "1", columnIndex: 1 },
      { name: "SetFee", parameter: "Alpha", value: "2", columnIndex: 1 },
    ]);
    const b = body([
      { name: "SetFee", parameter: "Alpha", value: "2", columnIndex: 1 },
      { name: "SetRate", parameter: "Bravo", value: "1", columnIndex: 1, rangeMin: 0 } as RawItem,
    ]);
    expect(sameRatingContent(a, b)).toBe(true);
  });

  // The last action gives the value (F19 in engine-facts.ts). SchemeServe orders the actions by the column index only, so two actions with
  // the same index have no order, and a correct post can read back in another one.
  it("compares two actions that set the same name by their column index, and gives no order to the same index", () => {
    const rate = { name: "SetRate", parameter: "Bravo", value: "1", columnIndex: 1 };
    const fee = { name: "SetFee", parameter: "bravo|1", value: "2", columnIndex: 1 };
    const lookup = { name: "SetFeeFromLookup", parameter: "Table", value: "Bravo|x", columnIndex: 1 };
    expect(sameRatingContent(body([rate, fee]), body([fee, rate]))).toBe(true);
    expect(sameRatingContent(body([rate, lookup]), body([lookup, rate]))).toBe(true);
    expect(sameRatingContent(body([rate, { ...fee, columnIndex: 2 }]), body([fee, { ...rate, columnIndex: 2 }]))).toBe(false);
  });

  it("finds a main flag that a post of the content cannot give", () => {
    const raw = rawRating(801, oneTable([], [{ name: "SetFee", parameter: "Bravo", value: "1", columnIndex: 1 }]));
    const live = read(raw);
    expect(readsAsPosted(live, live.body)).toBe(true);
    expect(readsAsPosted({ ...live, isMainRiskGroup: !live.isMainRiskGroup }, live.body)).toBe(false);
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

const part = (n: number) => ({ kind: "part", part: n }) as const;
const placeholder = (n: number) => ({ kind: "placeholder", n }) as const;
const AFTER_COLON = { kind: "after-colon" } as const;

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
      { table: 0, row: 0, item: "condition", index: 0, field: "parameter", slot: part(0), before: "shop", after: "Store" },
      { table: 0, row: 0, item: "condition", index: 1, field: "name", slot: AFTER_COLON, before: "Shop", after: "Store" },
      { table: 0, row: 0, item: "action", index: 0, field: "value", slot: placeholder(0), before: "[Shop_Value]", after: "[Store_Value]" },
      { table: 0, row: 0, item: "action", index: 1, field: "parameter", slot: part(0), before: "Premises_Floor", after: "Premises_Floor2" },
      { table: 0, row: 0, item: "action", index: 1, field: "value", slot: part(0), before: "Shop", after: "Store" },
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
    expect(applyRatingChanges(read(raw).body, edit.changes)).toEqual(expected);
  });

  it("gives no edit and no problem for a rating that names no old system id", () => {
    const raw = rawRating(801, oneTable([{ name: "Answer", parameter: "Bravo", value: "Yes", columnIndex: 0 }]));
    expect(plan([change("Shop", "Store")], [record(raw)])).toEqual({ edits: [], problems: [] });
  });

  it("changes both question parts of a date difference", () => {
    const raw = rawRating(801, oneTable([{ name: "YearDiff", parameter: "Bravo|Shop", value: "1", columnIndex: 0 }]));
    const result = plan([change("Shop", "Store")], [record(raw)]);
    expect(result.problems).toEqual([]);
    expect(result.edits[0].changes).toEqual([{ table: 0, row: 0, item: "condition", index: 0, field: "parameter", slot: part(1), before: "Shop", after: "Store" }]);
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

  it("blocks a draft rating, because Assist does not change draft ratings", () => {
    const draft = rawRating(901, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 }]));
    expect(plan([change("Shop", "Store")], [record(draft, true)])).toEqual({ edits: [], problems: [{ ratingId: 901, draft: true, reasons: [RATING_LIMIT_TEXT.draft] }] });
  });
});

// The review of Task 8, R2: Assist changes a name only where the item grammar holds a question name or a placeholder
// (RatingsApi/BLL/RatingsService.cs:462-543). Every other match blocks the rating.
describe("planRatingNames: the places that hold a question name", () => {
  it.each([
    ["a lookup name of BrokerPostcodeArea", { name: "BrokerPostcodeArea", parameter: "Shop", value: "A", columnIndex: 0 }],
    ["a lookup column after the first part", { name: "AnswerLookup", parameter: "Bravo|Rates[Shop]", value: "A", columnIndex: 0 }],
    ["the excess name of AddExcess", { name: "AddExcess", parameter: "Shop", value: "10", columnIndex: 0 }],
    ["the lookup name of SetNextValueFromLookupAndDelete", { name: "SetNextValueFromLookupAndDelete", parameter: "Shop", value: "Bravo", columnIndex: 0 }],
    ["a placeholder in the lookup column value of IncludeEndorsementsFromLookup", { name: "IncludeEndorsementsFromLookup", parameter: "Bravo|Rates", value: "[Shop]", columnIndex: 0 }],
  ])("blocks %s that names an old system id", (_name, item) => {
    const action = !["BrokerPostcodeArea", "AnswerLookup"].includes(item.name);
    const raw = rawRating(801, action ? oneTable([], [item]) : oneTable([item]));
    expect(plan([change("Shop", "Store")], [record(raw)])).toEqual({ edits: [], problems: [{ ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.unhandled] }] });
  });
});

// The review of Task 8, C1: in a swap or a chain, the old name of one change is the new name of another. So a name that
// Assist does not change still names a question of the set after the change, but the wrong one. Each position that the
// finder finds in the set before the change must be one that Assist changes, or the rating blocks.
describe("planRatingNames: a swap and a chain", () => {
  function swapSet(): QuestionSet {
    return setWithPages([question("Shop", "Text"), question("Bravo", "Text"), question("Occupation", "Text")]);
  }

  it("changes each question name of a swap", () => {
    const raw = rawRating(801, oneTable([
      { name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 },
      { name: "YearDiff", parameter: "Occupation|Shop", value: "1", columnIndex: 1 },
    ], [{ name: "SetRate", parameter: "Bravo", value: "1", columnIndex: 2 }]));
    const result = plan([change("Shop", "Bravo"), change("Bravo", "Shop")], [record(raw)], swapSet());
    expect(result.problems).toEqual([]);
    const row = result.edits[0].after.tables[0].rows[0];
    expect(row.conditions.map((item) => item.parameter)).toEqual(["Bravo", "Occupation|Bravo"]);
    expect(row.actions[0].parameter).toBe("Shop");
  });

  it("blocks a swap when an old name sits in a place that Assist does not change", () => {
    const raw = rawRating(801, oneTable([
      { name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 },
      { name: "AnswerLookup", parameter: "Occupation|Shop", value: "A", columnIndex: 1 },
    ]));
    expect(plan([change("Shop", "Bravo"), change("Bravo", "Shop")], [record(raw)], swapSet()).problems).toEqual([
      { ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.unhandled] },
    ]);
  });

  it("changes each question name of a chain", () => {
    const raw = rawRating(801, oneTable([
      { name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 },
      { name: "Answer", parameter: "Bravo", value: "Yes", columnIndex: 1 },
    ], [{ name: "SetRate", parameter: "Occupation", value: "[Bravo_Value]", columnIndex: 2 }]));
    const result = plan([change("Shop", "Bravo"), change("Bravo", "Charlie")], [record(raw)], swapSet());
    expect(result.problems).toEqual([]);
    const row = result.edits[0].after.tables[0].rows[0];
    expect(row.conditions.map((item) => item.parameter)).toEqual(["Bravo", "Charlie"]);
    expect(row.actions[0].value).toBe("[Charlie_Value]");
  });

  it("blocks a chain when an old name sits in a place that Assist does not change", () => {
    const raw = rawRating(801, oneTable([
      { name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 },
      { name: "TableRowLookup", parameter: "Occupation|1|Bravo", value: "A", columnIndex: 1 },
    ]));
    expect(plan([change("Shop", "Bravo"), change("Bravo", "Charlie")], [record(raw)], swapSet()).problems).toEqual([
      { ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.unhandled] },
    ]);
  });
});

// The review of Task 8, R1: the post checks the parameter part before the first | of each item that refers to a
// question against the last saved set, with no case (RatingsService.cs:83-119, :133-140, :151-158, :432-460).
describe("planRatingNames: the question names of the set after the change", () => {
  it("blocks a rating with a question reference that the set after the change does not have", () => {
    const raw = rawRating(801, oneTable([
      { name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 },
      { name: "Answer", parameter: "Ghost|Yes", value: "Yes", columnIndex: 1 },
    ]));
    expect(plan([change("Shop", "Store")], [record(raw)]).problems).toEqual([{ ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.missingQuestion("Ghost")] }]);
  });

  it("accepts the names that Core adds: a column, the risk group rate names, and a risk group modifier, with no case", () => {
    const raw = rawRating(801, oneTable([
      { name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 },
      { name: "Answer", parameter: "premises_floor", value: "Yes", columnIndex: 1 },
      { name: "Result", parameter: "Basic_11", value: "1", columnIndex: 2 },
      { name: "Result", parameter: "CommissionFromInsurer_12", value: "1", columnIndex: 3 },
      { name: "Modifier", parameter: "ClaimsFreeDiscount", value: "1", columnIndex: 4 },
    ]));
    expect(plan([change("Shop", "Store")], [record(raw)]).problems).toEqual([]);
  });

  it("blocks a risk group modifier name with the risk group suffix, because Core accepts the form name only", () => {
    const raw = rawRating(801, oneTable([
      { name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 },
      { name: "Modifier", parameter: "ClaimsFreeDiscount_Main", value: "1", columnIndex: 1 },
    ]));
    expect(plan([change("Shop", "Store")], [record(raw)]).problems).toEqual([{ ratingId: 801, draft: false, reasons: [RATING_LIMIT_TEXT.missingQuestion("ClaimsFreeDiscount_Main")] }]);
  });

  it("does not check an item that Core does not check, such as a date difference", () => {
    const raw = rawRating(801, oneTable([
      { name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 },
      { name: "YearDiff", parameter: "Ghost", value: "1", columnIndex: 1 },
    ]));
    expect(plan([change("Shop", "Store")], [record(raw)]).problems).toEqual([]);
  });
});

// The review of Task 8, O2: some parameters hold credentials (RatingsService.cs:521, :525). The plan holds the ids,
// the content hashes, and the changed names only. A change shows only the changed name.
describe("planRatingNames: credentials", () => {
  it("keeps the credential parts of a parameter out of the changes and the stored write plan", () => {
    const raw = rawRating(801, oneTable([{ name: "Answer", parameter: "Shop", value: "Yes", columnIndex: 0 }], [
      { name: "GetApiResponse", parameter: "Shop|https|example.invalid|synthetic-user|synthetic-secret", value: "x", columnIndex: 1 },
      { name: "PostcodePerilsInsurerLookup", parameter: "Shop|other-user|other-secret", value: "[Shop_Value]", columnIndex: 2 },
    ]));
    const result = plan([change("Shop", "Store")], [record(raw)]);
    expect(result.problems).toEqual([]);
    const text = JSON.stringify(result.edits[0].changes);
    const stored = JSON.stringify(buildWritePlan({ schemeId: 55, renames: [{ from: "Shop", to: "Store" }], ruleEdits: [], ratingEdits: result.edits }));
    for (const secret of ["synthetic-user", "synthetic-secret", "other-user", "other-secret", "example.invalid"]) {
      expect(text).not.toContain(secret);
      expect(stored).not.toContain(secret);
    }
  });
});

describe("ratingChangeKey", () => {
  it("names the rating, the table, the row, the item, the field, and the place from 1", () => {
    expect(ratingChangeKey(801, { table: 0, row: 1, item: "action", index: 2, field: "value", slot: part(0), before: "a", after: "b" })).toBe("Rating 801 / table 1 / row 2 / action 3 / value part 1");
    expect(ratingChangeKey(801, { table: 0, row: 0, item: "condition", index: 0, field: "value", slot: placeholder(1), before: "[a]", after: "[b]" })).toBe("Rating 801 / table 1 / row 1 / condition 1 / value placeholder 2");
    expect(ratingChangeKey(801, { table: 0, row: 0, item: "condition", index: 0, field: "name", slot: AFTER_COLON, before: "a", after: "b" })).toBe("Rating 801 / table 1 / row 1 / condition 1 / name after the colon");
  });
});

describe("applyRatingChanges", () => {
  it("gives undefined when a place does not hold the name before", () => {
    const body = read(rawRating(801, oneTable([{ name: "Answer", parameter: "Other|Yes", value: "Yes", columnIndex: 0 }]))).body;
    expect(applyRatingChanges(body, [{ table: 0, row: 0, item: "condition", index: 0, field: "parameter", slot: part(0), before: "Shop", after: "Store" }])).toBeUndefined();
  });
});

// Slice 12 Task 10f: Core checks a name with Enum.TryParse (RA/BLL/RatingsService.cs:126-127, :144-145), which accepts
// spaces at the start and end of the name.
describe("name checks with spaces", () => {
  const body = (name: string, parameter: string | null): RatingBody => ({
    schemeId: 1,
    insurerId: 2,
    riskGroupId: 0,
    recordType: "First Premium",
    tables: [{ rows: [{ conditions: [], actions: [{ name, parameter, value: "1", columnIndex: 0 }] }] }],
  });

  it("trims the spaces of a name before the check against the enums", () => {
    expect(unknownItemNames(body("RemoveAllEndorsements ", null))).toEqual([]);
    expect(unknownItemNames(body(" SynthAction :x", null))).toEqual(["SynthAction"]);
  });

  it("trims the spaces of a name before the check for a question reference", () => {
    expect(checkedQuestionNames(body(" SetValue ", "Years|1"))).toEqual(["Years"]);
  });
});
