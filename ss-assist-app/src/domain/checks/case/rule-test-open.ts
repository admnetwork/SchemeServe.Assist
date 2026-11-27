import { notEvaluated, passed } from "../types";
import { shows, type StatusCheck } from "./types";

// The consequences block (Plan Task 11) supplies the counts through withConsequenceChecks. Before the block has run
// the rule test, or when Assist could not run it, the input has no counts, and the warning is not evaluated.
export const ruleTestOpen: StatusCheck = {
  id: "rule-test-open",
  title: "Consequences that Assist cannot say",
  source: "Slice 3 rule test: a rule that is not evaluated, or a question with no answer.",
  run: (input) => {
    const counts = input.consequences;
    if (counts === null || counts === undefined) return notEvaluated("Assist did not run the rule test for the status change.");
    return counts.mayRun > 0 || counts.unanswered > 0 ? shows(input, "Some consequences may run. Assist cannot say.") : passed();
  },
};
