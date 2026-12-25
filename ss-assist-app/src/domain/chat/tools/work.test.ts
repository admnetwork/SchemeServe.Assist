import { describe, expect, it, vi } from "vitest";
import { callFor, dataOf, NO_VIEWS, noteOf, OPEN, portsWith } from "../../../../test/chat-reads";
import { PAGE_CHARS } from "../index-text";
import { runCall } from "../registry";
import type { CaseData, ChatState, ChatViews, RuleTestShown, VersionsShown } from "../tool";

// The tools that work something out in a view (slice 13 Task 15). All names and values are made up.

const RECORD = { caseRecordId: 620002, schemeId: 40001, riskGroupIds: [], values: { CaseId: 620001 } };
const CASE: CaseData = { openId: "case-1", caseId: 620001, records: 1, record: RECORD, history: null, referrals: null, answers: { ok: true, answers: [] }, client: { kind: "not-read", clientId: null }, notRead: [] };
const WITH_CASE: ChatState = { ...OPEN, openCase: CASE, shares: { scheme: 1, case: 2, submission: 0 } };
const TESTED: RuleTestShown = {
  caseId: 620001,
  status: "Quotation",
  insurer: "Synthetic Mutual",
  coverage: "Coverage: 3 rules apply to the test. 2 evaluated, 1 not evaluated.",
  refused: null,
  fired: [{ ruleId: 5010, actions: ["Refer"] }],
  notEvaluated: [{ ruleId: 5011, reason: "Made-up reason." }],
  notApplied: [],
  questions: [],
  notRead: ["Matrix not read."],
};
const ok = <T,>(data: T) => vi.fn(async () => ({ ok: true, data }) as const);
const run = (name: string, args: unknown, views: Partial<ChatViews>, state: ChatState = WITH_CASE) => runCall(callFor(name, args), state, { ...portsWith({}), views: { ...NO_VIEWS, ...views } });

describe("test_rules", () => {
  it("tests the open case with the choices of the call, and gives ids and reasons", async () => {
    const testRules = ok(TESTED);
    const outcome = await run("test_rules", { status: "Quotation", insurer: "41", includeOff: true, includeRuleId: 5012 }, { testRules });
    expect(testRules).toHaveBeenCalledWith({ status: "Quotation", insurer: 41, includeOff: true, includeRuleId: 5012 });
    expect(outcome).toMatchObject({ state: "done", line: "Tested the rules on case 620001: 1 rule fires" });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, ...TESTED, firedWithAction: { Refer: 1 } });
    expect(noteOf(outcome.text)).toContain("not a run of SchemeServe");
  });

  it("cuts a long list of rules at the limit of a page, and says how many it has", async () => {
    const fired = Array.from({ length: 1_500 }, (_, n) => ({ ruleId: n + 1, actions: ["Refer"] }));
    const notEvaluated = Array.from({ length: 900 }, (_, n) => ({ ruleId: n + 2_001, reason: `Made-up reason ${"x".repeat(80)}` }));
    const outcome = await run("test_rules", {}, { testRules: ok({ ...TESTED, fired, notEvaluated }) });
    const data = dataOf<RuleTestShown>(outcome.text);
    for (const [list, all] of [[data.fired, fired], [data.notEvaluated, notEvaluated]] as const) {
      expect(JSON.stringify(list).length).toBeLessThanOrEqual(PAGE_CHARS);
      expect(list).toEqual(all.slice(0, list.length));
    }
    const note = noteOf(outcome.text);
    expect(note).toContain(`fired has ${data.fired.length} of 1500 rules.`);
    expect(note).toContain(`notEvaluated has ${data.notEvaluated.length} of 900 rules.`);
    expect(outcome.line).toContain("1500 rules fire");
  });

  it("counts all the rules that fire by action, also those that are cut", async () => {
    const fired = Array.from({ length: 1_500 }, (_, n) => ({ ruleId: n + 1, actions: n < 1_400 ? ["Refer"] : ["Decline", "Refer"] }));
    const { text } = await run("test_rules", {}, { testRules: ok({ ...TESTED, fired }) });
    expect(dataOf(text)).toMatchObject({ firedWithAction: { Refer: 1_500, Decline: 100 } });
    expect(noteOf(text)).toContain("firedWithAction");
  });

  it("gives no count of a part when it has each rule", async () => {
    expect(noteOf((await run("test_rules", {}, { testRules: ok(TESTED) })).text)).not.toMatch(/has \d+ of/);
  });

  it("says that the person must answer a question before the test goes on", async () => {
    const outcome = await run("test_rules", {}, { testRules: ok({ ...TESTED, questions: ["Made-up field"] }) });
    expect(noteOf(outcome.text)).toContain("The test stopped at a question.");
  });

  it("gives the reason of a test that did not run", async () => {
    const outcome = await run("test_rules", {}, { testRules: ok({ ...TESTED, refused: "Choose the insurer of the test." }) });
    expect(outcome).toMatchObject({ state: "done", line: "The rule test did not run on case 620001" });
    expect(noteOf(outcome.text)).toContain("The test did not run.");
  });

  it.each<[string, ChatState, RegExp]>([
    ["no open case", OPEN, /No case is open/],
    ["the case off", { ...WITH_CASE, shares: { scheme: 1, case: 0, submission: 0 } }, /does not share the open case/],
    ["the scheme off", { ...WITH_CASE, shares: { scheme: 0, case: 2, submission: 0 } }, /does not share the open scheme/],
    ["a view that must stay", { ...WITH_CASE, viewBlocked: "A made-up build is open." }, /A made-up build is open/],
    ["a case of another scheme", { ...WITH_CASE, scheme: { schemeId: 40066, name: "Synthetic marine", version: "saved" } }, /another scheme/],
  ])("does not run with %s", async (_label, state, reason) => {
    const testRules = ok(TESTED);
    const outcome = await run("test_rules", {}, { testRules }, state);
    expect(outcome.state).toBe("refused");
    expect(outcome.text).toMatch(reason);
    expect(testRules).not.toHaveBeenCalled();
  });

  it.each([{ caseId: 620001 }, { status: "" }, { includeOff: "yes" }, { insurer: -1 }])("refuses %j", async (args) => {
    expect((await run("test_rules", args, { testRules: ok(TESTED) })).state).toBe("refused");
  });
});

