import { describe, expect, it } from "vitest";
import { answers, callFor, dataOf, fails, noteOf, OPEN, portsWith, rulesOf } from "../../../../test/chat-reads";
import { page, q, setOf } from "../../../../test/property-owners-set";
import { answerIs, formulaIs, REFER, schemeRule, smallSet } from "../../../../test/outcome-scheme";
import { makeSets, readGenerator } from "../../synthetic/make-sets";
import { PAGE_CHARS } from "../index-text";
import { runCall } from "../registry";
import type { ChatReads, ChatState } from "../tool";

// The tool that makes answer sets (slice 13 Task 37). All names and values are made up.

const NAME = "make_answer_sets";
const SUM = schemeRule(3, [formulaIs("[BuildingSum_Value] > 98765432")], [REFER]);
const OPEN_RULE = schemeRule(8, [formulaIs("[BuildingSum_Cover] > 10")], [{ type: "Set Fee" }]);
const READS: Partial<ChatReads> = { getQuestionSet: answers(smallSet()), loadRules: answers({ ...rulesOf([]), rules: [SUM, OPEN_RULE], total: 2 }) };
const run = (args: unknown, state: ChatState = OPEN, reads = READS) => runCall(callFor(NAME, args), state, portsWith(reads));

type Made = { sets: { number: number; outcome: string; verdict: string; answerCount: number; answers?: { name: string; value: string }[]; rulesThatFire: { id: number }[]; rulesNotEvaluated: { id: number }[] }[] };

