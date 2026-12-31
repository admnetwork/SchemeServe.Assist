import { describe, expect, it } from "vitest";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { checkMapping } from "../../domain/ingest/check-mapping";
import type { Disposition, Fact } from "../../domain/ingest/facts";
import { acceptAllPicks, acceptPick, resolveDecisions, undoPick, type Decision } from "../../domain/ingest/resolve";
import { buildReview, keepDecisions, openFactIds } from "../../domain/ingest/review";
import { optionLabels } from "../../domain/ingest/set-behaviour";
import type { QuoteDraft } from "../../domain/quote/quote-answers";
import { reviewText } from "./review-text";
import { decisionView } from "./decision-view";

// Task 9aa (Nic, 2026-11-30): a fact with more than one disposition that code cannot prove becomes one decision of the
// kind "Answers". Each proposed answer is a row that the person accepts or declines. No answer of the fact goes to the
// body before the person accepts it. Synthetic labels and values only.

const NOW = new Date("2026-11-27T10:00:00Z");
const CONDITION = "No room is let, so no guestroom is available to let.";

type SetOptions = { roomsShownByYes?: boolean; requiredRooms?: boolean; bandOptions?: boolean };

const set = (options: SetOptions = {}) =>
  setOf([
    page(
      "Page1",
      [
        q("Rooms_YN", "Radio", { text: "Are there any guestrooms available to let?", options: yesNo(), required: options.requiredRooms === true }),
        q("Rooms_Num", "Number", { text: "How many rooms are let?" }),
        q("Rooms_Band", "Radio", {
          text: "Band of rooms let",
          options: [
            { key: "None", value: "None" },
            { key: "1 to 5", value: "1 to 5" },
          ],
        }),
      ],
      options.roomsShownByYes === true ? [show("Rooms_Num", rule("Rooms_YN", "EQUAL", "String", "Yes"))] : [],
    ),
  ]);

const TEXT = `Synthetic proposal
Number of bedrooms let 0
`;
const rooms = (): Fact => ({ id: "fr", topic: "risk", label: "Number of bedrooms let", value: "0", source: "submission", quote: "Number of bedrooms let 0" });

function to(name: string, value: string, conversion?: string): Disposition {
  return { factId: "fr", state: "mapped", destination: { kind: "question", name }, value, ...(conversion === undefined ? {} : { conversion }) };
}

const BEDROOMS = [to("Rooms_YN", "No", CONDITION), to("Rooms_Num", "0")];

function run(options: { dispositions?: Disposition[]; draft?: QuoteDraft; declined?: ReadonlySet<string>; set?: SetOptions } = {}) {
  const draft = options.draft ?? new Map();
  const answers = Object.fromEntries([...draft].map(([name, item]) => [name, item.value]));
  const own = set(options.set);
  const checked = checkMapping({ facts: [rooms()], dispositions: options.dispositions ?? BEDROOMS }, TEXT, own, "FirstPremium", { now: NOW, answers });
  const decisions = resolveDecisions(checked, own, "FirstPremium", { draft, today: "2026-11-27", declined: options.declined ?? new Set() });
  return { checked, decisions, own };
}

function answersOf(decisions: Decision[]): Extract<Decision, { kind: "answers" }> {
  const found = decisions.filter((decision): decision is Extract<Decision, { kind: "answers" }> => decision.kind === "answers");
  expect(found).toHaveLength(1);
  return found[0]!;
}

function pickOf(decision: Extract<Decision, { kind: "answers" }>, name: string) {
  const found = decision.picks.find((pick) => pick.name === name);
  expect(found).toBeDefined();
  return found!;
}

function accept(draft: QuoteDraft, decision: Extract<Decision, { kind: "answers" }>, name: string): QuoteDraft {
  const result = acceptPick(draft, decision, pickOf(decision, name).key);
  expect(result.ok).toBe(true);
  return result.ok ? result.draft : draft;
}

