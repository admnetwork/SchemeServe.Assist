import { describe, expect, it } from "vitest";
import { newColumn, newQuestion } from "../../src/domain/change/apply";
import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import type { Question, QuestionPage, QuestionSet, TableColumn } from "../../src/domain/question-set/types";
import expectedJson from "./expected-set.json";
import { PERFECT_REASONS, perfectBuild, rule, show } from "./perfect-build";
import { scoreKey, type E4KeyScore, type KeyMeasure, type SectionReason } from "./score-key";

// The key scorer with synthetic builds. No test calls a model.

const MEASURES = ["type", "options", "columns", "required", "condition", "alwaysShown", "place"] as const;

// What each measure finds wrong, by ref.
function faultsOf(score: E4KeyScore) {
  const refs = ({ failed }: KeyMeasure) => failed.map(({ ref }) => ref);
  return {
    ...(Object.fromEntries(MEASURES.map((name) => [name, refs(score[name])])) as Record<(typeof MEASURES)[number], string[]>),
    missingWithReason: score.missingWithReason.map(({ ref }) => ref),
    missingWithoutReason: score.missingWithoutReason.map(({ ref }) => ref),
    invented: score.invented.map(({ text }) => text),
    leftOut: score.leftOutByRule.map(({ state }) => state),
  };
}
const NO_FAULTS = {
  ...(Object.fromEntries(MEASURES.map((name) => [name, [] as string[]])) as Record<(typeof MEASURES)[number], string[]>),
  missingWithReason: [] as string[],
  missingWithoutReason: [] as string[],
  invented: [] as string[],
  leftOut: ["left-out"] as string[],
};

const allQuestions = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions);
function find(set: QuestionSet, ref: string): Question | TableColumn {
  const own = allQuestions(set).flatMap((question): (Question | TableColumn)[] => [question, ...question.columns]).find(({ formName }) => formName === `F${ref}`);
  if (own === undefined) throw new Error(`No question ${ref}.`);
  return own;
}
function remove(set: QuestionSet, ref: string): void {
  for (const page of set.questionPages) {
    page.questions = page.questions.filter(({ formName }) => formName !== `F${ref}`);
    for (const question of page.questions) question.columns = question.columns.filter(({ formName }) => formName !== `F${ref}`);
  }
}
function page(set: QuestionSet, id: string): QuestionPage {
  return set.questionPages.find(({ questionPageId }) => questionPageId === id)!;
}
const properties = (set: QuestionSet) => allQuestions(set).find(({ formName }) => formName === "Prop")!;
const dropTriggers = (set: QuestionSet, target: string) => {
  for (const item of set.questionPages) item.questionTriggers = item.questionTriggers.filter(({ targetQuestion }) => targetQuestion !== target);
};
const field = (formName: string, text: string, controlType: string, options: string[] = []) => ({ formName, text, controlType, required: true, options: options.map((value) => ({ key: value, value })) });

function faultsAfter(change: (set: QuestionSet) => void, reasons: SectionReason[] = PERFECT_REASONS) {
  const set = perfectBuild();
  change(set);
  return faultsOf(scoreKey(set, reasons));
}