describe("make_answer_sets", () => {
  it("gives the same result as the panel", async () => {
    const outcome = await run({ outcome: "refer", count: 2, seed: "5" });
    expect(outcome).toMatchObject({ state: "done", line: "Made 2 made-up answer sets: 2 reached the outcome" });
    const { sets } = dataOf<Made>(outcome.text);
    const ports = portsWith(READS);
    const read = await readGenerator(OPEN.scheme!, ports.reads, () => false);
    if (!read.ok) throw new Error("The read failed.");
    const panel = await makeSets(read.data, OPEN.scheme!, "dev", { outcome: { kind: "refer" }, count: 2, quoteType: "FirstPremium", status: "Quotation", insurerId: null, instructions: "", seed: "5", today: ports.work.today() }, ports.work);
    expect(sets.map(({ answers: made }) => made)).toEqual(panel.sets.map(({ answers: made }) => made.answers.map(({ questionName, value }) => ({ name: questionName, value }))));
    expect(sets[0]).toMatchObject({ outcome: "reached", verdict: "valid", rulesThatFire: [{ id: 3 }], rulesNotEvaluated: [{ id: 8 }] });
  });

  it("says that the data is made up, and that nothing was written", async () => {
    const outcome = await run({ outcome: "clean" });
    expect(noteOf(outcome.text)).toContain("made up");
    expect(noteOf(outcome.text)).toContain("Nothing was written");
    expect(noteOf(outcome.text)).toContain("not a platform run");
  });

  it("gives counts for a long list, and one set by its number", { timeout: 20_000 }, async () => {
    const set = smallSet();
    const [first] = set.questionPages;
    const notes = first!.questions.find(({ formName }) => formName === "Notes")!;
    for (let index = 0; index < 150; index += 1) first!.questions.push({ ...notes, formName: `Extra${index}`, required: true });
    const reads = { ...READS, getQuestionSet: answers(set) };
    const all = await run({ outcome: "refer", count: 10 }, OPEN, reads);
    const { sets } = dataOf<Made>(all.text);
    expect(sets).toHaveLength(10);
    expect(sets.every(({ answers: made, answerCount }) => made === undefined && answerCount > 150)).toBe(true);
    expect(noteOf(all.text)).toContain("count of the answers only");
    const one = dataOf<Made>((await run({ outcome: "refer", count: 10, set: 4 }, OPEN, reads)).text).sets;
    expect(one).toHaveLength(1);
    expect(one[0]!.number).toBe(4);
    expect(one[0]!.answers!.length).toBe(one[0]!.answerCount);
  });

  it.each([
    [{}],
    [{ outcome: "refers" }],
    [{ outcome: "rule" }],
    [{ outcome: "clean", ruleId: 3 }],
    [{ outcome: "clean", count: 11 }],
    [{ outcome: "clean", count: 2, set: 3 }],
    [{ outcome: "clean", seed: 5 }],
    [{ outcome: "clean", quoteType: "MTA" }],
    [{ outcome: "clean", extra: true }],
  ])("refuses the arguments %j", async (args) => {
    expect(await run(args)).toMatchObject({ state: "refused", line: `Refused the arguments of ${NAME}` });
  });

  it("refuses a rule that the scheme does not have", async () => {
    expect(await run({ outcome: "rule", ruleId: 99 })).toMatchObject({ state: "refused" });
  });

  it("obeys the switch of the scheme", async () => {
    expect(await run({ outcome: "clean" }, { ...OPEN, shares: { scheme: 0, case: 0, submission: 0 } })).toMatchObject({ state: "refused", line: 'The chat asked for the open scheme. "Open scheme" is off.' });
  });

  it("gives the failure of a read", async () => {
    expect(await run({ outcome: "clean" }, OPEN, { ...READS, loadRules: fails("session-ended") })).toMatchObject({ state: "failed", failure: { kind: "session-ended" } });
  });

  it("holds back each answer and text that has the value of a withheld condition", async () => {
    const secret = schemeRule(9, [answerIs("AdminPassword", "synthetic-value", "Not_Equal_To"), answerIs("Notes", "^[a-z-]{6,20}$", "Regular_Expression")], [REFER]);
    const set = setOf([page("Page1", [q("AdminPassword", "Text", {}), q("Notes", "Text", { required: true }), q("Motto", "Text", { required: true, options: [] , defaultValue: "synthetic-value" })])]);
    const reads = { ...READS, getQuestionSet: answers(set), loadRules: answers({ ...rulesOf([]), rules: [secret], total: 1 }) };
    for (const seed of ["1", "2", "3"]) {
      const outcome = await run({ outcome: "refer", count: 5, seed }, OPEN, reads);
      expect(outcome.state).toBe("done");
      expect(outcome.text).not.toContain("synthetic-value");
    }
  });

  it("cuts the lists of rules, and says how many it shows", async () => {
    const many = Array.from({ length: 400 }, (_, index) => schemeRule(index + 1, [formulaIs(index % 2 === 0 ? "[BuildingSum_Cover] > 10" : "1 = 1")], [{ type: "Set Fee" }]));
    const reads = { ...READS, loadRules: answers({ ...rulesOf([]), rules: many, total: many.length }) };
    for (const args of [{ outcome: "clean", count: 10 }, { outcome: "clean", count: 10, set: 3 }]) {
      const { text } = await run(args, OPEN, reads);
      expect(text.length).toBeLessThan(PAGE_CHARS + 6_000);
      const [first] = dataOf<{ sets: { rulesThatFire: unknown[]; rulesThatFireShown: string; rulesNotEvaluatedShown: string }[] }>(text).sets;
      expect(first!.rulesThatFireShown).toBe(`${first!.rulesThatFire.length} of 200`);
      expect(first!.rulesNotEvaluatedShown).toMatch(/^\d+ of 200$/);
    }
  }, 20_000);

  it("holds back a rule condition with a secret", async () => {
    const secret = schemeRule(9, [{ type: "Get Answer", values: { QuestionName: "AdminPassword" }, test: "synthetic-value" }], [REFER]);
    const outcome = await run({ outcome: "rule", ruleId: 9 }, OPEN, { ...READS, loadRules: answers({ ...rulesOf([]), rules: [secret], total: 1 }) });
    expect(outcome.state).toBe("done");
    expect(outcome.text).toContain("Rule 9");
    expect(outcome.text).not.toContain("synthetic-value");
  });
});
