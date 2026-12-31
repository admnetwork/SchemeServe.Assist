import { describe, expect, it } from "vitest";
import { page, q, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { sampleReviewSet } from "../../../test/sample-review-set";
import type { DraftAnswer, QuoteDraft } from "../quote/quote-answers";
import { checkMapping, type CheckOptions } from "./check-mapping";
import type { Destination, Disposition, Fact, Mapping } from "./facts";
import { SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT } from "./sample-review";
import { acceptClef, acceptDerived, answerDecision, CLEF_THRESHOLD, DERIVED_NEEDS_ACCEPT, resolveDecisions, wantsClef, type ClefProposal, type Decision } from "./resolve";

// A synthetic submission and a synthetic set. No value comes from inputs/.

const SUBMISSION = `Buildings sum insured: 250000
Contents sum insured: 40000
Premises: shop with flat
Use: mixed
Construction: timber frame
Staff: 12 employees
Staff again: 14 employees
Notes: none`;

const NOW = new Date("2026-11-27T10:00:00Z");

function testSet() {
  return setOf([
    page(
      "Page1",
      [
        q("Buildings_YN", "Radio", { options: yesNo() }),
        q("Buildings_SI", "Money"),
        q("Contents_SI", "Money"),
        q("PremisesKind", "DropDown", {
          options: [
            { key: "Residential", value: "Residential" },
            { key: "Commercial", value: "Commercial" },
          ],
        }),
        q("Commercial_SI", "Money"),
        q("Construction", "DropDown", {
          options: [
            { key: "Standard", value: "Standard" },
            { key: "Non-standard", value: "Non-standard" },
          ],
        }),
        q("Choice_None", "DropDown"),
        q("Employees", "Number"),
        q("Start_Date", "InceptionDate", { required: true }),
        q("Client_Name", "Client.ContactName", {
          required: true,
          options: [
            { key: "Mr", value: "Mr" },
            { key: "Ms", value: "Ms" },
          ],
        }),
        q("Notes", "Text"),
      ],
      [
        show("Buildings_SI", rule("Buildings_YN", "EQUAL", "String", "Yes")),
        show("Contents_SI", rule("Buildings_YN", "EQUAL", "String", "Yes")),
        show("Commercial_SI", rule("PremisesKind", "EQUAL", "String", "Commercial")),
      ],
    ),
  ]);
}

const NAME = { Client_Name_Title: "Mr", Client_Name_Firstname: "A", Client_Name_Surname: "B" };
const BASE = { ...NAME, Start_Date: "2026-12-01" };

let next = 0;

function fact(value: string, quote: string): Fact {
  return { id: `f${++next}`, topic: "risk", label: "A fact", value, source: "submission", quote };
}

function mapped(f: Fact, name: string, value = f.value): Disposition {
  const destination: Destination = { kind: "question", name };
  return value === f.value ? { factId: f.id, state: "mapped", destination, value } : { factId: f.id, state: "mapped", destination, value, conversion: "A conversion." };
}

function check(facts: Fact[], dispositions: Disposition[], options: CheckOptions = {}) {
  const mapping: Mapping = { facts, dispositions };
  return checkMapping(mapping, SUBMISSION, testSet(), "FirstPremium", { now: NOW, answers: BASE, ...options });
}

function draftOf(entries: Record<string, DraftAnswer> = {}): QuoteDraft {
  return new Map(Object.entries(entries));
}

// The person and Clef answers of a draft, as the check reads them.
function answersOf(draft: QuoteDraft): Record<string, string> {
  return { ...BASE, ...Object.fromEntries([...draft].map(([name, answer]) => [name, answer.value])) };
}

function one(decisions: Decision[], kind: Decision["kind"]): Decision {
  const found = decisions.filter((decision) => decision.kind === kind);
  expect(found).toHaveLength(1);
  return found[0];
}

function misfitCase() {
  const f = fact("timber frame", "Construction: timber frame");
  const checked = check([f], [mapped(f, "Construction")]);
  return { f, checked };
}

function clefFor(decision: Decision, proposal: ClefProposal): ReadonlyMap<string, ClefProposal> {
  return new Map([[decision.key, proposal]]);
}

describe("resolveDecisions: Clef's option for a misfit", () => {
  // Nic's decision of 2026-11-27 after E3: 0.80 (docs/specs/doing/slice-5-ingestion-and-quotes.md).
  it("uses the threshold 0.80 that E3 set", () => {
    expect(CLEF_THRESHOLD).toBe(0.8);
  });

  it("preselects Clef's option at a score of 0.82, which is under the old sample value of 0.85", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Non-standard", score: 0.82 }) }), "misfit");
    expect(decision.clef).toEqual({ option: "Non-standard", score: 0.82, preselected: true });
  });

  it("does not preselect Clef's option at a score of 0.79", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Non-standard", score: 0.79 }) }), "misfit");
    expect(decision.clef?.preselected).toBe(false);
  });

  it("shows Clef's option preselected above the threshold", () => {
    const { f, checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    expect(plain).toMatchObject({ number: 1, kind: "misfit", name: "Construction", factIds: [f.id], value: "timber frame", clef: null, clefRefused: null, closed: null });
    expect(plain.control).toEqual({ kind: "options", options: ["Standard", "Non-standard"] });

    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Non-standard", score: 0.92 }) }), "misfit");
    expect(decision.clef).toEqual({ option: "Non-standard", score: 0.92, preselected: true });
  });

  it("preselects Clef's option at the threshold", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Non-standard", score: CLEF_THRESHOLD }) }), "misfit");
    expect(decision.clef?.preselected).toBe(true);
  });

  it("shows Clef's option beside the control, not selected, below the threshold", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Non-standard", score: 0.6 }) }), "misfit");
    expect(decision.clef).toEqual({ option: "Non-standard", score: 0.6, preselected: false });
  });

  it("refuses Clef's option when it is not in the list", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Timber", score: 0.99 }) }), "misfit");
    expect(decision.clef).toBeNull();
    expect(decision.clefRefused).toBe("not-in-list");
  });

  it("gives the list's own value for an option that differs only in case", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "non-STANDARD", score: 0.9 }) }), "misfit");
    expect(decision.clef?.option).toBe("Non-standard");
  });

  it("refuses a score that is not from 0 to 1", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    for (const score of [1.2, -0.1, Number.NaN]) {
      const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Standard", score }) }), "misfit");
      expect(decision.clef).toBeNull();
      expect(decision.clefRefused).toBe("bad-score");
    }
  });

  it("says that a question with no options has no options, and offers no list", () => {
    const f = fact("none", "Notes: none");
    const checked = check([f], [mapped(f, "Choice_None")]);
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    expect(plain.control).toEqual({ kind: "no-options" });
    expect(plain.message).toBe("The question has no options, so no value can fit it.");
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "x", score: 0.99 }) }), "misfit");
    expect(decision.clef).toBeNull();
    expect(decision.clefRefused).toBe("no-option-list");
    expect(answerDecision(draftOf(), decision, "x")).toEqual({ ok: false, reason: "no-options" });
  });
});

