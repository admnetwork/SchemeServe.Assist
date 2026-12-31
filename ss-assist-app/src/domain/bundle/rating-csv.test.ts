import { describe, expect, it } from "vitest";
import { RATING_LIMIT_TEXT, ratingLimits, type RatingBody, type RatingItemBody, type RatingRowBody } from "../change/rating-names";
import { RATING_IMPORT_TEXT } from "./rating-import";
import { answerTextOf, RATING_CSV_TEXT, ratingCsv, ratingFileList, ratingFileListCsv, ratingFileName } from "./rating-csv";
import { ratingCsvItems, type RatingItem } from "./rating-lookups";

// The rating file builder, slice 12 Task 8. Plan: docs/specs/doing/slice-12-ratings-plan.md, Task 8. Spec:
// docs/specs/doing/slice-12-ratings.md, "Part A, Interim: mapped CSV files", steps 2 to 5 and 7.
// Each rating is a synthetic mapped body. No value comes from inputs/ or from a real rating.

function item(name: string, parameter: string | null, value: string | null, columnIndex: number, range: Partial<RatingItemBody> = {}): RatingItemBody {
  return { name, parameter, value, columnIndex, ...range };
}

function row(conditions: RatingItemBody[], actions: RatingItemBody[]): RatingRowBody {
  return { conditions, actions };
}

function body(fields: Partial<RatingBody> = {}): RatingBody {
  return {
    schemeId: 2101,
    insurerId: 10005,
    riskGroupId: 19501,
    recordType: "First Premium",
    effectiveFromDate: "2026-01-01T00:00:00",
    effectiveToDate: "2026-12-31T00:00:00",
    tables: [
      {
        rows: [
          row([item("Answer", "Years", "1-5", 0)], [item("SetRate", "Basic_19501", "1.5", 1), item("SetValue", "Total", "[Years] * 2", 2)]),
          row([item("Answer", "Years", "6-10", 0)], [item("SetRate", "Basic_19501", "2.5", 1), item("SetValue", "Total", "[Years] * 3", 2)]),
        ],
      },
      {
        rows: [row([item("Answer", "Area", "North", 0)], [item("Refer", null, "Area check", 1)])],
      },
    ],
    ...fields,
  };
}

// The items of a body in the order of the file: each row by column index, the tables in order. A range other than 0
// stays on the item, so a file that loses a range does not read back the same.
function itemsOf(rating: RatingBody): RatingItem[] {
  return rating.tables.flatMap((table) =>
    table.rows.flatMap((value) =>
      [...value.conditions, ...value.actions]
        .sort((a, b) => a.columnIndex - b.columnIndex)
        .map(({ name, parameter, value: cell, rangeMin, rangeMax }) => ({
          name,
          parameter,
          value: cell,
          ...(rangeMin ? { rangeMin } : {}),
          ...(rangeMax ? { rangeMax } : {}),
        })),
    ),
  );
}

function csvOf(rating: RatingBody): string {
  const result = ratingCsv(rating);
  if (!result.ok) throw new Error(`expected a file: ${result.reasons.join(" ")}`);
  return result.csv;
}