describe("scoreKey", () => {
  it("gives a perfect build the full score", () => {
    const score = scoreKey(perfectBuild(), PERFECT_REASONS);
    expect(faultsOf(score)).toEqual(NO_FAULTS);
    expect(score.built).toEqual({ of: 62, passed: 62 });
    expect(Object.fromEntries(MEASURES.map((name) => [name, [score[name].passed, score[name].of]]))).toEqual({
      type: [62, 62],
      options: [8, 8],
      columns: [7, 7],
      // Not Q8, the two claims tables, and the two totals.
      required: [58, 58],
      condition: [13, 13],
      alwaysShown: [49, 49],
      place: [62, 62],
    });
    expect(score.requiredNotJudged).toEqual([]);
    expect(score.supported).toEqual([]);
    expect(score.matches.every(({ by }) => by === "text")).toBe(true);
  });

  it.each<[string, (set: QuestionSet) => void, Partial<typeof NO_FAULTS>]>([
    ["a missing question", (set) => remove(set, "P28"), { missingWithoutReason: ["P28"] }],
    ["a wrong type", (set) => void (find(set, "P6").controlType = "Text"), { type: ["P6"] }],
    ["a list with a third answer to a yes or no question", (set) => void find(set, "Q15").options!.push({ key: "Not known", value: "Not known" }), { type: ["Q15"] }],
    ["a missing option", (set) => void find(set, "P9").options!.splice(2, 1), { options: ["P9"] }],
    ["an option that the specification does not have", (set) => void find(set, "P3").options!.push({ key: "Castle", value: "Castle" }), { options: ["P3"] }],
    ["a prompt as an option", (set) => void find(set, "Q2").options!.unshift({ key: "- Select -", value: "- Select -" }), { options: ["Q2"] }],
    ["a missing column of the claims table", (set) => void (find(set, "CL2") as Question).columns.splice(3, 1), { columns: ["CL2: status"] }],
    ["a required question that is optional", (set) => void (find(set, "P2").required = false), { required: ["P2"] }],
    ["an optional question that is required", (set) => void (find(set, "Q9").required = true), { required: ["Q9"] }],
    ["a conditional question that is optional", (set) => void (find(set, "P14").required = false), { required: ["P14"] }],
    ["no condition", (set) => dropTriggers(set, "Prop_FP14"), { condition: ["P14"] }],
    ["a condition with another answer", (set) => void (page(set, "PageA").questionTriggers = [show("FQ3", "FQ2", "Charity")]), { condition: ["Q3"] }],
    ["a condition on another question", (set) => (dropTriggers(set, "Prop_FP14"), void page(set, "PageD").questionTriggers.push(show("Prop_FP14", "Prop_FP12", "Yes"))), { condition: ["P14"] }],
    ["one of the two cases of a condition", (set) => (dropTriggers(set, "Prop_FP11"), void page(set, "PageD").questionTriggers.push(show("Prop_FP11", "Prop_FP3", "Block of flats"))), { condition: ["P11"] }],
    ["a trigger with the name of the column only, which Core does not find", (set) => (dropTriggers(set, "Prop_FP25"), void page(set, "PageD").questionTriggers.push(show("FP25", "Prop_FP24", "Yes"))), { condition: ["P25"] }],
    ["a condition on a question that always applies", (set) => void page(set, "PageD").questionTriggers.push(show("Prop_FP26", "Prop_FP24", "Yes")), { alwaysShown: ["P26"] }],
    ["a question that does not show for a renewal", (set) => void (find(set, "D3").showOnRenewalQuote = false), { alwaysShown: ["D3"] }],
    ["a property question on a page", (set) => (remove(set, "P10"), void page(set, "PageB").questions.push(newQuestion(field("FP10", "Number of storeys", "Number")))), { place: ["P10"] }],
    ["a policy question in the property", (set) => (remove(set, "C6"), void properties(set).columns.push(newColumn(field("FC6", "Terrorism cover required?", "YesNo")))), { place: ["C6"] }],
    ["a question that the specification does not ask", (set) => void page(set, "PageB").questions.push(newQuestion(field("Pool", "Is there a swimming pool?", "YesNo"))), { invented: ["Is there a swimming pool?"] }],
    ["the same question two times", (set) => void page(set, "PageB").questions.push(newQuestion(field("Term2", "Policy term", "DropDown", ["12 months"]))), { invented: ["Policy term"] }],
  ])("lowers only its own measure for %s", (_name, change, faults) => {
    expect(faultsAfter(change)).toEqual({ ...NO_FAULTS, ...faults });
  });

  it("does not judge the required flag of a question whose condition is wrong", () => {
    const set = perfectBuild();
    dropTriggers(set, "Prop_FP14");
    const score = scoreKey(set, PERFECT_REASONS);
    expect(score.requiredNotJudged).toEqual(["P14"]);
    expect(score.required).toMatchObject({ of: 57, passed: 57 });
  });

  describe("a missing question with a reason", () => {
    const without = (set: QuestionSet) => remove(set, "P28");
    const reasons = (reason: string, state = "built"): SectionReason[] => [PERFECT_REASONS[0]!, { title: "5.3 Property Schedule", state, reason }];

    it.each([
      ["its ref", "P28 needs an expert."],
      ["its text", "The rest is built. Any history of subsidence, landslip, or heave: this needs an expert."],
    ])("counts a sentence with %s", (_name, reason) => {
      expect(faultsAfter(without, reasons(reason))).toEqual({ ...NO_FAULTS, missingWithReason: ["P28"] });
    });

    it.each([
      ["another question", "P2 needs an expert."],
      ["no question", "Some questions are not built."],
      ["a rule that uses the answer", "The referrals for flood history, subsidence history, and claims are not built."],
    ])("does not count a sentence about %s", (_name, reason) => {
      expect(faultsAfter(without, reasons(reason))).toEqual({ ...NO_FAULTS, missingWithoutReason: ["P28"] });
    });

    it("counts a sentence with the main words of the question together, and not in separate parts", () => {
      const security = (set: QuestionSet) => remove(set, "P26");
      expect(faultsAfter(security, reasons("The minimum level of security protections needs an expert."))).toEqual({ ...NO_FAULTS, missingWithReason: ["P26"] });
      expect(faultsAfter(security, reasons("The rules for security, alarms, and flood protections are not built."))).toEqual({ ...NO_FAULTS, missingWithoutReason: ["P26"] });
    });

    it("counts the reason of a section that is not built for each of its questions", () => {
      expect(faultsAfter(without, reasons("The call timed out.", "failed"))).toEqual({ ...NO_FAULTS, missingWithReason: ["P28"] });
    });
  });

  it("reports a rule that leaves out a question with no reason, and a question that the rule forbids", () => {
    expect(faultsAfter(() => undefined, [])).toEqual({ ...NO_FAULTS, leftOut: ["left-out-without-reason"] });
    const addBroker = (set: QuestionSet) => void page(set, "PageA").questions.push(newQuestion(field("Broker", "Broker name", "Text")));
    expect(faultsAfter(addBroker)).toEqual({ ...NO_FAULTS, leftOut: ["built"] });
  });

  it("does not count a question of another section as built or as invented", () => {
    const set = perfectBuild();
    page(set, "PageC").questions.push(newQuestion(field("Limit", "Property owners liability limit", "DropDown", ["GBP 5,000,000"])));
    const score = scoreKey(set, PERFECT_REASONS);
    expect(faultsOf(score)).toEqual(NO_FAULTS);
    expect(score.supported.map(({ name }) => name)).toEqual(["Limit"]);
  });
});