describe("compare_versions", () => {
  const change = (n: number) => ({ page: "Property", action: "Change question", subject: `Question ${n}`, text: "Changes the text.", values: [{ label: "Text", before: "Old", after: "New" }] });
  const SHOWN: VersionsShown = { changes: [change(1)], earlier: [{ id: 77, publishedAt: "2026-01-02T10:00:00" }] };

  it("compares Published with Saved with no argument", async () => {
    const compareVersions = ok(SHOWN);
    const outcome = await run("compare_versions", {}, { compareVersions }, OPEN);
    expect(compareVersions).toHaveBeenCalledWith("published", "saved");
    expect(outcome).toMatchObject({ state: "done", line: "Compared published with saved. Read 1 change" });
    expect(dataOf(outcome.text)).toEqual({ scheme: OPEN.scheme, from: "published", to: "saved", changes: SHOWN.changes, changeCounts: { action: { "Change question": 1 }, page: { Property: 1 } }, earlierVersions: SHOWN.earlier, earlierVersionCount: 1 });
    expect(noteOf(outcome.text)).toContain("IPT");
  });

  it("takes the id of an earlier published version, also as text", async () => {
    const compareVersions = ok(SHOWN);
    await run("compare_versions", { from: "77", to: "published" }, { compareVersions }, OPEN);
    expect(compareVersions).toHaveBeenCalledWith(77, "published");
  });

  it("says that a long list is not complete", async () => {
    const compareVersions = ok({ ...SHOWN, changes: Array.from({ length: 900 }, (_, n) => ({ ...change(n), page: n < 880 ? "Property" : "Claims" })) });
    const outcome = await run("compare_versions", {}, { compareVersions }, OPEN);
    expect(noteOf(outcome.text)).toMatch(/It has changes 1 to \d+ of 900/);
    expect(dataOf(outcome.text)).toMatchObject({ changeCounts: { action: { "Change question": 900 }, page: { Property: 880, Claims: 20 } } });
    expect((await run("compare_versions", { start: 901 }, { compareVersions }, OPEN)).state).toBe("refused");
  });

  it.each([{ from: "draft" }, { from: 0 }, { from: "saved" }, { version: "saved" }])("refuses %j", async (args) => {
    const compareVersions = ok(SHOWN);
    expect((await run("compare_versions", args, { compareVersions }, OPEN)).state).toBe("refused");
    expect(compareVersions).not.toHaveBeenCalled();
  });
});