describe("Task 9aa: the answers of a fact with several answers", () => {
  it("gives one Answers decision with a row for each answer, and sends nothing of the fact", () => {
    const { checked, decisions } = run();
    expect(checked.answers).toEqual([]);
    expect(checked.issues).toContainEqual(expect.objectContaining({ kind: "many-dispositions", factId: "fr", blocking: true }));
    const decision = answersOf(decisions);
    expect(decision.factIds).toEqual(["fr"]);
    expect(decision.closed).toBeNull();
    expect(decision.picks.map((pick) => [pick.name, pick.text, pick.value, pick.conversion, pick.state, pick.done])).toEqual([
      ["Rooms_YN", "Are there any guestrooms available to let?", "No", CONDITION, "offer", null],
      ["Rooms_Num", "How many rooms are let?", "0", null, "offer", null],
    ]);
    expect(pickOf(decision, "Rooms_YN").answers).toEqual([{ name: "Rooms_YN", value: "No" }]);
  });

  it("puts an accepted answer in the draft with the source person, and keeps the decision open", () => {
    const first = answersOf(run().decisions);
    const draft = accept(new Map(), first, "Rooms_Num");
    expect([...draft]).toEqual([["Rooms_Num", { value: "0", source: "person" }]]);
    const after = answersOf(run({ draft }).decisions);
    expect(pickOf(after, "Rooms_Num").done).toBe("accepted");
    expect(pickOf(after, "Rooms_YN").done).toBeNull();
    expect(after.closed).toBeNull();
  });

  it("closes the decision when the person accepts one answer and declines the other", () => {
    const first = answersOf(run().decisions);
    const draft = accept(new Map(), first, "Rooms_YN");
    const after = answersOf(run({ draft, declined: new Set([pickOf(first, "Rooms_Num").key]) }).decisions);
    expect(pickOf(after, "Rooms_Num").done).toBe("declined");
    expect(after.closed).toEqual({ source: "person", answers: [{ name: "Rooms_YN", value: "No" }] });
  });

  it("accepts every open answer with Accept all, and takes one back with Undo", () => {
    const first = answersOf(run().decisions);
    const all = acceptAllPicks(new Map(), first);
    expect(all.ok).toBe(true);
    if (!all.ok) return;
    expect(new Map([...all.draft].map(([name, item]) => [name, item.value]))).toEqual(new Map([["Rooms_YN", "No"], ["Rooms_Num", "0"]]));
    const closed = answersOf(run({ draft: all.draft }).decisions);
    expect(closed.closed?.source).toBe("person");
    const undone = undoPick(all.draft, closed, pickOf(closed, "Rooms_Num").key);
    expect(undone.ok && [...undone.draft.keys()]).toEqual(["Rooms_YN"]);
  });

  it("shows an answer whose question is not in play with no Accept, and it does not keep the decision open", () => {
    const first = answersOf(run({ set: { roomsShownByYes: true } }).decisions);
    expect(pickOf(first, "Rooms_Num").state).toBe("not-in-play");
    const refused = acceptPick(new Map(), first, pickOf(first, "Rooms_Num").key);
    expect(refused.ok).toBe(false);
    const draft = accept(new Map(), first, "Rooms_YN");
    const after = answersOf(run({ draft, set: { roomsShownByYes: true } }).decisions);
    expect(after.closed).toEqual({ source: "person", answers: [{ name: "Rooms_YN", value: "No" }] });
  });

  it("shows the options of the question for an answer that fits no option, in place of Accept", () => {
    const { decisions } = run({ dispositions: [to("Rooms_Num", "0"), to("Rooms_Band", "0")] });
    const decision = answersOf(decisions);
    const band = pickOf(decision, "Rooms_Band");
    expect(band.state).toBe("choose");
    expect(band.issue).toBe("The value fits no option of the question.");
    expect(band.parts.map((part) => [part.name, part.control])).toEqual([["Rooms_Band", { kind: "options", options: ["None", "1 to 5"] }]]);
    expect(acceptPick(new Map(), decision, band.key).ok).toBe(false);
    // The person's pick with the control is the answer of the row.
    const draft: QuoteDraft = new Map([["Rooms_Band", { value: "None", source: "person" }]]);
    expect(pickOf(answersOf(run({ draft, dispositions: [to("Rooms_Num", "0"), to("Rooms_Band", "0")] }).decisions), "Rooms_Band").done).toBe("accepted");
  });

  it("gives no misfit decision of its own for an answer of the fact", () => {
    const { decisions } = run({ dispositions: [to("Rooms_Num", "0"), to("Rooms_Band", "0")] });
    expect(decisions.map((decision) => decision.kind)).toEqual(["answers"]);
  });

  it("holds back a required decision on the question of an open row, and shows it after Not this", () => {
    const first = run({ set: { requiredRooms: true } });
    expect(first.decisions.map((decision) => decision.kind)).toEqual(["answers"]);
    const decision = answersOf(first.decisions);
    const declined = run({ set: { requiredRooms: true }, declined: new Set([pickOf(decision, "Rooms_YN").key]) });
    expect(declined.decisions.map((item) => [item.kind, item.name])).toContainEqual(["required", "Rooms_YN"]);
  });

  it("shows the fact as a decision, not under the facts with an issue", () => {
    const { checked, decisions, own } = run();
    const review = buildReview({ checked, set: own, quoteType: "FirstPremium", submission: TEXT, decisions });
    expect(review.withIssue).toEqual([]);
    expect(review.notMapped).toEqual([]);
    expect(openFactIds(review, new Map())).toEqual([]);
    expect(review.counts.needYou).toBe(1);
    expect(review.pages.flatMap((group) => group.facts)).toEqual([]);
  });

  it("shows the fact once under its question with the accepted answers after the decision closes", () => {
    const first = answersOf(run().decisions);
    const all = acceptAllPicks(new Map(), first);
    if (!all.ok) throw new Error("accept all refused");
    const { checked, decisions, own } = run({ draft: all.draft });
    const review = buildReview({ checked, set: own, quoteType: "FirstPremium", submission: TEXT, decisions });
    expect(review.pages.flatMap((group) => group.facts)).toEqual([]);
    expect(review.pages.flatMap((group) => group.decided ?? [])).toEqual([
      { id: "fr", label: "Number of bedrooms let", value: "Rooms_YN = No, Rooms_Num = 0", decision: 1 },
    ]);
  });

  it("keeps a fact with a disposition that is not mapped as a fact with an issue", () => {
    const { decisions, checked, own } = run({ dispositions: [to("Rooms_Num", "0"), { factId: "fr", state: "not relevant", reason: "r" }] });
    expect(decisions.filter((decision) => decision.kind === "answers")).toEqual([]);
    const review = buildReview({ checked, set: own, quoteType: "FirstPremium", submission: TEXT, decisions });
    expect(review.withIssue.map((item) => item.id)).toEqual(["fr"]);
  });

  it("keeps a closed Answers decision visible after it leaves the list", () => {
    const first = answersOf(run().decisions);
    const all = acceptAllPicks(new Map(), first);
    if (!all.ok) throw new Error("accept all refused");
    const closed = answersOf(run({ draft: all.draft }).decisions);
    const registry = new Map([[closed.key, { number: 1, decision: closed }]]);
    expect(keepDecisions(registry, [], all.draft).decisions.map((decision) => decision.key)).toEqual([closed.key]);
  });

  it("gives the row view each answer with its question, value, conversion, and state", () => {
    const { checked, decisions, own } = run({ set: { roomsShownByYes: true } });
    const decision = answersOf(decisions);
    const view = decisionView(decision, { text: TEXT, facts: new Map(checked.facts.map((fact) => [fact.id, fact])), labels: optionLabels(own), invalid: new Map(), clefFailed: new Set() });
    // A message for a question that has the label of the fact as its name is not a message of this decision.
    const named = decisionView(decision, { text: TEXT, facts: new Map(), labels: optionLabels(own), invalid: new Map([[decision.name.toUpperCase(), "bad"]]), clefFailed: new Set() });
    expect(named.message).toBeNull();
    expect(view.kind).toBe("answers");
    expect(view.status).toBe("needs-you");
    expect(view.quotes.map((quote) => quote.factId)).toEqual(["fr"]);
    expect(view.picks?.map((pick) => [pick.name, pick.value, pick.conversion, pick.state, pick.done])).toEqual([
      ["Rooms_YN", "No", CONDITION, "offer", null],
      ["Rooms_Num", "0", null, "not-in-play", null],
    ]);
  });

  it("lists each answer and its state in the copy of the review", () => {
    const first = answersOf(run().decisions);
    const draft = accept(new Map(), first, "Rooms_YN");
    const { checked, decisions, own } = run({ draft });
    const review = buildReview({ checked, set: own, quoteType: "FirstPremium", submission: TEXT, decisions });
    const facts = new Map(checked.facts.map((fact) => [fact.id, fact]));
    const rows = decisions.map((decision) => ({ decision, view: decisionView(decision, { text: TEXT, facts, labels: optionLabels(own), invalid: new Map(), clefFailed: new Set() }) }));
    const text = reviewText(review, rows, new Map());
    expect(text).toContain("D1 Answers: Number of bedrooms let. State: Needs you.");
    expect(text).toContain(`  Answer: Are there any guestrooms available to let? (Rooms_YN). Value from the model: No. Conversion: ${CONDITION} State: Accepted.`);
    expect(text).toContain("  Answer: How many rooms are let? (Rooms_Num). Value from the model: 0. State: Open.");
  });
});
