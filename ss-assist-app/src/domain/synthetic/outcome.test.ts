import { describe, expect, it } from "vitest";
import { answerIs, DECLINE, formulaIs, propertyOwnersSet, REFER, schemeRule, setup, smallSet } from "../../../test/outcome-scheme";
import { makeScenario } from "../../../test/synthetic";
import { col, q, page, rule, setOf, show, yesNo } from "../../../test/property-owners-set";
import { columnsOf, keyColumnsOf, runRuleTest } from "../rule-test/run";
import { generateAnswers } from "./answers";
import { syntheticCase } from "./case";
import { reachOutcome, type OutcomeSetup } from "./outcome";
import type { ScenarioOutcome } from "./scenario";
import type { Rule } from "../rules/types";

const control = () => {
  let ms = 0;
  let pauses = 0;
  return { now: () => ms, pause: async () => void (pauses += 1), stopped: () => false, pauses: () => pauses, pass: (more: number) => void (ms += more) };
};

const reach = (rules: Rule[], outcome: ScenarioOutcome, over: Partial<OutcomeSetup> = {}, limits = {}, seed = "seed-1") =>
  reachOutcome(setup(rules, { ...over, scenario: { ...(over.scenario ?? makeScenario()), outcome, seed } }), control(), limits);

const firedIds = (result: { test: ReturnType<typeof runRuleTest> }) => result.test.trace.filter(({ outcome }) => outcome.kind === "fired").map(({ rule }) => rule.ruleId);
const valueOf = (result: { answers: { answers: { questionName: string; value: string }[] } }, name: string) => result.answers.answers.find((answer) => answer.questionName === name)?.value;

const CLAIMS = schemeRule(1, [answerIs("ClaimsYN", "Yes"), answerIs("ClaimCount", "7", "Greater_Than")], [REFER]);
const LISTED = schemeRule(2, [answerIs("ListedYN", "Yes")], [DECLINE]);
const SUM = schemeRule(3, [formulaIs("[BuildingSum_Value] > 98765432")], [REFER]);

