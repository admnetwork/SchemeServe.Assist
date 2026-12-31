import { describe, expect, it } from "vitest";
import invalidRaw from "../../../test/fixtures/quote/validate-invalid.json?raw";
import { col, page, q, rule, setOf, show } from "../../../test/property-owners-set";
import { readDryRun, withoutAnsweredSince, withTableRows, type DryRun } from "./dry-run";

// The fixture copies the shape of the failed :validate-all reply on dev of 2026-11-27, request 6: 19 visible invalid
// questions, keyed questions and pages, and each multi-page cell in both the _Row0 and the _Row#0 form. Its names
// are synthetic.
function invalidReply(): Record<string, unknown> {
  return JSON.parse(invalidRaw) as Record<string, unknown>;
}

function questionsOf(reply: Record<string, unknown>): Record<string, Record<string, unknown>> {
  return reply.questions as Record<string, Record<string, unknown>>;
}

function validReply(): Record<string, unknown> {
  const reply = invalidReply();
  const questions: Record<string, unknown> = {};
  for (const name of Object.keys(questionsOf(reply))) questions[name] = { isVisible: true, isValid: true };
  const pages: Record<string, unknown> = {};
  for (const name of Object.keys(reply.pages as object)) pages[name] = { isVisible: true, isValid: true };
  return { ...reply, status: "Valid", questions, pages };
}

describe("readDryRun", () => {
  it("gives the 19 invalid questions of the saved request 6 shape, with Core's message, in reply order", () => {
    const result = readDryRun(invalidReply());
    expect(result?.status).toBe("Invalid");
    if (result?.status !== "Invalid") return;
    expect(result.questions).toHaveLength(19);
    expect(result.questions[0]).toEqual({ name: "TP_Occupancy_Row#0", message: "This question is required for TP_Occupancy_Row#0" });
    expect(result.questions).toContainEqual({ name: "CoverStartDate", message: "Please enter a valid date value for CoverStartDate" });
    expect(result.questions).toContainEqual({ name: "TP_YearBuilt_Row#0", message: "Please enter a year for TP_YearBuilt_Row#0" });
    expect(result.questions.at(-1)).toEqual({ name: "DeclarationAgreed", message: "This question is required for DeclarationAgreed" });
  });

  it("names the visible invalid pages", () => {
    const result = readDryRun(invalidReply());
    expect(result?.status === "Invalid" && result.pages).toEqual(["Page1", "Page4"]);
  });

  it("ignores a _Row0 cell that passes while its _Row#0 cell fails", () => {
    const result = readDryRun(invalidReply());
    if (result?.status !== "Invalid") throw new Error("The fixture is not invalid.");
    const names = result.questions.map((question) => question.name);
    expect(names).toContain("TP_Occupancy_Row#0");
    expect(names).not.toContain("TP_Occupancy_Row0");
    expect(names.filter((name) => /_Row\d+$/.test(name))).toEqual([]);
  });

  it("ignores a _Row0 cell that fails while its _Row#0 cell passes", () => {
    const reply = validReply();
    questionsOf(reply)["TP_Alarm_Row0"] = { isVisible: true, isValid: false, validationError: "This question is required for TP_Alarm_Row0" };
    expect(readDryRun(reply)).toEqual({ status: "Valid" });
  });

  it("ignores an invalid question that is not visible", () => {
    const reply = validReply();
    questionsOf(reply)["HiddenGate"] = { isVisible: false, isValid: false, validationError: "This question is required for HiddenGate" };
    expect(readDryRun(reply)).toEqual({ status: "Valid" });
  });

  it("gives Valid for a Valid reply", () => {
    expect(readDryRun(validReply())).toEqual({ status: "Valid" });
  });

  it("gives Invalid for a Valid status with a visible invalid question", () => {
    const reply = validReply();
    questionsOf(reply)["InsuredName"] = { isVisible: true, isValid: false, validationError: "This question is required for InsuredName" };
    expect(readDryRun(reply)).toEqual({
      status: "Invalid",
      questions: [{ name: "InsuredName", message: "This question is required for InsuredName" }],
      pages: [],
    });
  });

  it("gives Invalid with no question for an Invalid status that names only _Row0 cells", () => {
    const reply = validReply();
    reply.status = "Invalid";
    questionsOf(reply)["TP_Alarm_Row0"] = { isVisible: true, isValid: false, validationError: "This question is required for TP_Alarm_Row0" };
    expect(readDryRun(reply)).toEqual({ status: "Invalid", questions: [], pages: [] });
  });

  it("gives an empty message for an invalid question with no message", () => {
    const reply = validReply();
    reply.status = "Invalid";
    questionsOf(reply)["InsuredName"] = { isVisible: true, isValid: false };
    expect(readDryRun(reply)).toEqual({ status: "Invalid", questions: [{ name: "InsuredName", message: "" }], pages: [] });
  });

  it.each<[string, (reply: Record<string, unknown>) => unknown]>([
    ["a reply that is not an object", () => "Invalid"],
    ["a status that is not Valid or Invalid", (reply) => ({ ...reply, status: "Quoted" })],
    ["no status", (reply) => ({ ...reply, status: undefined })],
    ["questions as a list", (reply) => ({ ...reply, questions: [] })],
    ["pages as a list", (reply) => ({ ...reply, pages: [] })],
    ["a question entry that is not an object", (reply) => ({ ...reply, questions: { ...questionsOf(reply), A: true } })],
    ["a question entry with no isValid", (reply) => ({ ...reply, questions: { ...questionsOf(reply), A: { isVisible: true } } })],
    ["a message that is not text", (reply) => ({ ...reply, questions: { ...questionsOf(reply), A: { isVisible: true, isValid: false, validationError: 3 } } })],
  ])("gives null for %s", (_name, change) => {
    expect(readDryRun(change(invalidReply()))).toBeNull();
  });
});