describe("resolveDecisions: gates", () => {
  function gateCase() {
    const f = fact("250000", "Buildings sum insured: 250000");
    const checked = check([f], [mapped(f, "Buildings_SI")]);
    return { f, checked };
  }

  it("makes a gate decision from a sum insured whose gate has no answer", () => {
    const { f, checked } = gateCase();
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium"), "gate");
    expect(decision).toMatchObject({ kind: "gate", name: "Buildings_YN", targets: [{ name: "Buildings_SI", gateValue: "Yes" }], factIds: [f.id] });
    expect(decision.control).toEqual({ kind: "options", options: ["Yes", "No"] });
  });

  it("closes the gate with Clef's Yes, and the sum insured comes into play", () => {
    const { checked } = gateCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "gate");
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Yes", score: 0.95 }) }), "gate");
    expect(decision.clef).toEqual({ option: "Yes", score: 0.95, preselected: true });
    const closed = acceptClef(draftOf(), decision);
    if (!closed.ok) throw new Error(closed.reason);
    expect(closed.draft.get("Buildings_YN")).toEqual({ value: "Yes", source: "clef" });
    expect(one(resolveDecisions(checked, testSet(), "FirstPremium", { draft: closed.draft }), "gate").closed).toEqual({ source: "clef", answers: [{ name: "Buildings_YN", value: "Yes" }] });

    const again = check(checked.facts, checked.dispositions, { answers: answersOf(closed.draft) });
    expect(again.issues).toEqual([]);
    expect(again.answers.map((answer) => answer.name)).toEqual(["Buildings_SI"]);
  });

  it("closes the gate with Clef's No, and the sum insured leaves the body", () => {
    const { f, checked } = gateCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "gate");
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "No", score: 0.7 }) }), "gate");
    expect(decision.clef).toEqual({ option: "No", score: 0.7, preselected: false });
    const closed = acceptClef(draftOf(), decision);
    if (!closed.ok) throw new Error(closed.reason);
    expect(closed.draft.get("Buildings_YN")).toEqual({ value: "No", source: "clef" });

    const again = check(checked.facts, checked.dispositions, { answers: answersOf(closed.draft) });
    expect(again.issues).toEqual([expect.objectContaining({ kind: "not-in-play", factId: f.id })]);
    expect(again.answers).toEqual([]);
  });

  it("makes one decision for two sums insured behind one gate", () => {
    const a = fact("250000", "Buildings sum insured: 250000");
    const b = fact("40000", "Contents sum insured: 40000");
    const checked = check([a, b], [mapped(a, "Buildings_SI"), mapped(b, "Contents_SI")]);
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium"), "gate");
    expect(decision.factIds).toEqual([a.id, b.id]);
    expect(decision).toMatchObject({
      targets: [
        { name: "Buildings_SI", gateValue: "Yes" },
        { name: "Contents_SI", gateValue: "Yes" },
      ],
    });
  });

  it("lets a gate on a DropDown carry any option of the question", () => {
    const f = fact("250000", "Buildings sum insured: 250000");
    const checked = check([f], [mapped(f, "Commercial_SI")]);
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "gate");
    expect(plain).toMatchObject({ name: "PremisesKind", targets: [{ name: "Commercial_SI", gateValue: "Commercial" }] });
    expect(plain.control).toEqual({ kind: "options", options: ["Residential", "Commercial"] });
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Commercial", score: 0.9 }) }), "gate");
    expect(decision.clef?.option).toBe("Commercial");
  });
});

describe("resolveDecisions: the person's answer", () => {
  it("replaces Clef's answer and closes the decision", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const clef = clefFor(plain, { option: "Standard", score: 0.99 });
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef }), "misfit");
    const accepted = acceptClef(draftOf(), decision);
    if (!accepted.ok) throw new Error(accepted.reason);
    const answered = answerDecision(accepted.draft, decision, "non-standard");
    if (!answered.ok) throw new Error(answered.reason);
    expect(answered.draft.get("Construction")).toEqual({ value: "Non-standard", source: "person" });
    expect(one(resolveDecisions(checked, testSet(), "FirstPremium", { clef, draft: answered.draft }), "misfit").closed).toEqual({
      source: "person",
      answers: [{ name: "Construction", value: "Non-standard" }],
    });
  });

  it("replaces an entry whose name differs only in case", () => {
    const { checked } = misfitCase();
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const answered = answerDecision(draftOf({ construction: { value: "Standard", source: "clef" } }), decision, "Non-standard");
    if (!answered.ok) throw new Error(answered.reason);
    expect([...answered.draft]).toEqual([["Construction", { value: "Non-standard", source: "person" }]]);
  });

  it("closes a decision from a person's answer that is already in the draft", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const decision = one(
      resolveDecisions(checked, testSet(), "FirstPremium", { clef: clefFor(plain, { option: "Standard", score: 0.99 }), draft: draftOf({ Construction: { value: "Non-standard", source: "person" } }) }),
      "misfit",
    );
    expect(decision.closed).toEqual({ source: "person", answers: [{ name: "Construction", value: "Non-standard" }] });
  });

  it("does not close a decision from a default or a fact in the draft", () => {
    const { checked } = misfitCase();
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium", { draft: draftOf({ Construction: { value: "Standard", source: "fact" } }) }), "misfit");
    expect(decision.closed).toBeNull();
  });

  it("refuses a value that is not an option, and an empty value", () => {
    const { checked } = misfitCase();
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    expect(answerDecision(draftOf(), decision, "Timber")).toEqual({ ok: false, reason: "not-an-option" });
    expect(answerDecision(draftOf(), decision, "  ")).toEqual({ ok: false, reason: "empty" });
  });

  it("refuses to accept Clef when Clef has no option", () => {
    const { checked } = misfitCase();
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    expect(acceptClef(draftOf(), decision)).toEqual({ ok: false, reason: "no-clef" });
  });
});

