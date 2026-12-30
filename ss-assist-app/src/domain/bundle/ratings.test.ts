import { describe, expect, it } from "vitest";
import { tokenSlots } from "./question-set";
import { ratingRecord, refreshRatingSlots, unslottedRiskGroupIds } from "./ratings";
import { slotProblems } from "./slots";
import type { BundleRecord, SourceIdSlot } from "./types";

// The record of one rating in a bundle. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 1.
// The rating is a synthetic read of GET /ratings/{id}, in the shape of RatingsApi/Models/Rating.cs:37-186. No value
// comes from inputs/ or from a real rating.
//
// Each kind of id has its own range: scheme 101, insurer 5, rating 6101, risk groups 9501 and 9502, lookups 3301+.
// The question names hold numbers that only look like ids.

type Json = Record<string, unknown>;

const RISK_GROUPS: ReadonlySet<number> = new Set([9501, 9502]);
const EXPORT_DATE = "2026-12-18T10:00:00.000Z";

function item(name: string, parameter: string | null, value: string | null, columnIndex: number, fields: Json = {}): Json {
  return { name, parameter, value, columnIndex, ...fields };
}

function rawRating(fields: Json = {}): Json {
  return {
    ratingId: 6101,
    isMainRiskGroup: false,
    schemeId: 101,
    insurerId: 5,
    riskGroupId: 9501,
    recordType: "First Premium",
    effectiveFromDate: "2026-01-01T00:00:00",
    effectiveToDate: "2027-01-01T00:00:00",
    masterAccountId: 7,
    createdByIP: "0.0.0.0",
    createdById: 1,
    createdDate: "2026-01-01T00:00:00",
    modifiedLastByIP: "0.0.0.0",
    modifiedLastById: 1,
    modifiedLastDate: "2026-01-02T00:00:00",
    deletedByIP: null,
    deletedById: 0,
    deletedDate: null,
    tables: [
      {
        runIndex: 0,
        rows: [
          {
            conditions: [item("Answer", "Years_9501", "3", 0, { rangeMin: 1, rangeMax: 5 })],
            actions: [
              item("SetRate", "Basic_9501", "1.5", 1),
              item("SetRateFromLookup", "Area|3301[Rate]", "1", 2),
              item("SetValue", "Total", "RISKGROUP_ID_9502_Net + Net_9502 + Commission_77", 3),
            ],
          },
          {
            conditions: [item("Formula", "CommissionFromInsurer_9501_Rate", "> 0", 0)],
            actions: [item("SetFeeFromLookup", "Area|Synth Fees", "1", 1)],
          },
        ],
      },
      {
        runIndex: 1,
        rows: [{ conditions: [], actions: [item("TableRowLookup", "a|b|DATALOOKUP_ID_3302", "1", 0)] }],
      },
    ],
    ...fields,
  };
}

function okRecord(raw: unknown) {
  const result = ratingRecord(raw, RISK_GROUPS, EXPORT_DATE);
  if (!result.ok) throw new Error("expected a rating record");
  return result;
}

