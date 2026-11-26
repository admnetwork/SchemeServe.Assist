import { hasText } from "../../question-set/blank";
import { RISK_GROUPS_HIDDEN, SAVE_FAILS } from "../plain-words";
import { failed, notEvaluated, passed, type Check, type Finding } from "../types";

// Core cannot save a risk group modifier with insurer values. The failure occurs at save, before the write:
// 1. For a non-empty list, the save sets InsurerId and Value as attributes of the modifier Question element, not of
//    each InsurerValue element (QuestionSetSerializerService.cs:1379-1389).
// 2. The save parses the XML into a TemplateParser before it writes the file (QuestionSetsData.cs:125-128,
//    QuestionSetSerializerService.cs:903-910). The parser maps each attribute of a Question element to a property of QuestionFromXml.
//    QuestionFromXml has no InsurerId property, so the parser throws an ArgumentException (TemplateParser.cs:280-284).
// 3. The exception handler gives 500 for this exception (SchemeServe.BaseApi/Middleware/ExceptionWriter.cs:145-149).
// So Core does not write the file. A null or empty list gives no InsurerValues element, and the save passes.
// Core also cannot read a set that holds insurer values. An InsurerValues element with a child makes the parser call Add on
// a null dictionary (TemplateParser.cs:359-368, QuestionFromXml.cs:9-19, :61). So a set that Assist loads from Core never
// has them, and this check fails only on a set that a change made. Slice 2 Task 20 built a code-made removal and reverted it,
// because it could not run. Do not build it again unless Core can read such a set.

// The save gives a 500 error before it writes the file. The message says this in plain words.
const EFFECT = `SchemeServe cannot read the data that its save makes for them. ${SAVE_FAILS} SchemeServe writes no part of the scheme.`;

export const modifierInsurerValues: Check = {
  id: "modifier-insurer-values",
  level: "fail",
  source:
    "SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs:1379-1389, " +
    "SchemeServe.QuestionSetsApi/Models/SchemeServeObjects/TemplateParser.cs:280-284, " +
    "SchemeServe.QuestionSetsApi/DAL/QuestionSetsData.cs:125-128",
  title: "No risk group modifier has insurer values",
  run: ({ set, riskGroupsRead }) => {
    if (!riskGroupsRead) return notEvaluated(RISK_GROUPS_HIDDEN);
    const findings: Finding[] = [];
    (set.riskGroups ?? []).forEach((group, groupIndex) => {
      // The risk group by its name, as required-fields names it. A group with no name is named by its place.
      const owner = hasText(group.name) ? `the risk group "${group.name}"` : `risk group ${groupIndex + 1}`;
      (group.modifiers ?? []).forEach((modifier, modifierIndex) => {
        if ((modifier.insurerValues ?? []).length === 0) return;
        findings.push({
          target: `riskGroups[${groupIndex}].modifiers[${modifierIndex}].insurerValues`,
          message: `Modifier ${modifierIndex + 1} of ${owner} has insurer values. ${EFFECT}`,
        });
      });
    });
    return findings.length === 0 ? passed() : failed(findings);
  },
};