describe("the match of the key scorer", () => {
  it("does not depend on the order, the page titles, or the form names", () => {
    const set = JSON.parse(JSON.stringify(perfectBuild()).replace(/"F(Q|P|CL|C|D)(\d+)"/g, '"Zz$2$1"').replace(/Prop_F(Q|P|CL|C|D)(\d+)/g, "Prop_Zz$2$1")) as QuestionSet;
    set.questionPages.reverse();
    for (const item of set.questionPages) {
      item.pageTitle = "A page";
      item.questions.reverse();
      item.questionTriggers.reverse();
      for (const question of item.questions) question.columns.reverse();
    }
    expect(faultsOf(scoreKey(set, PERFECT_REASONS))).toEqual(NO_FAULTS);
  });

  it("accepts a note in brackets and other words with the same meaning", () => {
    const words: Record<string, string> = {
      Q1: "Proposer name (legal name of the insured)",
      Q10: "Policy inception date",
      P8: "What % of the roof is flat?",
      P13: "Are any building works planned or in progress?",
      P17: "How many days in a row will the property be unoccupied?",
      C7: "Is legal expenses cover required?",
      CL1: "Any claims by the proposer in the last five years?",
      CL2: "Claims history",
      D5: "Do you confirm that the sums insured are adequate?",
    };
    const change = (set: QuestionSet) => {
      for (const [ref, text] of Object.entries(words)) find(set, ref).text = text;
    };
    expect(faultsAfter(change)).toEqual(NO_FAULTS);
  });

  it("does not need the word table in the text of a table", () => {
    expect(faultsAfter((set) => void (find(set, "CL2").text = "Claims"))).toEqual(NO_FAULTS);
    // A question of another type with that text is not a claims table.
    const heading = (set: QuestionSet) => {
      remove(set, "CL2");
      page(set, "PageE").questions.push(newQuestion(field("Heading", "Claims", "TextArea")));
    };
    expect(faultsAfter(heading)).toEqual({ ...NO_FAULTS, missingWithoutReason: ["CL2"], invented: ["Claims"] });
  });

  it("never gives the policy claims table to the claims of a property, or the other way", () => {
    // The table of the property claims is gone. The policy table takes its words, and it names no property.
    const policyOnly = (set: QuestionSet) => {
      remove(set, "P30");
      find(set, "CL2").text = "Claims details";
    };
    expect(faultsAfter(policyOnly)).toEqual({ ...NO_FAULTS, missingWithoutReason: ["P30"] });
    // The policy table is gone. A text box in the property has its words.
    const propertyOnly = (set: QuestionSet) => {
      remove(set, "CL2");
      remove(set, "P30");
      dropTriggers(set, "FP30");
      properties(set).columns.push(newColumn(field("FP30", "Claims table", "TextArea")));
      page(set, "PageD").questionTriggers.push(show("Prop_FP30", "Prop_FP29", "Yes"));
    };
    expect(faultsAfter(propertyOnly)).toEqual({ ...NO_FAULTS, missingWithoutReason: ["CL2"], type: ["P30"] });
  });

  it("gives the base set and the finished scheme no error, and the base set no invented question", () => {
    expect(scoreKey(newSchemeSet(), [])).toMatchObject({ built: { of: 62, passed: 0 }, invented: [] });
    expect(scoreKey(expectedJson as unknown as QuestionSet, []).built.passed).toBeGreaterThan(40);
  });
});