describe("ratingRecord", () => {
  it("keeps the JSON of the read as the body of a rating unit, with no account and no audit field", () => {
    const raw = rawRating();
    const { record } = okRecord(raw);
    expect(record.unit).toEqual({ kind: "rating", sourceId: 6101 });
    const { ratingId, masterAccountId, createdByIP, createdById, createdDate, modifiedLastByIP, modifiedLastById, modifiedLastDate, deletedByIP, deletedById, deletedDate, ...kept } = raw;
    expect(record.body).toEqual(kept);
    expect(Object.keys(record.body as Json).sort()).toEqual(
      ["effectiveFromDate", "effectiveToDate", "insurerId", "isMainRiskGroup", "recordType", "riskGroupId", "schemeId", "tables"],
    );
    // The unit holds the rating id. A body with the source rating id could reach a post, and the write check does not
    // index rating units.
    expect(record.body).not.toHaveProperty("ratingId");
    expect(JSON.stringify(record.body)).not.toMatch(/masterAccount|created|modified|deleted/i);
  });

  it("gives a slot for the scheme, the insurer, the risk group, each risk group token, and each lookup named by id", () => {
    const { record } = okRecord(rawRating());
    const expected: SourceIdSlot[] = [
      { path: "schemeId", idKind: "scheme", sourceId: 101 },
      { path: "insurerId", idKind: "insurer", sourceId: 5 },
      { path: "riskGroupId", idKind: "risk-group", sourceId: 9501 },
      { path: "tables.0.rows.0.actions.0.parameter", idKind: "risk-group", sourceId: 9501, match: "Basic_9501", at: 0 },
      { path: "tables.0.rows.0.actions.1.parameter", idKind: "lookup", sourceId: 3301, match: "3301", at: 5 },
      { path: "tables.0.rows.0.actions.2.value", idKind: "risk-group", sourceId: 9502, match: "RISKGROUP_ID_9502", at: 0 },
      { path: "tables.0.rows.0.actions.2.value", idKind: "risk-group", sourceId: 9502, match: "Net_9502", at: 24 },
      { path: "tables.0.rows.1.conditions.0.parameter", idKind: "risk-group", sourceId: 9501, match: "CommissionFromInsurer_9501", at: 0 },
      { path: "tables.1.rows.0.actions.0.parameter", idKind: "lookup", sourceId: 3302, match: "DATALOOKUP_ID_3302", at: 4 },
    ];
    expect(record.sourceIds).toEqual(expected);
    expect(slotProblems("ratings-1.json", [record])).toEqual([]);
  });

  it("gives no slot to a question name, a lookup named by name, or a number that is not a risk group of the set", () => {
    const { record } = okRecord(rawRating());
    const paths = record.sourceIds.map((slot) => slot.path);
    // Years_9501 is a question name. Commission_77 names no risk group of the set. Synth Fees is a lookup name.
    expect(paths).not.toContain("tables.0.rows.0.conditions.0.parameter");
    expect(paths).not.toContain("tables.0.rows.1.actions.0.parameter");
    expect(record.sourceIds.filter((slot) => slot.sourceId === 77)).toEqual([]);
  });

  it("gives no slot to a rate name that does not stand alone or names no risk group of the set", () => {
    const raw = rawRating({
      tables: [
        {
          runIndex: 0,
          rows: [{ conditions: [item("Answer", "Area", "3301", 0)], actions: [item("SetValue", "Total", "Basic_77 + Basic_9501x + XBasic_9501 + Net_9501_Rate", 1)] }],
        },
      ],
    });
    const { record } = okRecord(raw);
    // Only Net_9501 stands alone with a risk group of the set. A condition value of digits names no lookup.
    expect(record.sourceIds.filter((slot) => slot.path.startsWith("tables."))).toEqual([
      { path: "tables.0.rows.0.actions.0.value", idKind: "risk-group", sourceId: 9501, match: "Net_9501", at: 39 },
    ]);
  });

  it("gives no risk group slot to a main rating, risk group 0", () => {
    const { record } = okRecord(rawRating({ riskGroupId: 0, isMainRiskGroup: true }));
    expect(record.sourceIds.some((slot) => slot.path === "riskGroupId")).toBe(false);
  });

  it("finds a lookup id after the column of an earlier part, and in each part form that the engine reads", () => {
    const raw = rawRating({
      tables: [
        {
          runIndex: 0,
          rows: [
            {
              conditions: [item("ClientPostcodeArea", "3303|x", "A", 0), item("TableRowLookup", "p[q]|r|3304[Col]", "1", 1)],
              actions: [item("SetRateFromLookup", "Area|NOT_USED", "1", 2), item("SetRateFromLookup", "Area|3305", "NOT_USED", 3)],
            },
          ],
        },
      ],
    });
    const { record } = okRecord(raw);
    expect(record.sourceIds.filter((slot) => slot.idKind === "lookup")).toEqual([
      { path: "tables.0.rows.0.conditions.0.parameter", idKind: "lookup", sourceId: 3303, match: "3303", at: 0 },
      { path: "tables.0.rows.0.conditions.1.parameter", idKind: "lookup", sourceId: 3304, match: "3304", at: 7 },
    ]);
  });

  it("gives the manifest entry of the rating", () => {
    const { entry } = okRecord(rawRating());
    expect(entry).toEqual({
      sourceId: 6101,
      insurerId: 5,
      riskGroupId: 9501,
      recordType: "First Premium",
      effectiveFromDate: "2026-01-01T00:00:00",
      effectiveToDate: "2027-01-01T00:00:00",
      tables: 2,
      rows: 3,
      expired: false,
    });
  });

  it("marks a rating whose effective end date is before the export date as expired", () => {
    expect(okRecord(rawRating({ effectiveToDate: "2026-12-17T00:00:00" })).entry.expired).toBe(true);
    expect(okRecord(rawRating({ effectiveToDate: "2026-12-18T00:00:00" })).entry.expired).toBe(false);
    const open = okRecord(rawRating({ effectiveFromDate: null, effectiveToDate: null })).entry;
    expect(open.expired).toBe(false);
    expect(open).not.toHaveProperty("effectiveToDate");
    expect(open).not.toHaveProperty("effectiveFromDate");
  });

  it("refuses a read that does not have the shape of a rating", () => {
    expect(ratingRecord(null, RISK_GROUPS, EXPORT_DATE)).toEqual({ ok: false, reason: "unreadable" });
    expect(ratingRecord(rawRating({ tables: "none" }), RISK_GROUPS, EXPORT_DATE)).toEqual({ ok: false, reason: "unreadable" });
    expect(ratingRecord(rawRating({ effectiveToDate: "soon" }), RISK_GROUPS, EXPORT_DATE)).toEqual({ ok: false, reason: "unreadable" });
  });
});

