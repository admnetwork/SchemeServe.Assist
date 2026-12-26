import { describe, expect, it } from "vitest";
import { newQuestion } from "../../src/domain/change/apply";
import type { Question, QuestionSet, TableColumn } from "../../src/domain/question-set/types";
import { ANSWER_KEY } from "./answer-key";
import { isBasic } from "./basic";
import { loadE4 } from "./build";
import { perfectBuild, show } from "./perfect-build";
import { plainForm } from "./plain-form";
import { judgePlainMarks, PLAIN_MARKS, plainReport, type PlainMarkId } from "./plain-marks";
import type { RunFacts } from "./pass-marks";
import { scoreKey, type SectionReason } from "./score-key";

// The judge of the five pass marks that Nic agreed to on 2026-12-26 for the plain specification, with the change of mark 1 of the same day.

const RUN: RunFacts = { complete: true, failedSections: [], durationMs: 10 * 60_000 };
const FORM = plainForm(loadE4("plain").sections);
const said = (reason?: string, state = "built"): SectionReason[] => [{ sectionId: "section-1", title: "Start", state, ...(reason === undefined ? {} : { reason }) }];

const questionsOf = (set: QuestionSet) => set.questionPages.flatMap((page) => page.questions);
const ownOf = (set: QuestionSet, ref: string) => questionsOf(set).flatMap((question): (Question | TableColumn)[] => [question, ...question.columns]).find(({ formName }) => formName === `F${ref}`)!;
const remove = (...refs: string[]) => (set: QuestionSet) => {
  const isOther = ({ formName }: { formName: string | null }) => !refs.some((ref) => formName === `F${ref}`);
  for (const page of set.questionPages) {
    page.questions = page.questions.filter(isOther);
    for (const question of page.questions) question.columns = question.columns.filter(isOther);
  }
};
const dropCondition = (target: string) => (set: QuestionSet) => {
  for (const page of set.questionPages) page.questionTriggers = page.questionTriggers.filter(({ targetQuestion }) => targetQuestion !== target);
};
const add = (formName: string, text: string) => (set: QuestionSet) => void set.questionPages[1]!.questions.push(newQuestion({ formName, text, controlType: "YesNo", required: true, options: [] }));
const both = (...changes: ((set: QuestionSet) => void)[]) => (set: QuestionSet) => changes.forEach((change) => change(set));

function judge(change: (set: QuestionSet) => void, reasons = said(), run: Partial<RunFacts> = {}) {
  const set = perfectBuild();
  change(set);
  return judgePlainMarks(scoreKey(set, reasons, FORM), { ...RUN, ...run }, reasons);
}
const statesAfter = (...args: Parameters<typeof judge>) => Object.fromEntries(judge(...args).filter(({ state }) => state !== "pass").map(({ id, state }) => [id, state]));
const markOf = (id: PlainMarkId, ...args: Parameters<typeof judge>) => judge(...args).find((mark) => mark.id === id)!;

