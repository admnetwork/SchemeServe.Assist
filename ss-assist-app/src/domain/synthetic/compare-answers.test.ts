import { describe, expect, it } from "vitest";
import { col, page, propertyOwnersSet, q, setOf, yesNo } from "../../../test/property-owners-set";
import { makeScenario } from "../../../test/synthetic";
import { checkMapping } from "../ingest/check-mapping";
import type { Destination, Disposition, Fact, MappedValue } from "../ingest/facts";
import { generateAnswers } from "./answers";
import { compareAnswers } from "./compare-answers";
import { submissionText, type Presentation } from "./document";
import type { GeneratorData } from "./make-sets";
import { submissionPlan, type SubmissionItem } from "./submission-items";

// The comparison of an ingestion with the known answers of a made-up document (slice 13 Task 39). All values are made up.

const SET = setOf([
  page("Page1", [
    q("Start_Date", "InceptionDate", { text: "Start date" }),
    q("Proposer", "Client.ContactName", { text: "Proposer" }),
    q("Turnover", "Money", { text: "Turnover" }),
    q("Roof", "Text", { text: "Roof" }),
    q("Agree", "CheckBox", { text: "Agreed" }),
    q("Trade", "Text", { text: "Trade" }),
    q("Mail", "Client.Email", { text: "Email" }),
  ]),
  page("Page2", [q("Claims", "TableControl", { text: "Claims", columns: [col("Amount", "Number", { text: "Amount" }), col("Settled", "Radio", { text: "Settled", options: yesNo() })] })]),
]);

const question = (name: string): Destination => ({ kind: "question", name });
const amount = (row: number): Destination => ({ kind: "cell", table: "Claims", column: "Amount", row });
type Known = { label: string; destination: Destination; value: MappedValue; kind?: SubmissionItem["kind"]; text?: string; row?: SubmissionItem["row"] };
const START: Known = { label: "Start date", destination: question("Start_Date"), value: "2027-03-01", kind: "date" };
const TURNOVER: Known = { label: "Turnover", destination: question("Turnover"), value: "250000", kind: "number" };
const ROOF: Known = { label: "Roof", destination: question("Roof"), value: "Slate" };
const PROPOSER: Known = { label: "Proposer", destination: question("Proposer"), value: { Title: "Ms", Firstname: "Ada", Surname: "Test" }, text: "Proposer: Ms Ada Test" };

// Each answer is one line of the text, "Label: value".
const textOf = ({ label, value, text }: Known) => text ?? `${label}: ${typeof value === "string" ? value : Object.values(value).join(" ")}`;
function documentOf(known: readonly Known[], over: Partial<Presentation> = {}): Presentation {
  const items = known.map(({ label, destination, value, kind = "text", row = null }, index): SubmissionItem => ({
    id: `a${index + 1}`,
    label,
    kind,
    unit: "plain",
    values: value === "checked" ? ["Yes"] : typeof value === "string" ? [value] : [...new Set(Object.values(value))],
    options: [],
    row,
    target: { destination, value },
  }));
  return {
    schemeId: 40001,
    setNumber: 1,
    style: "tidy",
    created: new Date(2026, 11, 24),
    sections: [{ title: "Details", items, blocks: [{ kind: "list", title: null, statements: known.map((one, index) => ({ text: textOf(one), ids: [`a${index + 1}`] })) }] }],
    typed: [],
    withheld: 0,
    ...over,
  };
}

type Mapped = { quote: string; value: string; to?: Destination; as?: MappedValue; disposition?: Disposition };
function compare(document: Presentation, mapped: readonly Mapped[], notRead: string[] = []) {
  const facts = mapped.map(({ quote, value }, index): Fact => ({ id: `f${index + 1}`, topic: "t", label: "l", value, source: "submission", quote }));
  const dispositions = mapped.map(
    ({ to, as, value, disposition }, index): Disposition => (disposition ? { ...disposition, factId: `f${index + 1}` } : { factId: `f${index + 1}`, state: "mapped", destination: to!, value: as ?? value, conversion: "Made up" }),
  );
  return compareAnswers(document, checkMapping({ facts, dispositions }, submissionText(document), SET, "FirstPremium"), SET, "FirstPremium", new Set(notRead));
}
const states = (result: ReturnType<typeof compareAnswers>) => Object.fromEntries(result.answers.map(({ label, state }) => [label, state]));

