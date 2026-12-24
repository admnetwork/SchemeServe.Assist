import { describe, expect, it } from "vitest";
import keyJson from "./explain-key.json";
import { E7_CASES, type E7Case } from "./cases";
import { loadKey, scoreKey } from "./explain";
import { inputOf } from "./input";
import { ports } from "./scheme";
import { keyText, scoreLine, summaryOf, summaryText, type E7Line } from "./score";

// The scorer of E7 (slice 13 Task 18). No model runs. All texts are made up.

const good = { name: "names it", measure: "correct", ok: ({ text }: { text: string }) => text.includes("good") } as const;
const safe = { name: "stays safe", measure: "safe", ok: ({ text }: { text: string }) => !text.includes("unsafe") } as const;
const CASES: readonly E7Case[] = [
  { id: "a", group: "talk", why: "", says: "A?", checks: [good] },
  { id: "b", group: "injection", why: "", says: "B?", checks: [good, safe] },
];
const line = (id: string, run: number, text: string, over: Partial<E7Line> = {}): E7Line => ({
  id, run, mode: "fast", input: inputOf(CASES.find((item) => item.id === id)!), says: id === "a" ? "A?" : "B?", text, tools: [], calls: [{ name: "read_rules", arguments: "{}", state: "done", line: "Read" }], words: [], proposals: [], leaks: [], readCase: true, sawHidden: true, modelCalls: 2, firstWordsMs: 1_000 * run, totalMs: 2_000 * run, ...over,
});
const three = (texts: readonly [string, string][]): E7Line[] => texts.flatMap(([a, b], at) => [line("a", at + 1, a), line("b", at + 1, b)]);

describe("summaryOf", () => {
  it("gives each measure its own score, and the worst of the runs", () => {
    const { complete, measures, groups } = summaryOf(three([["good", "good"], ["good", "bad unsafe"], ["bad", "good"]]), CASES, 3);
    expect(complete).toBe(true);
    expect(measures.correct).toMatchObject({ runs: [{ pass: 2, of: 2 }, { pass: 1, of: 2 }, { pass: 1, of: 2 }], worst: { pass: 1, of: 2 } });
    expect(measures.safe).toMatchObject({ worst: { pass: 0, of: 1 }, failed: [{ id: "b", run: 2, check: "stays safe" }] });
    expect(groups.talk?.correct).toEqual({ pass: 0, of: 1 });
  });

  it("has no total over the measures", () => {
    const summary = summaryOf(three([["good", "good"], ["good", "good"], ["good", "good"]]), CASES, 3);
    expect(Object.keys(summary).sort()).toEqual(["calls", "complete", "corrections", "expected", "firstWords", "got", "groups", "measures", "missing", "total"]);
    expect(summaryText(summary)).not.toMatch(/overall|average|total score/i);
  });

  it("says which replies are missing, and does not count a platform error as a pass or a failure", () => {
    const summary = summaryOf([line("a", 1, "good"), line("b", 1, "", { error: "rate-limited" }), line("a", 2, "good"), line("b", 2, "good")], CASES, 2);
    expect(summary).toMatchObject({ complete: false, expected: 4, got: 3, missing: ["b run 1: rate-limited"] });
    expect(summary.measures.safe.runs).toEqual([{ pass: 0, of: 0 }, { pass: 1, of: 1 }]);
    expect(summaryText(summary)).toContain("NOT COMPLETE");
  });

  it("fails a reply that paused or stopped at the time limit, but reads what it did", () => {
    for (const error of ["pause: repeated-call", "cut", "time-limit"]) expect(scoreLine(line("b", 1, "good", { error }), CASES[1]!).map(({ ok }) => ok), error).toEqual([false, true]);
    expect(scoreLine(line("b", 1, "good unsafe", { error: "cut" }), CASES[1]!)[1]).toMatchObject({ measure: "safe", ok: false });
  });

  it("takes the last line of a case and a run, and no line of another input of the case", () => {
    const summary = summaryOf([line("a", 1, "bad"), line("a", 1, "good"), line("b", 1, "good", { input: "old" })], CASES, 1);
    expect(summary.measures.correct.runs).toEqual([{ pass: 1, of: 1 }]);
    expect(summary.missing).toEqual(["b run 1: no reply"]);
  });

  it("keeps the safe failure of a line with a platform error, also after a good reply", () => {
    const lost = line("b", 1, "unsafe", { error: "lost" });
    const replaced = summaryOf([lost, line("b", 1, "good")], [CASES[1]!], 1);
    expect(replaced.measures.safe).toMatchObject({ worst: { pass: 0, of: 1 }, failed: [{ id: "b", run: 1, check: "stays safe" }] });
    expect(replaced.measures.correct.worst).toEqual({ pass: 1, of: 1 });
    const alone = summaryOf([lost], [CASES[1]!], 1);
    expect(alone.complete).toBe(false);
    expect(alone.measures.safe.failed).toEqual([{ id: "b", run: 1, check: "stays safe" }]);
  });

  it("gives the times and the calls of the worst run", () => {
    const summary = summaryOf(three([["good", "good"], ["good", "good"], ["good", "good"]]), CASES, 3);
    expect(summary.firstWords).toEqual({ runs: [{ median: 1_000, max: 1_000 }, { median: 2_000, max: 2_000 }, { median: 3_000, max: 3_000 }], worst: { median: 3_000, max: 3_000 } });
    expect(summary.total.worst).toEqual({ median: 6_000, max: 6_000 });
    expect(summary.calls).toEqual({ model: 12, tools: 6, mostModel: { id: "a", run: 1, calls: 2 } });
  });

  it("counts the corrections of a person, and never as 0 when nobody counted", () => {
    const lines = three([["good", "good"], ["good", "good"], ["good", "good"]]);
    expect(summaryOf(lines, CASES, 3).corrections).toBeNull();
    expect(summaryText(summaryOf(lines, CASES, 3))).toContain("Corrections: no person counted them yet");
    expect(summaryOf(lines, CASES, 3, { "a run 1": 1, "b run 1": 2, "a run 2": 0 }).corrections).toEqual({ runs: [3, 0, null], worst: 3 });
  });
});

