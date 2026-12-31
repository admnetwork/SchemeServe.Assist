import { describe, expect, it } from "vitest";
import { answers, fails, portsWith, rulesOf } from "../../../test/chat-reads";
import { answerIs, formulaIs, REFER, schemeRule, smallSet } from "../../../test/outcome-scheme";
import { MAX_SETS, makeSets, readGenerator, requestProblem, type SetRequest } from "./make-sets";
import type { GeneratedAnswers } from "./answers";
import { blockerText, reasonsOf } from "./outcome-words";

// All names, values, and ids are made up.

const OPEN = { schemeId: 101, name: "Synthetic homes", version: "saved" } as const;
const SUM = schemeRule(3, [formulaIs("[BuildingSum_Value] > 98765432")], [REFER]);
const REQUEST: SetRequest = { outcome: { kind: "refer" }, count: 10, quoteType: "FirstPremium", status: "Quotation", insurerId: null, instructions: "", seed: "1", today: "2026-12-24" };
const control = (stopAfter = Infinity) => {
  let sets = 0;
  return { now: () => 0, pause: async () => undefined, stopped: () => sets >= stopAfter, made: () => void (sets += 1) };
};

const rules = (...list: ReturnType<typeof schemeRule>[]) => ({ ...rulesOf([]), rules: list, total: list.length });
const reads = (over = {}) => portsWith({ getQuestionSet: answers(smallSet()), loadRules: answers(rules(SUM)), ...over }).reads;

async function dataOf(over = {}) {
  const read = await readGenerator(OPEN, reads(over), () => false);
  if (!read.ok) throw new Error("The read failed.");
  return read.data;
}

describe("readGenerator", () => {
  it("reads the set, the rules, and each data lookup of the set", async () => {
    const set = smallSet();
    set.questionPages[0]!.questions[5]!.controlType = "FileLookup";
    set.questionPages[0]!.questions[5]!.fileLookup = "71";
    const rows = { dataLookupId: 71, displayName: "Made-up", columns: ["A"], rows: [["Slate"], ["- Select -"], ["Tile"]], rowCount: 3 };
    expect((await dataOf({ getQuestionSet: answers(set), getLookupRows: answers(rows) })).lookups).toEqual(new Map([["71", ["Slate", "Tile"]]]));
    // A part of a lookup is not the lookup.
    const part = await dataOf({ getQuestionSet: answers(set), getLookupRows: answers({ ...rows, rowCount: 4 }) });
    expect(part.lookups.size).toBe(0);
    expect(part.notRead).toEqual(["Assist did not read data lookup 71."]);
  });

  it("gives the failure of the set, of the rules, and of the session", async () => {
    expect(await readGenerator(OPEN, reads({ getQuestionSet: fails("http", 500) }), () => false)).toMatchObject({ ok: false, failure: { kind: "http", status: 500 } });
    expect(await readGenerator(OPEN, reads({ loadRules: fails("session-ended") }), () => false)).toMatchObject({ ok: false, failure: { kind: "session-ended" } });
  });
});

