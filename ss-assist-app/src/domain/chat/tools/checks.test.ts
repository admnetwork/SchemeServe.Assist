import { describe, expect, it } from "vitest";
import { answers, callFor, dataOf, fails, noteOf, OPEN, portsWith, rawRule, rulesOf, validSet } from "../../../../test/chat-reads";
import { ALL_CHECKS } from "../../checks/run-checks";
import { RULE_CHECKS } from "../../checks/rules/run-rule-checks";
import { runCall } from "../registry";
import type { ChatReads } from "../tool";
import { CHECK_LEFT_OUT, CHECK_USE } from "./checks";

type Row = { id: string; part: string; title: string; state: string; reason?: string; findingCount: number; findings?: { target: string; message: string; ruleIds?: number[] }[] };
type Data = { checks: Row[] };

// A set with one question name twice, which is a problem.
function badSet() {
  const set = validSet() as { questionPages: { questions: { formName: string }[] }[] };
  set.questionPages[0].questions[1].formName = set.questionPages[0].questions[0].formName;
  return set;
}
const include = (id: number, code: string) => rawRule(id, [{ type: "Always Run" }], [{ type: "Include Endorsement", values: { EndorsementValue: code } }]);
const LIBRARY = [{ endorsementLibId: 1, identifier: "OTHER", insurerId: 0 }];
const rulesWith = (count: number) => {
  const raw = Array.from({ length: count }, (_, n) => include(n + 1, `SYN${n}`));
  return rulesOf(raw, { checkSources: { ...rulesOf(raw).checkSources, library: LIBRARY } });
};

const read = (args: unknown, reads: Partial<ChatReads> = {}) =>
  runCall(callFor("read_checks", args), OPEN, portsWith({ getQuestionSet: answers(validSet()), loadRules: answers(rulesWith(1)), ...reads }));

