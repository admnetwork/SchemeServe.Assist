import { describe, expect, it } from "vitest";
import { col, page, q, rule, setOf, show } from "../../../test/property-owners-set";
import type { DraftAnswer, QuoteDraft } from "../quote/quote-answers";
import { compareAnswers } from "../quote/quote-read-back";
import { checkMapping, type CheckOptions } from "./check-mapping";
import type { Destination, Disposition, Fact } from "./facts";
import { acceptDerived, acceptPick, answerDecision, resolveDecisions, wantsClef, type Decision } from "./resolve";
import { buildReview } from "./review";

// The one stored form of a tick box. Core stores "checked" for a ticked box and an empty value for an unticked box. The
// mapping gives Yes or No, and code makes the stored form in checkMapping, so the check and the write agree.
// A synthetic submission and a synthetic set. No value comes from inputs/.

const NOW = new Date("2026-11-27T10:00:00Z");
const TICK: Destination = { kind: "question", name: "Tick" };
const options = (...values: string[]) => values.map((value) => ({ key: value, value }));

function tickSet(required = false) {
  return setOf([
    page(
      "Page1",
      [
        q("Tick", "CheckBox", { text: "Cladding", required }),
        q("Detail", "Text", { text: "Cladding detail" }),
        q("Listed", "CheckBox", { options: options("Yes", "No") }),
        q("ContactBy", "CheckBox", { options: options("Email", "Post") }),
        q("Kind", "DropDown", { options: options("Yes", "No") }),
        q("Loc", "TableControl", { columns: [col("Agreed", "CheckBox"), col("Name", "Text")] }),
      ],
      [show("Detail", rule("Tick", "EQUAL", "String", "checked"))],
    ),
  ]);
}

function fact(id: string, value: string, quote = `Line ${id}: ${value}`): Fact {
  return { id, topic: "risk", label: `Fact ${id}`, value, source: "submission", quote };
}

function to(own: Fact, destination: Destination, value = own.value, conversion?: string): Disposition {
  return { factId: own.id, state: "mapped", destination, value, ...(conversion === undefined ? {} : { conversion }) };
}

function run(facts: Fact[], dispositions: Disposition[], more: CheckOptions = {}, required = false, text?: string) {
  const submission = text ?? facts.map((item) => item.quote).join("\n");
  const set = tickSet(required);
  const checked = checkMapping({ facts, dispositions }, submission, set, "FirstPremium", { now: NOW, ...more });
  const decide = (draft: QuoteDraft = new Map(), rest: Parameters<typeof resolveDecisions>[3] = {}) => resolveDecisions(checked, set, "FirstPremium", { draft, ...rest });
  return { checked, decide, set, submission };
}

function single(value: string, required = false) {
  const own = fact("a", value);
  return run([own], [to(own, TICK)], {}, required);
}

const blocking = (checked: ReturnType<typeof checkMapping>) => checked.issues.filter((issue) => issue.blocking).map((issue) => issue.kind);
const person = (value: string): DraftAnswer => ({ value, source: "person" });