// Slice 12 Task 10h: risk group ids in more forms in a rating. Synthetic ids and names only.
function oneRow(conditions: Json[], actions: Json[]): Json {
  return { tables: [{ runIndex: 0, rows: [{ conditions, actions }] }] };
}

const itemSlotsOf = (raw: Json) => okRecord(raw).record.sourceIds.filter((slot) => slot.path.startsWith("tables."));

describe("ratingRecord: the risk group forms of Task 10h", () => {
  it("gives a slot to RiskGroup_<id> in a name, a parameter, and a value, when the id is a risk group of the set", () => {
    const raw = rawRating(
      oneRow(
        [item("Formula", "[RiskGroup_9501].Insurer.Name", "= 'Synth'", 0)],
        [item("SetValue", "Total", "_RiskGroup_9502 + RiskGroup_9502", 1), item("RiskGroup_9501", "x", "1", 2)],
      ),
    );
    expect(itemSlotsOf(raw)).toEqual([
      { path: "tables.0.rows.0.conditions.0.parameter", idKind: "risk-group", sourceId: 9501, match: "RiskGroup_9501", at: 1 },
      { path: "tables.0.rows.0.actions.0.value", idKind: "risk-group", sourceId: 9502, match: "RiskGroup_9502", at: 1 },
      { path: "tables.0.rows.0.actions.0.value", idKind: "risk-group", sourceId: 9502, match: "RiskGroup_9502", at: 18 },
      { path: "tables.0.rows.0.actions.1.name", idKind: "risk-group", sourceId: 9501, match: "RiskGroup_9501", at: 0 },
    ]);
    expect(slotProblems("ratings-1.json", [okRecord(raw).record])).toEqual([]);
  });

  it("gives no RiskGroup_ slot after a letter or a digit, to another case, to a longer number, or to an id that is not in the set", () => {
    const raw = rawRating(
      oneRow([item("Formula", "[XRiskGroup_9501] [2RiskGroup_9501] [riskgroup_9501] [RISKGROUP_9501] [RiskGroup_95011] [RiskGroup_77]", "1", 0)], []),
    );
    expect(itemSlotsOf(raw)).toEqual([]);
  });

  it("keeps RISKGROUP_ID_<id> as one token slot", () => {
    const raw = rawRating(oneRow([], [item("SetValue", "Total", "RISKGROUP_ID_9502_Net", 0)]));
    expect(itemSlotsOf(raw)).toEqual([{ path: "tables.0.rows.0.actions.0.value", idKind: "risk-group", sourceId: 9502, match: "RISKGROUP_ID_9502", at: 0 }]);
  });

  it("gives a slot to the parameter of SetRiskGroupMinNet: <id>, and <id>|<text>", () => {
    const raw = rawRating(
      oneRow(
        [],
        [
          item("SetRiskGroupMinNet", "9501", "100", 0),
          item("SetRiskGroupMinNet", "9502|OVERWRITE", "50", 1),
          item(" SetRiskGroupMinNet ", "9501", "25", 2),
        ],
      ),
    );
    expect(itemSlotsOf(raw)).toEqual([
      { path: "tables.0.rows.0.actions.0.parameter", idKind: "risk-group", sourceId: 9501, match: "9501", at: 0 },
      { path: "tables.0.rows.0.actions.1.parameter", idKind: "risk-group", sourceId: 9502, match: "9502", at: 0 },
      { path: "tables.0.rows.0.actions.2.parameter", idKind: "risk-group", sourceId: 9501, match: "9501", at: 0 },
    ]);
  });

  it("gives no slot to the parameter of SetRiskGroupMinNet with an id that is not in the set, or of another action", () => {
    const raw = rawRating(
      oneRow(
        [],
        [
          item("SetRiskGroupMinNet", "77", "100", 0),
          item("SetRiskGroupMinNet", "x9501", "100", 1),
          item("SetMinNet", "9501", "100", 2),
          item("setriskgroupminnet", "9501", "100", 3),
          item("SetRiskGroupMinNet", null, "9501", 4),
        ],
      ),
    );
    expect(itemSlotsOf(raw)).toEqual([]);
  });

  it("gives a slot to a rate or commission name inside a longer name", () => {
    const raw = rawRating(
      oneRow(
        [],
        [
          item("SetCover", "Insurer", "[PreviousAnswer_Basic_9501_Object.InsurerId]", 0),
          item("SetValue", "Total", "PreviousAnswer_Net_9502_Object + PreviousAnswer_Commission_9501_Rate + Old_CommissionFromInsurer_9502", 1),
        ],
      ),
    );
    expect(itemSlotsOf(raw)).toEqual([
      { path: "tables.0.rows.0.actions.0.value", idKind: "risk-group", sourceId: 9501, match: "Basic_9501", at: 16 },
      { path: "tables.0.rows.0.actions.1.value", idKind: "risk-group", sourceId: 9502, match: "Net_9502", at: 15 },
      { path: "tables.0.rows.0.actions.1.value", idKind: "risk-group", sourceId: 9501, match: "Commission_9501", at: 48 },
      { path: "tables.0.rows.0.actions.1.value", idKind: "risk-group", sourceId: 9502, match: "CommissionFromInsurer_9502", at: 75 },
    ]);
  });

  it("gives no slot to a rate name after a letter or a digit, before a digit or a letter, or with an id that is not in the set", () => {
    const raw = rawRating(oneRow([], [item("SetValue", "Total", "TotalCommission_9501 + A_Basic_95012 + X_Net_77_Y + PreviousAnswer_Basic_9501x", 0)]));
    expect(itemSlotsOf(raw)).toEqual([]);
  });

  it("gives one slot to a commission name that stands alone", () => {
    const raw = rawRating(oneRow([], [item("SetValue", "Total", "Commission_9501 + CommissionFromInsurer_9502_Rate", 0)]));
    expect(itemSlotsOf(raw)).toEqual([
      { path: "tables.0.rows.0.actions.0.value", idKind: "risk-group", sourceId: 9501, match: "Commission_9501", at: 0 },
      { path: "tables.0.rows.0.actions.0.value", idKind: "risk-group", sourceId: 9502, match: "CommissionFromInsurer_9502", at: 18 },
    ]);
    expect(slotProblems("ratings-1.json", [okRecord(raw).record])).toEqual([]);
  });

  it("keeps the question set rule: a commission name must stand alone there", () => {
    expect(tokenSlots("p", "PreviousAnswer_Commission_9501_Object", RISK_GROUPS)).toEqual([]);
  });
});