describe("resolveDecisions: conflict, required, and invalid", () => {
  it("makes a conflict decision with the values of the facts", () => {
    const a = fact("12", "Staff: 12 employees");
    const b = fact("14", "Staff again: 14 employees");
    const checked = check([a, b], [mapped(a, "Employees"), mapped(b, "Employees")]);
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium"), "conflict");
    expect(decision).toMatchObject({ name: "Employees", factIds: [a.id, b.id], values: ["12", "14"] });
    expect(decision.control).toEqual({ kind: "number" });
    const answered = answerDecision(draftOf(), decision, "14");
    if (!answered.ok) throw new Error(answered.reason);
    expect(answered.draft.get("Employees")).toEqual({ value: "14", source: "person" });
  });

  it("makes a required decision with the question's own control", () => {
    const checked = check([], [], { answers: NAME });
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium"), "required");
    expect(decision).toMatchObject({ name: "Start_Date", inPlay: true, factIds: [] });
    expect(decision.control).toEqual({ kind: "date" });
  });

  it("gives a composite decision the parts of a manual row, each with its label and control", () => {
    const checked = check([], [], { answers: { Start_Date: "2026-12-01" } });
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium"), "required");
    const text = { kind: "text", multiline: false };
    expect(decision.parts).toEqual([
      { name: "Client_Name_Title", part: "Title", label: "Title", required: true, control: { kind: "options", options: ["Mr", "Ms"] } },
      { name: "Client_Name_Firstname", part: "Firstname", label: "First name", required: true, control: text },
      { name: "Client_Name_Surname", part: "Surname", label: "Surname", required: true, control: text },
    ]);
    expect(answerDecision(draftOf(), decision, "Dr", "Client_Name_Title")).toEqual({ ok: false, reason: "not-an-option" });
    const title = answerDecision(draftOf(), decision, "mr", "Client_Name_Title");
    if (!title.ok) throw new Error(title.reason);
    expect(title.draft.get("Client_Name_Title")).toEqual({ value: "Mr", source: "person" });
  });

  it("closes a required composite decision only when each part has an answer", () => {
    const checked = check([], [], { answers: { Start_Date: "2026-12-01" } });
    const decision = one(resolveDecisions(checked, testSet(), "FirstPremium"), "required");
    expect(decision.parts.map((part) => part.name)).toEqual(["Client_Name_Title", "Client_Name_Firstname", "Client_Name_Surname"]);
    expect(answerDecision(draftOf(), decision, "Mr")).toEqual({ ok: false, reason: "unknown-part" });
    let draft: QuoteDraft = draftOf();
    for (const [part, value] of [["Client_Name_Title", "Mr"], ["Client_Name_Firstname", "A"]]) {
      const answered = answerDecision(draft, decision, value, part);
      if (!answered.ok) throw new Error(answered.reason);
      draft = answered.draft;
    }
    expect(one(resolveDecisions(checked, testSet(), "FirstPremium", { draft }), "required").closed).toBeNull();
    const last = answerDecision(draft, decision, "B", "Client_Name_Surname");
    if (!last.ok) throw new Error(last.reason);
    expect(one(resolveDecisions(checked, testSet(), "FirstPremium", { draft: last.draft }), "required").closed?.source).toBe("person");
  });

  it("makes an invalid decision from the check, with Core's message in its own field", () => {
    const checked = check([], []);
    const decisions = resolveDecisions(checked, testSet(), "FirstPremium", {
      dryRun: { status: "Invalid", questions: [{ name: "Employees", message: "A Core message." }], pages: [] },
    });
    const decision = one(decisions, "invalid");
    expect(decision).toMatchObject({ number: 1, name: "Employees", coreMessage: "A Core message." });
    expect(decision.message).not.toContain("A Core message.");
    expect(decision.control).toEqual({ kind: "number" });
  });

  // P30 of slice 19.
  it("names a part of a composite question with the question text and the label of the part", () => {
    const set = testSet();
    set.questionPages[0]!.questions.push(q("Home", "Address", { text: "Address of the insured" }));
    const decisions = resolveDecisions(check([], [], { answers: BASE }), set, "FirstPremium", { dryRun: { status: "Invalid", questions: [{ name: "Home_Postcode", message: "A Core message." }], pages: [] } });
    expect(one(decisions, "invalid")).toMatchObject({ name: "Home_Postcode", formName: "Home", text: "Address of the insured, Postcode" });
    expect(one(decisions, "invalid").parts.map((part) => part.name)).toEqual(["Home_Postcode"]);
  });

  it("gives one decision for a name that the check and Core both name", () => {
    const checked = check([], [], { answers: NAME });
    const decisions = resolveDecisions(checked, testSet(), "FirstPremium", {
      dryRun: { status: "Invalid", questions: [{ name: "start_date", message: "A Core message." }], pages: [] },
    });
    expect(decisions.map((decision) => decision.kind)).toEqual(["required"]);
  });

  it("numbers the decisions from 1, and makes none for an issue that does not block", () => {
    const a = fact("timber frame", "Construction: timber frame");
    const b = fact("250000", "Buildings sum insured: 250000");
    const checked = check([a, b], [mapped(a, "Construction"), mapped(b, "Buildings_SI")], { answers: NAME });
    const decisions = resolveDecisions(checked, testSet(), "FirstPremium");
    expect(decisions.map((decision) => [decision.number, decision.kind])).toEqual([
      [1, "misfit"],
      [2, "gate"],
      [3, "required"],
    ]);

    // A sum insured behind a gate that the person answered No is not in play. That issue does not block.
    const quiet = check([b], [mapped(b, "Buildings_SI")], { answers: { ...BASE, Buildings_YN: "No" } });
    expect(quiet.issues.map((issue) => issue.kind)).toEqual(["not-in-play"]);
    expect(resolveDecisions(quiet, testSet(), "FirstPremium")).toEqual([]);
  });

  it("keeps each message free of values", () => {
    const a = fact("timber frame", "Construction: timber frame");
    const b = fact("250000", "Buildings sum insured: 250000");
    const checked = check([a, b], [mapped(a, "Construction"), mapped(b, "Buildings_SI")], { answers: NAME });
    for (const decision of resolveDecisions(checked, testSet(), "FirstPremium")) {
      for (const text of ["timber", "250000", "Construction", "Buildings", "Start_Date"]) expect(decision.message).not.toContain(text);
    }
  });
});

