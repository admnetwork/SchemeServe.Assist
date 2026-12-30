import { describe, expect, it } from "vitest";
import { readActurisWorkbook, type ActurisSource } from "./acturis-read";
import { ANSWER_TYPES, placeOf, rowAccount, unitId, type QuestionUnit } from "./units";
import type { Sheet, SheetRow, Workbook } from "./xlsx";

// Synthetic workbooks in the layout of an Acturis data-capture workbook. The text is invented.

const HEADER = ["PART_MIN_INSTANCES", "PART_MAX_INSTANCES", "PART", "QUESTION", "AVAILABLE_ANSWERS", "ANSWER_DATA_TYPE", "FOLLOWS"];

// One question row: [min, max, part, question, type]. Risk capture has no answers and no follows.
type Q = [string, string, string, string, string];
// One answer row: [min, max, part, question, answer, type, follows].
type A = [string, string, string, string, string, string, string];

function sheet(name: string, rows: string[][], firstNumber = 1): Sheet {
  return { name, rows: rows.map((cells, index): SheetRow => ({ number: firstNumber + index, cells })) };
}

function cover(category = "Commercial", policyType = "Property Owners", target = "Product X"): Sheet {
  return {
    name: "Cover",
    rows: [
      { number: 3, cells: ["", "Product risk data capture specification"] },
      { number: 5, cells: ["", "Category", category] },
      { number: 6, cells: ["", "Policy Type", policyType] },
      { number: 7, cells: ["", "Product Target", target] },
    ],
  };
}

function riskCaptureRow(q: Q): string[] {
  return [q[0], q[1], q[2], q[3], "", q[4]];
}

// Each question gets the answer rows that are given, or one empty answer row.
function workbook(questions: Q[], answers?: A[]): Workbook {
  const answerRows =
    answers ?? questions.map((q): A => [q[0], q[1], q[2], q[3], "", q[4], ""]);
  return {
    sheets: [
      cover(),
      sheet("Risk capture", [HEADER, ...questions.map(riskCaptureRow)]),
      sheet("Risk capture with answers", [HEADER, ...answerRows]),
    ],
  };
}

function read(book: Workbook): ActurisSource {
  const result = readActurisWorkbook(book);
  if (!result.ok) throw new Error(`refused: ${result.refusal}`);
  expect(rowAccount(result.source).complete).toBe(true);
  return result.source;
}

function only(source: ActurisSource, row: number): QuestionUnit {
  const unit = source.units.find((candidate) => candidate.row === row);
  if (unit === undefined) throw new Error(`no unit for row ${row}`);
  return unit;
}

const pad = (depth: number, text: string) => " ".repeat(depth * 6) + text;