describe("read_checks", () => {
  it("gives each check of the question set and of the rules, with its state in the words of the view", async () => {
    const outcome = await read({}, { getQuestionSet: answers(badSet()) });
    const { checks } = dataOf<Data>(outcome.text);
    expect(checks.map(({ id }) => id)).toEqual([...ALL_CHECKS, ...RULE_CHECKS].map(({ id }) => id));
    const name = checks.find(({ id }) => id === "unique-form-name");
    expect(name).toMatchObject({ part: "question set", state: "Problem" });
    expect(name?.findings?.[0].message).toContain("ShopName");
    const reference = checks.find(({ id }) => id === "missing-reference");
    expect(reference).toMatchObject({ part: "rules", state: "Note" });
    expect(reference?.findings?.[0]).toMatchObject({ ruleIds: [1] });
    const note = noteOf(outcome.text);
    expect(note).toContain("The question set checks read the saved question set.");
    expect(note).toContain("The rules have no Saved or Published version, so a change to them has no draft and is live at once.");
    expect(note).toContain("The rule checks read only the rules that are switched on.");
    expect(outcome.line).toMatch(/^Read \d+ checks: \d+ passed, /);
  });

  it("gives the reason of a check that did not run", async () => {
    const { checks } = dataOf<Data>((await read({}, { loadRules: answers({ ...rulesWith(1), checkSources: { ...rulesWith(1).checkSources, library: null } }) })).text);
    expect(checks.find(({ id }) => id === "missing-reference")?.state).toBe("Not run");
    expect(checks.find(({ id }) => id === "missing-reference")?.reason).toBeTruthy();
  });

  it("gives the note of a check that found something and could not decide the rest", async () => {
    const raw = [rawRule(1, [{ type: "Get Answer", values: { QuestionName: "MadeUpGone" } }], [{ type: "Include Endorsement", values: { EndorsementValue: "SYN1" } }])];
    const rules = rulesOf(raw, { checkSources: { ...rulesOf(raw).checkSources, library: LIBRARY, otherAccount: true } });
    const { checks } = dataOf<Data & { checks: { note?: string }[] }>((await read({ checkId: "missing-reference" }, { loadRules: answers(rules) })).text);
    expect(checks[0]).toMatchObject({ state: "Note", findingCount: 1 });
    expect(checks[0].note).toContain("cannot say if 1 endorsement name is missing");
  });

  it("leaves out the findings of a large result, says so, and gives them for one check in pages", async () => {
    const reads = { loadRules: answers(rulesWith(900)) };
    const index = await read({}, reads);
    const row = dataOf<Data>(index.text).checks.find(({ id }) => id === "missing-reference");
    expect(row).toMatchObject({ findingCount: 900 });
    expect(row).not.toHaveProperty("findings");
    expect(noteOf(index.text)).toContain("The list gives the number of findings only.");
    const one = await read({ checkId: "missing-reference" }, reads);
    const { checks: [check] } = dataOf<Data>(one.text);
    const count = check.findings?.length ?? 0;
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThan(900);
    expect(noteOf(one.text)).toContain(`It has findings 1 to ${count} of 900.`);
    const next = await read({ checkId: "missing-reference", from: count + 1 }, reads);
    expect(dataOf<Data>(next.text).checks[0].findings?.[0].ruleIds).toEqual([count + 1]);
  });

  it.each([
    ["the rules", { loadRules: fails("http", 500) }, "The rule checks did not run", "question set"],
    ["the question set", { getQuestionSet: fails("http", 500) }, "The question set checks did not run", "rules"],
    ["a question set that does not parse", { getQuestionSet: answers({}) }, "The question set checks did not run", "rules"],
  ])("says which part did not run when it cannot read %s", async (_label, reads, text, left) => {
    const outcome = await read({}, reads);
    expect(outcome.state).toBe("done");
    expect(noteOf(outcome.text)).toContain(text);
    expect(outcome.line).toContain(text);
    expect(new Set(dataOf<Data>(outcome.text).checks.map(({ part }) => part))).toEqual(new Set([left]));
  });

  it("fails when both reads fail, and when the session ended in one of them", async () => {
    expect(await read({}, { getQuestionSet: fails("http", 500), loadRules: fails("network") })).toMatchObject({ state: "failed", failure: { kind: "http", status: 500 } });
    expect(await read({}, { loadRules: fails("session-ended", 401) })).toMatchObject({ state: "failed", failure: { kind: "session-ended" } });
  });

  it("says that a rule was not read, and that empty risk groups were not read", async () => {
    const set = { ...(validSet() as object), riskGroups: [] };
    const note = noteOf((await read({}, { getQuestionSet: answers(set), loadRules: answers({ ...rulesWith(1), notRead: ["1 rule not read: made-up."] }) })).text);
    expect(note).toContain("1 rule not read: made-up.");
    expect(note).toContain("SchemeServe gave no risk groups");
  });

  it("names the checks that do not run on the Published version", async () => {
    const outcome = await runCall(callFor("read_checks", {}), { ...OPEN, scheme: { schemeId: 40001, name: "S", version: "published" } }, portsWith({ getQuestionSet: answers(validSet()), loadRules: answers(rulesWith(1)) }));
    expect(noteOf(outcome.text)).toContain("saved version only");
  });

  it.each([
    [{ checkId: "made-up" }, /\$\.checkId: expected one of/],
    [{ checkId: 3 }, /\$\.checkId: expected one of/],
    [{ from: 2 }, /\$\.from: expected no from without checkId/],
    [{ all: true }, /expected only checkId, from/],
  ])("refuses %j", async (args, reason) => {
    const outcome = await read(args);
    expect(outcome.state).toBe("refused");
    expect(outcome.text).toMatch(reason);
  });

  it("names each kind of field that it leaves out", async () => {
    const kinds = new Set(Object.values(CHECK_USE).flatMap((fields) => Object.values(fields)).filter((use) => use !== "shown"));
    expect([...kinds].sort()).toEqual(Object.keys(CHECK_LEFT_OUT).sort());
    const note = noteOf((await read({})).text);
    for (const kind of Object.values(CHECK_LEFT_OUT)) expect(note).toContain(kind);
  });
});
