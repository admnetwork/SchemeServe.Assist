import { hasText, isBlank } from "../../question-set/blank";
import type { Rule } from "../../question-set/types";
import { capitalize, pageLabel, questionLabel, SAVE_FAILS } from "../plain-words";
import { failed, passed, type Check, type Finding } from "../types";

// Core refuses a save with a 400 error when a field fails its data annotation. The route has [ApiController], so
// ASP.NET Core model validation runs on the whole body (QSA/Controllers/QuestionSetsController.cs:19, :167).
// Model validation reads the annotations of properties only. An annotation on a public field is not enforced,
// so this check skips TableDiscount.DiscountOrLoad, .DefaultValue, .CancellationAction (TableDiscount.cs:9-19)
// and TableCharge.DefaultValue, .CancellationAction (TableCharge.cs:15-19).
// [Required] on a non-nullable bool, int, or enum always passes, so this check skips those fields too.
//
// The rules that this check uses:
// - [Required] on a string refuses null, "", and a string of white space (AllowEmptyStrings is false).
//   isBlank uses the .NET white space characters, as String.IsNullOrWhiteSpace does.
// - [Required] on a list refuses null only. [RequiredCollection(mustHaveAtLeastOneEntry: true)] also refuses
//   an empty list (RequiredCollectionAttribute.cs:25-53).
// - [NotNull] refuses null only (SchemeServe.Libs/SchemeServe.Core.Data/Extensions/DataAttributeExtensions.cs:85-91).
// - [HexValue] accepts null, "", or "#" and 3 or 6 hex digits (HexValueAttribute.cs:9-14).
// - [Range(0, max)] refuses a negative number.
//
// RiskGroups also has [RequiredCollection(mustHaveAtLeastOneEntry: true)] (QuestionSetInput.cs:22-23).
// This check does not report an empty list: main-risk-group reports it, because no group then has the name "Main".
// Validator.Rules has no annotation (Validator.cs:7), but each rule in it is validated.

const MODELS = "SchemeServe.QuestionSetsApi/Models/QuestionSets/";
const SOURCE = [
  `${MODELS}Question.cs:76-77, :107-108`,
  `${MODELS}TableColumn.cs:24-25, :46-47`,
  `${MODELS}QuestionPage.cs:17-18, :31-32`,
  `${MODELS}QuestionSetInput.cs:17-18`,
  `${MODELS}RiskGroup.cs:17, :19`,
  `${MODELS}RiskGroupModifier.cs:32-33, :44-47`,
  `${MODELS}TableDiscount.cs:23-24`,
  `${MODELS}TableCharge.cs:20-21`,
  `${MODELS}PageTrigger.cs:10-11, :16-17`,
  `${MODELS}QuestionTrigger.cs:10-11, :16-17`,
  `${MODELS}Rule.cs:77-78, :82-83`,
  "SchemeServe.BaseApi/Extensions/RequiredCollectionAttribute.cs:25-53",
  "SchemeServe.BaseApi/Extensions/HexValueAttribute.cs:9-14",
].join("; ");

// A value that [Required] refuses on a list or an object. The types say that some of these are never null,
// but a proposed set that did not come from the parser can hold null.
function isAbsent(value: unknown): boolean {
  return value === null || value === undefined;
}

// .NET "$" also matches before a final line feed, so "\n?" keeps the same result. HexValueAttribute.cs:13.
const HEX = /^#(?:[a-fA-F0-9]{6}|[a-fA-F0-9]{3})\n?$/;

function isHexOrEmpty(value: string | null | undefined): boolean {
  return typeof value !== "string" || value === "" || HEX.test(value);
}

// The findings, in the order of the set.
class Findings {
  readonly list: Finding[] = [];

  // Add a finding when the condition is true. The owner starts with a lower-case letter.
  add(condition: boolean, target: string, owner: string, problem: string): void {
    if (condition) this.list.push({ target, message: `${capitalize(owner)} ${problem}. ${SAVE_FAILS}` });
  }

  rules(rules: readonly Rule[] | null | undefined, path: string, owner: string): void {
    (rules ?? []).forEach((rule, index) => {
      const rulePath = `${path}.rules[${index}]`;
      const ruleOwner = `rule ${index + 1} of ${owner}`;
      this.add(isBlank(rule.testQuestionName), `${rulePath}.testQuestionName`, ruleOwner, "has no test question");
      this.add(isAbsent(rule.testValue), `${rulePath}.testValue`, ruleOwner, "has no test value");
    });
  }
}