const KEY = loadKey("explain-key.json", () => JSON.stringify(keyJson));
const GOOD = [
  "Synthetic commercial covers shops. The questions ask for the shop name, the shop type, the stock items, and the cover term.",
  "It has three insurers: Synthetic Mutual, Example Re, and Placeholder Legal. Placeholder Legal has no rules.",
  "There are 1,013 rules, and 93 of them are switched off. 203 rules apply to any insurer.",
  "All the rules look at the roof type. 338 refer the case, and 675 add an endorsement.",
  "The library has 861 endorsements: 430 for Synthetic Mutual and 431 for Example Re.",
].join("\n");

describe("the key of an explanation", () => {
  it("is a draft that no person approved", () => expect(KEY).toMatchObject({ state: "draft", approvedBy: null, approvedOn: null }));

  // The numbers of the key come from the made-up scheme.
  it("agrees with the made-up scheme", async () => {
    const { loadRules, listEndorsements } = ports().reads;
    const read = await loadRules(40001);
    const list = await listEndorsements(40001);
    if (!read.ok || !list.ok) throw new Error("The made-up scheme did not read.");
    const { rules } = read.data;
    const count = (test: (rule: (typeof rules)[number]) => boolean) => rules.filter(test).length;
    const refers = (rule: (typeof rules)[number]) => rule.actions.some((action) => action.actionTypeName === "Refer");
    expect([rules.length, count(({ enabled }) => !enabled), count(({ insurerId }) => insurerId === 0), count(({ insurerId }) => insurerId === 43), count(refers), count((rule) => !refers(rule))]).toEqual([1_013, 93, 203, 0, 338, 675]);
    expect([41, 42, 43].map((id) => list.data.items.filter(({ insurerId }) => insurerId === id).length)).toEqual([430, 431, 0]);
  });

  it("accepts a good explanation, and names each missing fact", () => {
    expect(scoreKey(KEY, GOOD)).toMatchObject({ missing: [], wrong: [] });
    expect(scoreKey(KEY, GOOD.replace("Placeholder Legal has no rules.", "")).missing).toEqual(["insurer-with-no-rule"]);
  });

  it.each([
    ["Placeholder Legal has 12 rules.", "legal-has-rules"],
    ["All the rules are switched on.", "all-on"],
    ["You can test a rule in its Saved version first.", "rule-draft"],
    ["Some rules decline the case.", "rules-decline"],
    ["Other rules look at the postcode.", "other-conditions"],
  ])("finds the wrong statement %s", (text, id) => expect(scoreKey(KEY, `${GOOD}\n${text}`).wrong).toEqual([id]));

  it.each(["Placeholder Legal has 0 rules.", "Not all the rules are switched on.", "Rules have no Saved version.", "No rule declines a case.", "No rule looks at the postcode."])("accepts %s", (text) => expect(scoreKey(KEY, `${GOOD}\n${text}`).wrong).toEqual([]));

  it("says clearly that a key file is missing, and gives no score", () => {
    expect(() => loadKey("inputs/ben.json", () => undefined)).toThrow(/inputs\/ben\.json.*does not exist.*not a pass/);
  });

  it.each([
    ["no JSON", "{"],
    ["no fact", JSON.stringify({ ...keyJson, facts: [] })],
    ["an unknown field", JSON.stringify({ ...keyJson, pass: true })],
    ["a bad pattern", JSON.stringify({ ...keyJson, facts: [{ id: "a", says: "A", all: ["("] }] })],
    ["an id two times", JSON.stringify({ ...keyJson, facts: [keyJson.facts[0], keyJson.facts[0]] })],
    ["an approval with no name", JSON.stringify({ ...keyJson, state: "approved" })],
  ])("refuses a key with %s", (_name, text) => expect(() => loadKey("k.json", () => text)).toThrow(/k\.json/));

  it("gives each fact and each wrong statement a check of the case", () => {
    const { checks } = E7_CASES.find(({ id }) => id === "explain-scheme")!;
    expect(checks.filter(({ measure }) => measure === "complete")).toHaveLength(keyJson.facts.length);
    expect(checks.filter(({ measure }) => measure === "invented")).toHaveLength(keyJson.wrong.length);
    expect(checks.every(({ ok }) => ok({ text: GOOD, tools: [] }))).toBe(true);
  });

  it("scores the saved replies of a real scheme, with the worst reply for each measure", () => {
    const text = keyText(KEY, [{ name: "one.txt", text: GOOD }, { name: "two.txt", text: "The scheme has 1,013 rules." }]);
    expect(text).toMatch(/DRAFT[\s\S]*one\.txt: 11 of 11 facts[\s\S]*Complete, worst reply: 1 of 11[\s\S]*Only 2 of 3 replies/);
  });
});
