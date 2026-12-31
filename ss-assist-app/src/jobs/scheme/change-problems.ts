import type { ApplyProblem } from "../../domain/change/apply";
import { compositeSuffixes } from "../../domain/question-set/control-types";

// The reason in plain words for each problem that applyChange finds. The reason names identifiers from the parsed
// change only, such as a form name, a page id, an option key, a risk group name, or an insurer name, because they help
// the person find the item.
// These identifiers come from the model, so the reason is an exception to the fixed-text rule. See
// docs/coding-standards.md, "Error Handling". The UI shows the reason as plain text only, and no log gets it.
// A reason never holds question text, option values, or the reason text of the model.

// The most characters of an identifier that a reason shows. A longer identifier is cut and ends with a mark.
export const MAX_IDENTIFIER_CHARS = 80;

export function shown(identifier: string | null): string {
  const text = identifier ?? "";
  return text.length <= MAX_IDENTIFIER_CHARS ? text : `${text.slice(0, MAX_IDENTIFIER_CHARS)}…`;
}

// "<question>_<column>", cut as one identifier.
function columnName(problem: { formName: string; column: string }): string {
  return shown(`${problem.formName}_${problem.column}`);
}

// "2 and 5", or "1, 3, and 4", for the item numbers of a list.
export function itemList(items: readonly number[]): string {
  if (items.length <= 2) return items.join(" and ");
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

const NO_RATE_NAME_CHANGE = "Assist does not change a system id to or from a rate name";

const TABLE_LOAD_DISCOUNT = "A table, load, or discount question needs more than one change.";

export function problemText(problem: ApplyProblem): string {
  switch (problem.kind) {
    case "page-not-found":
      return `The question set has no page with the id ${shown(problem.page)}.`;
    case "after-not-on-page":
      return `The question ${shown(problem.after)} is not on the page ${shown(problem.page)}.`;
    case "question-not-found":
      return `The question set has no question with the form name ${shown(problem.formName)}.`;
    case "name-refused":
      return `The form name ${shown(problem.formName)} is in use, or SchemeServe makes that name for another question. The save would fail.`;
    case "name-has-whitespace":
      return `The form name ${shown(problem.formName)} has a space. SchemeServe refuses it at save.`;
    case "name-reserved":
      return `SchemeServe keeps the form name ${shown(problem.formName)} for its own use. It refuses it at save.`;
    case "unknown-control-type":
      return `SchemeServe has no control type ${shown(problem.controlType)}.`;
    case "control-type-not-allowed":
      return `Assist cannot add the question ${shown(problem.formName)} with the type ${shown(problem.controlType)}. ${TABLE_LOAD_DISCOUNT}`;
    case "control-type-change-not-allowed":
      return `Assist cannot change the question ${shown(problem.formName)} to or from a table, load, or discount type. ${TABLE_LOAD_DISCOUNT}`;
    case "no-options-for-type":
      return `The question ${shown(problem.formName)} has no options, so it cannot change to ${shown(problem.controlType)}. Add the options first.`;
    case "calculation-page-question":
      return `The question ${shown(problem.formName)} is on the calculation page. Assist does not remove it.`;
    case "option-not-found":
      return `The question ${shown(problem.formName)} has no option with the key ${shown(problem.key)}.`;
    case "field-not-allowed":
      return `The new question ${shown(problem.formName)} has options, but its type shows no options.`;
    case "option-key-repeated":
      return `Two options of the new question ${shown(problem.formName)} have the key ${shown(problem.key)}.`;
    case "option-value-repeated":
      return `Two options of the new question ${shown(problem.formName)} have the same value.`;
    case "not-a-select-question":
      return `The question ${shown(problem.formName)} shows no options to choose from.`;
    case "no-options-list":
      return `The question ${shown(problem.formName)} has no list of options.`;
    case "option-key-exists":
      return `The question ${shown(problem.formName)} has an option with the key ${shown(problem.key)}.`;
    case "option-value-exists":
      return `Another option of the question ${shown(problem.formName)} has that value.`;
    // Spec: docs/specs/done/slice-2-scheme-edit.md, "Lookup questions (decided)", point 6.
    case "lookup-required":
      return `The question ${shown(problem.formName)} needs a data lookup. Name the lookup to use.`;
    case "lookup-not-allowed":
      return `The question ${shown(problem.formName)} has a type that uses no data lookup.`;
    case "lookup-not-found":
      return `Assist did not find the data lookup ${shown(problem.fileLookup)}. Name the lookup to use.`;
    case "lookups-not-read":
      return `Assist could not read the data lookups, so it cannot set a lookup on the question ${shown(problem.formName)}.`;
    case "page-id-exists":
      return `The question set has a page with the id ${shown(problem.page)}.`;
    case "page-id-has-whitespace":
      return `The page id ${shown(problem.page)} has white space. Assist does not add a page id with white space.`;
    case "page-id-reserved":
      return `SchemeServe keeps the page id ${shown(problem.page)} for its own page. Assist does not add it.`;
    case "core-page-question":
      return `Assist cannot build the question ${shown(problem.formName)} on the page ${shown(problem.page)}, because SchemeServe keeps that page for its own use.`;
    case "after-page-not-found":
      return `The question set has no page with the id ${shown(problem.after)}.`;
    case "page-after-post-quote":
      return `Assist cannot add the page ${shown(problem.page)} after ${shown(problem.after)}, because a page that shows after the quote comes before that place. A new page goes before the pages that show after the quote.`;
    // Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 15. The insurer name is the name that the model gave.
    case "risk-group-not-found":
      return `The question set has no risk group with the name ${shown(problem.riskGroup)}.`;
    case "risk-group-repeated":
      return `Two risk groups of the question set have the name ${shown(problem.riskGroup)}. Assist cannot tell which one to change.`;
    // Plan Task 25: a request that names no insurer, for risk-group.set-insurer and scheme.add-insurer.
    case "insurer-name-empty":
      return "The request names no insurer. Name one insurer.";
    case "insurer-clear-not-allowed":
      return `Assist cannot clear the insurer of the risk group ${shown(problem.riskGroup)}. Name the insurer to set.`;
    case "insurers-not-read":
      return `Assist could not read all the insurers of this scheme, so it cannot set the insurer of the risk group ${shown(problem.riskGroup)}.`;
    case "insurer-not-found":
      return `This scheme has no insurer with the name ${shown(problem.insurerName)}. Name one of the scheme's insurers.`;
    case "insurer-name-repeated":
      return `More than one insurer of this scheme has the name ${shown(problem.insurerName)}. Assist cannot tell which one to use.`;
    case "insurer-not-on-scheme":
      return `The new insurer of the risk group ${shown(problem.riskGroup)} is not one of this scheme's insurers.`;
    // Plan: docs/specs/done/slice-2-scheme-edit-plan.md, Task 25. The add of an account insurer to the scheme.
    case "account-insurers-not-read":
      return "Assist could not read all the insurers of this account, so it cannot add an insurer to the scheme.";
    case "scheme-insurers-not-read":
      return "Assist could not read all the insurers of this scheme, so it cannot add an insurer to it.";
    case "insurer-not-in-account":
      return `This account has no insurer with the name ${shown(problem.insurerName)}. Assist cannot create an insurer. Name an insurer of the account.`;
    case "account-insurer-name-repeated":
      return `More than one insurer of this account has the name ${shown(problem.insurerName)}. Assist cannot tell which one to add.`;
    case "insurer-already-on-scheme":
      return `The insurer ${shown(problem.insurerName)} is already on this scheme. Assist has nothing to add.`;
    case "insurer-name-on-scheme":
      return `This scheme has another insurer with the name ${shown(problem.insurerName)}. After the add, Assist could not tell the two apart.`;
    case "risk-group-other-change":
      return `The change of the risk group ${shown(problem.riskGroup)} changes more than its insurer. Assist does not save it.`;
    // Plan: docs/specs/doing/slice-2a-feedback-from-user-plan.md, Task 3. A column shows as "<question>_<column>", the
    // name of the name index (src/domain/question-set/names.ts).
    case "column-not-found":
      return `The question ${shown(problem.formName)} has no column with the form name ${shown(problem.column)}.`;
    case "column-control-type-change-not-allowed":
      return `Assist cannot change the column ${columnName(problem)} to or from a table, load, or discount type. ${TABLE_LOAD_DISCOUNT}`;
    case "column-no-options-for-type":
      return `The column ${columnName(problem)} has no options, so it cannot change to ${shown(problem.controlType)}.`;
    case "column-lookup-type-not-allowed":
      return `Assist cannot change the column ${columnName(problem)} to the lookup type ${shown(problem.controlType)}, because it cannot set the lookup of a column.`;
    case "column-type-not-permitted":
      return `SchemeServe does not permit a ${shown(problem.controlType)} column in a ${shown(problem.parentType)} question, so the column ${columnName(problem)} cannot change to it.`;
    case "column-type-needs-setup":
      return `Assist cannot change the column ${columnName(problem)} to ${shown(problem.controlType)}. That type needs more than a type change: SchemeServe adds a name for each of its parts, or it needs a setting that Assist cannot make.`;
    case "column-composite-type-change": {
      const part = compositeSuffixes(problem.controlType)[0];
      const example = part === undefined ? "" : `, such as ${columnName(problem)}_${part}`;
      return `Assist cannot change the column ${columnName(problem)} from ${shown(problem.controlType)} to another type. SchemeServe reserves a name for each part of the column${example}, and triggers or rules may still use those names.`;
    }
    case "column-text-no-form-name":
      return `A column of the question ${shown(problem.formName)} has no form name. SchemeServe takes the column text as its name, so a change of the text would rename the column.`;
    // Slice 11 Task 26. A new table with its columns, in a build from a specification.
    case "name-case-only":
      return `The form name ${shown(problem.formName)} differs only in case from ${shown(problem.existing)}. SchemeServe ignores case when it matches answers.`;
    case "new-column-type-not-allowed":
      return `Assist cannot add the column ${columnName(problem)} with the type ${shown(problem.controlType)} to a ${shown(problem.parentType)} question. SchemeServe does not permit that type there, or the type needs a lookup or a setting that Assist cannot make.`;
    case "new-column-no-options":
      return `The new column ${columnName(problem)} has the type ${shown(problem.controlType)}, and it has no options.`;
    case "table-no-columns":
      return `The new table ${shown(problem.formName)} has no column that takes an answer.`;
    case "key-column-not-found":
      return `The new table ${shown(problem.formName)} has no question ${shown(problem.column)} that can be its key question.`;
    case "row-limit-not-allowed":
      return `The row limit of the new table ${shown(problem.formName)} is not a whole number from 1 to ${problem.max}.`;
    // Slice 11 Task 28. New columns for a table that exists.
    case "not-a-table":
      return `The question ${shown(problem.formName)} is not a table, so Assist cannot add a column to it.`;
    case "no-new-columns":
      return `The change adds no column to the table ${shown(problem.formName)}.`;
    case "name-not-in-index":
      return `The form name ${shown(problem.formName)} has more than ${problem.max} characters or a control character. Assist does not build it.`;
    case "page-not-in-index":
      return `The ${problem.part} of the page ${shown(problem.page)} has more than ${problem.max} characters or a control character, such as a line end. Assist does not build it.`;
    // Slice 15 Task 1. A change of a system id. newName is a full system id after the change.
    case "system-id-not-found":
      return `The question set has no system id ${shown(problem.systemId)}.`;
    case "system-id-unchanged":
      return `The system id ${shown(problem.systemId)} is already ${shown(problem.systemId)}. Nothing changes.`;
    case "system-id-empty":
      return `The new system id of ${shown(problem.systemId)} is empty.`;
    case "system-id-has-whitespace":
      return `The system id ${shown(problem.newName)} has a space. SchemeServe refuses it at save.`;
    case "system-id-reserved":
      return `SchemeServe keeps the system id ${shown(problem.newName)} for its own use. It refuses it at save.`;
    case "system-id-exists":
      return `The system id ${shown(problem.newName)} is in use, or SchemeServe makes that name for another question. The change of ${shown(problem.systemId)} would make the save fail.`;
    case "system-id-case-only":
      return `The system id ${shown(problem.newName)} differs only in case from ${shown(problem.existing)}. SchemeServe ignores case when it matches answers.`;
    case "system-id-calculation-change":
      return `Assist does not change the system id ${shown(problem.systemId)}. Publish finds IPT and PolicyFee by their names.`;
    case "system-id-calculation-target":
      return `Assist does not change the system id ${shown(problem.systemId)} to ${shown(problem.newName)}. Publish finds IPT and PolicyFee by their names.`;
    // Plan: docs/specs/doing/slice-15-system-id-change-plan.md, Task 10.
    // A rate name that is not the system id itself follows from it, such as a column name of a question.
    case "system-id-rate-name-change":
      if (problem.rateName !== problem.systemId) {
        return `Publish makes a rate for the name ${shown(problem.rateName)}. The name ${shown(problem.rateName)} follows from the system id ${shown(problem.systemId)}. ${NO_RATE_NAME_CHANGE}.`;
      }
      return `Publish makes a rate for the name ${shown(problem.rateName)}. ${NO_RATE_NAME_CHANGE}, so it does not change ${shown(problem.systemId)}.`;
    case "system-id-rate-name-target":
      if (problem.newSystemId !== undefined) {
        return `Publish makes a rate for the name ${shown(problem.newName)}. The change of ${shown(problem.systemId)} to ${shown(problem.newSystemId)} gives the name ${shown(problem.newName)}. ${NO_RATE_NAME_CHANGE}.`;
      }
      return `Publish makes a rate for the name ${shown(problem.newName)}. ${NO_RATE_NAME_CHANGE}, so it does not change ${shown(problem.systemId)} to ${shown(problem.newName)}.`;
    case "system-id-reference-ambiguous":
      return `A trigger or a validator names ${shown(problem.reference)}, and that name can mean more than one column. Assist cannot tell if it means the system id ${shown(problem.systemId)}. Nothing changes.`;
    case "system-id-items-same-system-id":
      return `Items ${itemList(problem.items)} change the same system id ${shown(problem.systemId)}. Each system id can have one item only.`;
    case "system-id-items-same-new-name":
      return `Items ${itemList(problem.items)} give the same new system id ${shown(problem.newName)}. Each new system id must be different.`;
    case "system-id-item":
      // The issue title names the item.
      return problemText(problem.problem);
    case "apply-failed":
      return "Assist stopped while it applied the change. Nothing changes.";
  }
}
