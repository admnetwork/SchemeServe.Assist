import { describe, expect, it } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import type { QuoteDraft } from "../../domain/quote/quote-answers";
import { checkMapping } from "../../domain/ingest/check-mapping";
import type { Disposition, Fact } from "../../domain/ingest/facts";
import { resolveDecisions } from "../../domain/ingest/resolve";
import { optionLabels } from "../../domain/ingest/set-behaviour";
import { decisionView } from "./useIngest";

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
