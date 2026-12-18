import { describe, expect, it } from "vitest";
import { RATING_LIMIT_TEXT } from "../change/rating-names";
import { csvReasons, mappedRating, RATING_IMPORT_TEXT, type MappedRatingInput } from "./rating-import";
import { ratingRecord } from "./ratings";
import type { Resolve } from "./remap";
import type { BundleRecord, IdKind, SourceId } from "./types";

// The mapped rating, slice 12 Task 4. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 4.
// The rating is a synthetic read of GET /ratings/{id}, in the shape of RatingsApi/Models/Rating.cs:37-186. No value
// comes from inputs/ or from a real rating.
//
// Source ids: scheme 101, insurer 5, risk groups 9501 and 9502, lookup 3301. Each target id is the source id + 10000,
// and the target scheme is 2101.

type Json = Record<string, unknown>;

const RISK_GROUPS: ReadonlySet<number> = new Set([9501, 9502]);
const EXPORT_DATE = "2026-12-18T10:00:00.000Z";
const TARGETS: Record<string, number> = { "scheme:101": 2101, "insurer:5": 10005, "risk-group:9501": 19501, "risk-group:9502": 19502, "lookup:3301": 13301 };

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
    tables: [
      {
        runIndex: 0,
        rows: [
          {
            conditions: [item("Answer", "Years", "3", 0, { rangeMin: 1, rangeMax: 5 })],
            actions: [
              item("SetRate", "Basic_9501", "1.5", 1),
              item("SetRateFromLookup", "Area|3301[Rate]", "1", 2),
              item("SetValue", "Total", "[Years] * 2 + Net_9502", 3),
            ],
          },
        ],
      },
    ],
    ...fields,
  };
}

function recordOf(raw: Json): BundleRecord {
  const result = ratingRecord(raw, RISK_GROUPS, EXPORT_DATE);
  if (!result.ok) throw new Error("expected a rating record");
  return result.record;
}

const resolveAll: Resolve = (idKind: IdKind, sourceId: SourceId) => TARGETS[`${idKind}:${sourceId}`];

// The names that the post accepts as a question reference in the target set after the import.
const TARGET_NAMES = ["Years", "Area", "Total", "Basic_19501", "Net_19502"];

function input(fields: Partial<MappedRatingInput> = {}): MappedRatingInput {
  return { resolve: resolveAll, questionNames: {}, targetInsurers: new Set([10005]), targetNames: TARGET_NAMES, ...fields };
}

function reasonsOf(raw: Json, fields: Partial<MappedRatingInput> = {}): string[] {
  const result = mappedRating(recordOf(raw), input(fields));
  if (result.ok) throw new Error("expected a blocked rating");
  return result.reasons;
}