describe("ratingCsv", () => {
  it("builds the form of Core's file: a quoted header per table and an empty line after each table, and a line of 80 # between them", () => {
    const hashes = "#".repeat(80);
    expect(csvOf(body())).toBe(
      [
        '"Answer:Years","SetRate:Basic_19501","SetValue:Total"',
        '"1-5","1.5","[Years] * 2"',
        '"6-10","2.5","[Years] * 3"',
        "",
        hashes,
        '"Answer:Area","Refer"',
        '"North","Area check"',
        "",
        "",
      ].join("\r\n"),
    );
  });

  it("reads back with the engine's reader to the items of the mapped rating, in order", () => {
    const rating = body();
    expect(ratingCsvItems(csvOf(rating))).toEqual(itemsOf(rating));
  });

  it("writes each row by column index, not by the order of the conditions and the actions", () => {
    const rating = body({
      tables: [{ rows: [row([item("Answer", "Area", "North", 1)], [item("SetRate", "Basic_19501", "1", 2), item("Refer", null, "Check", 0)])] }],
    });
    const csv = csvOf(rating);
    expect(csv.split("\r\n")[0]).toBe('"Refer","Answer:Area","SetRate:Basic_19501"');
    expect(ratingCsvItems(csv)).toEqual(itemsOf(rating));
  });

  it("keeps a comma, a double quote, a pound sign, and a leading space in a value", () => {
    const values = ["1,000", 'Say "yes"', "£250", " lead", '"', "a,\"b\",c"];
    const rating = body({
      tables: [{ rows: values.map((value) => row([item("Answer", "Area", "North", 0)], [item("Refer", null, value, 1)])) }],
    });
    const csv = csvOf(rating);
    expect(csv).toContain('"Say ""yes"""');
    expect(csv).toContain("£250");
    expect(ratingCsvItems(csv)).toEqual(itemsOf(rating));
  });

  it("doubles a double quote in a header name or parameter", () => {
    const rating = body({ tables: [{ rows: [row([item("Answer", 'Q"1', "x", 0)], [])] }] });
    const csv = csvOf(rating);
    expect(csv.split("\r\n")[0]).toBe('"Answer:Q""1"');
    expect(ratingCsvItems(csv)).toEqual(itemsOf(rating));
  });

  it("writes an empty parameter as a header with no parameter, as Core does", () => {
    const csv = csvOf(body({ tables: [{ rows: [row([item("Answer", "Area", "North", 0)], [item("Refer", "", "Check", 1)])] }] }));
    expect(csv.split("\r\n")[0]).toBe('"Answer:Area","Refer"');
  });

  it("refuses a row that does not fill the columns of the header", () => {
    const result = ratingCsv(
      body({
        tables: [
          {
            rows: [
              row([item("Answer", "Area", "North", 0)], [item("Refer", null, "Check", 1)]),
              row([item("Answer", "Area", "South", 0)], []),
            ],
          },
        ],
      }),
    );
    expect(result).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.columns(1, 2)] });
  });

  it("refuses a row whose column indexes are not 0 to n-1", () => {
    const result = ratingCsv(body({ tables: [{ rows: [row([item("Answer", "Area", "North", 0)], [item("Refer", null, "Check", 2)])] }] }));
    expect(result).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.columns(1, 1)] });
  });

  it("refuses a row with two items in one column", () => {
    const result = ratingCsv(body({ tables: [{ rows: [row([item("Answer", "Area", "North", 0)], [item("Refer", null, "Check", 0)])] }] }));
    expect(result).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.columns(1, 1)] });
  });

  it("refuses a row whose column has another name or parameter than the header", () => {
    const result = ratingCsv(
      body({
        tables: [
          {
            rows: [
              row([item("Answer", "Area", "North", 0)], [item("Refer", null, "Check", 1)]),
              row([item("Answer", "Region", "South", 0)], [item("Refer", null, "Check", 1)]),
            ],
          },
        ],
      }),
    );
    expect(result).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.columns(1, 2)] });
  });

  it("refuses a row whose first cell is empty, because the engine's reader drops it", () => {
    const result = ratingCsv(
      body({
        tables: [
          {
            rows: [
              row([item("Answer", "Area", "North", 0)], [item("Refer", null, "Check", 1)]),
              row([item("Answer", "Area", "", 0)], [item("Refer", null, "Check", 1)]),
            ],
          },
        ],
      }),
    );
    expect(result).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.emptyFirstCell(1, 2)] });
  });

  it("refuses a row whose first value is null", () => {
    const result = ratingCsv(body({ tables: [{ rows: [row([item("Answer", "Area", null, 0)], [item("Refer", null, "Check", 1)])] }] }));
    expect(result).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.emptyFirstCell(1, 1)] });
  });

  it("refuses a table whose first header cell is empty", () => {
    const result = ratingCsv(body({ tables: [{ rows: [row([item("", null, "x", 0)], [item("Refer", null, "Check", 1)])] }] }));
    expect(result).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.emptyHeader(1)] });
  });

  // Slice 12 Task 10e: the value text of a range condition holds the range, such as "1-999". A file holds only the value.
  const ranged = (value: string | null, rangeMin: number, rangeMax: number, extra: RatingRowBody[] = []) =>
    body({ tables: [{ rows: [row([item("Answer", "Years", value, 0, { rangeMin, rangeMax })], [item("SetRate", "Basic_19501", "1.5", 1)]), ...extra] }] });

  it("refuses a condition whose value text does not give its range, and names the table, row, column, value, and range", () => {
    const result = ratingCsv(ranged("3", 1, 5));
    expect(result).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.range(1, 1, 1, "3", 1, 5)] });
  });

  it("writes a condition whose value text is its range, with the value text as it is", () => {
    expect(csvOf(ranged("1-999", 1, 999)).split("\r\n")[1]).toBe('"1-999","1.5"');
  });

  it("compares the range as exact decimals, so that 0.1 equals 0.1 and 1.50 equals 1.5", () => {
    expect(ratingCsv(ranged("0.1-499", 0.1, 499)).ok).toBe(true);
    expect(ratingCsv(ranged("1.50-2.0", 1.5, 2)).ok).toBe(true);
    expect(ratingCsv(ranged("0.3-1", 0.1 + 0.2, 1))).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.range(1, 1, 1, "0.3-1", 0.1 + 0.2, 1)] });
  });

  it("allows spaces around the parts of the value text, and writes the spaces", () => {
    expect(csvOf(ranged(" 1 - 999 ", 1, 999)).split("\r\n")[1]).toBe('" 1 - 999 ","1.5"');
  });

  it("reads a negative minimum before the separator", () => {
    expect(ratingCsv(ranged("-5-10", -5, 10)).ok).toBe(true);
    expect(ratingCsv(ranged("-10--5", -10, -5)).ok).toBe(true);
    expect(ratingCsv(ranged("5-10", -5, 10)).ok).toBe(false);
  });

  it("refuses a range with no value, a value that does not parse, or a range of the wrong order", () => {
    // A null value in the first column also gives the empty first cell reason.
    const empty = ratingCsv(ranged(null, 1, 5));
    expect(!empty.ok && empty.reasons).toContain(RATING_CSV_TEXT.range(1, 1, 1, null, 1, 5));
    expect(ratingCsv(ranged("1 to 5", 1, 5)).ok).toBe(false);
    expect(ratingCsv(ranged("5-1", 1, 5)).ok).toBe(false);
    expect(ratingCsv(ranged("1-5-9", 1, 5)).ok).toBe(false);
  });

  // 2026-12-30: an import to dev had answer texts with a dash. SchemeServe stored the first number and 0 as their range.
  it.each<[string, number]>([
    ["1 - 2 metres", 1],
    ["5 - 15 miles", 5],
    ["15 - 25 miles", 15],
    ["-5 - 10 degrees", -5],
  ])("writes the answer text %s with the range %s to 0 as it is", (value, min) => {
    expect(csvOf(ranged(value, min, 0)).split("\r\n")[1]).toBe(`"${value}","1.5"`);
  });

  it.each<[string, number, number]>([
    // Both parts are numbers, so the range must have both.
    ["1-2", 1, 0],
    ["1 - 2", 1, 0],
    ["1 - 2,000", 1, 0],
    ["1-2-3", 1, 0],
    // No text after the dash.
    ["1 -", 1, 0],
    // The first number is not the minimum, or the maximum is not 0.
    ["2 - 3 metres", 1, 0],
    ["1 - 2 metres", 1, 2],
    // No number before the dash, or no dash.
    ["Up to 1 - 2 metres", 1, 0],
    ["1 metre", 1, 0],
  ])("refuses the value %s with the range %s to %s", (value, min, max) => {
    expect(ratingCsv(ranged(value, min, max))).toEqual({ ok: false, reasons: [value === "1 - 2 metres" || max < min ? RATING_CSV_TEXT.rangeLost(1, 1, 1, value, min, max) : RATING_CSV_TEXT.range(1, 1, 1, value, min, max)] });
  });

  it("does not tell the person to write 1-0, when that is not a range", () => {
    expect(RATING_CSV_TEXT.rangeLost(1, 1, 1, "2 - 3 metres", 1, 0)).toBe(
      'Column 1 of row 1 of table 1 has the value "2 - 3 metres" and the range 1 to 0. A rating file holds only the value, and the value does not give this range. A rating file cannot hold this rating.',
    );
  });

  it("gives the first answer text that SchemeServe stores as a range, and none for a real range", () => {
    const second = row([item("Answer", "Years", "5 - 15 miles", 0, { rangeMin: 5, rangeMax: 0 })], [item("SetRate", "Basic_19501", "2", 1)]);
    expect(answerTextOf(ranged("1 - 2 metres", 1, 0, [second]))).toBe("1 - 2 metres");
    expect(answerTextOf(ranged("1-5", 1, 5, [second]))).toBe("5 - 15 miles");
    expect(answerTextOf(ranged("1-5", 1, 5))).toBeUndefined();
    expect(answerTextOf(ranged("2 - 3 metres", 1, 0))).toBeUndefined();
  });

  it("gives the range reason of the first such condition only", () => {
    const second = row([item("Answer", "Years", "7", 0, { rangeMin: 6, rangeMax: 9 })], [item("SetRate", "Basic_19501", "2", 1)]);
    const third = row([item("Answer", "Years", "8", 0, { rangeMin: 7, rangeMax: 9 })], [item("SetRate", "Basic_19501", "3", 1)]);
    expect(ratingCsv(ranged("1-5", 1, 5, [second, third]))).toEqual({ ok: false, reasons: [RATING_CSV_TEXT.range(1, 2, 1, "7", 6, 9)] });
  });

  it("writes a condition with a range of 0 as a condition with no range", () => {
    const rating = body({ tables: [{ rows: [row([item("Answer", "Years", "3", 0, { rangeMin: 0, rangeMax: 0 })], [item("SetRate", "Basic_19501", "1.5", 1)])] }] });
    expect(ratingCsvItems(csvOf(rating))).toEqual(itemsOf(rating));
  });

  // ratingLimits blocks a null or an empty value before the builder. The builder itself writes a null value after the
  // first column as an empty cell, as Core's writer does, and the reader gives it back as "".
  it("writes a null value after the first column as an empty cell", () => {
    const csv = csvOf(body({ tables: [{ rows: [row([item("Answer", "Area", "North", 0)], [item("Refer", null, null, 1)])] }] }));
    expect(csv.split("\r\n")[1]).toBe('"North",""');
    expect(ratingCsvItems(csv)).toEqual([
      { name: "Answer", parameter: "Area", value: "North" },
      { name: "Refer", parameter: null, value: "" },
    ]);
  });

  // ratingLimits blocks a table with no row before the builder (mappedRating), so the builder does not check it.
  it("leaves a table with no row to ratingLimits, which blocks it", () => {
    const rating = body({ tables: [...body().tables, { rows: [] }] });
    expect(ratingLimits({ ratingId: 0, isMainRiskGroup: false, runIndexes: [0, 1, 2], body: rating })).toContain(RATING_LIMIT_TEXT.emptyTable);
  });

  it("refuses a name or a parameter with a colon, and a line break, with the reasons of the mapped rating", () => {
    const result = ratingCsv(
      body({ tables: [{ rows: [row([item("Answer", "A:B", "North", 0)], [item("Refer", null, "Line\nbreak", 1)])] }] }),
    );
    expect(result).toEqual({ ok: false, reasons: [RATING_IMPORT_TEXT.colon("Answer", "A:B"), RATING_IMPORT_TEXT.lineBreak] });
  });
});

