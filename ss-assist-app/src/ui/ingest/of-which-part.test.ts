import { describe, expect, it } from "vitest";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { checkMapping } from "../../domain/ingest/check-mapping";
import type { Disposition, Fact } from "../../domain/ingest/facts";
import { acceptDerived, answerDecision, resolveDecisions, type Decision } from "../../domain/ingest/resolve";
import { buildReview } from "../../domain/ingest/review";
import { optionLabels } from "../../domain/ingest/set-behaviour";
import type { QuoteDraft } from "../../domain/quote/quote-answers";
import { decisionView } from "./useIngest";

// Task 9al (Nic, 2026-12-02): an "of which" part in a second fact. Part 1: the model gives the part as plain digits and
// no conversion text, and code proves the value, so the part goes to its question. Part 2: the model does not give the
// part to a number question, so code offers the part to the one number question whose text holds every word of the
// part label. Nothing goes to the body before the person accepts it. Synthetic amounts and labels only.

const NOW = new Date("2026-11-27T10:00:00Z");

type Trigger = ReturnType<typeof show>;

const set = (extra: ReturnType<typeof q>[] = [], without: string | null = null, triggers: Trigger[] = []) =>
  setOf([
    page(
      "Page1",
      [
        q("Trade_SI", "Money", { text: "Trade fittings, machinery and all other contents (not stock)" }),
        q("Elec_SI", "Money", { text: "Electronic Equipment & Computers (including tills) " }),
        q("Stock_SI", "Money", { text: "Stock in trade" }),
        q("Notes", "Text", { text: "Notes" }),
        ...extra,
      ].filter((question) => question.formName !== without),
      triggers,
    ),
  ]);

// The two-line layout of the submission: the whole, then the "of which" part on the next line.
const LAYOUT = `Synthetic proposal
Unspecified Contents
Sum insured (£)          27,132
Of which electronic equipment (£)        2,000
End of schedule
`;

const whole: Fact = { id: "fa", topic: "risk", label: "Contents", value: "27,132", source: "submission", quote: "Sum insured (£) 27,132" };
const part: Fact = { id: "fb", topic: "risk", label: "Electronic equipment", value: "2,000", source: "submission", quote: "Of which electronic equipment (£) 2,000" };

function to(f: Fact, name: string, value: string, conversion?: string): Disposition {
  return conversion === undefined
    ? { factId: f.id, state: "mapped", destination: { kind: "question", name }, value }
    : { factId: f.id, state: "mapped", destination: { kind: "question", name }, value, conversion };
}

const notMapped: Disposition = { factId: "fb", state: "not mapped", reason: "No question fits." };

type RunOptions = {
  answers?: Record<string, string>;
  draft?: QuoteDraft;
  extra?: ReturnType<typeof q>[];
  without?: string;
  text?: string;
  facts?: Fact[];
  triggers?: Trigger[];
};

function run(dispositions: Disposition[], options: RunOptions = {}) {
  const facts = options.facts ?? [whole, part];
  const own = set(options.extra, options.without ?? null, options.triggers);
  const checked = checkMapping({ facts, dispositions }, options.text ?? LAYOUT, own, "FirstPremium", { now: NOW, answers: options.answers ?? {} });
  const decisions = resolveDecisions(checked, own, "FirstPremium", { draft: options.draft ?? new Map(), today: "2026-11-27" });
  return { checked, decisions };
}

function named(decisions: Decision[], name: string): Decision | undefined {
  return decisions.find((decision) => decision.name === name);
}

// The "of which" decision of the name, or undefined.
function ofWhichNamed(decisions: Decision[], name: string): Extract<Decision, { kind: "of-which" }> | undefined {
  const found = named(decisions, name);
  return found?.kind === "of-which" ? found : undefined;
}

function viewOf(result: ReturnType<typeof run>, decision: Decision, extra: ReturnType<typeof q>[] = []) {
  const facts = new Map(result.checked.facts.map((fact) => [fact.id, fact]));
  return decisionView(decision, { text: LAYOUT, facts, labels: optionLabels(set(extra)), invalid: new Map(), clefFailed: new Set() });
}

describe("Task 9al, part 1: a part with plain digits and no conversion text", () => {
  it("sends the part to its question, and the whole gets the whole less the part", () => {
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), to(part, "Elec_SI", "2000")]);
    expect(result.checked.issues.filter((issue) => issue.kind === "missing-conversion")).toEqual([]);
    expect(result.checked.answers).toContainEqual({ factId: "fb", name: "Elec_SI", value: "2000" });
    const decision = named(result.decisions, "Trade_SI");
    expect(decision?.kind).toBe("of-which");
    expect(decision?.derived?.value).toBe("25132");
    // The part maps to a number question, so code offers no part.
    expect(result.decisions.filter((item) => item.kind === "of-which").map((item) => item.name)).toEqual(["Trade_SI"]);
  });

  it("sends the whole less the part and the part when the model gives both with no conversion text on the part", () => {
    const result = run([to(whole, "Trade_SI", "25132", "Took the part from the whole."), to(part, "Elec_SI", "2000")]);
    expect(result.checked.answers).toContainEqual({ factId: "fa", name: "Trade_SI", value: "25132" });
    expect(result.checked.answers).toContainEqual({ factId: "fb", name: "Elec_SI", value: "2000" });
    expect(result.decisions.filter((item) => item.kind === "of-which")).toEqual([]);
  });
});

