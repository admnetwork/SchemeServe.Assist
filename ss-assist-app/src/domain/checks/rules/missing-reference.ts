import type { NameIndex } from "../../question-set/names";
import { DOCUMENT_ACTION_TYPES, DOCUMENT_NAME } from "../../rules/document-actions";
import type { Rule, RuleCondition, RuleParameter } from "../../rules/types";
import { HIDDEN_RECORDS, joinWords, parameterValue, ruleFailed, ruleNotEvaluated, rulesThatRun, type RuleCheck, type RuleFinding } from "./types";

// Platform fact: a rule that names something that is not on the scheme cannot do what it says, and the rule test
// cannot evaluate a missing name. The check reads switched-on rules, and finds each:
// - named insurer (insurerId other than 0) that is not in the insurer list of the scheme record,
// - endorsement identifier (parameter EndorsementValue, on the endorsement actions) that is not in the endorsement library,
// - document name (parameter DocumentName, on the document actions, reading DOCUMENT_NAME_PARAMETER) that is not a
//   document template of the scheme,
// - question name (parameter QuestionName, on the types below) that is not a name in the Published set.
// Each comparison is exact and keeps the case. Core matches the form names of a set with the ordinal comparer
// (see question-set/names.ts). No source says how the legacy rule engine matches endorsements and documents.
// For a scheme of another account, SchemeServe can hide the endorsements and the templates. The check then gives no finding
// for such a name. It still checks the insurers, which are on the scheme record, and the questions.
// The check does not compare the insurer of a library item or a template with the insurer of the rule.
//
// Lookup names stay out. No parameter in query D1 is known to name a lookup. The check says so in its source.
// Parameter and type names come from query D1 (docs/core-contract-questions.md).

// The condition and action types whose QuestionName names a question of the set. QuestionName is mostly empty on
// Formula and Refer. Set Fee has a value on 7 of 7 uses in D1, but the meaning of that value is not known.
// So the check does not read QuestionName on those types. QuestionName1 of Set Cover is open question 22, and the
// meaning of ColumnName is not confirmed, so both stay out. The source text of the check lists what it leaves out.
const QUESTION_CONDITIONS = new Set([
  "Get Answer",
  "Get Multipage Child (by name)",
  "Get Table Column",
  "Get Multipage",
  "Get Table Column (by name)",
  "Table Row Count",
  "Get Cover",
  "Get Result",
]);
const QUESTION_ACTIONS = new Set(["Set Answer", "Set Cover"]);

// The action types that D1 shows with EndorsementValue. On other types the meaning of the parameter is not known.
const ENDORSEMENT_ACTIONS = new Set(["Include Endorsement", "Remove Endorsement"]);
// The four document action types, the same list that two-document-rules reads. Reading DOCUMENT_NAME_PARAMETER:
// each of them names its document in DocumentName. D1 shows DocumentName on Generate Document only.
const DOCUMENT_ACTIONS: ReadonlySet<string> = new Set(DOCUMENT_ACTION_TYPES.keys());

// The last sentence states reading DOCUMENT_NAME_PARAMETER. The UI shows the source text, so it holds no reading id.
const LEFT_OUT =
  "It does not check QuestionName on other types, such as Formula, Refer, and Set Fee, and it does not check QuestionName1 or ColumnName. It reads EndorsementValue only on the endorsement actions, and DocumentName only on the four document actions. Assist assumes that each document action names its document in DocumentName.";

const LOOKUPS = "Lookup names are not checked until the parameter that names a lookup is known.";

const SOURCE_WORDS = {
  library: "the endorsement library",
  templates: "the document templates",
  insurerIds: "the insurers of the scheme",
  nameIndex: "the Published question set",
} as const;

function values(parameterLists: readonly (readonly RuleParameter[])[], name: string): string[] {
  const found = parameterLists.map((parameters) => parameterValue(parameters, name)).filter((value): value is string => value !== null);
  return [...new Set(found)];
}