// Task 9y: a message of Core is for the answers of its check. Synthetic names and values.
describe("withoutAnsweredSince", () => {
  const result = {
    status: "Invalid" as const,
    questions: [
      { name: "Trade_Kind", message: "This question is required for Trade_Kind" },
      { name: "Limit", message: "Value is not a valid option for Limit" },
      { name: "Area_Row#1", message: "This question is required for Area_Row#1" },
    ],
    pages: ["P1"],
  };

  it("keeps each message when the person gave no answer, or the answer that the check sent", () => {
    const sent = [{ questionName: "Limit", value: "5" }];
    expect(withoutAnsweredSince(result, sent, {})).toEqual(result);
    expect(withoutAnsweredSince(result, sent, { LIMIT: "5" })).toEqual(result);
  });

  it("drops the message of a question that the person answered after a check that sent no answer for it", () => {
    expect(withoutAnsweredSince(result, [], { trade_kind: "Designers" })).toEqual({ ...result, questions: result.questions.slice(1) });
  });

  it("drops the message of a question whose answer the person changed", () => {
    const sent = [
      { questionName: "Limit", value: "5" },
      { questionName: "Area_Row#1", value: "x" },
    ];
    expect(withoutAnsweredSince(result, sent, { Limit: "6", "Area_Row#1": "" })).toEqual({ ...result, questions: [result.questions[0]] });
  });

  it("keeps a Valid result", () => {
    expect(withoutAnsweredSince({ status: "Valid" }, [], { Trade_Kind: "Designers" })).toEqual({ status: "Valid" });
  });
});

// R24: Core skips "_Row#0" of a table, and with no later row it checks each column by its name with no row.
describe("withTableRows", () => {
  const set = setOf([
    page("Page1", [
      q("Notes", "Text"),
      q("Loss", "TableControl", { columns: [col("Date", "DatePicker", { required: true }), col("Site", "Address", { required: true }), col("Kind", "DropDown")] }),
      q("Unit", "MultiPage", { columns: [col("Use", "Text", { required: true })] }),
    ]),
  ]);
  const invalid = (...names: string[]): DryRun => ({ status: "Invalid", questions: names.map((name) => ({ name, message: `Required: ${name}` })), pages: ["Page1"] });
  const read = (result: DryRun, answers: Record<string, string> = {}) =>
    withTableRows(result, set, "FirstPremium", Object.entries(answers).map(([questionName, value]) => ({ questionName, value })));

  it("gives a message on a required column with no row to the first row, when that cell has no answer", () => {
    expect(read(invalid("Loss_Date", "Loss_Site_Postcode"), { "Loss_Date_Row#0": " " })).toEqual({
      status: "Invalid",
      questions: [
        { name: "Loss_Date_Row#0", message: "Required: Loss_Date" },
        { name: "Loss_Site_Postcode_Row#0", message: "Required: Loss_Site_Postcode" },
      ],
      pages: ["Page1"],
    });
  });

  it("asks nothing again when the first row has the answer, and stays Invalid", () => {
    expect(read(invalid("Loss_Date"), { "loss_date_row#0": "2026-01-02" })).toEqual({
      status: "Invalid",
      questions: [],
      pages: ["Page1"],
      notChecked: [{ name: "Loss_Date", message: "Required: Loss_Date" }],
    });
  });

  it("asks nothing for an optional column that Core refuses with no row", () => {
    const result = read(invalid("Loss_Kind"));
    expect(result.status === "Invalid" && [result.questions, result.notChecked?.map(({ name }) => name)]).toEqual([[], ["Loss_Kind"]]);
  });

  it("keeps each message on a later row, a multi-page, and a question outside a table", () => {
    const result = invalid("Loss_Date_Row#1", "Unit_Use_Row#0", "Unit_Use", "Notes");
    expect(read(result)).toEqual(result);
    expect(read({ status: "Valid" })).toEqual({ status: "Valid" });
  });

  it("asks nothing for a required cell that is not in play in the first row, because no question can show it", () => {
    const loss = setOf([
      page("Page1", [q("L", "TableControl", { columns: [col("Kind", "Text", { required: true }), col("Detail", "Text", { required: true })] })], [
        show("L_Detail", rule("L_Kind", "NOT_EQUAL", "String", "Fire")),
      ]),
    ]);
    const result = withTableRows(invalid("L_Kind", "L_Detail"), loss, "FirstPremium", [{ questionName: "L_Kind_Row#0", value: "Fire" }]);
    expect(result.status === "Invalid" && [result.questions, result.notChecked?.map(({ name }) => name)]).toEqual([[], ["L_Kind", "L_Detail"]]);
  });

  it("keeps a message on a question whose name starts with the name of a column", () => {
    const near = setOf([page("Page1", [q("Loss", "TableControl", { columns: [col("Site", "Address")] }), q("Loss_Site_Office", "Address", { required: true })])]);
    const result = invalid("Loss_Site_Office_Postcode");
    expect(withTableRows(result, near, "FirstPremium", [])).toEqual(result);
  });
});
