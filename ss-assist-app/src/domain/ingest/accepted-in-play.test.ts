import { describe, expect, it } from "vitest";
import { page, q, rule, setOf, show } from "../../../test/property-owners-set";
import { withoutLeftPlay, type DryRun } from "../quote/dry-run";
import { checkMapping } from "./check-mapping";

// Task 9ab: an accepted value puts another question out of play. Synthetic names and values. The shapes copy two
// triggers of a real set: a Show trigger with a Decimal EQUAL 0 rule that names a data lookup column, and a Show trigger
// with a Decimal EQUAL 0 rule on a choice question whose options are not all numbers.
const options = (...values: string[]) => values.map((value) => ({ key: value, value }));

function testSet() {
  return setOf([
    page(
      "P1",
      [
        q("Years_Here", "DropDown", { required: true, text: "Years at this address?", options: options("0", "1", "2", "3", "4", "5", "5+") }),
        q("Prev_Work", "TextArea", { required: true, text: "Earlier experience in the trade" }),
        q("Hygiene_Rating", "DropDown", { required: true, text: "Hygiene rating?", options: options("Exempt", "0", "1", "2", "3", "4", "5", "Not yet assessed") }),
        q("Rating_Detail", "TextArea", { required: true, text: "Details of the rating" }),
      ],
      [
        // Core reads no data lookup for a Decimal rule (IsDecimalMatch, RES:378-416), so the lookup column has no effect.
        show("Prev_Work", rule("Years_Here", "EQUAL", "Decimal", "0", "DATALOOKUP_ID_9001")),
        show("Rating_Detail", rule("Hygiene_Rating", "EQUAL", "Decimal", "0")),
      ],
    ),
  ]);
}

const REQUIRED = (name: string) => ({ name, message: `This question is required for ${name}` });

// The check before the person accepted a value: both details are in play, because an empty answer reads as 0.
const BEFORE: DryRun = { status: "Invalid", questions: [REQUIRED("Years_Here"), REQUIRED("Prev_Work"), REQUIRED("Hygiene_Rating"), REQUIRED("Rating_Detail")], pages: [] };

describe("checkMapping with an accepted value (hypothesis 1 of Task 9ab)", () => {
  const requiredNames = (answers: Record<string, string>) =>
    checkMapping({ facts: [], dispositions: [] }, "", testSet(), "FirstPremium", { answers })
      .issues.filter((issue) => issue.kind === "required")
      .map((issue) => issue.name);

  it("puts the detail question in play while the trigger question has no answer", () => {
    expect(requiredNames({})).toEqual(["Years_Here", "Prev_Work", "Hygiene_Rating", "Rating_Detail"]);
  });

  it("puts the detail question out of play when an accepted value is not 0", () => {
    expect(requiredNames({ Years_Here: "3", Hygiene_Rating: "5" })).toEqual([]);
  });

  it("keeps the detail question in play for a choice that is not a number, as Core reads it as 0", () => {
    expect(requiredNames({ Years_Here: "3", Hygiene_Rating: "Not yet assessed" })).toEqual(["Rating_Detail"]);
  });
});

describe("withoutLeftPlay", () => {
  const names = (result: DryRun) => (result.status === "Invalid" ? result.questions.map((question) => question.name) : []);

  it("drops the message of a question that left play since the check, because another answer changed", () => {
    const result = withoutLeftPlay(BEFORE, testSet(), "FirstPremium", [], { Years_Here: "3" });
    expect(names(result)).toEqual(["Years_Here", "Hygiene_Rating", "Rating_Detail"]);
  });

  it("keeps the message of a question that a non-number choice keeps in play", () => {
    expect(names(withoutLeftPlay(BEFORE, testSet(), "FirstPremium", [], { Hygiene_Rating: "Not yet assessed" }))).toEqual(names(BEFORE));
    expect(names(withoutLeftPlay(BEFORE, testSet(), "FirstPremium", [], { Hygiene_Rating: "5" }))).toEqual(["Years_Here", "Prev_Work", "Hygiene_Rating"]);
  });

  it("keeps a message that code called not in play also for the answers of the check", () => {
    const sent = [{ questionName: "Years_Here", value: "3" }];
    expect(names(withoutLeftPlay(BEFORE, testSet(), "FirstPremium", sent, { Years_Here: "4" }))).toEqual(names(BEFORE));
  });

  it("keeps a message of a name that is not in the set, and a Valid result", () => {
    const other: DryRun = { status: "Invalid", questions: [REQUIRED("Not_In_Set")], pages: [] };
    expect(withoutLeftPlay(other, testSet(), "FirstPremium", [], { Years_Here: "3" })).toEqual(other);
    expect(withoutLeftPlay({ status: "Valid" }, testSet(), "FirstPremium", [], { Years_Here: "3" })).toEqual({ status: "Valid" });
  });
});