describe("resolveDecisions: review fixes", () => {
  // One gate question that shows two questions with different values.
  function twoValueSet() {
    return setOf([
      page(
        "Page1",
        [
          q("PremisesKind", "DropDown", { required: true, options: [{ key: "Residential", value: "Residential" }, { key: "Commercial", value: "Commercial" }] }),
          q("Buildings_SI", "Money"),
          q("Contents_SI", "Money"),
        ],
        [show("Buildings_SI", rule("PremisesKind", "EQUAL", "String", "Commercial")), show("Contents_SI", rule("PremisesKind", "EQUAL", "String", "Residential"))],
      ),
    ]);
  }

  function checkOn(set: ReturnType<typeof twoValueSet>, facts: Fact[], dispositions: Disposition[]) {
    return checkMapping({ facts, dispositions }, SUBMISSION, set, "FirstPremium", { now: NOW });
  }

  it("gives one decision for a required gate", () => {
    const f = fact("250000", "Buildings sum insured: 250000");
    const set = twoValueSet();
    const checked = checkOn(set, [f], [mapped(f, "Buildings_SI")]);
    expect(checked.issues.map((issue) => issue.kind)).toEqual(["gate", "required"]);
    expect(resolveDecisions(checked, set, "FirstPremium").map((decision) => [decision.number, decision.kind, decision.name])).toEqual([[1, "gate", "PremisesKind"]]);
  });

  it("gives one decision for a misfit on a required question", () => {
    const f = fact("timber frame", "Construction: timber frame");
    const set = twoValueSet();
    const checked = checkOn(set, [f], [mapped(f, "PremisesKind")]);
    expect(checked.issues.map((issue) => issue.kind)).toEqual(["misfit", "required"]);
    expect(resolveDecisions(checked, set, "FirstPremium").map((decision) => [decision.kind, decision.name])).toEqual([["misfit", "PremisesKind"]]);
  });

  it("lists each target of one gate with its own gate value", () => {
    const a = fact("250000", "Buildings sum insured: 250000");
    const b = fact("40000", "Contents sum insured: 40000");
    const set = twoValueSet();
    const checked = checkOn(set, [a, b], [mapped(a, "Buildings_SI"), mapped(b, "Contents_SI")]);
    const decision = one(resolveDecisions(checked, set, "FirstPremium"), "gate");
    expect(decision).toMatchObject({
      name: "PremisesKind",
      factIds: [a.id, b.id],
      targets: [
        { name: "Buildings_SI", gateValue: "Commercial" },
        { name: "Contents_SI", gateValue: "Residential" },
      ],
    });
  });

  it("refuses to accept Clef over the person's answer", () => {
    const { checked } = misfitCase();
    const plain = one(resolveDecisions(checked, testSet(), "FirstPremium"), "misfit");
    const clef = clefFor(plain, { option: "Standard", score: 0.99 });
    const open = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef }), "misfit");
    const answered = answerDecision(draftOf(), open, "Non-standard");
    if (!answered.ok) throw new Error(answered.reason);
    // The decision as the UI held it before the person answered: not closed, with the person's answer in the draft.
    expect(acceptClef(answered.draft, open)).toEqual({ ok: false, reason: "closed-by-person" });
    const closed = one(resolveDecisions(checked, testSet(), "FirstPremium", { clef, draft: answered.draft }), "misfit");
    expect(acceptClef(answered.draft, closed)).toEqual({ ok: false, reason: "closed-by-person" });
    // A person answer that differs only in case of the name still wins.
    expect(acceptClef(draftOf({ construction: { value: "Non-standard", source: "person" } }), open)).toEqual({ ok: false, reason: "closed-by-person" });
  });
});

describe("Clef and a placeholder option", () => {
  it("refuses Clef's option when it is a placeholder, so no one can accept -select-", () => {
    const set = sampleReviewSet();
    const checked = checkMapping(SAMPLE_MAPPING, SAMPLE_SUBMISSION_TEXT, set, "FirstPremium", { now: NOW });
    const clef = new Map<string, ClefProposal>([["misfit:POLICYHOLDERTYPE", { option: "-select-", score: 0.99 }]]);
    const decision = resolveDecisions(checked, set, "FirstPremium", { clef }).find((item) => item.key === "misfit:POLICYHOLDERTYPE");
    expect(decision?.clef).toBeNull();
    expect(decision?.clefRefused).toBe("placeholder");
    expect(acceptClef(draftOf(), decision!)).toEqual({ ok: false, reason: "no-clef" });
  });
});