describe("reachOutcome", () => {
  it.each(["a", "b", "c", "d", "e"])("reaches clean, refer, decline, and a named rule with the seed %s", async (seed) => {
    const rules = [CLAIMS, LISTED, SUM];
    const clean = await reach(rules, { kind: "clean" }, {}, {}, seed);
    expect(clean).toMatchObject({ state: "reached", stop: "reached", answers: { verdict: "valid" } });
    expect(firedIds(clean)).toEqual([]);

    const refer = await reach(rules, { kind: "refer" }, {}, {}, seed);
    expect(refer).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
    expect(firedIds(refer).some((id) => id !== 2)).toBe(true);
    expect(firedIds(refer)).not.toContain(2);

    const decline = await reach(rules, { kind: "decline" }, {}, {}, seed);
    expect(decline).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
    expect(firedIds(decline)).toContain(2);

    for (const { ruleId } of rules) {
      const named = await reach(rules, { kind: "rule", ruleId }, {}, {}, seed);
      expect(named).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
      expect(firedIds(named)).toContain(ruleId);
    }
  });

  it("does not say that an answer set reaches a rule with a test value that is a formula", async () => {
    const result = await reach([schemeRule(1, [answerIs("ListedYN", "[ClaimsYN_Value]")], [DECLINE])], { kind: "decline" });
    expect(result.state).not.toBe("reached");
    expect(result.test.trace[0]!.outcome).toMatchObject({ kind: "not evaluated", reason: expect.stringMatching(/The test value is a formula/) });
  });

  it("opens a hidden question that the rule reads", async () => {
    const result = await reach([CLAIMS], { kind: "rule", ruleId: 1 });
    expect(valueOf(result, "ClaimsYN")).toBe("Yes");
    expect(Number(valueOf(result, "ClaimCount"))).toBeGreaterThan(7);

    // Only the condition on the hidden question is there, so the search must find the trigger.
    const alone = await reach([schemeRule(1, [answerIs("ClaimCount", "7", "Greater_Than")], [REFER])], { kind: "refer" }, {}, {}, "z");
    expect(alone).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
  });

  it("sets each row of a table, and the count of its rows", async () => {
    const cells = schemeRule(4, [{ type: "Get Table Column (by name)", values: { QuestionName: "Stock", ColumnName: "Value" }, operator: "Greater_Than", test: "5000000" }], [REFER]);
    expect(await reach([cells], { kind: "refer" })).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
    const count = schemeRule(5, [{ type: "Table Row Count", values: { QuestionName: "Stock" }, operator: "Greater_Than", test: "4" }], [REFER]);
    const result = await reach([count], { kind: "refer" });
    expect(result).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
    expect(result.scenario.rows?.Stock).toBe(5);
  });

  // The two conditions match different rows of a table with a key column. The person fixed each cell.
  it("names the conditions when no row of a table can match all of them", async () => {
    const set = setOf([page("Page1", [q("Start_Date", "InceptionDate", { defaultValue: "Today" }), q("Stock", "TableControl", { columns: [col("Kind", "Text", { key: true }), col("Value", "Number")] })])]);
    const fixed = { "Stock_Kind_Row#0": "Flour", "Stock_Value_Row#0": "1", "Stock_Kind_Row#1": "Salt", "Stock_Value_Row#1": "9" };
    const cell = (child: string, test: string) => ({ type: "Get Table Column (by name)", values: { QuestionName: "Stock", ColumnName: child }, test });
    const both = schemeRule(15, [cell("Kind", "Flour"), cell("Value", "9")], [REFER]);
    const result = await reach([both], { kind: "refer" }, { set, scenario: makeScenario({ fixed, rows: { Stock: 2 } }) });
    expect(result.state).toBe("not reached");
    expect(result.blockers).toEqual(both.conditions.map(({ conditionId }) => ({ kind: "condition", ruleId: 15, conditionId, state: "conflict" })));
  });

  it("changes the count of the rows and the total of a column that a formula reads", async () => {
    const rules = [schemeRule(1, [formulaIs("IF([Stock_RowCount]>3 AND [Stock_Value_Total]>5000,1,2)", "1")], [REFER])];
    const refer = await reach(rules, { kind: "refer" });
    expect(refer).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
    expect(Number(refer.scenario.rows?.Stock)).toBeGreaterThan(3);
    expect(await reach(rules, { kind: "clean" })).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
  });

  it("takes a lookup entry that the rule names", async () => {
    const shop = schemeRule(6, [{ type: "Get Multipage Child (by name)", values: { QuestionName: "MP", ColumnName: "PropertyType" }, operator: "Regular_Expression", test: "^Commercial" }], [REFER]);
    const result = await reach([shop], { kind: "refer" }, { set: propertyOwnersSet() });
    expect(result.state).toBe("reached");
    expect(valueOf(result, "MP_PropertyType_Row#0")).toMatch(/^Commercial/);
  });

  it("gives the scenario and the rule test that make the same result again", async () => {
    const given = setup([CLAIMS, LISTED, SUM], { scenario: makeScenario({ outcome: { kind: "refer" } }) });
    const first = await reachOutcome(given, control());
    const second = await reachOutcome(given, control());
    expect(second).toEqual(first);
    expect(generateAnswers(given.set, first.scenario, { lookups: given.lookups })).toEqual(first.answers);
    const read = syntheticCase(given.set, first.answers.answers, first.scenario, "Quotation");
    expect(runRuleTest(given.rules, read, { status: "Quotation", insurerId: null, insurerName: null, now: new Date("2026-12-24T00:00:00Z"), columns: () => undefined }).combined).toEqual(first.test.combined);
  });

  it("stops at the limit of tries, and names the condition that stopped it", async () => {
    // The answer cannot be both, so the second condition never holds with the first.
    const never = schemeRule(7, [answerIs("ListedYN", "Yes"), answerIs("BuildingSum", "10", "Less_Than"), answerIs("BuildingSum", "20", "Greater_Than")], [REFER]);
    const result = await reach([never], { kind: "refer" });
    expect(result.state).toBe("not reached");
    expect(result.stop).toBe("no value");
    // One of the two conditions on the sum stopped the search, and not the condition that Assist can meet.
    expect(result.blockers).toHaveLength(1);
    expect(never.conditions.slice(1).map(({ conditionId }) => conditionId)).toContain((result.blockers[0] as { conditionId: number }).conditionId);

    const limited = await reach([SUM], { kind: "refer" }, {}, { tries: 1 });
    expect(limited).toMatchObject({ state: "not reached", stop: "try limit", tries: 1 });
    expect(limited.blockers.length).toBeGreaterThan(0);
  });

  it("stops at the time limit, and when the person stops it", async () => {
    const slow = control();
    const given = setup([SUM], { scenario: makeScenario({ outcome: { kind: "refer" } }) });
    const late = await reachOutcome(given, { ...slow, pause: async () => slow.pass(60) }, { ms: 50 });
    expect(late).toMatchObject({ state: "not reached", stop: "time limit" });
    const stopped = await reachOutcome(given, { ...control(), stopped: () => true });
    expect(stopped).toMatchObject({ stop: "stopped", tries: 1 });
  });

  it("gives the control back before each try", async () => {
    const given = control();
    const result = await reachOutcome(setup([SUM], { scenario: makeScenario({ outcome: { kind: "refer" } }) }), given);
    expect(result.tries).toBeGreaterThan(1);
    expect(given.pauses()).toBeGreaterThanOrEqual(result.tries - 1);
  });

  // A value of one condition must not go to a question that only another condition reads.
  it.each([
    ["two conditions", [answerIs("AdminPassword", "synthetic-value", "Not_Equal_To"), answerIs("Notes", "^[a-z-]{6,20}$", "Regular_Expression")]],
    ["one formula", [formulaIs('[AdminPassword] <> "synthetic-value" AND [Notes] <> ""'), answerIs("Notes", "^[a-z-]{6,20}$", "Regular_Expression")]],
    ["one formula alone", [formulaIs('[AdminPassword] = "synthetic-value" OR [Notes] = "synthetic-value"')]],
  ])("does not put the value of a secret question into another question, from %s", async (_label, conditions) => {
    const set = setOf([page("Page1", [q("AdminPassword", "Text", {}), q("Notes", "Text", {})])]);
    for (let seed = 0; seed < 16; seed += 1) {
      // The person can also fix the answer of the secret question. Then the search changes the other question only.
      const scenario = makeScenario(seed % 2 === 0 ? {} : { fixed: { AdminPassword: "other" } });
      const result = await reach([schemeRule(1, conditions, [REFER])], { kind: "refer" }, { set, scenario }, { tries: 8 }, `s${seed}`);
      expect(result.answers.answers.filter(({ questionName, value }) => questionName !== "AdminPassword" && value.includes("synthetic-value"))).toEqual([]);
    }
  });

  it("does not count a set as reached when its answers are worse than before, and names both rules that oppose", async () => {
    const rules = [schemeRule(1, [answerIs("ListedYN", "Yes")], [REFER]), schemeRule(2, [answerIs("ListedYN", "No")], [REFER])];
    for (const seed of ["1-1", "1-2", "1-3"]) {
      const result = await reach(rules, { kind: "clean" }, {}, {}, seed);
      expect(result).toMatchObject({ state: "not reached", answers: { verdict: "valid" } });
      expect(result.blockers.some((blocker) => blocker.kind === "opposes" && [blocker.ruleId, blocker.otherId].sort().join() === "1,2")).toBe(true);
      expect(result.blockers.filter(({ kind }) => kind === "fired")).toEqual([]);
    }
  });

  it.each(["a", "b", "c", "d", "e", "f"])("keeps the set with the referral when each referral also declines, with the seed %s", async (seed) => {
    const result = await reach([schemeRule(1, [answerIs("ListedYN", "Yes")], [REFER]), schemeRule(2, [answerIs("ListedYN", "Yes")], [DECLINE])], { kind: "refer" }, {}, {}, seed);
    expect(result.state).toBe("not reached");
    expect(firedIds(result)).toEqual([1, 2]);
  });

  it("names both rules when the wanted rule and a decline need the same answer", async () => {
    const rules = [schemeRule(1, [answerIs("ListedYN", "Yes")], [REFER]), schemeRule(2, [answerIs("ListedYN", "Yes")], [DECLINE])];
    const result = await reach(rules, { kind: "refer" });
    expect(result.state).toBe("not reached");
    expect(result.blockers.some((blocker) => blocker.kind === "opposes" && [blocker.ruleId, blocker.otherId].sort().join() === "1,2")).toBe(true);
  });

  it("is not sure of clean and refer when Assist could not read a rule", async () => {
    const over = { unread: [{ ruleId: 77, index: 4 }, { ruleId: null, index: 5 }] };
    for (const kind of ["clean", "refer"] as const) {
      const result = await reach([SUM], { kind }, over);
      expect(result.state).toBe("not sure");
      expect(result.blockers).toEqual([{ kind: "not read", ruleId: 77, index: 4 }, { kind: "not read", ruleId: null, index: 5 }]);
    }
    expect((await reach([LISTED], { kind: "decline" }, over)).state).toBe("reached");
    expect((await reach([SUM], { kind: "rule", ruleId: 3 }, over)).state).toBe("reached");
  });

  it("gives the control back inside a plan for many rules, and stops there", async () => {
    // The clock of this test is the work: one unit for each read of the conditions of a rule.
    let work = 0;
    const counted = Array.from({ length: 60 }, (_, index) => {
      const rule = schemeRule(index + 1, [formulaIs(`[Sum${index}_Value] > 0`)], [REFER]);
      const { conditions } = rule;
      return Object.defineProperty(rule, "conditions", { enumerable: true, get: () => ((work += 1), conditions) });
    });
    let last = 0;
    let longest = 0;
    let pauses = 0;
    const paused = async () => {
      longest = Math.max(longest, work - last);
      pauses += 1;
      last = work;
    };
    const sums = setOf([page("Page1", counted.map((_, index) => q(`Sum${index}`, "Number", { required: true })))]);
    const given = setup(counted, { set: sums, scenario: makeScenario({ outcome: { kind: "clean" } }) });
    await reachOutcome(given, { now: () => work, pause: paused, stopped: () => false }, { ms: Infinity, tries: 2 });
    const whole = pauses;
    // One try reads the conditions of each rule some times, and a try cannot stop inside.
    expect(longest).toBeLessThan(60 * 8);
    // A stop at a pause inside the plan ends the search at the first try.
    work = last = pauses = 0;
    const stopped = await reachOutcome(given, { now: () => work, pause: paused, stopped: () => pauses >= 2 }, { ms: Infinity });
    expect(whole).toBeGreaterThan(2);
    expect(stopped).toMatchObject({ stop: "stopped", tries: 1 });
  });

  describe("a rule that no answer can settle", () => {
    // Assist does not evaluate the condition type Site Url.
    const SITE = schemeRule(9, [{ type: "Site Url", operator: "Contains", test: "made-up" }], [DECLINE]);

    it.each(["a", "b", "c"])("does not keep the search from the plain rules, with the seed %s", async (seed) => {
      const set = setOf([page("Page1", [q("Works", "Radio", { required: true, options: yesNo() }), q("Local", "Radio", { required: true, options: yesNo() }), q("Shop", "CheckBox"), q("Flats", "CheckBox")])]);
      const rules = [SITE, schemeRule(1, [answerIs("Works", "Yes")], [DECLINE]), schemeRule(2, [answerIs("Local", "No")], [REFER]), schemeRule(3, [answerIs("Shop", "checked")], [DECLINE]), schemeRule(4, [answerIs("Flats", "checked")], [DECLINE])];
      const result = await reach(rules, { kind: "clean" }, { set }, {}, seed);
      expect(result).toMatchObject({ state: "not sure", answers: { verdict: "valid" } });
      expect(firedIds(result)).toEqual([]);
      expect(result.blockers).toEqual([expect.objectContaining({ ruleId: 9, state: "not evaluated" })]);
    });

    it("leaves a question alone when no answer brings it into play", async () => {
      // No option has the value of the trigger, so the page never shows Version.
      const set = setOf([page("Page1", [q("Works", "Radio", { required: true, options: yesNo() }), q("Version", "Number")], [show("Version", rule("Works", "EQUAL", "String", "NEVER"))])]);
      const result = await reach([schemeRule(1, [answerIs("Version", "4", "Less_Than")], [DECLINE]), schemeRule(2, [answerIs("Works", "Yes")], [DECLINE])], { kind: "clean" }, { set });
      // An empty answer is less than 4 in the rule engine, so the rule declines each case and no set is clean.
      expect(result).toMatchObject({ state: "not reached", answers: { verdict: "valid", fixedIssues: [] } });
      expect(firedIds(result)).toEqual([1]);
      expect(result.steered).not.toContain("Version");
    });
  });

  it("fills a question that a rule orders, so that the rule is evaluated", async () => {
    const result = await reach([schemeRule(1, [answerIs("ClaimCount", "500", "Greater_Than")], [REFER])], { kind: "clean" }, {}, {}, "z");
    expect(result).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
    expect(Number(valueOf(result, "ClaimCount"))).toBeLessThanOrEqual(500);
  });

  it.each(["a", "b", "z"])("fills an optional question when a rule fires on its empty answer, with the seed %s", async (seed) => {
    const result = await reach([schemeRule(1, [answerIs("ClaimCount", "5", "Less_Than")], [REFER])], { kind: "clean" }, {}, {}, seed);
    expect(result).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
    expect(valueOf(result, "ClaimCount")).not.toBe("");
    expect(Number(valueOf(result, "ClaimCount"))).toBeGreaterThanOrEqual(5);
  });

  it("takes a table out of play when each count of its rows makes a rule fire", async () => {
    const set = setOf([page("Page1", [q("LossYN", "Radio", { required: true, options: yesNo() }), q("Losses", "TableControl", { columns: [col("Amount", "Money", { required: true })] })], [show("Losses", rule("LossYN", "EQUAL", "String", "Yes"))])]);
    for (const seed of ["a", "b", "c", "d"]) {
      const result = await reach([schemeRule(1, [formulaIs("[Losses_RowCount]>=1")], [REFER])], { kind: "clean" }, { set }, {}, seed);
      expect(result).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
      expect(valueOf(result, "LossYN")).toBe("No");
    }
  });

  it("gives the text of a contact name when a rule reads the name of the question", async () => {
    const set = setOf([page("Page1", [q("Contact", "Client.ContactName", { required: true })])]);
    const result = await reach([schemeRule(1, [answerIs("Contact", "")], [REFER])], { kind: "clean" }, { set });
    expect(result).toMatchObject({ state: "reached", answers: { verdict: "valid" } });
    expect(valueOf(result, "Contact")).toBe(["Title", "Firstname", "Surname"].map((part) => valueOf(result, `Contact_${part}`)).join(" "));
  });

  it("does not say that a set is clean when a rule that can refer is not evaluated", async () => {
    const matrix = schemeRule(8, [formulaIs("[BuildingSum_Cover] > 10")], [REFER]);
    const result = await reach([matrix], { kind: "clean" });
    expect(result.state).toBe("not sure");
    expect(result.blockers).toEqual([expect.objectContaining({ kind: "condition", ruleId: 8, state: "not evaluated" })]);
    // A rule that does something else can stay not evaluated.
    const other = schemeRule(9, [formulaIs("[BuildingSum_Cover] > 10")], [{ type: "Set Fee", values: { QuestionName: "BuildingSum" } }]);
    expect((await reach([other], { kind: "clean" })).state).toBe("reached");
  });

  it("decides an undecided rule with another condition", async () => {
    const mixed = schemeRule(8, [formulaIs("[BuildingSum_Cover] > 10"), answerIs("ListedYN", "Yes")], [REFER]);
    for (const seed of ["a", "b", "c"]) {
      const result = await reach([mixed], { kind: "clean" }, {}, {}, seed);
      expect(result.state).toBe("reached");
      expect(valueOf(result, "ListedYN")).toBe("No");
    }
  });

  it("says that a referral is not sure when a rule that can decline is not evaluated", async () => {
    const decline = schemeRule(8, [formulaIs("[BuildingSum_Cover] > 10")], [DECLINE]);
    expect((await reach([SUM, decline], { kind: "refer" })).state).toBe("not sure");
  });

  it("stops at once when no rule can give the outcome", async () => {
    expect(await reach([SUM], { kind: "decline" })).toMatchObject({ state: "not reached", stop: "no rule", tries: 1, blockers: [{ kind: "no rule" }] });
    const off = schemeRule(10, [answerIs("ListedYN", "Yes")], [REFER], { enabled: false });
    expect((await reach([off], { kind: "rule", ruleId: 10 })).blockers).toEqual([{ kind: "not in test", ruleId: 10, reason: "The rule is switched off." }]);
    expect((await reach([SUM], { kind: "rule", ruleId: 99 })).blockers).toEqual([{ kind: "not in test", ruleId: 99, reason: "No rule of the scheme has the id 99." }]);
    const renewal = schemeRule(11, [answerIs("ListedYN", "Yes")], [REFER], { caseRecordType: "Renewal" });
    expect((await reach([renewal], { kind: "rule", ruleId: 11 })).blockers).toEqual([expect.objectContaining({ kind: "not in test", ruleId: 11 })]);
  });

  it("asks for an Agent value, and uses the answer", async () => {
    const agent = schemeRule(12, [formulaIs('[Agent.Branch] = "North"')], [REFER]);
    const asked = await reach([agent], { kind: "clean" });
    expect(asked).toMatchObject({ state: "question", stop: "question" });
    expect(asked.test.questions).toEqual(["Branch"]);
    expect((await reach([agent], { kind: "clean" }, { agentAnswers: new Map([["Branch", "South"]]) })).state).toBe("reached");
  });

  it("needs an insurer when a rule of a named insurer can run", async () => {
    const named = schemeRule(13, [answerIs("ListedYN", "Yes")], [REFER], { insurerId: 5 });
    const refused = await reach([named], { kind: "refer" });
    expect(refused).toMatchObject({ state: "refused", stop: "refused" });
    expect((await reach([named], { kind: "refer" }, { insurerId: 5, insurerName: "Synthetic Mutual" })).state).toBe("reached");
  });

  it("never changes an answer that the person fixed", async () => {
    const scenario = makeScenario({ fixed: { ListedYN: "No" } });
    const result = await reach([LISTED], { kind: "decline" }, { scenario });
    expect(result.state).toBe("not reached");
    expect(valueOf(result, "ListedYN")).toBe("No");
    expect(result.steered).toEqual([]);
  });

  it("does not keep a value that the question set refuses", async () => {
    const set = setOf([page("Page1", [q("Start_Date", "InceptionDate", { defaultValue: "Today" }), q("Kind", "Radio", { required: true, options: yesNo() })])]);
    const result = await reach([schemeRule(14, [answerIs("Kind", "Maybe")], [REFER])], { kind: "refer" }, { set });
    expect(result).toMatchObject({ state: "not reached", stop: "no value", answers: { verdict: "valid" } });
  });
});

