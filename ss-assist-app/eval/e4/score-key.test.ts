import { describe, expect, it } from "vitest";
import { newColumn, newQuestion } from "../../src/domain/change/apply";
import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import type { Question, QuestionPage, QuestionSet, Rule, TableColumn } from "../../src/domain/question-set/types";
import { ANSWER_KEY } from "./answer-key";
import expectedJson from "./expected-set.json";
import { PERFECT_REASONS, perfectBuild, rule, show } from "./perfect-build";
import { scoreKey, type E4KeyScore, type KeyMeasure, type SectionReason } from "./score-key";

// The key scorer with synthetic builds. No test calls a model.

const CL2_COLUMNS = ["date", "type", "amount paid", "amount outstanding", "status", "description", "remedial action"].map((name) => `CL2: ${name}`);
const MEASURES = ["type", "options", "columns", "required", "condition", "alwaysShown", "place"] as const;

// What each measure finds wrong, by ref.
function faultsOf(score: E4KeyScore) {
  const refs = ({ failed }: KeyMeasure) => failed.map(({ ref }) => ref);
  return {
    ...(Object.fromEntries(MEASURES.map((name) => [name, refs(score[name])])) as Record<(typeof MEASURES)[number], string[]>),
    missingWithReason: score.missingWithReason.map(({ ref }) => ref),
    missingWithoutReason: score.missingWithoutReason.map(({ ref }) => ref),
    toCheck: score.toCheck.map(({ ref }) => ref),
    notJudged: [...new Set(MEASURES.flatMap((name) => score[name].notJudged.map(({ ref }) => ref)))],
    invented: score.invented.map(({ text }) => text),
    supported: score.supported.map(({ text }) => text),
  };
}
const NO_FAULTS = {
  ...(Object.fromEntries(MEASURES.map((name) => [name, [] as string[]])) as Record<(typeof MEASURES)[number], string[]>),
  missingWithReason: [] as string[],
  missingWithoutReason: [] as string[],
  toCheck: [] as string[],
  notJudged: [] as string[],
  invented: [] as string[],
  supported: [] as string[],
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
const add = (set: QuestionSet, id: string, ...fields: Parameters<typeof newQuestion>[0][]) => void page(set, id).questions.push(...fields.map((item) => newQuestion(item)));
const reword = (words: Record<string, string>) => (set: QuestionSet) => {
  for (const [ref, text] of Object.entries(words)) find(set, ref).text = text;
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
    expect(score.built).toEqual({ of: 63, passed: 63 });
    expect(Object.fromEntries(MEASURES.map((name) => [name, [score[name].passed, score[name].of]]))).toEqual({
      type: [63, 63],
      options: [8, 8],
      // The 7 columns of CL2, and one of date, type, and amount for P30.
      columns: [8, 8],
      // Not the two claims tables, and the two totals.
      required: [59, 59],
      condition: [13, 13],
      alwaysShown: [50, 50],
      place: [63, 63],
    });
    expect(score.propertyClaimsColumns).toEqual(["Property", "Date of the loss", "What happened"]);
    expect(score.otherLabels).toEqual([]);
    expect(score.matches.every(({ by }) => by === "text")).toBe(true);
  });

  it.each<[string, (set: QuestionSet) => void, Partial<typeof NO_FAULTS>]>([
    ["a missing question", (set) => remove(set, "P28"), { missingWithoutReason: ["P28"], notJudged: ["P28"] }],
    ["a wrong type", (set) => void (find(set, "P6").controlType = "Text"), { type: ["P6"] }],
    ["a list with a third answer to a yes or no question", (set) => void find(set, "Q15").options!.push({ key: "Not known", value: "Not known" }), { type: ["Q15"] }],
    ["a missing option", (set) => void find(set, "P9").options!.splice(2, 1), { options: ["P9"] }],
    ["an option that the specification does not have", (set) => void find(set, "P3").options!.push({ key: "Castle", value: "Castle" }), { options: ["P3"] }],
    ["a prompt as an option", (set) => void find(set, "Q2").options!.unshift({ key: "- Select -", value: "- Select -" }), { options: ["Q2"] }],
    ["a missing column of the claims table", (set) => void (find(set, "CL2") as Question).columns.splice(3, 1), { columns: ["CL2: status"] }],
    ["a required question that is optional", (set) => void (find(set, "P2").required = false), { required: ["P2"] }],
    ["an optional question that is required", (set) => void (find(set, "Q9").required = true), { required: ["Q9"] }],
    ["a conditional question that is optional", (set) => void (find(set, "P14").required = false), { required: ["P14"] }],
    ["no condition", (set) => dropTriggers(set, "Prop_FP14"), { condition: ["P14"], notJudged: ["P14"] }],
    ["a condition with another answer", (set) => void (page(set, "PageA").questionTriggers = [show("FQ3", "FQ2", "Charity")]), { condition: ["Q3"], notJudged: ["Q3"] }],
    ["a condition on another question", (set) => (dropTriggers(set, "Prop_FP14"), void page(set, "PageD").questionTriggers.push(show("Prop_FP14", "Prop_FP12", "Yes"))), { condition: ["P14"], notJudged: ["P14"] }],
    ["one of the two cases of a condition", (set) => (dropTriggers(set, "Prop_FP11"), void page(set, "PageD").questionTriggers.push(show("Prop_FP11", "Prop_FP3", "Block of flats"))), { condition: ["P11"], notJudged: ["P11"] }],
    ["a trigger with the name of the column only, which Core does not find", (set) => (dropTriggers(set, "Prop_FP25"), void page(set, "PageD").questionTriggers.push(show("FP25", "Prop_FP24", "Yes"))), { condition: ["P25"], notJudged: ["P25"] }],
    ["a condition on a question that always applies", (set) => void page(set, "PageD").questionTriggers.push(show("Prop_FP26", "Prop_FP24", "Yes")), { alwaysShown: ["P26"] }],
    ["a question that does not show for a renewal", (set) => void (find(set, "D3").showOnRenewalQuote = false), { alwaysShown: ["D3"] }],
    ["a property question on a page", (set) => (remove(set, "P10"), void page(set, "PageB").questions.push(newQuestion(field("FP10", "Number of storeys", "Number")))), { place: ["P10"] }],
    ["a policy question in the property", (set) => (remove(set, "C6"), void properties(set).columns.push(newColumn(field("FC6", "Terrorism cover required?", "YesNo")))), { place: ["C6"] }],
    ["a question that the specification does not ask", (set) => void page(set, "PageB").questions.push(newQuestion(field("Pool", "Is there a swimming pool?", "YesNo"))), { invented: ["Is there a swimming pool?"] }],
    ["the same question two times", (set) => void page(set, "PageB").questions.push(newQuestion(field("Term2", "Policy term", "DropDown", ["12 months"]))), { invented: ["Policy term"] }],
  ])("lowers only its own measure for %s", (_name, change, faults) => {
    expect(faultsAfter(change)).toEqual({ ...NO_FAULTS, ...faults });
  });

  it("does not count the required flag of a question whose condition is wrong", () => {
    const set = perfectBuild();
    dropTriggers(set, "Prop_FP14");
    expect(scoreKey(set, PERFECT_REASONS).required).toEqual({ of: 59, passed: 58, failed: [], notJudged: [{ ref: "P14", why: "The condition is wrong." }] });
  });

  it("keeps the totals of the key for a small build, and names what it does not judge", () => {
    const set = perfectBuild();
    set.questionPages = set.questionPages.filter(({ questionPageId }) => !["PageA", "PageC", "PageD", "PageE", "PageF"].includes(questionPageId ?? ""));
    const score = scoreKey(set, PERFECT_REASONS);
    expect(score.built).toEqual({ of: 63, passed: 6 });
    expect(Object.fromEntries(MEASURES.map((name) => [name, [score[name].passed, score[name].of]]))).toEqual({
      type: [6, 63],
      options: [1, 8],
      columns: [0, 8],
      required: [6, 59],
      condition: [0, 13],
      alwaysShown: [6, 50],
      place: [6, 63],
    });
    for (const name of MEASURES) expect(score[name].passed + score[name].failed.length + score[name].notJudged.length, name).toBe(score[name].of);
    expect(score.type.notJudged).toContainEqual({ ref: "Q1", why: "It is missing." });
  });

  describe("a missing question", () => {
    const without = (set: QuestionSet) => remove(set, "P28");
    const reasons = (reason: string, state = "built", title = "5.3 Property Schedule"): SectionReason[] => [PERFECT_REASONS[0]!, { title, state, reason }];
    const statements = (change: (set: QuestionSet) => void, sections: SectionReason[]) => {
      const set = perfectBuild();
      change(set);
      const { built, missingWithReason, missingWithoutReason } = scoreKey(set, sections);
      return { built: built.passed, said: missingWithReason.map(({ statement }) => statement), unsaid: missingWithoutReason.map(({ ref }) => ref) };
    };

    it.each([
      ["with its ref", "P28 needs an expert.", "built", "P28 needs an expert."],
      ["with its text", "The rest is built. Any history of subsidence, landslip, or heave: this needs an expert.", "built", "Any history of subsidence, landslip, or heave: this needs an expert."],
      ["of a section that is not built", "The call timed out.", "failed", "The call timed out."],
    ])("shows the sentence %s, and does not count the question as built", (_name, reason, state, statement) => {
      expect(statements(without, reasons(reason, state))).toEqual({ built: 62, said: [statement], unsaid: [] });
    });

    it.each([
      ["another question", "P2 needs an expert.", "built"],
      ["no question", "Some questions are not built.", "built"],
      ["the main words only", "The history of subsidence is not clear.", "built"],
      ["a referral of the question", "The referral triggers on a Yes to P27 and P28 are rules that these ops cannot build.", "built"],
      ["nothing, for a section that is not built", " ", "not-built"],
    ])("shows no sentence about %s", (_name, reason, state) => {
      expect(statements(without, reasons(reason, state))).toEqual({ built: 62, said: [], unsaid: ["P28"] });
    });

    it.each([
      ["C6", "The referral of terrorism cover unless a pre-agreed facility exists (C6) is a referral rule."],
      ["C3", "The standard GBP 5,000,000 limit for property owners liability (C3) states a fixed limit."],
    ])("shows no sentence about the rule or the limit of %s", (ref, reason) => {
      expect(statements((set) => remove(set, ref), reasons(reason, "built", "5.4 Cover Selection"))).toEqual({ built: 62, said: [], unsaid: [ref] });
    });
  });

  it("counts the broker name as missing, also when the build gives a reason", () => {
    const reason = "Broker name (Q8): SchemeServe knows the broker from the sign-in.";
    expect(faultsAfter((set) => remove(set, "Q8"), [{ title: "5.1 Proposer and Broker Details", state: "built", reason }])).toEqual({ ...NO_FAULTS, missingWithReason: ["Q8"], notJudged: ["Q8"] });
  });

  it.each(["C1", "C2", "C5", "C8"])("counts the cover %s of the policy as the wrong place, and nothing more", (ref) => {
    const move = (set: QuestionSet) => {
      const text = find(set, ref).text!;
      const target = { C1: "P20", C2: "P21", C5: "P22" }[ref];
      remove(set, ref);
      add(set, "PageC", field(`F${ref}`, text, "YesNo"));
      if (target === undefined) return;
      dropTriggers(set, `Prop_F${target}`);
      page(set, "PageD").questionTriggers.push(show(`Prop_F${target}`, `F${ref}`, "Yes"));
    };
    expect(faultsAfter(move)).toEqual({ ...NO_FAULTS, place: [ref] });
  });

  describe("a question that is not in section 5", () => {
    it.each([
      ["Property owners liability limit", "DropDown"],
      ["How many employees do you have?", "Number"],
      ["Which country is the property in?", "DropDown"],
      ["Is the property awaiting demolition?", "YesNo"],
      ["Is any property used as a nightclub?", "YesNo"],
    ])("is supported by another section: %s", (text, type) => {
      expect(faultsAfter((set) => add(set, "PageC", field("New", text, type, type === "DropDown" ? ["One"] : [])))).toEqual({ ...NO_FAULTS, supported: [text] });
    });

    it.each(["Country of birth of the proposer", "Chemical toilet hire required?", "Holiday plan of the management", "Employers liability certificate number"])("is invented: %s", (text) => {
      expect(faultsAfter((set) => add(set, "PageC", field("New", text, "Text")))).toEqual({ ...NO_FAULTS, invented: [text] });
    });

    it("is invented when it asks a requirement a second time, and the report says which one", () => {
      const set = perfectBuild();
      add(set, "PageB", field("Again", "Employers liability required?", "YesNo"));
      const score = scoreKey(set, PERFECT_REASONS);
      expect(faultsOf(score)).toEqual({ ...NO_FAULTS, invented: ["Employers liability required?"] });
      expect(score.invented[0]!.copyOf).toBe("C4");
    });
  });

  it("fails a property claims table with none of date, type, and amount, and lists its columns", () => {
    const set = perfectBuild();
    (find(set, "P30") as Question).columns = [newColumn(field("Where", "Property", "Text")), newColumn(field("Pool", "Is there a swimming pool?", "YesNo"))];
    const score = scoreKey(set, PERFECT_REASONS);
    expect(faultsOf(score)).toEqual({ ...NO_FAULTS, columns: ["P30: date, type, or amount"] });
    expect(score.propertyClaimsColumns).toEqual(["Property", "Is there a swimming pool?"]);
  });

  describe("the options that SchemeServe gets as the answer", () => {
    const optionsOf = (ref: string, change: (options: { key: string; value: string }[]) => void) => (set: QuestionSet) => change(find(set, ref).options as { key: string; value: string }[]);

    it("fails a list whose answers are not the options", () => {
      expect(faultsAfter(optionsOf("P9", (options) => void (options[1]!.value = "2")))).toEqual({ ...NO_FAULTS, options: ["P9"] });
    });

    it("passes a label with other words than the answer, and lists it for a person", () => {
      const set = perfectBuild();
      optionsOf("P9", (options) => void (options[0]!.key = "NotListed"))(set);
      const score = scoreKey(set, PERFECT_REASONS);
      expect(faultsOf(score)).toEqual(NO_FAULTS);
      expect(score.otherLabels).toEqual([{ ref: "P9", built: "Prop_FP9", labels: ["NotListed (answer Not listed)"] }]);
    });

    it("fails labels that show another option than the answer", () => {
      expect(faultsAfter(optionsOf("Q15", ([yes, no]) => ([yes!.key, no!.key] = ["No", "Yes"])))).toEqual({ ...NO_FAULTS, type: ["Q15"] });
      expect(faultsAfter(optionsOf("P9", (options) => ([options[1]!.key, options[3]!.key] = ["Grade I", "Grade II"])))).toEqual({ ...NO_FAULTS, options: ["P9"] });
    });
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

  it("counts the text of the specification with other case, punctuation, and the note of its row in brackets", () => {
    const words = { Q1: "proposer name (Legal name of the insured)", P8: "% of flat roof", P27: "Any history of flood at the premises, or within 250 metres" };
    expect(faultsAfter(reword(words))).toEqual({ ...NO_FAULTS, toCheck: ["P8"] });
  });

  // The words can hide another meaning, so a person reads each of them.
  it.each<[string, string, string]>([
    ["the opposite", "P12", "Is the property not in a good state of repair?"],
    ["the opposite", "D2", "The properties are not in a good state of repair."],
    ["the opposite", "D5", "The sums insured are not adequate."],
    ["the opposite", "P26", "Are minimum security protections missing?"],
    ["the opposite", "C1", "Buildings cover not required?"],
    ["the opposite in brackets", "P12", "Is the property in a good state of repair? (answer No if it is)"],
    ["another cover in brackets", "C6", "Terrorism cover required? (Legal expenses cover, not terrorism)"],
    ["another alarm", "P24", "Is there a fire alarm?"],
    ["another period", "P29", "Any claims or losses at this property in the last 3 years?"],
    ["another period", "CL1", "Has the proposer had any claims in the last 1 year?"],
    ["another period", "P18", "Is the property inspected at least every 30 days while unoccupied?"],
    ["a part of the question", "Q13", "Has the proposer had a CCJ?"],
    ["ordinary words", "Q3", "Companies House number"],
    ["ordinary words", "C2", "Do you require contents insurance?"],
    ["ordinary words", "C3", "Do you need property owners liability?"],
    ["ordinary words", "C6", "Do you want terrorism insurance?"],
    ["ordinary words", "C7", "Do you want legal expenses insurance?"],
    ["ordinary words", "Q10", "Policy inception date"],
    ["ordinary words", "D5", "Do you confirm that the sums insured are adequate?"],
  ])("gives %s to a person to check, and does not count it as built: %s %s", (_name, ref, text) => {
    const set = perfectBuild();
    reword({ [ref]: text })(set);
    const score = scoreKey(set, PERFECT_REASONS);
    // One unclear wording does not fail another measure, or the condition of another question.
    expect(faultsOf(score)).toEqual({ ...NO_FAULTS, toCheck: [ref] });
    expect(score.built).toEqual({ of: 63, passed: 62 });
    expect(score.toCheck[0]).toMatchObject({ ref, expected: ANSWER_KEY.find((item) => item.ref === ref)!.text, built: expect.stringContaining(`F${ref}`), text });
  });

  it("counts a wording that the expert accepts", () => {
    const item = ANSWER_KEY.find(({ ref }) => ref === "C6")!;
    item.accepted = ["Do you want terrorism insurance?"];
    try {
      expect(faultsAfter(reword({ C6: "Do you want terrorism insurance?" }))).toEqual(NO_FAULTS);
      const set = perfectBuild();
      reword({ C6: "Do you want terrorism insurance?" })(set);
      expect(scoreKey(set, PERFECT_REASONS).matches.filter(({ by }) => by !== "text").map(({ ref, by }) => [ref, by])).toEqual([["C6", "accepted"]]);
    } finally {
      delete item.accepted;
    }
  });

  it.each([
    ["Q10", "Policy start date"],
    ["CL2", "Claims"],
    ["CL3", "Total incurred claims in the last 5 years"],
    ["CL4", "Number of claims in the last 5 years"],
  ])("counts the wording of %s that Nic accepted on 2026-12-24", (ref, text) => {
    expect(faultsAfter(reword({ [ref]: text }))).toEqual(NO_FAULTS);
  });

  it("uses a question with an unclear wording as the control of a condition", () => {
    expect(faultsAfter(reword({ P13: "Are any building works planned or in progress?" }))).toEqual({ ...NO_FAULTS, toCheck: ["P13"] });
  });

  it("finds a table that has no word table in its text", () => {
    expect(faultsAfter(reword({ CL2: "Claims so far" }))).toEqual({ ...NO_FAULTS, toCheck: ["CL2"] });
    // A question of another type with that text is not a claims table.
    const heading = (set: QuestionSet) => {
      remove(set, "CL2");
      add(set, "PageE", field("Heading", "Claims so far", "TextArea"));
    };
    expect(faultsAfter(heading)).toEqual({ ...NO_FAULTS, missingWithoutReason: ["CL2"], notJudged: ["CL2", ...CL2_COLUMNS], invented: ["Claims so far"] });
  });

  it("gives each claims table to its requirement when a different pair has more words in common", () => {
    expect(faultsAfter(reword({ P30: "Property claims", CL2: "Proposer claims" }))).toEqual({ ...NO_FAULTS, toCheck: ["P30", "CL2"] });
  });

  it("never gives the policy claims table to the claims of a property, or the other way", () => {
    // The table of the property claims is gone. The policy table takes its words, and it names no property.
    const policyOnly = (set: QuestionSet) => {
      remove(set, "P30");
      find(set, "CL2").text = "Claims details";
    };
    expect(faultsAfter(policyOnly)).toEqual({ ...NO_FAULTS, missingWithoutReason: ["P30"], toCheck: ["CL2"], notJudged: ["P30", "P30: date, type, or amount"] });
    // The policy table is gone. A text box in the property has its words. That is a right form of the property claims.
    const propertyOnly = (set: QuestionSet) => {
      remove(set, "CL2");
      remove(set, "P30");
      dropTriggers(set, "FP30");
      properties(set).columns.push(newColumn(field("FP30", "Claims table", "TextArea")));
      page(set, "PageD").questionTriggers.push(show("Prop_FP30", "Prop_FP29", "Yes"));
    };
    expect(faultsAfter(propertyOnly)).toEqual({ ...NO_FAULTS, missingWithoutReason: ["CL2"], toCheck: ["P30"], notJudged: ["CL2", ...CL2_COLUMNS] });
  });

  it("gives the base set and the finished scheme no error, and the base set no invented question", () => {
    expect(scoreKey(newSchemeSet(), [])).toMatchObject({ built: { of: 63, passed: 0 }, invented: [] });
    expect(scoreKey(expectedJson as unknown as QuestionSet, []).built.passed).toBeGreaterThan(40);
  });
});

