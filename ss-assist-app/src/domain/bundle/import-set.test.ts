import { describe, expect, it } from "vitest";
import { checkSet, type SaveBody } from "./import-set";

// Slice 11 Task 32: the read-back of an import also compares the conditions of the pages and the questions.

const rule = (testQuestionName: string, testValue: string | null, more: object = {}) => ({ testQuestionName, warningText: null, testValue, testParameter: null, testParameterColumnIndex: 1, testType: "EQUAL", testValueType: "String", actionType: "DisplayTrigger", ...more });
const question = (formName: string, columns: string[] = []) => ({ name: formName, formName, columns: columns.map((column) => ({ name: column, formName: column })) });
const show = (targetQuestion: string, ...rules: object[]) => ({ action: "Show", targetQuestion, rules });

const page = (questionTriggers: object[]) => ({ questionPageId: "Page1", pageTitle: "Boats", isPostQuote: false, questions: [question("Moored"), question("Mooring"), question("Trailers", ["Lock", "LockType"])], questionTriggers });
const MOORING = show("Mooring", rule("Moored", "Yes"));
const LOCK = show("Trailers_LockType", rule("Trailers_Lock", "Yes"));
const PAGE = { action: "Show", pageName: "Page1", rules: [rule("Kind", "Boat")] };
const sent = (questionTriggers: object[] = [MOORING, LOCK], pageTriggers: object[] = [PAGE]): SaveBody => ({ questionPages: [page(questionTriggers)], pageTriggers, riskGroups: [] });
const missing = (body: SaveBody, read: SaveBody) => checkSet(body, read).missing;

describe("the conditions in the read-back of a set", () => {
  it("match when the read holds each one, in another order and with the values that Core changes", () => {
    const changed = show("Mooring", rule("Moored", "Yes", { testValueType: "Boolean", testParameter: "", warningText: "" }));
    const result = checkSet(sent(), sent([LOCK, changed]));
    expect(result.missing).toEqual([]);
    expect(result.rows.filter((row) => row.field.includes("condition"))).toEqual([
      expect.objectContaining({ field: "Question set: conditions of page Boats", matches: true }),
    ]);
  });

  it.each([
    ["a question", sent([LOCK]), ["a condition of Mooring on page Boats"]],
    ["a column", sent([MOORING]), ["a condition of Trailers_LockType on page Boats"]],
    ["a page", sent([MOORING, LOCK], []), ["a condition of page Boats"]],
  ])("are missing when the read lost the condition of %s", (_, read, lost) => {
    expect(missing(sent(), read)).toEqual(lost);
  });

  it.each([
    ["another answer", show("Mooring", rule("Moored", "No"))],
    ["another question", show("Mooring", rule("Kind", "Yes"))],
    ["another test", show("Mooring", rule("Moored", "Yes", { testType: "NOT_EQUAL" }))],
    ["the opposite action", { ...MOORING, action: "Hide" }],
    ["one rule less", MOORING, show("Mooring", rule("Moored", "Yes"), rule("Kind", "Boat"))],
  ])("are missing when the read has %s", (_, read, own = MOORING) => {
    expect(missing(sent([own], []), sent([read], []))).toEqual(["a condition of Mooring on page Boats"]);
  });

  it("count each of two equal conditions", () => {
    expect(missing(sent([MOORING, MOORING], []), sent([MOORING], []))).toEqual(["a condition of Mooring on page Boats"]);
  });

  it("are not missing when Core never keeps them: no rule, or a target that is not on the page", () => {
    const body = sent([show("Mooring"), show("Nowhere", rule("Moored", "Yes"))], [{ ...PAGE, pageName: "Page9" }, { ...PAGE, rules: [] }]);
    const result = checkSet(body, sent([], []));
    expect(result.missing).toEqual([]);
    expect(result.rows.some((row) => row.field.includes("condition"))).toBe(false);
  });

  it("name only the page when the read has no such page", () => {
    expect(missing(sent(), { questionPages: [], pageTriggers: [], riskGroups: [] })).toEqual(["page Boats"]);
  });

  it("are read from a body that has no lists", () => {
    expect(missing({ questionPages: [{ questionPageId: "Page1", pageTitle: "Boats" }], riskGroups: [] }, { questionPages: [{ questionPageId: "Page1" }], riskGroups: [] })).toEqual([]);
  });
});