describe("checkMapping: the stored form of a tick box", () => {
  it.each(["Yes", "yes", " YES ", "Y", "True", "Ticked", "checked", "Checked"])("sends checked for %j", (value) => {
    const { checked } = single(value);
    expect(checked.answers).toEqual([{ factId: "a", name: "Tick", value: "checked" }]);
    expect(blocking(checked)).toEqual([]);
  });

  it.each(["No", "no", "N", "False", "Unticked", "Not ticked", "Unchecked", "Not checked"])("sends no tick for %j", (value) => {
    const { checked } = single(value);
    expect(checked.answers).toEqual([{ factId: "a", name: "Tick", value: "" }]);
    expect(blocking(checked)).toEqual([]);
  });

  // The tick code reads no bare X, and it says that a mark alone is not a value (tick-column.ts, isTickMarks).
  it.each(["In part", "X", "x", "[x]", "[ ]", "N/A", "Yes, in part", "1"])("asks the person about %j, and sends nothing", (value) => {
    const { checked, decide } = single(value);
    expect(checked.answers).toEqual([]);
    const [decision, ...rest] = decide();
    expect(rest).toEqual([]);
    expect(decision).toMatchObject({ kind: "misfit", name: "Tick", value, control: { kind: "tick" }, closed: null, clef: null });
    expect(wantsClef(decision!)).toBe(false);
  });

  it("does the same in a column of a table", () => {
    const [yes, no] = [fact("a", "Yes"), fact("b", "No")];
    const cell = (row: number): Destination => ({ kind: "cell", table: "Loc", column: "Agreed", row });
    expect(run([yes, no], [to(yes, cell(1)), to(no, cell(2))]).checked.answers.map(({ name, value }) => [name, value])).toEqual([
      ["Loc_Agreed_Row#1", "checked"],
      ["Loc_Agreed_Row#2", ""],
    ]);
  });

  it("keeps the text of a tick box with its own options, and of another control", () => {
    const [listed, contact, kind] = [fact("a", "Yes"), fact("b", "Post"), fact("c", "Yes")];
    const { checked } = run([listed, contact, kind], [to(listed, { kind: "question", name: "Listed" }), to(contact, { kind: "question", name: "ContactBy" }), to(kind, { kind: "question", name: "Kind" })]);
    expect(checked.answers.map((answer) => answer.value)).toEqual(["Yes", "Post", "Yes"]);
  });

  it("keeps the disposition of the model, so the review shows Yes and No with the quote", () => {
    for (const value of ["Yes", "No"]) {
      const { checked, set, submission } = single(value);
      expect(checked.dispositions).toEqual([{ factId: "a", state: "mapped", destination: TICK, value }]);
      const review = buildReview({ checked, set, quoteType: "FirstPremium", submission, decisions: [] });
      expect(review.pages[0]!.facts).toEqual([expect.objectContaining({ value, excerpt: `Line a: ${value}` })]);
    }
  });
});

describe("the checks that read a tick box", () => {
  const detail = fact("d", "Synthetic timber");
  const toDetail = to(detail, { kind: "question", name: "Detail" });

  it("puts the question behind the box in play for Yes", () => {
    const yes = fact("a", "Yes");
    const { checked } = run([yes, detail], [to(yes, TICK), toDetail]);
    expect(checked.answers.map((answer) => answer.name)).toEqual(["Tick", "Detail"]);
  });

  it("takes No as the answer of the gate, so it asks no gate decision", () => {
    const no = fact("a", "No");
    const { checked, decide } = run([no, detail], [to(no, TICK), toDetail]);
    expect(checked.issues.map((issue) => issue.kind)).toEqual(["not-in-play"]);
    expect(decide()).toEqual([]);
  });

  it("asks the gate when the submission does not answer it, and takes not ticked as the answer of the person", () => {
    const { decide } = run([detail], [toDetail]);
    expect(decide()[0]).toMatchObject({ kind: "gate", name: "Tick", closed: null });
    expect(run([detail], [toDetail], { answers: { Tick: "" } }).checked.issues.map((issue) => issue.kind)).toEqual(["not-in-play"]);
  });

  it("finds no conflict between two words for one state, and a conflict between Yes and No", () => {
    const [yes, ticked, no] = [fact("a", "Yes"), fact("b", "Ticked"), fact("c", "No")];
    expect(blocking(run([yes, ticked], [to(yes, TICK), to(ticked, TICK)]).checked)).toEqual([]);
    const { decide } = run([yes, no], [to(yes, TICK), to(no, TICK)]);
    expect(decide()).toEqual([expect.objectContaining({ kind: "conflict", values: ["checked", ""], control: { kind: "tick" }, closed: null })]);
  });

  it("finds no difference between Yes and a tick of the person", () => {
    const yes = fact("a", "Yes");
    expect(run([yes], [to(yes, TICK)], { answers: { Tick: "checked" } }).checked.issues).toEqual([]);
    expect(run([yes], [to(yes, TICK)], { answers: { Tick: "" } }).checked.issues).toEqual([expect.objectContaining({ kind: "conflict", with: null, blocking: false })]);
  });

  it("asks a required box again for No, because Core needs a tick, and offers no convention against the fact", () => {
    const { checked, decide } = single("No", true);
    expect(blocking(checked)).toEqual(["required"]);
    const conventions = new Map([["TICK", { question: "Tick", value: "checked", condition: "no-answer" as const, basis: "A synthetic basis." }]]);
    expect(decide(new Map(), { conventions })[0]).toMatchObject({ kind: "required", convention: null });
    // Not ticked does not close it.
    expect(decide(new Map([["Tick", person("")]]))[0]!.closed).toBeNull();
  });
});

