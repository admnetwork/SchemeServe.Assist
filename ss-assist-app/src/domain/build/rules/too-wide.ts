import { parseControlType } from "../../question-set/control-types";
import type { QuestionSet } from "../../question-set/types";
import { controlsOf, findControl, listAnswers } from "../spec-conditions";
import { isRange, readerOf, type Part } from "./compare";
import type { CheckedResult } from "./result";

// Finds a rule that possibly applies to too many cases (slice 18). The review uses it only when a fact is missing for each text of the rule
// (untested-question.ts). One of the conditions of the rule then has:
// - a yes or no answer, or a tick box, also together with another condition. Such an answer says only that there is a cover, for example.
// - or only tests that each filled answer passes: a list with all its options, a number over 0, or at least one row.
export function tooWideFinder(set: QuestionSet): (result: CheckedResult) => boolean {
  const controls = controlsOf(set);
  const reader = readerOf(set);

  function passesAll({ name, answers }: Part): boolean {
    if (isRange(answers)) return answers.high === Infinity && answers.not.every((value) => value <= 0) && (answers.low <= 0 || (answers.isWhole && answers.hasLow && answers.low <= 1));
    const control = findControl(controls, name);
    return control !== undefined && new Set(listAnswers(control.field, []).options).size === answers.length;
  }

  const isYesOrTick = ({ name, answers }: Part) => !isRange(answers) && ["YesNo", "YesNoDropDown", "CheckBox"].includes(parseControlType(findControl(controls, name)?.field.controlType ?? null) ?? "");
  return (result) =>
    reader.rulesOf(result).some((rule) => {
      const parts = [...rule.values()];
      return parts.some(isYesOrTick) || parts.every(passesAll);
    });
}