describe("readActurisWorkbook", () => {
  it("reads the category, the policy type, and the product target from the cover", () => {
    const source = read(workbook([["1", "1", "Proposer", "Name", "Text"]]));
    expect(source.cover).toEqual({ category: "Commercial", policyType: "Property Owners", productTarget: "Product X" });
  });

  it("reads a cover label with a colon after it", () => {
    const book = workbook([["1", "1", "Proposer", "Name", "Text"]]);
    book.sheets[0] = {
      name: "Cover",
      rows: [{ number: 5, cells: ["", "Category:", "Commercial"] }],
    };
    expect(read(book).cover.category).toBe("Commercial");
  });

  it("gives null for a cover value that the workbook does not hold", () => {
    const book = workbook([["1", "1", "Proposer", "Name", "Text"]]);
    book.sheets.shift();
    expect(read(book).cover).toEqual({ category: null, policyType: null, productTarget: null });
  });

  it("gives one unit for each question row, with a stable id from the sheet and the row number", () => {
    const source = read(
      workbook([
        ["1", "1", "Proposer", "Name", "Text"],
        ["1", "1", "Proposer", "Trade", "Drop Down"],
      ]),
    );
    expect(source.units.map((unit) => unit.id)).toEqual([unitId("risk-capture", 2), unitId("risk-capture", 3)]);
    expect(source.units.map((unit) => unit.id)).toEqual(["risk-capture:2", "risk-capture:3"]);
    expect(source.units.map((unit) => unit.question)).toEqual(["Name", "Trade"]);
    expect(source.failed).toEqual([]);
  });

  it("keys the rows by the row number of the sheet", () => {
    const book: Workbook = {
      sheets: [
        cover(),
        {
          name: "Risk capture",
          rows: [
            { number: 1, cells: HEADER },
            { number: 4, cells: riskCaptureRow(["1", "1", "Proposer", "Name", "Text"]) },
          ],
        },
        {
          name: "Risk capture with answers",
          rows: [
            { number: 1, cells: HEADER },
            { number: 9, cells: ["1", "1", "Proposer", "Name", "", "Text", ""] },
          ],
        },
      ],
    };
    const unit = only(read(book), 4);
    expect(unit.id).toBe("risk-capture:4");
    expect(unit.answerRows.map((row) => row.row)).toEqual([9]);
  });

  it("gives the part path and the depth to depth 3, six spaces for each step", () => {
    const source = read(
      workbook([
        ["1", "1", pad(0, "Premises"), "Address", "Address"],
        ["1", "280", pad(1, "Premises Cover"), "Sum insured", "Currency 0.dp"],
        ["1", "1", pad(2, "Occupancy Details"), "Occupied", "Drop Down"],
        ["0", "20", pad(3, "Commercial Occupant(s)"), "Trade", "Power List"],
        ["1", "1", pad(1, "Liability"), "Limit", "Currency 0.dp"],
      ]),
    );
    expect(source.units.map((unit) => [unit.depth, unit.partPath])).toEqual([
      [0, ["Premises"]],
      [1, ["Premises", "Premises Cover"]],
      [2, ["Premises", "Premises Cover", "Occupancy Details"]],
      [3, ["Premises", "Premises Cover", "Occupancy Details", "Commercial Occupant(s)"]],
      [1, ["Premises", "Liability"]],
    ]);
  });

  it("gives the question depth from the spaces before the question", () => {
    const source = read(
      workbook(
        [
          ["1", "1", "Proposer", "Status of entity", "Drop Down"],
          ["1", "1", "Proposer", pad(1, "Charity number"), "Text"],
          ["1", "1", "Proposer", pad(2, "Charity name"), "Text"],
        ],
        [
          ["1", "1", "Proposer", "Status of entity", "Charity", "Drop Down", ""],
          ["1", "1", "Proposer", pad(1, "Charity number"), "", "Text", "Status of entity = Charity"],
          ["1", "1", "Proposer", pad(2, "Charity name"), "", "Text", "Charity number = 1"],
        ],
      ),
    );
    expect(source.units.map((unit) => [unit.question, unit.questionDepth])).toEqual([
      ["Status of entity", 0],
      ["Charity number", 1],
      ["Charity name", 2],
    ]);
  });

  it("gives the repeat limits of the part", () => {
    const source = read(
      workbook([
        ["1", "280", "Premises", "Address", "Address"],
        ["0", "10", "Employee Groups", "Number of employees", "Number 0.dp"],
      ]),
    );
    expect(source.units.map((unit) => unit.repeat)).toEqual([
      { min: 1, max: 280 },
      { min: 0, max: 10 },
    ]);
  });

  it("reads every answer type of the spec", () => {
    expect([...ANSWER_TYPES]).toEqual([
      "Drop Down",
      "Text",
      "Currency 0.dp",
      "Number 0.dp",
      "Percentage 2.dp",
      "Multiple Answers",
      "Power List",
      "Address",
      "Year",
      "Date",
      "Dynamic - Drop Down",
      "Dynamic - Multi Ans",
    ]);
    const source = read(workbook(ANSWER_TYPES.map((type, index): Q => ["1", "1", "Part", `Question ${index}`, type])));
    expect(source.units.map((unit) => unit.answerType)).toEqual([...ANSWER_TYPES]);
  });

  it("reads an answer type with other spaces or case", () => {
    const source = read(workbook([["1", "1", "Part", "Question", " drop  down "]]));
    expect(source.units[0].answerType).toBe("Drop Down");
  });

  it("keeps a row with no type and no question as a unit with no type", () => {
    const source = read(
      workbook([
        ["1", "1", "Proposer", "", ""],
        ["1", "1", "Proposer", "Name", ""],
      ]),
    );
    expect(source.units.map((unit) => [unit.question, unit.answerType])).toEqual([
      ["", null],
      ["Name", null],
    ]);
    expect(source.failed).toEqual([]);
  });

  it("gives the answers and the triggers of each question, and keeps every answer row", () => {
    const source = read(
      workbook(
        [
          ["1", "1", "Proposer", "Status of entity", "Drop Down"],
          ["1", "1", "Proposer", pad(1, "Trade"), "Power List"],
        ],
        [
          ["1", "1", "Proposer", "Status of entity", "Charity", "Drop Down", ""],
          ["1", "1", "Proposer", "Status of entity", "Limited company", "Drop Down", ""],
          ["1", "1", "Proposer", pad(1, "Trade"), "Bakery", "Power List", "Status of entity = Charity"],
          ["1", "1", "Proposer", pad(1, "Trade"), "Bakery", "Power List", "Status of entity = Limited company"],
          ["1", "1", "Proposer", pad(1, "Trade"), " Florist ", "Power List", "Status of entity = Charity"],
        ],
      ),
    );
    const status = only(source, 2);
    expect(status.answers).toEqual(["Charity", "Limited company"]);
    expect(status.triggers).toEqual([]);
    expect(status.answerRows).toEqual([
      { row: 2, answer: "Charity", follows: "" },
      { row: 3, answer: "Limited company", follows: "" },
    ]);
    const trade = only(source, 3);
    expect(trade.answers).toEqual(["Bakery", "Florist"]);
    expect(trade.triggers).toEqual(["Status of entity = Charity", "Status of entity = Limited company"]);
    expect(trade.answerRows.map((row) => row.row)).toEqual([4, 5, 6]);
    expect(trade.answerRows[2].answer).toBe(" Florist ");
  });

  it("keeps one unit for each row of a question text that occurs in many parts, with its part path", () => {
    const source = read(
      workbook(
        [
          ["1", "1", pad(0, "Buildings"), "Sum insured", "Currency 0.dp"],
          ["1", "1", pad(0, "Stock"), "Sum insured", "Currency 0.dp"],
          ["1", "1", pad(0, "Stock"), "Title 1", "Text"],
          ["1", "1", pad(1, "Floating Stock"), "Sum insured", "Currency 0.dp"],
          ["1", "1", pad(0, "Contents"), "Title 1", "Text"],
        ],
      ),
    );
    const sumInsured = source.units.filter((unit) => unit.question === "Sum insured");
    expect(sumInsured.map((unit) => [unit.id, unit.partPath])).toEqual([
      ["risk-capture:2", ["Buildings"]],
      ["risk-capture:3", ["Stock"]],
      ["risk-capture:5", ["Stock", "Floating Stock"]],
    ]);
    expect(sumInsured.map((unit) => unit.answerRows.map((row) => row.row))).toEqual([[2], [3], [5]]);
    expect(source.units.filter((unit) => unit.question === "Title 1").map((unit) => unit.partPath)).toEqual([
      ["Stock"],
      ["Contents"],
    ]);
  });

  it("matches a repeated part and question under different parents to its own answer rows", () => {
    const source = read(
      workbook(
        [
          ["1", "1", pad(0, "Buildings"), "Excess", "Drop Down"],
          ["1", "1", pad(1, "Glass"), "Excess", "Drop Down"],
          ["1", "1", pad(0, "Contents"), "Excess", "Drop Down"],
          ["1", "1", pad(1, "Glass"), "Excess", "Drop Down"],
        ],
        [
          ["1", "1", pad(0, "Buildings"), "Excess", "100", "Drop Down", ""],
          ["1", "1", pad(1, "Glass"), "Excess", "50", "Drop Down", ""],
          ["1", "1", pad(0, "Contents"), "Excess", "250", "Drop Down", ""],
          ["1", "1", pad(1, "Glass"), "Excess", "75", "Drop Down", ""],
          ["1", "1", pad(1, "Glass"), "Excess", "80", "Drop Down", ""],
        ],
      ),
    );
    expect(source.units.map((unit) => [unit.partPath, unit.answers])).toEqual([
      [["Buildings"], ["100"]],
      [["Buildings", "Glass"], ["50"]],
      [["Contents"], ["250"]],
      [["Contents", "Glass"], ["75", "80"]],
    ]);
  });

  it("splits the answer rows of identical adjacent question rows evenly", () => {
    const source = read(
      workbook(
        [
          ["1", "1", "Terrorism", "Cover selected", "Drop Down"],
          ["1", "1", "Terrorism", "Cover selected", "Drop Down"],
        ],
        [
          ["1", "1", "Terrorism", "Cover selected", "Yes", "Drop Down", ""],
          ["1", "1", "Terrorism", "Cover selected", "Yes", "Drop Down", ""],
        ],
      ),
    );
    expect(source.units.map((unit) => unit.answerRows.map((row) => row.row))).toEqual([[2], [3]]);
  });

  it("fails identical adjacent question rows whose answer rows do not split evenly", () => {
    const result = readActurisWorkbook(
      workbook(
        [
          ["1", "1", "Terrorism", "Cover selected", "Drop Down"],
          ["1", "1", "Terrorism", "Cover selected", "Drop Down"],
        ],
        [
          ["1", "1", "Terrorism", "Cover selected", "Yes", "Drop Down", ""],
          ["1", "1", "Terrorism", "Cover selected", "No", "Drop Down", ""],
          ["1", "1", "Terrorism", "Cover selected", "Yes", "Drop Down", ""],
        ],
      ),
    );
    if (!result.ok) throw new Error("refused");
    expect(result.source.units).toEqual([]);
    expect(result.source.failed.map((unit) => [unit.id, unit.code, unit.answerRows])).toEqual([
      ["risk-capture:2", "answers-unsplit", [2, 3, 4]],
      ["risk-capture:3", "answers-unsplit", []],
    ]);
    expect(rowAccount(result.source).complete).toBe(true);
  });

  describe("failed units", () => {
    function failed(questions: Q[], answers?: A[]) {
      const result = readActurisWorkbook(workbook(questions, answers));
      if (!result.ok) throw new Error("refused");
      expect(rowAccount(result.source).complete).toBe(true);
      return result.source;
    }

    it("fails a part whose spaces are not a multiple of six", () => {
      const source = failed([
        ["1", "1", "Proposer", "Name", "Text"],
        ["1", "1", "   Address", "Line 1", "Text"],
      ]);
      expect(source.units.map((unit) => unit.row)).toEqual([2]);
      expect(source.failed).toEqual([
        {
          id: "risk-capture:3",
          sheet: "risk-capture",
          questionRow: 3,
          answerRows: [3],
          code: "part-indent",
          reason: "The spaces before the part are not a multiple of six.",
          part: "Address",
          partPath: [],
          question: "Line 1",
          triggers: [],
        },
      ]);
    });

    it("fails a part that is more than one step deeper than the part above it", () => {
      const source = failed([
        ["1", "1", pad(0, "Proposer"), "Name", "Text"],
        ["1", "1", pad(2, "Address"), "Line 1", "Text"],
      ]);
      expect(source.failed.map((unit) => unit.code)).toEqual(["part-depth"]);
    });

    it("fails every row under a part that is too deep", () => {
      const source = failed([
        ["1", "1", pad(0, "Proposer"), "Name", "Text"],
        ["1", "1", pad(2, "Address"), "Line 1", "Text"],
        ["1", "1", pad(3, "Previous address"), "Line 1", "Text"],
        ["1", "1", pad(1, "Contact"), "Phone", "Text"],
      ]);
      expect(source.units.map((unit) => [unit.row, unit.partPath])).toEqual([
        [2, ["Proposer"]],
        [5, ["Proposer", "Contact"]],
      ]);
      expect(source.failed.map((unit) => [unit.id, unit.code, unit.answerRows])).toEqual([
        ["risk-capture:3", "part-depth", [3]],
        ["risk-capture:4", "part-depth", [4]],
      ]);
    });

    it("fails every row under a part whose spaces are not a multiple of six", () => {
      const source = failed([
        ["1", "1", pad(0, "Proposer"), "Name", "Text"],
        ["1", "1", " ".repeat(9) + "Address", "Line 1", "Text"],
        ["1", "1", pad(2, "Previous address"), "Line 1", "Text"],
        ["1", "1", pad(1, "Contact"), "Phone", "Text"],
      ]);
      expect(source.units.map((unit) => [unit.row, unit.partPath])).toEqual([
        [2, ["Proposer"]],
        [5, ["Proposer", "Contact"]],
      ]);
      expect(source.failed.map((unit) => [unit.id, unit.code, unit.answerRows])).toEqual([
        ["risk-capture:3", "part-indent", [3]],
        ["risk-capture:4", "part-depth", [4]],
      ]);
    });

    it("fails a question row with no answer rows when its key occurs again later", () => {
      const source = failed(
        [
          ["1", "1", "Proposer", "X", "Drop Down"],
          ["1", "1", "Proposer", "Y", "Drop Down"],
          ["1", "1", "Proposer", "X", "Drop Down"],
        ],
        [
          ["1", "1", "Proposer", "Y", "Yes", "Drop Down", ""],
          ["1", "1", "Proposer", "X", "Red", "Drop Down", ""],
          ["1", "1", "Proposer", "X", "Blue", "Drop Down", ""],
        ],
      );
      expect(source.units.map((unit) => [unit.row, unit.answerRows.map((row) => row.row)])).toEqual([
        [3, [2]],
        [4, [3, 4]],
      ]);
      expect(source.failed.map((unit) => [unit.id, unit.code, unit.answerRows])).toEqual([
        ["risk-capture:2", "no-answer-rows", []],
      ]);
    });

    it("fails answer rows before the match that occur in no later question row", () => {
      const source = failed(
        [
          ["1", "1", "Proposer", "A", "Drop Down"],
          ["1", "1", "Proposer", "B", "Drop Down"],
        ],
        [
          ["1", "1", "Proposer", "Z", "Red", "Drop Down", ""],
          ["1", "1", "Proposer", "A", "Yes", "Drop Down", ""],
          ["1", "1", "Proposer", "B", "No", "Drop Down", ""],
        ],
      );
      expect(source.units.map((unit) => [unit.question, unit.answerRows.map((row) => row.row)])).toEqual([
        ["A", [3]],
        ["B", [4]],
      ]);
      expect(source.failed.map((unit) => [unit.id, unit.code, unit.answerRows])).toEqual([
        ["with-answers:2", "orphan-answer-rows", [2]],
      ]);
    });

    it("fails a row with no part", () => {
      expect(failed([["1", "1", "  ", "Name", "Text"]]).failed.map((unit) => unit.code)).toEqual(["no-part"]);
    });

    it("fails a question whose spaces are not a multiple of six", () => {
      expect(failed([["1", "1", "Proposer", "  Name", "Text"]]).failed.map((unit) => unit.code)).toEqual([
        "question-indent",
      ]);
    });

    it("fails a row whose repeat limits are not whole numbers, or whose minimum is above its maximum", () => {
      const source = failed([
        ["", "1", "A", "Q", "Text"],
        ["1", "x", "B", "Q", "Text"],
        ["2", "1", "C", "Q", "Text"],
        ["1", "0", "D", "Q", "Text"],
        ["1.5", "2", "E", "Q", "Text"],
      ]);
      expect(source.units).toEqual([]);
      expect(source.failed.map((unit) => unit.code)).toEqual(Array(5).fill("repeat-limits"));
    });

    it("fails an answer type that the spec does not list", () => {
      expect(failed([["1", "1", "Proposer", "Name", "Slider"]]).failed.map((unit) => unit.code)).toEqual([
        "answer-type",
      ]);
    });

    it("fails a row with an answer type but no question", () => {
      expect(failed([["1", "1", "Proposer", "", "Text"]]).failed.map((unit) => unit.code)).toEqual([
        "type-without-question",
      ]);
    });

    it("fails a question row with no answer rows", () => {
      const source = failed(
        [
          ["1", "1", "Proposer", "Name", "Text"],
          ["1", "1", "Proposer", "Trade", "Drop Down"],
          ["1", "1", "Proposer", "Age", "Number 0.dp"],
        ],
        [
          ["1", "1", "Proposer", "Name", "", "Text", ""],
          ["1", "1", "Proposer", "Age", "", "Number 0.dp", ""],
        ],
      );
      expect(source.units.map((unit) => unit.question)).toEqual(["Name", "Age"]);
      expect(source.failed.map((unit) => [unit.id, unit.code, unit.answerRows])).toEqual([
        ["risk-capture:3", "no-answer-rows", []],
      ]);
    });

    it("fails answer rows that match no question row, and keeps the rows after them", () => {
      const source = failed(
        [
          ["1", "1", "Proposer", "Name", "Text"],
          ["1", "1", "Proposer", "Age", "Number 0.dp"],
        ],
        [
          ["1", "1", "Proposer", "Name", "", "Text", ""],
          ["1", "1", "Proposer", "Trade", "Bakery", "Drop Down", ""],
          ["1", "1", "Proposer", "Trade", "Florist", "Drop Down", ""],
          ["1", "1", "Proposer", "Age", "", "Number 0.dp", ""],
          ["1", "1", "Other", "Colour", "Red", "Drop Down", ""],
        ],
      );
      expect(source.units.map((unit) => [unit.question, unit.answerRows.map((row) => row.row)])).toEqual([
        ["Name", [2]],
        ["Age", [5]],
      ]);
      expect(source.failed.map((unit) => [unit.id, unit.questionRow, unit.code, unit.answerRows])).toEqual([
        ["with-answers:3", null, "orphan-answer-rows", [3, 4]],
        ["with-answers:6", null, "orphan-answer-rows", [6]],
      ]);
    });

    it("keeps the answer rows of a failed question row in its failed unit", () => {
      const source = failed(
        [["1", "1", "Proposer", "Name", "Slider"]],
        [
          ["1", "1", "Proposer", "Name", "1", "Slider", ""],
          ["1", "1", "Proposer", "Name", "2", "Slider", ""],
        ],
      );
      expect(source.failed.map((unit) => unit.answerRows)).toEqual([[2, 3]]);
    });

    it("gives a failed unit its part path, and an empty path when the read does not know the place of the part", () => {
      const source = failed(
        [
          ["1", "1", "Proposer", "Name", "Text"],
          ["1", "1", pad(1, "Money"), "Sum", "Slider"],
          ["1", "1", pad(3, "Safe"), "Make", "Text"],
          ["1", "1", "", "Age", "Text"],
        ],
        [
          ["1", "1", "Proposer", "Name", "", "Text", ""],
          ["1", "1", pad(1, "Glass"), "Sign", "", "Text", ""],
        ],
      );
      expect(source.failed.map((unit) => [unit.id, unit.part, unit.partPath]).sort()).toEqual([
        ["risk-capture:3", "Money", ["Proposer", "Money"]],
        ["risk-capture:4", "Safe", []],
        ["risk-capture:5", "", []],
        ["with-answers:3", "Glass", ["Proposer", "Glass"]],
      ]);
    });

    it("keeps each different trigger of a refused row, and of answer rows with no question row", () => {
      const source = failed(
        [
          ["1", "1", "Proposer", "Name", "Text"],
          ["1", "1", "Proposer", "Sum", "Slider"],
        ],
        [
          ["1", "1", "Proposer", "Name", "", "Text", ""],
          ["1", "1", "Proposer", "Sum", "", "Slider", " Trade = Baker "],
          ["1", "1", "Proposer", "Sum", "", "Slider", "Trade = Baker"],
          ["1", "1", "Proposer", "Sum", "", "Slider", "Trade = Grocer"],
          ["1", "1", "Proposer", "Lost", "", "Text", "Name = X"],
        ],
      );
      expect(source.failed.map((unit) => [unit.id, unit.triggers]).sort()).toEqual([
        ["risk-capture:3", ["Trade = Baker", "Trade = Grocer"]],
        ["with-answers:6", ["Name = X"]],
      ]);
    });

    it("holds fixed text only in each reason", () => {
      const source = failed([
        ["1", "1", "Secret part", "Secret question", "Secret type"],
        ["x", "1", "Secret part", "Secret question 2", "Text"],
      ]);
      for (const unit of source.failed) expect(unit.reason).not.toMatch(/Secret/);
    });
  });

  it("records a blank row and gives it no unit", () => {
    const book = workbook(
      [
        ["1", "1", "Proposer", "Name", "Text"],
        ["", "", "", "", ""],
      ],
      [["1", "1", "Proposer", "Name", "", "Text", ""]],
    );
    book.sheets[2].rows.push({ number: 4, cells: ["", " ", ""] });
    const source = read(book);
    expect(source.units.map((unit) => unit.row)).toEqual([2]);
    expect(source.blank).toEqual([
      { sheet: "risk-capture", row: 3 },
      { sheet: "with-answers", row: 4 },
    ]);
  });

  it("counts every row of both sheets in a unit, a failed unit, or a blank row", () => {
    const source = read(
      workbook(
        [
          ["1", "1", "Proposer", "Name", "Text"],
          ["1", "1", "Proposer", "Trade", "Slider"],
          ["1", "1", "Proposer", "Age", "Number 0.dp"],
        ],
        [
          ["1", "1", "Proposer", "Name", "", "Text", ""],
          ["1", "1", "Proposer", "Trade", "Bakery", "Slider", ""],
          ["1", "1", "Proposer", "Trade", "Florist", "Slider", ""],
          ["1", "1", "Proposer", "Age", "", "Number 0.dp", ""],
        ],
      ),
    );
    expect(source.counts).toEqual({ questionRows: 3, answerRows: 4 });
    expect(rowAccount(source)).toEqual({
      complete: true,
      questionRows: { total: 3, units: 2, failed: 1, blank: 0 },
      answerRows: { total: 4, units: 2, failed: 2, blank: 0 },
      problems: [],
    });
  });

  it("reads the columns by their headers, in any order", () => {
    const order = [5, 3, 2, 1, 0, 4, 6];
    const reorder = (cells: string[]) => order.map((index) => cells[index] ?? "");
    const book = workbook([["1", "280", "Premises", "Address", "Address"]]);
    for (const name of ["Risk capture", "Risk capture with answers"]) {
      const target = book.sheets.find((candidate) => candidate.name === name);
      if (target === undefined) throw new Error("no sheet");
      target.rows = target.rows.map((row) => ({ number: row.number, cells: reorder(row.cells) }));
    }
    const unit = read(book).units[0];
    expect([unit.partPath, unit.question, unit.answerType, unit.repeat]).toEqual([
      ["Premises"],
      "Address",
      "Address",
      { min: 1, max: 280 },
    ]);
  });

  describe("refusals", () => {
    it("refuses a workbook with no answer sheet", () => {
      const book = workbook([["1", "1", "Proposer", "Name", "Text"]]);
      book.sheets.pop();
      expect(readActurisWorkbook(book)).toMatchObject({ ok: false, refusal: "no-answers-sheet" });
    });

    it("refuses a workbook with no Risk capture sheet", () => {
      const book = workbook([["1", "1", "Proposer", "Name", "Text"]]);
      book.sheets.splice(1, 1);
      expect(readActurisWorkbook(book)).toMatchObject({ ok: false, refusal: "no-risk-capture" });
    });

    it("refuses a sheet that does not have a column that the read needs", () => {
      const book = workbook([["1", "1", "Proposer", "Name", "Text"]]);
      book.sheets[2].rows[0] = { number: 1, cells: HEADER.filter((name) => name !== "FOLLOWS") };
      expect(readActurisWorkbook(book)).toMatchObject({ ok: false, refusal: "missing-column" });
      const second = workbook([["1", "1", "Proposer", "Name", "Text"]]);
      second.sheets[1].rows[0] = { number: 1, cells: HEADER.filter((name) => name !== "PART") };
      expect(readActurisWorkbook(second)).toMatchObject({ ok: false, refusal: "missing-column" });
    });
  });
});