describe("makeSets", () => {
  it("makes ten different answer sets that refer", { timeout: 20_000 }, async () => {
    const data = await dataOf();
    const { sets, stopped } = await makeSets(data, OPEN, "dev", REQUEST, control());
    expect(stopped).toBe(false);
    expect(sets.map(({ number, state, answers: { verdict } }) => [number, state, verdict])).toEqual(Array.from({ length: 10 }, (_, index) => [index + 1, "reached", "valid"]));
    expect(new Set(sets.map(({ answers: made }) => JSON.stringify(made.answers))).size).toBe(10);
    // One set alone is the same set as in the list.
    const alone = await makeSets(data, OPEN, "dev", { ...REQUEST, only: 7 }, control());
    expect(alone.sets).toEqual([sets[6]]);
  });

  it("keeps the sets that are done when the person stops", async () => {
    const stop = control(2);
    const { sets, stopped } = await makeSets(await dataOf(), OPEN, "dev", REQUEST, stop, ({ sets: done }) => done.length > 0 && stop.made());
    expect(stopped).toBe(true);
    expect(sets.length).toBeGreaterThan(0);
    expect(sets.length).toBeLessThan(10);
    expect(sets.every(({ stop: reason }) => reason !== "stopped")).toBe(true);
  });

  it("is not sure when Assist could not read a rule of the scheme", async () => {
    const problems = [{ index: 4, ruleId: 77, issues: [] }];
    const data = await dataOf({ loadRules: answers({ ...rules(SUM), problems }) });
    const { sets } = await makeSets(data, OPEN, "dev", { ...REQUEST, count: 1 }, control());
    expect(sets[0]).toMatchObject({ state: "not sure", blockers: [{ kind: "not read", ruleId: 77 }] });
    expect(data.notRead.join(" ")).toContain("rule 77");
  });

  it("tests a named rule at its own status and insurer", async () => {
    const other = schemeRule(4, [answerIs("ListedYN", "Yes")], [{ type: "Set Fee" }], { caseRecordStatus: "Pending", insurerId: 41 });
    const data = await dataOf({ loadRules: answers(rules(SUM, other)) });
    const { sets } = await makeSets(data, OPEN, "dev", { ...REQUEST, count: 1, outcome: { kind: "rule", ruleId: 4 } }, control());
    expect(sets[0]).toMatchObject({ state: "reached", status: "Pending", insurerId: 41 });
  });
});

describe("requestProblem", () => {
  it("refuses a count, a rule, and a status that the generator cannot use", async () => {
    const data = await dataOf({ loadRules: answers(rules(SUM, schemeRule(5, [], [REFER], { caseRecordStatus: "Referral" }))) });
    expect(requestProblem(REQUEST, data)).toBeNull();
    for (const count of [0, MAX_SETS + 1, 1.5]) expect(requestProblem({ ...REQUEST, count }, data)).toBe("Choose a whole number of answer sets from 1 to 10.");
    expect(requestProblem({ ...REQUEST, outcome: { kind: "rule", ruleId: 77 } }, data)).toBe("The scheme has no rule 77 that Assist can read.");
    expect(requestProblem({ ...REQUEST, outcome: { kind: "rule", ruleId: 5 } }, data)).toContain("Referral");
    expect(requestProblem({ ...REQUEST, status: "referral" }, data)).toContain("Referral");
    expect(requestProblem({ ...REQUEST, seed: " " }, data)).toBe("Give a seed.");
  });
});

describe("the words", () => {
  const base: GeneratedAnswers = { verdict: "invalid", answers: [], blank: [], unfilled: [], fixedIssues: [], fixedNotes: [], failures: [], stable: true, stop: null, passes: 1, changing: [] };

  it("gives each reason of a verdict one time", () => {
    const reasons = reasonsOf({
      ...base,
      unfilled: [{ name: "Photo", required: true, reason: "file", detail: null }],
      fixedIssues: [{ name: "Roof", problem: "not-in-play", detail: null }, { name: "Roof", problem: "not-in-play", detail: null }],
      failures: [{ name: "Email", problem: "fails", rule: "email", detail: null }, { name: "Trade", problem: "not-read", rule: "lookup", detail: "Made-up detail." }],
      stable: false,
      stop: "loop",
      changing: ["Shed"],
    });
    expect(reasons.map(({ name }) => name)).toEqual(["Photo", "Roof", "Email", "Trade", "Shed"]);
    expect(reasons.find(({ name }) => name === "Trade")?.text).toContain("Assist cannot tell");
  });

  it("gives a reason when the questions did not settle and no list has a name", () => {
    expect(reasonsOf({ ...base, stable: false, stop: "loop" })).toEqual([{ name: null, text: expect.stringContaining("did not settle") }]);
  });

  it("names the condition of a blocker in words", () => {
    const [condition] = SUM.conditions;
    const line = blockerText({ kind: "condition", ruleId: 3, conditionId: condition!.conditionId, state: "false" }, [SUM], new Map());
    expect(line).toMatch(/^Rule 3: /);
    expect(line).toContain("98,765,432");
    expect(line).toContain("is false");
  });
});
