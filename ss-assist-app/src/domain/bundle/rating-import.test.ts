import { describe, expect, it } from "vitest";
import { RATING_LIMIT_TEXT } from "../change/rating-names";
import { csvReasons, mappedRating, RATING_IMPORT_TEXT, type MappedRatingInput } from "./rating-import";
import { RATING_STRIP_TEXT } from "./rating-strip";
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

// The warnings of a mapped rating: names that Assist cannot confirm. SchemeServe may refuse the post for them.
function warningsOf(raw: Json, fields: Partial<MappedRatingInput> = {}): string[] {
  const result = mappedRating(recordOf(raw), input(fields));
  if (!result.ok) throw new Error(result.reasons.join(" "));
  return result.warnings;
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
      warnings: [],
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
    // The name in another case stays, so the name check warns when the target set does not hold it.
    expect(warningsOf(raw, { questionNames: { Years: "Age" }, targetNames: ["YearsTotal", "Total", "Age"] })).toEqual([RATING_IMPORT_TEXT.missingQuestion("years")]);
  });

  // Slice 12 Task 10: a line break blocks only the rating file, not the post. csvReasons gives the reason to the file
  // builder (rating-csv.ts).
  it("does not block a line break in a name or in a parameter", () => {
    const inName = rawRating({ tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer\n", "Years", "3", 0)], actions: [] }] }] });
    const inParameter = rawRating({ tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Years\r", "3", 0)], actions: [] }] }] });
    // Task 10f: the name check trims the white space at the end of a name, as Core's Enum.TryParse does. The parameter gets a
    // warning for another reason: a question name that the target set does not hold.
    expect(warningsOf(inName)).toEqual([]);
    expect(warningsOf(inParameter)).toEqual([RATING_IMPORT_TEXT.missingQuestion("Years\r")]);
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

  // Core's source checks the names against the last saved set. Nic reports that Core accepts system reserved names, such
  // as CurrentInsurer or Claims_Table_RowCount. So a name that the target set does not hold is a warning only. The rating
  // keeps its mapped body, and the import posts it. Core decides.
  it("maps a rating that refers to a name that the target set does not hold, with no case, with a warning", () => {
    const result = mappedRating(recordOf(rawRating()), input({ targetNames: ["years", "Area", "Total"] }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body.insurerId).toBe(10005);
    expect(result.warnings).toEqual([RATING_IMPORT_TEXT.missingQuestion("Basic_19501")]);
  });

  it("maps a rating with an item name that Assist does not know, with a warning", () => {
    const raw = rawRating({ tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SynthCustomAction", "Total", "1", 1)] }] }] });
    const result = mappedRating(recordOf(raw), input());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body.tables[0].rows[0].actions[0].name).toBe("SynthCustomAction");
    expect(result.warnings).toEqual([RATING_IMPORT_TEXT.unknownName("SynthCustomAction")]);
  });

  it("blocks a rating whose insurer is not on the target scheme, also with a name that gives a warning", () => {
    const raw = rawRating({ tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SynthCustomAction", "Total", "1", 1)] }] }] });
    expect(reasonsOf(raw, { targetInsurers: new Set([10006]) })).toEqual([RATING_IMPORT_TEXT.insurer(10005)]);
  });

  it("blocks a rating that a post cannot rebuild exactly, also with an item name that Assist does not know", () => {
    const raw = rawRating({ tables: [{ runIndex: 3, rows: [{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SynthCustomAction", "Total", "1", 1)] }] }] });
    expect(reasonsOf(raw)).toEqual([RATING_LIMIT_TEXT.runIndex]);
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

  it("gives each warning of a rating once", () => {
    const raw = rawRating({
      tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Gone", "a\nb", 0), item("Answer", "Gone", "c\nd", 1)], actions: [] }] }],
    });
    expect(warningsOf(raw)).toEqual([RATING_IMPORT_TEXT.missingQuestion("Gone")]);
  });
});

// Slice 12 Task 10c: an empty item gives a warning only (spec, "What the build found", "Review of a ratings-only import").
// The source marks Name and Value as [Required] (RA/Models/Rating.cs:182, :184). But the source was wrong for names before,
// and a range condition can have an empty value. Core decides at the post, as for a name warning. Core's post check in the
// source accepts only four rate names for each risk group (RA/BLL/RatingsService.cs:108-112, :133-139). Nic reports other
// reserved names, such as Commission_<id>_IndexLevel0, that no question set holds. Assist gives them no warning. Task 10d:
// Core refused such a name at a post, so the strip check blocks the post of a First Premium rating with one
// (rating-strip.ts).
describe("mappedRating: the empty items and the reserved names", () => {
  const oneRow = (conditions: Json[], actions: Json[]) => rawRating({ tables: [{ runIndex: 0, rows: [{ conditions, actions }] }] });

  it("maps a rating with an empty value, and warns with the table, row, and column of the first empty item and the count of the others", () => {
    const raw = rawRating({
      tables: [
        { runIndex: 0, rows: [{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetRate", "Basic_9501", "1", 1)] }] },
        {
          runIndex: 1,
          rows: [
            { conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetRate", "Basic_9501", "1", 1)] },
            { conditions: [item("Answer", "Years", "4", 0)], actions: [item("SetRate", "Basic_9501", "", 1), item("SetValue", "Total", null, 2)] },
          ],
        },
      ],
    });
    const result = mappedRating(recordOf(raw), input());
    if (!result.ok) throw new Error(result.reasons.join(" "));
    expect(result.warnings).toEqual([RATING_IMPORT_TEXT.emptyItem(2, 2, 2, 1)]);
    expect("postLimits" in result).toBe(false);
  });

  it("names the place of an empty item name in a warning, and says that no other item is empty", () => {
    const result = mappedRating(recordOf(oneRow([item("Answer", "Years", "3", 0)], [item(" ", "Total", "1", 1)])), input());
    if (!result.ok) throw new Error(result.reasons.join(" "));
    expect(result.warnings).toEqual([RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0)]);
    expect(RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0)).toMatch(/table 1, row 1, column 2/i);
    expect(RATING_IMPORT_TEXT.emptyItem(2, 2, 2, 3)).toMatch(/3 other items/);
  });

  it("gives no warning to a rating with no empty item and no reserved name", () => {
    const result = mappedRating(recordOf(rawRating()), input());
    expect(result.ok && result.warnings).toEqual([]);
  });

  it("keeps the name warnings and adds the empty item warning after them", () => {
    const raw = oneRow([item("Answer", "Gone", "3", 0)], [item("SetValue", "Total", "", 1)]);
    const result = mappedRating(recordOf(raw), input());
    if (!result.ok) throw new Error(result.reasons.join(" "));
    expect(result.warnings).toEqual([RATING_IMPORT_TEXT.missingQuestion("Gone"), RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0)]);
  });

  // Task 10c: the source of Core was wrong for names before, so the text does not say that SchemeServe refuses the item.
  it("has no text that says that SchemeServe refuses an empty item or that Assist does not post the rating", () => {
    for (const text of [RATING_IMPORT_TEXT.emptyItem(1, 1, 2, 0), RATING_IMPORT_TEXT.emptyItem(2, 2, 2, 3)]) {
      expect(text).not.toMatch(/refuse/i);
      expect(text).not.toMatch(/not post/i);
    }
  });

  it("gives a reserved name of a target risk group no warning and no post limit", () => {
    const raw = oneRow([item("Answer", "Years", "3", 0)], [item("SetValue", "Commission_9501_IndexLevel0", "1", 1), item("SetRate", "Net_9502_IndexLevel12|x", "1", 2)]);
    const result = mappedRating(recordOf(raw), input({ targetNames: [...TARGET_NAMES, "Commission_19501", "net_19502"] }));
    if (!result.ok) throw new Error(result.reasons.join(" "));
    expect(result.warnings).toEqual([]);
  });

  // Review item 4 of Task 10d: each <anything>_IndexLevel<n> name is reserved, whatever its base.
  it("gives no warning to an IndexLevel name whose rate name is not of a target risk group", () => {
    const raw = oneRow([item("Answer", "Years", "3", 0)], [item("SetValue", "Basic_9502_IndexLevel0", "1", 1)]);
    const result = mappedRating(recordOf(raw), input({ targetNames: ["Years", "Area", "Total", "Basic_19501"] }));
    if (!result.ok) throw new Error(result.reasons.join(" "));
    expect(result.warnings).toEqual([]);
  });

  it("gives no warning to an IndexLevel name whose base is not a rate name", () => {
    const raw = oneRow([item("Answer", "Years", "3", 0)], [item("SetValue", "Gross_9501_IndexLevel0", "1", 1)]);
    const result = mappedRating(recordOf(raw), input({ targetNames: [...TARGET_NAMES, "Commission_19501"] }));
    if (!result.ok) throw new Error(result.reasons.join(" "));
    expect(result.warnings).toEqual([]);
  });

  it("gives the block of a reserved name in the strip check, not in a warning", () => {
    expect(Object.keys(RATING_IMPORT_TEXT)).not.toContain("reservedName");
    expect(RATING_STRIP_TEXT.reserved("Commission_19501_IndexLevel0")).toMatch(/does not post the rating/);
  });
});

// Slice 12 Task 10b: a name warning has no post sentence. The review adds the post sentence only for a rating that the
// import posts. In existing mode, the warning names the set of the target scheme.
describe("mappedRating: the text of the name warnings", () => {
  it("gives the warnings with no sentence about the post", () => {
    expect(RATING_IMPORT_TEXT.missingQuestion("Gone")).not.toMatch(/post/);
    expect(RATING_IMPORT_TEXT.unknownName("SynthCustomAction")).not.toMatch(/post/);
  });

  it("names the question set of the target scheme when the input gives it", () => {
    const setText = RATING_IMPORT_TEXT.savedSet(2101);
    expect(setText).toMatch(/question set of scheme 2101/);
    expect(warningsOf(rawRating(), { targetNames: ["Years", "Area", "Basic_19501", "Net_19502"], namesSet: setText })).toEqual([RATING_IMPORT_TEXT.missingQuestion("Total", setText)]);
    expect(RATING_IMPORT_TEXT.missingQuestion("Total", setText)).toContain("scheme 2101");
    expect(RATING_IMPORT_TEXT.missingQuestion("Total", setText)).not.toMatch(/after the import/);
  });
});

// Slice 12 Task 10h: a number in a rating item that equals a source risk group id but has no slot gives a warning, not a
// block. Only a run of digits with no digit next to it counts.
describe("mappedRating: the risk group ids with no slot", () => {
  it("gives a warning for each such number, with its table, row, and column from 1", () => {
    const raw = rawRating({
      tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetValue", "Total", "[Group9502] + 95021 + Basic_9501", 2)] }] }],
    });
    expect(warningsOf(raw, { sourceRiskGroupIds: RISK_GROUPS, targetNames: [...TARGET_NAMES, "Total"] })).toEqual([RATING_IMPORT_TEXT.unmappedRiskGroupId(1, 1, 3, 9502)]);
    expect(RATING_IMPORT_TEXT.unmappedRiskGroupId(1, 1, 3, 9502)).toMatch(/^Table 1, row 1, column 3 /);
  });

  it("gives no such warning without the source risk group ids", () => {
    const raw = rawRating({
      tables: [{ runIndex: 0, rows: [{ conditions: [item("Answer", "Years", "3", 0)], actions: [item("SetValue", "Total", "9502", 2)] }] }],
    });
    expect(warningsOf(raw, { targetNames: [...TARGET_NAMES, "Total"] })).toEqual([]);
  });
});

it("refuses a record with no body and with no id slot", () => {
  const record = { ...recordOf(rawRating()), sourceIds: [], body: null } as unknown as Parameters<typeof mappedRating>[0];
  expect(mappedRating(record, input())).toEqual({ ok: false, reasons: [RATING_IMPORT_TEXT.unreadable] });
});