describe("the parts of a question with an email and a password", () => {
  const set = setOf([page("Page1", [q("Contact", "Client.EmailAndPassword", { required: true })])]);
  const parts = ["Email", "ConfirmEmail"].map((part) => [part] as const);

  it.each(parts)("fires a rule on the part %s", async (part) => {
    const rules = [schemeRule(1, [answerIs(`Contact_${part}`, "example", "Contains")], [DECLINE]), schemeRule(2, [answerIs(`Contact_${part}`, "", "Not_Equal_To")], [DECLINE])];
    const result = await reach(rules, { kind: "clean" }, { set });
    expect(firedIds(result)).toEqual([1, 2]);
    expect(result.state).toBe("not reached");
  });

  it.each([["Password"], ["ConfirmPassword"]])("does not evaluate a rule on the part %s, and does not say its value", async (part) => {
    const rules = [schemeRule(1, [answerIs(`Contact_${part}`, "", "Not_Equal_To")], [DECLINE]), schemeRule(2, [formulaIs(`[Contact_${part}_Value]=""`)], [REFER])];
    const result = await reach(rules, { kind: "clean" }, { set });
    expect(result.state).toBe("not sure");
    expect(result.test.trace.map(({ outcome }) => outcome.kind)).toEqual(["not evaluated", "not evaluated"]);
    const password = valueOf(result, `Contact_${part}`)!;
    expect(password).toMatch(/^.{8,}$/);
    expect(JSON.stringify([result.test, result.blockers])).not.toContain(password);
  });

  it("takes an email and a password that the person fixed", () => {
    const fixed = { Contact_Email: "a@example.com", Contact_Password: "Typed-By-A-Person-1" };
    expect(generateAnswers(set, makeScenario({ fixed }))).toMatchObject({ verdict: "valid", fixedIssues: [] });
  });
});