describe("Task 9al, part 2: code offers the part to its question", () => {
  it("offers the part to the one number question whose text holds the words of the part, when the model did not map it", () => {
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped]);
    expect(result.checked.answers.filter((answer) => answer.name === "Elec_SI")).toEqual([]);
    const offer = named(result.decisions, "Elec_SI");
    expect(offer?.kind).toBe("of-which");
    expect(offer?.factIds).toEqual(["fb"]);
    expect(offer?.derived?.value).toBe("2000");
    expect(offer?.derived?.preselected).toBe(true);
    expect(offer?.closed).toBeNull();
    // The whole keeps its own decision.
    expect(named(result.decisions, "Trade_SI")?.derived?.value).toBe("25132");
    expect(result.decisions.filter((item) => item.kind === "of-which")).toHaveLength(2);
  });

  it("shows the part fact in its decision, not under the facts that are not mapped", () => {
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped]);
    const review = buildReview({ checked: result.checked, set: set(), quoteType: "FirstPremium", submission: LAYOUT, decisions: result.decisions });
    expect(review.notMapped).toEqual([]);
    expect(review.withIssue).toEqual([]);
    expect(review.counts.needYou).toBe(2);
  });

  it("offers the part when the model mapped it to a question that is not a number question", () => {
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), to(part, "Notes", "2,000")]);
    expect(named(result.decisions, "Elec_SI")?.derived?.value).toBe("2000");
  });

  it("shows the part, the line, and the reason on the offer", () => {
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped]);
    const view = viewOf(result, named(result.decisions, "Elec_SI")!);
    expect(view.status).toBe("derived-chose");
    expect(view.notes).toEqual([
      'The submission states this amount as an "of which" part of another amount. Code found this question by the words of the part. Accept the value or enter one.',
      'The "of which" part 2,000 (Electronic equipment, line 4) of the amount 27,132. Code read the part from the submission.',
    ]);
  });

  it("sends the part only after the person accepts it", () => {
    const before = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped]);
    const accepted = acceptDerived(new Map(), named(before.decisions, "Elec_SI")!);
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect([...accepted.draft.keys()]).toEqual(["Elec_SI"]);
    expect(accepted.draft.get("Elec_SI")).toEqual({ value: "2000", source: "derived" });
    const after = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped], { draft: accepted.draft, answers: { Elec_SI: "2000" } });
    expect(named(after.decisions, "Elec_SI")?.closed).toEqual({ source: "derived", answers: [{ name: "Elec_SI", value: "2000" }] });
  });

  it("applies nothing to the part question when the person enters another value for the whole", () => {
    const before = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped]);
    const answered = answerDecision(new Map(), named(before.decisions, "Trade_SI")!, "27132");
    expect(answered.ok).toBe(true);
    if (!answered.ok) return;
    expect([...answered.draft.keys()]).toEqual(["Trade_SI"]);
    const after = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped], { draft: answered.draft, answers: { Trade_SI: "27132" } });
    expect(after.checked.answers.filter((answer) => answer.name === "Elec_SI")).toEqual([]);
    expect(named(after.decisions, "Elec_SI")?.closed).toBeNull();
  });

  it("offers no part when two questions hold the words of the part, and the whole notes it", () => {
    const extra = [q("Elec_Cellar_SI", "Money", { text: "Electronic equipment in the cellar" })];
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped], { extra });
    expect(named(result.decisions, "Elec_SI")?.kind).not.toBe("of-which");
    expect(named(result.decisions, "Elec_Cellar_SI")?.kind).not.toBe("of-which");
    const view = viewOf(result, named(result.decisions, "Trade_SI")!, extra);
    expect(view.notes).toContain('Code found no single question for the "of which" part. Enter the part in its question.');
  });

  it("offers no part when no question holds the words of the part", () => {
    const extra = [q("Cellar_SI", "Money", { text: "Cellar equipment" })];
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped], { extra, without: "Elec_SI" });
    expect(result.decisions.filter((item) => item.kind === "of-which").map((item) => item.name)).toEqual(["Trade_SI"]);
    const view = viewOf(result, named(result.decisions, "Trade_SI")!, extra);
    expect(view.notes).toContain('Code found no single question for the "of which" part. Enter the part in its question.');
  });
});