// The policy claims table on a page of its own, with one page trigger for each rule.
function claimsPage(set: QuestionSet, ...rules: Rule[]): void {
  const claims = page(set, "PageE").questions.pop()!;
  page(set, "PageE").questionTriggers = [];
  set.questionPages.push({ ...structuredClone(page(set, "PageF")), questionPageId: "PageG", questions: [claims], questionTriggers: [] });
  for (const item of rules) set.pageTriggers.push({ action: "Show", pageName: "PageG", rules: [item] });
}

describe("the condition of the key scorer", () => {
  // Other triggers that mean the same.
  it.each<[string, (set: QuestionSet) => void]>([
    ["a Hide trigger", (set) => (dropTriggers(set, "FQ3"), void page(set, "PageA").questionTriggers.push({ action: "Hide", targetQuestion: "FQ3", rules: [rule("FQ2", "limited company", "NOT_EQUAL")] }))],
    ["two triggers of the page that are true together", (set) => claimsPage(set, rule("FCL1", "Yes"), rule("FCL1", "No", "NOT_EQUAL"), rule("FCL1", "", "NOT_EQUAL"))],
    ["a second test with the same effect", (set) => (page(set, "PageA").questionTriggers[0]!.rules.push(rule("FQ2", "limited", "CONTAINS")), undefined)],
    ["a trigger of the page", (set) => claimsPage(set, rule("FCL1", "Yes"))],
    ["a condition on the totals of the claims, which the key permits", (set) => void page(set, "PageE").questionTriggers.push(show("FCL3", "FCL1", "Yes"), show("FCL4", "FCL1", "Yes"))],
  ])("accepts %s", (_name, change) => {
    expect(faultsAfter(change)).toEqual(NO_FAULTS);
  });

  const trigger = (set: QuestionSet, id: string, targetQuestion: string, action: "Show" | "Hide", test: Rule) => {
    dropTriggers(set, targetQuestion);
    page(set, id).questionTriggers.push({ action, targetQuestion, rules: [test] });
  };

  it.each<[string, string, (set: QuestionSet) => void, string]>([
    ["two tests that must both match", "Q3", (set) => void page(set, "PageA").questionTriggers[0]!.rules.push(rule("FQ9", "x")), "It does not show when FQ2 is Limited company and FQ9 has no answer."],
    ["a question that is not in the set", "Q3", (set) => void (page(set, "PageA").questionTriggers = [show("FQ3", "Gone", "Yes")]), "A trigger tests Gone, which the set does not have."],
    ["no trigger", "Q3", (set) => dropTriggers(set, "FQ3"), "It has no condition."],
    ["a Hide trigger that shows it before an answer", "P14", (set) => trigger(set, "PageD", "Prop_FP14", "Hide", rule("Prop_FP13", "No")), "It shows when Prop_FP13_Row#0 has no answer."],
    ["a list of answers, which Core matches with no answer", "Q3", (set) => trigger(set, "PageA", "FQ3", "Show", rule("FQ2", "Limited company", "MULTI_CONTAINS")), "It shows when FQ2 has no answer."],
    ["two page triggers that are never true together", "CL2", (set) => claimsPage(set, rule("FCL1", "No"), rule("FCL1", "Yes")), "It does not show when FCL1 is Yes."],
    ["a Hide trigger that one of two properties sets", "P30", (set) => trigger(set, "PageD", "FP30", "Hide", rule("Prop_FP29", "Yes", "NOT_EQUAL")), "It does not show when Prop_FP29_Row#0 is Yes and Prop_FP29_Row#1 has no answer."],
    ["an own trigger that is true on a page that does not show", "CL2", (set) => (claimsPage(set, rule("FCL1", "No")), void page(set, "PageG").questionTriggers.push(show("FCL2", "FCL1", "Yes"))), "It does not show when FCL1 is Yes."],
    ["a page that shows after the quote", "CL2", (set) => (claimsPage(set, rule("FCL1", "Yes")), void (page(set, "PageG").isPostQuote = true)), "It is on a page that shows after the quote."],
  ])("fails %s", (_name, ref, change, why) => {
    const set = perfectBuild();
    change(set);
    expect(scoreKey(set, PERFECT_REASONS).condition.failed.map((failure) => [failure.ref, failure.why])).toEqual([[ref, why]]);
  });

  it("finds a column before a question of the policy with the same name, as Core does", () => {
    const set = JSON.parse(JSON.stringify(perfectBuild()).replaceAll("Prop_FP29", "Prop_FCL1").replaceAll('"FP29"', '"FCL1"')) as QuestionSet;
    expect(scoreKey(set, PERFECT_REASONS).condition.failed.map(({ ref }) => ref)).toEqual(["CL2"]);
  });

  it("does not judge a test whose answers it cannot try", () => {
    const set = perfectBuild();
    page(set, "PageA").questionTriggers[0]!.rules.push(rule("FQ9", "^x", "REGEX"));
    const { condition } = scoreKey(set, PERFECT_REASONS);
    expect(condition).toMatchObject({ of: 13, passed: 12, failed: [], notJudged: [{ ref: "Q3", why: "The scorer cannot try each answer to FQ9." }] });
  });

  it("does not judge a condition when the question that controls it is not built", () => {
    expect(faultsAfter((set) => remove(set, "C5"))).toEqual({ ...NO_FAULTS, missingWithoutReason: ["C5"], notJudged: ["C5", "P22"] });
  });

  it("does not let a page that shows after the quote count as always shown", () => {
    expect(faultsAfter((set) => void (page(set, "PageF").isPostQuote = true)).alwaysShown).toEqual(["D1", "D2", "D3", "D4", "D5", "D6"]);
  });
});