// T9f (Nic, 2026-11-27): code works out an age or a number of years from a date, and shows the option that holds it.
// The value is preselected and waits for an accept (DERIVED_NEEDS_ACCEPT). All values are synthetic.
describe("resolveDecisions: a derived value", () => {
  const DERIVED_SUBMISSION = `Date of birth (DD/MM/YYYY) | 13/10/1972
Year purchased | 2019
Born in the early seventies`;

  function derivedSet() {
    return setOf([
      page("Page1", [
        q("Start_Date", "InceptionDate"),
        q("AgeofInsured", "DropDown", {
          text: "Proposer's Date of Birth",
          options: [
            { key: "- Select -", value: "- Select -" },
            { key: "18 to 49", value: "1" },
            { key: "50 to 59", value: "2" },
            { key: "60+", value: "3" },
          ],
        }),
        q("YearsOwned", "Number", { text: "How many years have you owned the property?" }),
        q("YearsPrevious", "Number", { text: "Number of years trading at a previous address?" }),
      ]),
    ]);
  }

  const dob = fact("13/10/1972", "Date of birth (DD/MM/YYYY) | 13/10/1972");
  const bought = fact("2019", "Year purchased | 2019");
  const vague = fact("the early seventies", "Born in the early seventies");

  function clarify(f: Fact, name: string, conversion: "age at inception" | "years since"): Disposition {
    return { factId: f.id, state: "needs clarification", question: "Which band?", destination: { kind: "question", name }, conversion };
  }

  function checkDerived(dispositions: Disposition[], facts: Fact[] = [dob, bought, vague], answers: Record<string, string> = {}) {
    return checkMapping({ facts, dispositions }, DERIVED_SUBMISSION, derivedSet(), "FirstPremium", { now: NOW, answers });
  }

  function resolveDerived(dispositions: Disposition[], options: Parameters<typeof resolveDecisions>[3] = {}, answers: Record<string, string> = {}) {
    return resolveDecisions(checkDerived(dispositions, undefined, answers), derivedSet(), "FirstPremium", { today: "2026-11-27", ...options });
  }

  it("waits for an accept by default", () => {
    expect(DERIVED_NEEDS_ACCEPT).toBe(true);
  });

  it("preselects the option that holds the age on the inception date, with the calculation, and gets no Clef call", () => {
    const draft = draftOf({ Start_Date: { value: "2026-12-01", source: "person" } });
    const decision = one(resolveDerived([clarify(dob, "AgeofInsured", "age at inception")], { draft }, { Start_Date: "2026-12-01" }), "misfit");
    expect(decision.derived).toEqual({ value: "2", computed: 54, note: "Age 54 on 2026-12-01, from the date of birth.", preselected: true });
    expect(decision.derivedRefused).toBeNull();
    expect(decision.closed).toBeNull();
    expect(wantsClef(decision)).toBe(false);
  });

  it("takes the inception date from the draft, then from the cover date, then from today", () => {
    const disposition = clarify(dob, "AgeofInsured", "age at inception");
    const born = fact("13/10/1972", "Date of birth (DD/MM/YYYY) | 13/10/1972");
    // 2032-10-12 gives 59, and 2032-10-13 gives 60, so the option shows the date that code used.
    const byDraft = one(resolveDerived([disposition], { draft: draftOf({ Start_Date: { value: "2032-10-13", source: "person" } }) }), "misfit");
    expect(byDraft.derived?.value).toBe("3");
    const checked = checkDerived([disposition], [dob, born]);
    const byCover = one(resolveDecisions({ ...checked, cover: { inceptionDate: { factId: born.id, value: "2032-10-12" } } }, derivedSet(), "FirstPremium", { today: "2026-11-27" }), "misfit");
    expect(byCover.derived).toMatchObject({ value: "2", computed: 59 });
    const byToday = one(resolveDerived([disposition]), "misfit");
    expect(byToday.derived?.note).toBe("Age 54 on 2026-11-27, today, because no inception date is known, from the date of birth.");
  });

  it("leaves the misfit to Clef when the value does not parse", () => {
    const decision = one(resolveDerived([clarify(vague, "AgeofInsured", "age at inception")]), "misfit");
    expect(decision.derived).toBeNull();
    expect(decision.derivedRefused).toBe("value-unparsed");
    expect(decision).toMatchObject({ value: "the early seventies" });
    expect(wantsClef(decision)).toBe(true);
  });

  it("gives a number of years for a number question, as a derive decision", () => {
    const draft = draftOf({ Start_Date: { value: "2026-12-01", source: "person" } });
    const decision = one(resolveDerived([clarify(bought, "YearsOwned", "years since")], { draft }), "derive");
    expect(decision.derived).toEqual({
      value: "7",
      computed: 7,
      note: "7 years on 2026-12-01, from the year 2019: 2026 less 2019, the underwriter convention for a year alone.",
      preselected: true,
    });
    expect(decision.control).toEqual({ kind: "number" });
    expect(wantsClef(decision)).toBe(false);
  });

  // Task 9r, sub-task 2: code works out no years for a question about a previous address. The decision stays open.
  it("gives no number of years for a question about a previous address", () => {
    const draft = draftOf({ Start_Date: { value: "2026-12-01", source: "person" } });
    const decision = one(resolveDerived([clarify(bought, "YearsPrevious", "years since")], { draft }), "derive");
    expect(decision.derived).toBeNull();
    expect(decision.derivedRefused).toBe("previous-address");
    expect(decision.closed).toBeNull();
  });

  // Review of Task 9p: with no inception date, a year alone gives no count. Today is not used for a year alone.
  it("gives no number of years from a year alone when no inception date is known", () => {
    const decision = one(resolveDerived([clarify(bought, "YearsOwned", "years since")]), "derive");
    expect(decision.derived).toBeNull();
    expect(decision.derivedRefused).toBe("year-without-inception");
  });

  it("puts an accepted value in the draft with the source derived, and the decision closes", () => {
    const decision = one(resolveDerived([clarify(dob, "AgeofInsured", "age at inception")]), "misfit");
    const result = acceptDerived(draftOf(), decision);
    expect(result).toEqual({ ok: true, draft: draftOf({ AgeofInsured: { value: "2", source: "derived" } }) });
    if (!result.ok) return;
    const closed = one(resolveDerived([clarify(dob, "AgeofInsured", "age at inception")], { draft: result.draft }), "misfit");
    expect(closed.closed).toEqual({ source: "derived", answers: [{ name: "AgeofInsured", value: "2" }] });
  });

  it("lets the person change a derived value, and never replaces the person's answer", () => {
    const decision = one(resolveDerived([clarify(dob, "AgeofInsured", "age at inception")]), "misfit");
    const person = answerDecision(draftOf(), decision, "3");
    expect(person.ok).toBe(true);
    if (!person.ok) return;
    expect(acceptDerived(person.draft, decision)).toEqual({ ok: false, reason: "closed-by-person" });
    expect(acceptDerived(draftOf(), { ...decision, derived: null })).toEqual({ ok: false, reason: "no-derived" });
  });

  // Review of T9f: an accepted value can go stale when the inception date changes after the accept. Code reopens the
  // decision and does not change the value without the person.
  it("reopens an accepted derived value that code works out again to another value, and keeps the draft", () => {
    const disposition = clarify(dob, "AgeofInsured", "age at inception");
    const accepted = draftOf({ AgeofInsured: { value: "2", source: "derived" } });
    const same = one(resolveDerived([disposition], { draft: accepted }), "misfit");
    expect(same.closed).toEqual({ source: "derived", answers: [{ name: "AgeofInsured", value: "2" }] });
    expect(same.derivedStale).toBe(false);

    const later = draftOf({ AgeofInsured: { value: "2", source: "derived" }, Start_Date: { value: "2032-10-13", source: "person" } });
    const stale = one(resolveDerived([disposition], { draft: later }), "misfit");
    expect(stale.closed).toBeNull();
    expect(stale.derivedStale).toBe(true);
    expect(stale.derived?.value).toBe("3");
    const result = acceptDerived(later, stale);
    expect(result.ok && result.draft.get("AgeofInsured")).toEqual({ value: "3", source: "derived" });

    // The person's answer is never reopened.
    const person = draftOf({ AgeofInsured: { value: "2", source: "person" }, Start_Date: { value: "2032-10-13", source: "person" } });
    const own = one(resolveDerived([disposition], { draft: person }), "misfit");
    expect(own.closed?.source).toBe("person");
    expect(own.derivedStale).toBe(false);
  });

  // The single switch: with no accept needed, the derived value closes the decision.
  it("closes the decision with the derived value when the switch says that no accept is needed", () => {
    const decision = one(resolveDerived([clarify(dob, "AgeofInsured", "age at inception")], { derivedNeedsAccept: false }), "misfit");
    expect(decision.closed).toEqual({ source: "derived", answers: [{ name: "AgeofInsured", value: "2" }] });
  });
});

