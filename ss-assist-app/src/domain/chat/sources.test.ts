import { describe, expect, it } from "vitest";
import type { ChatTurnMessage } from "./request";
import { forSubjects, keepShared, setSource, shareAll, START, type SourceState, type Stamp } from "./sources";

// The sources of the chat (slice 13 Task 14). All ids and texts are made up.

const on = ({ shares }: SourceState) => ({ scheme: shares.scheme !== 0, case: shares.case !== 0, submission: shares.submission !== 0 });
const ALL = { schemeId: 55, caseId: 620001, submissionId: "job-1" };
const opened = forSubjects(START, ALL);

describe("the choices", () => {
  it("start with the open scheme on, and the case and the submission off", () => {
    expect(on(START)).toEqual({ scheme: true, case: false, submission: false });
    expect(on(opened)).toEqual({ scheme: true, case: false, submission: false });
  });

  it("turn on each open source with one press, and no source that is not open", () => {
    expect(on(shareAll(opened))).toEqual({ scheme: true, case: true, submission: true });
    expect(on(shareAll(forSubjects(START, { schemeId: 55, caseId: 620001 })))).toEqual({ scheme: true, case: true, submission: false });
    expect(on(setSource(START, "case", true)).case).toBe(false);
  });

  it("stay while the subjects are the same", () => {
    const shared = shareAll(opened);
    expect(forSubjects(shared, { ...ALL })).toBe(shared);
  });

  it.each([
    ["another scheme", { ...ALL, schemeId: 66 }],
    ["another case", { ...ALL, caseId: 620002 }],
    ["no case", { ...ALL, caseId: undefined }],
  ])("go back to the start with %s", (_label, subjects) => {
    const chosen = setSource(shareAll(opened), "scheme", false);
    expect(on(forSubjects(chosen, subjects))).toEqual({ scheme: true, case: false, submission: false });
  });

  it("do not come back when the first case opens again", () => {
    const other = forSubjects(shareAll(opened), { ...ALL, caseId: 620002 });
    expect(on(forSubjects(other, ALL)).case).toBe(false);
  });

  it("turn off the submission only with another submission", () => {
    const chosen = setSource(shareAll(opened), "scheme", false);
    expect(on(forSubjects(chosen, { ...ALL, submissionId: "job-2" }))).toEqual({ scheme: false, case: true, submission: false });
  });

  it("give a new number to each new share, and keep the number of a scheme that stays on", () => {
    const first = setSource(opened, "case", true);
    const again = setSource(setSource(first, "case", false), "case", true);
    expect(again.shares.case).not.toBe(first.shares.case);
    expect(setSource(first, "case", true).shares.case).toBe(first.shares.case);
    expect(forSubjects(first, { ...ALL, schemeId: 66 }).shares.scheme).toBe(first.shares.scheme);
  });
});

describe("the history after a source goes off", () => {
  const ask: ChatTurnMessage = { role: "assistant", content: "I read it.", calls: [{ id: "c1", name: "read_case_answers", arguments: '{"text":"Priya"}' }, { id: "c2", name: "read_rules", arguments: "{}" }] };
  const answer: ChatTurnMessage = { role: "tool", callId: "c1", content: "Private answer" };
  const rules: ChatTurnMessage = { role: "tool", callId: "c2", content: "Rules" };
  const history: ChatTurnMessage[] = [{ role: "user", content: "Read it" }, ask, answer, rules];
  const stamps = (canHide = true) => new WeakMap<ChatTurnMessage, Stamp>([[answer, { source: "case", share: 5, canHide }], [rules, { source: "scheme", share: 1, canHide: true }]]);

  it("does not change while the shares are the same", () => {
    expect(keepShared(history, stamps(), { scheme: 1, case: 5, submission: 0 }, false)).toBe(history);
    expect(keepShared(history, stamps(), { scheme: 1, case: 5, submission: 0 }, true)).toBe(history);
  });

  it.each([["off", 0], ["on again", 7]])("has no result and no argument of a source that is %s", (_label, share) => {
    const kept = keepShared(history, stamps(), { scheme: 1, case: share, submission: 0 }, false);
    expect(JSON.stringify(kept)).not.toMatch(/Private answer|Priya/);
    expect(kept[1]).toMatchObject({ content: "I read it.", calls: [{ id: "c1", name: "read_case_answers", arguments: "{}" }, { id: "c2", arguments: "{}" }] });
    expect(kept[2]).toEqual({ role: "tool", callId: "c1", content: "Assist removed this result, because its source is off now, or another one is open. Do not use an earlier text about it as a fact." });
    expect(kept[3]).toBe(rules);
    expect(history[2]).toBe(answer);
  });

  it("removes a result that code cannot hide, with Hide personal data only", () => {
    const shares = { scheme: 1, case: 5, submission: 0 };
    expect(keepShared(history, stamps(false), shares, false)).toBe(history);
    expect(JSON.stringify(keepShared(history, stamps(false), shares, true))).not.toMatch(/Private answer|Priya/);
  });

  it("finds the call beside its result, also when an earlier call has the same id", () => {
    const early: ChatTurnMessage = { role: "assistant", content: "", calls: [{ id: "c1", name: "find_scheme", arguments: '{"text":"motor"}' }] };
    const kept = keepShared([early, { role: "tool", callId: "c1", content: "Early" }, ...history], stamps(), { scheme: 1, case: 0, submission: 0 }, false);
    expect(kept[0]).toBe(early);
    expect(JSON.stringify(kept)).toContain("Early");
    expect(JSON.stringify(kept)).not.toContain("Priya");
  });
});
