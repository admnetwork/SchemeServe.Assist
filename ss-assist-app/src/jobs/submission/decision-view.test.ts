import { describe, expect, it } from "vitest";
import { page, q, rule, setOf, show } from "../../../test/property-owners-set";
import type { QuoteDraft } from "../../domain/quote/quote-answers";
import { checkMapping } from "../../domain/ingest/check-mapping";
import type { Disposition, Fact } from "../../domain/ingest/facts";
import { resolveDecisions } from "../../domain/ingest/resolve";
import { optionLabels } from "../../domain/ingest/set-behaviour";
import { shownBecauseOf, withShownBecause } from "../../domain/ingest/shown-because";
import { becauseLines } from "./decision-words";
import { decisionView } from "./decision-view";

// Review of T9f: an accepted derived value can go stale when the inception date changes after the accept. The row
// says what code works out now, and the decision opens again. Code does not change the value. All values are synthetic.

const SUBMISSION = "Date of birth (DD/MM/YYYY) | 13/10/1972";
const NOW = new Date("2026-11-27T10:00:00Z");

function set() {
  return setOf([
    page("Page1", [
      q("Start_Date", "InceptionDate"),
      q("AgeofInsured", "DropDown", {
        text: "Proposer's Date of Birth",
        options: [
          { key: "18 to 49", value: "1" },
          { key: "50 to 59", value: "2" },
          { key: "60+", value: "3" },
        ],
      }),
    ]),
  ]);
}

const dob: Fact = { id: "f1", topic: "proposer", label: "Date of birth", value: "13/10/1972", source: "submission", quote: SUBMISSION };
const clarify: Disposition = { factId: "f1", state: "needs clarification", question: "Which band?", destination: { kind: "question", name: "AgeofInsured" }, conversion: "age at inception" };

function viewOf(draft: QuoteDraft) {
  const checked = checkMapping({ facts: [dob], dispositions: [clarify] }, SUBMISSION, set(), "FirstPremium", { now: NOW });
  const decision = resolveDecisions(checked, set(), "FirstPremium", { draft, today: "2026-11-27" }).find((item) => item.kind === "misfit")!;
  return decisionView(decision, { text: SUBMISSION, facts: new Map([[dob.id, dob]]), labels: optionLabels(set()), invalid: new Map(), clefFailed: new Set() });
}

describe("decisionView: a derived value that goes stale", () => {
  it("shows no stale note while the accepted value still holds", () => {
    const view = viewOf(new Map([["AgeofInsured", { value: "2", source: "derived" }]]));
    expect(view.status).toBe("accepted");
    expect(view.notes.some((note) => note.startsWith("Worked out again"))).toBe(false);
  });

  it("says what code works out now, and opens the decision again", () => {
    const view = viewOf(
      new Map([
        ["AgeofInsured", { value: "2", source: "derived" }],
        ["Start_Date", { value: "2032-10-13", source: "person" }],
      ]),
    );
    expect(view.open).toBe(true);
    expect(view.status).toBe("derived-chose");
    expect(view.notes).toContain("Worked out again: now 60+");
    expect(view.derived?.value).toBe("3");
  });
});

// Slice 5 Task 18c: the quote of a decision on a page that the vision model read carries the mark of that page.
describe("decisionView: a quote on a page that the vision model read", () => {
  it("marks the quote with its page and its check", () => {
    const checked = checkMapping({ facts: [dob], dispositions: [clarify] }, SUBMISSION, set(), "FirstPremium", { now: NOW });
    const decision = resolveDecisions(checked, set(), "FirstPremium", { draft: new Map(), today: "2026-11-27" }).find((item) => item.kind === "misfit")!;
    const context = { text: SUBMISSION, facts: new Map([[dob.id, dob]]), labels: optionLabels(set()), invalid: new Map(), clefFailed: new Set<string>() };
    expect(decisionView(decision, { ...context, visionPages: [{ page: 4, start: 0, end: SUBMISSION.length, checked: false }] }).quotes[0]?.vision).toEqual({ page: 4, checked: false });
    expect(decisionView(decision, context).quotes[0]).not.toHaveProperty("vision");
  });
});