describe("the decision of the person on a tick box", () => {
  const answered = (value: string) => {
    const { decide } = single("In part");
    const result = answerDecision(new Map(), decide()[0]!, value);
    if (!result.ok) throw new Error(result.reason);
    return { draft: result.draft, closed: decide(result.draft)[0]!.closed };
  };

  it.each(["checked", ""])("closes with %j", (value) => {
    const { draft, closed } = answered(value);
    expect(draft.get("Tick")).toEqual(person(value));
    expect(closed).toEqual({ source: "person", answers: [{ name: "Tick", value }] });
  });

  it("refuses any other text", () => {
    expect(answerDecision(new Map(), single("In part").decide()[0]!, "Yes")).toEqual({ ok: false, reason: "not-an-option" });
  });

  it.each([
    ["Yes", "checked"],
    ["No", ""],
  ])("accepts an unproven reading of %s in the stored form", (value, stored) => {
    const own = fact("a", value, "Cladding [x] [ ]");
    const { checked, decide } = run([own], [to(own, TICK)]);
    expect(checked.answers).toEqual([]);
    const decision = decide()[0]!;
    expect(decision.derived).toMatchObject({ value: stored, by: "model" });
    const accepted = acceptDerived(new Map(), decision);
    expect(accepted.ok && accepted.draft.get("Tick")).toEqual(person(stored));
    expect(accepted.ok && decide(accepted.draft)[0]!.closed).not.toBeNull();
  });

  it.each([
    ["Yes", "checked"],
    ["No", ""],
  ])("accepts %s as one of several answers of a fact in the stored form", (value, stored) => {
    const own = fact("a", value);
    const { decide } = run([own], [to(own, TICK), to(own, { kind: "question", name: "Kind" })]);
    const decision = decide()[0] as Extract<Decision, { kind: "answers" }>;
    const pick = decision.picks.find((item) => item.name === "Tick")!;
    expect(pick).toMatchObject({ state: "offer", value, answers: [{ name: "Tick", value: stored }] });
    const accepted = acceptPick(new Map(), decision, pick.key);
    if (!accepted.ok) throw new Error(accepted.reason);
    const after = decide(accepted.draft)[0] as Extract<Decision, { kind: "answers" }>;
    expect(after.picks.find((item) => item.name === "Tick")).toMatchObject({ done: "accepted", given: [{ name: "Tick", value: stored }] });
  });

  it("gives the control of the box for an unclear answer of several", () => {
    const own = fact("a", "In part");
    const { decide } = run([own], [to(own, TICK), to(own, { kind: "question", name: "Detail" })]);
    const decision = decide()[0] as Extract<Decision, { kind: "answers" }>;
    expect(decision.picks.find((item) => item.name === "Tick")).toMatchObject({ state: "choose", parts: [{ name: "Tick", control: { kind: "tick" } }] });
  });
});

describe("the read-back of an unticked box", () => {
  it("shows no difference for an empty value, a null value, or no stored answer", () => {
    const sent = [{ questionName: "Tick", value: "" }];
    expect(compareAnswers(sent, [{ questionName: "Tick", value: "" }], "2026-11-27")).toEqual([]);
    expect(compareAnswers(sent, [{ questionName: "Tick", value: null }], "2026-11-27")).toEqual([]);
    expect(compareAnswers(sent, [], "2026-11-27")).toEqual([]);
    expect(compareAnswers(sent, [{ questionName: "Tick", value: "checked" }], "2026-11-27")).toEqual([{ questionName: "Tick", sent: "", stored: "checked" }]);
  });
});
