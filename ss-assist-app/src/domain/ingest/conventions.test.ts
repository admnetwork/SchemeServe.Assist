import { describe, expect, it } from "vitest";
import { page, q, setOf, yesNo } from "../../../test/property-owners-set";
import { checkConventions, conventionRowsOfLookup, parseConventionRows, type ConventionRow } from "./conventions";
import scheme2313 from "../../../dev-conventions/2313.json";

// Task 9u: scheme conventions. A synthetic set. No value comes from inputs/.

function testSet() {
  return setOf([
    page("Page1", [
      q("AgeBuilt", "DropDown", {
        required: true,
        options: [
          { key: "-select-", value: "-select-" },
          { key: "Pre 1850", value: "Pre 1850" },
          { key: "Post 1850", value: "Post 1850" },
        ],
      }),
      q("Limit", "DropDown", { options: [{ key: "£2,500", value: "£2,500" }, { key: "£5,000", value: "£5,000" }] }),
      q("Alarm", "Radio", { options: yesNo() }),
      q("Staff", "Number"),
      q("Start", "DatePicker"),
      q("Agreed", "CheckBox"),
      q("Notes", "Text"),
      q("Trade", "FileLookup", { fileLookup: "9100" }),
    ]),
  ]);
}

function row(question: string, value: string, condition = "no-answer", basis = "Synthetic pattern: a test row."): ConventionRow {
  return { question, value, condition, basis };
}

describe("parseConventionRows", () => {
  it("reads an array of rows with four text fields", () => {
    expect(parseConventionRows([{ question: "AgeBuilt", value: "Post 1850", condition: "no-answer", basis: "A basis." }])).toEqual([row("AgeBuilt", "Post 1850", "no-answer", "A basis.")]);
  });

  it("refuses a file that is not an array of such rows", () => {
    expect(parseConventionRows({})).toBeNull();
    expect(parseConventionRows([{ question: "AgeBuilt", value: 1850, condition: "no-answer", basis: "A basis." }])).toBeNull();
    expect(parseConventionRows([{ question: "AgeBuilt", value: "Post 1850", condition: "no-answer" }])).toBeNull();
    expect(parseConventionRows([{ question: "", value: "Post 1850", condition: "no-answer", basis: "A basis." }])).toBeNull();
  });
});

describe("conventionRowsOfLookup", () => {
  it("reads the four columns Question, Value, Condition, Basis in that order", () => {
    expect(
      conventionRowsOfLookup([
        ["AgeBuilt", "Post 1850", "no-answer", "A basis."],
        ["Alarm", "No", "no-answer", null],
      ]),
    ).toEqual({ rows: [row("AgeBuilt", "Post 1850", "no-answer", "A basis.")], bad: 1 });
  });

  it("counts a row with too few columns or an empty question as bad", () => {
    expect(conventionRowsOfLookup([["AgeBuilt", "Post 1850"], ["", "x", "no-answer", "b"]])).toEqual({ rows: [], bad: 2 });
  });
});

describe("checkConventions", () => {
  it("keeps a row whose value is an option of a choice question, by the question name in upper case", () => {
    const result = checkConventions([row("agebuilt", "Post 1850")], testSet(), "FirstPremium");
    expect(result.unused).toBe(0);
    expect(result.usable.get("AGEBUILT")).toEqual({ question: "AgeBuilt", value: "Post 1850", condition: "no-answer", basis: "Synthetic pattern: a test row." });
  });

  it("ignores and counts a value that is not an option, a placeholder, an unknown question, and an unknown condition", () => {
    const result = checkConventions(
      [row("AgeBuilt", "1850"), row("AgeBuilt", "-select-"), row("Unknown", "x"), row("Alarm", "No", "always"), row("Staff", "12 people"), row("Start", "31/12/2020"), row("Agreed", "yes")],
      testSet(),
      "FirstPremium",
    );
    expect(result.usable.size).toBe(0);
    expect(result.unused).toBe(7);
  });

  it("takes a value whose HTML entities decode to exactly one option, as the option", () => {
    const result = checkConventions([row("Limit", "&#163;2,500")], testSet(), "FirstPremium");
    expect(result.usable.get("LIMIT")?.value).toBe("£2,500");
  });

  it("checks a number, a date, a tick, and text by the control type", () => {
    const result = checkConventions([row("Staff", "0"), row("Start", "2020-12-31"), row("Agreed", "checked"), row("Notes", "None")], testSet(), "FirstPremium");
    expect(result.unused).toBe(0);
    expect([...result.usable.keys()]).toEqual(["STAFF", "START", "AGREED", "NOTES"]);
  });

  it("takes a FileLookup value only when its lookup was read and holds the value", () => {
    expect(checkConventions([row("Trade", "Bakery")], testSet(), "FirstPremium").unused).toBe(1);
    const lookups = new Map([["9100", ["Bakery", "Florist"]]]);
    expect(checkConventions([row("Trade", "Bakery")], testSet(), "FirstPremium", lookups).usable.get("TRADE")?.value).toBe("Bakery");
    expect(checkConventions([row("Trade", "Garage")], testSet(), "FirstPremium", lookups).unused).toBe(1);
  });

  it("uses no row of a question that has two rows, and counts both", () => {
    const result = checkConventions([row("Alarm", "No"), row("Alarm", "Yes")], testSet(), "FirstPremium");
    expect(result.usable.size).toBe(0);
    expect(result.unused).toBe(2);
  });
});

describe("dev-conventions/2313.json", () => {
  it("holds the rows of the 2313 data (Task 9x), each with the condition no-answer and a basis", () => {
    const rows = parseConventionRows(scheme2313);
    expect(rows?.map((item) => [item.question, item.value, item.condition])).toEqual([
      ["2313yrstradeexpDB", "0", "no-answer"],
      ["2313grillesYN", "No", "no-answer"],
      ["2313shuttYN", "No", "no-answer"],
      ["2313AgeBuildDB", "Post 1850", "no-answer"],
      ["2313SontheDDB", "Not yet assessed", "no-answer"],
    ]);
    // A basis names a pattern, not a case or a client: no case id or other long number.
    for (const item of rows ?? []) {
      expect(item.basis.trim()).not.toBe("");
      expect(item.basis).not.toMatch(/\d{5,}/);
    }
  });
});

// Task 9x, sub-task 3 (Nic, 2026-11-30): a person must not see the name of another product. No basis of a local
// convention file names a product of the deny list.
const PRODUCT_NAMES = ["Heron", "Acturis"];
const localFiles = import.meta.glob<unknown>("../../../dev-conventions/*.json", { eager: true, import: "default" });

describe("dev-conventions: neutral basis texts", () => {
  it("has at least one file to check", () => {
    expect(Object.keys(localFiles).length).toBeGreaterThan(0);
  });

  it.each(Object.entries(localFiles))("%s names no product in a basis", (_path, json) => {
    const rows = parseConventionRows(json);
    expect(rows).not.toBeNull();
    for (const item of rows ?? []) {
      for (const name of PRODUCT_NAMES) expect(item.basis.toLowerCase()).not.toContain(name.toLowerCase());
      expect(item.basis).toMatch(/^Convention for this scheme: /);
    }
  });
});
