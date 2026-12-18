import { describe, expect, it } from "vitest";
import { ratingRecord } from "./ratings";
import { slotProblems } from "./slots";
import type { SourceIdSlot } from "./types";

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