describe("the claims of a property", () => {
  const textBox = (set: QuestionSet) => {
    remove(set, "P30");
    dropTriggers(set, "FP30");
    properties(set).columns.push(newColumn(field("FP30", "Claims details", "TextArea")));
    page(set, "PageD").questionTriggers.push(show("Prop_FP30", "Prop_FP29", "Yes"));
  };
  // One table of the policy for the two claims requirements.
  const shared = (set: QuestionSet, ...triggers: ReturnType<typeof show>[]) => {
    remove(set, "P30");
    dropTriggers(set, "FP30");
    dropTriggers(set, "FCL2");
    (find(set, "CL2") as Question).columns.push(newColumn(field("Where", "Which property does the claim relate to?", "Text")));
    page(set, "PageE").questionTriggers.push(...triggers);
  };
  const byCL1 = show("FCL2", "FCL1", "Yes");
  const byP29 = show("FCL2", "Prop_FP29", "Yes");

  it("can be a text box in each property, and then no column applies", () => {
    const set = perfectBuild();
    textBox(set);
    const score = scoreKey(set, PERFECT_REASONS);
    expect(faultsOf(score)).toEqual(NO_FAULTS);
    expect(score.columns).toMatchObject({ of: 7, passed: 7 });
  });

  it("cannot be a text box of the policy, or a short text in the property", () => {
    const onPolicy = (set: QuestionSet) => {
      remove(set, "P30");
      add(set, "PageD", field("FP30", "Claims details", "TextArea"));
    };
    expect(faultsAfter(onPolicy)).toMatchObject({ missingWithoutReason: ["P30"], invented: ["Claims details"] });
    expect(faultsAfter((set) => (textBox(set), void (find(set, "P30").controlType = "Text"))).type).toEqual(["P30"]);
  });

  it.each([
    ["CL1 or P29", [byCL1, byP29]],
    ["no condition", []],
  ])("can be the claims table of the policy with %s", (_name, triggers) => {
    const set = perfectBuild();
    shared(set, ...triggers);
    const score = scoreKey(set, PERFECT_REASONS);
    expect(faultsOf(score)).toEqual(NO_FAULTS);
    expect(score.built).toEqual({ of: 63, passed: 63 });
    expect(score.columns).toMatchObject({ of: 8, passed: 8 });
    expect(score.matches.filter(({ built }) => built === "FCL2").map(({ ref }) => ref)).toEqual(["P30", "CL2"]);
  });

  // The claims of a property have a table, and its column says at which property the claim was.
  it.each(["Which property did the claim or loss occur at?", "At which property did the loss happen?", "Which premises does the claim belong to?", "Address of the property where the claim or loss happened", "The property that had the loss"])("takes a table with the column %s for the claims of a property", (text) => {
    const set = perfectBuild();
    (find(set, "P30") as Question).columns.find(({ formName }) => formName === "Where")!.text = text;
    expect(scoreKey(set, PERFECT_REASONS).matches.filter(({ ref }) => ref === "P30" || ref === "CL2").map(({ ref, built }) => [ref, built])).toEqual([["P30", "FP30"], ["CL2", "FCL2"]]);
    expect(faultsOf(scoreKey(set, PERFECT_REASONS))).toEqual({ ...faultsOf(scoreKey(perfectBuild(), PERFECT_REASONS)), invented: [], supported: [] });
  });

  it("does not take the address column of a claims table for the address of the property", () => {
    const set = perfectBuild();
    (find(set, "P30") as Question).columns.find(({ formName }) => formName === "Where")!.text = "Address of the property";
    find(set, "P1").text = "Full address of the risk";
    const { matches } = scoreKey(set, PERFECT_REASONS);
    expect(matches.filter(({ ref }) => ref === "P1").map(({ built }) => built)).toEqual(["Prop_FP1"]);
  });

  // "Claims" is an accepted wording of CL2, and here it is the table of the claims at each property.
  it("takes two tables as the two requirements, when the one that names the property has the words of the other one", () => {
    const set = perfectBuild();
    const where = (find(set, "P30") as Question).columns.find(({ formName }) => formName === "Where")!;
    (find(set, "P30") as Question).columns = [where, ...structuredClone((find(set, "CL2") as Question).columns)];
    reword({ P30: "Claims", CL2: "Proposer's claims" })(set);
    const score = scoreKey(set, PERFECT_REASONS);
    expect(score.matches.filter(({ ref }) => ref === "P30" || ref === "CL2").map(({ ref, built }) => [ref, built])).toEqual([["P30", "FP30"], ["CL2", "FCL2"]]);
    expect(faultsOf(score)).toEqual({ ...NO_FAULTS, toCheck: ["P30", "CL2"] });
    // A second table with not all of the columns is not the table of the proposer.
    (find(set, "CL2") as Question).columns.splice(1, 3);
    expect(faultsAfter((other) => void (other.questionPages = set.questionPages))).toMatchObject({ invented: expect.arrayContaining(["Proposer's claims"]) });
  });

  it("matches the shared table by the words of either requirement", () => {
    expect(faultsAfter((set) => (shared(set, byCL1, byP29), reword({ CL2: "Claims details" })(set)))).toEqual(NO_FAULTS);
    expect(faultsAfter((set) => (shared(set, byCL1, byP29), reword({ CL2: "Claims so far" })(set)))).toEqual({ ...NO_FAULTS, toCheck: ["P30", "CL2"] });
  });

  // A trigger outside the MultiPage can test P29, so a table that only one of the two questions shows hides claims.
  it.each<[string, ReturnType<typeof show>, string]>([
    ["CL1", byCL1, "P30"],
    ["P29", byP29, "CL2"],
  ])("fails the other requirement when only %s shows the shared table", (_name, trigger, ref) => {
    const set = perfectBuild();
    shared(set, trigger);
    const score = scoreKey(set, PERFECT_REASONS);
    expect(faultsOf(score)).toEqual({ ...NO_FAULTS, condition: [ref] });
    expect(score.wronglyHidden.map((item) => item.ref)).toEqual([ref]);
  });

  it("needs each column of CL2 and a column that names the property in the shared table", () => {
    const noStatus = (set: QuestionSet) => {
      shared(set, byCL1, byP29);
      const table = find(set, "CL2") as Question;
      table.columns = table.columns.filter(({ text }) => text !== "Status");
    };
    expect(faultsAfter(noStatus)).toMatchObject({ missingWithoutReason: ["P30"], columns: ["CL2: status"] });
    const otherColumn = (set: QuestionSet) => {
      shared(set, byCL1, byP29);
      (find(set, "CL2") as Question).columns.at(-1)!.text = "Property damage amount";
    };
    expect(faultsAfter(otherColumn)).toMatchObject({ missingWithoutReason: ["P30"], invented: ["Property damage amount"] });
  });

  it("still finds an invented column in the shared table", () => {
    const change = (set: QuestionSet) => {
      shared(set, byCL1, byP29);
      (find(set, "CL2") as Question).columns.push(newColumn(field("Pool", "Is there a swimming pool?", "YesNo")));
    };
    expect(faultsAfter(change)).toEqual({ ...NO_FAULTS, invented: ["Is there a swimming pool?"] });
  });
});

