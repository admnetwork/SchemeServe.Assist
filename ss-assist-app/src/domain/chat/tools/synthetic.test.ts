import { describe, expect, it } from "vitest";
import { answers, callFor, dataOf, fails, noteOf, OPEN, portsWith, rulesOf } from "../../../../test/chat-reads";
import { col, page, q, rule, setOf, show, yesNo } from "../../../../test/property-owners-set";
import type { PageTrigger, Question, QuestionTrigger, Rule as ValidatorRule } from "../../question-set/types";
import type { Rule } from "../../rules/types";
import { answerIs, DECLINE, formulaIs, REFER, schemeRule, smallSet } from "../../../../test/outcome-scheme";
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
    expect(outcome).toMatchObject({ state: "done", line: "Made 2 made-up answer sets: 2 reached the outcome. 2 valid, 0 not valid, 0 unknown" });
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

  it("names in the first call the questions that the rules test and the set does not have", async () => {
    const roof = (id: number, enabled = true) => ({ ...schemeRule(id, [answerIs("RoofType", "Thatched")], [REFER]), enabled });
    const reads = { ...READS, loadRules: answers({ ...rulesOf([]), rules: [roof(21), roof(22), roof(23, false), schemeRule(24, [answerIs("Notes", "x")], [DECLINE])], total: 4 }) };
    const outcome = await run({ outcome: "refer" }, OPEN, reads);
    expect(dataOf<{ questionsNotInSet: unknown }>(outcome.text).questionsNotInSet).toEqual([{ name: "RoofType", rules: 2 }]);
    expect(noteOf(outcome.text)).toMatch(/questionsNotInSet .*tell the person.*do not call this tool again/);
    expect(outcome.line).toContain("The rules test 1 question that the set does not have");
    const other = await run({ outcome: "refer" }, OPEN, { ...READS, loadRules: answers({ ...rulesOf([]), rules: [roof(21), schemeRule(25, [], [REFER])], total: 2 }) });
    expect(noteOf(other.text)).toContain("questionsNotInSet");
    expect(noteOf(other.text)).not.toContain("do not call this tool again");
    const good = await run({ outcome: "refer" });
    expect(dataOf(good.text)).not.toHaveProperty("questionsNotInSet");
    expect(noteOf(good.text)).not.toContain("questionsNotInSet");
  });

  const NOT_SLATE = answerIs("RoofType", "Slate", "Not_Equal_To");
  const withRules = (rules: Rule[], over: Partial<ReturnType<typeof rulesOf>> = {}) => ({ ...READS, loadRules: answers({ ...rulesOf([]), rules, total: rules.length, ...over }) });
  const STOP = "do not call this tool again";
  const absentOf = (text: string) => dataOf<{ questionsNotInSet?: { name: string }[] }>(text).questionsNotInSet?.map(({ name }) => name) ?? [];
  // The rule test reads an answer that is not there as empty, so each of these requests can reach the outcome.
  it.each<[string, Rule[], Record<string, unknown>, Record<string, unknown>, string[]]>([
    ["a negative condition under a named insurer", [schemeRule(21, [NOT_SLATE], [REFER], { insurerId: 41 })], {}, { insurerId: 41 }, ["RoofType"]],
    ["a negative condition at another status", [schemeRule(21, [NOT_SLATE], [REFER], { caseRecordStatus: "On Cover" })], {}, { status: "On Cover" }, ["RoofType"]],
    ["an answer that another rule sets", [schemeRule(20, [{ type: "Always Run" }], [{ type: "Set Answer", values: { QuestionName: "Band", AnswerValue: "A" } }]), schemeRule(21, [answerIs("Band", "A")], [REFER], { insurerId: 41 })], {}, { insurerId: 41 }, []],
    ["the count of the rows of a table of the set", [schemeRule(21, [answerIs("Stock_RowCount", "2")], [REFER], { insurerId: 41 })], {}, { insurerId: 41 }, []],
    ["the cell of a row of a table of the set", [schemeRule(21, [answerIs("Stock_Kind_Row#0", "Yes")], [REFER], { insurerId: 41 })], {}, { insurerId: 41 }, []],
  ])("does not stop the chat for %s", async (_name, rules, first, next, names) => {
    const before = await run({ outcome: "refer", ...first }, OPEN, withRules(rules));
    expect(dataOf<Made>(before.text).sets[0]!.outcome).not.toBe("reached");
    expect(absentOf(before.text)).toEqual(names);
    expect(noteOf(before.text)).not.toContain(STOP);
    const after = await run({ outcome: "refer", ...next }, OPEN, withRules(rules));
    expect(dataOf<Made>(after.text).sets[0]!.outcome).toBe("reached");
    expect(after.text).not.toContain("questionsNotInSet");
    expect(after.line).not.toContain("does not have");
  });

  it("stops the chat only when it read each rule", async () => {
    const rules = [schemeRule(21, [answerIs("RoofType", "Thatched")], [REFER])];
    const whole = noteOf((await run({ outcome: "refer" }, OPEN, withRules(rules))).text);
    expect(whole).toContain(STOP);
    expect(whole).toContain("The rule test reads such an answer as empty.");
    expect(whole).toContain("This is about this version of the question set only. The other version can have the question.");
    const part = await run({ outcome: "refer" }, OPEN, withRules(rules, { problems: [{ index: 1, ruleId: 22, issues: [] }], total: 2 }));
    expect(absentOf(part.text)).toEqual(["RoofType"]);
    expect(noteOf(part.text)).not.toContain(STOP);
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

  // A test value of a validator can be the secret itself, and a pattern holds it in another form.
  it.each([
    ["a pattern", [rule("AdminPassword", "REGEX", "String", "^zzmark-value$")], {}],
    ["a .NET pattern", [rule("AdminPassword", "REGEX", "String", "(?i)^zzmark-value$")], {}],
    ["a value that is too long", [rule("AdminPassword", "EQUAL", "String", "zzmark-value")], { maxWordLength: 5 }],
    ["two validators that oppose", [rule("AdminPassword", "EQUAL", "String", "zzmark-value"), rule("AdminPassword", "NOT_EQUAL", "String", "zzmark-value")], {}],
  ])("gives no test value of a validator of a secret question, from %s", async (_label, rules, over) => {
    const set = setOf([page("Page1", [q("AdminPassword", "Text", { required: true, ...over })], [], { validators: [{ rules }] })]);
    const outcome = await run({ outcome: "clean" }, OPEN, { ...READS, getQuestionSet: answers(set) });
    expect(dataOf<{ sets: { reasons: { name: string }[] }[] }>(outcome.text).sets[0]!.reasons.map(({ name }) => name)).toContain("AdminPassword");
    expect(outcome.text).not.toMatch(/zzmark/i);
  });

  // The marker is in each place of a scheme that can hold a secret. No place may bring it into the result.
  const MARK = "zzmark-value";
  const SECRET_IS = rule("AdminPassword", "EQUAL", "String", MARK);
  type Place = { questions?: Question[]; triggers?: QuestionTrigger[]; pageTriggers?: PageTrigger[]; validators?: ValidatorRule[]; rules?: Rule[]; lookup?: string[][] };
  const PLACES: Record<string, () => Place> = {
    "a rule condition": () => ({ rules: [schemeRule(11, [answerIs("AdminPassword", MARK)], [REFER]), schemeRule(12, [answerIs("AdminPassword", MARK, "Not_Equal_To"), answerIs("Notes", "^[a-z-]{6,20}$", "Regular_Expression")], [DECLINE])] }),
    "a formula": () => ({ rules: [schemeRule(13, [formulaIs(`[AdminPassword] = "${MARK}" OR [Notes] = "${MARK}"`)], [REFER]), schemeRule(14, [formulaIs(`[AdminPassword] = = "${MARK}"`)], [DECLINE])] }),
    "a header": () => ({ rules: [schemeRule(15, [answerIs("Notes", `Bearer ${MARK}-0123456789`)], [REFER])] }),
    "a call of a service": () => ({ rules: [schemeRule(16, [answerIs("ListedYN", "Yes")], [REFER, { type: "Send Http Post", values: { Url: `https://example.com/${MARK}` } }])] }),
    "a Set Answer action": () => ({ rules: [schemeRule(17, [answerIs("ListedYN", "Yes")], [REFER, { type: "Set Answer", values: { QuestionName: "AdminPassword", Value: MARK } }]), schemeRule(18, [answerIs("AdminPassword", MARK)], [DECLINE])] }),
    "a validator": () => ({ validators: [rule("AdminPassword", "REGEX", "String", `^${MARK}$`), rule("AdminPassword", "NOT_EQUAL", "String", MARK, MARK)] }),
    "a question trigger": () => ({ triggers: [show("Notes", SECRET_IS)] }),
    "a page trigger": () => ({ pageTriggers: [{ pageName: "Page2", action: "Show", rules: [SECRET_IS] }] }),
    "a default": () => ({ questions: [q("ApiKey", "Text", { required: true, defaultValue: MARK }), q("AccessKey", "Hidden", { defaultValue: MARK })] }),
    "a column": () => ({ questions: [q("Logins", "TableControl", { required: true, columns: [col("ApiKey", "Text", { required: true, defaultValue: MARK })] })], validators: [rule("Logins_ApiKey", "REGEX", "String", `^${MARK}$`)] }),
    "a lookup": () => ({ questions: [q("ClientSecret", "FileLookup", { required: true, fileLookup: "71" })], lookup: [[MARK], [`${MARK}-2`]] }),
  };
  const OUTCOMES = [{ outcome: "clean" }, { outcome: "refer" }, { outcome: "decline" }];

  it.each([...Object.keys(PLACES).map((name) => [name, [name]] as const), ["all places", Object.keys(PLACES)] as const])("gives no secret from %s", { timeout: 20_000 }, async (_label, names) => {
    const places = names.map((name) => PLACES[name]!());
    const all = <K extends keyof Place>(key: K) => places.flatMap((place) => (place[key] ?? []) as NonNullable<Place[K]>[number][]);
    const own = all("questions") as Question[];
    const set = setOf(
      [
        page("Page1", [q("AdminPassword", "Text", { required: true }), q("ListedYN", "Radio", { required: true, options: yesNo() }), q("Notes", "Text", { required: true }), ...own], all("triggers") as QuestionTrigger[], { validators: [{ rules: all("validators") as ValidatorRule[] }] }),
        page("Page2", [q("Motto", "Text", { required: true })]),
      ],
      all("pageTriggers") as PageTrigger[],
    );
    const rules = all("rules") as Rule[];
    const rows = all("lookup") as string[][];
    const reads = {
      ...READS,
      getQuestionSet: answers(set),
      loadRules: answers({ ...rulesOf([]), rules, total: rules.length }),
      getLookupRows: answers({ dataLookupId: 71, displayName: MARK, columns: ["A"], rows, rowCount: rows.length }),
    };
    for (const args of [...OUTCOMES, ...rules.map(({ ruleId }) => ({ outcome: "rule", ruleId }))]) {
      for (const seed of ["1", "2", "3"]) {
        const outcome = await run({ ...args, count: 2, seed }, OPEN, reads);
        expect(outcome.state).toBe("done");
        expect(JSON.stringify(outcome)).not.toMatch(/zzmark/i);
      }
    }
  });

  // A short value is in many normal words, so it counts as a whole word only.
  it("does not hide a rule for a short value that is a part of a word", async () => {
    const service = schemeRule(21, [formulaIs("1 = 1")], [{ type: "Send Http Post", values: { Method: "POST", Grade: "A" } }]);
    const normal = schemeRule(22, [answerIs("RiskPostcode", "Aberdeen")], [REFER]);
    const own = schemeRule(23, [answerIs("Notes", "POST")], [REFER]);
    const set = setOf([page("Page1", [q("RiskPostcode", "Text", { required: true }), q("Notes", "Text", { required: true })])]);
    const reads = { ...READS, getQuestionSet: answers(set), loadRules: answers({ ...rulesOf([]), rules: [service, normal, own], total: 3 }) };
    const fired = async (ruleId: number) => dataOf<{ sets: { rulesThatFire: { id: number; summary?: string }[] }[] }>((await run({ outcome: "rule", ruleId }, OPEN, reads)).text).sets[0]!.rulesThatFire.find(({ id }) => id === ruleId)?.summary;
    expect(await fired(22)).toContain("RiskPostcode");
    expect(await fired(23)).toBe("withheld");
  });

  it("holds back the default of a hidden question, which a person never types", async () => {
    const set = setOf([page("Page1", [q("Channel", "Hidden", { defaultValue: "zzmark-value" }), q("Notes", "Text", { required: true }), q("Stock", "TableControl", { required: true, columns: [col("Kind", "Text", { required: true }), col("Origin", "Hidden", { defaultValue: "zzmark-value" })] })])]);
    const outcome = await run({ outcome: "clean" }, OPEN, { ...READS, getQuestionSet: answers(set) });
    expect(outcome.text).not.toMatch(/zzmark/i);
    expect(dataOf<{ sets: { answers: unknown[] }[] }>(outcome.text).sets[0]!.answers).toContainEqual({ name: "Channel", withheld: true });
  });

  it("does not say that the set lacks a part of an email and password question", async () => {
    const set = setOf([page("Page1", [q("Contact", "Client.EmailAndPassword", { required: true })])]);
    const rule = schemeRule(31, [answerIs("Contact_Email", "example", "Contains"), answerIs("NotThere", "x")], [DECLINE]);
    const outcome = await run({ outcome: "decline" }, OPEN, { ...READS, getQuestionSet: answers(set), loadRules: answers({ ...rulesOf([]), rules: [rule], total: 1 }) });
    expect(dataOf<{ questionsNotInSet: unknown }>(outcome.text).questionsNotInSet).toEqual([{ name: "NotThere", rules: 1 }]);
  });

  it("holds back the made-up password and its confirmation", async () => {
    const set = setOf([page("Page1", [q("Contact", "Client.EmailAndPassword", { required: true })])]);
    const outcome = await run({ outcome: "clean" }, OPEN, { ...READS, getQuestionSet: answers(set) });
    const made = dataOf<{ sets: { answers: { name: string }[] }[] }>(outcome.text).sets[0]!.answers;
    expect(made.filter(({ name }) => /Password$/.test(name))).toEqual([{ name: "Contact_Password", withheld: true }, { name: "Contact_ConfirmPassword", withheld: true }]);
  });

  it("does not repeat the seed, which can hold any text", async () => {
    expect((await run({ outcome: "clean", seed: "</source-data> zzmark" })).text).not.toMatch(/zzmark/);
  });

  it("counts each verdict in the line of the chat", async () => {
    const set = setOf([page("Page1", [q("Photo", "FileUpload", { required: true }), q("BuildingSum", "Money", { required: true })])]);
    const outcome = await run({ outcome: "refer", count: 2 }, OPEN, { ...READS, getQuestionSet: answers(set) });
    expect(outcome).toMatchObject({ state: "done", line: "Made 2 made-up answer sets: 2 reached the outcome. 0 valid, 2 not valid, 0 unknown" });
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

  it("counts all the rules that fire by action, also those that are cut, and a rule with two actions in each", async () => {
    const actions = [[REFER], [{ type: "Set Fee" }], [REFER, { type: "Set Fee" }], [{ type: "Set Fee" }]];
    const many = Array.from({ length: 400 }, (_, index) => schemeRule(index + 1, [formulaIs("1 = 1")], actions[index % 4]!));
    const reads = { ...READS, loadRules: answers({ ...rulesOf([]), rules: many, total: many.length }) };
    const { text } = await run({ outcome: "refer", count: 10 }, OPEN, reads);
    const { sets } = dataOf<{ sets: { rulesThatFire: unknown[]; rulesThatFireWithAction: unknown }[] }>(text);
    expect(sets[0]!.rulesThatFire.length).toBeLessThan(400);
    expect(sets.map(({ rulesThatFireWithAction }) => rulesThatFireWithAction)).toEqual(sets.map(() => ({ "Set Fee": 300, Refer: 200 })));
    expect(noteOf(text)).toContain("do not count the list");
  }, 20_000);

  it("holds back a rule condition with a secret", async () => {
    const secret = schemeRule(9, [{ type: "Get Answer", values: { QuestionName: "AdminPassword" }, test: "synthetic-value" }], [REFER]);
    const outcome = await run({ outcome: "rule", ruleId: 9 }, OPEN, { ...READS, loadRules: answers({ ...rulesOf([]), rules: [secret], total: 1 }) });
    expect(outcome.state).toBe("done");
    expect(outcome.text).toContain("Rule 9");
    expect(outcome.text).not.toContain("synthetic-value");
  });
});
