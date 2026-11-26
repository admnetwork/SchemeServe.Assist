import type { ApplyProblem } from "../domain/change/apply";

// The reason in plain words for each problem that applyChange finds. The reason names identifiers from the change
// only, such as a form name, a page id, or an option key. It never holds question text or model text.

const TABLE_LOAD_DISCOUNT = "A table, load, or discount question needs more than one change.";

export function problemText(problem: ApplyProblem): string {
  switch (problem.kind) {
    case "page-not-found":
      return `The question set has no page with the id ${problem.page}.`;
    case "after-not-on-page":
      return `The question ${problem.after} is not on the page ${problem.page}.`;
    case "question-not-found":
      return `The question set has no question with the form name ${problem.formName}.`;
    case "name-refused":
      return `The form name ${problem.formName} is in use, or SchemeServe makes that name for another question. The save would fail.`;
    case "name-has-whitespace":
      return `The form name ${problem.formName} has a space. SchemeServe refuses it at save.`;
    case "name-reserved":
      return `SchemeServe keeps the form name ${problem.formName} for its own use. It refuses it at save.`;
    case "unknown-control-type":
      return `SchemeServe has no control type ${problem.controlType}.`;
    case "control-type-not-allowed":
      return `Assist cannot add the question ${problem.formName} with the type ${problem.controlType}. ${TABLE_LOAD_DISCOUNT}`;
    case "control-type-change-not-allowed":
      return `Assist cannot change the question ${problem.formName} to or from a table, load, or discount type. ${TABLE_LOAD_DISCOUNT}`;
    case "no-options-for-type":
      return `The question ${problem.formName} has no options, so it cannot change to ${problem.controlType}. Add the options first.`;
    case "calculation-page-question":
      return `The question ${problem.formName} is on the calculation page. Assist does not remove it.`;
    case "option-not-found":
      return `The question ${problem.formName} has no option with the key ${problem.key}.`;
    case "field-not-allowed":
      return `The new question ${problem.formName} has options, but its type shows no options.`;
    case "option-key-repeated":
      return `Two options of the new question ${problem.formName} have the key ${problem.key}.`;
    case "option-value-repeated":
      return `Two options of the new question ${problem.formName} have the same value.`;
    case "not-a-select-question":
      return `The question ${problem.formName} shows no options to choose from.`;
    case "no-options-list":
      return `The question ${problem.formName} has no list of options.`;
    case "option-key-exists":
      return `The question ${problem.formName} has an option with the key ${problem.key}.`;
    case "option-value-exists":
      return `Another option of the question ${problem.formName} has that value.`;
    // Spec: docs/specs/doing/slice-2-scheme-edit.md, "Lookup questions (decided)", point 6.
    case "lookup-required":
      return `The question ${problem.formName} needs a data lookup. Name the lookup to use.`;
    case "lookup-not-allowed":
      return `The question ${problem.formName} has a type that uses no data lookup.`;
    case "lookup-not-found":
      return `Assist did not find the data lookup ${problem.fileLookup}. Name the lookup to use.`;
    case "lookups-not-read":
      return `Assist could not read the data lookups, so it cannot set a lookup on the question ${problem.formName}.`;
    case "apply-failed":
      return "Assist stopped while it applied the change. Nothing changes.";
  }
}