// The ruling of Nic, 2026-12-26.
describe("the condition of the professional valuation", () => {
  const conditionOf = (...triggers: ReturnType<typeof show>[]) => faultsAfter((set) => void page(set, "PageD").questionTriggers.push(...triggers));

  it("can be buildings cover, or there is no condition", () => {
    expect(conditionOf()).toEqual(NO_FAULTS);
    expect(conditionOf(show("Prop_FP23", "Prop_FC1", "Yes"))).toEqual(NO_FAULTS);
  });

  it("cannot be another question or another answer", () => {
    for (const trigger of [show("Prop_FP23", "Prop_FC2", "Yes"), show("Prop_FP23", "Prop_FC1", "No")]) expect(conditionOf(trigger).alwaysShown).toEqual(["P23"]);
  });
});

describe("a question that a condition wrongly hides", () => {
  const hidden = (change: (set: QuestionSet) => void) => {
    const set = perfectBuild();
    change(set);
    return scoreKey(set, PERFECT_REASONS).wronglyHidden.map(({ ref }) => ref);
  };

  it("is not a question that always shows, or that shows too often", () => {
    expect(hidden(() => undefined)).toEqual([]);
    expect(hidden((set) => dropTriggers(set, "Prop_FP14"))).toEqual([]);
    expect(hidden((set) => void page(set, "PageD").questionTriggers.push(show("Prop_FP14", "Prop_FP13", "No")))).toEqual([]);
  });

  it("is a question that a wrong answer shows, that misses a case, or that must always show", () => {
    expect(hidden((set) => (dropTriggers(set, "Prop_FP14"), void page(set, "PageD").questionTriggers.push(show("Prop_FP14", "Prop_FP13", "No"))))).toEqual(["P14"]);
    expect(hidden((set) => (dropTriggers(set, "Prop_FP11"), void page(set, "PageD").questionTriggers.push(show("Prop_FP11", "Prop_FP3", "Block of flats"))))).toEqual(["P11"]);
    expect(hidden((set) => void page(set, "PageD").questionTriggers.push(show("Prop_FP26", "Prop_FP24", "Yes")))).toEqual(["P26"]);
    expect(hidden((set) => void (find(set, "D3").showOnRenewalQuote = false))).toEqual(["D3"]);
  });
});