describe("syntheticCase", () => {
  const sent = [
    { questionName: "ClaimsYN", value: "Yes" },
    { questionName: "Stock_Value_Row#1", value: "5" },
  ];

  it("gives the answers that Core stores: the sent values, the defaults, and the counts of rows", () => {
    const set = smallSet();
    const [first] = set.questionPages;
    first!.questions.push(q("Hidden", "Text", { defaultValue: "kept" }));
    first!.questions.find(({ formName }) => formName === "Stock")!.columns[0]!.defaultValue = "No";
    const { answers, record, matrix, endorsements } = syntheticCase(set, sent, makeScenario(), "Quotation");
    const byName = Object.fromEntries(answers.map(({ questionName, value }) => [questionName, value]));
    expect(byName).toMatchObject({ ClaimsYN: "Yes", Hidden: "kept", "Stock_Value_Row#1": "5", "Stock_Kind_Row#0": "No", "Stock_Kind_Row#1": "No", Stock_RowCount: "2", Stock_DeletedRowCount: "0" });
    expect(record.values).toMatchObject({ Type: "First Premium", Status: "Quotation", InceptionDate: "2026-12-24", SchemeId: 101 });
    // No rating ran, so the matrix is not read. A new case has no endorsement.
    expect(matrix).toBeNull();
    expect(endorsements).toEqual([]);
  });

  // Core stores each cell of each row. The save turns a cell with no answer and no default into an empty text (docs/rule-engine.md).
  it("stores each cell of a row, so a condition on an empty cell fires", () => {
    const set = setOf([page("Page1", [q("Stock", "TableControl", { columns: [col("Kind", "Text", { key: true }), col("Note", "Text"), col("Use", "Text")] })])]);
    const cells = Object.entries({ "Stock_Kind_Row#0": "Flour", "Stock_Use_Row#0": "Shop", "Stock_Kind_Row#1": "Salt", "Stock_Note_Row#1": "ok", "Stock_Use_Row#1": "Home" });
    const read = syntheticCase(set, cells.map(([questionName, value]) => ({ questionName, value })), makeScenario(), "Quotation");
    expect(read.answers).toContainEqual({ questionName: "Stock_Note_Row#0", value: "" });
    const note = (test: string, operator: "Equal_To" | "Not_Equal_To") => ({ type: "Get Table Column (by name)", values: { QuestionName: "Stock", ColumnName: "Note" }, operator, test });
    const rules = [
      schemeRule(1, [note("", "Equal_To")], [REFER]),
      schemeRule(2, [note("ok", "Not_Equal_To")], [REFER]),
      // A condition by column index stops at a null value. It does not stop at an empty text, so it reads row 1.
      schemeRule(3, [{ type: "Get Table Column", values: { QuestionName: "Stock", ColumnIndex: "1" }, test: "ok" }], [REFER]),
    ];
    const { trace } = runRuleTest(rules, read, { status: "Quotation", insurerId: null, insurerName: null, now: new Date("2026-12-26T00:00:00Z"), columns: columnsOf(set), hasKeyColumn: keyColumnsOf(set) });
    expect(trace.map(({ outcome }) => outcome.kind)).toEqual(["fired", "fired", "fired"]);
  });

  // Core adds the cells of a numeric column, and a cell with no number counts as 0 (CRS:1475-1521).
  it("stores the total of each numeric column", () => {
    const totals = (answers: { questionName: string; value: string }[]) =>
      syntheticCase(smallSet(), answers, makeScenario(), "Quotation").answers.filter(({ questionName }) => questionName.endsWith("_Total"));
    expect(totals([])).toEqual([{ questionName: "Stock_Value_Total", value: "0" }]);
    expect(totals([
      { questionName: "Stock_Value_Row#0", value: "0.1" },
      { questionName: "Stock_Value_Row#1", value: "0.2" },
      { questionName: "Stock_Value_Row#2", value: "" },
    ])).toEqual([{ questionName: "Stock_Value_Total", value: "0.3" }]);
  });

  it("adds the cells of a column with no loss, and gives no total for a cell in another form", () => {
    const totalOf = (...cells: string[]) => {
      const read = syntheticCase(smallSet(), cells.map((value, row) => ({ questionName: `Stock_Value_Row#${row}`, value })), makeScenario(), "Quotation");
      return read.answers.find(({ questionName }) => questionName === "Stock_Value_Total")?.value ?? read.unread?.get("Stock_Value_Total");
    };
    expect(totalOf("0.004", "0.004")).toBe("0.008");
    expect(totalOf("9007199254740993", "0.5", "0.5")).toBe("9007199254740994");
    expect(totalOf("-1.25", "1")).toBe("-0.25");
    expect(totalOf("100", "200")).toBe("300");
    expect(totalOf("1,000", "2")).toMatch(/not a plain number/);
  });

  it("does not know the endorsements of an earlier record", () => {
    expect(syntheticCase(smallSet(), sent, makeScenario({ quoteType: "Renewal" }), "Quotation").endorsements).toBeNull();
  });
});