// Review 1 of Task 9al. Synthetic amounts and labels only.
describe("Task 9al, review 1", () => {
  const offers = (decisions: Decision[]) => decisions.filter((item) => item.kind === "of-which" && item.partOffer === true).map((item) => item.name);
  const mappedRows = (result: ReturnType<typeof run>, id: string, text = LAYOUT) =>
    buildReview({ checked: result.checked, set: set(), quoteType: "FirstPremium", submission: text, decisions: result.decisions })
      .pages.flatMap((group) => group.facts)
      .filter((row) => row.id === id)
      .map((row) => row.formName);

  // C1: an answer that goes to the body always shows in the review.
  it("keeps the mapped row of a part fact whose answer to a text question passes, beside the offer", () => {
    const dispositions = [to(whole, "Trade_SI", "27132", "Removed the comma."), to(part, "Notes", "2,000")];
    const result = run(dispositions);
    expect(result.checked.answers).toContainEqual({ factId: "fb", name: "Notes", value: "2,000" });
    expect(offers(result.decisions)).toEqual(["Elec_SI"]);
    expect(mappedRows(result, "fb")).toEqual(["Notes"]);
    const accepted = acceptDerived(new Map(), named(result.decisions, "Elec_SI")!);
    if (!accepted.ok) throw new Error("no accept");
    const after = run(dispositions, { draft: accepted.draft, answers: { Elec_SI: "2000" } });
    expect(named(after.decisions, "Elec_SI")?.closed).not.toBeNull();
    expect(mappedRows(after, "fb")).toEqual(["Notes"]);
  });

  // R2: two pairs whose parts match one question give no offer, so no part is lost.
  it("offers no part when two pairs have parts that match the same question", () => {
    const text = `Synthetic proposal
Unspecified Contents
Sum insured (£)          27,132
Of which electronic equipment (£)        2,000
Cellar Contents
Sum insured (£)          9,400
Of which electronic equipment (£)        1,200
End of schedule
`;
    const cellar: Fact = { id: "fc", topic: "risk", label: "Cellar contents", value: "9,400", source: "submission", quote: "Sum insured (£) 9,400" };
    const cellarPart: Fact = { id: "fd", topic: "risk", label: "Cellar electronic equipment", value: "1,200", source: "submission", quote: "Of which electronic equipment (£) 1,200" };
    const extra = [q("Cellar_SI", "Money", { text: "Cellar contents" })];
    const result = run(
      [to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped, to(cellar, "Cellar_SI", "9400", "Removed the comma."), { factId: "fd", state: "not mapped", reason: "No question fits." }],
      { text, facts: [whole, part, cellar, cellarPart], extra },
    );
    expect(offers(result.decisions)).toEqual([]);
    expect(ofWhichNamed(result.decisions, "Trade_SI")?.partQuestion).toBeNull();
    expect(ofWhichNamed(result.decisions, "Cellar_SI")?.partQuestion).toBeNull();
  });

  const tills: Fact = { id: "fe", topic: "risk", label: "Tills", value: "1,500", source: "submission", quote: "Tills (£) 1,500" };
  const withTills = LAYOUT.replace("Synthetic proposal\n", "Synthetic proposal\nTills (£)                1,500\n");

  it("offers no part to a question that another fact already answers", () => {
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped, to(tills, "Elec_SI", "1500")], { text: withTills, facts: [whole, part, tills] });
    expect(result.checked.answers).toContainEqual({ factId: "fe", name: "Elec_SI", value: "1500" });
    expect(offers(result.decisions)).toEqual([]);
  });

  // O1: a disposition of another fact on the question stops the offer, also when its value does not pass.
  it("offers no part to a question that a disposition of another fact targets with an unproven value", () => {
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped, to(tills, "Elec_SI", "1600", "A guess.")], { text: withTills, facts: [whole, part, tills] });
    expect(offers(result.decisions)).toEqual([]);
    expect(named(result.decisions, "Elec_SI")?.kind).toBe("conversion");
  });

  it("offers no part to the question of the whole", () => {
    const result = run([to(whole, "Elec_SI", "27132", "Removed the comma."), notMapped]);
    expect(ofWhichNamed(result.decisions, "Elec_SI")?.partOffer).toBeUndefined();
    expect(offers(result.decisions)).toEqual([]);
  });

  it("offers no part to a question that is not in play", () => {
    const extra = [q("Elec_YN", "Radio", { text: "Any equipment?", options: yesNo() })];
    const triggers = [show("Elec_SI", rule("Elec_YN", "EQUAL", "String", "Yes"))];
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped], { extra, triggers, answers: { Elec_YN: "No" } });
    expect(offers(result.decisions)).toEqual([]);
    expect(ofWhichNamed(result.decisions, "Trade_SI")?.partQuestion).toBeNull();
  });

  it("gives one decision when the part maps to the right question with a value that fails", () => {
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), to(part, "Elec_SI", "2500", "A guess.")]);
    expect(result.decisions.filter((item) => item.name === "Elec_SI")).toHaveLength(1);
  });

  it("offers no part for a part line with no label words", () => {
    const text = LAYOUT.replace("Of which electronic equipment (£)", "Of which (£)");
    const bare: Fact = { ...part, quote: "Of which (£) 2,000" };
    const result = run([to(whole, "Trade_SI", "27132", "Removed the comma."), notMapped], { text, facts: [whole, bare] });
    expect(offers(result.decisions)).toEqual([]);
    expect(ofWhichNamed(result.decisions, "Trade_SI")?.partQuestion).toBeNull();
  });
});
