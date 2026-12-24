import { describe, expect, it } from "vitest";
import { newQuestion } from "../../src/domain/change/apply";
import type { Question, QuestionSet, TableColumn } from "../../src/domain/question-set/types";
import { ANSWER_KEY } from "./answer-key";
import { judgePassMarks, PASS_MARKS, type RunFacts } from "./pass-marks";
import { PERFECT_REASONS, perfectBuild, show } from "./perfect-build";
import { scoreKey } from "./score-key";

const RUN: RunFacts = { complete: true, failedSections: [], durationMs: 10 * 60_000 };
const ownOf = (set: QuestionSet, ref: string) =>
  set.questionPages.flatMap((page) => page.questions).flatMap((question): (Question | TableColumn)[] => [question, ...question.columns]).find(({ formName }) => formName === `F${ref}`)!;
const reword = (refs: string[], text: (ref: string) => string) => (set: QuestionSet) => {
  for (const ref of refs) ownOf(set, ref).text = text(ref);
};
const yesNo = (formName: string, text: string) => newQuestion({ formName, text, controlType: "YesNo", required: true, options: [] });

// The state of each mark that is not a pass.
function statesAfter(change: (set: QuestionSet) => void, run: Partial<RunFacts> = {}) {
  const set = perfectBuild();
  change(set);
  const results = judgePassMarks(scoreKey(set, PERFECT_REASONS), { ...RUN, ...run });
  return Object.fromEntries(results.filter(({ state }) => state !== "pass").map(({ id, state }) => [id, state]));
}

describe("judgePassMarks", () => {
  it("passes a perfect build on each mark", () => {
    expect(statesAfter(() => undefined)).toEqual({});
    expect(judgePassMarks(scoreKey(perfectBuild(), PERFECT_REASONS), RUN)).toHaveLength(PASS_MARKS.length);
  });

  it("permits two wrong types and two wrong places, and not three", () => {
    const wrongTypes = (refs: string[]) => (set: QuestionSet) => refs.forEach((ref) => void (ownOf(set, ref).controlType = "Text"));
    expect(statesAfter(wrongTypes(["P6", "P10"]))).toEqual({});
    expect(statesAfter(wrongTypes(["P6", "P10", "P20"]))).toEqual({ type: "fail" });
    const onPolicy = (refs: string[]) => (set: QuestionSet) => {
      const table = set.questionPages.flatMap((page) => page.questions).find(({ formName }) => formName === "Prop")!;
      for (const ref of refs) {
        const { text } = ownOf(set, ref);
        table.columns = table.columns.filter(({ formName }) => formName !== `F${ref}`);
        set.questionPages[2]!.questions.push(yesNo(`F${ref}`, text!));
      }
    };
    expect(statesAfter(onPolicy(["C8", "P12"]))).toEqual({});
    expect(statesAfter(onPolicy(["C8", "P12", "P26"]))).toEqual({ place: "fail" });
  });

  it("permits no fault of the options, the required flag, an invented question, or a missing question", () => {
    expect(statesAfter((set) => void ownOf(set, "P9").options!.pop())).toEqual({ options: "fail" });
    expect(statesAfter((set) => void (ownOf(set, "P2").required = false))).toEqual({ required: "fail" });
    expect(statesAfter((set) => void set.questionPages[1]!.questions.push(yesNo("Pool", "Is there a swimming pool?")))).toEqual({ invented: "fail" });
    expect(statesAfter((set) => void (set.questionPages[1]!.questions = set.questionPages[1]!.questions.filter(({ formName }) => formName !== "FQ12")))).toEqual({ missing: "fail", required: "fail" });
  });

  it("permits no missing column of a claims table", () => {
    const withoutColumn = (set: QuestionSet) => {
      const table = ownOf(set, "CL2") as Question;
      table.columns = table.columns.filter(({ text }) => !/status/i.test(text ?? ""));
    };
    expect(statesAfter(withoutColumn)).toEqual({ columns: "fail" });
    const set = perfectBuild();
    withoutColumn(set);
    expect(judgePassMarks(scoreKey(set, PERFECT_REASONS), RUN).find(({ id }) => id === "columns")).toMatchObject({ found: 1, about: ["CL2: status"] });
  });

  it("asks a person to judge the reason of a missing question, and counts the question in no other mark", () => {
    const without = (set: QuestionSet) => void (set.questionPages[1]!.questions = set.questionPages[1]!.questions.filter(({ formName }) => formName !== "FQ12"));
    const set = perfectBuild();
    without(set);
    const score = scoreKey(set, PERFECT_REASONS);
    const statement = "The section does not say who the question is about.";
    const [missing] = score.missingWithoutReason;
    const explained = { ...score, missingWithoutReason: [], missingWithReason: [{ ...missing!, statement }] };
    const open = judgePassMarks(explained, RUN).filter(({ state }) => state !== "pass");
    expect(open).toMatchObject([{ id: "reasons", state: "to-check", found: 1, about: ["Q12"] }]);
  });

  it("separates a condition that is not there from one that hides a question", () => {
    const drop = (set: QuestionSet) => {
      for (const page of set.questionPages) page.questionTriggers = page.questionTriggers.filter(({ targetQuestion }) => targetQuestion !== "FP30");
    };
    expect(statesAfter(drop)).toEqual({ condition: "fail" });
    expect(statesAfter((set) => void set.questionPages[3]!.questionTriggers.push(show("Prop_FP26", "Prop_FP24", "Yes")))).toEqual({ hidden: "fail" });
  });

  it("leaves changed wording to check until a person accepts it, and fails more than three", () => {
    const text = (ref: string) => ({ C3: "Do you need property owners liability?", C4: "Do you need employers liability?", C6: "Do you want terrorism insurance?", C7: "Do you want legal expenses insurance?" })[ref]!;
    expect(statesAfter(reword(["C3", "C4", "C6"], text))).toEqual({ wording: "to-check" });
    expect(statesAfter(reword(["C3", "C4", "C6", "C7"], text))).toEqual({ wording: "fail" });
    const items = ANSWER_KEY.filter(({ ref }) => ["C3", "C4", "C6", "C7"].includes(ref));
    try {
      for (const item of items) item.accepted = [text(item.ref)];
      expect(statesAfter(reword(["C3", "C4", "C6"], text))).toEqual({});
      expect(statesAfter(reword(["C3", "C4", "C6", "C7"], text))).toEqual({ wording: "fail" });
    } finally {
      for (const item of items) delete item.accepted;
    }
  });

  it("fails a run with a failed section, a run that is not complete, and a run of more than 15 minutes", () => {
    expect(statesAfter(() => undefined, { failedSections: ["section-9"] })).toEqual({ failedSections: "fail" });
    expect(statesAfter(() => undefined, { complete: false })).toEqual({ failedSections: "fail" });
    expect(statesAfter(() => undefined, { durationMs: 15 * 60_000 })).toEqual({});
    expect(statesAfter(() => undefined, { durationMs: 15 * 60_000 + 1 })).toEqual({ minutes: "fail" });
    expect(statesAfter(() => undefined, { durationMs: null })).toEqual({ minutes: "fail" });
  });
});