// Task 9q, sub-task 1c (2026-11-30): a fact value Yes on a choice question that has a No option and no Yes option. A
// Yes says that the thing exists, so No is not a fit. The decision offers the other options only, and Clef chooses
// among them. Code never picks an option. A No value keeps the No option. Synthetic values only.
describe("resolveDecisions: a Yes on a question with no Yes option", () => {
  const CAMERA = ["No", "Internal", "External", "Internal and External"];
  const TEXT = "Cameras: Yes\nCameras again: No\nLift: Yes";

  function cameraSet() {
    return setOf([
      page("Page1", [
        q("Cameras", "DropDown", { options: CAMERA.map((value) => ({ key: value, value })) }),
        q("Lift", "DropDown", { options: ["Yes", "No", "Unknown"].map((value) => ({ key: value, value })) }),
      ]),
    ]);
  }

  function decide(value: string, quote: string, name = "Cameras", clef?: ClefProposal) {
    const f: Fact = { id: "c1", topic: "risk", label: "Cameras", value, source: "submission", quote };
    const checked = checkMapping({ facts: [f], dispositions: [{ factId: f.id, state: "mapped", destination: { kind: "question", name }, value }] }, TEXT, cameraSet(), "FirstPremium", { now: NOW });
    const plain = one(resolveDecisions(checked, cameraSet(), "FirstPremium"), "misfit");
    return clef === undefined ? plain : one(resolveDecisions(checked, cameraSet(), "FirstPremium", { clef: clefFor(plain, clef) }), "misfit");
  }

  it("offers every option but No, in the control and in the part", () => {
    const decision = decide("Yes", "Cameras: Yes");
    expect(decision.control).toEqual({ kind: "options", options: ["Internal", "External", "Internal and External"] });
    expect(decision.parts.map((part) => part.control)).toEqual([{ kind: "options", options: ["Internal", "External", "Internal and External"] }]);
    expect(decision.kind === "misfit" && decision.value).toBe("Yes");
    expect(decision.closed).toBeNull();
    expect(wantsClef(decision)).toBe(true);
  });

  it("refuses Clef's No, because the decision does not offer it", () => {
    const decision = decide("Yes", "Cameras: Yes", "Cameras", { option: "No", score: 0.95 });
    expect(decision.clef).toBeNull();
    expect(decision.clefRefused).toBe("not-in-list");
  });

  it("refuses the person's No", () => {
    const decision = decide("yes", "Cameras: Yes");
    expect(answerDecision(new Map(), decision, "No")).toEqual({ ok: false, reason: "not-an-option" });
    expect(answerDecision(new Map(), decision, "Internal").ok).toBe(true);
  });

  it("keeps the No option for a No value", () => {
    // "no" fits the option No, so it is no misfit. A value such as "None" that fits no option keeps every option.
    const decision = decide("None", "Cameras again: No");
    expect(decision.control).toEqual({ kind: "options", options: CAMERA });
  });

  it("keeps every option when the question has a Yes option", () => {
    const decision = decide("Yes please", "Lift: Yes", "Lift");
    expect(decision.control).toEqual({ kind: "options", options: ["Yes", "No", "Unknown"] });
  });
});

// Review of Task 9q (2026-11-30), R1 and O1. A misfit fact and another fact with a fitted answer on one question are a
// conflict. The fitted answer stays out of the body, and the decision offers every option. The No option stays when
// another fact of the question gives No. A filter that would leave no option keeps every option. Synthetic values.
describe("resolveDecisions: a Yes misfit beside another fact of the question", () => {
  const CAMERA = ["No", "Internal", "External"];
  const TEXT = "Cameras: Yes\nCameras again: No\nCameras later: None\nAlarm: Yes";

  function cameraSet() {
    return setOf([
      page("Page1", [
        q("Cameras", "DropDown", { options: CAMERA.map((value) => ({ key: value, value })) }),
        q("Alarm", "DropDown", { options: [{ key: "No", value: "No" }] }),
      ]),
    ]);
  }

  const a: Fact = { id: "a", topic: "risk", label: "Cameras", value: "Yes", source: "submission", quote: "Cameras: Yes" };
  const b: Fact = { id: "b", topic: "risk", label: "Cameras again", value: "No", source: "submission", quote: "Cameras again: No" };
  const c: Fact = { id: "c", topic: "risk", label: "Cameras later", value: "None", source: "submission", quote: "Cameras later: None" };
  const on = (f: Fact, name = "Cameras"): Disposition => ({ factId: f.id, state: "mapped", destination: { kind: "question", name }, value: f.value });

  function run(facts: Fact[], dispositions: Disposition[]) {
    const checked = checkMapping({ facts, dispositions }, TEXT, cameraSet(), "FirstPremium", { now: NOW });
    return { checked, decisions: resolveDecisions(checked, cameraSet(), "FirstPremium") };
  }

  it("makes a misfit and a fitted No one conflict, keeps the No out of the body, and offers every option", () => {
    const { checked, decisions } = run([a, b], [on(a), on(b)]);
    expect(checked.answers.filter((answer) => answer.name === "Cameras")).toEqual([]);
    expect(checked.issues.filter((issue) => issue.kind === "conflict")).toEqual([expect.objectContaining({ factId: "a", with: "b", blocking: true, name: "Cameras" })]);
    expect(decisions).toHaveLength(1);
    const decision = decisions[0]!;
    expect(decision.kind).toBe("conflict");
    expect(decision.factIds.sort()).toEqual(["a", "b"]);
    expect(decision.control).toEqual({ kind: "options", options: CAMERA });
    expect(decision.parts.map((part) => part.control)).toEqual([{ kind: "options", options: CAMERA }]);
    expect(decision.kind === "conflict" && decision.values).toEqual([]);
    expect(answerDecision(new Map(), decision, "No").ok).toBe(true);
    expect(answerDecision(new Map(), decision, "Internal").ok).toBe(true);
  });

  it("makes the same conflict when the fitted fact comes first", () => {
    const { checked, decisions } = run([b, a], [on(b), on(a)]);
    expect(checked.answers.filter((answer) => answer.name === "Cameras")).toEqual([]);
    expect(decisions.map((decision) => decision.kind)).toEqual(["conflict"]);
    expect(decisions[0]!.control).toEqual({ kind: "options", options: CAMERA });
  });

  it("still hides No for a single Yes misfit", () => {
    const { decisions } = run([a], [on(a)]);
    expect(one(decisions, "misfit").control).toEqual({ kind: "options", options: ["Internal", "External"] });
  });

  it("keeps No when another misfit fact of the question is not Yes", () => {
    const { decisions } = run([a, c], [on(a), on(c)]);
    const decision = one(decisions, "misfit");
    expect(decision.factIds).toEqual(["a", "c"]);
    expect(decision.control).toEqual({ kind: "options", options: CAMERA });
  });

  it("keeps every option when No is the only option", () => {
    const alarm: Fact = { id: "d", topic: "risk", label: "Alarm", value: "Yes", source: "submission", quote: "Alarm: Yes" };
    const decision = one(run([alarm], [on(alarm, "Alarm")]).decisions, "misfit");
    expect(decision.control).toEqual({ kind: "options", options: ["No"] });
    expect(decision.message).not.toBe("The question has no options, so no value can fit it.");
  });
});

