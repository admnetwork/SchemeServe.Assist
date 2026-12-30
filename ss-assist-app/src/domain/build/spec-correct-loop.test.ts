import { describe, expect, it } from "vitest";
import { checklistOf, correction, fieldOf, kennel, list, q, rows, sectionsOf, version, when } from "../../../test/spec-kennel";
import { parseSectionReply, recordSection, type SpecBuild } from "./spec-build";
import { parseCorrectionReply } from "./spec-correct";
import { MAX_ROUNDS, canCorrect, correctionInputOf, openFaults, recordCorrection, roundPlace, startCorrections, type CorrectionState } from "./spec-correct-loop";

// The rounds of the correction of a build (slice 11 Task 33). All values are synthetic.

const BODIES = [rows("K1 | Kennel name | Text | Yes | ", "K2 | Monitoring firm | Text | Conditional | Required where alarm type is monitored"), rows("K3 | Alarm type | Dropdown | Yes | None, monitored"), rows("K4 | Number of dogs | Number | Yes | ")];
const checklist = checklistOf(...BODIES);
const start = () =>
  startCorrections(kennel({ operations: [q("KennelName", "Kennel name", "Text", { required: false }), q("Firm", "Monitoring firm")] }, { operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Linked"))] }, { operations: [q("Dogs", "Number of dogs", "Number")] }), checklist);

function answer(state: CorrectionState, fields: object, durationMs = 1000): CorrectionState {
  const parsed = parseCorrectionReply(correction(fields));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return recordCorrection(state, { reply: parsed.reply }, durationMs);
}
const FIRM = { conditions: [when("AlarmType", ["Monitored"], "Firm")] };
const ALARM = { questions: [version("AlarmType", "Alarm type", "DropDown", "None", "Monitored")] };

describe("the rounds", () => {
  it("sets required first, and calls only the sections that have a fault", () => {
    const state = start();
    expect(fieldOf(state.build, "KennelName")?.required).toBe(true);
    expect(state.required.map(({ name, required }) => [name, required])).toEqual([["KennelName", true], ["Firm", false]]);
    expect(state.next).toEqual({ round: 1, sectionId: "section-1" });
    expect(roundPlace(state)).toEqual({ n: 1, of: 2 });
    const second = answer(state, {});
    expect(second.next).toEqual({ round: 1, sectionId: "section-2" });
    expect(roundPlace(second)).toEqual({ n: 2, of: 2 });
  });

  it("corrects in the second round what needed the correction of a later section", () => {
    // The condition needs an answer that the alarm type does not have yet.
    let state = answer(start(), FIRM);
    expect(state.problems).toMatchObject([{ sectionId: "section-1", round: 1, notKept: { kind: "corrects-nothing" } }]);
    state = answer(state, ALARM);
    expect(state.next).toEqual({ round: 2, sectionId: "section-1" });
    state = answer(state, FIRM);
    expect(state.next).toBeNull();
    expect(openFaults(state)).toEqual([]);
    expect(state.changes.map(({ kind, name, sectionId, round }) => [kind, name, sectionId, round])).toEqual([["changed", "AlarmType", "section-2", 1], ["condition", "Firm", "section-1", 2]]);
    expect(state.corrected.map(({ id }) => id)).toEqual(["options:section-2/item:1", "condition:section-1/item:2"]);
    // Firm was required, then optional, then required again, so the person sees no change of it.
    expect(state.required.map(({ name }) => name)).toEqual(["KennelName"]);
  });

  it("names a condition that starts to work with the answers of a later correction", () => {
    const bodies = [`${BODIES[0]!}`, BODIES[1]!];
    let state = startCorrections(kennel({ operations: [q("KennelName", "Kennel name"), q("Firm", "Monitoring firm"), q("Fax", "Fax line")] }, { operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Linked"))] }), checklistOf(...bodies));
    // The removal corrects a fault, so the build also keeps the condition that does not work yet.
    state = answer(state, { ...FIRM, remove: ["Fax"] });
    expect(state.changes.map(({ kind }) => kind)).toEqual(["removed"]);
    state = answer(state, ALARM);
    expect(state.changes.slice(1)).toMatchObject([{ kind: "changed", name: "AlarmType" }, { kind: "condition", name: "Firm", before: null, after: '"Alarm type" is Monitored' }]);
    expect(state.next).toBeNull();
  });

  it("stops when a round corrects nothing, and after the last round", () => {
    let state = answer(answer(start(), {}), {});
    expect(state.next).toBeNull();
    expect(state.calls.map(({ round }) => round)).toEqual([1, 1]);
    state = answer(answer(start(), {}), ALARM);
    expect(state.next).toEqual({ round: MAX_ROUNDS, sectionId: "section-1" });
    state = answer(state, {});
    expect(state.next).toBeNull();
    expect(openFaults(state)).toMatchObject([{ sectionId: "section-1", reason: null }]);
  });

  it("does not send a fault again when the model gave a reason", () => {
    const state = answer(answer(start(), { reasons: [{ fault: "condition:section-1/item:2", reason: "The firm always applies." }] }), {});
    expect(state.next).toBeNull();
    expect(startCorrections(state.build, checklist, state).next).toEqual({ round: 1, sectionId: "section-2" });
    expect(openFaults(state)).toEqual([{ sectionId: "section-1", id: "condition:section-1/item:2", text: expect.stringContaining("Monitoring firm"), reason: "The firm always applies.", cause: null }, expect.objectContaining({ sectionId: "section-2", reason: null, cause: "no-reason" })]);
  });

  it("keeps both wordings of one question when the model says that they are the same", () => {
    const body = rows("K1 | Annual turnover | Money | Yes | ");
    const reason = "They are the same question.";
    const state = answer(startCorrections(kennel({ operations: [q("Revenue", "What is your yearly revenue?", "Money")] }), checklistOf(body)), { reasons: ["missing:section-1/item:1", "invented:Revenue"].map((fault) => ({ fault, reason })) });
    expect(state).toMatchObject({ next: null, changes: [], calls: [{ outcome: "no-change" }] });
    expect(openFaults(state)).toMatchObject([{ text: expect.stringContaining('"Annual turnover"'), reason }, { text: expect.stringContaining('"What is your yearly revenue?"'), reason }]);
  });

  it("makes no call for a build with no fault", () => {
    const clean = kennel({ operations: [q("Dogs", "Number of dogs", "Number")] });
    const state = startCorrections(clean, checklistOf(BODIES[2]!));
    expect(state).toMatchObject({ next: null, calls: [] });
  });
});

describe("a call", () => {
  it("records its round, its time, and its outcome, and a failed call changes nothing", () => {
    let state = start();
    const build = state.build;
    state = recordCorrection(state, { failure: "call-failed" }, 235_000);
    expect(state.build).toBe(build);
    state = answer(state, ALARM, 41_000);
    expect(state.calls).toEqual([{ round: 1, sectionId: "section-1", durationMs: 235_000, outcome: "call-failed" }, { round: 1, sectionId: "section-2", durationMs: 41_000, outcome: "corrected" }]);
    // The fault of the failed call goes again in the next round.
    expect(state.next).toEqual({ round: 2, sectionId: "section-1" });
  });

  it("gets the faults of the build as it is now", () => {
    const state = start();
    expect(correctionInputOf(state, sectionsOf(...BODIES))?.faults.map(({ id }) => id)).toEqual(["condition:section-1/item:2"]);
    const ended = answer(answer(state, {}), {});
    expect(correctionInputOf(ended, sectionsOf(...BODIES))).toBeNull();
  });
});

describe("a new start", () => {
  it("keeps the reasons, the changes, and the calls, and begins again with round 1", () => {
    const old = answer(answer(start(), { reasons: [{ fault: "condition:section-1/item:2", reason: "It always applies." }] }), {});
    const state = startCorrections(old.build as SpecBuild, checklist, old);
    expect(state.next).toEqual({ round: 1, sectionId: "section-2" });
    expect(state.calls).toHaveLength(2);
    expect(state.required).toEqual(old.required);
    expect(openFaults(state)[0]).toMatchObject({ reason: "It always applies." });
  });
});

describe("a reason holds for the set that it saw", () => {
  const REASON = { reasons: [{ fault: "condition:section-1/item:2", reason: "The alarm type has no such answer." }] };

  it("sends the fault again in the next round when a later correction changed a question", () => {
    const state = answer(answer(start(), REASON), ALARM);
    expect(state.next).toEqual({ round: 2, sectionId: "section-1" });
    const last = answer(state, FIRM);
    expect(last.next).toBeNull();
    expect(openFaults(last)).toEqual([]);
  });

  it("sends the fault again when a section that ran again added the question that the condition needs", () => {
    const bodies = [BODIES[0]!, BODIES[1]!];
    const pages = kennel({ operations: [q("KennelName", "Kennel name"), q("Firm", "Monitoring firm")] }, { notBuilt: "Nothing." });
    const list2 = checklistOf(...bodies);
    let state = answer(answer(startCorrections(pages, list2), REASON), { reasons: [{ fault: "missing:section-2/item:1", reason: "It is on the case." }] });
    expect(state.next).toBeNull();
    expect(canCorrect(state)).toBe(false);
    const parsed = parseSectionReply({ operations: [q("AlarmType", "Alarm type", "DropDown", list("None", "Monitored"))], conditions: [], notBuilt: null });
    if (!parsed.ok) throw new Error("The reply is wrong.");
    state = startCorrections(recordSection(state.build, "section-2", { reply: parsed.reply }), list2, state);
    expect(state.next).toEqual({ round: 1, sectionId: "section-1" });
  });

  it("holds after the last round when nothing changed since", () => {
    let state = answer(answer(start(), REASON), ALARM);
    state = answer(state, REASON);
    expect(state.next).toBeNull();
    expect(canCorrect(state)).toBe(false);
  });
});

describe("the cause of a fault with no reason", () => {
  const causeAfter = (first: (state: CorrectionState) => CorrectionState) => openFaults(first(start())).find(({ id }) => id === "condition:section-1/item:2")?.cause;

  it("is the last call of its section", () => {
    expect(causeAfter((state) => state)).toBe("not-tried");
    expect(causeAfter((state) => recordCorrection(state, { failure: "call-failed" }, 1))).toBe("call-failed");
    expect(causeAfter((state) => recordCorrection(state, { failure: "unreadable" }, 1))).toBe("unreadable");
    expect(causeAfter((state) => answer(state, FIRM))).toBe("not-kept");
    expect(causeAfter((state) => answer(state, { questions: [version("Firm", "Monitoring firm", "Number")] }))).toBe("refused");
    expect(causeAfter((state) => answer(state, {}))).toBe("no-reason");
  });
});

describe("a reason from before a change of the questions", () => {
  const REASON = { reasons: [{ fault: "condition:section-1/item:2", reason: "The alarm type has no such answer." }] };
  const firm = (state: CorrectionState) => openFaults(state).find(({ id }) => id === "condition:section-1/item:2");
  const changed = () => answer(answer(start(), REASON), ALARM);

  it("comes with the cause of the last call", () => {
    expect(firm(answer(start(), REASON))).toMatchObject({ reason: expect.any(String), cause: null });
    expect(firm(changed())).toMatchObject({ reason: "The alarm type has no such answer.", cause: "not-again" });
    expect(firm(recordCorrection(changed(), { failure: "call-failed" }, 1))).toMatchObject({ reason: expect.any(String), cause: "call-failed" });
    expect(firm(answer(changed(), {}))).toMatchObject({ reason: expect.any(String), cause: "no-reason" });
    expect(firm(answer(changed(), { reasons: [{ fault: "condition:section-1/item:2", reason: "It always applies." }] }))).toMatchObject({ reason: "It always applies.", cause: null });
  });
});