describe("the condition of the key scorer", () => {
  // Other triggers that mean the same.
  it.each<[string, (set: QuestionSet) => void]>([
    ["a Hide trigger", (set) => (dropTriggers(set, "FQ3"), void page(set, "PageA").questionTriggers.push({ action: "Hide", targetQuestion: "FQ3", rules: [rule("FQ2", "limited company", "NOT_EQUAL")] }))],
    ["a Hide trigger for each other answer", (set) => (dropTriggers(set, "Prop_FP14"), void page(set, "PageD").questionTriggers.push({ action: "Hide", targetQuestion: "Prop_FP14", rules: [rule("Prop_FP13", "No")] }))],
    ["a list of answers", (set) => (dropTriggers(set, "FQ3"), void page(set, "PageA").questionTriggers.push({ action: "Show", targetQuestion: "FQ3", rules: [rule("FQ2", "Limited company", "MULTI_CONTAINS")] }))],
    ["a trigger of the page", (set) => {
      const { questions } = page(set, "PageE");
      const claims = questions.pop()!;
      page(set, "PageE").questionTriggers = [];
      set.questionPages.push({ ...structuredClone(page(set, "PageF")), questionPageId: "PageG", questions: [claims], questionTriggers: [] });
      set.pageTriggers.push({ action: "Show", pageName: "PageG", rules: [rule("FCL1", "Yes")] });
    }],
    ["a condition on the totals of the claims, which the key permits", (set) => void page(set, "PageE").questionTriggers.push(show("FCL3", "FCL1", "Yes"), show("FCL4", "FCL1", "Yes"))],
  ])("accepts %s", (_name, change) => {
    expect(faultsAfter(change)).toEqual(NO_FAULTS);
  });

  it.each<[string, (set: QuestionSet) => void, string]>([
    ["two tests that must both match", (set) => void page(set, "PageA").questionTriggers[0]!.rules.push(rule("FQ9", "x")), "It does not show when FQ2 is Limited company and FQ9 is (another answer)."],
    ["a question that is not in the set", (set) => void (page(set, "PageA").questionTriggers = [show("FQ3", "Gone", "Yes")]), "Its trigger tests Gone, which the set does not have."],
    ["a test that the scorer cannot read", (set) => void (page(set, "PageA").questionTriggers[0]!.rules[0]!.testType = "REGEX"), "The scorer cannot read a test of its trigger."],
    ["no trigger", (set) => dropTriggers(set, "FQ3"), "It has no condition."],
  ])("gives the reason for %s", (_name, change, why) => {
    const set = perfectBuild();
    change(set);
    expect(scoreKey(set, PERFECT_REASONS).condition.failed).toEqual([{ ref: "Q3", question: "Company registration number", built: "FQ3", why }]);
  });

  it("fails a condition when the question that controls it is not built", () => {
    const score = faultsAfter((set) => remove(set, "C5"));
    expect(score).toEqual({ ...NO_FAULTS, missingWithoutReason: ["C5"], condition: ["P22"] });
  });
});