describe("compareAnswers", () => {
  it("shows each answer as right, wrong, or missing, with the quote", () => {
    const result = compare(documentOf([START, TURNOVER, ROOF]), [
      { quote: "Start date: 2027-03-01", value: "2027-03-01", to: question("Start_Date") },
      { quote: "Turnover: 250000", value: "250000", to: question("Turnover"), as: "25000" },
    ]);
    expect(states(result)).toEqual({ "Start date": "right", Turnover: "wrong", Roof: "missing" });
    const [start, turnover, roof] = result.answers;
    expect(start).toMatchObject({ known: ["2027-03-01"], given: [{ value: "2027-03-01", quote: "Start date: 2027-03-01", isSent: true }] });
    expect(turnover).toMatchObject({ known: ["250000"], given: [{ value: "25000", quote: "Turnover: 250000" }] });
    // A missing answer has no quote of the ingestion, so it shows the text of the document that has it.
    expect(roof).toMatchObject({ given: [], stated: "Roof: Slate", isAsked: false });
  });

  it("follows the rules of E3: no regard to case or white space, and two different values are wrong", () => {
    const document = documentOf([ROOF, { label: "Trade", destination: question("Trade"), value: "Glass blower" }]);
    const mapped: Mapped[] = [
      { quote: "Trade: Glass blower", value: "glass  BLOWER", to: question("trade") },
      { quote: "Roof: Slate", value: "Slate", to: question("Roof") },
      { quote: "Roof: Slate", value: "Tile", to: question("Roof") },
    ];
    expect(states(compare(document, mapped))).toEqual({ Roof: "wrong", Trade: "right" });
  });

  it("gives no credit to a fact whose quote is not in the document", () => {
    expect(states(compare(documentOf([ROOF]), [{ quote: "The roof is slate", value: "Slate", to: question("Roof") }]))).toEqual({ Roof: "missing" });
  });

  it("reads two forms of one number as one value, and a tick as Yes", () => {
    const document = documentOf([TURNOVER, { label: "Agreed", destination: question("Agree"), value: "checked", kind: "yes-no", text: "Agreed: Yes" }]);
    const result = compare(document, [
      { quote: "Turnover: 250000", value: "250000", to: question("Turnover"), as: "250000.00" },
      { quote: "Agreed: Yes", value: "Yes", to: question("Agree") },
    ]);
    expect(states(result)).toEqual({ Turnover: "right", Agreed: "right" });
  });

  it("compares each part of a name, through the client type of its question", () => {
    const to: Destination = { kind: "client", type: "ContactName" };
    const quote = "Proposer: Ms Ada Test";
    expect(states(compare(documentOf([PROPOSER]), [{ quote, value: "Ms Ada Test", to, as: { Title: "Ms", Firstname: "Ada", Surname: "Test" } }]))).toEqual({ Proposer: "right" });
    expect(states(compare(documentOf([PROPOSER]), [{ quote, value: "Ms Ada Test", to, as: { Title: "Ms", Firstname: "Ada", Surname: "Best" } }]))).toEqual({ Proposer: "wrong" });
  });

  it("does not want the second copy of an email that the document gives one time", () => {
    const mail: Known = { label: "Email", destination: question("Mail"), value: { Email: "ada@example.com", ConfirmEmail: "ada@example.com" }, text: "Email: ada@example.com" };
    const mapped = (as: MappedValue): Mapped[] => [{ quote: "Email: ada@example.com", value: "ada@example.com", to: question("Mail"), as }];
    expect(states(compare(documentOf([mail]), mapped({ Email: "ada@example.com" })))).toEqual({ Email: "right" });
    expect(states(compare(documentOf([mail]), mapped({ Email: "ada@example.com", ConfirmEmail: "bob@example.com" })))).toEqual({ Email: "wrong" });
  });

  it("compares a table by its row", () => {
    const claim = (number: number, value: string): Known => ({ label: "Amount", destination: amount(number - 1), value, kind: "number", row: { table: "Claims", number }, text: `Claims ${number}: Amount: ${value}` });
    const document = documentOf([claim(1, "4100"), claim(2, "5200")]);
    const result = compare(document, [
      { quote: "Claims 1: Amount: 4100", value: "4100", to: amount(1) },
      { quote: "Claims 2: Amount: 5200", value: "5200", to: amount(0) },
    ]);
    expect(result.answers.map(({ label, state }) => [label, state])).toEqual([["Claims 1: Amount", "wrong"], ["Claims 2: Amount", "wrong"]]);
    expect(result.extras).toEqual([]);
  });

  it("lists an answer that the document does not have, also when it is one part of a known question", () => {
    const result = compare(documentOf([ROOF, PROPOSER]), [
      { quote: "Roof: Slate", value: "Slate", to: question("Roof") },
      { quote: "Roof: Slate", value: "Roofer", to: question("Trade") },
      { quote: "Proposer: Ms Ada Test", value: "Ms Ada Test", to: question("Proposer"), as: { Title: "Ms", Firstname: "Ada", MiddleName: "Zed", Surname: "Test" } },
    ]);
    expect(result.extras.map(({ label, given }) => [label, given[0]!.value, given[0]!.quote])).toContainEqual(["Trade", "Roofer", "Roof: Slate"]);
    expect(result.extras.every(({ label }) => label !== "Roof")).toBe(true);
    // The set decides which parts a name has. A part that it does not have is in no answer of the document.
    expect(result.extras.some(({ label }) => /^Proposer/.test(label))).toBe(true);
  });

  it("says when an extra answer is not in the answers that Assist sends by itself", () => {
    const result = compare(documentOf([ROOF]), [{ quote: "Roof: Slate", value: "Slate", to: question("Turnover"), as: "12" }]);
    expect(result.extras).toMatchObject([{ label: "Turnover", given: [{ value: "12", isSent: false }] }]);
  });

  it("puts an answer that failed the proof apart, and never counts it as a fault of the ingestion", () => {
    const document = documentOf([{ ...ROOF, text: "Roof: Thatch" }, START]);
    const result = compare(document, [{ quote: "Roof: Thatch", value: "Thatch", to: question("Roof") }]);
    expect(states(result)).toEqual({ "Start date": "missing" });
    expect(result.apart).toMatchObject([{ label: "Roof", reason: "proof", given: [{ value: "Thatch" }] }]);
    expect(result.extras).toEqual([]);
  });

  it("marks an extra answer that comes from a text of the document that no answer gives", () => {
    const document = documentOf([ROOF]);
    const [section] = document.sections;
    const list = section!.blocks![0]!;
    if (list.kind === "table") throw new Error("The block is a list.");
    const wrong = { ...document, sections: [{ ...section!, blocks: [{ ...list, statements: [...list.statements, { text: "Turnover: £987,654", ids: [] }] }] }] };
    const result = compare(wrong, [{ quote: "Turnover: £987,654", value: "£987,654", to: question("Turnover"), as: "987654" }]);
    expect(result.extras).toMatchObject([{ label: "Turnover", isInDocument: true }]);
  });

  it("puts the answers of a page that the model did not map apart", () => {
    const result = compare(documentOf([ROOF, START]), [], ["ROOF"]);
    expect(result.apart).toMatchObject([{ label: "Roof", reason: "not-mapped" }]);
    expect(states(result)).toEqual({ "Start date": "missing" });
  });

  it("puts an answer apart when the question set of the ingestion does not have its question", () => {
    const result = compare(documentOf([{ label: "Old", destination: question("Old_Question"), value: "Blue" }]), []);
    expect(result.apart).toMatchObject([{ label: "Old", reason: "not-in-set" }]);
  });

  it("says when the review asks the person for a missing answer", () => {
    const result = compare(documentOf([ROOF]), [{ quote: "Roof: Slate", value: "Slate", disposition: { factId: "", state: "needs clarification", question: "Which?", destination: question("Roof") } }]);
    expect(result.answers).toMatchObject([{ state: "missing", isAsked: true }]);
  });

  it("does not send an answer that the person typed, and does not compare it", () => {
    const document = documentOf([ROOF], { typed: [{ ...documentOf([TURNOVER]).sections[0]!.items[0]!, id: "a9" }] });
    expect(submissionText(document)).not.toContain("250000");
    const result = compare(document, []);
    expect(result.answers.map(({ label }) => label)).toEqual(["Roof"]);
    expect(result.apart).toMatchObject([{ label: "Turnover", reason: "typed" }]);
  });

  it("gives a whole score to an ingestion that maps each answer of a made set, and a missing answer for each one that it leaves out", { timeout: 20_000 }, () => {
    for (const seed of ["one", "two", "three"]) {
      const set = propertyOwnersSet();
      const data = { set, lookups: new Map(), notRead: [], rules: { rules: [], problems: [], insurerNames: new Map(), questionTexts: new Map(), choiceQuestions: new Set(), checkSources: {} } } as unknown as GeneratorData;
      const plan = submissionPlan(data, { answers: generateAnswers(set, makeScenario({ seed })) }, { quoteType: "FirstPremium" });
      const items = plan.sections.flatMap((section) => section.items);
      const lineOf = ({ label, row, values }: SubmissionItem) => `${row ? `${row.table} ${row.number}: ` : ""}${label}: ${values.join(" ")}`;
      const document: Presentation = {
        ...documentOf([]),
        sections: plan.sections.map(({ title, items: own }) => ({ title, items: own, blocks: [{ kind: "list", title: null, statements: own.map((item) => ({ text: lineOf(item), ids: [item.id] })) }] })),
      };
      const mapped = (skip: number) => {
        const used = items.filter((_, index) => index !== skip);
        const facts = used.map((item, index): Fact => ({ id: `f${index}`, topic: "t", label: "l", value: item.values.join(" "), source: "submission", quote: lineOf(item) }));
        const dispositions = used.map((item, index): Disposition => ({ factId: `f${index}`, state: "mapped", ...item.target, conversion: "Made up" }));
        return compareAnswers(document, checkMapping({ facts, dispositions }, submissionText(document), set, "FirstPremium"), set, "FirstPremium", new Set());
      };
      const whole = mapped(-1);
      expect(whole.extras, seed).toEqual([]);
      expect(whole.answers.length, seed).toBeGreaterThan(5);
      expect(whole.answers.filter(({ state }) => state !== "right"), seed).toEqual([]);
      expect(mapped(0).answers.filter(({ state }) => state !== "right").map(({ state }) => state), seed).toEqual(["missing"]);
    }
  });
});
