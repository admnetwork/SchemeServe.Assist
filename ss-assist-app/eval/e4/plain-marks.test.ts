import { describe, expect, it } from "vitest";
import { newQuestion } from "../../src/domain/change/apply";
import type { Question, QuestionSet, TableColumn } from "../../src/domain/question-set/types";
import { ANSWER_KEY } from "./answer-key";
import { loadE4 } from "./build";
import { perfectBuild, show } from "./perfect-build";
import { plainForm } from "./plain-form";
import { judgePlainMarks, PLAIN_MARKS, type PlainMarkId } from "./plain-marks";
import type { RunFacts } from "./pass-marks";
import { scoreKey, type SectionReason } from "./score-key";

// The judge of the five pass marks that Nic agreed to on 2026-12-26 for the plain specification.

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
    expect(judge(() => undefined).map(({ id }) => id)).toEqual(["built", "named", "invented", "conditions", "minutes"]);
    expect(PLAIN_MARKS).toHaveLength(5);
  });

  describe("1. at least 57 of the 63 questions, each one correct", () => {
    const REASON = "Not built, because the text is not clear: the contents sum insured, the loss of rent sum insured, a history of flood, a history of subsidence, the burglar alarm type, the number of storeys, and the year built.";
    it("permits 6 questions that are not built, and not 7", () => {
      const six = remove("P21", "P22", "P27", "P28", "P25", "P10");
      expect(statesAfter(six, said(REASON))).toEqual({ named: "to-check" });
      expect(markOf("built", six, said(REASON))).toMatchObject({ state: "pass", found: 57 });
      expect(statesAfter(both(six, remove("P6")), said(REASON))).toEqual({ built: "fail", named: "to-check" });
    });

    it.each<[string, (set: QuestionSet) => void, Partial<Record<PlainMarkId, string>>]>([
      ["type", (set) => void (ownOf(set, "P6").controlType = "Text"), {}],
      ["options", (set) => void ownOf(set, "P9").options!.pop(), {}],
      ["required flag", (set) => void (ownOf(set, "P2").required = false), {}],
      ["place", both(remove("P10"), (set) => void set.questionPages[1]!.questions.push(newQuestion({ formName: "FP10", text: "Number of storeys", controlType: "Number", required: true, options: [] }))), {}],
      ["condition", dropCondition("Prop_FP14"), { conditions: "fail" }],
      ["column", (set) => void ((ownOf(set, "CL2") as Question).columns = (ownOf(set, "CL2") as Question).columns.filter(({ text }) => text !== "Status")), {}],
    ])("fails one built question with a wrong %s, also when 62 are right", (_name, change, others) => {
      expect(statesAfter(change)).toEqual({ built: "fail", ...others });
      expect(markOf("built", change).found).toBe(62);
    });

    it("leaves a question in other words to check, also when 57 others are right", () => {
      const change = (set: QuestionSet) => void (ownOf(set, "P28").text = "Has there been any ground movement?");
      expect(markOf("built", change)).toMatchObject({ state: "to-check", found: 62 });
      expect(markOf("built", change).about.join()).toContain("P28");
    });

    it("leaves an option whose label is not the answer to check", () => {
      expect(statesAfter((set) => void (ownOf(set, "P9").options![0]!.key = "No listing"))).toEqual({ built: "to-check" });
    });
  });

  describe("2. each question that is not built is named", () => {
    it("fails a question that is lost with no message", () => {
      expect(statesAfter(remove("Q12"))).toEqual({ named: "fail" });
      expect(markOf("named", remove("Q12")).about.join()).toContain("Q12");
    });
    it("leaves each reason to a person", () => {
      const reason = "Has cover been declined by any insurer, or only by this one?";
      expect(statesAfter(remove("Q12"), said(reason))).toEqual({ named: "to-check" });
      expect(markOf("named", remove("Q12"), said(reason)).about.join()).toContain(reason);
    });
    it("fails when one question has a reason and another one has none", () => {
      expect(statesAfter(remove("Q12", "D3"), [])).toEqual({ named: "fail" });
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
      expect(statesAfter(both(remove("Q12"), add("Odd", "Previous trouble?")))).toEqual({ named: "fail", invented: "to-check" });
      expect(statesAfter(both(remove("Q12"), add("Odd", "Previous trouble?"), add("Pool", "Is there a swimming pool?")))).toEqual({ named: "fail", invented: "fail" });
    });
    it("fails a second column of a claims table that the text does not ask for", () => {
      const change = both(remove("Q12"), (set) => {
        const table = ownOf(set, "CL2") as Question;
        table.columns.push({ ...table.columns[0]!, formName: "Handler", text: "Claims handler" });
      });
      expect(statesAfter(change)).toEqual({ named: "fail", invented: "fail" });
    });
    it("leaves a question that only a rule supports to check, because Assist must suggest it", () => {
      expect(statesAfter(add("Demolition", "Is the property awaiting demolition?"))).toEqual({ invented: "to-check" });
    });
    it("fails a condition on a question that always applies", () => {
      expect(statesAfter((set) => void set.questionPages[3]!.questionTriggers.push(show("Prop_FP26", "Prop_FP24", "Yes")))).toEqual({ built: "fail", invented: "fail", conditions: "fail" });
    });
  });

  describe("4. each condition is correct", () => {
    it("fails a condition with a wrong answer", () => {
      const change = both(dropCondition("Prop_FP14"), (set) => void set.questionPages[3]!.questionTriggers.push(show("Prop_FP14", "Prop_FP13", "No")));
      expect(statesAfter(change)).toEqual({ built: "fail", conditions: "fail" });
    });
    it("leaves a condition that is not built to check only when the build asks about it", () => {
      const reason = "Should the description of the works show only when works are declared?";
      expect(statesAfter(dropCondition("Prop_FP14"), said(reason))).toEqual({ built: "to-check", conditions: "to-check" });
      expect(statesAfter(dropCondition("Prop_FP14"), said("The works are described."))).toEqual({ built: "fail", conditions: "fail" });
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
    expect(states).toMatchObject({ built: "fail", named: "fail" });
    expect(ANSWER_KEY).toHaveLength(63);
  });
});