// A record as an earlier build made it: the slots of the forms of Task 10h are not there.
function earlierRecord(raw: Json): BundleRecord {
  const { record } = okRecord(raw);
  const newer = (slot: SourceIdSlot) => slot.path.startsWith("tables.") && (slot.match?.startsWith("RiskGroup_") || /^[0-9]+$/.test(slot.match ?? "") || slot.at !== 0);
  return { ...record, sourceIds: record.sourceIds.filter((slot) => !(newer(slot) && slot.idKind === "risk-group")) };
}

describe("refreshRatingSlots", () => {
  const raw = rawRating(
    oneRow(
      [item("Formula", "[RiskGroup_9501].Insurer.Name", "= 'Synth'", 0)],
      [item("SetRiskGroupMinNet", "9502|OVERWRITE", "50", 1), item("SetRate", "Basic_9501", "1.5", 2)],
    ),
  );

  it("adds the slots of the new forms to a rating record of an earlier build, and keeps each other slot", () => {
    const earlier = earlierRecord(raw);
    expect(earlier.sourceIds.some((slot) => slot.match === "RiskGroup_9501")).toBe(false);
    const refreshed = refreshRatingSlots(earlier, RISK_GROUPS);
    expect(refreshed.sourceIds).toEqual(okRecord(raw).record.sourceIds);
    expect(refreshed.body).toEqual(earlier.body);
  });

  it("gives the same record for a record of this build, and does not change another unit kind", () => {
    const { record } = okRecord(raw);
    expect(refreshRatingSlots(record, RISK_GROUPS).sourceIds).toEqual(record.sourceIds);
    const rule: BundleRecord = { unit: { kind: "rule", sourceId: 1 }, sourceIds: [], body: { name: "RiskGroup_9501" } };
    expect(refreshRatingSlots(rule, RISK_GROUPS)).toBe(rule);
  });
});