describe("mappedRating", () => {
  it("gives the post body with only target ids", () => {
    const result = mappedRating(recordOf(rawRating()), input());
    expect(result).toEqual({
      ok: true,
      body: {
        schemeId: 2101,
        insurerId: 10005,
        riskGroupId: 19501,
        recordType: "First Premium",
        effectiveFromDate: "2026-01-01T00:00:00",
        tables: [
          {
            rows: [
              {
                conditions: [{ name: "Answer", parameter: "Years", value: "3", columnIndex: 0, rangeMin: 1, rangeMax: 5 }],
                actions: [
                  { name: "SetRate", parameter: "Basic_19501", value: "1.5", columnIndex: 1 },
                  { name: "SetRateFromLookup", parameter: "Area|13301[Rate]", value: "1", columnIndex: 2 },
                  { name: "SetValue", parameter: "Total", value: "[Years] * 2 + Net_19502", columnIndex: 3 },
                ],
              },
            ],
          },
        ],
      },
    });
  });

  it("keeps risk group 0 of a main rating, with the target insurer", () => {
    const raw = rawRating({ riskGroupId: 0, isMainRiskGroup: true });
    const result = mappedRating(recordOf(raw), input());
    expect(result.ok && [result.body.insurerId, result.body.riskGroupId]).toEqual([10005, 0]);
  });

  it("blocks a rating with insurer 0, because the post needs an insurer of the scheme", () => {
    const raw = rawRating({ insurerId: 0, riskGroupId: 0, isMainRiskGroup: true });
    expect(reasonsOf(raw, { targetInsurers: new Set([10005]) })).toEqual([RATING_IMPORT_TEXT.noInsurer]);
  });

  it("changes a chosen question name only where the place holds the whole name, with the same case", () => {
    const raw = rawRating({
      tables: [
        {
          runIndex: 0,
          rows: [
            {
              conditions: [item("Answer", "years", "3", 0)],
              actions: [item("SetRate", "YearsTotal", "1", 1), item("SetValue", "Total", "[YearsX] + [ Years ]", 2)],
            },
          ],
        },
      ],
    });
    const result = mappedRating(recordOf(raw), input({ questionNames: { Years: "Age" }, targetNames: ["Years", "YearsTotal", "Total", "Age"] }));
    if (!result.ok) throw new Error(result.reasons.join(" "));
    const [row] = result.body.tables[0].rows;
    expect(row.conditions[0].parameter).toBe("years");
    expect(row.actions.map((value) => [value.parameter, value.value])).toEqual([
      ["YearsTotal", "1"],
      ["Total", "[YearsX] + [ Years ]"],
    ]);
    // The name in another case stays, so the name check blocks it when the target set does not hold it.
    expect(reasonsOf(raw, { questionNames: { Years: "Age" }, targetNames: ["YearsTotal", "Total", "Age"] })).toEqual([RATING_IMPORT_TEXT.missingQuestion("years")]);
  });

  // Slice 12 Task 10: a line break blocks only the rating file, not the post. csvReasons gives the reason to the file
  // builder (rating-csv.ts).
  it("does not block a line break in a name or in a parameter, and csvReasons gives it for the rating file", () => {
    const inName = rawRating({ tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer\n", "Years", "3", 0)], actions: [] }] }] });
    const inParameter = rawRating({ tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Years\r", "3", 0)], actions: [] }] }] });
    expect(reasonsOf(inName)).not.toContain(RATING_IMPORT_TEXT.lineBreak);
    const result = mappedRating(recordOf(inParameter), input());
    expect(result.ok).toBe(true);
    if (result.ok) expect(csvReasons(result.body)).toEqual([RATING_IMPORT_TEXT.lineBreak]);
  });

  it("blocks a rating with an id that has no target", () => {
    const resolve: Resolve = (idKind, sourceId) => (idKind === "lookup" ? undefined : resolveAll(idKind, sourceId));
    expect(reasonsOf(rawRating(), { resolve })).toEqual([RATING_IMPORT_TEXT.noTarget("lookup", 3301)]);
  });

  it("changes a chosen question name in a condition, an action, and a formula", () => {
    const raw = rawRating({
      tables: [
        {
          runIndex: 0,
          rows: [
            {
              conditions: [item("Answer", "Years", "3", 0), item("Formula", "[Years] > 1", "1", 1)],
              actions: [item("SetRate", "Years|x", "1", 2), item("SetValue", "Total", "[Years] * 2 + [Other]", 3)],
            },
          ],
        },
      ],
    });
    const result = mappedRating(recordOf(raw), input({ questionNames: { Years: "Age", Other: "Area" }, targetNames: ["Age", "Area", "Total"] }));
    if (!result.ok) throw new Error(result.reasons.join(" "));
    const [row] = result.body.tables[0].rows;
    expect(row.conditions.map((value) => value.parameter)).toEqual(["Age", "[Age] > 1"]);
    expect(row.actions.map((value) => [value.parameter, value.value])).toEqual([
      ["Age|x", "1"],
      ["Total", "[Age] * 2 + [Area]"],
    ]);
  });

  it("blocks a rating that a post cannot rebuild exactly", () => {
    const raw = rawRating({ tables: [{ runIndex: 2, rows: [{ conditions: [item("Answer", "Years", "3", 0)], actions: [] }] }] });
    expect(reasonsOf(raw)).toEqual([RATING_LIMIT_TEXT.runIndex]);
  });

  it("blocks a rating whose insurer is not on the target scheme", () => {
    expect(reasonsOf(rawRating(), { targetInsurers: new Set([10006]) })).toEqual([RATING_IMPORT_TEXT.insurer(10005)]);
  });

  it("does not check the question names when the target names are not known before the run (slice 12 Task 5)", () => {
    const result = mappedRating(recordOf(rawRating()), input({ targetNames: undefined }));
    expect(result.ok).toBe(true);
  });

  it("blocks a rating that refers to a question that the target set does not hold, with no case", () => {
    expect(reasonsOf(rawRating(), { targetNames: ["years", "Area", "Total"] })).toEqual([RATING_IMPORT_TEXT.missingQuestion("Basic_19501")]);
  });

  // Slice 12 Task 10: a colon and a line break are limits of the rating file only. A post can send them, so the mapped
  // rating keeps them, and the file builder refuses the file with the reasons of csvReasons.
  it.each([
    ["a header parameter that holds a colon", [item("Answer", "Years", "3", 0)], [item("SetRate", "Years|a:b", "1", 1)], RATING_IMPORT_TEXT.colon("SetRate", "Years|a:b")],
    ["an item name that holds a colon", [item("Answer:Years", null, "3", 0)], [], RATING_IMPORT_TEXT.nameColon("Answer:Years")],
    ["a value with a line break", [item("Answer", "Years", "3\r\n4", 0)], [], RATING_IMPORT_TEXT.lineBreak],
  ])("maps a rating with %s, and csvReasons gives the reason", (_case, conditions, actions, reason) => {
    const result = mappedRating(recordOf(rawRating({ tables: [{ runIndex: 0, rows: [{ conditions, actions }] }] })), input());
    expect(result.ok).toBe(true);
    if (result.ok) expect(csvReasons(result.body)).toEqual([reason]);
  });

  it("gives each reason of a rating once", () => {
    const raw = rawRating({
      tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Gone", "a\nb", 0), item("Answer", "Gone", "c\nd", 1)], actions: [] }] }],
    });
    expect(reasonsOf(raw, { targetInsurers: new Set() })).toEqual([RATING_IMPORT_TEXT.insurer(10005), RATING_IMPORT_TEXT.missingQuestion("Gone")]);
  });
});