describe("rowAccount", () => {
  it("reports a row that is in two places, and a total that does not match", () => {
    const source = read(workbook([["1", "1", "Proposer", "Name", "Text"]]));
    const broken: ActurisSource = {
      ...source,
      units: [...source.units, { ...source.units[0], id: "risk-capture:9" }],
    };
    const account = rowAccount(broken);
    expect(account.complete).toBe(false);
    expect(account.problems.length).toBeGreaterThan(0);
    const short: ActurisSource = { ...source, units: [] };
    expect(rowAccount(short).complete).toBe(false);
  });
});

describe("the problems of the row account", () => {
  const source = read(workbook([["1", "1", "Proposer", "Name", "Text"]]));

  it("have the right form for one row and for more rows", () => {
    expect(rowAccount({ ...source, blank: [{ sheet: "risk-capture", row: 2 }], counts: { ...source.counts, questionRows: 2 } }).problems).toEqual([
      'Assist has a fault: it counted 1 row of the sheet "Risk capture" more than one time.',
    ]);
    expect(rowAccount({ ...source, units: [], counts: { questionRows: 1, answerRows: 2 } }).problems).toEqual([
      'Assist has a fault: the sheet "Risk capture" has 1 row, but Assist counted 0.',
      'Assist has a fault: the sheet "Risk capture with answers" has 2 rows, but Assist counted 0.',
    ]);
  });
});

describe("placeOf", () => {
  it("gives the sheet and the row of an id", () => {
    expect(placeOf(unitId("with-answers", 12))).toEqual({ sheet: "with-answers", row: 12 });
    expect(placeOf("risk-capture:4/trigger:2")).toEqual({ sheet: "risk-capture", row: 4 });
    expect(placeOf("x9")).toBeUndefined();
  });
});