describe("unslottedRiskGroupIds", () => {
  it("gives each number in an item that is a source risk group id and has no slot, with its table, row, and column from 1", () => {
    const raw = rawRating({
      tables: [
        { runIndex: 0, rows: [{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetRate", "Basic_9501", "1.5", 1)] }] },
        {
          runIndex: 1,
          rows: [
            { conditions: [], actions: [item("SetValue", "Total", "1", 0)] },
            { conditions: [item("Answer", "Zone", "A", 0)], actions: [item("SetValue", "Old 9502", "[Group9501] + 95012 + 19502 + 77", 4)] },
          ],
        },
      ],
    });
    expect(unslottedRiskGroupIds(okRecord(raw).record, RISK_GROUPS)).toEqual([
      { table: 2, row: 2, column: 5, sourceId: 9502 },
      { table: 2, row: 2, column: 5, sourceId: 9501 },
    ]);
  });

  it("gives none when each such number has a slot", () => {
    const raw = rawRating(oneRow([item("Answer", "Years", "3", 0)], [item("SetRate", "Basic_9501", "1.5", 1), item("SetRiskGroupMinNet", "9502|OVERWRITE", "1", 2)]));
    expect(unslottedRiskGroupIds(okRecord(raw).record, RISK_GROUPS)).toEqual([]);
  });
});