export const requiredFields: Check = {
  id: "required-fields",
  level: "fail",
  source: SOURCE,
  title: "Each required field has a value",
  run: ({ set }) => {
    const found = new Findings();
    found.add(set.questionPages.length === 0, "questionPages", "the scheme", "has no pages");

    set.questionPages.forEach((page, pageIndex) => {
      const pagePath = `questionPages[${pageIndex}]`;
      const pageOwner = pageLabel(page, pageIndex);
      found.add(isBlank(page.questionPageId), `${pagePath}.questionPageId`, pageOwner, "has no page id");
      found.add(isAbsent(page.questions), `${pagePath}.questions`, pageOwner, "has no list of questions");

      (page.questions ?? []).forEach((question, questionIndex) => {
        const path = `${pagePath}.questions[${questionIndex}]`;
        const owner = questionLabel(question, questionIndex, pageOwner);
        found.add(isBlank(question.formName), `${path}.formName`, owner, "has no form name");
        found.add(isAbsent(question.controlType), `${path}.controlType`, owner, "has no type");
        (question.columns ?? []).forEach((column, columnIndex) => {
          const columnPath = `${path}.columns[${columnIndex}]`;
          const columnOwner =
            hasText(question.formName) && hasText(column.formName)
              ? `the column ${question.formName}_${column.formName}`
              : `column ${columnIndex + 1} of ${owner}`;
          found.add(isBlank(column.formName), `${columnPath}.formName`, columnOwner, "has no form name");
          found.add(isAbsent(column.controlType), `${columnPath}.controlType`, columnOwner, "has no type");
        });
        (question.modifiers ?? []).forEach((discount, index) => {
          found.add(isBlank(discount.riskGroup), `${path}.modifiers[${index}].riskGroup`, `discount ${index + 1} of ${owner}`, "has no risk group");
        });
        (question.charges ?? []).forEach((charge, index) => {
          found.add(isBlank(charge.riskGroup), `${path}.charges[${index}].riskGroup`, `charge ${index + 1} of ${owner}`, "has no risk group");
        });
      });

      (page.validators ?? []).forEach((validator, index) => {
        found.rules(validator.rules, `${pagePath}.validators[${index}]`, `validator ${index + 1} on ${pageOwner}`);
      });

      (page.questionTriggers ?? []).forEach((trigger, index) => {
        const path = `${pagePath}.questionTriggers[${index}]`;
        const owner = `question trigger ${index + 1} on ${pageOwner}`;
        found.add(isAbsent(trigger.rules), `${path}.rules`, owner, "has no list of rules");
        found.add(isBlank(trigger.targetQuestion), `${path}.targetQuestion`, owner, "has no target question");
        found.rules(trigger.rules, path, owner);
      });
    });

    (set.pageTriggers ?? []).forEach((trigger, index) => {
      const path = `pageTriggers[${index}]`;
      const owner = `page trigger ${index + 1}`;
      found.add(isAbsent(trigger.rules), `${path}.rules`, owner, "has no list of rules");
      found.add(isBlank(trigger.pageName), `${path}.pageName`, owner, "has no target page");
      found.rules(trigger.rules, path, owner);
    });

    set.riskGroups.forEach((group, groupIndex) => {
      const path = `riskGroups[${groupIndex}]`;
      const owner = hasText(group.name) ? `the risk group "${group.name}"` : `risk group ${groupIndex + 1}`;
      found.add(isBlank(group.name), `${path}.name`, owner, "has no name");
      found.add(!isHexOrEmpty(group.colour), `${path}.colour`, owner, "has a colour that is not a hex colour code, such as #336699");
      (group.modifiers ?? []).forEach((modifier, modifierIndex) => {
        const modifierPath = `${path}.modifiers[${modifierIndex}]`;
        const modifierOwner = `modifier ${modifierIndex + 1} of ${owner}`;
        found.add(isBlank(modifier.text), `${modifierPath}.text`, modifierOwner, "has no text");
        found.add(isBlank(modifier.formName), `${modifierPath}.formName`, modifierOwner, "has no form name");
        (modifier.insurerValues ?? []).forEach((value, valueIndex) => {
          const valuePath = `${modifierPath}.insurerValues[${valueIndex}]`;
          const valueOwner = `insurer value ${valueIndex + 1} of ${modifierOwner}`;
          found.add(value.insurerId < 0, `${valuePath}.insurerId`, valueOwner, "has a negative insurer id");
          found.add(value.value < 0, `${valuePath}.value`, valueOwner, "has a negative value");
        });
      });
    });

    return found.list.length === 0 ? passed() : failed(found.list);
  },
};