describe("judgePlainMarks", () => {
  it("passes a perfect build on each of the five marks", () => {
    expect(statesAfter(() => undefined)).toEqual({});
    expect(judge(() => undefined).map(({ id }) => id)).toEqual(["basic", "named", "invented", "conditions", "minutes"]);
    expect(PLAIN_MARKS).toHaveLength(5);
  });

  describe("1. nothing basic is missing", () => {
    const REASON = "Not built, because the text is not clear: the contact name, the contact email, the contact telephone, the broker name, the tenant type, the number of units, and a history of flood.";
    it("permits missing questions that are not basic, however many they are", () => {
      const change = remove("Q3", "Q4", "Q5", "Q6", "Q7", "Q8", "Q9", "P5", "P11", "P14");
      expect(markOf("basic", change)).toMatchObject({ state: "pass", found: 0 });
    });
    it("fails one missing basic question, also with a reason", () => {
      expect(statesAfter(remove("P27"), said(REASON))).toEqual({ basic: "fail", named: "to-check" });
      expect(markOf("basic", remove("P27"), said(REASON)).about.join()).toMatch(/P27 Any history of flood.*Why it is basic/);
    });
    it("leaves a missing basic question to check when a question with no match can be it, and fails when there are more missing ones", () => {
      expect(markOf("basic", both(remove("Q12"), add("Odd", "Previous trouble?"))).state).toBe("to-check");
      expect(markOf("basic", both(remove("Q12", "Q13"), add("Odd", "Previous trouble?"))).state).toBe("fail");
    });
    it("leaves a basic question in other words to check, and not one that is not basic", () => {
      const reword = (ref: string, text: string) => (set: QuestionSet) => void (ownOf(set, ref).text = text);
      expect(markOf("basic", reword("P28", "Has there been any ground movement?"))).toMatchObject({ state: "to-check" });
      expect(markOf("basic", reword("P5", "Who are the tenants?")).state).toBe("pass");
    });

    it.each<[string, string, (set: QuestionSet) => void]>([
      ["a list with no options", "P3", (set) => void (ownOf(set, "P3").options = [])],
      ["a list with none of the answers", "P3", (set) => void (ownOf(set, "P3").options = [{ key: "Castle", value: "Castle" }])],
      ["a yes or no question that cannot take the answer No", "Q15", (set) => void (ownOf(set, "Q15").options = [{ key: "Yes", value: "Yes" }])],
      ["a tick box for a declaration", "D1", (set) => void (ownOf(set, "D1").controlType = "CheckBox")],
      ["an amount as text", "P20", (set) => void (ownOf(set, "P20").controlType = "Text")],
      ["a start date that SchemeServe does not use", "Q10", (set) => void (ownOf(set, "Q10").controlType = "DatePicker")],
      ["a list with no answer that a referral names", "P4", (set) => void (ownOf(set, "P4").options = ownOf(set, "P4").options!.filter(({ value }) => !/HMO/.test(value ?? "")))],
      ["a list that sends another answer for the one that a referral names", "P4", (set) => void (ownOf(set, "P4").options!.find(({ value }) => /HMO/.test(value ?? ""))!.value = "Other")],
      ["a list that sends the right answer under a second label only", "P4", (set) => void ownOf(set, "P4").options!.push({ ...ownOf(set, "P4").options![0]!, key: "HMO", value: "Other" })],
      ["a question of each property that is asked once for the policy", "P10", both(remove("P10"), (set) => void set.questionPages[1]!.questions.push(newQuestion({ formName: "FP10", text: "Number of storeys", controlType: "Number", required: true, options: [] })))],
      ["a question that never shows", "P26", (set) => void set.questionPages[3]!.questionTriggers.push(show("Prop_FP26", "Prop_FP24", "Maybe"))],
      ["a question on a page after the quote", "Q12", (set) => void (set.questionPages[1]!.isPostQuote = true)],
    ])("counts %s as missing", (_name, ref, change) => {
      const mark = markOf("basic", change);
      expect(mark.state).toBe("fail");
      expect(mark.about.join("\n")).toMatch(new RegExp(`${ref} .*cannot do its job`));
    });

    it("does not count a question that is not basic and cannot do its job", () => {
      expect(markOf("basic", (set) => void (ownOf(set, "P5").options = [])).state).toBe("pass");
    });
  });

  describe("the report beside the marks", () => {
    const reportAfter = (change: (set: QuestionSet) => void, reasons = said()) => {
      const set = perfectBuild();
      change(set);
      return plainReport(scoreKey(set, reasons, FORM));
    };

    it.each<[string, string, (set: QuestionSet) => void]>([
      ["options", "Q2", (set) => void ownOf(set, "Q2").options!.pop()],
      ["required", "P2", (set) => void (ownOf(set, "P2").required = false)],
      ["type", "Q1", (set) => void (ownOf(set, "Q1").controlType = "Text")],
      ["place", "P5", (set) => {
        const { text, options } = ownOf(set, "P5");
        remove("P5")(set);
        set.questionPages[1]!.questions.push(newQuestion({ formName: "FP5", text: text!, controlType: "DropDown", required: true, options: options!.map(({ key, value }) => ({ key: key!, value: value! })) }));
      }],
      ["columns", "CL2", (set) => void ((ownOf(set, "CL2") as Question).columns = (ownOf(set, "CL2") as Question).columns.filter(({ text }) => text !== "Status"))],
      ["wording", "P28", (set) => void (ownOf(set, "P28").text = "Any history of subsidence?")],
      ["label", "P9", (set) => void (ownOf(set, "P9").options![0]!.key = "No listing")],
    ])("lists a fault of the %s, and fails no mark for it", (what, ref, change) => {
      const { built, faults } = reportAfter(change);
      expect(built).toEqual({ of: 63, passed: 63, withNoFault: 62 });
      expect(faults).toMatchObject([{ ref, what, basic: isBasic(ref) }]);
      expect(Object.values(statesAfter(change))).not.toContain("fail");
    });

    it("gives the faults of the basic questions first", () => {
      const change = (set: QuestionSet) => ["Q3", "P2"].forEach((ref) => void (ownOf(set, ref).required = false));
      expect(reportAfter(change).faults.map(({ ref }) => ref)).toEqual(["P2", "Q3"]);
    });

    it("gives for each basic question that fails the question, the words of the specification, what the build has or says, and the effect on a case", () => {
      const change = both(remove("Q12", "P5"), (set) => void (ownOf(set, "P4").options = ownOf(set, "P4").options!.filter(({ value }) => !/HMO/.test(value ?? ""))));
      const { basicFailures } = reportAfter(change);
      expect(basicFailures).toMatchObject([
        { ref: "Q12", asked: expect.stringContaining("Has cover previously been declined"), build: "The build does not have it, and it gives no message.", effect: "The answer Yes refers the case." },
        { ref: "P4", build: expect.stringMatching(/The list has no HMO.*HMO occupancy/), effect: expect.stringContaining("an HMO refers") },
      ]);
      expect(reportAfter(remove("Q12"), said("Has cover been declined before?")).basicFailures[0]!.build).toBe('The build does not have it. It says: "Has cover been declined before?"');
      expect(reportAfter(() => undefined).basicFailures).toEqual([]);
    });

    it("puts each missing question beside the words of the specification and the reason of the build, the basic ones first", () => {
      const reason = "Which types of tenant do you have?";
      const { misses } = reportAfter(remove("P5", "Q12"), said(reason));
      expect(misses).toMatchObject([
        { ref: "Q12", basic: true, asked: expect.stringContaining("Has cover previously been declined") },
        { ref: "P5", basic: false, says: reason, asked: expect.stringContaining("Ask for the type of tenant") },
      ]);
      expect(reportAfter(remove("Q12")).misses).toMatchObject([{ ref: "Q12", says: null }]);
    });
  });

  it("counts the failures apart from the items to check", () => {
    const change = both(remove("P27"), (set) => void (ownOf(set, "P28").text = "Has there been any ground movement?"));
    expect(markOf("basic", change)).toMatchObject({ state: "fail", found: 1, toCheck: 1 });
  });

  describe("2. each question that is not built is named", () => {
    it("fails a question that is lost with no message", () => {
      expect(statesAfter(remove("P5"))).toEqual({ named: "fail" });
      expect(statesAfter(remove("Q12"))).toEqual({ basic: "fail", named: "fail" });
      expect(markOf("named", remove("Q12")).about.join()).toContain("Q12");
    });
    it("leaves each reason to a person", () => {
      const reason = "Has cover been declined by any insurer, or only by this one?";
      expect(statesAfter(remove("Q12"), said(reason))).toEqual({ basic: "fail", named: "to-check" });
      expect(markOf("named", remove("Q12"), said(reason)).about.join()).toContain(reason);
    });
    it("fails when one question has a reason and another one has none", () => {
      expect(markOf("named", remove("Q12", "D3"), []).state).toBe("fail");
    });
    it("fails a run that is not complete, and leaves a failed section to check", () => {
      expect(statesAfter(() => undefined, said(), { complete: false })).toEqual({ named: "fail", minutes: "to-check" });
      expect(statesAfter(() => undefined, said(), { failedSections: ["section-1"] })).toEqual({ named: "to-check" });
    });
  });

  describe("3. no invented question or condition", () => {
    it("fails an invented question and a second copy", () => {
      expect(statesAfter(add("Pool", "Is there a swimming pool?"))).toEqual({ invented: "fail" });
      expect(statesAfter(both(add("Term2", "Property postcode")))).toEqual({ invented: "fail" });
    });
    it("leaves a question to check when it can be a missing requirement in other words, and fails when there are more of them than missing ones", () => {
      expect(statesAfter(both(remove("Q12"), add("Odd", "Previous trouble?")))).toEqual({ basic: "to-check", named: "fail", invented: "to-check" });
      expect(statesAfter(both(remove("Q12"), add("Odd", "Previous trouble?"), add("Pool", "Is there a swimming pool?")))).toEqual({ basic: "to-check", named: "fail", invented: "fail" });
    });
    it("fails a second column of a claims table that the text does not ask for", () => {
      const change = both(remove("Q12"), (set) => {
        const table = ownOf(set, "CL2") as Question;
        table.columns.push({ ...table.columns[0]!, formName: "Handler", text: "Claims handler" });
      });
      expect(statesAfter(change)).toEqual({ basic: "fail", named: "fail", invented: "fail" });
    });
    it("leaves a question that only a rule supports to check, because Assist must suggest it", () => {
      expect(statesAfter(add("Demolition", "Is the property awaiting demolition?"))).toEqual({ invented: "to-check" });
    });
    it("fails a condition on a question that always applies", () => {
      expect(statesAfter((set) => void set.questionPages[3]!.questionTriggers.push(show("Prop_FP26", "Prop_FP24", "Yes")))).toEqual({ invented: "fail", conditions: "fail" });
    });
  });

  describe("4. each condition is correct", () => {
    it("fails a condition with a wrong answer", () => {
      const change = both(dropCondition("Prop_FP14"), (set) => void set.questionPages[3]!.questionTriggers.push(show("Prop_FP14", "Prop_FP13", "No")));
      expect(statesAfter(change)).toEqual({ conditions: "fail" });
    });
    it("fails a condition that is not built, also when the build asks about it, and gives the words of the build", () => {
      const reason = "Should the description of the works show only when works are declared?";
      expect(statesAfter(dropCondition("Prop_FP14"), said(reason))).toEqual({ conditions: "fail" });
      expect(statesAfter(dropCondition("Prop_FP14"), said("The works are described."))).toEqual({ conditions: "fail" });
    });
    it("leaves a condition to check when the wording of its control is not certain", () => {
      const change = (set: QuestionSet) => void (ownOf(set, "P16").text = "Is the property empty?");
      expect(markOf("conditions", change).state).toBe("to-check");
      expect(markOf("conditions", change).about.join()).toContain("P17");
    });
    it("does not count the condition of a question that is not built", () => {
      expect(markOf("conditions", remove("P14")).state).toBe("pass");
    });
  });

  it("5. permits 15 minutes", () => {
    expect(statesAfter(() => undefined, said(), { durationMs: 15 * 60_000 })).toEqual({});
    expect(statesAfter(() => undefined, said(), { durationMs: 15 * 60_000 + 1 })).toEqual({ minutes: "fail" });
    expect(statesAfter(() => undefined, said(), { durationMs: null })).toEqual({ minutes: "fail" });
    expect(statesAfter(() => undefined, said(), { suggestionsProblem: "The suggestions failed." })).toEqual({ minutes: "to-check" });
  });

  it("fails an empty build", () => {
    const states = statesAfter((set) => void (set.questionPages = set.questionPages.slice(6)));
    expect(states).toMatchObject({ basic: "fail", named: "fail" });
    expect(ANSWER_KEY).toHaveLength(63);
  });
});