// The questions that these conditions name.
export const conditionQuestions = (conditions: readonly RuleCondition[]): string[] => values(conditions.filter(({ conditionTypeName }) => QUESTION_CONDITIONS.has(conditionTypeName ?? "")).map(({ parameters }) => parameters), "QuestionName");

function questionNames(rule: Rule): string[] {
  const actions = rule.actions.filter((action) => QUESTION_ACTIONS.has(action.actionTypeName ?? "")).map((action) => action.parameters);
  return [...new Set([...conditionQuestions(rule.conditions), ...values(actions, "QuestionName")])];
}

export function knownNames(index: NameIndex): Set<string> {
  return new Set([...index.byName.keys(), ...index.addedByCore.map((entry) => entry.name)]);
}

function texts(items: readonly (string | null)[]): Set<string> {
  return new Set(items.filter((value): value is string => value !== null));
}

export const missingReference: RuleCheck = {
  id: "missing-reference",
  title: "A rule names something that is not on the scheme",
  source: `Platform fact. The rule test cannot evaluate a missing name. ${LEFT_OUT} ${LOOKUPS}`,
  run: ({ rules, library, templates, insurerIds, nameIndex, otherAccount = false }) => {
    if (!library || !templates || !insurerIds || !nameIndex) {
      const missing = (
        [
          ["library", library],
          ["templates", templates],
          ["insurerIds", insurerIds],
          ["nameIndex", nameIndex],
        ] as const
      )
        .filter(([, source]) => !source)
        .map(([key]) => SOURCE_WORDS[key]);
      return ruleNotEvaluated(`Assist did not read ${joinWords(missing)}, so it cannot check the names that the rules use. ${LOOKUPS}`);
    }
    const endorsements = texts(library.map((item) => item.identifier));
    const documents = texts(templates.map((item) => item.name));
    const insurers = new Set(insurerIds);
    const questions = knownNames(nameIndex);

    const findings: RuleFinding[] = [];
    const undecided = { endorsement: new Set<string>(), document: new Set<string>() };
    for (const rule of rulesThatRun(rules)) {
      const add = (message: string) => findings.push({ target: String(rule.ruleId), ruleIds: [rule.ruleId], message: `Rule ${rule.ruleId} ${message}` });
      const parametersOf = (types: ReadonlySet<string>) =>
        rule.actions.filter((action) => types.has(action.actionTypeName ?? "")).map((action) => action.parameters);
      if (rule.insurerId !== 0 && !insurers.has(rule.insurerId)) add(`is under insurer ${rule.insurerId}, which is not an insurer of the scheme.`);
      for (const identifier of values(parametersOf(ENDORSEMENT_ACTIONS), "EndorsementValue")) {
        if (endorsements.has(identifier)) continue;
        if (otherAccount) undecided.endorsement.add(identifier);
        else add(`names endorsement ${identifier}, which is not in the endorsement library of the scheme.`);
      }
      for (const name of values(parametersOf(DOCUMENT_ACTIONS), DOCUMENT_NAME)) {
        if (documents.has(name)) continue;
        if (otherAccount) undecided.document.add(name);
        else add(`names document ${name}, which is not in the document templates of the scheme.`);
      }
      for (const name of questionNames(rule)) {
        if (!questions.has(name)) add(`names question ${name}, which is not in the Published question set.`);
      }
    }
    const counts = Object.entries(undecided)
      .filter(([, names]) => names.size > 0)
      .map(([what, { size }]) => `${size} ${what} ${size === 1 ? "name" : "names"}`);
    if (counts.length === 0) return ruleFailed(findings);
    const total = undecided.endorsement.size + undecided.document.size;
    const note = `${HIDDEN_RECORDS} So Assist cannot say if ${joinWords(counts)} ${total === 1 ? "is" : "are"} missing.`;
    return findings.length === 0 ? ruleNotEvaluated(note) : { state: "failed", findings, note };
  },
};