describe("ratingFileName", () => {
  it("holds the target scheme, insurer, risk group, record type, and effective start date, in safe characters", () => {
    expect(ratingFileName(body())).toBe("rating-scheme2101-insurer10005-riskgroup19501-first-premium-2026-01-01.csv");
  });

  it("gives two date versions of one slot two names", () => {
    const first = ratingFileName(body({ effectiveFromDate: "2026-01-01T00:00:00" }));
    const second = ratingFileName(body({ effectiveFromDate: "2026-07-01T00:00:00" }));
    expect(first).not.toBe(second);
  });

  it("names a rating with no start date and keeps only safe characters", () => {
    const name = ratingFileName(body({ recordType: "Renewal / Odd*Type", effectiveFromDate: undefined, riskGroupId: 0 }));
    expect(name).toBe("rating-scheme2101-insurer10005-riskgroup0-renewal-odd-type-no-start-date.csv");
    expect(name).toMatch(/^[A-Za-z0-9._-]+$/);
  });
});

describe("ratingFileList", () => {
  it("gives one entry per file with the target insurer, risk group, record type, and effective dates", () => {
    const list = ratingFileList([body(), body({ recordType: "Renewal", effectiveFromDate: undefined, effectiveToDate: undefined })]);
    expect(list).toEqual([
      {
        fileName: "rating-scheme2101-insurer10005-riskgroup19501-first-premium-2026-01-01.csv",
        schemeId: 2101,
        insurerId: 10005,
        riskGroupId: 19501,
        recordType: "First Premium",
        effectiveFromDate: "2026-01-01T00:00:00",
        effectiveToDate: "2026-12-31T00:00:00",
        insurerName: null,
        riskGroupName: null,
      },
      {
        fileName: "rating-scheme2101-insurer10005-riskgroup19501-renewal-no-start-date.csv",
        schemeId: 2101,
        insurerId: 10005,
        riskGroupId: 19501,
        recordType: "Renewal",
        effectiveFromDate: null,
        effectiveToDate: null,
        insurerName: null,
        riskGroupName: null,
      },
    ]);
  });

  // Slice 12 Task 9: the upload form names the insurer and the risk group, so the list gives the names too.
  it("gives the insurer name and the risk group name of each file when the caller knows them", () => {
    const names = { insurer: (id: number) => (id === 10005 ? "Synth Insurer" : undefined), riskGroup: (id: number) => (id === 19501 ? "Buildings" : undefined) };
    const list = ratingFileList([body(), body({ insurerId: 10006, riskGroupId: 0 })], names);
    expect(list.map(({ insurerName, riskGroupName }) => [insurerName, riskGroupName])).toEqual([
      ["Synth Insurer", "Buildings"],
      [null, null],
    ]);
  });

  it("gives each file a different name when two ratings have the same name parts", () => {
    const list = ratingFileList([body({ effectiveToDate: "2026-06-30T00:00:00" }), body()]);
    expect(list.map((entry) => entry.fileName)).toEqual([
      "rating-scheme2101-insurer10005-riskgroup19501-first-premium-2026-01-01.csv",
      "rating-scheme2101-insurer10005-riskgroup19501-first-premium-2026-01-01-2.csv",
    ]);
  });

  it("gives the list as CSV text with a header row and each cell quoted", () => {
    const names = { insurer: () => 'Synth "Quoted", Insurer', riskGroup: () => undefined };
    const csv = ratingFileListCsv(ratingFileList([body({ effectiveToDate: undefined })], names));
    expect(csv).toBe(
      [
        '"File","Scheme","Insurer","Insurer name","Risk group","Risk group name","Record type","Effective from","Effective to"',
        '"rating-scheme2101-insurer10005-riskgroup19501-first-premium-2026-01-01.csv","2101","10005","Synth ""Quoted"", Insurer","19501","","First Premium","2026-01-01T00:00:00",""',
        "",
      ].join("\r\n"),
    );
  });
});