// Review of Task 9q, R1: a conflict of a misfit fact and a fitted fact has no values of its own to offer. The row then
// shows the question's own control with every option, and both quotes.
describe("decisionView: a conflict of a misfit and a fitted answer", () => {
  it("offers the question's own options, not a list of values, and shows both quotes", () => {
    const text = "Cameras: Yes\nCameras again: No";
    const cameras = () => setOf([page("Page1", [q("Cameras", "DropDown", { options: ["No", "Internal", "External"].map((value) => ({ key: value, value })) })])]);
    const a: Fact = { id: "a", topic: "risk", label: "Cameras", value: "Yes", source: "submission", quote: "Cameras: Yes" };
    const b: Fact = { id: "b", topic: "risk", label: "Cameras again", value: "No", source: "submission", quote: "Cameras again: No" };
    const dispositions: Disposition[] = [a, b].map((f) => ({ factId: f.id, state: "mapped", destination: { kind: "question", name: "Cameras" }, value: f.value }));
    const checked = checkMapping({ facts: [a, b], dispositions }, text, cameras(), "FirstPremium", { now: NOW });
    const decision = resolveDecisions(checked, cameras(), "FirstPremium").find((item) => item.kind === "conflict")!;
    const view = decisionView(decision, { text, facts: new Map([a, b].map((f) => [f.id, f])), labels: optionLabels(cameras()), invalid: new Map(), clefFailed: new Set() });
    expect(view.choices).toBeUndefined();
    expect(view.parts.map((part) => part.control)).toEqual([{ kind: "options", options: ["No", "Internal", "External"] }]);
    expect(view.quotes.map((quote) => quote.text).sort()).toEqual(["Cameras again: No", "Cameras: Yes"]);
  });
});

// Task 9s (Nic, 2026-11-30): the row of a required or invalid decision says which answer puts its question in play.
describe("decisionView: the answer that puts a required question in play", () => {
  const text = "Synthetic proposal form\nAll employees paid below the threshold: No";
  const exempt: Fact = { id: "f2", topic: "employees", label: "Below threshold", value: "No", source: "submission", quote: "All employees paid below the threshold: No" };
  const exemptText = "Are all employees paid below the threshold?";

  function gatedSet() {
    return setOf([
      page(
        "Page1",
        [q("Exempt", "Radio", { text: exemptText, options: [{ key: "Yes", value: "Yes" }, { key: "No", value: "No" }] }), q("RefNumber", "Text", { required: true, text: "Reference number" })],
        [show("RefNumber", rule("Exempt", "EQUAL", "String", "No"))],
      ),
    ]);
  }

  function requiredView(reasons: Parameters<typeof withShownBecause>[1]) {
    const checked = { answers: [], issues: [{ kind: "required" as const, factId: null, blocking: true, name: "RefNumber", inPlay: true as const, message: "" }] };
    const [decision] = withShownBecause(resolveDecisions(checked, gatedSet(), "FirstPremium"), reasons);
    return decisionView(decision!, { text, facts: new Map([[exempt.id, exempt]]), labels: optionLabels(gatedSet()), invalid: new Map(), clefFailed: new Set() });
  }

  it("names the fact, its label, and its line", () => {
    const reasons = shownBecauseOf(gatedSet(), "FirstPremium", { defaults: {}, answers: [{ factId: "f2", name: "Exempt", value: "No" }], draft: new Map(), now: NOW });
    const view = requiredView(reasons);
    expect(view.because).toEqual([[{ name: "Exempt", text: exemptText, value: "No", source: { kind: "fact", factId: "f2", label: "Below threshold", line: 2 } }]]);
    expect(becauseLines(view.because!)).toEqual([`Shown because ${exemptText} (Exempt) is No, from the fact Below threshold (line 2).`]);
  });

  it("names the scheme default", () => {
    const reasons = shownBecauseOf(gatedSet(), "FirstPremium", { defaults: { Exempt: "No" }, answers: [], draft: new Map(), now: NOW });
    expect(becauseLines(requiredView(reasons).because!)).toEqual([`Shown because ${exemptText} (Exempt) is No, from the scheme default.`]);
  });

  it("names the person's answer", () => {
    const reasons = shownBecauseOf(gatedSet(), "FirstPremium", { defaults: {}, answers: [], draft: new Map([["Exempt", { value: "No", source: "person" }]]), now: NOW });
    expect(becauseLines(requiredView(reasons).because!)).toEqual([`Shown because ${exemptText} (Exempt) is No, from your answer.`]);
  });

  it("has no line when code gives no reason", () => {
    expect(requiredView(new Map()).because).toBeUndefined();
  });

  it("lists each condition of an AND, and each true branch of an OR on its own line", () => {
    const lines = becauseLines([
      [
        { name: "A", text: "Question A", value: "x", source: { kind: "default" } },
        { name: "B", text: null, value: "", source: null },
      ],
      [{ name: "C", text: "Question C", value: "y", source: { kind: "clef" } }],
    ]);
    expect(lines).toEqual([
      "Shown because Question A (A) is x, from the scheme default, and B has no answer.",
      "Also shown because Question C (C) is y, from Clef's choice.",
    ]);
  });
});

