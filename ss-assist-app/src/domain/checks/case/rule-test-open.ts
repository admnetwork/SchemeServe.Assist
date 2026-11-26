import { notEvaluated, passed } from "../types";
import { shows, type StatusCheck } from "./types";

// Plan Task 11 supplies the counts of the consequences block. Until then the input has none, and the warning is not
// evaluated.
export const ruleTestOpen: StatusCheck = {
  id: "rule-test-open",
  title: "Consequences that Assist cannot say",
  source: "Slice 3 rule test: a rule that is not evaluated, or a question with no answer.",
  run: (input) => {
    const counts = input.consequences;
    if (counts === null || counts === undefined) return notEvaluated("Assist did not run the rule test at the target status.");
    return counts.mayRun > 0 || counts.unanswered > 0 ? shows(input, "Some consequences may run. Assist cannot say.") : passed();
  },
};