// Task 9t, sub-task 1 (Nic, 2026-11-30): when two facts give the same year for the start of the business and for the
// start at this address, code offers 0 for the years at a previous address. The person accepts it. All values are
// synthetic.
describe("resolveDecisions: 0 years at a previous address from two equal years", () => {
  const TEXT = `Year business established | 2023
Year established at this address (yyyy) 2023
Year business established again | 2021
Year started at these premises | 2024`;
  const counts = [0, 1, 2, 3, 4, 5].map((n) => ({ key: String(n), value: `c${n}` })).concat([{ key: "5+", value: "c5+" }]);

  function previousSet() {
    return setOf([
      page("Page1", [
        q("Start_Date", "InceptionDate"),
        q("YearsPrevious", "Number", { text: "Number of years trading at a previous address?", required: true }),
        q("YearsPreviousBand", "DropDown", { text: "Number of years trading at a previous address?", options: counts }),
        q("YearsHere", "Number", { text: "Number of years trading at this address?", required: true }),
        q("YearLeft", "Number", { text: "What year did you leave your previous premises?", required: true }),
        q("RentBefore", "Money", { text: "Annual rent at previous premises", required: true }),
      ]),
    ]);
  }

  const start: Fact = { id: "p1", topic: "risk", label: "Year business established", value: "2023", source: "submission", quote: "Year business established | 2023" };
  const here: Fact = { id: "p2", topic: "risk", label: "Year established at this address", value: "2023", source: "submission", quote: "Year established at this address (yyyy) 2023" };
  const other: Fact = { id: "p3", topic: "risk", label: "Year business established again", value: "2021", source: "submission", quote: "Year business established again | 2021" };
  const aside = (f: Fact): Disposition => ({ factId: f.id, state: "not relevant", reason: "Not asked." });
  const draft = draftOf({ Start_Date: { value: "2026-12-19", source: "person" } });

  function resolvePrevious(facts: Fact[], dispositions: Disposition[]) {
    const checked = checkMapping({ facts, dispositions }, TEXT, previousSet(), "FirstPremium", { now: NOW, answers: { Start_Date: "2026-12-19" } });
    return resolveDecisions(checked, previousSet(), "FirstPremium", { draft, today: "2026-11-27" });
  }

  const note = '0 years at a previous address: the fact "Year business established" and the fact "Year established at this address" both give the year 2023.';

  it("offers 0 on the required decision of a number question, and waits for the person's accept", () => {
    const decision = resolvePrevious([start, here], [aside(start), aside(here)]).find((item) => item.key === "required:YEARSPREVIOUS")!;
    expect(decision.derived).toEqual({ value: "0", computed: 0, note, preselected: true });
    expect(decision.closed).toBeNull();
    const accepted = acceptDerived(draft, decision);
    expect(accepted.ok && accepted.draft.get("YearsPrevious")).toEqual({ value: "0", source: "derived" });
  });

  it("offers the option 0 on a misfit with years since, and asks no Clef", () => {
    const clarify: Disposition = { factId: start.id, state: "needs clarification", question: "How many years?", destination: { kind: "question", name: "YearsPreviousBand" }, conversion: "years since" };
    const decision = one(resolvePrevious([start, here], [clarify, aside(here)]), "misfit");
    expect(decision.derived).toEqual({ value: "c0", computed: 0, note, preselected: true });
    expect(wantsClef(decision)).toBe(false);
  });

  it("offers nothing when the years differ, and the misfit keeps the refusal", () => {
    const later: Fact = { id: "p4", topic: "risk", label: "Year started at these premises", value: "2024", source: "submission", quote: "Year started at these premises | 2024" };
    const clarify: Disposition = { factId: start.id, state: "needs clarification", question: "How many years?", destination: { kind: "question", name: "YearsPreviousBand" }, conversion: "years since" };
    const misfit = one(resolvePrevious([start, later], [clarify, aside(later)]), "misfit");
    expect(misfit.derived).toBeNull();
    expect(misfit.derivedRefused).toBe("previous-address");
    const required = resolvePrevious([start, later], [aside(start), aside(later)]).find((item) => item.key === "required:YEARSPREVIOUS");
    expect(required?.derived ?? null).toBeNull();
    expect(required?.derivedRefused ?? null).toBeNull();
  });

  it("offers nothing from one year only, or when two facts of the start give different years", () => {
    const decision = resolvePrevious([start], [aside(start)]).find((item) => item.key === "required:YEARSPREVIOUS")!;
    expect(decision.derived).toBeNull();
    expect(decision.derivedRefused).toBeNull();
    const two = resolvePrevious([start, here, other], [aside(start), aside(here), aside(other)]).find((item) => item.key === "required:YEARSPREVIOUS")!;
    expect(two.derived).toBeNull();
  });

  // Review R1 of Task 9t: only a question that asks a count of years takes the 0.
  it("offers nothing for a previous-address question that asks no count of years", () => {
    const decisions = resolvePrevious([start, here], [aside(start), aside(here)]);
    expect(decisions.find((item) => item.key === "required:YEARLEFT")!.derived).toBeNull();
    expect(decisions.find((item) => item.key === "required:RENTBEFORE")!.derived).toBeNull();
    expect(decisions.find((item) => item.key === "required:YEARSPREVIOUS")!.derived?.value).toBe("0");
  });

  it("offers nothing for a question that is not about a previous address", () => {
    const decision = resolvePrevious([start, here], [aside(start), aside(here)]).find((item) => item.key === "required:YEARSHERE")!;
    expect(decision.derived).toBeNull();
  });
});