// Task 9t: the note of 0 years at a previous address names both facts, and a misfit of tick marks says why Clef gives
// no proposal. All values are synthetic.
describe("decisionView: Task 9t notes", () => {
  it("shows the note of 0 years at a previous address on a required decision", () => {
    const text = "Year business established | 2023\nYear established at this address (yyyy) 2023";
    const previous = () => setOf([page("Page1", [q("YearsPrevious", "Number", { text: "Number of years trading at a previous address?", required: true })])]);
    const facts: Fact[] = [
      { id: "a", topic: "risk", label: "Year business established", value: "2023", source: "submission", quote: "Year business established | 2023" },
      { id: "b", topic: "risk", label: "Year established at this address", value: "2023", source: "submission", quote: "Year established at this address (yyyy) 2023" },
    ];
    const aside = (id: string): Disposition => ({ factId: id, state: "not relevant", reason: "Not asked." });
    const checked = checkMapping({ facts, dispositions: [aside("a"), aside("b")] }, text, previous(), "FirstPremium", { now: NOW });
    const decision = resolveDecisions(checked, previous(), "FirstPremium", { draft: new Map(), today: "2026-11-27" }).find((item) => item.kind === "required")!;
    const view = decisionView(decision, { text, facts: new Map(facts.map((item) => [item.id, item])), labels: optionLabels(previous()), invalid: new Map(), clefFailed: new Set() });
    expect(view.status).toBe("derived-chose");
    expect(view.notes).toContain('0 years at a previous address: the fact "Year business established" and the fact "Year established at this address" both give the year 2023.');
  });

  it("says that Clef gives no proposal for a value of tick marks", () => {
    const text = "CCTV installed [x] [ ]";
    const cctv = () => setOf([page("Page1", [q("CCTV", "DropDown", { options: ["No", "Internal", "External"].map((value) => ({ key: value, value })) })])]);
    const marks: Fact = { id: "t", topic: "risk", label: "CCTV installed", value: "[x] [ ]", source: "submission", quote: text };
    const clarify: Disposition = { factId: "t", state: "needs clarification", question: "Which option?", destination: { kind: "question", name: "CCTV" } };
    const checked = checkMapping({ facts: [marks], dispositions: [clarify] }, text, cctv(), "FirstPremium", { now: NOW });
    const decision = resolveDecisions(checked, cctv(), "FirstPremium", { draft: new Map() }).find((item) => item.kind === "misfit")!;
    const view = decisionView(decision, { text, facts: new Map([[marks.id, marks]]), labels: optionLabels(cctv()), invalid: new Map(), clefFailed: new Set() });
    expect(view.notes).toContain("The value is only tick marks, so Clef gives no proposal. Choose the option that the marked box stands for.");
  });
});

// Task 9v: a tick reading that code cannot prove shows the model's value with its own status, not as a value that
// code worked out.
describe("decisionView: a tick reading that code cannot prove", () => {
  it("shows the note and the model status", () => {
    const text = "Page 1\nListed building    [ ]    [x]";
    const tickSet = () => setOf([page("Page1", [q("Listed", "DropDown", { options: [{ key: "Yes", value: "Yes" }, { key: "No", value: "No" }] })])]);
    const listed: Fact = { id: "k", topic: "risk", label: "Listed building", value: "No", source: "submission", quote: "Listed building [ ] [x]" };
    const disposition: Disposition = { factId: "k", state: "mapped", destination: { kind: "question", name: "Listed" }, value: "No" };
    const checked = checkMapping({ facts: [listed], dispositions: [disposition] }, text, tickSet(), "FirstPremium", { now: NOW });
    const decision = resolveDecisions(checked, tickSet(), "FirstPremium", { draft: new Map() }).find((item) => item.name === "Listed")!;
    const view = decisionView(decision, { text, facts: new Map([[listed.id, listed]]), labels: optionLabels(tickSet()), invalid: new Map(), clefFailed: new Set() });
    expect(view.notes).toContain("Code cannot prove which column the marked box stands for.");
    expect(view.notes).not.toContain("The value No fits no option.");
    expect(view.status).toBe("derived-chose");
    expect(view.derived?.by).toBe("model");
  });
});
