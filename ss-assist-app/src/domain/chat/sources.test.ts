import { describe, expect, it } from "vitest";
import type { ChatTurnMessage } from "./request";
import { forSubjects, keepShared, setSource, shareAll, START, type CallStamp, type SourceState, type Stamp } from "./sources";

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

describe("a change of the scheme by a tool", () => {
  it("never turns the scheme on", () => {
    const off = setSource(opened, "scheme", false);
    const byTool = forSubjects(off, { schemeId: 66 }, true);
    expect(on(byTool).scheme).toBe(false);
    expect(on(forSubjects(byTool, {}, true)).scheme).toBe(false);
    expect(on(forSubjects(shareAll(opened), { schemeId: 66 }, true))).toEqual({ scheme: true, case: false, submission: false });
    // The person opens another scheme by hand.
    expect(on(forSubjects(byTool, { schemeId: 77 })).scheme).toBe(true);
  });
});

describe("the history after a source goes off", () => {
  const ask: ChatTurnMessage = { role: "assistant", content: "I read it.", calls: [{ id: "c1", name: "read_case_answers", arguments: '{"text":"Priya"}' }, { id: "c2", name: "search_scheme", arguments: '{"text":"Exampleton"}' }] };
  const answer: ChatTurnMessage = { role: "tool", callId: "c1", content: "Private answer" };
  const rules: ChatTurnMessage = { role: "tool", callId: "c2", content: "Rules" };
  const history: ChatTurnMessage[] = [{ role: "user", content: "Read it" }, ask, answer, rules];
  const ON = { scheme: 1, case: 5, submission: 0 };
  // The results and the calls have stamps. With no result stamp, code dropped the result or the turn stopped.
  const stamps = ({ canHide = true, dropped = false, asked = ON, hidden = false } = {}) => ({
    results: new WeakMap<ChatTurnMessage, Stamp>(dropped ? [] : [[answer, { shares: { case: 5 }, canHide }], [rules, { shares: { scheme: 1 }, canHide: true }]]),
    calls: new WeakMap<ChatTurnMessage, CallStamp>([[ask, { shares: asked, hidden }]]),
  });

  it("does not change while the shares are the same, or when another source goes on", () => {
    expect(keepShared(history, stamps(), ON, false)).toBe(history);
    expect(keepShared(history, stamps({ hidden: true }), ON, true)).toBe(history);
    expect(keepShared(history, stamps(), { ...ON, submission: 9 }, false)).toBe(history);
  });

  it.each([["off", 0], ["on again", 7]])("has no result of a source that is %s, and no argument of a call at that time", (_label, share) => {
    const kept = keepShared(history, stamps(), { ...ON, case: share }, false);
    expect(JSON.stringify(kept)).not.toMatch(/Private answer|Priya|Exampleton/);
    expect(kept[1]).toMatchObject({ content: "I read it.", calls: [{ id: "c1", name: "read_case_answers", arguments: "{}" }, { id: "c2", name: "search_scheme", arguments: "{}" }] });
    expect(kept[2]).toEqual({ role: "tool", callId: "c1", content: "Assist removed this result, because its source is off now, or another one is open. Do not use an earlier text about it as a fact." });
    expect(kept[3]).toBe(rules);
    expect(history[1]).toBe(ask);
    expect(history[2]).toBe(answer);
  });

  it.each([["scheme", { ...ON, scheme: 0 }], ["case", { ...ON, case: 0 }]])("has no result of two sources after the %s goes off", (_label, shares) => {
    const results = new WeakMap<ChatTurnMessage, Stamp>([[answer, { shares: { scheme: 1, case: 5 }, canHide: true }]]);
    expect(keepShared([answer], { ...stamps(), results }, ON, false)).toEqual([answer]);
    expect(JSON.stringify(keepShared([answer], { ...stamps(), results }, shares, false))).not.toContain("Private answer");
  });

  it("has no argument of a call whose result code dropped", () => {
    expect(JSON.stringify(keepShared(history, stamps({ dropped: true }), { ...ON, case: 0 }, false))).not.toMatch(/Priya|Exampleton/);
  });

  it("keeps the arguments of a call from a time with no such source", () => {
    const kept = keepShared(history, stamps({ dropped: true, asked: { scheme: 1, case: 0, submission: 0 } }), { ...ON, case: 0 }, false);
    expect(kept).toBe(history);
  });

  it("has no name of a tool that the model made up", () => {
    const made = { ...ask, calls: [{ id: "c1", name: "Priya_Exampleton", arguments: "{}" }] };
    const calls = new WeakMap<ChatTurnMessage, CallStamp>([[made, { shares: ON, hidden: false }]]);
    const kept = keepShared([made, answer], { ...stamps(), calls }, { ...ON, case: 0 }, false, (name) => name === "read_case");
    expect(kept[0]).toMatchObject({ calls: [{ name: "unknown_tool" }] });
  });

  it("with Hide personal data, removes a result that code cannot hide, and the arguments from a time with real data of a case", () => {
    expect(keepShared(history, stamps({ canHide: false }), ON, false)).toBe(history);
    expect(JSON.stringify(keepShared(history, stamps({ canHide: false }), ON, true))).not.toMatch(/Private answer|Priya|Exampleton/);
  });
});