// Task 9t, sub-task 2b: tick marks are not a value. A misfit whose value is only tick marks gets no Clef call. The
// decision offers every option to the person. All values are synthetic.
describe("resolveDecisions: a value that is only tick marks", () => {
  const TEXT = "CCTV installed [x] [ ]";
  const cctv = () => setOf([page("Page1", [q("CCTV", "DropDown", { options: ["No", "Internal", "External"].map((value) => ({ key: value, value })) })])]);
  const marks: Fact = { id: "t1", topic: "risk", label: "CCTV installed", value: "[x] [ ]", source: "submission", quote: TEXT };

  it("gets no Clef call and offers every option", () => {
    const clarify: Disposition = { factId: marks.id, state: "needs clarification", question: "Which option?", destination: { kind: "question", name: "CCTV" } };
    const checked = checkMapping({ facts: [marks], dispositions: [clarify] }, TEXT, cctv(), "FirstPremium", { now: NOW });
    const clef = new Map<string, ClefProposal>([["misfit:CCTV", { option: "No", score: 0.99 }]]);
    const decision = one(resolveDecisions(checked, cctv(), "FirstPremium", { clef }), "misfit");
    expect(decision).toMatchObject({ value: "[x] [ ]" });
    expect(wantsClef(decision)).toBe(false);
    expect(decision.clef).toBeNull();
    expect(decision.control).toEqual({ kind: "options", options: ["No", "Internal", "External"] });
  });
});

// Task 9v (Nic, 2026-11-30): code proves the column of a marked tick box. A reading that code cannot prove waits for
// the person's accept, with the model's value preselected. All layouts are synthetic.
describe("checkMapping and resolveDecisions: the column of a tick box", () => {
  // The boxes stand at column 40 and column 48, under Yes and No.
  const row = (label: string, boxes: string) => `${label.padEnd(40)}${boxes}`;
  const BOXES = "[ ]     [x]";
  const PROVEN = ["Page 1", row("Statement", "Yes     No"), row("Listed building", BOXES), row("The business is not self contained", BOXES)].join("\n");
  const UNPROVEN = ["Page 1", row("Listed building", BOXES), row("The business is not self contained", BOXES)].join("\n");
  const tickSet = () =>
    setOf([
      page("Page1", [
        q("Listed", "DropDown", { options: yesNo() }),
        q("SCYN", "DropDown", { text: "Is the business self contained?", options: yesNo() }),
      ]),
    ]);
  const listed: Fact = { id: "k1", topic: "risk", label: "Listed building", value: "No", source: "submission", quote: "Listed building [ ] [x]" };
  const notSelf: Fact = { id: "k2", topic: "risk", label: "Not self contained", value: "No", source: "submission", quote: "The business is not self contained [ ] [x]" };
  const toListed: Disposition = { factId: "k1", state: "mapped", destination: { kind: "question", name: "Listed" }, value: "No" };
  const toSelf: Disposition = { factId: "k2", state: "mapped", destination: { kind: "question", name: "SCYN" }, value: "Yes", conversion: "The statement is negative, so the business is self contained: No under not self contained gives Yes." };
  const run = (text: string) => checkMapping({ facts: [listed, notSelf], dispositions: [toListed, toSelf] }, text, tickSet(), "FirstPremium", { now: NOW });

  // Since the review of the tick box fix (2026-12-24), a Yes for a fact that says No waits for the person, also with a proven
  // reading. Code cannot tell a negative statement from a wrong value.
  it("sends a proven reading, and asks about a value that is the opposite of the fact", () => {
    const checked = run(PROVEN);
    expect(checked.answers).toEqual([{ factId: "k1", name: "Listed", value: "No" }]);
    expect(checked.issues.filter((issue) => issue.blocking)).toEqual([expect.objectContaining({ kind: "unproven-conversion", name: "SCYN", value: "Yes" })]);
  });

  it("holds back a reading that code cannot prove, and preselects the model's value for the person's accept", () => {
    const checked = run(UNPROVEN);
    expect(checked.answers).toEqual([]);
    const decisions = resolveDecisions(checked, tickSet(), "FirstPremium", { draft: draftOf(), derivedNeedsAccept: false });
    const self = decisions.find((item) => item.name === "SCYN")!;
    expect(self.derived).toMatchObject({ value: "Yes", note: "Code cannot prove which column the marked box stands for.", preselected: true, by: "model" });
    expect(self.closed).toBeNull();
    expect(wantsClef(self)).toBe(false);
    const accepted = acceptDerived(draftOf(), self);
    expect(accepted.ok && accepted.draft.get("SCYN")).toEqual({ value: "Yes", source: "person" });
    expect(decisions.find((item) => item.name === "Listed")!.derived).toMatchObject({ value: "No", by: "model" });
  });

  // Merge of Task 9v with Task 9u: a tick reading has the model's value, so it takes no convention.
  it("gives a tick reading no convention", () => {
    const conventions = new Map([["SCYN", { question: "SCYN", value: "No", condition: "no-answer" as const, basis: "A synthetic basis." }]]);
    const decision = resolveDecisions(run(UNPROVEN), tickSet(), "FirstPremium", { draft: draftOf(), conventions }).find((item) => item.name === "SCYN")!;
    expect(decision.derived?.by).toBe("model");
    expect(decision.convention).toBeNull();
  });

  it("holds back a reading whose header word is not the fact value", () => {
    const wrong: Fact = { ...listed, value: "Yes" };
    const checked = checkMapping({ facts: [wrong], dispositions: [{ ...toListed, value: "Yes" }] }, PROVEN, tickSet(), "FirstPremium", { now: NOW });
    expect(checked.answers).toEqual([]);
    expect(checked.issues.filter((issue) => issue.blocking)).toHaveLength(1);
  });
});

// Slice 13 Task 44: a mapping of a clean copy, after code could not put the real value back.
describe("an answer with no real value", () => {
  const facts = [fact("250000", "Buildings sum insured: 250000")];
  const lost = (name: string): Disposition => ({ ...mapped(facts[0]!, name, ""), notRestored: true }) as Disposition;

  it("is an open decision with no value, no proposal, and no Clef call", () => {
    const { checked, decisions } = lostCase([lost("Start_Date")]);
    const decision = one(decisions, "conversion");
    expect(decision).toMatchObject({ name: "Start_Date", value: "", notRestored: true, derived: null, clef: null, closed: null, factIds: [facts[0]!.id] });
    expect(wantsClef(decision)).toBe(false);
    expect(decision.message).toContain("Assist could not put the real value of this answer back");
    expect(checked.answers.filter(({ name }) => name === "Start_Date")).toEqual([]);
    expect(checked.issues.filter(({ kind }) => kind === "no-disposition")).toEqual([]);
  });

  it("closes with the answer of the person", () => {
    const { decisions } = lostCase([lost("Start_Date")], { Start_Date: { value: "2026-12-01", source: "person" } });
    expect(one(decisions, "conversion").closed).toMatchObject({ source: "person" });
  });

  function lostCase(dispositions: Disposition[], draft: Record<string, DraftAnswer> = {}) {
    const checked = check(facts, dispositions);
    return { checked, decisions: resolveDecisions(checked, testSet(), "FirstPremium", { draft: draftOf(draft) }) };
  }
});
